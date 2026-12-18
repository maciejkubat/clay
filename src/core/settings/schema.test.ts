import { describe, expect, it } from 'vitest';
import { boolean, coerceField, color, defaultsOf, number, oneOf, sanitize } from './schema';
import { SETTINGS_SCHEMA } from './settingsSchema';

const schema = {
  audio: { master: number(0.8, { min: 0, max: 1, step: 0.05 }), muted: boolean(false) },
  graphics: { preset: oneOf(['low', 'high'], 'high'), tint: color('#ff6a00') },
} as const;

describe('settings schema', () => {
  it('builds defaults from the schema', () => {
    expect(defaultsOf(schema)).toEqual({
      audio: { master: 0.8, muted: false },
      graphics: { preset: 'high', tint: '#ff6a00' },
    });
  });

  it('coerces values: clamps and rounds numbers, validates enums and colors', () => {
    const master = schema.audio.master;
    expect(coerceField(master, 2)).toBe(1);
    expect(coerceField(master, -1)).toBe(0);
    expect(coerceField(master, 0.333)).toBe(0.35);
    expect(coerceField(master, 0.1 + 0.2)).toBe(0.3); // no float noise
    expect(coerceField(master, Number.NaN)).toBeUndefined();
    expect(coerceField(master, '0.5')).toBeUndefined();
    expect(coerceField(schema.audio.muted, 1)).toBeUndefined();
    expect(coerceField(schema.graphics.preset, 'ultra')).toBeUndefined();
    expect(coerceField(schema.graphics.tint, '#ABCDEF')).toBe('#abcdef');
    expect(coerceField(schema.graphics.tint, 'red')).toBeUndefined();
  });

  it('sanitizes untrusted data and reports what it changed', () => {
    const { settings, issues } = sanitize(schema, {
      audio: { master: 5, muted: 'yes', volume: 3 },
      graphics: { preset: 'low' },
      network: { region: 'eu' },
    });
    expect(settings).toEqual({
      audio: { master: 1, muted: false },
      graphics: { preset: 'low', tint: '#ff6a00' },
    });
    expect(issues).toEqual([
      'audio.master: 5 adjusted to 1',
      'audio.muted: invalid value "yes", using default',
      'audio.volume: unknown setting removed',
      'network: unknown section removed',
    ]);
  });

  it('falls back to defaults for non-object data', () => {
    expect(sanitize(schema, 'garbage').settings).toEqual(defaultsOf(schema));
    expect(sanitize(schema, [1, 2]).issues).toContain('settings are not an object; using defaults');
  });

  it('game settings defaults are valid against their own schema', () => {
    const { issues } = sanitize(SETTINGS_SCHEMA, defaultsOf(SETTINGS_SCHEMA));
    expect(issues).toEqual([]);
  });
});
