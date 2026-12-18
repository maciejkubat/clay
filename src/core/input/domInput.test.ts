import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultBindings } from './bindings';
import { attachDomInput } from './domInput';
import { InputState } from './InputState';

/** Node has EventTarget/Event but no DOM: dispatch plain events carrying the fields we read. */
function fire(target: EventTarget, type: string, fields: Record<string, unknown> = {}): Event {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, fields);
  target.dispatchEvent(event);
  return event;
}

describe('attachDomInput', () => {
  let win: EventTarget;
  let doc: EventTarget & { hidden: boolean };
  let canvas: EventTarget;
  let locked: boolean;
  let raw: boolean;
  let state: InputState;
  let detach: () => void;

  beforeEach(() => {
    win = new EventTarget();
    doc = Object.assign(new EventTarget(), { hidden: false });
    canvas = new EventTarget();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    locked = false;
    raw = false;
    state = new InputState(defaultBindings());
    detach = attachDomInput(state, {
      canvas: canvas as HTMLElement,
      isLocked: () => locked,
      isRawInput: () => raw,
    });
  });

  afterEach(() => {
    detach();
    vi.unstubAllGlobals();
  });

  it('maps keys to actions and prevents defaults only for bound keys', () => {
    const space = fire(win, 'keydown', { code: 'Space' });
    expect(space.defaultPrevented).toBe(true); // no page scroll
    expect(state.isDown('pull')).toBe(true);
    expect(fire(win, 'keydown', { code: 'KeyQ' }).defaultPrevented).toBe(false);
    fire(win, 'keyup', { code: 'Space' });
    expect(state.isDown('pull')).toBe(false);
  });

  it('leaves keys alone while typing or with Ctrl held', () => {
    fire(win, 'keydown', { code: 'KeyR', ctrlKey: true }); // Ctrl+R reloads the page
    expect(state.isDown('reload')).toBe(false);
    const input = Object.assign(new EventTarget(), { tagName: 'INPUT' });
    input.addEventListener('keydown', (e) => win.dispatchEvent(e), { once: true });
    const typing = new Event('keydown', { cancelable: true });
    Object.assign(typing, { code: 'KeyR' });
    Object.defineProperty(typing, 'target', { value: input });
    win.dispatchEvent(typing);
    expect(state.isDown('reload')).toBe(false);
  });

  it('only takes mouse buttons, wheel and movement while the pointer is locked', () => {
    fire(doc, 'mousedown', { button: 0 });
    fire(doc, 'mousemove', { movementX: 5, movementY: 5 });
    expect(state.isDown('fire')).toBe(false);

    locked = true;
    fire(doc, 'pointerlockchange');
    fire(doc, 'mousemove', { movementX: 900, movementY: 0 }); // first event after locking: skipped
    fire(doc, 'mousemove', { movementX: 4, movementY: -2 });
    fire(doc, 'mousedown', { button: 0 });
    state.beginFrame();
    expect(state.look).toEqual({ x: 4, y: -2 });
    expect(state.wasPressed('fire')).toBe(true);
  });

  it('filters implausible spikes unless raw input is active', () => {
    locked = true;
    fire(doc, 'mousemove', { movementX: 2000, movementY: 0 });
    state.beginFrame();
    expect(state.look.x).toBe(0);

    raw = true;
    fire(doc, 'mousemove', { movementX: 2000, movementY: 0 });
    state.beginFrame();
    expect(state.look.x).toBe(2000);
  });

  it('releases everything when focus is lost or the lock ends', () => {
    locked = true;
    fire(doc, 'mousedown', { button: 0 });
    fire(win, 'keydown', { code: 'KeyR' });
    fire(win, 'blur');
    expect(state.isDown('fire')).toBe(false);
    expect(state.isDown('reload')).toBe(false);

    fire(doc, 'mousedown', { button: 2 });
    locked = false;
    fire(doc, 'pointerlockchange');
    expect(state.isDown('mount')).toBe(false);
  });

  it('suppresses the context menu and detaches cleanly', () => {
    expect(fire(canvas, 'contextmenu').defaultPrevented).toBe(true);
    detach();
    fire(win, 'keydown', { code: 'Space' });
    expect(state.isDown('pull')).toBe(false);
  });
});
