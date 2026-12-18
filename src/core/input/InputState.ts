import { ACTION_IDS, type Action } from './actions';
import type { ActionBindings, Binding } from './bindings';

export type ActionPhase = 'pressed' | 'released';

/**
 * Device-independent input state (T-9.1.1), fed by device adapters (DOM keyboard/mouse,
 * gamepad later) and read by gameplay through actions.
 *
 * Presses are latched per frame: anything that happened since the previous frame becomes
 * visible at `beginFrame()` and stays visible for the whole frame, including every fixed
 * simulation step. So a quick tap between two frames is never missed (wasPressed and
 * wasReleased are both true, isDown is false).
 */
export class InputState {
  private bindings: ActionBindings;
  /** Binding → action, rebuilt when bindings change. */
  private lookup = new Map<Binding, Action>();
  private readonly held = new Set<Binding>();
  private pendingPressed = new Set<Action>();
  private pendingReleased = new Set<Action>();
  private framePressed = new Set<Action>();
  private frameReleased = new Set<Action>();
  private pendingLookX = 0;
  private pendingLookY = 0;
  private readonly listeners = new Set<(action: Action, phase: ActionPhase) => void>();

  /** Mouse movement (in device counts) accumulated over the last frame. */
  readonly look = { x: 0, y: 0 };
  /** When true, device input is ignored (e.g. a menu or the rebinding UI is open). */
  suspended = false;

  constructor(bindings: ActionBindings) {
    this.bindings = bindings;
    this.rebuildLookup();
  }

  getBindings(): ActionBindings {
    return this.bindings;
  }

  setBindings(bindings: ActionBindings): void {
    this.releaseAll();
    this.bindings = bindings;
    this.rebuildLookup();
  }

  /** Called by the engine at the start of each frame, before fixed steps. */
  beginFrame(): void {
    [this.framePressed, this.pendingPressed] = [this.pendingPressed, this.framePressed];
    [this.frameReleased, this.pendingReleased] = [this.pendingReleased, this.frameReleased];
    this.pendingPressed.clear();
    this.pendingReleased.clear();
    this.look.x = this.pendingLookX;
    this.look.y = this.pendingLookY;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
  }

  // --- Queries (gameplay) ---

  isDown(action: Action): boolean {
    for (const binding of this.bindings[action]) if (this.held.has(binding)) return true;
    return false;
  }

  /** Pressed since the previous frame. */
  wasPressed(action: Action): boolean {
    return this.framePressed.has(action);
  }

  /** Released since the previous frame. */
  wasReleased(action: Action): boolean {
    return this.frameReleased.has(action);
  }

  /** Immediate notifications (for UI such as pause), in addition to the per-frame queries. */
  onAction(listener: (action: Action, phase: ActionPhase) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // --- Device events (adapters) ---

  /** A button-like input went down. Returns true if it is bound (so the adapter can prevent defaults). */
  press(binding: Binding): boolean {
    const action = this.lookup.get(binding);
    if (this.suspended || this.held.has(binding)) return action !== undefined;
    this.held.add(binding);
    if (action && this.countHeld(action) === 1) this.emit(action, 'pressed');
    return action !== undefined;
  }

  release(binding: Binding): boolean {
    const action = this.lookup.get(binding);
    if (!this.held.delete(binding)) return action !== undefined;
    if (action && this.countHeld(action) === 0) this.emit(action, 'released');
    return action !== undefined;
  }

  /** Instant press + release (mouse wheel steps). */
  impulse(binding: Binding): boolean {
    if (this.suspended) return this.lookup.has(binding);
    const action = this.lookup.get(binding);
    if (action) {
      this.emit(action, 'pressed');
      this.emit(action, 'released');
    }
    return action !== undefined;
  }

  addLook(dx: number, dy: number): void {
    if (this.suspended) return;
    this.pendingLookX += dx;
    this.pendingLookY += dy;
  }

  /** Releases everything (window blur, tab hidden, bindings changed): no stuck keys. */
  releaseAll(): void {
    for (const binding of [...this.held]) this.release(binding);
    this.pendingLookX = 0;
    this.pendingLookY = 0;
  }

  private countHeld(action: Action): number {
    let n = 0;
    for (const binding of this.bindings[action]) if (this.held.has(binding)) n++;
    return n;
  }

  private emit(action: Action, phase: ActionPhase): void {
    (phase === 'pressed' ? this.pendingPressed : this.pendingReleased).add(action);
    for (const listener of [...this.listeners]) listener(action, phase);
  }

  private rebuildLookup(): void {
    this.lookup = new Map();
    for (const action of ACTION_IDS) {
      for (const binding of this.bindings[action]) this.lookup.set(binding, action);
    }
  }
}
