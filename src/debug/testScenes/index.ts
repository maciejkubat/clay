import { benchmarkScene } from './benchmark';
import { primitivesScene } from './primitives';
import type { TestScene } from './types';

export type { TestScene } from './types';

/** All test scenes, by name. Add new scenes here and cover them in tests/visual. */
export const TEST_SCENES: Readonly<Record<string, TestScene>> = Object.fromEntries(
  [primitivesScene, benchmarkScene].map((scene) => [scene.name, scene]),
);
