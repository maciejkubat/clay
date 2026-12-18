/**
 * Tiny schema DSL for settings: each field declares its type, default and valid range.
 * The TypeScript type of the settings, the defaults and the validation of stored data all
 * come from the same schema, so they can't drift apart.
 */

export interface NumberField {
  kind: 'number';
  default: number;
  min: number;
  max: number;
  /** Values are rounded to this step (e.g. 0.05 for sliders). */
  step?: number;
}

export interface BooleanField {
  kind: 'boolean';
  default: boolean;
}

export interface EnumField<T extends string = string> {
  kind: 'enum';
  default: T;
  values: readonly T[];
}

/** CSS hex color, `#rrggbb`. */
export interface ColorField {
  kind: 'color';
  default: string;
}

export type Field = NumberField | BooleanField | EnumField | ColorField;
export type SectionSchema = Readonly<Record<string, Field>>;
export type SettingsSchema = Readonly<Record<string, SectionSchema>>;

export type FieldValue<F> = F extends NumberField
  ? number
  : F extends BooleanField
    ? boolean
    : F extends EnumField<infer T>
      ? T
      : F extends ColorField
        ? string
        : never;

/** Settings object type for a schema: `{ section: { field: value } }`. */
export type InferSettings<S extends SettingsSchema> = {
  readonly [Section in keyof S]: { readonly [K in keyof S[Section]]: FieldValue<S[Section][K]> };
};

export const number = (
  defaultValue: number,
  range: { min: number; max: number; step?: number },
): NumberField => ({ kind: 'number', default: defaultValue, ...range });

export const boolean = (defaultValue: boolean): BooleanField => ({
  kind: 'boolean',
  default: defaultValue,
});

export const oneOf = <const T extends string>(
  values: readonly T[],
  defaultValue: T,
): EnumField<T> => ({
  kind: 'enum',
  default: defaultValue,
  values,
});

export const color = (defaultValue: string): ColorField => ({
  kind: 'color',
  default: defaultValue,
});

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Coerces one value to a field: numbers are clamped and rounded to `step`, anything invalid
 * becomes undefined (the caller falls back to the default or the current value).
 */
export function coerceField(field: Field, value: unknown): unknown {
  switch (field.kind) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      let n = Math.min(field.max, Math.max(field.min, value));
      if (field.step) n = Math.round(n / field.step) * field.step;
      return Number(n.toFixed(6)); // drop float noise from step rounding
    }
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'enum':
      return typeof value === 'string' && field.values.includes(value) ? value : undefined;
    case 'color':
      return typeof value === 'string' && HEX_COLOR.test(value) ? value.toLowerCase() : undefined;
  }
}

export function defaultsOf<S extends SettingsSchema>(schema: S): InferSettings<S> {
  const result: Record<string, Record<string, unknown>> = {};
  for (const [section, fields] of Object.entries(schema)) {
    result[section] = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.default]));
  }
  return result as InferSettings<S>;
}

export interface SanitizeResult<S extends SettingsSchema> {
  settings: InferSettings<S>;
  /** Human-readable notes about values that were dropped or corrected. */
  issues: string[];
}

/**
 * Builds a complete, valid settings object from untrusted data (localStorage, imports):
 * missing or invalid values get their defaults, numbers are clamped, unknown keys are dropped.
 */
export function sanitize<S extends SettingsSchema>(schema: S, raw: unknown): SanitizeResult<S> {
  const issues: string[] = [];
  const input = isRecord(raw) ? raw : {};
  if (raw !== undefined && !isRecord(raw))
    issues.push('settings are not an object; using defaults');

  const result: Record<string, Record<string, unknown>> = {};
  for (const [section, fields] of Object.entries(schema)) {
    const rawSection = isRecord(input[section]) ? input[section] : {};
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(fields)) {
      const value = rawSection[key];
      if (value === undefined) {
        out[key] = field.default;
        continue;
      }
      const coerced = coerceField(field, value);
      if (coerced === undefined) {
        issues.push(`${section}.${key}: invalid value ${JSON.stringify(value)}, using default`);
        out[key] = field.default;
      } else {
        if (coerced !== value)
          issues.push(
            `${section}.${key}: ${JSON.stringify(value)} adjusted to ${JSON.stringify(coerced)}`,
          );
        out[key] = coerced;
      }
    }
    for (const key of Object.keys(rawSection)) {
      if (!(key in fields)) issues.push(`${section}.${key}: unknown setting removed`);
    }
    result[section] = out;
  }
  for (const section of Object.keys(input)) {
    if (!(section in schema)) issues.push(`${section}: unknown section removed`);
  }
  return { settings: result as InferSettings<S>, issues };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
