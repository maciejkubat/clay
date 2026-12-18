import { LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, type Object3D } from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { disposeObject3D } from './dispose';
import type { AssetBackends, AssetType, AssetTypeMap, TextureOptions } from './types';

export interface AssetLoaderOptions {
  /** Root for relative URLs, e.g. '/assets/'. Absolute URLs and paths starting with '/' are used as is. */
  baseUrl?: string;
}

interface CacheEntry {
  type: AssetType;
  url: string;
  promise: Promise<unknown>;
  value?: unknown;
}

/** Resolves `url` against `baseUrl` unless it is already absolute or root-relative. */
export function resolveAssetUrl(baseUrl: string, url: string): string {
  if (/^([a-z][a-z\d+.-]*:|\/)/i.test(url)) return url; // http:, data:, blob:, /path
  return `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}${url.replace(/^\.\//, '')}`;
}

/**
 * Loads and caches game assets (T-12.3.4).
 *
 * - The same asset requested twice (even concurrently) is fetched once.
 * - Failed loads are not cached, so they can be retried.
 * - `release()` / `disposeAll()` free GPU memory when a venue is unloaded (US-1.5).
 */
export class AssetLoader {
  private readonly backends: AssetBackends;
  private readonly baseUrl: string;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(backends: AssetBackends, options: AssetLoaderOptions = {}) {
    this.backends = backends;
    this.baseUrl = options.baseUrl ?? '/assets/';
  }

  resolve(url: string): string {
    return resolveAssetUrl(this.baseUrl, url);
  }

  load<T extends AssetType>(
    type: T,
    url: string,
    options: TextureOptions = {},
  ): Promise<AssetTypeMap[T]> {
    const resolved = this.resolve(url);
    const key = cacheKey(type, resolved, options);
    const cached = this.cache.get(key);
    if (cached) return cached.promise as Promise<AssetTypeMap[T]>;

    const entry: CacheEntry = { type, url: resolved, promise: Promise.resolve() };
    entry.promise = this.fetch(type, resolved, options).then(
      (value) => {
        entry.value = value;
        return value;
      },
      (error: unknown) => {
        if (this.cache.get(key) === entry) this.cache.delete(key);
        throw new Error(`Failed to load ${type} "${resolved}"`, { cause: error });
      },
    );
    this.cache.set(key, entry);
    return entry.promise as Promise<AssetTypeMap[T]>;
  }

  loadGLTF(url: string): Promise<AssetTypeMap['gltf']> {
    return this.load('gltf', url);
  }

  loadTexture(url: string, options?: TextureOptions): Promise<AssetTypeMap['texture']> {
    return this.load('texture', url, options);
  }

  loadEnvironment(url: string): Promise<AssetTypeMap['environment']> {
    return this.load('environment', url);
  }

  loadBinary(url: string): Promise<ArrayBuffer> {
    return this.load('binary', url);
  }

  async loadJSON<T = unknown>(url: string): Promise<T> {
    return (await this.load('json', url)) as T;
  }

  /**
   * Loads a model and returns a new copy of its scene. Copies share geometry, materials and
   * textures with the cached original; skinned meshes get their own skeleton.
   */
  async instantiate(url: string): Promise<Object3D> {
    const gltf = await this.loadGLTF(url);
    return cloneSkinned(gltf.scene);
  }

  /** The loaded value, or undefined if it isn't loaded (yet). */
  get<T extends AssetType>(
    type: T,
    url: string,
    options: TextureOptions = {},
  ): AssetTypeMap[T] | undefined {
    return this.cache.get(cacheKey(type, this.resolve(url), options))?.value as
      AssetTypeMap[T] | undefined;
  }

  isLoaded(type: AssetType, url: string, options: TextureOptions = {}): boolean {
    return this.get(type, url, options) !== undefined;
  }

  /** Number of cached assets, and how many of them are still loading. */
  get stats(): { cached: number; pending: number } {
    let pending = 0;
    for (const entry of this.cache.values()) if (entry.value === undefined) pending++;
    return { cached: this.cache.size, pending };
  }

  /** Removes an asset from the cache and frees its GPU resources. */
  release(type: AssetType, url: string, options: TextureOptions = {}): void {
    const key = cacheKey(type, this.resolve(url), options);
    const entry = this.cache.get(key);
    if (!entry) return;
    this.cache.delete(key);
    if (entry.value !== undefined) disposeValue(entry.type, entry.value);
    // Still loading: dispose once it arrives, since nobody can get it from the cache anymore
    else entry.promise.then((value) => disposeValue(entry.type, value)).catch(() => undefined);
  }

  /** Releases every cached asset. The loader stays usable. */
  releaseAll(): void {
    for (const entry of this.cache.values()) {
      if (entry.value !== undefined) disposeValue(entry.type, entry.value);
    }
    this.cache.clear();
  }

  /** Releases everything and shuts down decoder workers. */
  dispose(): void {
    this.releaseAll();
    this.backends.dispose();
  }

  private async fetch(type: AssetType, url: string, options: TextureOptions): Promise<unknown> {
    switch (type) {
      case 'gltf':
        return this.backends.gltf(url);
      case 'environment':
        return this.backends.environment(url);
      case 'json':
        return this.backends.json(url);
      case 'binary':
        return this.backends.binary(url);
      case 'texture': {
        const texture = await this.backends.texture(url);
        texture.colorSpace =
          options.colorSpace === 'linear' ? LinearSRGBColorSpace : SRGBColorSpace;
        if (options.repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
        texture.anisotropy = Math.min(
          options.anisotropy ?? this.backends.maxAnisotropy,
          this.backends.maxAnisotropy,
        );
        texture.needsUpdate = true;
        return texture;
      }
    }
  }
}

function cacheKey(type: AssetType, url: string, options: TextureOptions): string {
  if (type !== 'texture') return `${type}:${url}`;
  return `${type}:${url}|${options.colorSpace ?? 'srgb'}|${options.repeat ? 'repeat' : 'clamp'}|${options.anisotropy ?? 'max'}`;
}

function disposeValue(type: AssetType, value: unknown): void {
  switch (type) {
    case 'gltf':
      disposeObject3D((value as AssetTypeMap['gltf']).scene);
      break;
    case 'texture':
    case 'environment':
      (value as AssetTypeMap['texture']).dispose();
      break;
    case 'json':
    case 'binary':
      break;
  }
}
