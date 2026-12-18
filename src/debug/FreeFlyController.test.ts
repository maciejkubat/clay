import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FreeFlyController } from './FreeFlyController';

function setup() {
  const camera = new PerspectiveCamera();
  const controller = new FreeFlyController(camera);
  controller.speed = 10;
  return { camera, controller };
}

describe('FreeFlyController', () => {
  it('moves forward along the view direction', () => {
    const { camera, controller } = setup();
    controller.input.forward = 1;
    controller.update(0.5);
    expect(camera.position.toArray()).toEqual([
      expect.closeTo(0),
      expect.closeTo(0),
      expect.closeTo(-5),
    ]);
  });

  it('strafes right and moves vertically in world space', () => {
    const { camera, controller } = setup();
    camera.rotation.x = MathUtils.degToRad(-45); // looking down: up/down must stay world Y
    controller.input.right = 1;
    controller.input.up = 1;
    controller.update(1);
    expect(camera.position.x).toBeCloseTo(10);
    expect(camera.position.y).toBeCloseTo(10);
    expect(camera.position.z).toBeCloseTo(0);
  });

  it('applies the fast multiplier', () => {
    const { camera, controller } = setup();
    controller.fastMultiplier = 4;
    controller.input.forward = 1;
    controller.input.fast = true;
    controller.update(1);
    expect(camera.position.length()).toBeCloseTo(40);
  });

  it('turns with mouse look, consumes the delta and clamps pitch', () => {
    const { camera, controller } = setup();
    controller.lookSensitivity = 0.01;
    controller.input.lookX = 50; // move mouse right -> turn right (negative yaw)
    controller.input.lookY = -1000; // far up -> clamped
    controller.update(0.016);
    expect(camera.rotation.y).toBeCloseTo(-0.5);
    expect(camera.rotation.x).toBeCloseTo(MathUtils.degToRad(89));
    expect(controller.input.lookX).toBe(0);
    expect(controller.input.lookY).toBe(0);

    const dir = camera.getWorldDirection(new Vector3());
    expect(dir.y).toBeGreaterThan(0.99);
  });

  it('does nothing without input', () => {
    const { camera, controller } = setup();
    camera.position.set(1, 2, 3);
    controller.update(1);
    expect(camera.position.toArray()).toEqual([1, 2, 3]);
  });
});
