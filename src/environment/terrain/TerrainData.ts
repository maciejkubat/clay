import { Vector3 } from 'three';

/**
 * CPU-side terrain heights (T-1.1.8): a square grid of `resolution × resolution` samples
 * covering `size × size` metres, centred on the origin (x and z in [-size/2, size/2]).
 * Sample (i, j) sits at x = -size/2 + i·spacing, z = -size/2 + j·spacing.
 *
 * Heights are interpolated bilinearly, exactly like the GPU vertex shader, so objects placed
 * with `getHeightAt` sit on the rendered surface (at the finest LOD).
 */
export class TerrainData {
  readonly size: number;
  readonly resolution: number;
  readonly spacing: number;
  readonly heights: Float32Array;
  readonly minHeight: number;
  readonly maxHeight: number;

  constructor(size: number, resolution: number, heights: Float32Array) {
    if (heights.length !== resolution * resolution) {
      throw new Error(`Expected ${resolution * resolution} heights, got ${heights.length}`);
    }
    this.size = size;
    this.resolution = resolution;
    this.spacing = size / (resolution - 1);
    this.heights = heights;
    let min = Infinity;
    let max = -Infinity;
    for (const h of heights) {
      if (h < min) min = h;
      if (h > max) max = h;
    }
    this.minHeight = min;
    this.maxHeight = max;
  }

  /** From 16-bit samples, where 65535 = `heightScale` metres. */
  static fromUint16(
    size: number,
    resolution: number,
    samples: Uint16Array,
    heightScale: number,
  ): TerrainData {
    const heights = new Float32Array(samples.length);
    const k = heightScale / 65535;
    for (let i = 0; i < samples.length; i++) heights[i] = samples[i]! * k;
    return new TerrainData(size, resolution, heights);
  }

  /** Whether (x, z) lies on the terrain. */
  contains(x: number, z: number): boolean {
    const half = this.size / 2;
    return x >= -half && x <= half && z >= -half && z <= half;
  }

  /** Height of the grid sample (i, j), with indices clamped to the grid. */
  sample(i: number, j: number): number {
    const n = this.resolution - 1;
    const ci = i < 0 ? 0 : i > n ? n : i;
    const cj = j < 0 ? 0 : j > n ? n : j;
    return this.heights[cj * this.resolution + ci]!;
  }

  /** Terrain height in metres at world (x, z); positions outside are clamped to the edge. */
  getHeightAt(x: number, z: number): number {
    const half = this.size / 2;
    const n = this.resolution - 1;
    const gx = Math.min(n, Math.max(0, (x + half) / this.spacing));
    const gz = Math.min(n, Math.max(0, (z + half) / this.spacing));
    const i = Math.min(n - 1, Math.floor(gx));
    const j = Math.min(n - 1, Math.floor(gz));
    const fx = gx - i;
    const fz = gz - j;
    const h00 = this.sample(i, j);
    const h10 = this.sample(i + 1, j);
    const h01 = this.sample(i, j + 1);
    const h11 = this.sample(i + 1, j + 1);
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  }

  /** Unit surface normal at world (x, z), from central differences. */
  getNormalAt(x: number, z: number, target = new Vector3()): Vector3 {
    const d = this.spacing;
    const dx = this.getHeightAt(x + d, z) - this.getHeightAt(x - d, z);
    const dz = this.getHeightAt(x, z + d) - this.getHeightAt(x, z - d);
    return target.set(-dx, 2 * d, -dz).normalize();
  }

  /** Slope in degrees at world (x, z) (0 = flat, 90 = vertical). */
  getSlopeAt(x: number, z: number): number {
    const n = this.getNormalAt(x, z, _normal);
    return (Math.acos(Math.min(1, n.y)) * 180) / Math.PI;
  }

  /**
   * Min/max height of the samples inside a square region (world units). Used for quadtree
   * node bounds; covers the region edges so bounds are conservative.
   */
  getHeightRange(x0: number, z0: number, extent: number): [number, number] {
    const half = this.size / 2;
    const i0 = Math.floor((x0 + half) / this.spacing);
    const j0 = Math.floor((z0 + half) / this.spacing);
    const i1 = Math.ceil((x0 + extent + half) / this.spacing);
    const j1 = Math.ceil((z0 + extent + half) / this.spacing);
    let min = Infinity;
    let max = -Infinity;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const h = this.sample(i, j);
        if (h < min) min = h;
        if (h > max) max = h;
      }
    }
    return [min, max];
  }

  /**
   * Per-sample normals packed as RGBA8 (xyz mapped from -1..1 to 0..255), uploaded as a
   * texture for per-pixel terrain lighting at heightmap resolution.
   */
  computeNormalMap(): Uint8Array {
    const n = this.resolution;
    const out = new Uint8Array(n * n * 4);
    const d2 = this.spacing * 2;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const dx = this.sample(i + 1, j) - this.sample(i - 1, j);
        const dz = this.sample(i, j + 1) - this.sample(i, j - 1);
        const len = Math.hypot(dx, d2, dz);
        const o = (j * n + i) * 4;
        out[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
        out[o + 1] = Math.round(((d2 / len) * 0.5 + 0.5) * 255);
        out[o + 2] = Math.round(((-dz / len) * 0.5 + 0.5) * 255);
        out[o + 3] = 255;
      }
    }
    return out;
  }
}

const _normal = new Vector3();
