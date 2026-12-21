import { expect, test, type Page } from '@playwright/test';

/**
 * Controls panel (US-9.1) in every browser, against the production build: mouse settings
 * and key rebinding work, conflicts are explained, and everything persists across reloads.
 */

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-game-state', 'menu', {
    timeout: 20_000,
  });
}

const slot = (page: Page, action: string, index: number) =>
  page.locator(`.controls-panel .slot[data-action="${action}"][data-slot="${index}"]`);

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'mouse and keyboard controls');

  test('rebinds a key and keeps it after a reload', async ({ page }) => {
    await boot(page);
    await page.getByTestId('open-controls').click();
    const panel = page.getByTestId('controls-panel');
    await expect(panel).toBeVisible();
    await expect(slot(page, 'pull', 0)).toHaveText('Space');

    await slot(page, 'pull', 0).click();
    await expect(slot(page, 'pull', 0)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('KeyE');
    await expect(slot(page, 'pull', 0)).toHaveText('E');
    await expect(slot(page, 'pull', 0)).toHaveAttribute('aria-pressed', 'false');

    await slot(page, 'fire', 1).click();
    await slot(page, 'fire', 1).click({ button: 'middle' });
    await expect(slot(page, 'fire', 1)).toHaveText('Middle Mouse');

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(panel).toBeHidden();

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-game-state', 'menu', {
      timeout: 20_000,
    });
    await page.getByTestId('open-controls').click();
    await expect(slot(page, 'pull', 0)).toHaveText('E');
    await expect(slot(page, 'fire', 1)).toHaveText('Middle Mouse');
  });

  test('moves a conflicting binding and says so', async ({ page }) => {
    await boot(page);
    await page.getByTestId('open-controls').click();
    await slot(page, 'reload', 0).click();
    await page.keyboard.press('Space');
    await expect(slot(page, 'reload', 0)).toHaveText('Space');
    await expect(slot(page, 'pull', 0)).toHaveText('—');
    await expect(page.getByTestId('controls-status')).toContainText('Space moved from');

    await page.getByRole('button', { name: 'Reset to defaults' }).click();
    await expect(slot(page, 'pull', 0)).toHaveText('Space');
    await expect(slot(page, 'reload', 0)).toHaveText('R');
  });

  test('Esc cancels a capture first, then closes the panel; reserved keys are refused', async ({
    page,
  }) => {
    await boot(page);
    await page.getByTestId('open-controls').click();
    const panel = page.getByTestId('controls-panel');

    await slot(page, 'pause', 0).click();
    await page.keyboard.press('F5');
    await expect(page.getByTestId('controls-status')).toContainText("can't be bound");
    await page.keyboard.press('Escape');
    await expect(panel).toBeVisible();
    await expect(slot(page, 'pause', 0)).toHaveText('P');

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });

  test('saves mouse sensitivity and invert-Y in the settings', async ({ page }) => {
    await boot(page);
    await page.getByTestId('open-controls').click();
    // fill() doesn't support range inputs: set the value like a drag would
    await page
      .locator('input[data-setting="mouseSensitivity"]')
      .evaluate((el: HTMLInputElement) => {
        el.value = '2.5';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await page.getByLabel('Invert vertical look').check();
    await page.getByLabel('Raw mouse input').uncheck();
    await expect(page.locator('output[data-output="mouseSensitivity"]')).toHaveText('2.50');
    await page.getByRole('button', { name: 'Done' }).click();

    // Settings are saved on a short debounce
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const stored = JSON.parse(localStorage.getItem('clay.settings') ?? '{}') as {
              settings?: { controls?: Record<string, unknown> };
            };
            return stored.settings?.controls;
          }),
        { timeout: 30_000 },
      )
      .toMatchObject({ mouseSensitivity: 2.5, invertY: true, rawInput: false });
  });
});

test('touch-only devices get no mouse controls button', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile emulation only');
  await boot(page);
  await expect(page.getByTestId('open-controls')).toHaveCount(0);
});
