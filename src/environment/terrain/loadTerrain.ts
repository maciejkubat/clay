import {
  DataArrayTexture,
  DataTexture,
  FloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  NearestFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type ColorSpace,
} from 'three';
import type { AssetLoader } from '@core/assets/AssetLoader';
import { decodeGrayscale16Png } from './png16';
import { TerrainData } from './TerrainData';
import {
  layerTextureUrls,
  parseTerrainDefinition,
  type TerrainDefinition,
} from './terrainDefinition';
import type { TerrainTextures } from './TerrainMaterial';

export interface TerrainResources {
  definition: TerrainDefinition;
  data: TerrainData;
  textures: TerrainTextures;
  dispose(): void;
}

export interface LoadTerrainOptions {
  /** Edge length of each layer texture in the GPU arrays. Default 1024. */
  layerResolution?: number;
  /** Anisotropic filtering for layer textures. Default 8. */
  anisotropy?: number;
}

/**
 * Loads a terrain definition and everything it references: the 16-bit heightmap (decoded
 * exactly, see png16.ts), splat and macro maps, and the 4 layers' albedo/normal/ORM images
 * packed into three texture arrays (one sampler per map type instead of twelve).
 */
export async function loadTerrainResources(
  assets: AssetLoader,
  url: string,
  options: LoadTerrainOptions = {},
): Promise<TerrainResources> {
  const definition = parseTerrainDefinition(await assets.loadJSON(url), url);
  const resolution = options.layerResolution ?? 1024;
  const layerUrls = definition.layers.map(layerTextureUrls);

  const [heightBytes, splat, macro, albedo, normal, orm] = await Promise.all([
    assets.loadBinary(definition.heightmap),
    assets.loadTexture(definition.splatmap, { colorSpace: 'linear' }),
    assets.loadTexture(definition.macro.texture, { colorSpace: 'linear', repeat: true }),
    Promise.all(layerUrls.map((l) => assets.loadBinary(l.albedo))),
    Promise.all(layerUrls.map((l) => assets.loadBinary(l.normal))),
    Promise.all(layerUrls.map((l) => assets.loadBinary(l.orm))),
  ]);

  const image = await decodeGrayscale16Png(heightBytes);
  if (image.width !== image.height)
    throw new Error(`Heightmap must be square: ${definition.heightmap}`);
  const data = TerrainData.fromUint16(
    definition.size,
    image.width,
    image.data,
    definition.heightScale,
  );

  const height = new DataTexture(
    data.heights,
    data.resolution,
    data.resolution,
    RedFormat,
    FloatType,
  );
  height.minFilter = height.magFilter = NearestFilter;
  height.needsUpdate = true;

  const normalMap = new DataTexture(
    data.computeNormalMap(),
    data.resolution,
    data.resolution,
    RGBAFormat,
    UnsignedByteType,
  );
  normalMap.minFilter = LinearMipmapLinearFilter;
  normalMap.magFilter = LinearFilter;
  normalMap.generateMipmaps = true;
  normalMap.needsUpdate = true;

  // Data maps: rows run from -z to +z, so keep the image orientation
  for (const texture of [splat, macro]) {
    texture.flipY = false;
    texture.needsUpdate = true;
  }

  const anisotropy = options.anisotropy ?? 8;
  const [layerAlbedo, layerNormal, layerOrm] = await Promise.all([
    buildTextureArray(albedo, resolution, SRGBColorSpace, anisotropy),
    buildTextureArray(normal, resolution, LinearSRGBColorSpace, anisotropy),
    buildTextureArray(orm, resolution, LinearSRGBColorSpace, anisotropy),
  ]);

  // The packed arrays hold the pixels now; drop the downloaded bytes from the cache
  assets.release('binary', definition.heightmap);
  for (const l of layerUrls) {
    assets.release('binary', l.albedo);
    assets.release('binary', l.normal);
    assets.release('binary', l.orm);
  }

  const textures: TerrainTextures = {
    height,
    normal: normalMap,
    splat,
    macro,
    layerAlbedo,
    layerNormal,
    layerOrm,
  };
  return {
    definition,
    data,
    textures,
    dispose: () => {
      height.dispose();
      normalMap.dispose();
      layerAlbedo.dispose();
      layerNormal.dispose();
      layerOrm.dispose();
      assets.release('texture', definition.splatmap, { colorSpace: 'linear' });
      assets.release('texture', definition.macro.texture, { colorSpace: 'linear', repeat: true });
    },
  };
}

/**
 * Decodes images and packs them into a DataArrayTexture (one layer each), resized to
 * `size`×`size`. Decoding skips color management so normal/ORM data stays exact.
 */
async function buildTextureArray(
  images: ArrayBuffer[],
  size: number,
  colorSpace: ColorSpace,
  anisotropy: number,
): Promise<DataArrayTexture> {
  const pixels = new Uint8Array(size * size * 4 * images.length);
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(size, size)
      : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable for terrain texture packing');

  for (let i = 0; i < images.length; i++) {
    const bitmap = await createImageBitmap(new Blob([images[i]!]), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(bitmap, 0, 0, size, size);
    bitmap.close();
    pixels.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4);
  }

  const texture = new DataArrayTexture(pixels, size, size, images.length);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}
