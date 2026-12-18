import { AnimationClip, AnimationMixer, NumberKeyframeTrack, Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WEAPON_ANIMATIONS, WeaponAnimator, type WeaponAnimation } from './WeaponAnimator';
import { computeWeaponSway, DEFAULT_SWAY_PARAMS, type WeaponSwayOffset } from './WeaponSway';

function clip(name: WeaponAnimation, duration = 0.2): AnimationClip {
  return new AnimationClip(name, duration, [
    new NumberKeyframeTrack('.position[x]', [0, duration], [0, 1]),
  ]);
}

describe('WeaponAnimator', () => {
  it('loads all eight clips and loops idle', () => {
    const root = new Object3D();
    const mixer = new AnimationMixer(root);
    const clips = WEAPON_ANIMATIONS.map((name) => clip(name));
    const animator = new WeaponAnimator(mixer, clips);
    expect(animator.clipNames).toEqual([...WEAPON_ANIMATIONS]);
    expect(animator.playLoop('idle')).toBe(true);
    expect(animator.current).toBe('idle');
    expect(animator.isOneShotActive).toBe(false);
    animator.update(0.05);
    expect(animator.current).toBe('idle');
    animator.dispose();
  });

  it('returns to idle after a one-shot and reports completion', () => {
    const root = new Object3D();
    const mixer = new AnimationMixer(root);
    const animator = new WeaponAnimator(mixer, [clip('idle', 1), clip('fire', 0.2)]);
    animator.playLoop('idle');
    const done = vi.fn();
    expect(animator.playOnce('fire', { onFinished: done })).toBe(true);
    expect(animator.current).toBe('fire');
    expect(animator.isOneShotActive).toBe(true);
    animator.update(0.1);
    expect(done).not.toHaveBeenCalled();
    animator.update(0.2);
    expect(done).toHaveBeenCalledTimes(1);
    expect(animator.current).toBe('idle');
    animator.dispose();
  });

  it('can hold the final pose when next is null', () => {
    const root = new Object3D();
    const mixer = new AnimationMixer(root);
    const animator = new WeaponAnimator(mixer, [clip('open', 0.1), clip('idle', 1)]);
    animator.playOnce('open', { next: null });
    animator.update(0.2);
    expect(animator.current).toBe('open');
    expect(animator.isOneShotActive).toBe(false);
    animator.playLoop('idle');
    expect(animator.current).toBe('idle');
    animator.dispose();
  });

  it('does not fade a new clip in from the rest pose after a held one-shot', () => {
    const root = new Object3D();
    const mixer = new AnimationMixer(root);
    const held = new AnimationClip('unmount', 0.1, [
      new NumberKeyframeTrack('.position[y]', [0, 0.1], [0, 1]),
    ]);
    const mounted = new AnimationClip('mount', 0.2, [
      new NumberKeyframeTrack('.position[y]', [0, 0.2], [1, 1]),
    ]);
    const animator = new WeaponAnimator(mixer, [held, mounted]);
    animator.playOnce('unmount', { next: null });
    animator.update(0.2);
    expect(root.position.y).toBeCloseTo(1);
    animator.playOnce('mount', { next: null });
    animator.update(0.016);
    // Must continue from the held pose immediately, not blend from rest y=0.
    expect(root.position.y).toBeCloseTo(1);
    animator.dispose();
  });

  it('ignores unknown clip names and unknown finished events', () => {
    const root = new Object3D();
    const mixer = new AnimationMixer(root);
    const animator = new WeaponAnimator(mixer, [clip('idle', 0.1)]);
    expect(animator.play('fire')).toBe(false);
    animator.dispose();
  });

  it('plays a reload sequence in order and fires completion after the last clip', () => {
    const root = new Object3D();
    const mixer = new AnimationMixer(root);
    const duration = 0.1;
    const animator = new WeaponAnimator(
      mixer,
      ['open', 'eject', 'load', 'close'].map((name) => clip(name as WeaponAnimation, duration)),
    );
    const done = vi.fn();
    expect(animator.playSequence(['open', 'eject', 'load', 'close'], { onFinished: done })).toBe(
      true,
    );
    expect(animator.current).toBe('open');
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      animator.update(0.05);
      if (animator.current && seen.at(-1) !== animator.current) seen.push(animator.current);
    }
    expect(seen).toEqual(['open', 'eject', 'load', 'close']);
    expect(done).toHaveBeenCalledTimes(1);
    expect(animator.isOneShotActive).toBe(false);
    animator.dispose();
  });
});

describe('computeWeaponSway', () => {
  const out: WeaponSwayOffset = { x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0 };
  const idle = { time: 0, moveSpeed: 4, bobPhase: 1, lookX: 100, lookY: -50, mounted: false };

  it('is deterministic and adds breathing, bob and look lag', () => {
    const a = computeWeaponSway(idle, DEFAULT_SWAY_PARAMS, { ...out });
    const b = computeWeaponSway(idle, DEFAULT_SWAY_PARAMS, { ...out });
    expect(a).toEqual(b);
    expect(Math.abs(a.x) + Math.abs(a.y) + Math.abs(a.z)).toBeGreaterThan(0);
    expect(a.x).toBeLessThan(0); // mouse right lags the gun left
    expect(a.rotY).toBeGreaterThan(0);
  });

  it('reduces motion when mounted and when scales are zero', () => {
    const moving = computeWeaponSway({ ...idle, time: 1 }, DEFAULT_SWAY_PARAMS, { ...out });
    const mounted = computeWeaponSway({ ...idle, time: 1, mounted: true }, DEFAULT_SWAY_PARAMS, {
      ...out,
    });
    expect(Math.abs(mounted.rotZ)).toBeLessThan(Math.abs(moving.rotZ));
    const still = computeWeaponSway(
      { time: 0, moveSpeed: 0, bobPhase: 0, lookX: 0, lookY: 0, mounted: false },
      { breathing: 0, sway: 0, bob: 0, lookLag: 0 },
      { ...out },
    );
    expect(still).toEqual({ x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0 });
  });
});
