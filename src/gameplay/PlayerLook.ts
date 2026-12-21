import type { Engine } from '@core/Engine';
import type { InputManager } from '@core/input/InputManager';
import type { Settings } from '@core/settings/settingsSchema';
import { SystemOrder, type System } from '@core/SystemRegistry';
import type { CameraRig } from '@rendering/CameraRig';
import type { WeaponSystem } from './WeaponSystem';

/**
 * Radians of turn per mouse count at sensitivity 1. 0.0012 rad ≈ 0.069°, a little above the
 * common FPS default (0.022° × in-game sensitivity 3), so a 1600 DPI mouse turns 360° in
 * about 8 cm of travel: quick enough to swing onto a crossing target, fine enough to track it.
 */
export const LOOK_RADIANS_PER_COUNT = 0.0012;

export interface LookInput {
  readonly x: number;
  readonly y: number;
}

/**
 * Turns the head by one frame of mouse movement (T-9.1.3). Moving the mouse right turns
 * right, moving it forward looks up (down with invert-Y). `mounted` (gun shouldered) uses the
 * separate mounted sensitivity for fine tracking. Returns false when the rig isn't driven by
 * the mouse (spectator camera, VR headset).
 */
export function applyLook(
  rig: CameraRig,
  look: LookInput,
  controls: Settings['controls'],
  mounted: boolean,
): boolean {
  if (rig.mode !== 'player' || rig.xr) return false;
  if (look.x === 0 && look.y === 0) return true;
  const scale =
    LOOK_RADIANS_PER_COUNT * (mounted ? controls.mountedSensitivity : controls.mouseSensitivity);
  const pitchSign = controls.invertY ? 1 : -1; // screen y grows downwards
  rig.look(-look.x * scale, look.y * scale * pitchSign);
  return true;
}

/** Applies mouse look to the camera rig every frame, before the camera is rendered. */
export class PlayerLook implements System<Engine> {
  readonly name = 'player-look';
  readonly order = SystemOrder.Camera;
  private engine: Engine | undefined;
  private input: InputManager | undefined;
  private weapon: WeaponSystem | undefined;

  init(engine: Engine): void {
    this.engine = engine;
    this.input = engine.systems.require<InputManager>('input');
    this.weapon = engine.systems.require<WeaponSystem>('weapon');
  }

  update(): void {
    if (!this.engine || !this.input) return;
    const { state } = this.input;
    // Mounted (shouldered) aiming uses the separate mounted sensitivity (US-3.2, T-3.2.2).
    applyLook(
      this.engine.rig,
      state.look,
      this.engine.settings.current.controls,
      this.weapon?.isMounted ?? false,
    );
  }
}
