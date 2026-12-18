import { MathUtils, Vector3, type PerspectiveCamera } from 'three';

/** Input state for one frame. Movement axes are -1..1; look deltas are in pixels. */
export interface FlyInput {
  forward: number;
  right: number;
  up: number;
  fast: boolean;
  lookX: number;
  lookY: number;
}

const MAX_PITCH = MathUtils.degToRad(89);
const _forward = new Vector3();
const _right = new Vector3();

/**
 * Free-fly camera movement (no DOM): mouse look plus WASD-style movement relative to the view.
 * Forward follows the view including pitch; up/down is always world Y.
 */
export class FreeFlyController {
  readonly camera: PerspectiveCamera;
  readonly input: FlyInput = { forward: 0, right: 0, up: 0, fast: false, lookX: 0, lookY: 0 };
  /** Metres per second. */
  speed = 10;
  fastMultiplier = 5;
  /** Radians per pixel of mouse movement. */
  lookSensitivity = 0.0025;

  constructor(camera: PerspectiveCamera) {
    this.camera = camera;
    camera.rotation.order = 'YXZ';
  }

  /** Applies and consumes the accumulated look delta, then moves. `dt` is real time. */
  update(dt: number): void {
    const { input, camera } = this;

    if (input.lookX !== 0 || input.lookY !== 0) {
      camera.rotation.y -= input.lookX * this.lookSensitivity;
      camera.rotation.x = MathUtils.clamp(
        camera.rotation.x - input.lookY * this.lookSensitivity,
        -MAX_PITCH,
        MAX_PITCH,
      );
      camera.rotation.z = 0;
      input.lookX = 0;
      input.lookY = 0;
    }

    if (input.forward === 0 && input.right === 0 && input.up === 0) return;
    const distance = this.speed * (input.fast ? this.fastMultiplier : 1) * dt;
    camera.getWorldDirection(_forward);
    _right.crossVectors(_forward, camera.up).normalize();
    camera.position
      .addScaledVector(_forward, input.forward * distance)
      .addScaledVector(_right, input.right * distance);
    camera.position.y += input.up * distance;
  }
}
