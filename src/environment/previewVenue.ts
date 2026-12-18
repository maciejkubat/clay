import { Color, DirectionalLight, Fog, HemisphereLight } from 'three';
import type { Engine } from '@core/Engine';
import { TerrainSystem } from './terrain/TerrainSystem';

export const COUNTRYSIDE_TERRAIN = 'terrain/countryside/terrain_countryside.json';

/** Where the player stands: the middle of the shooting ground, looking north. */
export const DEFAULT_STAND = { x: 0, z: 40, yaw: 0, pitch: -0.04 };

/**
 * Loads the countryside terrain as the backdrop behind the menu, until venue loading
 * (US-1.5) and the menu flythrough (T-8.1.4) exist.
 *
 * The lights and fog here are TEMPORARY placeholders so the terrain is visible: the real
 * sun, sky and image-based lighting come with US-2.1, and aerial perspective with US-1.4.
 */
export async function loadPreviewVenue(engine: Engine): Promise<TerrainSystem> {
  const sky = new Color(0x9fb8d0);
  engine.scene.background = sky;
  engine.scene.fog = new Fog(sky, 250, 1400);

  const hemisphere = new HemisphereLight(0xc8dcff, 0x4a4030, 1.1);
  hemisphere.name = 'TemporaryHemisphereLight';
  const sun = new DirectionalLight(0xfff1dc, 2.6);
  sun.name = 'TemporarySun';
  sun.position.set(-300, 400, 200); // afternoon sun from the south-west
  engine.scene.add(hemisphere, sun);

  const terrainSystem =
    engine.systems.get<TerrainSystem>('terrain') ?? (await engine.systems.add(new TerrainSystem()));
  const terrain = await terrainSystem.load(COUNTRYSIDE_TERRAIN);

  engine.rig.setPosition(
    DEFAULT_STAND.x,
    terrain.data.getHeightAt(DEFAULT_STAND.x, DEFAULT_STAND.z),
    DEFAULT_STAND.z,
  );
  engine.rig.setYawPitch(DEFAULT_STAND.yaw, DEFAULT_STAND.pitch);
  return terrainSystem;
}
