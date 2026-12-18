import { keyBinding, mouseBinding, wheelBinding } from './bindings';
import type { InputState } from './InputState';

export interface DomInputOptions {
  /** The game canvas: mouse buttons and wheel count only while the pointer is locked to it. */
  canvas: HTMLElement;
  isLocked(): boolean;
  /** Raw (unadjusted) movement active: large deltas are real, not glitches. */
  isRawInput(): boolean;
}

/** Ignore implausible single-event deltas (some browsers spike right after locking). */
const MAX_DELTA = 600;

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/**
 * Feeds keyboard and mouse events into an InputState (T-9.1.1). Keyboard works whenever the
 * page has focus (not while typing in a field); mouse buttons, wheel and movement only while
 * the pointer is locked, so clicks on UI never fire the gun. Returns a function that detaches
 * all listeners.
 */
export function attachDomInput(state: InputState, options: DomInputOptions): () => void {
  const { canvas } = options;
  let skipNextMove = false;

  const onKeyDown = (event: KeyboardEvent) => {
    if (isTyping(event.target) || event.ctrlKey || event.metaKey) return;
    // Auto-repeats are ignored by InputState (key already held) but still prevented
    if (state.press(keyBinding(event.code))) event.preventDefault(); // e.g. Space scrolling
  };
  const onKeyUp = (event: KeyboardEvent) => {
    state.release(keyBinding(event.code));
  };
  const onMouseDown = (event: MouseEvent) => {
    if (!options.isLocked()) return;
    if (state.press(mouseBinding(event.button))) event.preventDefault();
  };
  const onMouseUp = (event: MouseEvent) => {
    state.release(mouseBinding(event.button));
  };
  const onMouseMove = (event: MouseEvent) => {
    if (!options.isLocked()) return;
    if (skipNextMove) {
      skipNextMove = false;
      return;
    }
    const { movementX: dx, movementY: dy } = event;
    if (!options.isRawInput() && (Math.abs(dx) > MAX_DELTA || Math.abs(dy) > MAX_DELTA)) return;
    state.addLook(dx, dy);
  };
  const onWheel = (event: WheelEvent) => {
    if (!options.isLocked() || event.deltaY === 0) return;
    if (state.impulse(wheelBinding(event.deltaY))) event.preventDefault();
  };
  const onContextMenu = (event: Event) => event.preventDefault();
  const onBlur = () => state.releaseAll();
  const onVisibility = () => {
    if (document.hidden) state.releaseAll();
  };
  const onLockChange = () => {
    // The first movement event after locking can carry the whole cursor travel
    skipNextMove = true;
    if (!options.isLocked()) state.releaseAll();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('pointerlockchange', onLockChange);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('mousemove', onMouseMove);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('pointerlockchange', onLockChange);
  };
}
