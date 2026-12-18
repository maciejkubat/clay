import type { Engine } from '../Engine';
import { browserStorage, type KeyValueStorage } from '../storage/keyValueStorage';
import { SystemOrder, type System } from '../SystemRegistry';
import type { Action } from './actions';
import {
  assignBinding,
  BindingStore,
  defaultBindings,
  type ActionBindings,
  type Binding,
  type KeyboardLayout,
} from './bindings';
import { attachDomInput } from './domInput';
import { InputState } from './InputState';
import { PointerLock } from './PointerLock';

interface NavigatorKeyboard {
  keyboard?: { getLayoutMap?(): Promise<KeyboardLayout> };
}

/**
 * Input system (T-9.1.1): owns the action state, the saved bindings, the keyboard/mouse
 * adapter and pointer lock. Gameplay reads `input.state` ("was fire pressed this frame?");
 * the Controls panel changes bindings through `setBinding`.
 *
 * Clicking the canvas captures the mouse (pointer lock) for aiming; Esc releases it.
 */
export class InputManager implements System<Engine> {
  readonly name = 'input';
  readonly order = SystemOrder.Input;
  readonly state: InputState;
  /** Character names of the player's keyboard layout (Chromium only), for key labels. */
  layout: KeyboardLayout | undefined;

  private readonly store: BindingStore;
  private engine: Engine | undefined;
  private pointerLock: PointerLock | undefined;
  private readonly cleanup: (() => void)[] = [];
  /** Shown in the debug panel. */
  private readonly debugInfo = { locked: false, raw: false, lookX: 0, lookY: 0, down: '' };

  constructor(storage: KeyValueStorage = browserStorage().storage) {
    this.store = new BindingStore(storage);
    this.state = new InputState(this.store.load());
    if (__DEBUG__ && this.store.loadIssues.length > 0) {
      console.warn('[input] bindings', this.store.loadIssues);
    }
  }

  get bindings(): ActionBindings {
    return this.state.getBindings();
  }

  get pointerLocked(): boolean {
    return this.pointerLock?.locked ?? false;
  }

  /** The current lock delivers raw (unaccelerated) movement. */
  get rawInput(): boolean {
    return this.pointerLock?.rawInput ?? false;
  }

  init(engine: Engine): void {
    this.engine = engine;
    const canvas = engine.renderer.domElement;
    const lock = new PointerLock(canvas);
    this.pointerLock = lock;

    this.cleanup.push(
      attachDomInput(this.state, {
        canvas,
        isLocked: () => lock.locked,
        isRawInput: () => lock.rawInput,
      }),
      lock.onLockChange((locked) =>
        engine.events.emit('input:pointerlock', { locked, raw: lock.rawInput }),
      ),
      () => lock.dispose(),
    );
    canvas.addEventListener('click', this.onCanvasClick);
    this.cleanup.push(() => canvas.removeEventListener('click', this.onCanvasClick));

    void this.loadKeyboardLayout();
    this.registerDebug(engine);
  }

  beginFrame(): void {
    this.state.beginFrame();
  }

  update(): void {
    if (!__DEBUG__) return;
    const info = this.debugInfo;
    info.locked = this.pointerLocked;
    info.raw = this.rawInput;
    info.lookX = this.state.look.x;
    info.lookY = this.state.look.y;
    info.down = Object.keys(this.bindings)
      .filter((a) => this.state.isDown(a as Action))
      .join(' ');
  }

  /** Captures the mouse for aiming. Needs a user gesture (call it from a click handler). */
  requestPointerLock(): Promise<boolean> {
    if (!this.pointerLock || !this.engine) return Promise.resolve(false);
    return this.pointerLock.request(this.engine.settings.current.controls.rawInput);
  }

  exitPointerLock(): void {
    this.pointerLock?.exit();
  }

  /**
   * Binds `binding` to `action` (slot 0 primary, 1 secondary) or clears the slot, and saves.
   * Returns the action that lost this binding, if it was used elsewhere.
   */
  setBinding(action: Action, slot: number, binding: Binding | undefined): Action | undefined {
    const { bindings, displaced } = assignBinding(this.bindings, action, slot, binding);
    this.applyBindings(bindings);
    return displaced;
  }

  resetBindings(): void {
    this.applyBindings(defaultBindings());
  }

  dispose(): void {
    this.cleanup.splice(0).forEach((off) => off());
    this.engine = undefined;
    this.pointerLock = undefined;
  }

  private applyBindings(bindings: ActionBindings): void {
    this.state.setBindings(bindings);
    this.store.save(bindings);
    this.engine?.events.emit('input:bindings', { bindings });
  }

  private readonly onCanvasClick = (): void => {
    const rig = this.engine?.rig;
    // Not while a menu has input suspended, in the debug spectator camera, or in VR
    if (!rig || this.state.suspended || rig.mode !== 'player' || rig.xr) return;
    void this.requestPointerLock();
  };

  private async loadKeyboardLayout(): Promise<void> {
    try {
      const keyboard = (navigator as NavigatorKeyboard).keyboard;
      this.layout = await keyboard?.getLayoutMap?.();
    } catch {
      // Not allowed (e.g. in an iframe); fall back to US key names
    }
  }

  private registerDebug(engine: Engine): void {
    engine.debug
      .folder('Input')
      .monitor(this.debugInfo, 'locked', { label: 'pointer locked' })
      .monitor(this.debugInfo, 'raw', { label: 'raw input' })
      .monitor(this.debugInfo, 'lookX', { label: 'look x' })
      .monitor(this.debugInfo, 'lookY', { label: 'look y' })
      .monitor(this.debugInfo, 'down', { label: 'actions down' })
      .button('Reset bindings', () => this.resetBindings());
  }
}
