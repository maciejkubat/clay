/** three.js layer ids (0-31). Cameras only render objects on layers they have enabled. */
export const RenderLayer = {
  /** Environment, targets, everything in the world. */
  World: 0,
  /** First-person shotgun and hands, drawn by the weapon camera so they never clip (T-3.1.4). */
  Weapon: 1,
  /** Debug helpers (trajectories, shot cones). Hidden in production. */
  Debug: 2,
} as const;

export type RenderLayer = (typeof RenderLayer)[keyof typeof RenderLayer];
