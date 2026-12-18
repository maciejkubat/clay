import { Quaternion, Vector3, type Object3D } from 'three';

/**
 * Holds the previous and current simulation pose of an object, so rendering can blend
 * between fixed steps using the game loop's `alpha` (no stutter when the display refresh
 * rate differs from the 120 Hz simulation).
 *
 * Usage: call `snapshot()` at the start of each fixed step, then write the new pose into
 * `position` / `quaternion`. In `update(dt, alpha)`, call `apply(object3d, alpha)`.
 */
export class InterpolatedTransform {
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly previousPosition = new Vector3();
  readonly previousQuaternion = new Quaternion();

  /** Copies the current pose to the previous one. */
  snapshot(): void {
    this.previousPosition.copy(this.position);
    this.previousQuaternion.copy(this.quaternion);
  }

  /** Sets both poses at once, e.g. when spawning, so the first frame doesn't blend from origin. */
  teleport(position: Vector3, quaternion?: Quaternion): void {
    this.position.copy(position);
    this.previousPosition.copy(position);
    if (quaternion) {
      this.quaternion.copy(quaternion);
      this.previousQuaternion.copy(quaternion);
    }
  }

  apply(target: Object3D, alpha: number): void {
    target.position.lerpVectors(this.previousPosition, this.position, alpha);
    target.quaternion.slerpQuaternions(this.previousQuaternion, this.quaternion, alpha);
  }
}
