/**
 * Generates the countryside vegetation mask (T-1.3.3 / T-1.3.7):
 *   R = grass density (paths, gravel, dirt, steep rock and structures excluded)
 *   G = tree density (meadow/hill ring around the shooting ground)
 *   B = bush density (field perimeter and hedgerow patches)
 *
 *   npm run vegetation:generate
 *
 * Deterministic; reads the existing splat map, heightmap and venue layout.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { createSimplex2D, fbm, smoothstep } from './lib/noise.ts';

const ROOT = resolve('.');
const TERRAIN_DIR = resolve(ROOT, 'assets-src/terrain/countryside');
const OUT = resolve(TERRAIN_DIR, 'terrain_countryside_VegetationMask.png');
const LAYOUT = resolve(ROOT, 'assets-src/venues/countryside/layout.json');
const SIZE_M = 1024;
// 1 m per mask texel: small footprints (stations, fences, benches) are otherwise lost to
// bilinear sampling and grass grows through the prop meshes.
const RES = 1024;
const HEIGHT_SCALE = 120;

/** Minimal 16-bit grayscale PNG decoder (same format as the terrain heightmap). */
function decodeHeightPng(buffer: Buffer): { width: number; height: number; data: Uint16Array } {
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  for (let offset = 8; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 16 || data[9] !== 0 || data[12] !== 0) {
        throw new Error('Expected 16-bit grayscale non-interlaced heightmap PNG');
      }
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 2;
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[src + x];
      const left = x >= 2 ? pixels[dst + x - 2] : 0;
      const up = y > 0 ? pixels[dst - stride + x] : 0;
      const upLeft = y > 0 && x >= 2 ? pixels[dst - stride + x - 2] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      pixels[dst + x] = (value + predictor) & 0xff;
    }
  }
  const data = new Uint16Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = (pixels[i * 2] << 8) | pixels[i * 2 + 1];
  return { width, height, data };
}

interface LayoutItem {
  asset: string;
  position: [number, number];
  rotationY?: number;
  props?: Record<string, string | number | boolean>;
}

function hash(x: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Signed-ish distance to a rotated rectangle footprint; negative = inside. */
function boxDistance(
  x: number,
  z: number,
  cx: number,
  cz: number,
  halfX: number,
  halfZ: number,
  rotationDeg: number,
): number {
  const a = (-rotationDeg * Math.PI) / 180;
  const dx = x - cx;
  const dz = z - cz;
  const lx = dx * Math.cos(a) - dz * Math.sin(a);
  const lz = dx * Math.sin(a) + dz * Math.cos(a);
  const qx = Math.abs(lx) - halfX;
  const qz = Math.abs(lz) - halfZ;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}

function footprint(item: LayoutItem): { halfX: number; halfZ: number } {
  const kind = String(item.props?.kind ?? '');
  if (kind === 'trap_house') return { halfX: 7.9, halfZ: 2.6 };
  if (kind === 'high_house' || kind === 'low_house') return { halfX: 2.4, halfZ: 2.2 };
  if (item.asset.includes('struct_shooting_station')) return { halfX: 1.1, halfZ: 1.1 };
  if (item.asset.includes('prop_station_marker')) return { halfX: 0.45, halfZ: 0.45 };
  if (item.asset.includes('prop_fence')) return { halfX: 1.5, halfZ: 0.5 };
  if (item.asset.includes('prop_bench')) return { halfX: 1.25, halfZ: 0.65 };
  if (item.asset.includes('prop_signage')) return { halfX: 1.3, halfZ: 0.55 };
  if (item.asset.includes('prop_clay_box')) return { halfX: 0.7, halfZ: 0.65 };
  if (item.asset.includes('prop_shell_bin')) return { halfX: 0.55, halfZ: 0.55 };
  if (kind === 'debris_scatter') return { halfX: 0, halfZ: 0 }; // tiny, grass can grow through
  return { halfX: 0.65, halfZ: 0.65 };
}

async function main(): Promise<void> {
  console.log('Generating countryside vegetation mask...');
  const [splatBuffer, heightBuffer, layoutJson] = await Promise.all([
    readFile(resolve(TERRAIN_DIR, 'terrain_countryside_Splat.png')),
    readFile(resolve(TERRAIN_DIR, 'terrain_countryside_Height.png')),
    readFile(LAYOUT, 'utf8'),
  ]);
  const splat = await sharp(splatBuffer).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const sW = splat.info.width;
  const sH = splat.info.height;
  const splatChannels = splat.info.channels;
  const sData = splat.data;

  const heightImage = decodeHeightPng(heightBuffer);
  const hRes = heightImage.width;
  const heightAt = (x: number, z: number): number => {
    const fx = ((x + SIZE_M / 2) / SIZE_M) * (hRes - 1);
    const fz = ((z + SIZE_M / 2) / SIZE_M) * (hRes - 1);
    const ix = Math.min(hRes - 2, Math.max(0, Math.floor(fx)));
    const iz = Math.min(hRes - 2, Math.max(0, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - ix));
    const tz = Math.min(1, Math.max(0, fz - iz));
    const h00 = heightImage.data[iz * hRes + ix];
    const h10 = heightImage.data[iz * hRes + ix + 1];
    const h01 = heightImage.data[(iz + 1) * hRes + ix];
    const h11 = heightImage.data[(iz + 1) * hRes + ix + 1];
    const v = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
    return (v / 65535) * HEIGHT_SCALE;
  };

  const layout = JSON.parse(layoutJson) as { items: LayoutItem[] };
  const structures = layout.items
    .map((item) => ({ item, box: footprint(item) }))
    .filter((entry) => entry.box.halfX > 0)
    .map((entry) => ({
      x: entry.item.position[0],
      z: entry.item.position[1],
      rotation: entry.item.rotationY ?? 0,
      ...entry.box,
    }));

  const noiseA = createSimplex2D(88001);
  const noiseB = createSimplex2D(88002);
  const noiseC = createSimplex2D(88003);
  const data = new Uint8Array(RES * RES * 4);

  for (let j = 0; j < RES; j++) {
    const z = ((j + 0.5) / RES - 0.5) * SIZE_M;
    for (let i = 0; i < RES; i++) {
      const x = ((i + 0.5) / RES - 0.5) * SIZE_M;
      // Sample splat map (R dirt, G gravel)
      const sx = Math.min(sW - 1, Math.max(0, Math.floor(((x + SIZE_M / 2) / SIZE_M) * sW)));
      const sz = Math.min(sH - 1, Math.max(0, Math.floor(((z + SIZE_M / 2) / SIZE_M) * sH)));
      const so = (sz * sW + sx) * splatChannels;
      const dirt = (sData[so] ?? 0) / 255;
      const gravel = (sData[so + 1] ?? 0) / 255;
      const pathMask = Math.max(gravel, dirt * 0.75);

      // Slope from central height differences
      const d = 2;
      const dx = heightAt(x + d, z) - heightAt(x - d, z);
      const dz = heightAt(x, z + d) - heightAt(x, z - d);
      const slope = (Math.atan(Math.hypot(dx, dz) / (2 * d)) * 180) / Math.PI;
      const steep = 1 - smoothstep(28, 40, slope + fbm(noiseC, x * 0.02, z * 0.02, 2) * 4);

      // Grass: field, verges and gentle hills, excluding paths, rock and structure footprints
      let structureMask = 1;
      for (const s of structures) {
        const dist = boxDistance(x, z, s.x, s.z, s.halfX, s.halfZ, s.rotation);
        // Keep grass out of the footprint and a margin around it so bilinear mask sampling
        // still yields zero at the object and blades don't poke through decks/fences/walls.
        structureMask = Math.min(structureMask, smoothstep(0.15, 0.9, dist));
      }
      const grassNoise = 0.78 + 0.22 * (fbm(noiseA, x * 0.035, z * 0.035, 3) * 0.5 + 0.5);
      const grass = Math.max(0, Math.min(1, (1 - pathMask) * steep * structureMask * grassNoise));

      // Trees: ring around the shooting ground and hills, away from paths/gravel
      const r = Math.hypot(x, z * 1.15);
      const fieldEdge = smoothstep(88, 122, r);
      const farFade = 1 - smoothstep(430, 500, Math.abs(x));
      const grove = smoothstep(-0.2, 0.35, fbm(noiseB, x * 0.012, z * 0.012, 4));
      const tree =
        fieldEdge *
        farFade *
        steep *
        (1 - Math.max(gravel, dirt * 0.6)) *
        structureMask *
        (0.35 + 0.65 * grove) *
        (0.75 + 0.25 * hash(i, j));

      // Bushes: field perimeter / hedgerow patches (closer than the tree ring)
      const bushRing = smoothstep(72, 100, r) * (1 - smoothstep(230, 300, r));
      const bushPatch = smoothstep(0.05, 0.45, fbm(noiseC, x * 0.03 + 12, z * 0.03 - 7, 3));
      const bush =
        bushRing *
        steep *
        (1 - pathMask) *
        structureMask *
        bushPatch *
        (0.7 + 0.3 * hash(i + 71, j - 23));

      const o = (j * RES + i) * 4;
      data[o] = Math.round(Math.min(1, Math.max(0, grass)) * 255);
      data[o + 1] = Math.round(Math.min(1, Math.max(0, tree)) * 255);
      data[o + 2] = Math.round(Math.min(1, Math.max(0, bush)) * 255);
      data[o + 3] = 255;
    }
  }

  await sharp(data, { raw: { width: RES, height: RES, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(OUT);
  console.log(`  wrote ${OUT} (${RES}x${RES}, R grass / G tree / B bush)`);
}

await main();
