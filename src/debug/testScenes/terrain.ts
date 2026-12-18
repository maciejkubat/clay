import { loadPreviewVenue } from '@environment/previewVenue';
import type { TestScene } from './types';

/**
 * Countryside terrain (US-1.1) from a fixed elevated viewpoint, covering several LOD levels,
 * the gravel path and the rocky northern hills. Uses the temporary preview lighting, so
 * expect a baseline update when US-2.1 replaces it.
 */
export const terrainScene: TestScene = {
  name: 'terrain',
  description: 'Countryside terrain, LOD and layer blending',
  async setup(engine) {
    // Terrain-only baseline: layout/vegetation are covered by their e2e tests (US-1.2/1.3)
    const terrainSystem = await loadPreviewVenue(engine, {
      layout: false,
      vegetation: false,
      weapon: false,
    });
    const terrain = terrainSystem.terrain!;
    const x = -40;
    const z = 230;
    engine.rig.setPosition(x, terrain.data.getHeightAt(x, z) + 25, z);
    engine.rig.setYawPitch(0.12, -0.16);
  },
};
