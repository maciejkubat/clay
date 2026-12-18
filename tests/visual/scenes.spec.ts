import { expect, test } from '@playwright/test';
import { openScene } from '../helpers';

/**
 * Visual regression (T-12.5.6): deterministic test scenes rendered with a fixed seed, camera
 * and viewport, compared against baselines in __screenshots__/.
 *
 * After an intentional rendering change, review the diff in the HTML report, then run
 * `npm run test:visual:update` and commit the new baselines.
 */

test('primitives scene matches baseline', async ({ page }) => {
  await openScene(page, 'primitives', 1);
  await expect(page.locator('canvas')).toHaveScreenshot('primitives.png');
});

test('primitives scene after simulated frames matches baseline', async ({ page }) => {
  await openScene(page, 'primitives', 1);
  // Runs game loop + systems with synthetic time; must stay deterministic
  await page.evaluate(() => window.__clayTest!.step(120));
  await expect(page.locator('canvas')).toHaveScreenshot('primitives-120-frames.png');
});

test('a different seed produces a different scene', async ({ page }) => {
  await openScene(page, 'primitives', 2);
  const seed2 = await page.locator('canvas').screenshot();
  await openScene(page, 'primitives', 1);
  const seed1 = await page.locator('canvas').screenshot();
  expect(seed1.equals(seed2)).toBe(false);
});

test('the same seed renders identically twice', async ({ page }) => {
  await openScene(page, 'primitives', 7);
  const first = await page.locator('canvas').screenshot();
  await openScene(page, 'primitives', 7);
  const second = await page.locator('canvas').screenshot();
  expect(first.equals(second)).toBe(true);
});

test('benchmark scene matches baseline after a fixed number of frames', async ({ page }) => {
  await openScene(page, 'benchmark', 1);
  await page.evaluate(() => window.__clayTest!.step(60));
  // Heavy for software rendering: allow more time to capture a stable screenshot
  await expect(page.locator('canvas')).toHaveScreenshot('benchmark-60-frames.png', {
    timeout: 30_000,
  });
});

test('terrain scene matches baseline (shaded and LOD view)', async ({ page }) => {
  await openScene(page, 'terrain', 1);
  await page.evaluate(() => window.__clayTest!.step(2));
  await expect(page.locator('canvas')).toHaveScreenshot('terrain.png', { timeout: 30_000 });

  // LOD debug view: catches selection and morphing regressions
  await page.evaluate(() => {
    const engine = (window as unknown as { clay: { engine: TerrainEngine } }).clay.engine;
    const material = engine.systems.get('terrain').terrain.material;
    material.params.debugView = 1;
    material.syncParams();
    window.__clayTest!.step(1);
  });
  await expect(page.locator('canvas')).toHaveScreenshot('terrain-lod.png', { timeout: 30_000 });
});

/** Just enough typing to reach the terrain material from the page. */
interface TerrainEngine {
  systems: {
    get(name: 'terrain'): {
      terrain: { material: { params: { debugView: number }; syncParams(): void } };
    };
  };
}

test('unknown scenes fail with a clear message', async ({ page }) => {
  await page.goto('/?scene=does-not-exist');
  await expect(page.locator('body')).toHaveAttribute('data-test-error', /Unknown test scene/);
});

test('calibration scene matches baseline and meters the gray card to middle gray', async ({
  page,
}) => {
  await openScene(page, 'calibration', 1);
  await page.evaluate(() => window.__clayTest!.step(2));
  await expect(page.locator('canvas')).toHaveScreenshot('calibration.png', { timeout: 30_000 });

  // Read the flat 18% gray card's pixel straight after rendering (T-2.1.6): with exposure
  // metered for middle gray, it should come out near sRGB 118 (linear 0.18), lit by sun + sky
  const pixel = await page.evaluate(() => {
    type Vec = {
      x: number;
      y: number;
      z: number;
      set(...v: number[]): Vec;
      project(c: unknown): Vec;
    };
    const engine = (window as unknown as { clay: { engine: CalibrationEngine } }).clay.engine;
    const camera = engine.rig.activeCamera;
    const card = new (camera.position.constructor as new () => Vec)()
      .set(-1.3, 0.92, -4)
      .project(camera);
    const canvas = engine.renderer.domElement;
    const x = Math.round(((card.x + 1) / 2) * canvas.width);
    const y = Math.round(((card.y + 1) / 2) * canvas.height); // GL origin is bottom-left
    window.__clayTest!.renderFrame();
    const gl = engine.renderer.getContext();
    const out = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return Array.from(out.slice(0, 3));
  });
  test.info().annotations.push({ type: 'gray card sRGB', description: pixel.join(', ') });
  console.log(`[calibration] gray card sRGB ${pixel.join(', ')}`);
  const [r, g, b] = pixel as [number, number, number];
  const gray = (r + g + b) / 3;
  expect(gray, `gray card pixel ${pixel.join(',')}`).toBeGreaterThan(100);
  expect(gray, `gray card pixel ${pixel.join(',')}`).toBeLessThan(140);
  expect(Math.max(r, g, b) - Math.min(r, g, b), 'gray card should stay neutral').toBeLessThan(20);
});

/** Just enough typing to read a pixel through the engine from the page. */
interface CalibrationEngine {
  rig: { activeCamera: { position: object } };
  renderer: { domElement: HTMLCanvasElement; getContext(): WebGL2RenderingContext };
}
