import type { Random } from '@core/Random';

export interface PoissonScatterOptions {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minDistance: number;
  /** Rejection-sampling mask; return false to exclude a candidate. */
  accept: (x: number, z: number) => boolean;
  /** Maximum number of accepted points (default 1000). */
  maxPoints?: number;
  /** Maximum attempts per active point (default 20). */
  attempts?: number;
  rng: Random;
}

export interface ScatterPoint {
  x: number;
  z: number;
}

/**
 * Bridson's Poisson-disk sampling (T-1.3.7) in a rectangle, optionally filtered by a density
 * mask. Deterministic for a given Random. Returns points with at least `minDistance` spacing.
 */
export function poissonDisk(options: PoissonScatterOptions): ScatterPoint[] {
  const {
    minX,
    maxX,
    minZ,
    maxZ,
    minDistance,
    accept,
    maxPoints = 1000,
    attempts = 20,
    rng,
  } = options;
  const cellSize = minDistance / Math.SQRT2;
  const cols = Math.max(1, Math.floor((maxX - minX) / cellSize) + 1);
  const rows = Math.max(1, Math.floor((maxZ - minZ) / cellSize) + 1);
  const grid = new Int32Array(cols * rows).fill(-1);
  const points: ScatterPoint[] = [];
  const active: number[] = [];

  const gridX = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / cellSize)));
  const gridZ = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor((z - minZ) / cellSize)));
  const inBounds = (x: number, z: number) => x >= minX && x <= maxX && z >= minZ && z <= maxZ;

  const fits = (x: number, z: number): boolean => {
    const cx = gridX(x);
    const cz = gridZ(z);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const index = grid[nz * cols + nx]!;
        if (index === -1) continue;
        const p = points[index]!;
        if (Math.hypot(p.x - x, p.z - z) < minDistance) return false;
      }
    }
    return true;
  };

  const addPoint = (x: number, z: number) => {
    const index = points.length;
    const p = { x, z };
    points[index] = p;
    grid[gridZ(z) * cols + gridX(x)] = index;
    active.push(index);
  };

  const tryAdd = (x: number, z: number): boolean => {
    if (!inBounds(x, z) || !fits(x, z) || !accept(x, z)) return false;
    addPoint(x, z);
    return true;
  };

  // Seed the first point; a few tries in case the initial random spot is masked out
  for (let i = 0; i < 200; i++) {
    if (tryAdd(minX + rng.next() * (maxX - minX), minZ + rng.next() * (maxZ - minZ))) break;
  }

  while (active.length > 0 && points.length < maxPoints) {
    const activeIndex = Math.floor(rng.next() * active.length);
    const p = points[active[activeIndex]!]!;
    let placed = false;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const angle = rng.next() * Math.PI * 2;
      const radius = minDistance * (1 + rng.next());
      const x = p.x + Math.cos(angle) * radius;
      const z = p.z + Math.sin(angle) * radius;
      if (tryAdd(x, z)) {
        placed = true;
        if (points.length >= maxPoints) break;
      }
    }
    if (!placed) active.splice(activeIndex, 1);
  }

  return points;
}
