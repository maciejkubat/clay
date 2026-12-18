import { benchmarkScene } from './benchmark';
import { calibrationScene } from './calibration';
import { primitivesScene } from './primitives';
import { terrainScene } from './terrain';
import type { TestScene } from './types';

export type { TestScene } from './types';

/** All test scenes, by name. Add new scenes here and cover them in tests/visual. */
export const TEST_SCENES: Readonly<Record<string, TestScene>> = Object.fromEntries(
  [primitivesScene, benchmarkScene, terrainScene, calibrationScene].map((scene) => [
    scene.name,
    scene,
  ]),
);
