import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { expectGolden } from './golden';

let dir: string;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), 'golden-'));
  return dir;
}

describe('expectGolden', () => {
  it('writes the golden file on first run, then compares against it', () => {
    const d = tempDir();
    const trajectory = { x: [0, 1.5, 3], y: [1, 2.25, 2.5], flightTime: 2.75 };
    expectGolden('trajectory', trajectory, { dir: d, update: 'new' });
    expect(existsSync(join(d, 'trajectory.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(d, 'trajectory.json'), 'utf8'))).toEqual({
      x: [0, 1.5, 3],
      y: [1, 2.25, 2.5],
      flightTime: [2.75],
    });
    expect(() => expectGolden('trajectory', trajectory, { dir: d, update: 'new' })).not.toThrow();
  });

  it('accepts differences within tolerance and rejects larger ones', () => {
    const d = tempDir();
    expectGolden('t', { v: [1, 100] }, { dir: d, update: 'new' });
    expect(() =>
      expectGolden('t', { v: [1 + 1e-9, 100 + 1e-5] }, { dir: d, update: 'new' }),
    ).not.toThrow();
    expect(() => expectGolden('t', { v: [1.001, 100] }, { dir: d, update: 'new' })).toThrow(
      /"v"\[0\]: got 1.001, golden 1/,
    );
    expect(() =>
      expectGolden('t', { v: [1.001, 100] }, { dir: d, update: 'new', absolute: 0.01 }),
    ).not.toThrow();
  });

  it('reports missing keys, extra keys and length changes', () => {
    const d = tempDir();
    expectGolden('t', { a: [1, 2], b: 3 }, { dir: d, update: 'new' });
    expect(() => expectGolden('t', { a: [1, 2, 3], c: 4 }, { dir: d, update: 'new' })).toThrow(
      /"a" has 3 values, golden has 2[\s\S]*"b" is missing[\s\S]*"c" is not in the golden file/,
    );
  });

  it('treats NaN as a mismatch', () => {
    const d = tempDir();
    expectGolden('t', { v: [1] }, { dir: d, update: 'new' });
    expect(() => expectGolden('t', { v: [Number.NaN] }, { dir: d, update: 'new' })).toThrow();
  });

  it('rewrites in update mode and refuses to create files in CI mode', () => {
    const d = tempDir();
    expectGolden('t', { v: [1] }, { dir: d, update: 'new' });
    expectGolden('t', { v: [2] }, { dir: d, update: 'all' });
    expect(() => expectGolden('t', { v: [2] }, { dir: d, update: 'none' })).not.toThrow();
    expect(() => expectGolden('missing', { v: [1] }, { dir: d, update: 'none' })).toThrow(
      /Golden file missing/,
    );
  });

  it('stores files next to the test by default', () => {
    // Doesn't write: just checks the derived location through the CI-mode error message
    expect(() => expectGolden('nowhere', { v: [1] }, { update: 'none' })).toThrow(
      /__golden__[\\/]golden\.test\.ts[\\/]nowhere\.json/,
    );
  });
});
