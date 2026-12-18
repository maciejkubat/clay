import { describe, expect, it } from 'vitest';
import { MemoryStorage } from '../storage/keyValueStorage';
import {
  actionFor,
  assignBinding,
  BindingStore,
  defaultBindings,
  describeBinding,
  isValidBinding,
  sanitizeBindings,
  wheelBinding,
} from './bindings';

describe('bindings', () => {
  it('validates binding strings and rejects reserved keys', () => {
    expect(isValidBinding('Key:KeyW')).toBe(true);
    expect(isValidBinding('Key:Space')).toBe(true);
    expect(isValidBinding('Mouse:4')).toBe(true);
    expect(isValidBinding('Wheel:down')).toBe(true);
    expect(isValidBinding('Mouse:7')).toBe(false);
    expect(isValidBinding('Key:Escape')).toBe(false);
    expect(isValidBinding('Key:F5')).toBe(false);
    expect(isValidBinding('Key:Backquote')).toBe(false);
    expect(isValidBinding('KeyW')).toBe(false);
    expect(isValidBinding('Key:')).toBe(false);
  });

  it('describes bindings for people, using the keyboard layout when known', () => {
    expect(describeBinding('Mouse:0')).toBe('Left Mouse');
    expect(describeBinding('Mouse:2')).toBe('Right Mouse');
    expect(describeBinding('Wheel:up')).toBe('Wheel Up');
    expect(describeBinding('Key:Space')).toBe('Space');
    expect(describeBinding('Key:KeyW')).toBe('W');
    expect(describeBinding('Key:Digit3')).toBe('3');
    expect(describeBinding('Key:ShiftLeft')).toBe('Left Shift');
    expect(describeBinding('Key:KeyW', new Map([['KeyW', 'z']]))).toBe('Z'); // AZERTY
    expect(wheelBinding(-120)).toBe('Wheel:up');
  });

  it('gives each action its default binding', () => {
    const bindings = defaultBindings();
    expect(bindings.moveForward).toEqual(['Key:KeyW']);
    expect(bindings.moveBackward).toEqual(['Key:KeyS']);
    expect(bindings.moveLeft).toEqual(['Key:KeyA']);
    expect(bindings.moveRight).toEqual(['Key:KeyD']);
    expect(bindings.fire).toEqual(['Mouse:0']);
    expect(bindings.pull).toEqual(['Key:Space']);
    expect(actionFor(bindings, 'Key:KeyR')).toBe('reload');
    expect(actionFor(bindings, 'Key:KeyQ')).toBeUndefined();
  });

  it('assigns, adds and clears slots without mutating the input', () => {
    const start = defaultBindings();
    const added = assignBinding(start, 'fire', 1, 'Key:KeyF');
    expect(added.bindings.fire).toEqual(['Mouse:0', 'Key:KeyF']);
    expect(added.displaced).toBeUndefined();
    expect(start.fire).toEqual(['Mouse:0']);

    const replaced = assignBinding(added.bindings, 'fire', 0, 'Mouse:1');
    expect(replaced.bindings.fire).toEqual(['Mouse:1', 'Key:KeyF']);

    const cleared = assignBinding(replaced.bindings, 'fire', 0, undefined);
    expect(cleared.bindings.fire).toEqual(['Key:KeyF']);
  });

  it('moves a binding that another action used, and reports that action', () => {
    const { bindings, displaced } = assignBinding(defaultBindings(), 'reload', 0, 'Key:Space');
    expect(bindings.reload).toEqual(['Key:Space']);
    expect(bindings.pull).toEqual([]);
    expect(displaced).toBe('pull');
  });

  it('rebinding an action to a key it already has keeps both slots', () => {
    const two = assignBinding(defaultBindings(), 'pull', 1, 'Key:KeyE').bindings;
    const same = assignBinding(two, 'pull', 0, 'Key:Space');
    expect(same.bindings.pull).toEqual(['Key:Space', 'Key:KeyE']);
    expect(same.displaced).toBeUndefined();

    const swapped = assignBinding(two, 'pull', 1, 'Key:Space');
    expect(swapped.bindings.pull).toEqual(['Key:KeyE', 'Key:Space']);
    expect(swapped.displaced).toBeUndefined();
  });

  it('refuses invalid slots and bindings', () => {
    expect(() => assignBinding(defaultBindings(), 'fire', 2, 'Key:KeyF')).toThrow(RangeError);
    expect(() => assignBinding(defaultBindings(), 'fire', 0, 'Key:Escape')).toThrow();
  });

  it('repairs untrusted stored data', () => {
    const { bindings, issues } = sanitizeBindings({
      fire: ['Mouse:0', 'Key:Escape', 42],
      reload: ['Mouse:0', 'Key:KeyT'], // Mouse:0 already used by fire
      pause: 'Key:KeyP',
      jump: ['Key:Space'],
    });
    expect(bindings.fire).toEqual(['Mouse:0']);
    expect(bindings.reload).toEqual(['Key:KeyT']);
    expect(bindings.pause).toEqual(['Key:KeyP']); // not a list: default kept
    expect(bindings.pull).toEqual(['Key:Space']); // missing: default kept
    expect(issues).toHaveLength(5);
    expect(sanitizeBindings(undefined).issues).toEqual([]);
    expect(sanitizeBindings('nope').issues).toHaveLength(1);
  });

  it('saves and loads bindings', () => {
    const storage = new MemoryStorage();
    const store = new BindingStore(storage);
    expect(store.load()).toEqual(defaultBindings());

    const changed = assignBinding(defaultBindings(), 'pull', 0, 'Key:KeyE').bindings;
    expect(store.save(changed)).toBe(true);
    expect(JSON.parse(storage.getItem('clay.input.bindings') ?? '')).toMatchObject({ version: 1 });
    expect(new BindingStore(storage).load()).toEqual(changed);

    store.clear();
    expect(new BindingStore(storage).load()).toEqual(defaultBindings());
  });

  it('falls back to defaults when stored data is unreadable', () => {
    const storage = new MemoryStorage();
    storage.setItem('clay.input.bindings', '{not json');
    const store = new BindingStore(storage);
    expect(store.load()).toEqual(defaultBindings());
    expect(store.loadIssues).toHaveLength(1);
  });

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const store = new BindingStore(broken);
    expect(store.load()).toEqual(defaultBindings());
    expect(store.save(defaultBindings())).toBe(false);
    expect(() => store.clear()).not.toThrow();
  });
});
