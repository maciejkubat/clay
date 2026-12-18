import { describe, expect, it } from 'vitest';
import { defineComponent, World } from './World';

const Position = defineComponent<{ x: number; y: number; z: number }>('Position');
const Velocity = defineComponent<{ x: number; y: number; z: number }>('Velocity');
const Clay = defineComponent<{ type: string }>('Clay');

describe('World', () => {
  it('creates entities and stores components', () => {
    const world = new World();
    const e = world.createEntity();
    world.add(e, Position, { x: 1, y: 2, z: 3 });
    expect(world.get(e, Position)).toEqual({ x: 1, y: 2, z: 3 });
    expect(world.has(e, Velocity)).toBe(false);
    expect(world.get(e, Velocity)).toBeUndefined();
    expect(() => world.require(e, Velocity)).toThrow('has no Velocity');
  });

  it('removes components and destroys entities', () => {
    const world = new World();
    const e = world.createEntity();
    world.add(e, Position, { x: 0, y: 0, z: 0 });
    world.add(e, Clay, { type: 'standard' });
    world.remove(e, Clay);
    expect(world.has(e, Clay)).toBe(false);
    world.destroyEntity(e);
    expect(world.isAlive(e)).toBe(false);
    expect(world.get(e, Position)).toBeUndefined();
    expect(() => world.add(e, Clay, { type: 'midi' })).toThrow('not alive');
  });

  it('recycles entity ids', () => {
    const world = new World();
    const a = world.createEntity();
    world.destroyEntity(a);
    expect(world.createEntity()).toBe(a);
    expect(world.entityCount).toBe(1);
  });

  it('queries entities that have all requested components', () => {
    const world = new World();
    const moving = world.createEntity();
    world.add(moving, Position, { x: 0, y: 0, z: 0 });
    world.add(moving, Velocity, { x: 1, y: 0, z: 0 });
    const still = world.createEntity();
    world.add(still, Position, { x: 5, y: 0, z: 0 });

    const found: number[] = [];
    world.each([Position, Velocity], (e) => found.push(e));
    expect(found).toEqual([moving]);
    expect(world.count([Position])).toBe(2);
    expect(world.count([Clay])).toBe(0);
  });

  it('allows destroying entities during a query', () => {
    const world = new World();
    for (let i = 0; i < 5; i++) world.add(world.createEntity(), Clay, { type: 'standard' });
    world.each([Clay], (e) => world.destroyEntity(e));
    expect(world.entityCount).toBe(0);
  });
});
