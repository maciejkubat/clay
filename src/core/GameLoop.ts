export interface GameLoopCallbacks {
  /** Optional: called once at the start of every frame, before any fixed step (input latching). */
  beginFrame?(): void;
  /** Deterministic simulation step, always called with `fixedDelta`. Time scale changes how
   * many steps run per frame, not their size, so slow motion stays deterministic. */
  fixedUpdate(dt: number): void;
  /** Once per frame, after the fixed steps. `dt` is scaled frame time (0 while paused);
   * `alpha` is the interpolation factor between the last two simulation states. */
  update(dt: number, alpha: number): void;
  /** Once per frame. `alpha` is the interpolation factor in [0, 1). */
  render(alpha: number): void;
}

export interface GameLoopOptions {
  /** Simulation step in seconds. Default 1/120 (US-4.2: physics at 120 Hz). */
  fixedDelta?: number;
  /** Frame time is clamped to this (seconds) to avoid a spiral of death after a stall or a
   * background tab. Default 0.25. */
  maxFrameDelta?: number;
  /** Upper bound of simulation steps per frame. Leftover time is dropped. Default 8. */
  maxSubSteps?: number;
}

const STEP_EPSILON = 1e-9;

/**
 * Fixed-timestep simulation with a variable-rate render, using the "fix your timestep"
 * accumulator pattern.
 *
 * The loop does not own a requestAnimationFrame. Call `tick(timeMs)` from the renderer's
 * animation loop (`renderer.setAnimationLoop`), which also drives frames in WebXR sessions.
 */
export class GameLoop {
  readonly fixedDelta: number;
  private readonly maxFrameDelta: number;
  private readonly maxSubSteps: number;
  private readonly callbacks: GameLoopCallbacks;

  private accumulator = 0;
  private lastTimeMs: number | undefined;
  private _timeScale = 1;

  /** When paused, the simulation freezes but rendering continues (menus, photo mode). */
  paused = false;

  /** Total simulated time in seconds (sum of all fixed steps). */
  simulationTime = 0;
  /** Number of fixed steps executed so far. Useful as a deterministic clock for replays. */
  stepCount = 0;
  /** Real (unscaled, clamped) duration of the last frame in seconds. */
  frameDelta = 0;
  /** Number of fixed steps executed in the last frame. */
  lastSubSteps = 0;

  constructor(callbacks: GameLoopCallbacks, options: GameLoopOptions = {}) {
    this.callbacks = callbacks;
    this.fixedDelta = options.fixedDelta ?? 1 / 120;
    this.maxFrameDelta = options.maxFrameDelta ?? 0.25;
    this.maxSubSteps = options.maxSubSteps ?? 8;
  }

  /** Simulation speed multiplier, e.g. 0.25 for slow motion (US-5.4). */
  get timeScale(): number {
    return this._timeScale;
  }

  set timeScale(value: number) {
    if (!(value >= 0)) throw new RangeError(`timeScale must be >= 0, got ${value}`);
    this._timeScale = value;
  }

  /** Interpolation factor between the previous and current simulation state. */
  get alpha(): number {
    return this.accumulator / this.fixedDelta;
  }

  /** Advances the loop to `timeMs` (a DOMHighResTimeStamp, e.g. from rAF). */
  tick(timeMs: number): void {
    this.callbacks.beginFrame?.();
    const last = this.lastTimeMs ?? timeMs;
    this.lastTimeMs = timeMs;
    this.frameDelta = Math.min(Math.max((timeMs - last) / 1000, 0), this.maxFrameDelta);

    const scaledDelta = this.paused ? 0 : this.frameDelta * this._timeScale;
    this.accumulator += scaledDelta;

    // The epsilon absorbs float drift, so e.g. a 120 Hz display gets exactly one step per
    // frame instead of jittering between 0 and 2
    const threshold = this.fixedDelta - STEP_EPSILON;
    let steps = 0;
    while (this.accumulator >= threshold && steps < this.maxSubSteps) {
      this.callbacks.fixedUpdate(this.fixedDelta);
      this.accumulator = Math.max(0, this.accumulator - this.fixedDelta);
      this.simulationTime += this.fixedDelta;
      this.stepCount++;
      steps++;
    }
    // Couldn't keep up: drop the backlog rather than falling further behind
    if (steps === this.maxSubSteps && this.accumulator >= threshold) {
      this.accumulator %= this.fixedDelta;
    }
    this.lastSubSteps = steps;

    const alpha = this.alpha;
    this.callbacks.update(scaledDelta, alpha);
    this.callbacks.render(alpha);
  }

  /** Forgets the last timestamp, so the next tick has a zero delta (call after resuming). */
  resetTiming(): void {
    this.lastTimeMs = undefined;
    this.accumulator = 0;
  }
}
