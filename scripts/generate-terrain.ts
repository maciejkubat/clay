/**
 * Generates the countryside venue terrain (T-1.1.1): a 1 km² heightmap, a splat map
 * (gravel paths, trodden dirt) and a tileable macro-variation texture.
 *
 *   npm run terrain:generate [-- --seed 1 --out assets-src/terrain/countryside]
 *
 * Deterministic for a given seed. Layout (metres, origin at the centre, -Z = north = the
 * main shooting direction):
 *   - flat shooting ground (radius ~90 m) at ~20 m, with gentle undulation
 *   - rolling meadows around it; hills rising to the north as a backdrop, with steep
 *     ridged outcrops (picked up as rock by the terrain shader's slope rule)
 *   - a car park in the south (z ≈ +330) connected by a winding gravel path
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { createSimplex2D, fbm, lerp, ridged, smoothstep } from './lib/noise.ts';

const { values: args } = parseArgs({
  options: {
    seed: { type: 'string', default: '20261218' },
    out: { type: 'string', default: 'assets-src/terrain/countryside' },
    preview: { type: 'string' },
  },
});

const SEED = Number(args.seed);
const OUT = resolve(args.out);
const SIZE_M = 1024; // terrain edge length in metres
const RES = 1025; // heightmap samples per edge (1 m spacing, power of two + 1 for LOD)
const SPLAT_RES = 1024;
const MACRO_RES = 512;
const HEIGHT_SCALE = 120; // metres represented by the full 16-bit range
const PAD_HEIGHT = 20;
const PAD_RADIUS = 90;

const noiseA = createSimplex2D(SEED);
const noiseB = createSimplex2D(SEED + 1);
const noiseC = createSimplex2D(SEED + 2);

/** Path from the car park (south) to the shooting ground, as a polyline in metres. */
const PATH: [number, number][] = [
  [40, 340],
  [20, 290],
  [-25, 240],
  [-35, 190],
  [-10, 140],
  [15, 110],
  [10, 90],
];

function distanceToSegment(
  px: number,
  pz: number,
  [ax, az]: [number, number],
  [bx, bz]: [number, number],
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function distanceToPath(x: number, z: number): number {
  let d = Infinity;
  for (let i = 1; i < PATH.length; i++)
    d = Math.min(d, distanceToSegment(x, z, PATH[i - 1], PATH[i]));
  return d;
}

/** Terrain height in metres at world position (x, z). */
function heightAt(x: number, z: number): number {
  // Domain warp gives natural, non-grid-like shapes
  const wx = x + fbm(noiseB, x * 0.002, z * 0.002, 3) * 60;
  const wz = z + fbm(noiseB, x * 0.002 + 31.7, z * 0.002 + 17.3, 3) * 60;

  const meadows = PAD_HEIGHT + fbm(noiseA, wx * 0.0035, wz * 0.0035, 5) * 9;

  // Hills grow towards the north (-z) and the east/west edges
  const north = smoothstep(-80, -460, z);
  const sides = smoothstep(300, 520, Math.abs(x)) * 0.6;
  const hillMask = Math.min(1, north + sides);
  // Rolling hills: broad fBm with a light ridged component for defined crests
  const broad = fbm(noiseC, wx * 0.0022, wz * 0.0022, 4) * 0.5 + 0.5;
  const crest = ridged(noiseC, wx * 0.0028 + 3, wz * 0.0028 + 7, 3);
  const hills = (broad * 0.75 + crest * 0.25) * 70 * hillMask;
  // A few rocky outcrops, only on the far northern hills (steep enough for the rock layer)
  const cragMask = smoothstep(-280, -470, z);
  const crags =
    smoothstep(0.45, 0.95, ridged(noiseA, wx * 0.005 + 5, wz * 0.005 + 9, 2)) * 18 * cragMask;

  let h = meadows + hills + crags;

  // Flat shooting ground with a tiny undulation (drainage)
  const r = Math.hypot(x, z * 1.15);
  const pad = 1 - smoothstep(PAD_RADIUS, PAD_RADIUS * 1.9, r);
  h = lerp(h, PAD_HEIGHT + fbm(noiseB, x * 0.02, z * 0.02, 2) * 0.25, pad);

  // Car park: flat area
  const park = 1 - smoothstep(25, 55, Math.hypot(x - 45, z - 360));
  h = lerp(h, meadows - 2, park);

  // Path: slightly cut into the terrain and smoothed across its width
  const path = 1 - smoothstep(2.5, 7, distanceToPath(x, z));
  h = lerp(h, h - 0.15, path);

  return Math.max(0, Math.min(HEIGHT_SCALE, h));
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  console.log(`Generating terrain (seed ${SEED}) -> ${OUT}`);

  // --- Heightmap: 16-bit grayscale PNG ---
  const heights = new Uint16Array(RES * RES);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < RES; j++) {
    const z = (j / (RES - 1) - 0.5) * SIZE_M;
    for (let i = 0; i < RES; i++) {
      const x = (i / (RES - 1) - 0.5) * SIZE_M;
      const h = heightAt(x, z);
      min = Math.min(min, h);
      max = Math.max(max, h);
      heights[j * RES + i] = Math.round((h / HEIGHT_SCALE) * 65535);
    }
  }
  await sharp(heights, { raw: { width: RES, height: RES, channels: 1 } })
    .toColourspace('grey16')
    .png({ compressionLevel: 9 })
    .toFile(join(OUT, 'terrain_countryside_Height.png'));
  console.log(`  heightmap ${RES}x${RES} (16-bit), heights ${min.toFixed(1)}..${max.toFixed(1)} m`);

  // --- Splat map: R = dirt, G = gravel (grass is the remainder; rock comes from slope) ---
  const splat = new Uint8Array(SPLAT_RES * SPLAT_RES * 3);
  for (let j = 0; j < SPLAT_RES; j++) {
    const z = ((j + 0.5) / SPLAT_RES - 0.5) * SIZE_M;
    for (let i = 0; i < SPLAT_RES; i++) {
      const x = ((i + 0.5) / SPLAT_RES - 0.5) * SIZE_M;
      const pathDist = distanceToPath(x, z);
      const edgeNoise = fbm(noiseC, x * 0.15, z * 0.15, 3);
      const gravel = Math.max(
        1 - smoothstep(1.6, 2.6, pathDist + edgeNoise * 0.6),
        1 - smoothstep(28, 40, Math.hypot(x - 45, z - 360) + edgeNoise * 4), // car park
      );
      // Trodden dirt along the path edges and in patches on the shooting ground
      const r = Math.hypot(x, z * 1.15);
      const padWear =
        // Small trodden patches only; stands get their own wear when placed (US-1.2)
        (1 - smoothstep(50, 85, r)) *
        smoothstep(0.38, 0.6, fbm(noiseA, x * 0.04, z * 0.04, 4)) *
        0.75;
      const pathWear = (1 - smoothstep(2.2, 5, pathDist + edgeNoise * 1.5)) * 0.8;
      const dirt = Math.min(1, Math.max(padWear, pathWear) * (1 - gravel));
      const o = (j * SPLAT_RES + i) * 3;
      splat[o] = Math.round(dirt * 255);
      splat[o + 1] = Math.round(gravel * 255);
      splat[o + 2] = 0;
    }
  }
  await sharp(splat, { raw: { width: SPLAT_RES, height: SPLAT_RES, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toFile(join(OUT, 'terrain_countryside_Splat.png'));
  console.log(`  splat map ${SPLAT_RES}x${SPLAT_RES} (R dirt, G gravel)`);

  // --- Macro variation: tileable low-frequency noise (sampled on a torus) ---
  const macro = new Uint8Array(MACRO_RES * MACRO_RES);
  const radius = 1.2;
  for (let j = 0; j < MACRO_RES; j++) {
    const v = (j / MACRO_RES) * Math.PI * 2;
    for (let i = 0; i < MACRO_RES; i++) {
      const u = (i / MACRO_RES) * Math.PI * 2;
      // 4D torus mapping folded into two 2D noise lookups keeps both axes periodic
      const n =
        fbm(noiseA, Math.cos(u) * radius + 10, Math.sin(u) * radius + 10, 4) * 0.5 +
        fbm(noiseB, Math.cos(v) * radius + 20, Math.sin(v) * radius + 20, 4) * 0.5 +
        fbm(
          noiseC,
          Math.cos(u) * radius + Math.sin(v) * radius,
          Math.sin(u) * radius + Math.cos(v) * radius,
          3,
        ) *
          0.6;
      macro[j * MACRO_RES + i] = Math.round(Math.min(1, Math.max(0, n * 0.6 + 0.5)) * 255);
    }
  }
  await sharp(macro, { raw: { width: MACRO_RES, height: MACRO_RES, channels: 1 } })
    .png({ compressionLevel: 9 })
    .toFile(join(OUT, 'terrain_countryside_Macro.png'));
  console.log(`  macro variation ${MACRO_RES}x${MACRO_RES} (tileable)`);

  // --- Terrain definition, read by the game ---
  const definition = {
    $schema: '../../../schemas/terrain.schema.json',
    id: 'countryside',
    seed: SEED,
    size: SIZE_M,
    heightScale: HEIGHT_SCALE,
    heightmap: 'terrain/countryside/terrain_countryside_Height.png',
    splatmap: 'terrain/countryside/terrain_countryside_Splat.png',
    macro: { texture: 'terrain/countryside/terrain_countryside_Macro.png', scale: 160 },
    // Order matters: index 0 is the base layer, splat R/G pick layers 1/2, slope picks 3
    layers: [
      { name: 'grass', path: 'terrain/layers/terrain_grass/terrain_grass', tileSize: 2 },
      { name: 'dirt', path: 'terrain/layers/terrain_dirt/terrain_dirt', tileSize: 1.3 },
      { name: 'gravel', path: 'terrain/layers/terrain_gravel/terrain_gravel', tileSize: 3 },
      { name: 'rock', path: 'terrain/layers/terrain_rock/terrain_rock', tileSize: 6 },
    ],
  };
  await writeFile(
    join(OUT, 'terrain_countryside.json'),
    `${JSON.stringify(definition, null, 2)}\n`,
  );
  console.log('  terrain_countryside.json');

  if (args.preview) {
    await writePreview(heights, resolve(args.preview));
    console.log(`  preview -> ${args.preview}`);
  }
}

/** Hill-shaded preview with the splat colors overlaid (for reviewing the layout). */
async function writePreview(heights: Uint16Array, file: string): Promise<void> {
  const N = 512;
  const img = new Uint8Array(N * N * 3);
  const h = (i: number, j: number) =>
    (heights[Math.min(RES - 1, j) * RES + Math.min(RES - 1, i)] / 65535) * HEIGHT_SCALE;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = Math.round((x / (N - 1)) * (RES - 1));
      const j = Math.round((y / (N - 1)) * (RES - 1));
      const dx = h(i + 1, j) - h(Math.max(0, i - 1), j);
      const dz = h(i, j + 1) - h(i, Math.max(0, j - 1));
      const nx = -dx / 2;
      const nz = -dz / 2;
      const len = Math.hypot(nx, 1, nz);
      const shade = Math.max(0, (nx * -0.5 + 1 * 0.7 + nz * -0.5) / len);
      const slope = Math.acos(1 / len) * (180 / Math.PI);
      const elev = h(i, j) / 100;
      const wx = (x / (N - 1) - 0.5) * SIZE_M;
      const wz = (y / (N - 1) - 0.5) * SIZE_M;
      let c: [number, number, number] =
        slope > 32 ? [120, 115, 105] : [70 + elev * 60, 110 + elev * 40, 50];
      if (distanceToPath(wx, wz) < 2.5 || Math.hypot(wx - 45, wz - 360) < 32) c = [200, 190, 170];
      const o = (y * N + x) * 3;
      img[o] = Math.min(255, c[0] * shade * 1.4);
      img[o + 1] = Math.min(255, c[1] * shade * 1.4);
      img[o + 2] = Math.min(255, c[2] * shade * 1.4);
    }
  }
  await sharp(img, { raw: { width: N, height: N, channels: 3 } })
    .png()
    .toFile(file);
}

await main();
