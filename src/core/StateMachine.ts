/** Maps state ids to the payload passed to `enter()`. Use `void` for states without a payload. */
export type StatePayloads = Record<string, unknown>;

type PayloadArgs<T> = [T] extends [void] ? [payload?: T] : [payload: T];

export interface State<P extends StatePayloads, K extends keyof P, Ctx> {
  /** `from` is undefined for the initial state. */
  enter?(ctx: Ctx, payload: P[K], from: keyof P | undefined): void;
  exit?(ctx: Ctx, to: keyof P): void;
  fixedUpdate?(ctx: Ctx, dt: number): void;
  update?(ctx: Ctx, dt: number, alpha: number): void;
}

export type StateDefinitions<P extends StatePayloads, Ctx> = {
  [K in keyof P]: State<P, K, Ctx>;
};

/** Allowed target states for each state. Anything not listed is rejected. */
export type TransitionTable<P extends StatePayloads> = {
  [K in keyof P]: readonly (keyof P)[];
};

export interface StateMachineOptions<P extends StatePayloads, Ctx> {
  context: Ctx;
  states: StateDefinitions<P, Ctx>;
  transitions: TransitionTable<P>;
  onTransition?: (from: keyof P | undefined, to: keyof P) => void;
}

/**
 * Finite state machine with enter/exit hooks, a typed payload per state and an explicit
 * transition table.
 *
 * Transitions requested from inside a hook (e.g. Boot's `enter` going straight to Menu) are
 * queued and run after the current transition finishes, so hooks always run in order:
 * exit(A), enter(B), exit(B), enter(C).
 */
export class StateMachine<P extends StatePayloads, Ctx> {
  private readonly context: Ctx;
  private readonly states: StateDefinitions<P, Ctx>;
  private readonly transitions: TransitionTable<P>;
  private readonly onTransition: StateMachineOptions<P, Ctx>['onTransition'];

  private _current: keyof P | undefined;
  private transitioning = false;
  private readonly queue: { to: keyof P; payload: unknown }[] = [];

  constructor(options: StateMachineOptions<P, Ctx>) {
    this.context = options.context;
    this.states = options.states;
    this.transitions = options.transitions;
    this.onTransition = options.onTransition;
  }

  get current(): keyof P | undefined {
    return this._current;
  }

  is(state: keyof P): boolean {
    return this._current === state;
  }

  canTransition(to: keyof P): boolean {
    if (this._current === undefined) return true;
    return this.transitions[this._current].includes(to);
  }

  /** Enters the initial state. Can only be called once. */
  start<K extends keyof P>(initial: K, ...args: PayloadArgs<P[K]>): void {
    if (this._current !== undefined || this.transitioning) {
      throw new Error('StateMachine already started');
    }
    this.run(initial, args[0]);
  }

  /** Changes state, or throws if the transition table doesn't allow it. */
  transition<K extends keyof P>(to: K, ...args: PayloadArgs<P[K]>): void {
    if (this._current === undefined && !this.transitioning) {
      throw new Error('StateMachine not started; call start() first');
    }
    if (this.transitioning) {
      this.queue.push({ to, payload: args[0] });
      return;
    }
    this.run(to, args[0]);
  }

  fixedUpdate(dt: number): void {
    if (this._current !== undefined) this.states[this._current].fixedUpdate?.(this.context, dt);
  }

  update(dt: number, alpha: number): void {
    if (this._current !== undefined) this.states[this._current].update?.(this.context, dt, alpha);
  }

  private run(to: keyof P, payload: unknown): void {
    this.transitioning = true;
    try {
      let next: { to: keyof P; payload: unknown } | undefined = { to, payload };
      while (next) {
        this.change(next.to, next.payload);
        next = this.queue.shift();
      }
    } finally {
      this.transitioning = false;
      this.queue.length = 0;
    }
  }

  private change(to: keyof P, payload: unknown): void {
    const from = this._current;
    if (from !== undefined && !this.transitions[from].includes(to)) {
      throw new Error(`Invalid state transition: ${String(from)} -> ${String(to)}`);
    }
    if (from !== undefined) this.states[from].exit?.(this.context, to);
    this._current = to;
    this.states[to].enter?.(this.context, payload as P[typeof to], from);
    this.onTransition?.(from, to);
  }
}
