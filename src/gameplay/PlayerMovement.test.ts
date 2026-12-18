import { describe, expect, it } from 'vitest';
import { CameraRig } from '@rendering/CameraRig';
import { applyMovement, MOVE_SPEED } from './PlayerMovement';

const dt = 0.5;

describe('applyMovement', () => {
  it('walks forward, backward and strafes relative to yaw 0', () => {
    const forward = new CameraRig();
    expect(applyMovement(forward, { forward: 1, strafe: 0 }, dt)).toBe(true);
    expect(forward.root.position.x).toBeCloseTo(0);
    expect(forward.root.position.z).toBeCloseTo(-MOVE_SPEED * dt);

    const backward = new CameraRig();
    applyMovement(backward, { forward: -1, strafe: 0 }, dt);
    expect(backward.root.position.z).toBeCloseTo(MOVE_SPEED * dt);

    const right = new CameraRig();
    applyMovement(right, { forward: 0, strafe: 1 }, dt);
    expect(right.root.position.x).toBeCloseTo(MOVE_SPEED * dt);
    expect(right.root.position.z).toBeCloseTo(0);

    const left = new CameraRig();
    applyMovement(left, { forward: 0, strafe: -1 }, dt);
    expect(left.root.position.x).toBeCloseTo(-MOVE_SPEED * dt);
  });

  it('rotates movement with the camera yaw', () => {
    const rig = new CameraRig();
    rig.setYawPitch(-Math.PI / 2, 0); // looking right, along +X
    applyMovement(rig, { forward: 1, strafe: 0 }, dt);
    expect(rig.root.position.x).toBeCloseTo(MOVE_SPEED * dt);
    expect(rig.root.position.z).toBeCloseTo(0);
  });

  it('normalizes diagonal movement so it is not faster', () => {
    const straight = new CameraRig();
    applyMovement(straight, { forward: 1, strafe: 0 }, dt);
    const diagonal = new CameraRig();
    applyMovement(diagonal, { forward: 1, strafe: 1 }, dt);
    const straightDistance = straight.root.position.length();
    const diagonalDistance = diagonal.root.position.length();
    expect(diagonalDistance).toBeCloseTo(straightDistance);
  });

  it('keeps the player on the ground height', () => {
    const rig = new CameraRig();
    applyMovement(rig, { forward: 1, strafe: 0 }, dt, MOVE_SPEED, (x, z) => x + z + 10);
    const expected = rig.root.position.x + rig.root.position.z + 10;
    expect(rig.root.position.y).toBeCloseTo(expected);
  });

  it('does nothing without input, while paused, in spectator mode or in VR', () => {
    const idle = new CameraRig();
    expect(applyMovement(idle, { forward: 0, strafe: 0 }, dt)).toBe(false);
    expect(idle.root.position.length()).toBe(0);

    const paused = new CameraRig();
    expect(applyMovement(paused, { forward: 1, strafe: 0 }, 0)).toBe(false);

    const spectator = new CameraRig();
    spectator.setMode('spectator');
    expect(applyMovement(spectator, { forward: 1, strafe: 0 }, dt)).toBe(false);
    expect(spectator.root.position.length()).toBe(0);

    const xr = new CameraRig();
    xr.setXRMode(true);
    expect(applyMovement(xr, { forward: 1, strafe: 0 }, dt)).toBe(false);
    expect(xr.root.position.length()).toBe(0);
  });
});
