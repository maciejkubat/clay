import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './EventBus';

type TestEvents = {
  hit: { pellets: number };
  reset: void;
};

describe('EventBus', () => {
  it('delivers payloads to listeners in subscription order', () => {
    const bus = new EventBus<TestEvents>();
    const calls: string[] = [];
    bus.on('hit', ({ pellets }) => calls.push(`a${pellets}`));
    bus.on('hit', ({ pellets }) => calls.push(`b${pellets}`));
    bus.emit('hit', { pellets: 3 });
    expect(calls).toEqual(['a3', 'b3']);
  });

  it('supports events without payload', () => {
    const bus = new EventBus<TestEvents>();
    const listener = vi.fn();
    bus.on('reset', listener);
    bus.emit('reset');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('unsubscribes via the returned function and via off()', () => {
    const bus = new EventBus<TestEvents>();
    const a = vi.fn();
    const b = vi.fn();
    const unsubscribe = bus.on('hit', a);
    bus.on('hit', b);
    unsubscribe();
    bus.off('hit', b);
    bus.emit('hit', { pellets: 1 });
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
    expect(bus.listenerCount('hit')).toBe(0);
  });

  it('once() fires a single time', () => {
    const bus = new EventBus<TestEvents>();
    const listener = vi.fn();
    bus.once('reset', listener);
    bus.emit('reset');
    bus.emit('reset');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('is not affected by listeners added or removed during emit', () => {
    const bus = new EventBus<TestEvents>();
    const late = vi.fn();
    const second = vi.fn();
    bus.on('reset', () => {
      bus.on('reset', late);
      bus.off('reset', second);
    });
    bus.on('reset', second);
    bus.emit('reset');
    expect(second).toHaveBeenCalledOnce(); // snapshot taken before the first listener ran
    expect(late).not.toHaveBeenCalled();
  });
});
