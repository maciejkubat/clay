import {
  CylinderGeometry,
  Euler,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { Engine } from '@core/Engine';
import { ObjectPool } from '@core/ObjectPool';
import { Random } from '@core/Random';
import { SystemOrder, type System } from '@core/SystemRegistry';
import type { TerrainSystem } from '@environment/terrain/TerrainSystem';

export interface SpentShellOptions {
  /** Hard cap on live casings (active + free). Default 24. */
  maxShells?: number;
  /** Seconds before a casing fades out and returns to the pool. Default 30. */
  lifetime?: number;
  /** Last seconds of its lifetime spent fading out. Default 1.5. */
  fadeDuration?: number;
  /** Meshes created up front. Default 8. */
  prewarm?: number;
}

export const SPENT_SHELL_DEFAULTS = {
  maxShells: 24,
  lifetime: 30,
  fadeDuration: 1.5,
  prewarm: 8,
} as const;

export const SHELL_GRAVITY = 9.81;
/** Visual size multiplier for the 12-gauge hull mesh (2× real-world scale for readability). */
export const SHELL_VISUAL_SCALE = 2;
export const SHELL_REST_HEIGHT = 0.012 * SHELL_VISUAL_SCALE;
export const SHELL_BOUNCE_RESTITUTION = 0.3;
export const SHELL_GROUND_FRICTION = 0.58;

export interface SpentShell {
  object: Group;
  velocity: Vector3;
  angularVelocity: Vector3;
  age: number;
  resting: boolean;
  bounces: number;
  yaw: number;
}

interface PendingShell {
  delay: number;
  position: Vector3;
  velocity: Vector3;
  angularVelocity: Vector3;
  quaternion: Quaternion;
  yaw: number;
}

interface ShellDebugInfo {
  active: number;
  free: number;
  resting: number;
  spawned: number;
  poolSize: number;
}

const _dq = new Quaternion();
const _axis = new Vector3();
const _euler = new Euler();
const _origin = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _forward = new Vector3();

/**
 * Advances one spent shell casing by `dt` (fixed timestep, deterministic). Gravity, tumbling,
 * terrain bounces with restitution/friction, then settles lying flat on the ground. Returns
 * true while the shell is still tumbling (not resting).
 */
export function stepSpentShell(
  shell: SpentShell,
  dt: number,
  groundHeight?: (x: number, z: number) => number,
): boolean {
  if (shell.resting) return false;
  shell.velocity.y -= SHELL_GRAVITY * dt;
  // Light air drag
  shell.velocity.multiplyScalar(Math.max(0, 1 - 0.06 * dt));

  const pos = shell.object.position;
  pos.addScaledVector(shell.velocity, dt);

  const spin = shell.angularVelocity.length();
  if (spin > 1e-4) {
    _axis.copy(shell.angularVelocity).multiplyScalar(1 / spin);
    _dq.setFromAxisAngle(_axis, spin * dt);
    shell.object.quaternion.premultiply(_dq).normalize();
  }

  const ground = groundHeight ? groundHeight(pos.x, pos.z) : 0;
  const restY = ground + SHELL_REST_HEIGHT;
  if (pos.y <= restY) {
    pos.y = restY;
    if (shell.velocity.y < -0.55) {
      shell.velocity.y = -shell.velocity.y * SHELL_BOUNCE_RESTITUTION;
      shell.velocity.x *= SHELL_GROUND_FRICTION;
      shell.velocity.z *= SHELL_GROUND_FRICTION;
      shell.angularVelocity.multiplyScalar(0.5);
      shell.bounces++;
    } else {
      shell.velocity.set(0, 0, 0);
      shell.angularVelocity.set(0, 0, 0);
      shell.resting = true;
      // Lay the casing down flat on the ground (cylinder axis Y -> horizontal).
      _euler.set(0, shell.yaw, Math.PI / 2, 'YXZ');
      shell.object.quaternion.setFromEuler(_euler);
      return false;
    }
  }
  return true;
}

/**
 * Spent shotgun shell casings (T-1.6.2): listens for `weapon:eject`, spawns pooled 12-gauge
 * hulls from the receiver with deterministic ejection velocities, simulates gravity + tumbling
 * + terrain bounces in the fixed step, and caps both active shells and their lifetime. Old
 * resting casings fade out and return to the pool; when the pool is full, the oldest resting
 * casing is recycled for the new one.
 */
export class SpentShellSystem implements System<Engine> {
  readonly name = 'spent-shells';
  readonly order = SystemOrder.Physics + 1;

  readonly options: Required<SpentShellOptions>;

  private engine: Engine | undefined;
  private root: Group | undefined;
  private pool: ObjectPool<SpentShell> | undefined;
  private hullGeometry: CylinderGeometry | undefined;
  private baseGeometry: CylinderGeometry | undefined;
  private rimGeometry: CylinderGeometry | undefined;
  private hullMaterial: MeshStandardMaterial | undefined;
  private brassMaterial: MeshStandardMaterial | undefined;
  private readonly pending: PendingShell[] = [];
  private rng = new Random(1);
  private cleanup: (() => void)[] = [];
  private spawnedTotal = 0;
  private readonly debugInfo: ShellDebugInfo = {
    active: 0,
    free: 0,
    resting: 0,
    spawned: 0,
    poolSize: 0,
  };

  constructor(options: SpentShellOptions = {}) {
    this.options = {
      maxShells: options.maxShells ?? SPENT_SHELL_DEFAULTS.maxShells,
      lifetime: options.lifetime ?? SPENT_SHELL_DEFAULTS.lifetime,
      fadeDuration: options.fadeDuration ?? SPENT_SHELL_DEFAULTS.fadeDuration,
      prewarm: options.prewarm ?? SPENT_SHELL_DEFAULTS.prewarm,
    };
  }

  get activeCount(): number {
    return this.pool?.activeCount ?? 0;
  }

  get freeCount(): number {
    return this.pool?.freeCount ?? 0;
  }

  get spawnedCount(): number {
    return this.spawnedTotal;
  }

  get poolSize(): number {
    return this.pool?.size ?? 0;
  }

  get restingCount(): number {
    let resting = 0;
    this.pool?.forEachActive((shell) => {
      if (shell.resting) resting++;
    });
    return resting;
  }

  get object(): Group | undefined {
    return this.root;
  }

  init(engine: Engine): void {
    this.engine = engine;
    this.rng = new Random(0x5e11);
    this.root = new Group();
    this.root.name = 'SpentShells';
    engine.scene.add(this.root);

    const s = SHELL_VISUAL_SCALE;
    this.hullGeometry = new CylinderGeometry(0.0102 * s, 0.0102 * s, 0.052 * s, 12, 1);
    this.baseGeometry = new CylinderGeometry(0.0108 * s, 0.0108 * s, 0.012 * s, 12, 1);
    this.rimGeometry = new CylinderGeometry(0.012 * s, 0.012 * s, 0.003 * s, 12, 1);
    this.hullMaterial = new MeshStandardMaterial({
      color: 0x8f1d1d,
      roughness: 0.42,
      metalness: 0.05,
    });
    this.brassMaterial = new MeshStandardMaterial({
      color: 0xc89b3c,
      roughness: 0.28,
      metalness: 0.86,
    });
    this.hullMaterial.name = 'M_spent_shell_hull';
    this.brassMaterial.name = 'M_spent_shell_brass';

    this.pool = new ObjectPool<SpentShell>({
      create: () => this.createShell(),
      reset: (shell) => {
        shell.object.visible = false;
        shell.object.scale.setScalar(1);
        shell.object.position.set(0, -100, 0);
        shell.velocity.set(0, 0, 0);
        shell.angularVelocity.set(0, 0, 0);
        shell.age = 0;
        shell.resting = false;
        shell.bounces = 0;
        shell.yaw = 0;
      },
      initialSize: this.options.prewarm,
      maxSize: this.options.maxShells,
    });

    this.cleanup.push(engine.events.on('weapon:eject', ({ count }) => this.queueEjection(count)));
    this.updateDebug();
    engine.debug
      .folder('Shells')
      .monitor(this.debugInfo, 'active', { label: 'active casings' })
      .monitor(this.debugInfo, 'resting', { label: 'resting casings' })
      .monitor(this.debugInfo, 'free', { label: 'pooled free' })
      .monitor(this.debugInfo, 'spawned', { label: 'spawned total' })
      .monitor(this.debugInfo, 'poolSize', { label: 'pool size' })
      .button('eject 2 test shells', () => this.queueEjection(2));
  }

  fixedUpdate(dt: number): void {
    if (!this.pool) return;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const pending = this.pending[i]!;
      pending.delay -= dt;
      if (pending.delay <= 0) {
        this.pending.splice(i, 1);
        this.spawnShell(pending);
      }
    }

    const terrain = this.engine?.systems.get<TerrainSystem>('terrain');
    const groundHeight = terrain ? (x: number, z: number) => terrain.getHeightAt(x, z) : undefined;
    const lifetime = this.options.lifetime;
    const fadeStart = lifetime - this.options.fadeDuration;

    this.pool.forEachActive((shell) => {
      shell.age += dt;
      if (shell.age >= lifetime) {
        this.pool!.release(shell);
        return;
      }
      if (!shell.resting) stepSpentShell(shell, dt, groundHeight);
      if (shell.age > fadeStart && this.options.fadeDuration > 0) {
        const fade = Math.max(0.001, (lifetime - shell.age) / this.options.fadeDuration);
        shell.object.scale.setScalar(fade);
      }
    });
    this.updateDebug();
  }

  /** Queues ejection of `count` casings from the current camera/receiver pose. */
  queueEjection(count: number): void {
    if (!this.engine || count <= 0) return;
    const camera = this.engine.rig.activeCamera;
    camera.updateMatrixWorld(true);
    _origin.set(0.24, -0.12, -0.36).applyMatrix4(camera.matrixWorld);
    _right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    camera.getWorldDirection(_forward);
    for (let i = 0; i < count; i++) {
      const delay = i * 0.07;
      const position = _origin
        .clone()
        .addScaledVector(_right, i * 0.035)
        .addScaledVector(_up, this.rng.range(-0.01, 0.02));
      const velocity = new Vector3()
        .addScaledVector(_right, this.rng.range(2.1, 2.9))
        .addScaledVector(_up, this.rng.range(1.9, 2.5))
        .addScaledVector(_forward, this.rng.range(-0.4, -0.05));
      const angularVelocity = new Vector3(
        this.rng.range(-12, 12),
        this.rng.range(-15, 15),
        this.rng.range(-9, 9),
      );
      _euler.set(
        this.rng.range(0, Math.PI * 2),
        this.rng.range(0, Math.PI * 2),
        this.rng.range(0, Math.PI * 2),
      );
      const quaternion = new Quaternion().setFromEuler(_euler);
      this.pending.push({
        delay,
        position,
        velocity,
        angularVelocity,
        quaternion,
        yaw: this.rng.range(0, Math.PI * 2),
      });
    }
  }

  dispose(): void {
    this.cleanup.forEach((off) => off());
    this.cleanup = [];
    this.pending.length = 0;
    this.pool?.clear();
    this.pool = undefined;
    this.root?.removeFromParent();
    this.root = undefined;
    this.hullGeometry?.dispose();
    this.baseGeometry?.dispose();
    this.rimGeometry?.dispose();
    this.hullMaterial?.dispose();
    this.brassMaterial?.dispose();
    this.hullGeometry = this.baseGeometry = this.rimGeometry = undefined;
    this.hullMaterial = this.brassMaterial = undefined;
    this.engine = undefined;
  }

  private createShell(): SpentShell {
    const group = new Group();
    group.name = 'SpentShell';
    group.visible = false;
    const s = SHELL_VISUAL_SCALE;
    const hull = new Mesh(this.hullGeometry, this.hullMaterial);
    hull.position.y = 0.008 * s;
    hull.castShadow = true;
    hull.receiveShadow = true;
    const base = new Mesh(this.baseGeometry, this.brassMaterial);
    base.position.y = -0.024 * s;
    base.castShadow = true;
    base.receiveShadow = true;
    const rim = new Mesh(this.rimGeometry, this.brassMaterial);
    rim.position.y = -0.032 * s;
    rim.castShadow = true;
    rim.receiveShadow = true;
    group.add(hull, base, rim);
    this.root?.add(group);
    return {
      object: group,
      velocity: new Vector3(),
      angularVelocity: new Vector3(),
      age: 0,
      resting: false,
      bounces: 0,
      yaw: 0,
    };
  }

  private acquireShell(): SpentShell | undefined {
    if (!this.pool) return undefined;
    let shell = this.pool.acquire();
    if (shell) return shell;
    // Pool full: recycle the oldest resting casing, if any, rather than dropping the new one.
    let oldest: SpentShell | undefined;
    this.pool.forEachActive((candidate) => {
      if (candidate.resting && (!oldest || candidate.age > oldest.age)) oldest = candidate;
    });
    if (!oldest) return undefined;
    this.pool.release(oldest);
    shell = this.pool.acquire();
    return shell;
  }

  private spawnShell(pending: PendingShell): void {
    const shell = this.acquireShell();
    if (!shell) return;
    shell.object.position.copy(pending.position);
    shell.object.quaternion.copy(pending.quaternion);
    shell.object.scale.setScalar(1);
    shell.object.visible = true;
    shell.velocity.copy(pending.velocity);
    shell.angularVelocity.copy(pending.angularVelocity);
    shell.age = 0;
    shell.resting = false;
    shell.bounces = 0;
    shell.yaw = pending.yaw;
    this.spawnedTotal++;
  }

  private updateDebug(): void {
    let resting = 0;
    this.pool?.forEachActive((shell) => {
      if (shell.resting) resting++;
    });
    this.debugInfo.active = this.activeCount;
    this.debugInfo.free = this.freeCount;
    this.debugInfo.resting = resting;
    this.debugInfo.spawned = this.spawnedTotal;
    this.debugInfo.poolSize = this.pool?.size ?? 0;
  }
}
