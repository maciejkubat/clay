export interface ObjectPoolOptions<T> {
  /** Creates a new instance when the pool is empty. */
  create: () => T;
  /** Restores an instance to a clean state when it is released. */
  reset?: (item: T) => void;
  /** Objects created up front, so allocation doesn't happen mid-round. */
  initialSize?: number;
  /**
   * Hard cap on live objects (free plus active). When reached, `acquire()` returns
   * `undefined`, so effects such as fragments or particles degrade gracefully instead of
   * allocating without limit.
   */
  maxSize?: number;
}

/**
 * Reuses objects (clays, fragments, particles, shells) to avoid GC pauses during gameplay
 * (US-10.2: no frame hitches over 33 ms).
 */
export class ObjectPool<T> {
  private readonly free: T[] = [];
  // Dense array plus index lookup: O(1) release and allocation-free iteration
  private readonly active: T[] = [];
  private readonly activeIndex = new Map<T, number>();
  private readonly create: () => T;
  private readonly reset: ((item: T) => void) | undefined;
  private readonly maxSize: number;

  constructor(options: ObjectPoolOptions<T>) {
    this.create = options.create;
    this.reset = options.reset;
    this.maxSize = options.maxSize ?? Infinity;
    this.prewarm(options.initialSize ?? 0);
  }

  get activeCount(): number {
    return this.active.length;
  }

  get freeCount(): number {
    return this.free.length;
  }

  get size(): number {
    return this.active.length + this.free.length;
  }

  /** Creates objects up front until the pool holds `count` objects (capped at `maxSize`). */
  prewarm(count: number): void {
    const target = Math.min(count, this.maxSize);
    while (this.size < target) this.free.push(this.create());
  }

  /** Returns a free object, creating one if allowed. Returns `undefined` at `maxSize`. */
  acquire(): T | undefined {
    let item = this.free.pop();
    if (item === undefined) {
      if (this.size >= this.maxSize) return undefined;
      item = this.create();
    }
    this.activeIndex.set(item, this.active.length);
    this.active.push(item);
    return item;
  }

  release(item: T): void {
    const index = this.activeIndex.get(item);
    if (index === undefined) return; // not ours, or already released
    // Swap-remove: move the last active item into the freed slot
    const last = this.active.pop() as T;
    if (last !== item) {
      this.active[index] = last;
      this.activeIndex.set(last, index);
    }
    this.activeIndex.delete(item);
    this.reset?.(item);
    this.free.push(item);
  }

  releaseAll(): void {
    for (const item of this.active) {
      this.reset?.(item);
      this.free.push(item);
    }
    this.active.length = 0;
    this.activeIndex.clear();
  }

  /**
   * Iterates the active objects without allocating. The callback may release the item it
   * receives (iteration runs backwards over a swap-remove array), but must not release others.
   */
  forEachActive(callback: (item: T) => void): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      callback(this.active[i] as T);
    }
  }

  /** Releases everything and drops all references, e.g. to dispose GPU resources. */
  clear(dispose?: (item: T) => void): void {
    if (dispose) {
      for (const item of this.active) dispose(item);
      for (const item of this.free) dispose(item);
    }
    this.active.length = 0;
    this.activeIndex.clear();
    this.free.length = 0;
  }
}
