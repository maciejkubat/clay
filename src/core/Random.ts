/**
 * Seeded pseudo-random generator (mulberry32).
 *
 * All gameplay randomness (trap release delay, target angles, gusts, fragment scatter) must
 * use an instance of this class rather than `Math.random()`, so that a round can be replayed
 * from its seed and recorded inputs (US-6.6).
 */
export class Random {
  private state: number;

  constructor(seed: number = Random.randomSeed()) {
    this.state = seed >>> 0;
  }

  /** A fresh, non-deterministic 32-bit seed for starting a new round. */
  static randomSeed(): number {
    return (Math.random() * 0x1_0000_0000) >>> 0;
  }

  /** Current internal state. Store it to resume the sequence later with `setState()`. */
  getState(): number {
    return this.state;
  }

  setState(state: number): void {
    this.state = state >>> 0;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Uniform integer in [min, max] (both inclusive). */
  int(min: number, max: number): number {
    return Math.floor(this.range(Math.ceil(min), Math.floor(max) + 1));
  }

  /** True with the given probability (0..1). */
  chance(probability: number): boolean {
    return this.next() < probability;
  }

  /** -1 or 1. */
  sign(): -1 | 1 {
    return this.next() < 0.5 ? -1 : 1;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('Random.pick: empty array');
    return items[Math.floor(this.next() * items.length)] as T;
  }

  /** Normally distributed value (Box-Muller). */
  gaussian(mean = 0, stdDev = 1): number {
    const u = 1 - this.next(); // (0, 1], avoids log(0)
    const v = this.next();
    return mean + stdDev * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** In-place Fisher-Yates shuffle. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [items[i], items[j]] = [items[j] as T, items[i] as T];
    }
    return items;
  }

  /**
   * Independent child generator derived from this one. Use a fork per subsystem (e.g. wind,
   * fragments) so that adding random calls in one subsystem doesn't shift the sequence of another.
   */
  fork(): Random {
    return new Random(Math.floor(this.next() * 0x1_0000_0000));
  }
}
