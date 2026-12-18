import type { Engine } from '@core/Engine';

/** A deterministic scene for visual regression and performance tests (`?scene=<name>`). */
export interface TestScene {
  name: string;
  description: string;
  /** Build the scene. Must only use `engine.rng` for randomness, so the seed fully defines it. */
  setup(engine: Engine): void | Promise<void>;
}
