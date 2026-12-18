import { describe, expect, it, vi } from 'vitest';
import { GameLoop } from './GameLoop';

function makeLoop(options: ConstructorParameters<typeof GameLoop>[1] = {}) {
  const fixedUpdate = vi.fn();
  const update = vi.fn();
  const render = vi.fn();
  const loop = new GameLoop({ fixedUpdate, update, render }, { fixedDelta: 0.01, ...options });
  return { loop, fixedUpdate, update, render };
}

describe('GameLoop', () => {
  it('calls beginFrame once per frame, before the fixed steps', () => {
    const order: string[] = [];
    const loop = new GameLoop(
      {
        beginFrame: () => order.push('begin'),
        fixedUpdate: () => order.push('fixed'),
        update: () => order.push('update'),
        render: () => order.push('render'),
      },
      { fixedDelta: 0.01 },
    );
    loop.tick(0);
    loop.tick(25);
    expect(order).toEqual([
      'begin',
      'update',
      'render',
      'begin',
      'fixed',
      'fixed',
      'update',
      'render',
    ]);
  });

  it('runs no fixed steps on the first tick', () => {
    const { loop, fixedUpdate, render } = makeLoop();
    loop.tick(1000);
    expect(fixedUpdate).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledOnce();
  });

  it('runs fixed steps with a constant dt and carries the remainder', () => {
    const { loop, fixedUpdate } = makeLoop();
    loop.tick(0);
    loop.tick(35); // 35 ms -> 3 steps of 10 ms, 5 ms left over
    expect(fixedUpdate).toHaveBeenCalledTimes(3);
    expect(fixedUpdate).toHaveBeenCalledWith(0.01);
    expect(loop.alpha).toBeCloseTo(0.5);
    loop.tick(40); // +5 ms -> one more step
    expect(fixedUpdate).toHaveBeenCalledTimes(4);
    expect(loop.alpha).toBeCloseTo(0);
  });

  it('passes alpha to update and render', () => {
    const { loop, update, render } = makeLoop();
    loop.tick(0);
    loop.tick(12.5);
    expect(update).toHaveBeenLastCalledWith(expect.closeTo(0.0125), expect.closeTo(0.25));
    expect(render).toHaveBeenLastCalledWith(expect.closeTo(0.25));
  });

  it('stays deterministic regardless of frame rate', () => {
    const at60 = makeLoop();
    const at144 = makeLoop();
    for (let t = 0; t <= 1000; t += 1000 / 60) at60.loop.tick(t);
    for (let t = 0; t <= 1000; t += 1000 / 144) at144.loop.tick(t);
    // Same simulated time (within one step), same step size
    expect(Math.abs(at60.loop.stepCount - at144.loop.stepCount)).toBeLessThanOrEqual(1);
    expect(at60.fixedUpdate.mock.calls.every(([dt]) => dt === 0.01)).toBe(true);
  });

  it('runs exactly one step per frame when the display rate matches the simulation', () => {
    const { loop } = makeLoop({ fixedDelta: 1 / 120 });
    const stepsPerFrame = new Set<number>();
    for (let frame = 0; frame <= 1200; frame++) {
      loop.tick((frame * 1000) / 120);
      if (frame > 0) stepsPerFrame.add(loop.lastSubSteps);
    }
    expect([...stepsPerFrame]).toEqual([1]);
  });

  it('clamps long frames and caps sub-steps', () => {
    const { loop, fixedUpdate } = makeLoop({ maxFrameDelta: 0.25, maxSubSteps: 5 });
    loop.tick(0);
    loop.tick(10_000); // 10 s stall
    expect(fixedUpdate).toHaveBeenCalledTimes(5);
    expect(loop.frameDelta).toBe(0.25);
    expect(loop.alpha).toBeLessThan(1); // backlog dropped
  });

  it('freezes the simulation while paused but keeps rendering', () => {
    const { loop, fixedUpdate, update, render } = makeLoop();
    loop.paused = true;
    loop.tick(0);
    loop.tick(100);
    expect(fixedUpdate).not.toHaveBeenCalled();
    expect(update).toHaveBeenLastCalledWith(0, 0);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('applies timeScale to the number of steps, not their size', () => {
    const { loop, fixedUpdate } = makeLoop();
    loop.timeScale = 0.5;
    loop.tick(0);
    loop.tick(100); // 100 ms real -> 50 ms simulated -> 5 steps
    expect(fixedUpdate).toHaveBeenCalledTimes(5);
    expect(fixedUpdate).toHaveBeenCalledWith(0.01);
    expect(() => (loop.timeScale = -1)).toThrow(RangeError);
  });

  it('resetTiming() avoids a large delta after resuming', () => {
    const { loop, fixedUpdate } = makeLoop();
    loop.tick(0);
    loop.resetTiming();
    loop.tick(5000);
    expect(fixedUpdate).not.toHaveBeenCalled();
  });
});
