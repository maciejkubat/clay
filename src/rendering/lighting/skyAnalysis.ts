import { Color, Vector3 } from 'three';

/**
 * Equirectangular HDR image as decoded by HDRLoader with FloatType: RGBA floats, rows from
 * top (zenith) to bottom (nadir).
 */
export interface EquirectImage {
  width: number;
  height: number;
  data: Float32Array;
}

export interface SkyAnalysis {
  /** Unit vector from the scene towards the sun (three.js world space, +Y up). */
  sunDirection: Vector3;
  /** Sun elevation above the horizon in degrees. */
  sunElevation: number;
  /** Linear RGB of the sun's light, normalized so its luminance is 1. */
  sunColor: Color;
  /**
   * Irradiance from the sun disk on a surface facing it, in the HDRI's radiance units. This is
   * the DirectionalLight intensity that matches the image's sky exactly (three.js lights a
   * surface with intensity·cosθ, and diffuse reflection divides by π for both lights and IBL).
   */
  sunIrradiance: number;
  /** Irradiance from the sky (sun removed) on a horizontal surface. */
  skyIrradiance: number;
  /** Mean radiance just above the horizon (0–4°), linear RGB: a natural fog color. */
  horizonColor: Color;
}

const LUMA = [0.2126, 0.7152, 0.0722] as const;

const luminance = (d: Float32Array, i: number) =>
  d[i]! * LUMA[0] + d[i + 1]! * LUMA[1] + d[i + 2]! * LUMA[2];

/**
 * Direction for the centre of pixel (x, y), matching three.js `equirectUv()`:
 * u = atan(z, x) / 2π + 0.5, v = asin(y) / π + 0.5, with v = 1 at the top row.
 */
export function pixelDirection(
  x: number,
  y: number,
  width: number,
  height: number,
  target = new Vector3(),
): Vector3 {
  const u = (x + 0.5) / width;
  const v = 1 - (y + 0.5) / height;
  const phi = (u - 0.5) * Math.PI * 2;
  const lat = (v - 0.5) * Math.PI;
  return target.set(Math.cos(phi) * Math.cos(lat), Math.sin(lat), Math.sin(phi) * Math.cos(lat));
}

/** Solid angle of one pixel in row y (steradians). */
export function pixelSolidAngle(y: number, width: number, height: number): number {
  const lat = (0.5 - (y + 0.5) / height) * Math.PI;
  return ((2 * Math.PI) / width) * (Math.PI / height) * Math.cos(lat);
}

interface SunRegion {
  centerX: number;
  centerY: number;
  /** Angular radius (radians) treated as sun + glare. */
  radius: number;
  /** Mean sky color in a ring just outside the sun region. */
  ring: [number, number, number];
}

/** Brightest pixel, refined to a luminance-weighted centroid of the pixels near it. */
function locateSun(image: EquirectImage, radiusDeg: number): SunRegion {
  const { width, height, data } = image;
  let best = 0;
  let bestIndex = 0;
  for (let i = 0; i < width * height; i++) {
    const l = luminance(data, i * 4);
    if (l > best) {
      best = l;
      bestIndex = i;
    }
  }
  const bx = bestIndex % width;
  const by = Math.floor(bestIndex / width);
  const radius = (radiusDeg * Math.PI) / 180;
  const ringOuter = radius * 1.8;
  const center = pixelDirection(bx, by, width, height);
  const dir = new Vector3();

  // Ring average (sky glow around the sun), then the centroid of the excess above it
  const ring: [number, number, number] = [0, 0, 0];
  let ringCount = 0;
  forEachPixelNear(image, bx, by, ringOuter, (x, y, i) => {
    const angle = pixelDirection(x, y, width, height, dir).angleTo(center);
    if (angle > radius && angle <= ringOuter) {
      ring[0] += data[i]!;
      ring[1] += data[i + 1]!;
      ring[2] += data[i + 2]!;
      ringCount++;
    }
  });
  if (ringCount > 0) for (let c = 0; c < 3; c++) ring[c]! /= ringCount;
  const ringLuma = ring[0] * LUMA[0] + ring[1] * LUMA[1] + ring[2] * LUMA[2];

  let sx = 0;
  let sy = 0;
  let sw = 0;
  forEachPixelNear(image, bx, by, radius, (x, y, i) => {
    if (pixelDirection(x, y, width, height, dir).angleTo(center) > radius) return;
    const w = Math.max(0, luminance(data, i) - ringLuma);
    // Unwrap x around the seam so the centroid stays continuous
    const ux = x - bx > width / 2 ? x - width : bx - x > width / 2 ? x + width : x;
    sx += ux * w;
    sy += y * w;
    sw += w;
  });
  const centerX = sw > 0 ? (((sx / sw) % width) + width) % width : bx;
  const centerY = sw > 0 ? sy / sw : by;
  return { centerX, centerY, radius, ring };
}

/** Calls `fn(x, y, dataIndex)` for pixels in a lat/long box around (cx, cy), wrapping in x. */
function forEachPixelNear(
  image: EquirectImage,
  cx: number,
  cy: number,
  radius: number,
  fn: (x: number, y: number, index: number) => void,
): void {
  const { width, height } = image;
  const dy = Math.ceil((radius / Math.PI) * height) + 1;
  const lat = (0.5 - (cy + 0.5) / height) * Math.PI;
  const cosLat = Math.max(Math.cos(lat), 1e-3);
  const dx = Math.min(width / 2, Math.ceil(((radius / (2 * Math.PI)) * width) / cosLat) + 1);
  const x0 = Math.round(cx);
  for (
    let y = Math.max(0, Math.round(cy) - dy);
    y <= Math.min(height - 1, Math.round(cy) + dy);
    y++
  ) {
    for (let ox = -dx; ox <= dx; ox++) {
      const x = (((x0 + ox) % width) + width) % width;
      fn(x, y, (y * width + x) * 4);
    }
  }
}

/**
 * Finds the sun in an HDR sky and measures the light it contributes (T-2.1.3), plus the sky's
 * irradiance and horizon color. `radiusDeg` covers the sun disk and its bright glare.
 */
export function analyzeSky(image: EquirectImage, radiusDeg = 2.5): SkyAnalysis {
  const { width, height, data } = image;
  const sun = locateSun(image, radiusDeg);
  const sunDirection = pixelDirection(
    sun.centerX - 0.5,
    sun.centerY - 0.5,
    width,
    height,
  ).normalize();
  const center = sunDirection.clone();
  const dir = new Vector3();

  // Sun irradiance: excess radiance over the surrounding sky, integrated over the disk
  const excess: [number, number, number] = [0, 0, 0];
  forEachPixelNear(image, sun.centerX, sun.centerY, sun.radius, (x, y, i) => {
    if (pixelDirection(x, y, width, height, dir).angleTo(center) > sun.radius) return;
    const omega = pixelSolidAngle(y, width, height);
    for (let c = 0; c < 3; c++) excess[c]! += Math.max(0, data[i + c]! - sun.ring[c]!) * omega;
  });
  const sunIrradiance = excess[0] * LUMA[0] + excess[1] * LUMA[1] + excess[2] * LUMA[2];
  const sunColor =
    sunIrradiance > 0
      ? new Color(excess[0] / sunIrradiance, excess[1] / sunIrradiance, excess[2] / sunIrradiance)
      : new Color(1, 1, 1);

  // Sky irradiance on a horizontal surface (upper hemisphere, sun region replaced by its ring)
  let skyIrradiance = 0;
  const horizon: [number, number, number] = [0, 0, 0];
  let horizonWeight = 0;
  const horizonMaxLat = (4 * Math.PI) / 180;
  for (let y = 0; y < height / 2; y++) {
    const omega = pixelSolidAngle(y, width, height);
    for (let x = 0; x < width; x++) {
      pixelDirection(x, y, width, height, dir);
      const i = (y * width + x) * 4;
      const inSun = dir.angleTo(center) <= sun.radius;
      const l = inSun
        ? sun.ring[0] * LUMA[0] + sun.ring[1] * LUMA[1] + sun.ring[2] * LUMA[2]
        : luminance(data, i);
      skyIrradiance += l * dir.y * omega;
      if (dir.y >= 0 && Math.asin(dir.y) <= horizonMaxLat && !inSun) {
        horizon[0] += data[i]! * omega;
        horizon[1] += data[i + 1]! * omega;
        horizon[2] += data[i + 2]! * omega;
        horizonWeight += omega;
      }
    }
  }
  const horizonColor = new Color(
    horizon[0] / horizonWeight,
    horizon[1] / horizonWeight,
    horizon[2] / horizonWeight,
  );

  return {
    sunDirection,
    sunElevation: (Math.asin(sunDirection.y) * 180) / Math.PI,
    sunColor,
    sunIrradiance,
    skyIrradiance,
    horizonColor,
  };
}

/**
 * Returns a copy of the image with the sun disk replaced by the surrounding sky color. Use it
 * for image-based lighting when a DirectionalLight provides the sun, so it isn't counted twice.
 */
export function removeSun(
  image: EquirectImage,
  analysis: SkyAnalysis,
  radiusDeg = 2.5,
): Float32Array {
  const { width, height } = image;
  const out = image.data.slice();
  const radius = (radiusDeg * Math.PI) / 180;
  const feather = radius * 0.25;
  const center = analysis.sunDirection;
  // Sun pixel position from its direction (inverse of pixelDirection)
  const u = Math.atan2(center.z, center.x) / (Math.PI * 2) + 0.5;
  const v = Math.asin(center.y) / Math.PI + 0.5;
  const cx = u * width - 0.5;
  const cy = (1 - v) * height - 0.5;
  const ring = locateSun(image, radiusDeg).ring;
  const dir = new Vector3();
  forEachPixelNear(image, cx, cy, radius, (x, y, i) => {
    const angle = pixelDirection(x, y, width, height, dir).angleTo(center);
    if (angle > radius) return;
    // Soft edge so the patch doesn't show as a hard disc in reflections
    const t = Math.min(1, Math.max(0, (radius - angle) / feather));
    for (let c = 0; c < 3; c++) out[i + c] = out[i + c]! * (1 - t) + ring[c]! * t;
  });
  return out;
}

/**
 * Tone-mapping exposure that renders an 18% gray card lying flat in this light as scene-linear
 * 0.18 (middle gray), like an incident-light meter reading.
 */
export function middleGrayExposure(analysis: SkyAnalysis): number {
  const flatIrradiance =
    analysis.sunIrradiance * Math.max(0, Math.sin((analysis.sunElevation * Math.PI) / 180)) +
    analysis.skyIrradiance;
  // Card radiance = 0.18 · E / π; scale it to 0.18
  return flatIrradiance > 0 ? Math.PI / flatIrradiance : 1;
}
