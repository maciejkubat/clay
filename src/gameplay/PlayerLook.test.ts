import { describe, expect, it } from 'vitest';
import { SETTINGS_SCHEMA, type Settings } from '@core/settings/settingsSchema';
import { CameraRig } from '@rendering/CameraRig';
import { applyLook, LOOK_RADIANS_PER_COUNT } from './PlayerLook';

const c = SETTINGS_SCHEMA.controls;
const defaults: Settings['controls'] = {
  mouseSensitivity: c.mouseSensitivity.default,
  mountedSensitivity: c.mountedSensitivity.default,
  invertY: c.invertY.default,
  rawInput: c.rawInput.default,
  gamepadDeadzone: c.gamepadDeadzone.default,
};

describe('applyLook', () => {
  it('turns right for mouse right and looks up for mouse forward', () => {
    const rig = new CameraRig();
    applyLook(rig, { x: 100, y: -50 }, defaults, false);
    expect(rig.yaw).toBeCloseTo(-100 * LOOK_RADIANS_PER_COUNT); // negative yaw = right
    expect(rig.pitch).toBeCloseTo(50 * LOOK_RADIANS_PER_COUNT);
  });

  it('scales with sensitivity and uses the mounted sensitivity while mounted', () => {
    const rig = new CameraRig();
    applyLook(rig, { x: 100, y: 0 }, { ...defaults, mouseSensitivity: 2 }, false);
    expect(rig.yaw).toBeCloseTo(-200 * LOOK_RADIANS_PER_COUNT);

    const mounted = new CameraRig();
    applyLook(mounted, { x: 100, y: 0 }, { ...defaults, mountedSensitivity: 0.5 }, true);
    expect(mounted.yaw).toBeCloseTo(-50 * LOOK_RADIANS_PER_COUNT);
  });

  it('inverts vertical look when asked', () => {
    const rig = new CameraRig();
    applyLook(rig, { x: 0, y: -50 }, { ...defaults, invertY: true }, false);
    expect(rig.pitch).toBeCloseTo(-50 * LOOK_RADIANS_PER_COUNT);
  });

  it('leaves the spectator camera and VR headset alone', () => {
    const spectator = new CameraRig();
    spectator.setMode('spectator');
    expect(applyLook(spectator, { x: 100, y: 100 }, defaults, false)).toBe(false);
    expect(spectator.yaw).toBe(0);

    const xr = new CameraRig();
    xr.setXRMode(true);
    expect(applyLook(xr, { x: 100, y: 100 }, defaults, false)).toBe(false);
  });
});
