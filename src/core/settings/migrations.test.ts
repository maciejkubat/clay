import { describe, expect, it } from 'vitest';
import { runMigrations, validateMigrations, type Migration } from './migrations';
import { SETTINGS_MIGRATIONS, SETTINGS_VERSION } from './settingsSchema';

const migrations: Migration[] = [
  // v1 -> v2: rename audio.volume to audio.master
  {
    from: 1,
    migrate: ({ audio, ...rest }) => {
      const { volume, ...a } = (audio ?? {}) as Record<string, unknown>;
      return { ...rest, audio: { ...a, master: volume } };
    },
  },
  // v2 -> v3: move fov from gameplay to graphics
  {
    from: 2,
    migrate: (s) => {
      const gameplay = (s.gameplay ?? {}) as Record<string, unknown>;
      const { fov, ...g } = gameplay;
      return { ...s, gameplay: g, graphics: { ...(s.graphics as object), fov } };
    },
  },
];

describe('runMigrations', () => {
  it('applies every step in order', () => {
    const v1 = { audio: { volume: 0.4 }, gameplay: { fov: 80, crosshair: true } };
    const result = runMigrations(v1, 1, 3, migrations);
    expect(result.applied).toEqual([1, 2]);
    expect(result.data).toEqual({
      audio: { master: 0.4 },
      gameplay: { crosshair: true },
      graphics: { fov: 80 },
    });
    expect(result.fromNewerVersion).toBe(false);
  });

  it('starts from the stored version', () => {
    const v2 = { audio: { master: 0.4 }, gameplay: { fov: 90 } };
    expect(runMigrations(v2, 2, 3, migrations).applied).toEqual([2]);
  });

  it('does nothing when already current', () => {
    const data = { a: 1 };
    const result = runMigrations(data, 3, 3, migrations);
    expect(result).toEqual({ data, applied: [], fromNewerVersion: false });
  });

  it('flags data from a newer version and leaves it unchanged', () => {
    const data = { future: true };
    expect(runMigrations(data, 5, 3, migrations)).toEqual({
      data,
      applied: [],
      fromNewerVersion: true,
    });
  });

  it('throws when a step is missing', () => {
    expect(() => runMigrations({}, 1, 4, migrations)).toThrow('No migration from version 3 to 4');
  });
});

describe('validateMigrations', () => {
  it('accepts a complete chain', () => {
    expect(() => validateMigrations(migrations, 3)).not.toThrow();
  });

  it('rejects gaps, duplicates and out-of-range steps', () => {
    expect(() => validateMigrations([migrations[0]!], 3)).toThrow('found 0');
    expect(() => validateMigrations([...migrations, migrations[0]!], 3)).toThrow('found 2');
    expect(() => validateMigrations([...migrations, { from: 3, migrate: (s) => s }], 3)).toThrow(
      'outside 1..2',
    );
  });

  it('the game settings migration chain is complete', () => {
    expect(() => validateMigrations(SETTINGS_MIGRATIONS, SETTINGS_VERSION)).not.toThrow();
  });
});
