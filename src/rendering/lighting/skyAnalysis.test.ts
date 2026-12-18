import { readFileSync } from 'node:fs';
import { FloatType, Vector3 } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { describe, expect, it } from 'vitest';
import {
  analyzeSky,
  middleGrayExposure,
  pixelDirection,
  pixelSolidAngle,
  removeSun,
  type EquirectImage,
} from './skyAnalysis';

const W = 512;
const H = 256;
const SKY = 0.5; // uniform sky radiance
const SUN_RADIANCE = 20000;
const SUN_RADIUS_DEG = 0.8;

/** Uniform sky (upper hemisphere), dark ground, and a sun disk towards `sunDir`. */
function syntheticSky(sunDir: Vector3): EquirectImage {
  const data = new Float32Array(W * H * 4);
  const dir = new Vector3();
  const sunRadius = (SUN_RADIUS_DEG * Math.PI) / 180;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      pixelDirection(x, y, W, H, dir);
      const i = (y * W + x) * 4;
      let v = dir.y >= 0 ? SKY : 0.05;
      if (dir.angleTo(sunDir) < sunRadius) v = SUN_RADIANCE;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = dir.y >= 0 && v === SKY ? v * 1.3 : v; // bluish sky, white sun
      data[i + 3] = 1;
    }
  }
  return { width: W, height: H, data };
}

function sunIrradianceExpected(image: EquirectImage, sunDir: Vector3): number {
  // Same discretization as the analysis: sum of (sun - sky) radiance × pixel solid angle
  const dir = new Vector3();
  const r = (SUN_RADIUS_DEG * Math.PI) / 180;
  let e = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (pixelDirection(x, y, W, H, dir).angleTo(sunDir) < r)
        e += (SUN_RADIANCE - SKY) * pixelSolidAngle(y, W, H);
    }
  }
  return e;
}

describe('equirect mapping', () => {
  it('matches three.js equirectUv conventions', () => {
    // Top row is +Y (zenith), the middle row is the horizon, u = 0.5 points along +X
    expect(pixelDirection(W / 2, 0, W, H).y).toBeGreaterThan(0.99);
    const horizonX = pixelDirection(W / 2 - 0.5, H / 2 - 0.5, W, H);
    expect(horizonX.x).toBeCloseTo(1, 2);
    expect(horizonX.y).toBeCloseTo(0, 2);
    // u = 0.75 → atan(z, x) = π/2 → +Z
    expect(pixelDirection((3 * W) / 4 - 0.5, H / 2 - 0.5, W, H).z).toBeCloseTo(1, 2);
  });

  it('pixel solid angles add up to the full sphere', () => {
    let total = 0;
    for (let y = 0; y < H; y++) total += pixelSolidAngle(y, W, H) * W;
    expect(total).toBeCloseTo(4 * Math.PI, 2);
  });
});

describe('analyzeSky', () => {
  const sunDir = new Vector3(0.55, 0.74, 0.38).normalize();
  const image = syntheticSky(sunDir);
  const analysis = analyzeSky(image);

  it('finds the sun direction and elevation', () => {
    expect(analysis.sunDirection.angleTo(sunDir)).toBeLessThan((0.5 * Math.PI) / 180);
    expect(analysis.sunElevation).toBeCloseTo((Math.asin(sunDir.y) * 180) / Math.PI, 0);
  });

  it('measures the sun irradiance (excess over the sky) and its color', () => {
    const expected = sunIrradianceExpected(image, sunDir);
    expect(analysis.sunIrradiance).toBeCloseTo(expected * (0.2126 + 0.7152 + 0.0722 * 1), 1);
    expect(analysis.sunColor.r).toBeCloseTo(1, 1);
  });

  it('measures sky irradiance on a horizontal surface (π · L for a uniform sky)', () => {
    const skyLuma = SKY * 0.2126 + SKY * 0.7152 + SKY * 1.3 * 0.0722;
    expect(analysis.skyIrradiance).toBeCloseTo(Math.PI * skyLuma, 1);
  });

  it('reports the horizon color', () => {
    expect(analysis.horizonColor.r).toBeCloseTo(SKY, 2);
    expect(analysis.horizonColor.b).toBeCloseTo(SKY * 1.3, 2);
  });

  it('removes the sun disk for image-based lighting', () => {
    const sunless = removeSun(image, analysis);
    let max = 0;
    for (let i = 0; i < sunless.length; i += 4) max = Math.max(max, sunless[i + 1]!);
    expect(max).toBeLessThan(1);
    expect(sunless.length).toBe(image.data.length);
  });

  it('meters exposure so an 18% gray card on the ground renders as 0.18', () => {
    const exposure = middleGrayExposure(analysis);
    const E =
      analysis.sunIrradiance * Math.sin((analysis.sunElevation * Math.PI) / 180) +
      analysis.skyIrradiance;
    const cardRadiance = (0.18 * E) / Math.PI;
    expect(cardRadiance * exposure).toBeCloseTo(0.18, 5);
  });

  it('finds the 48° sun in the shipped kloofendal_48d HDRI', () => {
    const buf = readFileSync(
      'public/assets/sky/sky_kloofendal_partly_cloudy/sky_kloofendal_partly_cloudy_2k.hdr',
    );
    const hdr = new HDRLoader()
      .setDataType(FloatType)
      .parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const real = analyzeSky({
      width: hdr.width!,
      height: hdr.height!,
      data: hdr.data as Float32Array,
    });
    expect(real.sunElevation).toBeCloseTo(48, 0);
    expect(real.sunIrradiance).toBeGreaterThan(real.skyIrradiance); // a sunny day: direct light dominates
  });
});
