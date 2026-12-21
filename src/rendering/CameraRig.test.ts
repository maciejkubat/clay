import { MathUtils, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig, MOUNT_FOV_SCALE } from './CameraRig';
import { RenderLayer } from './RenderLayer';

function updated(rig: CameraRig): CameraRig {
  rig.root.updateMatrixWorld(true);
  return rig;
}

describe('CameraRig', () => {
  it('places the eye at standing height above the station', () => {
    const rig = new CameraRig({ eyeHeight: 1.75 });
    rig.setPosition(10, 2, -5);
    const eye = updated(rig).getEyePosition();
    expect(eye.x).toBeCloseTo(10);
    expect(eye.y).toBeCloseTo(3.75);
    expect(eye.z).toBeCloseTo(-5);
  });

  it('looks down -Z by default and turns with yaw and pitch', () => {
    const rig = new CameraRig();
    expect(updated(rig).getAimDirection().toArray()).toEqual([
      expect.closeTo(0),
      expect.closeTo(0),
      expect.closeTo(-1),
    ]);

    rig.setYawPitch(Math.PI / 2, 0); // turn left
    expect(updated(rig).getAimDirection().x).toBeCloseTo(-1);

    rig.setYawPitch(0, Math.PI / 4); // look up 45°
    const dir = updated(rig).getAimDirection();
    expect(dir.y).toBeCloseTo(Math.SQRT1_2);
    expect(dir.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('clamps pitch and wraps yaw', () => {
    const rig = new CameraRig();
    rig.look(0, Math.PI);
    expect(rig.pitch).toBeCloseTo(MathUtils.degToRad(89));
    rig.setYawPitch(Math.PI * 3, 0);
    expect(Math.abs(rig.yaw)).toBeCloseTo(Math.PI);
  });

  it('keeps the weapon camera on its own layer and following the player camera', () => {
    const rig = new CameraRig();
    rig.setYawPitch(1, 0.3);
    updated(rig);
    expect(rig.weaponCamera.layers.isEnabled(RenderLayer.Weapon)).toBe(true);
    expect(rig.weaponCamera.layers.isEnabled(RenderLayer.World)).toBe(false);
    expect(rig.playerCamera.layers.isEnabled(RenderLayer.Weapon)).toBe(false);
    const weaponDir = rig.weaponCamera.getWorldDirection(new Vector3());
    expect(weaponDir.angleTo(rig.getAimDirection())).toBeCloseTo(0);
  });

  it('switches to a spectator camera starting at the player view', () => {
    const rig = new CameraRig();
    rig.setPosition(3, 0, 4);
    rig.setYawPitch(0.5, 0.2);
    updated(rig).setMode('spectator');
    expect(rig.activeCamera).toBe(rig.spectatorCamera);
    expect(rig.spectatorCamera.position.distanceTo(rig.getEyePosition())).toBeCloseTo(0);
    rig.setMode('player');
    expect(rig.activeCamera).toBe(rig.playerCamera);
  });

  it('hands the head pose to the headset in XR mode', () => {
    const rig = new CameraRig();
    rig.setYawPitch(1, 0.5);
    rig.setXRMode(true);
    expect(rig.head.position.y).toBe(0);
    expect(rig.head.rotation.y).toBe(0);
    rig.look(1, 1); // ignored in XR
    rig.setXRMode(false);
    expect(rig.head.position.y).toBeCloseTo(1.7);
    expect(rig.yaw).toBeCloseTo(1);
  });

  it('updates the aspect ratio of all cameras', () => {
    const rig = new CameraRig();
    rig.setAspect(2);
    expect(rig.playerCamera.aspect).toBe(2);
    expect(rig.weaponCamera.aspect).toBe(2);
    expect(rig.spectatorCamera.aspect).toBe(2);
  });

  it('blends the camera FOV and eye offset between hip and mounted framing', () => {
    const rig = new CameraRig({ fov: 70 });
    expect(rig.mountBlend).toBe(0);
    expect(rig.playerCamera.fov).toBeCloseTo(70);
    rig.setMountBlend(1);
    expect(rig.mountBlend).toBe(1);
    expect(rig.playerCamera.fov).toBeCloseTo(70 * MOUNT_FOV_SCALE);
    expect(rig.playerCamera.position.x).toBeGreaterThan(0);
    expect(rig.playerCamera.position.y).toBeGreaterThan(0);
    // Changing the player's base FOV keeps the mounted multiplier
    rig.setFov(80);
    expect(rig.playerCamera.fov).toBeCloseTo(80 * MOUNT_FOV_SCALE);
    rig.setMountBlend(0);
    expect(rig.playerCamera.fov).toBeCloseTo(80);
    expect(rig.playerCamera.position.x).toBeCloseTo(0);
    expect(rig.playerCamera.position.y).toBeCloseTo(0);
    rig.setMountBlend(0.5);
    expect(rig.mountBlend).toBeCloseTo(0.5);
    expect(rig.playerCamera.fov).toBeCloseTo(80 * (1 - 0.5 * (1 - MOUNT_FOV_SCALE)));
  });
});
