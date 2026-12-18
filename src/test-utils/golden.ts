import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect } from 'vitest';

/** Named numeric series, e.g. `{ x: [...], y: [...], z: [...] }` or scalar results. */
export type GoldenData = Record<string, number | readonly number[]>;

export interface GoldenOptions {
  /** Allowed absolute difference. Default 1e-6. */
  absolute?: number;
  /** Allowed difference relative to the golden value. Default 1e-6. */
  relative?: number;
  /** Folder for golden files. Default: `__golden__/<test file name>/` next to the test. */
  dir?: string;
  /** Override update behaviour (default: follows Vitest's snapshot mode). */
  update?: 'all' | 'new' | 'none';
}

interface SnapshotStateLike {
  _updateSnapshot?: 'all' | 'new' | 'none';
}

/** Vitest's snapshot update mode: 'all' with `-u`, 'none' in CI, otherwise 'new'. */
function updateMode(): 'all' | 'new' | 'none' {
  // Private Vitest field; stable across versions, but read defensively
  const state = expect.getState().snapshotState as unknown as SnapshotStateLike | undefined;
  return state?._updateSnapshot ?? 'new';
}

function goldenPath(name: string, dir?: string): string {
  if (dir) return join(dir, `${name}.json`);
  const testPath = expect.getState().testPath;
  if (!testPath) throw new Error('expectGolden: no test path; pass options.dir');
  return join(dirname(testPath), '__golden__', basename(testPath), `${name}.json`);
}

function toArrays(data: GoldenData): Record<string, number[]> {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      typeof value === 'number' ? [value] : [...value],
    ]),
  );
}

/**
 * Compares numeric results with a stored "golden" file, within a float tolerance
 * (deterministic simulations: clay trajectories, shot patterns, scoring tables).
 *
 * - First run writes the file (commit it). In CI a missing file fails the test.
 * - After an intentional change, rewrite with `npm run test:update` (`vitest run -u`).
 */
export function expectGolden(name: string, data: GoldenData, options: GoldenOptions = {}): void {
  const file = goldenPath(name, options.dir);
  const mode = options.update ?? updateMode();
  const actual = toArrays(data);

  if (!existsSync(file) || mode === 'all') {
    if (mode === 'none') {
      throw new Error(`Golden file missing: ${file}. Run the tests locally and commit it.`);
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`);
    return;
  }

  const golden = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number[]>;
  const absolute = options.absolute ?? 1e-6;
  const relative = options.relative ?? 1e-6;
  const problems: string[] = [];

  const keys = new Set([...Object.keys(golden), ...Object.keys(actual)]);
  for (const key of keys) {
    const want = golden[key];
    const got = actual[key];
    if (!want || !got) {
      problems.push(`"${key}" is ${want ? 'missing from the result' : 'not in the golden file'}`);
      continue;
    }
    if (want.length !== got.length) {
      problems.push(`"${key}" has ${got.length} values, golden has ${want.length}`);
      continue;
    }
    for (let i = 0; i < want.length; i++) {
      const diff = Math.abs(got[i]! - want[i]!);
      if (!(diff <= absolute + relative * Math.abs(want[i]!))) {
        problems.push(
          `"${key}"[${i}]: got ${got[i]}, golden ${want[i]} (diff ${diff.toExponential(2)})`,
        );
        if (problems.length >= 10) break;
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(
      `Result differs from golden file ${file}:\n  - ${problems.join('\n  - ')}\n` +
        'If the change is intended, update it with: npm run test:update',
    );
  }
}
