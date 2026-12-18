import { Color, Fog } from 'three';
import type { Engine } from '@core/Engine';
import { DEFAULT_SKY, LightingSystem } from '@rendering/lighting/LightingSystem';
import { loadVenueLayout } from './layout/VenueLayout';
import { TerrainSystem } from './terrain/TerrainSystem';

export const COUNTRYSIDE_TERRAIN = 'terrain/countryside/terrain_countryside.json';
export const COUNTRYSIDE_LAYOUT = 'venues/countryside/layout.json';

/** Where the player stands: the middle of the shooting ground, looking north. */
export const DEFAULT_STAND = { x: 0, z: 40, yaw: 0, pitch: -0.04 };

/** Adds the lighting system if needed and loads the default HDR sky (US-2.1). */
export async function setupLighting(engine: Engine): Promise<LightingSystem> {
  const lighting =
    engine.systems.get<LightingSystem>('lighting') ??
    (await engine.systems.add(new LightingSystem()));
  await lighting.loadSky(DEFAULT_SKY);
  return lighting;
}

export interface PreviewVenueOptions {
  /** Load the countryside range layout (US-1.2). Default true. */
  layout?: boolean;
}

/**
 * Loads the countryside venue (terrain + sky lighting + range layout) as the backdrop behind
 * the menu, until venue loading (US-1.5) and the menu flythrough (T-8.1.4) exist.
 *
 * The fog is a stand-in for aerial perspective (US-1.4); its color is the sky's measured
 * horizon radiance, so distant terrain blends into the real sky.
 */
export async function loadPreviewVenue(
  engine: Engine,
  options: PreviewVenueOptions = {},
): Promise<TerrainSystem> {
  engine.scene.fog = new Fog(new Color(0x9fb8d0), 300, 1600);

  const terrainSystem =
    engine.systems.get<TerrainSystem>('terrain') ?? (await engine.systems.add(new TerrainSystem()));
  const [terrain] = await Promise.all([
    terrainSystem.load(COUNTRYSIDE_TERRAIN),
    setupLighting(engine),
  ]);

  engine.rig.setPosition(
    DEFAULT_STAND.x,
    terrain.data.getHeightAt(DEFAULT_STAND.x, DEFAULT_STAND.z),
    DEFAULT_STAND.z,
  );
  engine.rig.setYawPitch(DEFAULT_STAND.yaw, DEFAULT_STAND.pitch);
  if (options.layout !== false) {
    await loadVenueLayout(engine, terrainSystem, COUNTRYSIDE_LAYOUT);
  }
  return terrainSystem;
}
