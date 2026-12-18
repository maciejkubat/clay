import { describe, expect, it, vi } from 'vitest';
import { assignBinding, defaultBindings } from './bindings';
import { InputState } from './InputState';

describe('InputState', () => {
  it('reports presses from the next frame on, for the whole frame', () => {
    const input = new InputState(defaultBindings());
    expect(input.press('Mouse:0')).toBe(true);
    expect(input.isDown('fire')).toBe(true);
    expect(input.wasPressed('fire')).toBe(false); // not latched yet

    input.beginFrame();
    expect(input.wasPressed('fire')).toBe(true);
    expect(input.wasPressed('fire')).toBe(true); // every fixed step sees it

    input.beginFrame();
    expect(input.wasPressed('fire')).toBe(false);
    expect(input.isDown('fire')).toBe(true);

    input.release('Mouse:0');
    input.beginFrame();
    expect(input.wasReleased('fire')).toBe(true);
    expect(input.isDown('fire')).toBe(false);
  });

  it('never misses a quick tap between two frames', () => {
    const input = new InputState(defaultBindings());
    input.press('Key:Space');
    input.release('Key:Space');
    input.beginFrame();
    expect(input.wasPressed('pull')).toBe(true);
    expect(input.wasReleased('pull')).toBe(true);
    expect(input.isDown('pull')).toBe(false);
  });

  it('ignores unbound inputs and key auto-repeat', () => {
    const input = new InputState(defaultBindings());
    const listener = vi.fn();
    input.onAction(listener);
    expect(input.press('Key:KeyQ')).toBe(false);
    input.press('Key:Space');
    input.press('Key:Space'); // repeat
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('pull', 'pressed');
  });

  it('treats an action as held while any of its bindings is held', () => {
    const bindings = assignBinding(defaultBindings(), 'fire', 1, 'Key:KeyF').bindings;
    const input = new InputState(bindings);
    const listener = vi.fn();
    input.onAction(listener);
    input.press('Mouse:0');
    input.press('Key:KeyF');
    input.release('Mouse:0');
    expect(input.isDown('fire')).toBe(true);
    input.release('Key:KeyF');
    expect(input.isDown('fire')).toBe(false);
    expect(listener.mock.calls).toEqual([
      ['fire', 'pressed'],
      ['fire', 'released'],
    ]);
  });

  it('turns wheel steps into an instant press and release', () => {
    const bindings = assignBinding(defaultBindings(), 'reload', 1, 'Wheel:down').bindings;
    const input = new InputState(bindings);
    expect(input.impulse('Wheel:down')).toBe(true);
    expect(input.impulse('Wheel:up')).toBe(false);
    input.beginFrame();
    expect(input.wasPressed('reload')).toBe(true);
    expect(input.wasReleased('reload')).toBe(true);
    expect(input.isDown('reload')).toBe(false);
  });

  it('accumulates mouse movement per frame', () => {
    const input = new InputState(defaultBindings());
    input.addLook(3, -1);
    input.addLook(2, -4);
    expect(input.look).toEqual({ x: 0, y: 0 });
    input.beginFrame();
    expect(input.look).toEqual({ x: 5, y: -5 });
    input.beginFrame();
    expect(input.look).toEqual({ x: 0, y: 0 });
  });

  it('ignores devices while suspended but still lets go of held keys', () => {
    const input = new InputState(defaultBindings());
    input.press('Key:Space');
    input.suspended = true;
    expect(input.press('Mouse:0')).toBe(true); // bound, so the adapter still prevents defaults
    input.addLook(10, 10);
    input.impulse('Key:Space');
    expect(input.isDown('fire')).toBe(false);
    input.release('Key:Space');
    expect(input.isDown('pull')).toBe(false);
    input.beginFrame();
    expect(input.look).toEqual({ x: 0, y: 0 });
    expect(input.wasReleased('pull')).toBe(true);
  });

  it('releases everything on blur and when bindings change', () => {
    const input = new InputState(defaultBindings());
    input.press('Mouse:0');
    input.press('Key:KeyR');
    input.addLook(5, 5);
    input.releaseAll();
    expect(input.isDown('fire')).toBe(false);
    expect(input.isDown('reload')).toBe(false);
    input.beginFrame();
    expect(input.look).toEqual({ x: 0, y: 0 });

    input.press('Key:Space');
    input.setBindings(assignBinding(defaultBindings(), 'pull', 0, 'Key:KeyE').bindings);
    expect(input.isDown('pull')).toBe(false);
    expect(input.press('Key:Space')).toBe(false);
    expect(input.press('Key:KeyE')).toBe(true);
    expect(input.isDown('pull')).toBe(true);
  });
});
