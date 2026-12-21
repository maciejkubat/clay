import type { Mesh } from 'three';
import { AnimationMixer, Group, type Material, type Object3D } from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Engine } from '@core/Engine';
import type { InputManager } from '@core/input/InputManager';
import { SystemOrder, type System } from '@core/SystemRegistry';
import { RenderLayer } from '@rendering/RenderLayer';
import { WeaponAnimator, type WeaponAnimation, type WeaponPlayOptions } from './WeaponAnimator';
import {
  computeWeaponSway,
  DEFAULT_SWAY_PARAMS,
  type WeaponSwayInput,
  type WeaponSwayOffset,
  type WeaponSwayParams,
} from './WeaponSway';

export const WEAPON_SHOTGUN_ASSET = 'weapons/weapon_shotgun_ou/weapon_shotgun_ou.glb';

/** Hip pose of the shotgun view model in weapon-camera space (metres/radians). */
export const WEAPON_VIEW_MODEL_POSE = {
  position: [0.18, -0.12, -0.28] as const,
  rotationY: Math.PI,
  pitchX: 0,
  scale: 1,
};

/** Mounted pose aligned to the bead/rib (US-3.2, T-3.2.1): the whole model — barrel,
 * receiver, stock and hands — moves forward and to screen centre together, pitched down
 * slightly so the bead lines up with the crosshair and the stock sits below the sight line. */
export const WEAPON_MOUNTED_POSE = {
  position: [0, -0.105, -0.35] as const,
  rotationY: Math.PI,
  pitchX: -0.04,
  scale: 1,
};

/** Three cycling gun positions (US-3.2): lowered/out of view, hip ready, shouldered. */
export type WeaponStance = 'unmounted' | 'hip' | 'mounted';

const STANCE_CYCLE: Record<WeaponStance, WeaponStance> = {
  hip: 'mounted',
  mounted: 'unmounted',
  unmounted: 'hip',
};

interface WeaponDebugInfo {
  loaded: boolean;
  stance: WeaponStance;
  mounted: boolean;
  mountBlend: number;
  lowGunStart: boolean;
  pullReady: boolean;
  shells: number;
  reloading: boolean;
  animation: string;
  clips: string;
  swayX: number;
  swayY: number;
  moveSpeed: number;
}

/**
 * First-person over-and-under shotgun view model (US-3.1, US-3.2): loads the Blender GLB,
 * puts it on the Weapon render layer (drawn by the separate weapon camera pass, T-3.1.4),
 * drives the rigged AnimationMixer clips (T-3.1.6), cycles unmounted → hip → mounted with
 * a whole-model blend to the bead-aligned pose (T-3.2.1), enforces the optional low-gun
 * start rule (T-3.2.3) and layers procedural breathing/bob/look sway on top (T-3.1.5).
 */
export class WeaponSystem implements System<Engine> {
  readonly name = 'weapon';
  // Before PlayerLook so the mounted sensitivity/FOV state is current for this frame.
  readonly order = SystemOrder.Camera - 5;

  readonly swayParams: WeaponSwayParams = { ...DEFAULT_SWAY_PARAMS };

  private engine: Engine | undefined;
  private input: InputManager | undefined;
  private pivot: Group | undefined;
  private modelRoot: Object3D | undefined;
  private mixer: AnimationMixer | undefined;
  private _animator: WeaponAnimator | undefined;
  private _loaded = false;
  private _stance: WeaponStance = 'hip';
  private mountBlend = 0;
  private _lowGunStart = false;
  private _pullCalledForMount = true;
  private _shells = 2;
  private _reloading = false;
  private time = 0;
  private bobPhase = 0;
  private smoothedSpeed = 0;
  private lastRootPosition = { x: 0, z: 0, initialized: false };
  private readonly swayInput: WeaponSwayInput = {
    time: 0,
    moveSpeed: 0,
    bobPhase: 0,
    lookX: 0,
    lookY: 0,
    mounted: false,
  };
  private readonly swayOffset: WeaponSwayOffset = {
    x: 0,
    y: 0,
    z: 0,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
  };
  private readonly debugInfo: WeaponDebugInfo = {
    loaded: false,
    stance: 'hip',
    mounted: false,
    mountBlend: 0,
    lowGunStart: false,
    pullReady: true,
    shells: 2,
    reloading: false,
    animation: '',
    clips: '',
    swayX: 0,
    swayY: 0,
    moveSpeed: 0,
  };
  private cleanup: (() => void)[] = [];

  get animator(): WeaponAnimator | undefined {
    return this._animator;
  }

  get isLoaded(): boolean {
    return this._loaded;
  }

  /** Current gun position in the right-mouse cycle: unmounted → hip → mounted. */
  get stance(): WeaponStance {
    return this._stance;
  }

  /** Whether the shotgun is currently shouldered/mounted (aiming pose). */
  get isMounted(): boolean {
    return this._stance === 'mounted';
  }

  /** Current 0..1 hip→mounted blend (camera FOV/eye offset and whole view-model pose). */
  get mountBlendAmount(): number {
    return this.mountBlend;
  }

  /** True once "Pull" has been called in low-gun start mode. */
  get pullReady(): boolean {
    return this._pullCalledForMount;
  }

  /** Loaded shells in the over-and-under (0–2). */
  get shells(): number {
    return this._shells;
  }

  /** True while the open/eject/load/close sequence is running. */
  get isReloading(): boolean {
    return this._reloading;
  }

  get clipNames(): WeaponAnimation[] {
    return this._animator?.clipNames ?? [];
  }

  get currentAnimation(): WeaponAnimation | undefined {
    return this._animator?.current;
  }

  get viewModel(): Object3D | undefined {
    return this.modelRoot;
  }

  get swayPivot(): Object3D | undefined {
    return this.pivot;
  }

  init(engine: Engine): void {
    this.engine = engine;
    this.input = engine.systems.require<InputManager>('input');
    this.pivot = new Group();
    this.pivot.name = 'WeaponViewModelPivot';
    engine.rig.weaponCamera.add(this.pivot);
    this.cleanup.push(
      engine.settings.select(
        (s) => s.gameplay.lowGunStart,
        (lowGunStart) => {
          this._lowGunStart = lowGunStart;
          if (lowGunStart) {
            if (this._stance !== 'mounted' && this._pullCalledForMount) {
              this._pullCalledForMount = false;
            }
          } else {
            this._pullCalledForMount = true;
          }
        },
        { immediate: true },
      ),
    );
    this.registerDebug(engine);
  }

  /** Loads the shotgun GLB from the asset loader and starts the idle loop. */
  async load(url = WEAPON_SHOTGUN_ASSET): Promise<void> {
    if (!this.engine || !this.pivot) throw new Error('WeaponSystem is not initialized');
    const gltf = await this.engine.assets.loadGLTF(url);
    const root = cloneSkinned(gltf.scene);
    root.name = 'WeaponViewModel';
    root.traverse((object) => {
      object.layers.set(RenderLayer.Weapon);
      const mesh = object as Mesh;
      if (mesh.isMesh) {
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          (material as Material & { fog?: boolean }).fog = false;
          material.needsUpdate = true;
        }
      }
    });
    root.rotation.order = 'YXZ';
    root.position.set(...WEAPON_VIEW_MODEL_POSE.position);
    root.rotation.set(WEAPON_VIEW_MODEL_POSE.pitchX, WEAPON_VIEW_MODEL_POSE.rotationY, 0);
    root.scale.setScalar(WEAPON_VIEW_MODEL_POSE.scale);
    this.pivot.add(root);
    this.modelRoot = root;
    this.pivot.layers.set(RenderLayer.Weapon);

    this.mixer = new AnimationMixer(root);
    this._animator = new WeaponAnimator(this.mixer, gltf.animations);
    this._lowGunStart = this.engine.settings.current.gameplay.lowGunStart;
    if (this._lowGunStart) {
      // Low-gun start (T-3.2.3): begin unmounted/lowered until the player calls "Pull".
      this._stance = 'unmounted';
      this._pullCalledForMount = false;
      this.mountBlend = 0;
      this._animator.playOnce('unmount', { next: null, fade: 0 });
      this._animator.update(10); // hold the lowered end pose immediately
    } else {
      // Default view is the hip position; RMB cycles hip → mounted → unmounted → hip.
      this._stance = 'hip';
      this._pullCalledForMount = true;
      this.mountBlend = 0;
      this._animator.playLoop('idle');
    }
    this.applyViewModelPose();
    this.engine.rig.setMountBlend(this.mountBlend);
    this._loaded = true;
    this.debugInfo.loaded = true;
    this.debugInfo.clips = this._animator.clipNames.join(', ');
    this.cleanup.push(() => {
      this._animator?.dispose();
      this.mixer = undefined;
      this._animator = undefined;
    });
  }

  play(name: WeaponAnimation, options: WeaponPlayOptions = {}): boolean {
    return this._animator?.play(name, options) ?? false;
  }

  playOnce(name: WeaponAnimation, options: Omit<WeaponPlayOptions, 'loop'> = {}): boolean {
    return this._animator?.playOnce(name, options) ?? false;
  }

  update(dt: number): void {
    if (!this.engine || !this.pivot || !this.input) return;
    this.time += dt;
    const state = this.input.state;
    if (
      state.wasPressed('fire') &&
      !this._animator?.isOneShotActive &&
      !this._reloading &&
      this._shells > 0
    ) {
      this._shells--;
      if (this._shells === 0) {
        // Last barrel fired: break open, eject, reload both shells and close automatically.
        this.playOnce('fire', { next: null, onFinished: () => this.startReloadSequence() });
      } else {
        this.playOnce('fire');
      }
    }
    if (
      state.wasPressed('reload') &&
      !this._animator?.isOneShotActive &&
      !this._reloading &&
      this._stance !== 'unmounted' &&
      this._shells < 2
    ) {
      this.startReloadSequence();
    }
    if (state.wasPressed('pull')) this._pullCalledForMount = true;
    // Right mouse cycles the three gun positions: hip → mounted → unmounted → hip.
    // With low-gun start enabled, entering the mounted position requires "Pull".
    if (state.wasPressed('mount') && !this._animator?.isOneShotActive && !this._reloading) {
      this.cycleStance();
    }

    this._animator?.update(dt);

    // Blended hip -> rib/bead camera transition (T-3.2.1) and mounted FOV zoom (T-3.2.4).
    const targetBlend = this._stance === 'mounted' ? 1 : 0;
    const blendRate = dt > 0 ? Math.min(1, 1 - Math.exp(-dt * 14)) : 0;
    this.mountBlend += (targetBlend - this.mountBlend) * blendRate;
    if (Math.abs(targetBlend - this.mountBlend) < 0.001) this.mountBlend = targetBlend;
    this.applyViewModelPose();
    this.engine.rig.setMountBlend(this.mountBlend);

    // Movement bob from the player's root velocity (smoothed)
    const position = this.engine.rig.root.position;
    let speed = 0;
    if (dt > 0 && this.lastRootPosition.initialized) {
      const dx = position.x - this.lastRootPosition.x;
      const dz = position.z - this.lastRootPosition.z;
      speed = Math.hypot(dx, dz) / dt;
    }
    this.lastRootPosition.x = position.x;
    this.lastRootPosition.z = position.z;
    this.lastRootPosition.initialized = true;
    const smoothing = Math.min(1, dt * 10);
    this.smoothedSpeed += (speed - this.smoothedSpeed) * smoothing;
    if (this.smoothedSpeed > 0.05) {
      this.bobPhase += dt * (4.5 + this.smoothedSpeed * 0.8);
    }

    const sway = this.swayInput;
    sway.time = this.time;
    sway.moveSpeed = this.smoothedSpeed;
    sway.bobPhase = this.bobPhase;
    sway.lookX = state.look.x;
    sway.lookY = state.look.y;
    sway.mounted = this._stance === 'mounted';
    computeWeaponSway(sway, this.swayParams, this.swayOffset);
    this.pivot.position.set(this.swayOffset.x, this.swayOffset.y, this.swayOffset.z);
    this.pivot.rotation.set(this.swayOffset.rotX, this.swayOffset.rotY, this.swayOffset.rotZ);

    this.debugInfo.stance = this._stance;
    this.debugInfo.mounted = this._stance === 'mounted';
    this.debugInfo.mountBlend = this.mountBlend;
    this.debugInfo.lowGunStart = this._lowGunStart;
    this.debugInfo.pullReady = this._pullCalledForMount;
    this.debugInfo.shells = this._shells;
    this.debugInfo.reloading = this._reloading;
    this.debugInfo.animation = this.currentAnimation ?? '';
    this.debugInfo.swayX = this.swayOffset.x;
    this.debugInfo.swayY = this.swayOffset.y;
    this.debugInfo.moveSpeed = this.smoothedSpeed;
  }

  /** Starts the open -> eject -> load -> close reload sequence and refills both shells. */
  startReloadSequence(): void {
    if (!this._animator || this._reloading) return;
    this._reloading = true;
    const spent = Math.max(0, 2 - this._shells);
    const started = this._animator.playSequence(['open', 'eject', 'load', 'close'], {
      onClip: (clip) => {
        if (clip === 'eject' && spent > 0) {
          this.engine?.events.emit('weapon:eject', { count: spent });
        }
      },
      onFinished: () => {
        this._reloading = false;
        this._shells = 2;
        this._animator?.playLoop('idle');
      },
    });
    if (!started) this._reloading = false;
  }

  private cycleStance(): void {
    const next = STANCE_CYCLE[this._stance];
    if (next === 'mounted' && this._lowGunStart && !this._pullCalledForMount) return;
    this.setStance(next);
  }

  private setStance(next: WeaponStance): void {
    const previous = this._stance;
    if (next === previous) return;
    this._stance = next;
    if (next === 'unmounted') {
      this._pullCalledForMount = false;
      this.playOnce('unmount', { next: null });
    } else if (next === 'hip') {
      // Raising from the lowered/unmounted pose plays the mount clip back to idle.
      if (previous === 'unmounted') this.playOnce('mount', { next: 'idle' });
      else this.play('idle', { loop: true });
    }
    // hip -> mounted keeps the idle loop running; the whole view model blends to the
    // shouldered pose and the camera FOV/eye offset follows mountBlend.
  }

  private applyViewModelPose(): void {
    if (!this.modelRoot) return;
    const hip = WEAPON_VIEW_MODEL_POSE.position;
    const mounted = WEAPON_MOUNTED_POSE.position;
    const t = this.mountBlend;
    // Apply the same translation and pitch to the whole model root so barrel, receiver,
    // stock and hands all move together between hip and mounted positions.
    this.modelRoot.position.set(
      hip[0] + (mounted[0] - hip[0]) * t,
      hip[1] + (mounted[1] - hip[1]) * t,
      hip[2] + (mounted[2] - hip[2]) * t,
    );
    this.modelRoot.rotation.x =
      WEAPON_VIEW_MODEL_POSE.pitchX +
      (WEAPON_MOUNTED_POSE.pitchX - WEAPON_VIEW_MODEL_POSE.pitchX) * t;
    this.modelRoot.rotation.y =
      WEAPON_VIEW_MODEL_POSE.rotationY +
      (WEAPON_MOUNTED_POSE.rotationY - WEAPON_VIEW_MODEL_POSE.rotationY) * t;
  }

  dispose(): void {
    this.cleanup.forEach((off) => off());
    this.cleanup = [];
    this.modelRoot?.removeFromParent();
    this.modelRoot = undefined;
    this.pivot?.removeFromParent();
    this.pivot = undefined;
    this.engine = undefined;
    this.input = undefined;
    this._loaded = false;
  }

  private registerDebug(engine: Engine): void {
    const folder = engine.debug.folder('Weapon');
    folder
      .monitor(this.debugInfo, 'loaded')
      .monitor(this.debugInfo, 'stance')
      .monitor(this.debugInfo, 'mounted')
      .monitor(this.debugInfo, 'mountBlend', { decimals: 2, label: 'mount blend' })
      .monitor(this.debugInfo, 'lowGunStart', { label: 'low-gun start' })
      .monitor(this.debugInfo, 'pullReady', { label: 'pull called' })
      .monitor(this.debugInfo, 'shells')
      .monitor(this.debugInfo, 'reloading')
      .monitor(this.debugInfo, 'animation')
      .monitor(this.debugInfo, 'clips')
      .monitor(this.debugInfo, 'swayX', { decimals: 4 })
      .monitor(this.debugInfo, 'swayY', { decimals: 4 })
      .monitor(this.debugInfo, 'moveSpeed', { decimals: 2 })
      .number(this.swayParams, 'breathing', { min: 0, max: 3, step: 0.1 })
      .number(this.swayParams, 'sway', { min: 0, max: 3, step: 0.1 })
      .number(this.swayParams, 'bob', { min: 0, max: 3, step: 0.1 })
      .number(this.swayParams, 'lookLag', { min: 0, max: 3, step: 0.1 });
    for (const name of [
      'idle',
      'mount',
      'unmount',
      'fire',
      'open',
      'eject',
      'load',
      'close',
    ] as const) {
      if (name === 'idle') folder.button('play idle', () => this.play('idle', { loop: true }));
      else if (name === 'unmount')
        folder.button('play unmount', () => this.playOnce(name, { next: null }));
      else if (name === 'open' || name === 'eject' || name === 'load') {
        folder.button(`play ${name}`, () => this.playOnce(name, { next: null }));
      } else folder.button(`play ${name}`, () => this.playOnce(name));
    }
  }
}
