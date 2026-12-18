import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorage, type KeyValueStorage } from '../storage/keyValueStorage';
import type { Migration } from './migrations';
import { boolean, defaultsOf, number, oneOf } from './schema';
import { createSettingsStore, SettingsStore } from './SettingsStore';
import { SETTINGS_SCHEMA, SETTINGS_VERSION } from './settingsSchema';

const schema = {
  audio: { master: number(0.8, { min: 0, max: 1, step: 0.05 }), muted: boolean(false) },
  graphics: {
    preset: oneOf(['low', 'medium', 'high'], 'high'),
    maxPixelRatio: number(2, { min: 0.5, max: 3, step: 0.25 }),
  },
} as const;

/** v1 stored `audio.volume` (0..100); v2 renamed it to `master` (0..1). */
const migrations: Migration[] = [
  {
    from: 1,
    migrate: (s) => {
      const audio = (s.audio ?? {}) as Record<string, unknown>;
      const { volume, ...rest } = audio;
      return {
        ...s,
        audio: { ...rest, master: typeof volume === 'number' ? volume / 100 : undefined },
      };
    },
  },
];

function makeStore(storage: KeyValueStorage = new MemoryStorage()) {
  return new SettingsStore({ schema, version: 2, migrations, storage, autoFlush: false });
}

function stored(storage: KeyValueStorage): unknown {
  const raw = storage.getItem('clay.settings');
  return raw === null ? null : JSON.parse(raw);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SettingsStore: values and validation (T-12.7.1)', () => {
  it("starts with defaults and doesn't write anything until something changes", () => {
    const storage = new MemoryStorage();
    const store = makeStore(storage);
    expect(store.current).toEqual(defaultsOf(schema));
    expect(store.get('audio').master).toBe(0.8);
    vi.runAllTimers();
    expect(stored(storage)).toBeNull();
    expect(store.loadIssues).toEqual([]);
  });

  it('validates updates: clamps, rounds, ignores invalid values and unknown keys', () => {
    const store = makeStore();
    store.set('audio', { master: 1.7 });
    expect(store.get('audio').master).toBe(1);
    store.set('graphics', { maxPixelRatio: 1.1 });
    expect(store.get('graphics').maxPixelRatio).toBe(1);
    store.set('graphics', { preset: 'ultra' as 'high' });
    expect(store.get('graphics').preset).toBe('high');
    store.set('audio', { loudness: 3 } as never);
    expect(store.get('audio')).toEqual({ master: 1, muted: false });
    expect(() => store.set('network' as never, {} as never)).toThrow('Unknown settings section');
  });

  it('returns frozen settings', () => {
    const store = makeStore();
    expect(Object.isFrozen(store.current)).toBe(true);
    expect(Object.isFrozen(store.get('audio'))).toBe(true);
  });

  it('resets one section or everything', () => {
    const store = makeStore();
    store.set('audio', { master: 0.2, muted: true });
    store.set('graphics', { preset: 'low' });
    store.reset('audio');
    expect(store.get('audio')).toEqual({ master: 0.8, muted: false });
    expect(store.get('graphics').preset).toBe('low');
    store.reset();
    expect(store.current).toEqual(defaultsOf(schema));
  });

  it('createSettingsStore() uses the game schema and version', () => {
    const store = createSettingsStore({ storage: new MemoryStorage(), autoFlush: false });
    expect(store.version).toBe(SETTINGS_VERSION);
    expect(store.current).toEqual(defaultsOf(SETTINGS_SCHEMA));
  });
});

describe('SettingsStore: persistence (T-12.7.2)', () => {
  it('saves after a quiet period, batching rapid changes', () => {
    const storage = new MemoryStorage();
    const setItem = vi.spyOn(storage, 'setItem');
    const store = makeStore(storage);
    store.set('audio', { master: 0.5 });
    store.set('audio', { master: 0.55 });
    store.set('audio', { master: 0.6 });
    expect(setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(setItem).toHaveBeenCalledOnce();
    expect(stored(storage)).toEqual({
      version: 2,
      settings: {
        audio: { master: 0.6, muted: false },
        graphics: { preset: 'high', maxPixelRatio: 2 },
      },
    });
  });

  it('flush() writes immediately; a new store loads the saved values', () => {
    const storage = new MemoryStorage();
    const store = makeStore(storage);
    store.set('graphics', { preset: 'low', maxPixelRatio: 1.5 });
    store.flush();
    const reloaded = makeStore(storage);
    expect(reloaded.get('graphics')).toEqual({ preset: 'low', maxPixelRatio: 1.5 });
  });

  it('keeps working in memory when storage writes fail', () => {
    const storage = new MemoryStorage();
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const store = makeStore(storage);
    store.set('audio', { muted: true });
    store.flush();
    expect(store.persistent).toBe(false);
    expect(store.get('audio').muted).toBe(true);
  });

  it('recovers from corrupt JSON and keeps a backup of it', () => {
    const storage = new MemoryStorage();
    storage.setItem('clay.settings', '{not json');
    const store = makeStore(storage);
    expect(store.current).toEqual(defaultsOf(schema));
    expect(store.loadIssues).toContain('stored settings are not valid JSON; using defaults');
    expect(storage.getItem('clay.settings.corrupt')).toBe('{not json');
  });

  it('repairs invalid stored values and rewrites the cleaned data', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      'clay.settings',
      JSON.stringify({ version: 2, settings: { audio: { master: 9, muted: 'no' }, extra: {} } }),
    );
    const store = makeStore(storage);
    expect(store.get('audio')).toEqual({ master: 1, muted: false });
    expect(store.loadIssues).toHaveLength(3);
    expect((stored(storage) as { settings: unknown }).settings).toEqual(store.current);
  });
});

describe('SettingsStore: versioning and migrations (T-12.7.3, T-12.5.5)', () => {
  it('migrates old data to the current version and saves it', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      'clay.settings',
      JSON.stringify({ version: 1, settings: { audio: { volume: 40, muted: true } } }),
    );
    const store = makeStore(storage);
    expect(store.get('audio')).toEqual({ master: 0.4, muted: true });
    expect(store.loadIssues).toContain('migrated settings from version 1 to 2');
    expect(stored(storage)).toEqual({ version: 2, settings: store.current });
  });

  it('treats data without a version envelope as version 1', () => {
    const storage = new MemoryStorage();
    storage.setItem('clay.settings', JSON.stringify({ audio: { volume: 25 } }));
    expect(makeStore(storage).get('audio').master).toBe(0.25);
  });

  it('keeps known values from a newer version without overwriting the stored data', () => {
    const storage = new MemoryStorage();
    const newer = JSON.stringify({
      version: 7,
      settings: { audio: { master: 0.3, spatialMode: 'hrtf' }, graphics: { preset: 'low' } },
    });
    storage.setItem('clay.settings', newer);
    const store = makeStore(storage);
    expect(store.get('audio').master).toBe(0.3);
    expect(store.get('graphics').preset).toBe('low');
    expect(store.loadIssues[0]).toMatch(/newer version \(7\)/);
    expect(storage.getItem('clay.settings')).toBe(newer); // untouched until the player changes something
  });

  it('falls back to defaults (with a backup) when a migration throws', () => {
    const storage = new MemoryStorage();
    const raw = JSON.stringify({ version: 1, settings: { audio: { volume: 50 } } });
    storage.setItem('clay.settings', raw);
    const broken: Migration[] = [
      {
        from: 1,
        migrate: () => {
          throw new Error('boom');
        },
      },
    ];
    const store = new SettingsStore({
      schema,
      version: 2,
      migrations: broken,
      storage,
      autoFlush: false,
    });
    expect(store.current).toEqual(defaultsOf(schema));
    expect(store.loadIssues[0]).toMatch(/migration failed/);
    expect(storage.getItem('clay.settings.corrupt')).toBe(raw);
  });
});

describe('SettingsStore: subscriptions (T-12.7.4)', () => {
  it('notifies subscribers with next and previous settings, only on real changes', () => {
    const store = makeStore();
    const listener = vi.fn<(next: typeof store.current, prev: typeof store.current) => void>();
    const off = store.subscribe(listener);
    store.set('audio', { master: 0.5 });
    store.set('audio', { master: 0.5 }); // unchanged: no notification
    expect(listener).toHaveBeenCalledOnce();
    const [next, prev] = listener.mock.calls[0]!;
    expect(next.audio.master).toBe(0.5);
    expect(prev.audio.master).toBe(0.8);
    off();
    store.set('audio', { master: 0.1 });
    expect(listener).toHaveBeenCalledOnce();
  });

  it('select() fires only when the selected value changes', () => {
    const store = makeStore();
    const onRatio = vi.fn();
    store.select((s) => s.graphics.maxPixelRatio, onRatio);
    store.set('audio', { master: 0.2 }); // other section
    store.set('graphics', { preset: 'low' }); // same section, other field
    expect(onRatio).not.toHaveBeenCalled();
    store.set('graphics', { maxPixelRatio: 1 });
    expect(onRatio).toHaveBeenCalledWith(1, 2);
  });

  it('select() with immediate applies the current value right away', () => {
    const store = makeStore();
    const onMuted = vi.fn();
    store.select((s) => s.audio.muted, onMuted, { immediate: true });
    expect(onMuted).toHaveBeenCalledWith(false, undefined);
  });

  it('keeps unchanged sections identical, so section selectors are cheap', () => {
    const store = makeStore();
    const graphicsBefore = store.get('graphics');
    store.set('audio', { master: 0.3 });
    expect(store.get('graphics')).toBe(graphicsBefore);
  });

  it('a failing listener does not stop the others', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = makeStore();
    const good = vi.fn();
    store.subscribe(() => {
      throw new Error('bad listener');
    });
    store.subscribe(good);
    store.set('audio', { muted: true });
    expect(good).toHaveBeenCalledOnce();
  });

  it('dispose() flushes pending changes and removes listeners', () => {
    const storage = new MemoryStorage();
    const store = makeStore(storage);
    const listener = vi.fn();
    store.subscribe(listener);
    store.set('audio', { muted: true });
    store.dispose();
    expect(
      (stored(storage) as { settings: { audio: { muted: boolean } } }).settings.audio.muted,
    ).toBe(true);
    store.set('audio', { muted: false });
    expect(listener).toHaveBeenCalledOnce();
  });
});
