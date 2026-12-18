import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CdlodQuadtree } from './cdlod';
import { TerrainData } from './TerrainData';

function flatTerrain(size = 1024, resolution = 1025, height = 10): TerrainData {
  return new TerrainData(size, resolution, new Float32Array(resolution * resolution).fill(height));
}

interface Node {
  x: number;
  z: number;
  size: number;
  lod: number;
}

function nodes(tree: CdlodQuadtree, camera: Vector3, frustum: Frustum | null = null): Node[] {
  const sel = tree.select(camera, frustum);
  const out: Node[] = [];
  for (let i = 0; i < sel.count; i++) {
    const o = i * 4;
    out.push({
      x: sel.nodes[o]!,
      z: sel.nodes[o + 1]!,
      size: sel.nodes[o + 2]!,
      lod: sel.nodes[o + 3]!,
    });
  }
  return out;
}

const tree = new CdlodQuadtree(flatTerrain(), { leafSize: 32, lodZeroRange: 64 });

describe('CdlodQuadtree', () => {
  it('derives levels and ranges from the terrain size', () => {
    expect(tree.levels).toBe(6); // 32, 64, 128, 256, 512, 1024 m
    expect(Array.from(tree.ranges)).toEqual([64, 128, 256, 512, 1024, 2048]);
    expect(tree.morphRange(2)).toEqual([256 * 0.7, 256]);
  });

  it('covers the whole terrain exactly once without a frustum', () => {
    const selected = nodes(tree, new Vector3(100, 15, -50));
    const area = selected.reduce((sum, n) => sum + n.size * n.size, 0);
    expect(area).toBe(1024 * 1024);
    // No overlaps: every 16 m probe point is inside exactly one node
    for (let z = -504; z < 512; z += 16) {
      for (let x = -504; x < 512; x += 16) {
        const hits = selected.filter(
          (n) => x >= n.x && x < n.x + n.size && z >= n.z && z < n.z + n.size,
        );
        expect(hits.length).toBe(1);
      }
    }
  });

  it('uses fine nodes near the camera and coarse ones far away', () => {
    const camera = new Vector3(0, 12, 0);
    const selected = nodes(tree, camera);
    const nearest = selected.find(
      (n) => 0 >= n.x && 0 < n.x + n.size && 0 >= n.z && 0 < n.z + n.size,
    )!;
    expect(nearest.lod).toBe(0);
    const corner = selected.find((n) => n.x === -512 && n.z === -512)!;
    expect(corner.lod).toBeGreaterThanOrEqual(3);
  });

  it('keeps neighbouring nodes within one LOD level (crack-free morphing)', () => {
    for (const camera of [
      new Vector3(0, 12, 0),
      new Vector3(300, 40, -200),
      new Vector3(-500, 80, 500),
    ]) {
      const selected = nodes(tree, camera);
      for (const a of selected) {
        for (const b of selected) {
          const touchX = a.x + a.size === b.x || b.x + b.size === a.x;
          const touchZ = a.z + a.size === b.z || b.z + b.size === a.z;
          const overlapZ = a.z < b.z + b.size && b.z < a.z + a.size;
          const overlapX = a.x < b.x + b.size && b.x < a.x + a.size;
          if ((touchX && overlapZ) || (touchZ && overlapX)) {
            expect(Math.abs(a.lod - b.lod)).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('culls nodes outside the view frustum', () => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 5000);
    camera.position.set(0, 20, 0);
    camera.lookAt(0, 20, -100); // looking north
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const all = nodes(tree, camera.position);
    const visible = nodes(tree, camera.position, frustum);
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(all.length);
    expect(visible.every((n) => n.z < 32)).toBe(true); // nothing far behind the camera
  });

  it('flags overflow when the selection buffer is too small', () => {
    const small = new CdlodQuadtree(flatTerrain(), { leafSize: 32, maxNodes: 4 });
    small.select(new Vector3(0, 12, 0), null);
    expect(small.overflowed).toBe(true);
    expect(small.selection.count).toBe(4);
  });

  it('rejects sizes that are not leafSize × 2^n', () => {
    expect(() => new CdlodQuadtree(flatTerrain(1000, 1001), { leafSize: 32 })).toThrow(
      /power of two/,
    );
  });
});
