import { expect, test } from '@playwright/test';
import type { Game } from '../../src/core/Game';
import type { GrassSystem } from '../../src/environment/vegetation/GrassSystem';
import type { TreeScatterSystem } from '../../src/environment/vegetation/TreeScatterSystem';

declare global {
  interface Window {
    clay: Game;
  }
}

/**
 * Dense vegetation runtime check (US-1.3): the grass system draws at least 100k instanced
 * blades on High, the tree scatter has real LOD trees + far billboards + bushes, and foliage
 * materials are wind-animated/alpha-to-coverage while the scene has no console errors.
 */
test('loads dense grass, trees, bushes and wind at runtime', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/?preview=vegetation');
  await page.waitForFunction(
    () => {
      const game = window.clay;
      if (!game) return false;
      const grass = game.engine.systems.get<GrassSystem>('grass');
      const trees = game.engine.systems.get<TreeScatterSystem>('tree-scatter');
      return (grass?.bladeCount ?? 0) >= 100_000 && (trees?.nearTrees ?? 0) > 0;
    },
    undefined,
    { timeout: 90_000 },
  );

  const info = await page.evaluate(() => {
    const game = window.clay;
    const grass = game.engine.systems.get<GrassSystem>('grass')!;
    const trees = game.engine.systems.get<TreeScatterSystem>('tree-scatter')!;
    const wind = game.engine.systems.get('wind') as
      { uniforms: { uWindStrength: { value: number } } } | undefined;
    let grassChunks = 0;
    let grassShadowCasters = 0;
    let grassShadowReceivers = 0;
    grass.object?.traverse((object) => {
      if ((object as { isInstancedMesh?: boolean }).isInstancedMesh) {
        grassChunks++;
        if (object.castShadow) grassShadowCasters++;
        if (object.receiveShadow) grassShadowReceivers++;
      }
    });
    let treeLods = 0;
    let billboards = 0;
    let sprites = 0;
    let treeShadowCasters = 0;
    trees.object?.traverse((object) => {
      const entry = object as typeof object & {
        isLOD?: boolean;
        isInstancedMesh?: boolean;
        isSprite?: boolean;
        isMesh?: boolean;
      };
      if (entry.isLOD) treeLods++;
      if (entry.isInstancedMesh) billboards++;
      if (entry.isSprite) sprites++;
      if (entry.isMesh && object.castShadow) treeShadowCasters++;
    });
    let nearestTreeDistance = Infinity;
    trees.object?.traverse((object) => {
      if ((object as { isLOD?: boolean }).isLOD) {
        nearestTreeDistance = Math.min(
          nearestTreeDistance,
          Math.hypot(object.position.x, object.position.z - 40),
        );
      }
    });
    return {
      blades: grass.bladeCount,
      grassChunks,
      grassShadowCasters,
      grassShadowReceivers,
      rangeTrees: trees.rangeTrees,
      nearTrees: trees.nearTrees,
      farBillboards: trees.farBillboards,
      bushes: trees.bushes,
      treeLods,
      billboardMeshes: billboards,
      sprites,
      treeShadowCasters,
      nearestTreeDistance,
      windStrength: wind?.uniforms.uWindStrength.value ?? 0,
    };
  });

  expect(info.blades).toBeGreaterThanOrEqual(100_000);
  expect(info.grassChunks).toBeGreaterThanOrEqual(9);
  expect(info.grassShadowCasters).toBe(info.grassChunks);
  expect(info.grassShadowReceivers).toBe(info.grassChunks);
  expect(info.rangeTrees).toBeGreaterThanOrEqual(10);
  expect(info.nearTrees).toBeGreaterThanOrEqual(info.rangeTrees);
  expect(info.nearestTreeDistance).toBeLessThan(60);
  expect(info.farBillboards).toBeGreaterThan(0);
  expect(info.bushes).toBeGreaterThan(0);
  expect(info.treeLods).toBeGreaterThanOrEqual(info.nearTrees);
  expect(info.billboardMeshes).toBeGreaterThan(0);
  expect(info.treeShadowCasters).toBeGreaterThanOrEqual(info.nearTrees);
  expect(info.windStrength).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
