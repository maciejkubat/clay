import type { AssetLoader } from '@core/assets/AssetLoader';

export type VegetationChannel = 'grass' | 'tree' | 'bush';

const CHANNEL_INDEX: Record<VegetationChannel, number> = { grass: 0, tree: 1, bush: 2 };

/**
 * CPU-side vegetation density mask (T-1.3.3 / T-1.3.7). RGBA image channels:
 * R = grass density, G = tree density, B = bush density. World coordinates span
 * [-size/2, size/2] on X and Z, matching TerrainData.
 */
export class VegetationMask {
  readonly size: number;
  readonly resolution: number;
  readonly data: Uint8Array | Uint8ClampedArray;

  constructor(size: number, resolution: number, data: Uint8Array | Uint8ClampedArray) {
    if (data.length !== resolution * resolution * 4) {
      throw new Error(`Vegetation mask must be RGBA ${resolution}x${resolution}`);
    }
    this.size = size;
    this.resolution = resolution;
    this.data = data;
  }

  /** Bilinear sample of a channel at world (x, z), returned in [0, 1]. */
  sample(x: number, z: number, channel: VegetationChannel = 'grass'): number {
    const half = this.size / 2;
    const n = this.resolution - 1;
    const gx = Math.min(n, Math.max(0, ((x + half) / this.size) * n));
    const gz = Math.min(n, Math.max(0, ((z + half) / this.size) * n));
    const ix = Math.min(n - 1, Math.floor(gx));
    const iz = Math.min(n - 1, Math.floor(gz));
    const tx = gx - ix;
    const tz = gz - iz;
    const c = CHANNEL_INDEX[channel];
    const at = (i: number, j: number) => (this.data[(j * this.resolution + i) * 4 + c] ?? 0) / 255;
    const a = at(ix, iz) * (1 - tx) + at(ix + 1, iz) * tx;
    const b = at(ix, iz + 1) * (1 - tx) + at(ix + 1, iz + 1) * tx;
    return a * (1 - tz) + b * tz;
  }
}

/** Decodes an RGBA vegetation mask PNG into CPU samples using the browser image decoders. */
export async function decodeVegetationMask(
  bytes: ArrayBuffer,
  size: number,
): Promise<VegetationMask> {
  const bitmap = await createImageBitmap(new Blob([bytes]), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const resolution = bitmap.width;
  if (bitmap.height !== resolution) {
    bitmap.close();
    throw new Error('Vegetation mask must be square');
  }
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(resolution, resolution)
      : Object.assign(document.createElement('canvas'), {
          width: resolution,
          height: resolution,
        });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error('2D canvas unavailable for vegetation mask');
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, resolution, resolution).data;
  return new VegetationMask(size, resolution, pixels);
}

export async function loadVegetationMask(
  assets: AssetLoader,
  url: string,
): Promise<VegetationMask> {
  const bytes = await assets.loadBinary(url);
  return decodeVegetationMask(bytes, 1024);
}
