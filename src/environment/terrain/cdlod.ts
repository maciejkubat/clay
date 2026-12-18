import { Box3, type Frustum, Vector3 } from 'three';
import type { TerrainData } from './TerrainData';

/**
 * CDLOD quadtree (Strugar, "Continuous Distance-Dependent Level of Detail", 2009), T-1.1.3.
 *
 * The terrain is covered by square nodes. A node at LOD `k` is `leafSize · 2^k` metres wide
 * and always drawn with the same grid mesh, so vertex spacing doubles per level. Each frame,
 * nodes are chosen by distance: a node is split into its four children while it lies within
 * the range of the next finer level. The vertex shader then morphs vertices towards the
 * coarser grid near the end of each range, so neighbouring levels meet without cracks or popping.
 */
export interface CdlodOptions {
  /** Edge of the smallest node in metres. Default 32. */
  leafSize?: number;
  /** Distance covered by LOD 0 (finest); each level doubles it. Default 64. */
  lodZeroRange?: number;
  /** Fraction of a level's range at which morphing starts. Default 0.7. */
  morphStartRatio?: number;
  /** Capacity of the selection buffer. Default 2048. */
  maxNodes?: number;
}

/** Selected nodes as flat arrays (no per-frame allocation): origin x/z, size, LOD level. */
export interface CdlodSelection {
  count: number;
  /** 4 floats per node: originX, originZ, size, lod. */
  nodes: Float32Array;
}

interface NodeBounds {
  min: Float32Array;
  max: Float32Array;
  /** Nodes per side at this level. */
  side: number;
}

const _box = new Box3();
const _point = new Vector3();

export class CdlodQuadtree {
  readonly leafSize: number;
  readonly levels: number;
  readonly terrainSize: number;
  morphStartRatio: number;
  /** Range (metres) of each LOD level; ranges[k] = lodZeroRange · 2^k. */
  readonly ranges: Float32Array;
  readonly selection: CdlodSelection;
  /** Set when selection ran out of capacity this frame (raise maxNodes). */
  overflowed = false;

  private readonly bounds: NodeBounds[] = [];
  private readonly maxNodes: number;
  private readonly origin: number;

  constructor(data: TerrainData, options: CdlodOptions = {}) {
    this.leafSize = options.leafSize ?? 32;
    this.terrainSize = data.size;
    this.origin = -data.size / 2;
    this.morphStartRatio = options.morphStartRatio ?? 0.7;
    this.maxNodes = options.maxNodes ?? 2048;

    const ratio = data.size / this.leafSize;
    if (!Number.isInteger(Math.log2(ratio))) {
      throw new Error(
        `Terrain size ${data.size} must be leafSize (${this.leafSize}) × a power of two`,
      );
    }
    this.levels = Math.log2(ratio) + 1;
    this.ranges = new Float32Array(this.levels);
    this.setLodZeroRange(options.lodZeroRange ?? 64);
    this.selection = { count: 0, nodes: new Float32Array(this.maxNodes * 4) };
    this.buildBounds(data);
  }

  setLodZeroRange(range: number): void {
    for (let k = 0; k < this.levels; k++) this.ranges[k] = range * 2 ** k;
  }

  /** Morph start/end distance for a LOD level (also uploaded to the shader). */
  morphRange(level: number): [number, number] {
    const end = this.ranges[level]!;
    return [end * this.morphStartRatio, end];
  }

  /** Chooses the nodes to draw for a camera position and view frustum. */
  select(cameraPosition: Vector3, frustum: Frustum | null): CdlodSelection {
    this.selection.count = 0;
    this.overflowed = false;
    this.visit(this.levels - 1, 0, 0, cameraPosition, frustum);
    return this.selection;
  }

  private visit(
    level: number,
    ix: number,
    iz: number,
    camera: Vector3,
    frustum: Frustum | null,
  ): void {
    const size = this.leafSize * 2 ** level;
    const x0 = this.origin + ix * size;
    const z0 = this.origin + iz * size;
    const b = this.bounds[level]!;
    const k = iz * b.side + ix;
    _box.min.set(x0, b.min[k]!, z0);
    _box.max.set(x0 + size, b.max[k]!, z0 + size);

    if (frustum && !frustum.intersectsBox(_box)) return;

    // Split while the next finer level's range reaches into this node
    if (level > 0 && this.distanceToBox(camera) < this.ranges[level - 1]!) {
      const cx = ix * 2;
      const cz = iz * 2;
      this.visit(level - 1, cx, cz, camera, frustum);
      this.visit(level - 1, cx + 1, cz, camera, frustum);
      this.visit(level - 1, cx, cz + 1, camera, frustum);
      this.visit(level - 1, cx + 1, cz + 1, camera, frustum);
      return;
    }
    this.emit(x0, z0, size, level);
  }

  private distanceToBox(p: Vector3): number {
    return _box.clampPoint(p, _point).distanceTo(p);
  }

  private emit(x0: number, z0: number, size: number, level: number): void {
    const s = this.selection;
    if (s.count >= this.maxNodes) {
      this.overflowed = true;
      return;
    }
    const o = s.count * 4;
    s.nodes[o] = x0;
    s.nodes[o + 1] = z0;
    s.nodes[o + 2] = size;
    s.nodes[o + 3] = level;
    s.count++;
  }

  /** Min/max height pyramid: leaves scan the heightmap, parents combine their children. */
  private buildBounds(data: TerrainData): void {
    const leafSide = this.terrainSize / this.leafSize;
    const leaf: NodeBounds = {
      side: leafSide,
      min: new Float32Array(leafSide * leafSide),
      max: new Float32Array(leafSide * leafSide),
    };
    for (let iz = 0; iz < leafSide; iz++) {
      for (let ix = 0; ix < leafSide; ix++) {
        const [min, max] = data.getHeightRange(
          this.origin + ix * this.leafSize,
          this.origin + iz * this.leafSize,
          this.leafSize,
        );
        leaf.min[iz * leafSide + ix] = min;
        leaf.max[iz * leafSide + ix] = max;
      }
    }
    this.bounds.push(leaf);

    for (let level = 1; level < this.levels; level++) {
      const child = this.bounds[level - 1]!;
      const side = child.side / 2;
      const node: NodeBounds = {
        side,
        min: new Float32Array(side * side),
        max: new Float32Array(side * side),
      };
      for (let iz = 0; iz < side; iz++) {
        for (let ix = 0; ix < side; ix++) {
          let min = Infinity;
          let max = -Infinity;
          for (let dz = 0; dz < 2; dz++) {
            for (let dx = 0; dx < 2; dx++) {
              const c = (iz * 2 + dz) * child.side + ix * 2 + dx;
              min = Math.min(min, child.min[c]!);
              max = Math.max(max, child.max[c]!);
            }
          }
          node.min[iz * side + ix] = min;
          node.max[iz * side + ix] = max;
        }
      }
      this.bounds.push(node);
    }
  }
}
