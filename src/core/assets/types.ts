import type { DataTexture, Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

/** Asset kinds the loader understands and the value each one resolves to. */
// A type alias (not an interface) so it can be indexed by AssetType
export type AssetTypeMap = {
  /** .glb / .gltf (Meshopt, Draco and KTX2 textures supported) */
  gltf: GLTF;
  /** .ktx2, .png, .jpg, .webp */
  texture: Texture;
  /** Equirectangular .hdr or .exr environment map */
  environment: DataTexture;
  json: unknown;
  /** Raw bytes, e.g. 16-bit heightmaps or images decoded by custom code */
  binary: ArrayBuffer;
};

export type AssetType = keyof AssetTypeMap;

export const ASSET_TYPES: readonly AssetType[] = [
  'gltf',
  'texture',
  'environment',
  'json',
  'binary',
];

export interface TextureOptions {
  /** 'srgb' for color maps (base color, emissive), 'linear' for data (normal, ORM). Default 'srgb'. */
  colorSpace?: 'srgb' | 'linear';
  /** Repeat wrapping for tiling textures (terrain layers). Default false (clamp). */
  repeat?: boolean;
  /** Anisotropic filtering level. Default: renderer max, capped by quality settings later. */
  anisotropy?: number;
}

/**
 * Low-level loaders, one per asset type. The default implementation wraps the three.js loaders
 * (see `createThreeBackends`); tests inject fakes.
 */
export interface AssetBackends {
  gltf(url: string): Promise<GLTF>;
  texture(url: string): Promise<Texture>;
  environment(url: string): Promise<DataTexture>;
  json(url: string): Promise<unknown>;
  binary(url: string): Promise<ArrayBuffer>;
  /** Max anisotropy the GPU supports. */
  readonly maxAnisotropy: number;
  dispose(): void;
}
