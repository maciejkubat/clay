import { Group, MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { RenderLayer } from './RenderLayer';

export type CameraMode = 'player' | 'spectator';

export interface CameraRigOptions {
  /** Vertical FOV of the player camera in degrees. Default 70. */
  fov?: number;
  /** Vertical FOV of the weapon camera in degrees. Kept fixed so the gun doesn't distort
   * when the player FOV changes. Default 55. */
  weaponFov?: number;
  /** Standing eye height in metres (ignored in XR, where the headset provides it). Default 1.7. */
  eyeHeight?: number;
  near?: number;
  far?: number;
}

const MAX_PITCH = MathUtils.degToRad(89);

/** Mounted/aiming FOV multiplier (T-3.2.4): a small zoom when the gun is shouldered. */
export const MOUNT_FOV_SCALE = 0.85;
// Subtle eye shift toward the rib/bead alignment when mounted (metres).
const MOUNT_EYE_OFFSET = { x: 0.035, y: 0.018 } as const;

/**
 * Camera hierarchy for the player plus a free spectator camera.
 *
 *   root (position on the ground: the shooting station; the "dolly" in WebXR)
 *   └─ head (eye height + yaw/pitch from mouse or gamepad)
 *      └─ playerCamera (World + Debug layers)
 *         └─ weaponCamera (Weapon layer, own FOV)
 *
 * In WebXR the headset pose drives the camera relative to its parent, so `setXRMode(true)`
 * resets the head to identity and the root becomes the play-space origin (US-9.4).
 * The spectator camera (debug, replays, photo mode) is independent of the player hierarchy.
 */
export class CameraRig {
  readonly root = new Group();
  readonly head = new Group();
  readonly playerCamera: PerspectiveCamera;
  readonly weaponCamera: PerspectiveCamera;
  readonly spectatorCamera: PerspectiveCamera;

  private _mode: CameraMode = 'player';
  private _xr = false;
  private _yaw = 0;
  private _pitch = 0;
  private eyeHeight: number;
  private baseFov: number;
  private _mountBlend = 0;

  constructor(options: CameraRigOptions = {}) {
    const near = options.near ?? 0.05;
    const far = options.far ?? 5000;
    this.eyeHeight = options.eyeHeight ?? 1.7;
    this.baseFov = options.fov ?? 70;

    this.root.name = 'CameraRig';
    this.head.name = 'CameraRig.head';
    this.head.rotation.order = 'YXZ'; // yaw, then pitch, no roll
    this.head.position.y = this.eyeHeight;
    this.root.add(this.head);

    this.playerCamera = new PerspectiveCamera(options.fov ?? 70, 1, near, far);
    this.playerCamera.name = 'PlayerCamera';
    this.playerCamera.layers.enable(RenderLayer.Debug);
    this.head.add(this.playerCamera);

    this.weaponCamera = new PerspectiveCamera(options.weaponFov ?? 55, 1, 0.01, 10);
    this.weaponCamera.name = 'WeaponCamera';
    this.weaponCamera.layers.set(RenderLayer.Weapon);
    this.playerCamera.add(this.weaponCamera);

    this.spectatorCamera = new PerspectiveCamera(options.fov ?? 70, 1, near, far);
    this.spectatorCamera.name = 'SpectatorCamera';
    this.spectatorCamera.layers.enable(RenderLayer.Debug);
    this.spectatorCamera.rotation.order = 'YXZ';
  }

  get mode(): CameraMode {
    return this._mode;
  }

  /** The camera the main scene pass renders with. */
  get activeCamera(): PerspectiveCamera {
    return this._mode === 'spectator' ? this.spectatorCamera : this.playerCamera;
  }

  get yaw(): number {
    return this._yaw;
  }

  get pitch(): number {
    return this._pitch;
  }

  get xr(): boolean {
    return this._xr;
  }

  /** 0 = hip/unmounted framing, 1 = rib/bead aiming framing (T-3.2.1). */
  get mountBlend(): number {
    return this._mountBlend;
  }

  setMode(mode: CameraMode): void {
    if (mode === this._mode) return;
    if (mode === 'spectator') {
      // Start the spectator where the player is looking from
      this.playerCamera.getWorldPosition(this.spectatorCamera.position);
      this.spectatorCamera.rotation.set(this._pitch, this._yaw, 0);
    }
    this._mode = mode;
  }

  setAspect(aspect: number): void {
    for (const camera of [this.playerCamera, this.weaponCamera, this.spectatorCamera]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
  }

  setFov(fov: number): void {
    this.baseFov = fov;
    this.applyMountView();
  }

  /**
   * Blends the player camera between hip framing (0) and mounted rib/bead framing (1):
   * narrows the FOV slightly and shifts the eye toward the gun (T-3.2.1, T-3.2.4).
   */
  setMountBlend(blend: number): void {
    const next = MathUtils.clamp(blend, 0, 1);
    if (next === this._mountBlend) return;
    this._mountBlend = next;
    this.applyMountView();
  }

  /** Places the player on a shooting station (ground position). */
  setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z);
  }

  setEyeHeight(height: number): void {
    this.eyeHeight = height;
    if (!this._xr) this.head.position.y = height;
  }

  /** Absolute look direction in radians. Yaw 0 looks down -Z; positive pitch looks up. */
  setYawPitch(yaw: number, pitch: number): void {
    if (this._xr) return;
    this._yaw = MathUtils.euclideanModulo(yaw + Math.PI, Math.PI * 2) - Math.PI;
    this._pitch = MathUtils.clamp(pitch, -MAX_PITCH, MAX_PITCH);
    this.head.rotation.set(this._pitch, this._yaw, 0);
  }

  /** Relative look input in radians (e.g. mouse delta times sensitivity). */
  look(deltaYaw: number, deltaPitch: number): void {
    this.setYawPitch(this._yaw + deltaYaw, this._pitch + deltaPitch);
  }

  /** Switches between desktop look control and headset-driven pose. */
  setXRMode(active: boolean): void {
    this._xr = active;
    if (active) {
      this.head.position.set(0, 0, 0);
      this.head.rotation.set(0, 0, 0);
    } else {
      this.head.position.set(0, this.eyeHeight, 0);
      this.head.rotation.set(this._pitch, this._yaw, 0);
    }
  }

  /** World-space direction the player is aiming (unit vector). */
  getAimDirection(target = new Vector3()): Vector3 {
    return this.playerCamera.getWorldDirection(target);
  }

  /** World-space eye position. */
  getEyePosition(target = new Vector3()): Vector3 {
    return this.playerCamera.getWorldPosition(target);
  }

  private applyMountView(): void {
    const fov = MathUtils.lerp(this.baseFov, this.baseFov * MOUNT_FOV_SCALE, this._mountBlend);
    this.playerCamera.fov = fov;
    this.playerCamera.updateProjectionMatrix();
    this.playerCamera.position.set(
      MOUNT_EYE_OFFSET.x * this._mountBlend,
      MOUNT_EYE_OFFSET.y * this._mountBlend,
      0,
    );
  }
}
