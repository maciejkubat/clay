import {
  LoopOnce,
  LoopRepeat,
  type AnimationAction,
  type AnimationClip,
  type AnimationMixer,
} from 'three';

export const WEAPON_ANIMATIONS = [
  'idle',
  'mount',
  'unmount',
  'fire',
  'open',
  'eject',
  'load',
  'close',
] as const;
export type WeaponAnimation = (typeof WEAPON_ANIMATIONS)[number];

export interface WeaponPlayOptions {
  /** Loop the clip (defaults true for `idle`, false for one-shots). */
  loop?: boolean;
  /** Keep the last frame when a one-shot finishes. */
  clamp?: boolean;
  /** Clip name to resume after a one-shot; `null` holds the final pose. Default `idle`. */
  next?: WeaponAnimation | null;
  /** Cross-fade time in seconds. */
  fade?: number;
  onFinished?: () => void;
}

const DEFAULT_NEXT: WeaponAnimation | null = 'idle';

interface FinishedEvent {
  action: AnimationAction;
}

/**
 * Weapon animation state machine (T-3.1.6) around a three.js AnimationMixer. Plays looping
 * clips (`idle`) and one-shot clips (`mount`, `unmount`, `fire`, `open`, `eject`, `load`,
 * `close`), cross-fading and automatically returning to a chosen follow-up clip.
 */
export class WeaponAnimator {
  private readonly actions = new Map<WeaponAnimation, AnimationAction>();
  private readonly mixer: AnimationMixer;
  private _current: WeaponAnimation | undefined;
  private oneShot:
    | {
        action: AnimationAction;
        next: WeaponAnimation | null;
        onFinished: (() => void) | undefined;
      }
    | undefined;
  private sequence: WeaponAnimation[] = [];
  private sequenceDone: (() => void) | undefined;
  private sequenceOnClip: ((clip: WeaponAnimation) => void) | undefined;
  private readonly onFinishedListener = (event: FinishedEvent) => this.handleFinished(event);

  constructor(mixer: AnimationMixer, clips: readonly AnimationClip[]) {
    this.mixer = mixer;
    for (const clip of clips) {
      if (!(WEAPON_ANIMATIONS as readonly string[]).includes(clip.name)) continue;
      this.actions.set(clip.name as WeaponAnimation, mixer.clipAction(clip));
    }
    mixer.addEventListener('finished', this.onFinishedListener as (event: unknown) => void);
  }

  get clipNames(): WeaponAnimation[] {
    return [...this.actions.keys()];
  }

  get current(): WeaponAnimation | undefined {
    return this._current;
  }

  get isOneShotActive(): boolean {
    return this.oneShot !== undefined;
  }

  /** Starts a clip. One-shots finish and transition to `next` (default `idle`). */
  play(name: WeaponAnimation, options: WeaponPlayOptions = {}): boolean {
    const action = this.actions.get(name);
    if (!action) return false;
    const loop = options.loop ?? name === 'idle';
    const fade = options.fade ?? 0.08;
    const previous = this._current ? this.actions.get(this._current) : undefined;

    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = loop ? false : (options.clamp ?? true);
    action.reset();
    action.play();
    if (previous && previous !== action) {
      if (!previous.isRunning()) {
        // A finished/clamped action still holds its last pose. Stop it, but do not fade
        // the new clip in from the rest pose: mount starts at the same lowered pose the
        // unmount held, so an extra fade-in would make the gun dip/bounce mid-animation.
        previous.stop();
      } else {
        previous.fadeOut(fade);
        action.fadeIn(fade);
      }
    }

    this._current = name;
    if (!loop) {
      const next = options.next === undefined ? DEFAULT_NEXT : options.next;
      this.oneShot = { action, next, onFinished: options.onFinished };
    } else {
      this.oneShot = undefined;
    }
    // Starting any clip directly cancels a queued sequence.
    this.sequence = [];
    this.sequenceDone = undefined;
    this.sequenceOnClip = undefined;
    return true;
  }

  /**
   * Plays one-shot clips back to back (e.g. open -> eject -> load -> close) and calls
   * `onFinished` after the last clip completes. The last clip holds its final pose until
   * another loop/one-shot is started.
   */
  playSequence(
    names: readonly WeaponAnimation[],
    options: {
      onFinished?: () => void;
      /** Called as soon as each clip in the sequence starts (e.g. on `eject`). */
      onClip?: (clip: WeaponAnimation) => void;
    } = {},
  ): boolean {
    if (names.length === 0) return false;
    for (const name of names) if (!this.actions.has(name)) return false;
    const [first, ...rest] = names;
    if (!this.play(first!, { loop: false, clamp: true, next: null })) return false;
    // play() cancels any old queue; install this sequence after it starts.
    this.sequence = rest;
    this.sequenceDone = options.onFinished;
    this.sequenceOnClip = options.onClip;
    options.onClip?.(first!);
    return true;
  }

  /** Plays a one-shot clip; by default returns to `idle` when finished. */
  playOnce(name: WeaponAnimation, options: Omit<WeaponPlayOptions, 'loop'> = {}): boolean {
    return this.play(name, { ...options, loop: false });
  }

  /** Plays a looping clip (usually `idle`). */
  playLoop(name: WeaponAnimation): boolean {
    return this.play(name, { loop: true });
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.removeEventListener('finished', this.onFinishedListener as (event: unknown) => void);
    this.mixer.stopAllAction();
    this.actions.clear();
    this.oneShot = undefined;
    this.sequence = [];
    this.sequenceDone = undefined;
    this.sequenceOnClip = undefined;
    this._current = undefined;
  }

  private handleFinished(event: FinishedEvent): void {
    if (!this.oneShot || event.action !== this.oneShot.action) return;
    const { onFinished } = this.oneShot;
    const next = this.oneShot.next;
    this.oneShot = undefined;
    if (this.sequence.length > 0) {
      const nextClip = this.sequence.shift()!;
      const remaining = this.sequence;
      const done = this.sequenceDone;
      const onClip = this.sequenceOnClip;
      // Preserve the queue/continuation while play() clears them.
      this.play(nextClip, { loop: false, clamp: true, next: null });
      this.sequence = remaining;
      this.sequenceDone = done;
      this.sequenceOnClip = onClip;
      onClip?.(nextClip);
      return;
    }
    const sequenceDone = this.sequenceDone;
    this.sequenceDone = undefined;
    this.sequenceOnClip = undefined;
    onFinished?.();
    sequenceDone?.();
    if (next) this.playLoop(next);
  }
}
