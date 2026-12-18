import type { KeyValueStorage } from '../storage/keyValueStorage';
import { runMigrations, type Migration } from '../settings/migrations';
import { isRecord } from '../settings/schema';
import { ACTION_IDS, ACTIONS, MAX_BINDINGS_PER_ACTION, type Action } from './actions';

/**
 * A physical input, stored as a short string:
 *   'Key:KeyW'  keyboard (KeyboardEvent.code: the physical key, independent of layout)
 *   'Mouse:0'   mouse button (0 left, 1 middle, 2 right, 3 back, 4 forward)
 *   'Wheel:up'  mouse wheel step (an instant press)
 */
export type Binding = string;

export type ActionBindings = Record<Action, Binding[]>;

/**
 * Keys that can't be bound: Escape always exits pointer lock (browser rule), function keys
 * are taken by the browser, Backquote opens the debug panel, modifiers/OS keys are unreliable.
 */
const RESERVED_KEYS = new Set([
  'Escape',
  'Backquote',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
  'ContextMenu',
  'Tab',
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
]);

const KEY_CODE = /^Key:([A-Za-z][A-Za-z0-9]*)$/;

export function isValidBinding(binding: string): boolean {
  if (/^Mouse:[0-4]$/.test(binding)) return true;
  if (binding === 'Wheel:up' || binding === 'Wheel:down') return true;
  const key = KEY_CODE.exec(binding)?.[1];
  return key !== undefined && !RESERVED_KEYS.has(key);
}

export function isReservedKey(code: string): boolean {
  return RESERVED_KEYS.has(code);
}

export const keyBinding = (code: string): Binding => `Key:${code}`;
export const mouseBinding = (button: number): Binding => `Mouse:${button}`;
export const wheelBinding = (deltaY: number): Binding => (deltaY < 0 ? 'Wheel:up' : 'Wheel:down');

const MOUSE_NAMES = ['Left Mouse', 'Middle Mouse', 'Right Mouse', 'Mouse Back', 'Mouse Forward'];
const KEY_NAMES: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Backspace: 'Backspace',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  CapsLock: 'Caps Lock',
};

/** Physical-key → character map of the user's keyboard layout (Keyboard Map API), if known. */
export type KeyboardLayout = ReadonlyMap<string, string>;

/** Human-readable name, e.g. "Left Mouse", "Space", "W" (or "Z" on an AZERTY layout). */
export function describeBinding(binding: Binding, layout?: KeyboardLayout): string {
  if (binding.startsWith('Mouse:')) return MOUSE_NAMES[Number(binding.slice(6))] ?? binding;
  if (binding === 'Wheel:up') return 'Wheel Up';
  if (binding === 'Wheel:down') return 'Wheel Down';
  const code = binding.slice(4);
  const fromLayout = layout?.get(code);
  if (fromLayout && fromLayout.trim()) return fromLayout.toUpperCase();
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

export function defaultBindings(): ActionBindings {
  return Object.fromEntries(ACTION_IDS.map((a) => [a, [...ACTIONS[a].defaults]])) as ActionBindings;
}

/** Which action (if any) a binding is assigned to. */
export function actionFor(bindings: ActionBindings, binding: Binding): Action | undefined {
  return ACTION_IDS.find((a) => bindings[a].includes(binding));
}

/**
 * Assigns `binding` to `action` at `slot` (0 primary, 1 secondary), or clears the slot when
 * `binding` is undefined. A binding belongs to one action only: if another action had it,
 * it's removed there and that action is returned so the UI can tell the player.
 */
export function assignBinding(
  bindings: ActionBindings,
  action: Action,
  slot: number,
  binding: Binding | undefined,
): { bindings: ActionBindings; displaced: Action | undefined } {
  if (slot < 0 || slot >= MAX_BINDINGS_PER_ACTION) throw new RangeError(`Invalid slot ${slot}`);
  if (binding !== undefined && !isValidBinding(binding))
    throw new Error(`Invalid binding "${binding}"`);
  const next = Object.fromEntries(ACTION_IDS.map((a) => [a, [...bindings[a]]])) as ActionBindings;
  let displaced: Action | undefined;
  if (binding !== undefined) {
    for (const other of ACTION_IDS) {
      const index = next[other].indexOf(binding);
      if (other === action || index === -1) continue;
      next[other].splice(index, 1);
      displaced = other;
    }
  }
  const slots = next[action];
  const existing = binding === undefined ? -1 : slots.indexOf(binding);
  if (binding === undefined) {
    slots.splice(slot, 1);
  } else if (existing !== -1) {
    // Already bound to this action: putting it in the other slot swaps the two
    const target = Math.min(slot, slots.length - 1);
    [slots[existing], slots[target]] = [slots[target] ?? binding, binding];
  } else if (slot < slots.length) {
    slots[slot] = binding;
  } else {
    slots.push(binding);
  }
  next[action] = slots.slice(0, MAX_BINDINGS_PER_ACTION);
  return { bindings: next, displaced };
}

/** Repairs untrusted data: unknown actions dropped, invalid/duplicate bindings removed. */
export function sanitizeBindings(raw: unknown): { bindings: ActionBindings; issues: string[] } {
  const issues: string[] = [];
  const result = defaultBindings();
  if (!isRecord(raw))
    return { bindings: result, issues: raw === undefined ? [] : ['bindings are not an object'] };
  const used = new Set<string>();
  for (const action of ACTION_IDS) {
    const list = raw[action];
    if (list === undefined) continue; // keep defaults for actions added later
    if (!Array.isArray(list)) {
      issues.push(`${action}: not a list`);
      continue;
    }
    result[action] = [];
    for (const binding of list) {
      if (typeof binding !== 'string' || !isValidBinding(binding)) {
        issues.push(`${action}: invalid binding ${JSON.stringify(binding)}`);
      } else if (used.has(binding)) {
        issues.push(`${action}: ${binding} is already used by another action`);
      } else if (result[action].length < MAX_BINDINGS_PER_ACTION) {
        result[action].push(binding);
        used.add(binding);
      }
    }
  }
  for (const key of Object.keys(raw)) {
    if (!(ACTION_IDS as string[]).includes(key)) issues.push(`${key}: unknown action removed`);
  }
  return { bindings: result, issues };
}

export const BINDINGS_VERSION = 1;
export const BINDINGS_MIGRATIONS: readonly Migration[] = [];
const STORAGE_KEY = 'clay.input.bindings';

/** Loads and saves bindings (localStorage), versioned like the settings (T-9.1.4). */
export class BindingStore {
  private readonly storage: KeyValueStorage;
  readonly loadIssues: string[] = [];

  constructor(storage: KeyValueStorage) {
    this.storage = storage;
  }

  load(): ActionBindings {
    let raw: string | null;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
    } catch {
      raw = null;
    }
    if (raw === null) return defaultBindings();
    try {
      const parsed: unknown = JSON.parse(raw);
      const version =
        isRecord(parsed) && Number.isInteger(parsed.version) ? (parsed.version as number) : 1;
      const data = isRecord(parsed) && isRecord(parsed.bindings) ? parsed.bindings : {};
      const migrated = runMigrations(data, version, BINDINGS_VERSION, BINDINGS_MIGRATIONS).data;
      const { bindings, issues } = sanitizeBindings(migrated);
      this.loadIssues.push(...issues);
      return bindings;
    } catch (error) {
      this.loadIssues.push(`stored bindings unreadable (${String(error)}); using defaults`);
      return defaultBindings();
    }
  }

  save(bindings: ActionBindings): boolean {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify({ version: BINDINGS_VERSION, bindings }));
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    try {
      this.storage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}
