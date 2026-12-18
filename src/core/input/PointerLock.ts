/** Minimal element/document surface used by PointerLock (lets tests use fakes). */
export interface LockableElement {
  requestPointerLock(options?: { unadjustedMovement?: boolean }): Promise<void> | void;
}

export interface LockDocument {
  readonly pointerLockElement: Element | null;
  exitPointerLock(): void;
  addEventListener(type: 'pointerlockchange' | 'pointerlockerror', listener: () => void): void;
  removeEventListener(type: 'pointerlockchange' | 'pointerlockerror', listener: () => void): void;
}

/**
 * Pointer Lock for mouse look (T-9.1.2). Requests raw, unaccelerated movement
 * (`unadjustedMovement`) where the browser supports it and falls back to the normal lock,
 * which still works everywhere. Locking needs a user gesture (a click).
 */
export class PointerLock {
  private readonly element: LockableElement;
  private readonly doc: LockDocument;
  private readonly listeners = new Set<(locked: boolean) => void>();
  private _rawInput = false;
  private wasLocked = false;

  constructor(element: LockableElement, doc: LockDocument = document) {
    this.element = element;
    this.doc = doc;
    doc.addEventListener('pointerlockchange', this.onChange);
    doc.addEventListener('pointerlockerror', this.onChange);
  }

  get locked(): boolean {
    return this.doc.pointerLockElement === (this.element as unknown as Element);
  }

  /** True when the current lock delivers raw (unaccelerated) movement. */
  get rawInput(): boolean {
    return this.locked && this._rawInput;
  }

  /**
   * Requests the lock. `raw` asks for unadjusted movement first. Resolves to whether the
   * lock was acquired (some browsers report failure only through `pointerlockerror`).
   */
  async request(raw = true): Promise<boolean> {
    if (this.locked) return true;
    if (raw) {
      try {
        await this.element.requestPointerLock({ unadjustedMovement: true });
        this._rawInput = true;
        return this.locked || (await this.settle());
      } catch (error) {
        // NotSupportedError: no raw input on this platform; try the normal lock below.
        // Other errors (no user gesture, too soon after exit) also fall back once.
        void error;
      }
    }
    try {
      await this.element.requestPointerLock();
      this._rawInput = false;
      return this.locked || (await this.settle());
    } catch {
      this._rawInput = false;
      return false;
    }
  }

  exit(): void {
    if (this.locked) this.doc.exitPointerLock();
  }

  onLockChange(listener: (locked: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.exit();
    this.doc.removeEventListener('pointerlockchange', this.onChange);
    this.doc.removeEventListener('pointerlockerror', this.onChange);
    this.listeners.clear();
  }

  /** Browsers that don't return a promise apply the lock asynchronously. */
  private settle(): Promise<boolean> {
    return new Promise((resolve) => setTimeout(() => resolve(this.locked), 50));
  }

  private readonly onChange = (): void => {
    const locked = this.locked;
    if (locked === this.wasLocked) return;
    this.wasLocked = locked;
    for (const listener of [...this.listeners]) listener(locked);
  };
}
