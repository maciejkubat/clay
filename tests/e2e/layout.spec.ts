import { expect, test } from '@playwright/test';
import type { Game } from '../../src/core/Game';
import type { TerrainSystem } from '../../src/environment/terrain/TerrainSystem';
import type { VenueLayoutSystem } from '../../src/environment/layout/VenueLayout';

declare global {
  interface Window {
    clay: Game;
  }
}

/**
 * Venue layout runtime check (US-1.2, T-1.2.8): the countryside layout JSON loads, GLB
 * structures/props are placed on the terrain, LOD meshes become THREE.LOD objects and
 * debris scatter is present.
 */
test('loads the countryside range layout onto the terrain', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/?preview=layout');
  await page.waitForFunction(
    () => {
      const layout = window.clay?.engine.systems.get<VenueLayoutSystem>('venue-layout');
      return (layout?.itemCount ?? 0) > 50;
    },
    undefined,
    { timeout: 60_000 },
  );

  const info = await page.evaluate(() => {
    const system = window.clay.engine.systems.get<VenueLayoutSystem>('venue-layout')!;
    let lods = 0;
    let meshes = 0;
    let shadowCasters = 0;
    let shadowReceivers = 0;
    let debris = 0;
    system.object!.traverse((object) => {
      const entry = object as typeof object & { isLOD?: boolean; isMesh?: boolean };
      if (entry.isLOD) lods++;
      if (entry.isMesh) {
        meshes++;
        if (object.castShadow) shadowCasters++;
        if (object.receiveShadow) shadowReceivers++;
      }
      if (object.userData.kind === 'debris_scatter') debris++;
    });
    const terrain = window.clay.engine.systems.get<TerrainSystem>('terrain')!;
    const trapHouse = system.object!.children.find(
      (object) => object.userData.kind === 'trap_house',
    );
    return {
      count: system.itemCount,
      lods,
      meshes,
      shadowCasters,
      shadowReceivers,
      debris,
      trapHouse: trapHouse
        ? {
            x: trapHouse.position.x,
            y: trapHouse.position.y,
            z: trapHouse.position.z,
            ground: terrain.getHeightAt(trapHouse.position.x, trapHouse.position.z),
          }
        : undefined,
    };
  });

  expect(info.count).toBeGreaterThan(50);
  expect(info.lods).toBeGreaterThan(10);
  expect(info.meshes).toBeGreaterThan(50);
  expect(info.shadowCasters).toBe(info.meshes);
  expect(info.shadowReceivers).toBe(info.meshes);
  expect(info.debris).toBeGreaterThan(10);
  expect(info.trapHouse).toBeDefined();
  expect(info.trapHouse!.x).toBeCloseTo(0, 5);
  expect(info.trapHouse!.z).toBeCloseTo(25, 5);
  expect(info.trapHouse!.y).toBeCloseTo(info.trapHouse!.ground, 3);
  expect(errors).toEqual([]);
});
