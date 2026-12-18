import { describe, expect, it } from 'vitest';
import { TerrainData } from './TerrainData';

/** 5×5 samples over 8 m (2 m spacing), height = f(x, z). */
function makeTerrain(f: (x: number, z: number) => number, size = 8, resolution = 5): TerrainData {
  const heights = new Float32Array(resolution * resolution);
  const spacing = size / (resolution - 1);
  for (let j = 0; j < resolution; j++) {
    for (let i = 0; i < resolution; i++) {
      heights[j * resolution + i] = f(-size / 2 + i * spacing, -size / 2 + j * spacing);
    }
  }
  return new TerrainData(size, resolution, heights);
}

describe('TerrainData', () => {
  it('returns sample heights exactly at grid points and interpolates between them', () => {
    const t = makeTerrain((x, z) => x * 2 + z);
    expect(t.spacing).toBe(2);
    expect(t.getHeightAt(-4, -4)).toBeCloseTo(-12);
    expect(t.getHeightAt(2, 0)).toBeCloseTo(4);
    // A plane is reproduced exactly by bilinear interpolation
    expect(t.getHeightAt(1.3, -2.7)).toBeCloseTo(1.3 * 2 - 2.7, 5);
  });

  it('clamps positions outside the terrain to the edge', () => {
    const t = makeTerrain((x) => x);
    expect(t.getHeightAt(100, 0)).toBeCloseTo(4);
    expect(t.getHeightAt(-100, 50)).toBeCloseTo(-4);
    expect(t.contains(3, -4)).toBe(true);
    expect(t.contains(4.1, 0)).toBe(false);
  });

  it('computes normals and slopes', () => {
    const flat = makeTerrain(() => 5);
    expect(flat.getNormalAt(0, 0).toArray()).toEqual([
      expect.closeTo(0),
      expect.closeTo(1),
      expect.closeTo(0),
    ]);
    expect(flat.getSlopeAt(1, 1)).toBeCloseTo(0);

    const ramp = makeTerrain((x) => x); // 45° slope rising towards +x
    const n = ramp.getNormalAt(0, 0);
    expect(n.x).toBeCloseTo(-Math.SQRT1_2);
    expect(n.y).toBeCloseTo(Math.SQRT1_2);
    expect(ramp.getSlopeAt(0, 0)).toBeCloseTo(45);
  });

  it('reports min/max heights overall and per region', () => {
    const t = makeTerrain((x, z) => x + z);
    expect(t.minHeight).toBe(-8);
    expect(t.maxHeight).toBe(8);
    expect(t.getHeightRange(-4, -4, 4)).toEqual([-8, 0]);
    expect(t.getHeightRange(0, 0, 4)).toEqual([0, 8]);
  });

  it('converts 16-bit samples with the height scale', () => {
    const t = TerrainData.fromUint16(2, 2, new Uint16Array([0, 65535, 32768, 16384]), 100);
    expect(Array.from(t.heights)).toEqual([0, 100, expect.closeTo(50, 2), expect.closeTo(25, 2)]);
  });

  it('packs normals into an RGBA8 normal map', () => {
    const map = makeTerrain(() => 0).computeNormalMap();
    expect(map.length).toBe(5 * 5 * 4);
    expect(Array.from(map.subarray(0, 4))).toEqual([128, 255, 128, 255]); // (0, 1, 0)
  });

  it('rejects a height array of the wrong size', () => {
    expect(() => new TerrainData(8, 5, new Float32Array(10))).toThrow('Expected 25 heights');
  });
});
