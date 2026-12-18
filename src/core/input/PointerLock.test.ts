import { describe, expect, it, vi } from 'vitest';
import { PointerLock, type LockableElement, type LockDocument } from './PointerLock';

class FakeDocument implements LockDocument {
  pointerLockElement: Element | null = null;
  private readonly listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(listener);
  }
  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  exitPointerLock(): void {
    this.setLocked(null);
  }
  setLocked(element: unknown): void {
    this.pointerLockElement = element as Element | null;
    this.listeners.get('pointerlockchange')?.forEach((l) => l());
  }
  listenerCount(): number {
    return [...this.listeners.values()].reduce((n, s) => n + s.size, 0);
  }
}

/** An element whose lock request succeeds, or rejects for raw input like unsupported platforms. */
function fakeElement(doc: FakeDocument, rawSupported: boolean) {
  const element = {
    requestPointerLock: vi.fn((options?: { unadjustedMovement?: boolean }) => {
      if (options?.unadjustedMovement && !rawSupported) {
        return Promise.reject(new DOMException('raw input unsupported', 'NotSupportedError'));
      }
      doc.setLocked(element);
      return Promise.resolve();
    }),
  } satisfies LockableElement;
  return element;
}

describe('PointerLock', () => {
  it('requests raw (unadjusted) movement where supported', async () => {
    const doc = new FakeDocument();
    const element = fakeElement(doc, true);
    const lock = new PointerLock(element, doc);
    expect(await lock.request()).toBe(true);
    expect(element.requestPointerLock).toHaveBeenCalledTimes(1);
    expect(element.requestPointerLock).toHaveBeenCalledWith({ unadjustedMovement: true });
    expect(lock.locked).toBe(true);
    expect(lock.rawInput).toBe(true);
  });

  it('falls back to a normal lock when raw input is not supported', async () => {
    const doc = new FakeDocument();
    const element = fakeElement(doc, false);
    const lock = new PointerLock(element, doc);
    expect(await lock.request()).toBe(true);
    expect(element.requestPointerLock).toHaveBeenCalledTimes(2);
    expect(element.requestPointerLock).toHaveBeenLastCalledWith();
    expect(lock.locked).toBe(true);
    expect(lock.rawInput).toBe(false);
  });

  it('skips raw input when the player turned it off', async () => {
    const doc = new FakeDocument();
    const element = fakeElement(doc, true);
    const lock = new PointerLock(element, doc);
    await lock.request(false);
    expect(element.requestPointerLock).toHaveBeenCalledWith();
    expect(lock.rawInput).toBe(false);
  });

  it('handles browsers whose requestPointerLock returns nothing', async () => {
    vi.useFakeTimers();
    try {
      const doc = new FakeDocument();
      const element: LockableElement = {
        requestPointerLock: () => {
          setTimeout(() => doc.setLocked(element), 10);
        },
      };
      const lock = new PointerLock(element, doc);
      const result = lock.request();
      await vi.advanceTimersByTimeAsync(100);
      expect(await result).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports failure when the lock is refused', async () => {
    const doc = new FakeDocument();
    const element: LockableElement = {
      requestPointerLock: () => Promise.reject(new DOMException('no gesture', 'NotAllowedError')),
    };
    const lock = new PointerLock(element, doc);
    expect(await lock.request()).toBe(false);
    expect(lock.locked).toBe(false);
  });

  it('notifies lock changes once each, and cleans up', async () => {
    const doc = new FakeDocument();
    const element = fakeElement(doc, true);
    const lock = new PointerLock(element, doc);
    const listener = vi.fn();
    lock.onLockChange(listener);
    await lock.request();
    doc.setLocked(element); // duplicate event
    lock.exit(); // e.g. Esc
    expect(listener.mock.calls).toEqual([[true], [false]]);
    expect(lock.rawInput).toBe(false);

    lock.dispose();
    expect(doc.listenerCount()).toBe(0);
  });
});
