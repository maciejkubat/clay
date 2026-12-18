import { expect, type Page } from '@playwright/test';
// Brings the `window.__clayTest` type into scope for page.evaluate() callbacks
import type {} from '../src/debug/testHarness';

export type { BenchmarkResult } from '../src/debug/testHarness';

/** Opens a test scene and waits until the harness reports it is ready. */
export async function openScene(page: Page, scene: string, seed = 1): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // Failed requests are reported below with their URL
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      errors.push(message.text());
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`);
  });

  await page.goto(`/?scene=${scene}&seed=${seed}`);
  const body = page.locator('body');
  try {
    await expect(body).toHaveAttribute('data-test-ready', 'true', { timeout: 30_000 });
  } catch (error) {
    const reason = await body.getAttribute('data-test-error');
    throw new Error(`Scene "${scene}" did not become ready: ${reason ?? errors.join('; ')}`, {
      cause: error,
    });
  }
  expect(errors, 'page errors').toEqual([]);
}
