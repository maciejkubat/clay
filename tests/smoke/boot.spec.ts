import { expect, test, type Page } from '@playwright/test';

/**
 * Cross-browser smoke test (T-12.6.4) against the real production build: the game boots to
 * the menu with WebGL 2 and no errors, and browsers without WebGL 2 get the fallback page.
 * Runs in Chrome, Edge, Firefox, WebKit (Safari engine) and mobile emulation; see the smoke-*
 * projects in playwright.config.ts. Real-device checks are in docs/qa/cross-browser-checklist.md.
 */

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`);
  });
  return errors;
}

test('boots to the menu with WebGL 2 and no errors', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('data-game-state', 'menu', {
    timeout: 20_000,
  });
  const canvas = page.locator('canvas[data-engine]');
  await expect(canvas).toBeVisible();

  const info = await page.evaluate(() => {
    const el = document.querySelector('canvas')!;
    // Returns the context three.js already created (same type), or null if it's not WebGL 2
    const gl = el.getContext('webgl2');
    return {
      webgl2: gl !== null,
      width: el.width,
      height: el.height,
      debugTools: !!document.querySelector('.lil-gui, .debug-stats'),
      clayGlobal: 'clay' in window,
    };
  });
  expect(info.webgl2, 'game canvas uses WebGL 2').toBe(true);
  expect(info.width).toBeGreaterThan(0);
  expect(info.height).toBeGreaterThan(0);
  expect(info.debugTools, 'debug UI must not ship in production').toBe(false);
  expect(info.clayGlobal, 'window.clay must not exist in production').toBe(false);
  expect(errors, 'console/page errors').toEqual([]);
});

test('shows the unsupported-browser page without WebGL 2', async ({ page }) => {
  // Simulate a browser without WebGL 2 (disabled, blocklisted GPU or too old)
  await page.addInitScript(() => {
    // Called with .call(this) below, so the unbound reference is intended
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === 'webgl2') return null;
      return (original as (...a: unknown[]) => unknown).call(this, type, ...args);
    } as typeof original;
  });
  const errors = collectErrors(page);
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('data-game-state', 'unsupported');
  const screen = page.getByTestId('unsupported');
  await expect(screen).toBeVisible();
  await expect(screen.getByRole('heading')).toHaveText("Your browser can't run Clay Shooting 3D");
  await expect(screen).toContainText('WebGL 2 is not available');
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(errors).toEqual([]);
});
