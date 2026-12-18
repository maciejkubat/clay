import { expect, test, type Page } from '@playwright/test';
import type { Game } from '../../src/core/Game';

/**
 * Keyboard/mouse input end to end (US-9.1), in the e2e build where `window.clay` exposes the
 * game: real browser events reach actions, the pointer locks for aiming and mouse movement
 * turns the camera.
 */

declare global {
  interface Window {
    clay: Game;
  }
}

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-game-state', 'menu', {
    timeout: 30_000,
  });
}

test('keys drive actions, latched for a whole frame', async ({ page }) => {
  await boot(page);
  await page.locator('canvas[data-engine]').focus();

  await page.keyboard.down('Space');
  expect(await page.evaluate(() => window.clay.input.state.isDown('pull'))).toBe(true);
  // Seen by gameplay in the next frame
  const pressed = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(window.clay.input.state.isDown('pull'))),
        ),
      ),
  );
  expect(pressed).toBe(true);
  await page.keyboard.up('Space');
  expect(await page.evaluate(() => window.clay.input.state.isDown('pull'))).toBe(false);

  // Unbound keys do nothing, and Space didn't scroll the page
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('rebinding in the Controls panel changes which key fires the action', async ({ page }) => {
  await boot(page);
  await page.getByTestId('open-controls').click();
  await page.locator('.slot[data-action="reload"][data-slot="0"]').click();
  await page.keyboard.press('KeyT');
  // Input is suspended while the panel is open
  await page.keyboard.down('KeyT');
  expect(await page.evaluate(() => window.clay.input.state.isDown('reload'))).toBe(false);
  await page.keyboard.up('KeyT');
  await page.getByRole('button', { name: 'Done' }).click();

  await page.keyboard.down('KeyT');
  expect(await page.evaluate(() => window.clay.input.state.isDown('reload'))).toBe(true);
  await page.keyboard.up('KeyT');
  await page.keyboard.down('KeyR');
  expect(await page.evaluate(() => window.clay.input.state.isDown('reload'))).toBe(false);
  await page.keyboard.up('KeyR');
});

test('clicking the canvas locks the pointer and mouse movement turns the camera', async ({
  page,
}) => {
  await boot(page);
  const canvas = page.locator('canvas[data-engine]');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await canvas.click();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.pointerLockElement === document.querySelector('canvas[data-engine]'),
      ),
    )
    .toBe(true);
  expect(await page.evaluate(() => window.clay.input.pointerLocked)).toBe(true);

  const before = await page.evaluate(() => window.clay.engine.rig.yaw);
  // Several moves: the first event after locking is ignored on purpose (spike filter)
  for (let i = 1; i <= 5; i++) {
    await page.mouse.move(box.x + box.width / 2 + i * 20, box.y + box.height / 2);
  }
  await expect
    .poll(() => page.evaluate(() => window.clay.engine.rig.yaw))
    .toBeLessThan(before - 0.01); // mouse right = turn right = negative yaw

  // Esc releases the lock in real browsers; synthetic key events can't, so use the API
  await page.evaluate(() => document.exitPointerLock());
  await expect.poll(() => page.evaluate(() => window.clay.input.pointerLocked)).toBe(false);
});
