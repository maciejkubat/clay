import { browserStorage, type KeyValueStorage } from '../storage/keyValueStorage';
import { runMigrations, type Migration } from './migrations';
import {
  coerceField,
  defaultsOf,
  isRecord,
  sanitize,
  type InferSettings,
  type SettingsSchema,
} from './schema';
import {
  SETTINGS_MIGRATIONS,
  SETTINGS_SCHEMA,
  SETTINGS_VERSION,
  type SettingsSchemaType,
} from './settingsSchema';

export type Unsubscribe = () => void;

type SectionOf<S extends SettingsSchema, K extends keyof S> = InferSettings<S>[K];
export type SectionPatch<T> = { -readonly [K in keyof T]?: T[K] };

export interface SettingsStoreOptions<S extends SettingsSchema> {
  schema: S;
  version: number;
  migrations: readonly Migration[];
  /** Defaults to localStorage, or memory if it's blocked. */
  storage?: KeyValueStorage;
  /** Storage key. Default 'clay.settings'. */
  key?: string;
  /** Changes are written after this quiet period, so dragging a slider doesn't spam storage. */
  saveDelayMs?: number;
  /** Write pending changes when the page is hidden or closed. Default true in browsers. */
  autoFlush?: boolean;
}

interface StoredEnvelope {
  version: number;
  settings: unknown;
}

/**
 * Player settings (T-12.7.1–T-12.7.4): typed values with defaults, validated updates,
 * persistence with schema versioning and migrations, and change subscriptions.
 *
 *   settings.set('audio', { master: 0.5 });
 *   settings.select((s) => s.graphics.maxPixelRatio, (ratio) => engine.setMaxPixelRatio(ratio));
 */
export class SettingsStore<S extends SettingsSchema = SettingsSchemaType> {
  readonly schema: S;
  readonly version: number;
  /** Problems found while loading (corrupt data, invalid values, migrations applied). */
  readonly loadIssues: string[] = [];

  private _current: InferSettings<S>;
  private _persistent: boolean;
  private readonly storage: KeyValueStorage;
  private readonly key: string;
  private readonly saveDelayMs: number;
  private readonly listeners = new Set<(next: InferSettings<S>, prev: InferSettings<S>) => void>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private dirty = false;
  private readonly detachAutoFlush: (() => void) | undefined;

  constructor(options: SettingsStoreOptions<S>) {
    this.schema = options.schema;
    this.version = options.version;
    this.key = options.key ?? 'clay.settings';
    this.saveDelayMs = options.saveDelayMs ?? 300;

    if (options.storage) {
      this.storage = options.storage;
      this._persistent = true;
    } else {
      const { storage, persistent } = browserStorage();
      this.storage = storage;
      this._persistent = persistent;
      if (!persistent)
        this.loadIssues.push('localStorage unavailable; settings kept in memory only');
    }

    this._current = freeze(this.load(options.migrations));

    const autoFlush = options.autoFlush ?? typeof window !== 'undefined';
    this.detachAutoFlush = autoFlush ? this.attachAutoFlush() : undefined;
  }

  /** Current settings (frozen; changes always go through `set`). */
  get current(): InferSettings<S> {
    return this._current;
  }

  /** False if settings can't be saved (storage blocked or full). */
  get persistent(): boolean {
    return this._persistent;
  }

  get<K extends keyof S>(section: K): SectionOf<S, K> {
    return this._current[section];
  }

  /**
   * Updates fields of one section. Values are validated against the schema: numbers are
   * clamped and rounded to their step, invalid values and unknown keys are ignored (with a
   * warning). Listeners run only if something actually changed.
   */
  set<K extends keyof S & string>(section: K, patch: SectionPatch<SectionOf<S, K>>): void {
    const fields = this.schema[section];
    if (!fields) throw new Error(`Unknown settings section "${section}"`);

    const currentSection = this._current[section] as Record<string, unknown>;
    let nextSection: Record<string, unknown> | undefined;
    for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
      const field = fields[key];
      if (!field) {
        console.warn(`[settings] unknown setting ${section}.${key} ignored`);
        continue;
      }
      const coerced = coerceField(field, value);
      if (coerced === undefined) {
        console.warn(`[settings] invalid value for ${section}.${key}:`, value);
        continue;
      }
      if (coerced !== currentSection[key]) {
        nextSection ??= { ...currentSection };
        nextSection[key] = coerced;
      }
    }
    if (nextSection) this.replace({ ...this._current, [section]: nextSection });
  }

  /** Restores defaults for one section, or for everything. */
  reset(section?: keyof S & string): void {
    const defaults = defaultsOf(this.schema);
    if (section === undefined) {
      this.replace(defaults);
    } else {
      this.replace({ ...this._current, [section]: defaults[section] });
    }
  }

  /** Called after every change with the new and previous settings. */
  subscribe(listener: (next: InferSettings<S>, prev: InferSettings<S>) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Calls `listener` when the selected value changes (compared with `Object.is` by default).
   * Use `immediate` to also receive the current value right away, e.g. to apply it at startup.
   */
  select<T>(
    selector: (settings: InferSettings<S>) => T,
    listener: (value: T, previous: T | undefined) => void,
    options: { immediate?: boolean; equals?: (a: T, b: T) => boolean } = {},
  ): Unsubscribe {
    const equals = options.equals ?? Object.is;
    let value = selector(this._current);
    if (options.immediate) listener(value, undefined);
    return this.subscribe((next) => {
      const nextValue = selector(next);
      if (equals(nextValue, value)) return;
      const previous = value;
      value = nextValue;
      listener(nextValue, previous);
    });
  }

  /** Writes pending changes now (also runs automatically when the page is hidden). */
  flush(): void {
    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.dirty) return;
    this.dirty = false;
    this.write();
  }

  dispose(): void {
    this.flush();
    this.detachAutoFlush?.();
    this.listeners.clear();
  }

  private replace(next: InferSettings<S>): void {
    const prev = this._current;
    this._current = freeze(next);
    this.scheduleSave();
    for (const listener of [...this.listeners]) {
      try {
        listener(this._current, prev);
      } catch (error) {
        console.error('[settings] listener failed', error);
      }
    }
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), this.saveDelayMs);
  }

  private write(): void {
    const envelope: StoredEnvelope = { version: this.version, settings: this._current };
    try {
      this.storage.setItem(this.key, JSON.stringify(envelope));
    } catch (error) {
      if (this._persistent) console.warn('[settings] could not save settings', error);
      this._persistent = false;
    }
  }

  private load(migrations: readonly Migration[]): InferSettings<S> {
    let raw: string | null;
    try {
      raw = this.storage.getItem(this.key);
    } catch {
      raw = null;
    }
    if (raw === null) return defaultsOf(this.schema);

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.loadIssues.push('stored settings are not valid JSON; using defaults');
      this.backupCorrupt(raw);
      return defaultsOf(this.schema);
    }

    // Older data without an envelope is treated as version 1 settings
    const envelope: StoredEnvelope =
      isRecord(parsed) && Number.isInteger(parsed.version) && 'settings' in parsed
        ? { version: parsed.version as number, settings: parsed.settings }
        : { version: 1, settings: parsed };

    let data = isRecord(envelope.settings) ? envelope.settings : {};
    let needsSave = false;
    try {
      const result = runMigrations(data, envelope.version, this.version, migrations);
      data = result.data;
      if (result.applied.length > 0) {
        this.loadIssues.push(
          `migrated settings from version ${envelope.version} to ${this.version}`,
        );
        needsSave = true;
      }
      if (result.fromNewerVersion) {
        this.loadIssues.push(
          `settings are from a newer version (${envelope.version}); unknown values ignored`,
        );
      }
    } catch (error) {
      this.loadIssues.push(`settings migration failed (${String(error)}); using defaults`);
      this.backupCorrupt(raw);
      return defaultsOf(this.schema);
    }

    const { settings, issues } = sanitize(this.schema, data);
    this.loadIssues.push(...issues);
    // Store the cleaned-up version, except for data from a newer game version, which is left
    // alone until the player changes something
    if ((needsSave || issues.length > 0) && envelope.version <= this.version) {
      this._current = settings;
      this.write();
    }
    return settings;
  }

  /** Keeps unreadable data under a separate key instead of silently destroying it. */
  private backupCorrupt(raw: string): void {
    try {
      this.storage.setItem(`${this.key}.corrupt`, raw);
    } catch {
      // ignore: nothing more we can do
    }
  }

  private attachAutoFlush(): () => void {
    const onHide = () => this.flush();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') this.flush();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }
}

/** Shallow-freezes the settings object and each section. */
function freeze<T>(settings: T): T {
  for (const section of Object.values(settings as Record<string, object>)) Object.freeze(section);
  return Object.freeze(settings);
}

/** The game's settings store (localStorage key 'clay.settings'). */
export function createSettingsStore(
  options: Partial<SettingsStoreOptions<SettingsSchemaType>> = {},
): SettingsStore {
  return new SettingsStore({
    schema: SETTINGS_SCHEMA,
    version: SETTINGS_VERSION,
    migrations: SETTINGS_MIGRATIONS,
    ...options,
  });
}
