import type { AssetLoader } from './AssetLoader';
import { ASSET_TYPES, type AssetType, type AssetTypeMap, type TextureOptions } from './types';

export interface AssetManifestEntry extends TextureOptions {
  /** Unique id used in code, e.g. 'trap_house'. */
  key: string;
  type: AssetType;
  /** Relative to the asset root (VITE_ASSET_BASE_URL). */
  url: string;
  /** Approximate download size, used to weight loading progress. */
  bytes?: number;
}

/** Per-venue list of assets (public/assets/venues/<id>/manifest.json). */
export interface AssetManifest {
  id: string;
  version: number;
  /** Loaded behind the loading screen before the venue starts. */
  preload: AssetManifestEntry[];
  /** Loaded on demand (e.g. stands of a sporting course the player hasn't reached yet). */
  lazy: AssetManifestEntry[];
}

export class ManifestError extends Error {
  readonly issues: string[];

  constructor(source: string, issues: string[]) {
    super(`Invalid asset manifest ${source}:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ManifestError';
    this.issues = issues;
  }
}

const KEY_PATTERN = /^[a-z0-9][a-z0-9_.-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validates raw JSON and returns a typed manifest. Reports all problems at once. */
export function parseManifest(data: unknown, source = '(manifest)'): AssetManifest {
  const issues: string[] = [];
  if (!isRecord(data)) throw new ManifestError(source, ['root must be an object']);

  if (typeof data.id !== 'string' || data.id === '') issues.push('"id" must be a non-empty string');
  if (!Number.isInteger(data.version)) issues.push('"version" must be an integer');

  const keys = new Set<string>();
  const parseList = (field: 'preload' | 'lazy', required: boolean): AssetManifestEntry[] => {
    const list = data[field];
    if (list === undefined && !required) return [];
    if (!Array.isArray(list)) {
      issues.push(`"${field}" must be an array`);
      return [];
    }
    const entries: AssetManifestEntry[] = [];
    list.forEach((raw: unknown, i) => {
      const at = `${field}[${i}]`;
      if (!isRecord(raw)) {
        issues.push(`${at} must be an object`);
        return;
      }
      const { key, type, url, bytes, colorSpace, repeat, anisotropy } = raw;
      const before = issues.length;
      if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
        issues.push(`${at}.key must be lowercase letters, digits, "_", "-" or "."`);
      } else if (keys.has(key)) {
        issues.push(`${at}.key "${key}" is duplicated`);
      } else {
        keys.add(key);
      }
      if (typeof type !== 'string' || !ASSET_TYPES.includes(type as AssetType)) {
        issues.push(`${at}.type must be one of ${ASSET_TYPES.join(', ')}`);
      }
      if (typeof url !== 'string' || url === '')
        issues.push(`${at}.url must be a non-empty string`);
      if (bytes !== undefined && (typeof bytes !== 'number' || bytes < 0)) {
        issues.push(`${at}.bytes must be a non-negative number`);
      }
      if (colorSpace !== undefined && colorSpace !== 'srgb' && colorSpace !== 'linear') {
        issues.push(`${at}.colorSpace must be "srgb" or "linear"`);
      }
      if (repeat !== undefined && typeof repeat !== 'boolean') {
        issues.push(`${at}.repeat must be a boolean`);
      }
      if (anisotropy !== undefined && (typeof anisotropy !== 'number' || anisotropy < 1)) {
        issues.push(`${at}.anisotropy must be a number >= 1`);
      }
      if (issues.length === before) entries.push(raw as unknown as AssetManifestEntry);
    });
    return entries;
  };

  const preload = parseList('preload', true);
  const lazy = parseList('lazy', false);

  if (issues.length > 0) throw new ManifestError(source, issues);
  return { id: data.id as string, version: data.version as number, preload, lazy };
}

/** Weight of entries without `bytes`, so they still move the progress bar. */
const DEFAULT_ENTRY_BYTES = 512 * 1024;

/**
 * The assets of one manifest, loaded through a shared AssetLoader. Look assets up by key.
 */
export class AssetBundle {
  readonly manifest: AssetManifest;
  private readonly loader: AssetLoader;
  private readonly entries = new Map<string, AssetManifestEntry>();

  constructor(loader: AssetLoader, manifest: AssetManifest) {
    this.loader = loader;
    this.manifest = manifest;
    for (const entry of [...manifest.preload, ...manifest.lazy]) this.entries.set(entry.key, entry);
  }

  /** Loads all `preload` entries in parallel. `onProgress` gets 0..1, weighted by `bytes`. */
  async preload(onProgress?: (progress: number) => void): Promise<void> {
    const list = this.manifest.preload;
    const weight = (e: AssetManifestEntry) => e.bytes ?? DEFAULT_ENTRY_BYTES;
    const total = list.reduce((sum, e) => sum + weight(e), 0);
    let done = 0;
    onProgress?.(list.length === 0 ? 1 : 0);
    await Promise.all(
      list.map(async (entry) => {
        await this.loadEntry(entry);
        done += weight(entry);
        onProgress?.(total === 0 ? 1 : done / total);
      }),
    );
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  entry(key: string): AssetManifestEntry {
    const entry = this.entries.get(key);
    if (!entry) throw new Error(`Asset "${key}" is not in manifest "${this.manifest.id}"`);
    return entry;
  }

  /** Loads (or returns the cached) asset for `key`; works for preload and lazy entries. */
  load<T extends AssetType>(key: string, type: T): Promise<AssetTypeMap[T]> {
    const entry = this.checkedEntry(key, type);
    return this.loadEntry(entry) as Promise<AssetTypeMap[T]>;
  }

  /** The loaded asset for `key`. Throws if it isn't loaded yet (call `preload()` or `load()`). */
  get<T extends AssetType>(key: string, type: T): AssetTypeMap[T] {
    const entry = this.checkedEntry(key, type);
    const value = this.loader.get(type, entry.url, textureOptions(entry));
    if (value === undefined) throw new Error(`Asset "${key}" is not loaded yet`);
    return value;
  }

  isLoaded(key: string): boolean {
    const entry = this.entries.get(key);
    return (
      entry !== undefined && this.loader.isLoaded(entry.type, entry.url, textureOptions(entry))
    );
  }

  /** Releases every asset of this bundle from the loader cache (frees GPU memory). */
  release(): void {
    for (const entry of this.entries.values()) {
      this.loader.release(entry.type, entry.url, textureOptions(entry));
    }
  }

  private checkedEntry(key: string, type: AssetType): AssetManifestEntry {
    const entry = this.entry(key);
    if (entry.type !== type) {
      throw new Error(`Asset "${key}" is a ${entry.type}, not a ${type}`);
    }
    return entry;
  }

  private loadEntry(entry: AssetManifestEntry): Promise<unknown> {
    return this.loader.load(entry.type, entry.url, textureOptions(entry));
  }
}

function textureOptions(entry: AssetManifestEntry): TextureOptions {
  const options: TextureOptions = {};
  if (entry.colorSpace !== undefined) options.colorSpace = entry.colorSpace;
  if (entry.repeat !== undefined) options.repeat = entry.repeat;
  if (entry.anisotropy !== undefined) options.anisotropy = entry.anisotropy;
  return options;
}

/** Fetches, validates and wraps a manifest. `url` is relative to the asset root. */
export async function loadManifest(loader: AssetLoader, url: string): Promise<AssetBundle> {
  const data = await loader.loadJSON(url);
  return new AssetBundle(loader, parseManifest(data, url));
}
