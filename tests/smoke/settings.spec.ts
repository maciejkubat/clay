import { expect, test, type Page } from '@playwright/test';

/**
 * Settings persistence in real browsers (US-12.7), against the production build:
 * stored settings are loaded and applied by the engine, and bad data is repaired.
 */

async function bootWithStoredSettings(page: Page, raw: string): Promise<void> {
  await page.addInitScript((value) => {
    // Only seed once: later navigations must see what the game wrote back
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('clay.settings', value);
      sessionStorage.setItem('seeded', '1');
    }
  }, raw);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-game-state', 'menu', {
    timeout: 20_000,
  });
}

/** Canvas backing-store width relative to the CSS width = effective pixel ratio. */
function renderScale(page: Page): Promise<{ scale: number; expectedMax: number }> {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    return {
      scale: canvas.width / canvas.clientWidth,
      expectedMax: window.devicePixelRatio,
    };
  });
}

test('applies the stored pixel-ratio setting to the renderer', async ({ page }) => {
  await bootWithStoredSettings(
    page,
    JSON.stringify({ version: 1, settings: { graphics: { maxPixelRatio: 0.5 } } }),
  );
  const { scale } = await renderScale(page);
  expect(scale).toBeCloseTo(0.5, 1);
});

test('repairs out-of-range values and saves the cleaned settings', async ({ page }) => {
  await bootWithStoredSettings(
    page,
    JSON.stringify({ version: 1, settings: { audio: { master: 7 }, bogus: { x: 1 } } }),
  );
  const stored = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('clay.settings')!) as {
        version: number;
        settings: Record<string, Record<string, unknown>>;
      },
  );
  expect(stored.version).toBe(1);
  expect(stored.settings.audio!.master).toBe(1); // clamped to the schema maximum
  expect(stored.settings.bogus).toBeUndefined(); // unknown section dropped
  expect(stored.settings.graphics!.preset).toBe('high'); // missing values filled with defaults
});

test('boots with defaults on corrupt settings and keeps a backup', async ({ page }) => {
  await bootWithStoredSettings(page, '{definitely not json');
  const { scale, expectedMax } = await renderScale(page);
  expect(scale).toBeCloseTo(Math.min(expectedMax, 2), 1); // default maxPixelRatio 2
  const backup = await page.evaluate(() => localStorage.getItem('clay.settings.corrupt'));
  expect(backup).toBe('{definitely not json');
});
