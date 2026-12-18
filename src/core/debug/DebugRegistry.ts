import type { Color } from 'three';
import { EventBus } from '../EventBus';

/** Property names of T whose values are assignable to V. */
type KeysOfType<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T] & string;

interface ControlOptions<V> {
  /** Display name. Defaults to the property name. */
  label?: string;
  onChange?: (value: V) => void;
}

export interface NumberOptions extends ControlOptions<number> {
  min?: number;
  max?: number;
  step?: number;
}

/** Declarative description of one debug control; a UI (the dev-only DebugPanel) renders it. */
export type DebugControl =
  | ({ kind: 'number'; target: object; key: string } & NumberOptions)
  | ({ kind: 'boolean'; target: object; key: string } & ControlOptions<boolean>)
  | ({ kind: 'text'; target: object; key: string } & ControlOptions<string>)
  | ({ kind: 'color'; target: object; key: string } & ControlOptions<Color | number | string>)
  | ({
      kind: 'select';
      target: object;
      key: string;
      options: readonly unknown[] | Record<string, unknown>;
    } & ControlOptions<unknown>)
  | { kind: 'monitor'; target: object; key: string; label?: string; decimals?: number }
  | { kind: 'button'; label: string; action: () => void };

// A type alias (not an interface) so it satisfies the EventMap index constraint
export type DebugRegistryEvents = {
  'control:add': { folder: DebugFolder; control: DebugControl };
  'folder:add': { folder: DebugFolder };
  'folder:remove': { folder: DebugFolder };
};

/**
 * A group of debug controls. Methods return `this` so calls can be chained:
 *
 *   engine.debug.folder('Wind')
 *     .number(wind, 'speed', { min: 0, max: 30, step: 0.1 })
 *     .boolean(wind, 'gusts')
 *     .monitor(wind, 'currentGust', { decimals: 2 });
 *
 * When the registry is disabled (production), every method is a no-op.
 */
export class DebugFolder {
  readonly name: string;
  readonly parent: DebugFolder | undefined;
  readonly controls: DebugControl[] = [];
  readonly folders: DebugFolder[] = [];
  private readonly registry: DebugRegistry;

  constructor(registry: DebugRegistry, name: string, parent?: DebugFolder) {
    this.registry = registry;
    this.name = name;
    this.parent = parent;
  }

  /** Slash-separated path from the root, e.g. "Rendering/Shadows". */
  get path(): string {
    return this.parent && this.parent.parent ? `${this.parent.path}/${this.name}` : this.name;
  }

  number<T extends object>(
    target: T,
    key: KeysOfType<T, number>,
    options: NumberOptions = {},
  ): this {
    return this.add({ kind: 'number', target, key, ...options });
  }

  boolean<T extends object>(
    target: T,
    key: KeysOfType<T, boolean>,
    options: ControlOptions<boolean> = {},
  ): this {
    return this.add({ kind: 'boolean', target, key, ...options });
  }

  text<T extends object>(
    target: T,
    key: KeysOfType<T, string>,
    options: ControlOptions<string> = {},
  ): this {
    return this.add({ kind: 'text', target, key, ...options });
  }

  /** A three.js `Color`, a hex number (0xff8800) or a CSS color string. */
  color<T extends object>(
    target: T,
    key: KeysOfType<T, Color | number | string>,
    options: ControlOptions<Color | number | string> = {},
  ): this {
    return this.add({ kind: 'color', target, key, ...options });
  }

  /** Dropdown. `options` is a list of values or a `{ label: value }` map. */
  select<T extends object, K extends keyof T & string>(
    target: T,
    key: K,
    options: readonly T[K][] | Record<string, T[K]>,
    controlOptions: ControlOptions<T[K]> = {},
  ): this {
    return this.add({
      kind: 'select',
      target,
      key,
      options,
      ...(controlOptions as ControlOptions<unknown>),
    });
  }

  /** Read-only value that refreshes every frame (counters, current state, computed values). */
  monitor<T extends object>(
    target: T,
    key: KeysOfType<T, number | string | boolean | undefined>,
    options: { label?: string; decimals?: number } = {},
  ): this {
    return this.add({ kind: 'monitor', target, key, ...options });
  }

  button(label: string, action: () => void): this {
    return this.add({ kind: 'button', label, action });
  }

  /** Returns the child folder with this name, creating it if needed. */
  folder(name: string): DebugFolder {
    if (!this.registry.enabled) return this;
    const existing = this.folders.find((f) => f.name === name);
    if (existing) return existing;
    const folder = new DebugFolder(this.registry, name, this);
    this.folders.push(folder);
    this.registry.events.emit('folder:add', { folder });
    return folder;
  }

  /** Removes this folder and its controls (e.g. when a system is disposed). */
  remove(): void {
    if (!this.registry.enabled || !this.parent) return;
    const siblings = this.parent.folders;
    const index = siblings.indexOf(this);
    if (index === -1) return;
    siblings.splice(index, 1);
    this.registry.events.emit('folder:remove', { folder: this });
  }

  private add(control: DebugControl): this {
    if (!this.registry.enabled) return this;
    this.controls.push(control);
    this.registry.events.emit('control:add', { folder: this, control });
    return this;
  }
}

export type DebugSnapshot = Record<string, Record<string, number | string | boolean>>;

/**
 * Central list of debug controls (T-12.4.5). Systems describe what can be tuned; the
 * dev-only DebugPanel turns that into a lil-gui panel, including folders added later.
 */
export class DebugRegistry {
  readonly enabled: boolean;
  readonly root: DebugFolder;
  readonly events = new EventBus<DebugRegistryEvents>();

  constructor(enabled: boolean) {
    this.enabled = enabled;
    this.root = new DebugFolder(this, '');
  }

  /** Top-level folder, created on first use. */
  folder(name: string): DebugFolder {
    return this.root.folder(name);
  }

  /**
   * Current values of all editable controls, grouped by folder path. Use it to copy tuned
   * values back into code.
   */
  snapshot(): DebugSnapshot {
    const result: DebugSnapshot = {};
    const visit = (folder: DebugFolder) => {
      const values: Record<string, number | string | boolean> = {};
      for (const control of folder.controls) {
        if (control.kind === 'button' || control.kind === 'monitor') continue;
        const value = (control.target as Record<string, unknown>)[control.key];
        const name = control.label ?? control.key;
        if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
          values[name] = value;
        } else if (isColor(value)) {
          values[name] = `#${value.getHexString()}`;
        }
      }
      if (folder.parent && Object.keys(values).length > 0) result[folder.path] = values;
      folder.folders.forEach(visit);
    };
    visit(this.root);
    return result;
  }
}

function isColor(value: unknown): value is Color {
  return typeof value === 'object' && value !== null && (value as Color).isColor === true;
}
