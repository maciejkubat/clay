export interface WeaponSwayInput {
  /** Simulation/real time in seconds. */
  time: number;
  /** Player movement speed in m/s. */
  moveSpeed: number;
  /** Movement bob phase in radians. */
  bobPhase: number;
  /** Mouse look delta for this frame, in device counts. */
  lookX: number;
  lookY: number;
  /** True while the gun is shouldered/mounted: reduces sway and bob. */
  mounted: boolean;
}

export interface WeaponSwayParams {
  breathing: number;
  sway: number;
  bob: number;
  lookLag: number;
}

export interface WeaponSwayOffset {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

export const DEFAULT_SWAY_PARAMS: WeaponSwayParams = {
  breathing: 1,
  sway: 1,
  bob: 1,
  lookLag: 1,
};

/**
 * Procedural first-person weapon motion (T-3.1.5): low-frequency breathing, figure-eight
 * movement bob and a small mouse-look lag. Outputs are metres/radians added to the weapon
 * view-model transform. Deterministic and allocation-free.
 */
export function computeWeaponSway(
  input: WeaponSwayInput,
  params: WeaponSwayParams,
  out: WeaponSwayOffset,
): WeaponSwayOffset {
  const damp = input.mounted ? 0.45 : 1;
  const t = input.time;
  const breath = Math.sin(t * 1.35) * 0.0022 * params.breathing * damp;
  const breathRoll = Math.sin(t * 0.9 + 0.7) * 0.0025 * params.breathing * damp;

  const move = Math.min(1, Math.max(0, input.moveSpeed / 4));
  const bobAmp = move * 0.012 * params.bob * damp;
  const bobX = Math.sin(input.bobPhase) * bobAmp;
  const bobY = Math.abs(Math.cos(input.bobPhase)) * bobAmp * 0.7;
  const bobRoll = Math.sin(input.bobPhase) * 0.018 * move * params.bob * damp;

  const lagX = -Math.min(0.015, Math.max(-0.015, input.lookX * 0.00035)) * params.lookLag * damp;
  const lagY = Math.min(0.015, Math.max(-0.015, input.lookY * 0.0003)) * params.lookLag * damp;

  out.x = breath + bobX + lagX;
  out.y = breath * 0.6 - bobY + lagY;
  out.z = bobY * 0.25;
  out.rotX = breathRoll + lagY * 0.8;
  out.rotY = -lagX * 0.8;
  out.rotZ = breathRoll + bobRoll;
  return out;
}
