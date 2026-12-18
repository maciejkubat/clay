import { describe, expect, it } from 'vitest';
import { Random } from './Random';

describe('Random', () => {
  it('produces the same sequence for the same seed', () => {
    const a = new Random(12345);
    const b = new Random(12345);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it('produces different sequences for different seeds', () => {
    const a = new Random(1);
    const b = new Random(2);
    expect(a.next()).not.toBe(b.next());
  });

  it('matches the reference mulberry32 output', () => {
    // Guards against accidental algorithm changes, which would break saved replays
    const rng = new Random(42);
    expect([rng.next(), rng.next(), rng.next()]).toEqual([
      0.6011037519201636, 0.44829055899754167, 0.8524657934904099,
    ]);
  });

  it('keeps values within their ranges', () => {
    const rng = new Random(7);
    for (let i = 0; i < 10_000; i++) {
      const f = rng.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const r = rng.range(-2, 3);
      expect(r).toBeGreaterThanOrEqual(-2);
      expect(r).toBeLessThan(3);
      const n = rng.int(1, 6);
      expect(Number.isInteger(n) && n >= 1 && n <= 6).toBe(true);
    }
  });

  it('hits every integer in an inclusive range', () => {
    const rng = new Random(99);
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(rng.int(1, 6));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('can save and restore its state', () => {
    const rng = new Random(5);
    rng.next();
    const state = rng.getState();
    const expected = [rng.next(), rng.next()];
    rng.setState(state);
    expect([rng.next(), rng.next()]).toEqual(expected);
  });

  it('forks independent, deterministic child generators', () => {
    const a = new Random(10).fork();
    const b = new Random(10).fork();
    expect(a.next()).toBe(b.next());
  });

  it('produces roughly normal values', () => {
    const rng = new Random(3);
    const n = 20_000;
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < n; i++) {
      const v = rng.gaussian(10, 2);
      sum += v;
      sumSq += v * v;
    }
    const mean = sum / n;
    const stdDev = Math.sqrt(sumSq / n - mean * mean);
    expect(mean).toBeCloseTo(10, 1);
    expect(stdDev).toBeCloseTo(2, 1);
  });

  it('pick() throws on an empty array, shuffle() keeps all items', () => {
    const rng = new Random(1);
    expect(() => rng.pick([])).toThrow(RangeError);
    expect(rng.shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});
