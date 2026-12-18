import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '@core/EventBus';
import type { Engine } from '@core/Engine';
import type { GameEvents } from '@core/events';
import { Random } from '@core/Random';
import {
  SHELL_REST_HEIGHT,
  SpentShellSystem,
  stepSpentShell,
  type SpentShell,
} from './SpentShellSystem';

function makeFakeEngine(ground = 0) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.01, 100);
  camera.position.set(0, 1.7, 0);
  camera.updateMatrixWorld(true);
  const events = new EventBus<GameEvents>();
  const folder = {
    monitor: () => folder,
    number: () => folder,
    boolean: () => folder,
    text: () => folder,
    color: () => folder,
    select: () => folder,
    button: () => folder,
  };
  const engine = {
    scene,
    rig: { activeCamera: camera },
    events,
    systems: {
      get: (name: string) => (name === 'terrain' ? { getHeightAt: () => ground } : undefined),
    },
    debug: { folder: () => folder },
    rng: new Random(1),
  } as unknown as Engine;
  return { engine, events };
}

describe('stepSpentShell', () => {
  it('falls under gravity, bounces and settles on the terrain', () => {
    const group = new Group();
    group.position.set(0, 12, 0);
    const shell: SpentShell = {
      object: group,
      velocity: new Vector3(1, -1, 0),
      angularVelocity: new Vector3(2, 4, 6),
      age: 0,
      resting: false,
      bounces: 0,
      yaw: 0.4,
    };
    const ground = () => 10;
    const beforeY = group.position.y;
    expect(stepSpentShell(shell, 1 / 120, ground)).toBe(true);
    expect(group.position.y).toBeLessThan(beforeY);
    for (let i = 0; i < 1200 && !shell.resting; i++) stepSpentShell(shell, 1 / 120, ground);
    expect(shell.resting).toBe(true);
    expect(shell.bounces).toBeGreaterThan(0);
    expect(group.position.y).toBeCloseTo(10 + SHELL_REST_HEIGHT, 3);
    expect(stepSpentShell(shell, 1 / 120, ground)).toBe(false);
  });
});

describe('SpentShellSystem', () => {
  it('ejects pooled casings that fall, settle on the terrain and return to the pool', () => {
    const { engine, events } = makeFakeEngine(10);
    const system = new SpentShellSystem({
      maxShells: 4,
      lifetime: 5,
      fadeDuration: 0.2,
      prewarm: 2,
    });
    system.init(engine);
    expect(system.freeCount).toBe(2);
    expect(system.activeCount).toBe(0);

    events.emit('weapon:eject', { count: 2 });
    system.fixedUpdate(1 / 120);
    expect(system.activeCount).toBe(1);
    for (let i = 0; i < 20; i++) system.fixedUpdate(1 / 120);
    expect(system.activeCount).toBe(2);
    expect(system.spawnedCount).toBe(2);

    // Simulate 4 seconds at 120 Hz: both shells bounce and settle on ground = 10 m.
    for (let i = 0; i < 480; i++) system.fixedUpdate(1 / 120);
    expect(system.restingCount).toBe(2);
    const positions: [number, number, number][] = [];
    system.object?.traverse((object) => {
      if (object.name === 'SpentShell' && object.visible) {
        positions.push([object.position.x, object.position.y, object.position.z]);
      }
    });
    expect(positions).toHaveLength(2);
    for (const [x, y, z] of positions) {
      expect(y).toBeCloseTo(10 + SHELL_REST_HEIGHT, 2);
      expect(Math.hypot(x, z)).toBeLessThan(8);
    }

    // Lifetime cap: both casings fade and return to the pool.
    for (let i = 0; i < 180; i++) system.fixedUpdate(1 / 120);
    expect(system.activeCount).toBe(0);
    expect(system.freeCount).toBe(2);

    system.dispose();
  });

  it('caps the pool and recycles resting casings when full', () => {
    const { engine, events } = makeFakeEngine(0);
    const system = new SpentShellSystem({ maxShells: 3, lifetime: 30, prewarm: 1 });
    system.init(engine);
    events.emit('weapon:eject', { count: 8 });
    for (let i = 0; i < 300; i++) system.fixedUpdate(1 / 120);
    expect(system.activeCount).toBeLessThanOrEqual(3);
    expect(system.poolSize).toBeLessThanOrEqual(3);
    // Let them settle, then eject more: the oldest resting casing is recycled and active
    // count stays at the cap.
    for (let i = 0; i < 300; i++) system.fixedUpdate(1 / 120);
    events.emit('weapon:eject', { count: 3 });
    for (let i = 0; i < 120; i++) system.fixedUpdate(1 / 120);
    expect(system.activeCount).toBeLessThanOrEqual(3);
    expect(system.poolSize).toBeLessThanOrEqual(3);
    system.dispose();
  });

  it('scales out during the fade window and ignores empty ejections', () => {
    const { engine, events } = makeFakeEngine(0);
    const system = new SpentShellSystem({
      maxShells: 2,
      lifetime: 0.5,
      fadeDuration: 0.25,
      prewarm: 1,
    });
    system.init(engine);
    events.emit('weapon:eject', { count: 0 });
    system.fixedUpdate(0.01);
    expect(system.spawnedCount).toBe(0);
    events.emit('weapon:eject', { count: 1 });
    system.fixedUpdate(0.01);
    for (let i = 0; i < 40; i++) system.fixedUpdate(1 / 120); // ~0.34 s: fading
    let fading = false;
    system.object?.traverse((object) => {
      if (object.name === 'SpentShell' && object.visible && object.scale.x < 0.999) fading = true;
    });
    expect(fading).toBe(true);
    for (let i = 0; i < 40; i++) system.fixedUpdate(1 / 120);
    expect(system.activeCount).toBe(0);
    system.dispose();
  });
});
