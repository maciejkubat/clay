import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openScene, type BenchmarkResult } from '../helpers';

/**
 * Performance benchmark (T-12.5.7): runs the `benchmark` test scene for a fixed number of
 * frames with synthetic time and compares frame times with the baseline for this machine.
 *
 * Frame time = simulation + update + render + GPU sync (SwiftShader), measured in the page.
 * Baselines are per environment (PERF_BASELINE_KEY, default `<os>-<arch>`), because CI
 * runners and developer machines differ. Update after an accepted change or on a new machine:
 * `npm run test:perf:update`.
 */

interface Baseline {
  median: number;
  p95: number;
  drawCalls: number;
  recorded: string;
}

const BASELINE_FILE = fileURLToPath(new URL('./baseline.json', import.meta.url));
const KEY = process.env.PERF_BASELINE_KEY ?? `${process.platform}-${process.arch}`;

/** Allowed slowdown before failing. Generous, because shared machines are noisy. */
const TOLERANCE = { medianRatio: 1.3, medianSlackMs: 1, p95Ratio: 1.5, p95SlackMs: 2 };

function readBaselines(): Record<string, Baseline> {
  try {
    return JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Record<string, Baseline>;
  } catch {
    return {};
  }
}

test('benchmark scene stays within the frame-time baseline', async ({ page }, testInfo) => {
  await openScene(page, 'benchmark', 1);
  const result: BenchmarkResult = await page.evaluate(() =>
    window.__clayTest!.benchmark({ frames: 120, warmup: 20 }),
  );

  await testInfo.attach('benchmark.json', {
    body: JSON.stringify({ key: KEY, ...result }, null, 2),
    contentType: 'application/json',
  });
  console.log(`[perf] ${KEY}: ${JSON.stringify(result)}`);

  // Sanity: the scene rendered (the exact count is compared with the baseline below)
  expect(result.drawCalls, 'draw calls').toBeGreaterThan(100);

  const baselines = readBaselines();
  const update =
    testInfo.config.updateSnapshots === 'all' || testInfo.config.updateSnapshots === 'changed';
  if (update) {
    baselines[KEY] = {
      median: result.median,
      p95: result.p95,
      drawCalls: result.drawCalls,
      recorded: new Date().toISOString().slice(0, 10),
    };
    writeFileSync(BASELINE_FILE, `${JSON.stringify(baselines, null, 2)}\n`);
    testInfo.annotations.push({ type: 'baseline', description: `updated for ${KEY}` });
    return;
  }

  const baseline = baselines[KEY];
  if (!baseline) {
    testInfo.annotations.push({
      type: 'warning',
      description: `No perf baseline for "${KEY}". Record one with: npm run test:perf:update`,
    });
    test.skip(true, `no baseline for ${KEY}`);
    return;
  }

  expect(result.drawCalls, 'draw calls differ from baseline (workload changed?)').toBe(
    baseline.drawCalls,
  );
  const maxMedian = baseline.median * TOLERANCE.medianRatio + TOLERANCE.medianSlackMs;
  const maxP95 = baseline.p95 * TOLERANCE.p95Ratio + TOLERANCE.p95SlackMs;
  expect(result.median, `median frame time (baseline ${baseline.median} ms)`).toBeLessThanOrEqual(
    maxMedian,
  );
  expect(result.p95, `p95 frame time (baseline ${baseline.p95} ms)`).toBeLessThanOrEqual(maxP95);
});
