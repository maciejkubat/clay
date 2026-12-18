import type { Engine } from '@core/Engine';
import type { InputManager } from '@core/input/InputManager';
import { SystemOrder, type System } from '@core/SystemRegistry';
import type { TerrainSystem } from '@environment/terrain/TerrainSystem';
import type { CameraRig } from '@rendering/CameraRig';

/** Walking speed in metres per second. */
export const MOVE_SPEED = 4;

export interface MoveAxes {
  /** Forward (+) / backward (-). */
  forward: number;
  /** Right (+) / left (-). */
  strafe: number;
}

/**
 * Moves the player on the ground plane relative to where they are looking. Diagonal input is
 * normalized so moving forward-right isn't faster than moving straight. The spectator camera
 * and VR headset-driven rig are left alone. Returns true if the player moved.
 */
export function applyMovement(
  rig: CameraRig,
  axes: MoveAxes,
  dt: number,
  speed = MOVE_SPEED,
  groundHeight?: (x: number, z: number) => number,
): boolean {
  if (rig.mode !== 'player' || rig.xr) return false;
  const length = Math.hypot(axes.forward, axes.strafe);
  if (length === 0 || !(dt > 0)) return false;

  const forward = axes.forward / length;
  const strafe = axes.strafe / length;
  const sin = Math.sin(rig.yaw);
  const cos = Math.cos(rig.yaw);
  const distance = speed * dt;
  // Yaw 0 looks down -Z. Forward = (-sin, -cos), right = (cos, -sin).
  const x = rig.root.position.x + (-sin * forward + cos * strafe) * distance;
  const z = rig.root.position.z + (-cos * forward - sin * strafe) * distance;
  const y = groundHeight ? groundHeight(x, z) : rig.root.position.y;
  rig.setPosition(x, y, z);
  return true;
}

/**
 * WASD player movement (US-9.1 input actions): walks the camera rig over the terrain relative
 * to its yaw, keeping the player on the ground via the terrain height query.
 */
export class PlayerMovement implements System<Engine> {
  readonly name = 'player-movement';
  readonly order = SystemOrder.Physics;
  private engine: Engine | undefined;
  private input: InputManager | undefined;

  init(engine: Engine): void {
    this.engine = engine;
    this.input = engine.systems.require<InputManager>('input');
  }

  fixedUpdate(dt: number): void {
    if (!this.engine || !this.input) return;
    const { state } = this.input;
    const forward = Number(state.isDown('moveForward')) - Number(state.isDown('moveBackward'));
    const strafe = Number(state.isDown('moveRight')) - Number(state.isDown('moveLeft'));
    if (forward === 0 && strafe === 0) return;
    const terrain = this.engine.systems.get<TerrainSystem>('terrain');
    applyMovement(
      this.engine.rig,
      { forward, strafe },
      dt,
      MOVE_SPEED,
      terrain ? (x, z) => terrain.getHeightAt(x, z) : undefined,
    );
  }
}
