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

/** Base pose of the shotgun view model in weapon-camera space (metres/radians). */
export const WEAPON_VIEW_MODEL_POSE = {
  position: [0.18, -0.12, -0.28] as const,
  rotationY: Math.PI,
  scale: 1,
};

interface WeaponDebugInfo {
  loaded: boolean;
  mounted: boolean;
  shells: number;
  reloading: boolean;
  animation: string;
  clips: string;
  swayX: number;
  swayY: number;
  moveSpeed: number;
}

/**
 * First-person over-and-under shotgun view model (US-3.1): loads the Blender GLB, puts it on
 * the Weapon render layer (drawn by the separate weapon camera pass, T-3.1.4), drives the
 * rigged AnimationMixer clips (T-3.1.6) and layers procedural breathing/bob/look sway on
 * top (T-3.1.5).
 */
export class WeaponSystem implements System<Engine> {
  readonly name = 'weapon';
  readonly order = SystemOrder.Camera + 15;

  readonly swayParams: WeaponSwayParams = { ...DEFAULT_SWAY_PARAMS };

  private engine: Engine | undefined;
  private input: InputManager | undefined;
  private pivot: Group | undefined;
  private modelRoot: Object3D | undefined;
  private mixer: AnimationMixer | undefined;
  private _animator: WeaponAnimator | undefined;
  private _loaded = false;
  private _mounted = true;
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
    mounted: true,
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

  /** Whether the shotgun is currently shouldered/mounted (right mouse toggles it). */
  get isMounted(): boolean {
    return this._mounted;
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
    root.position.set(...WEAPON_VIEW_MODEL_POSE.position);
    root.rotation.y = WEAPON_VIEW_MODEL_POSE.rotationY;
    root.scale.setScalar(WEAPON_VIEW_MODEL_POSE.scale);
    this.pivot.add(root);
    this.modelRoot = root;
    this.pivot.layers.set(RenderLayer.Weapon);

    this.mixer = new AnimationMixer(root);
    this._animator = new WeaponAnimator(this.mixer, gltf.animations);
    this._animator.playLoop('idle');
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
      this._mounted &&
      this._shells < 2
    ) {
      this.startReloadSequence();
    }
    // Right mouse toggles the mounted state: a tap mounts and stays mounted; another tap
    // unmounts. Releasing the button no longer lowers the gun.
    if (state.wasPressed('mount') && !this._animator?.isOneShotActive && !this._reloading) {
      if (this._mounted) {
        this._mounted = false;
        this.playOnce('unmount', { next: null });
      } else {
        this._mounted = true;
        this.playOnce('mount', { next: 'idle' });
      }
    }

    this._animator?.update(dt);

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
    sway.mounted = this._mounted;
    computeWeaponSway(sway, this.swayParams, this.swayOffset);
    this.pivot.position.set(this.swayOffset.x, this.swayOffset.y, this.swayOffset.z);
    this.pivot.rotation.set(this.swayOffset.rotX, this.swayOffset.rotY, this.swayOffset.rotZ);

    this.debugInfo.mounted = this._mounted;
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
    this._mounted = true;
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
      .monitor(this.debugInfo, 'mounted')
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
