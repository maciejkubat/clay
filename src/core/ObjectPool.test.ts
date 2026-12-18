import { describe, expect, it, vi } from 'vitest';
import { ObjectPool } from './ObjectPool';

interface Particle {
  id: number;
  alive: boolean;
}

function makePool(options: { initialSize?: number; maxSize?: number } = {}) {
  let nextId = 0;
  const create = vi.fn((): Particle => ({ id: nextId++, alive: false }));
  const reset = vi.fn((p: Particle) => {
    p.alive = false;
  });
  return { pool: new ObjectPool<Particle>({ create, reset, ...options }), create, reset };
}

describe('ObjectPool', () => {
  it('prewarms the initial size', () => {
    const { pool, create } = makePool({ initialSize: 5 });
    expect(create).toHaveBeenCalledTimes(5);
    expect(pool.freeCount).toBe(5);
    expect(pool.activeCount).toBe(0);
  });

  it('reuses released objects instead of creating new ones', () => {
    const { pool, create, reset } = makePool();
    const a = pool.acquire()!;
    pool.release(a);
    const b = pool.acquire()!;
    expect(b).toBe(a);
    expect(create).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
  });

  it('returns undefined when maxSize is reached', () => {
    const { pool } = makePool({ maxSize: 2 });
    expect(pool.acquire()).toBeDefined();
    expect(pool.acquire()).toBeDefined();
    expect(pool.acquire()).toBeUndefined();
  });

  it('ignores double release and foreign objects', () => {
    const { pool, reset } = makePool();
    const a = pool.acquire()!;
    pool.release(a);
    pool.release(a);
    pool.release({ id: 999, alive: true });
    expect(reset).toHaveBeenCalledOnce();
    expect(pool.freeCount).toBe(1);
  });

  it('allows releasing the current item while iterating', () => {
    const { pool } = makePool();
    const items = [pool.acquire()!, pool.acquire()!, pool.acquire()!, pool.acquire()!];
    items.forEach((p) => (p.alive = true));
    items[1]!.alive = false;
    items[3]!.alive = false;

    const visited: number[] = [];
    pool.forEachActive((p) => {
      visited.push(p.id);
      if (!p.alive) pool.release(p);
    });

    expect(visited.sort()).toEqual([0, 1, 2, 3]);
    expect(pool.activeCount).toBe(2);
    const remaining: number[] = [];
    pool.forEachActive((p) => remaining.push(p.id));
    expect(remaining.sort()).toEqual([0, 2]);
  });

  it('releaseAll() resets everything back to the free list', () => {
    const { pool, reset } = makePool();
    pool.acquire();
    pool.acquire();
    pool.releaseAll();
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(2);
    expect(reset).toHaveBeenCalledTimes(2);
  });

  it('clear() disposes all objects', () => {
    const { pool } = makePool({ initialSize: 2 });
    pool.acquire();
    const dispose = vi.fn();
    pool.clear(dispose);
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(pool.size).toBe(0);
  });
});
