import { MeshBasicMaterial, MeshStandardMaterial, DoubleSide } from 'three';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { Random } from '@core/Random';
import { createFoliageMaterial } from './FoliageMaterial';
import { poissonDisk } from './PoissonScatter';
import { GRASS_QUALITY, resolveQualityPreset, TREE_QUALITY } from './VegetationBudget';
import { VegetationMask } from './VegetationMask';
import { gustAt, WindSystem } from './WindSystem';

describe('WindSystem', () => {
  it('has deterministic bounded gust noise', () => {
    for (let t = 0; t < 20; t += 0.37) {
      const a = gustAt(t);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      expect(gustAt(t)).toBe(a);
    }
  });

  it('updates shared wind direction, strength and gust uniforms', () => {
    const wind = new WindSystem();
    wind.params.directionDeg = 0;
    wind.params.speed = 10;
    wind.params.gustStrength = 0;
    wind.update(1.5);
    expect(wind.uniforms.uWindDirection.value.x).toBeCloseTo(0);
    expect(wind.uniforms.uWindDirection.value.y).toBeCloseTo(-1); // north (-Z)
    expect(wind.uniforms.uWindStrength.value).toBeCloseTo(1);
    expect(wind.uniforms.uWindGust.value).toBeCloseTo(1);
    expect(wind.uniforms.uWindTime.value).toBeCloseTo(1.5);

    wind.params.directionDeg = 90;
    wind.params.speed = 0;
    wind.update(0.1);
    expect(wind.uniforms.uWindDirection.value.x).toBeCloseTo(1); // east (+X)
    expect(wind.uniforms.uWindStrength.value).toBe(0);
  });
});

describe('VegetationMask', () => {
  it('samples RGBA channels bilinearly', () => {
    // 2x2: grass in R, tree in G, bush in B
    const data = new Uint8Array([0, 255, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255]);
    const mask = new VegetationMask(100, 2, data);
    expect(mask.sample(-50, -50, 'grass')).toBeCloseTo(0);
    expect(mask.sample(-50, -50, 'tree')).toBeCloseTo(1);
    expect(mask.sample(50, -50, 'grass')).toBeCloseTo(1);
    expect(mask.sample(-50, 50, 'grass')).toBeCloseTo(1);
    expect(mask.sample(50, 50, 'bush')).toBeCloseTo(1);
    expect(mask.sample(0, 0, 'grass')).toBeCloseTo(0.5);
  });

  it('ships a countryside mask that excludes the field from trees and stands from grass', async () => {
    const { data, info } = await sharp(
      'public/assets/terrain/countryside/terrain_countryside_VegetationMask.png',
    )
      .raw()
      .toBuffer({ resolveWithObject: true });
    const mask = new VegetationMask(1024, info.width, new Uint8Array(data));
    // Open field has grass, no trees at the centre
    expect(mask.sample(-30, 30, 'grass')).toBeGreaterThan(0.4);
    expect(mask.sample(0, 0, 'tree')).toBeLessThan(0.05);
    // Station 3 / bench footprints and the gravel path are fully excluded from grass
    expect(mask.sample(0, 40, 'grass')).toBeLessThan(0.02);
    expect(mask.sample(-9.4, 43.2, 'grass')).toBeLessThan(0.02);
    expect(mask.sample(10, 90, 'grass')).toBeLessThan(0.3);
    // There is a tree/bush ring somewhere in the hills around the field
    let maxTree = 0;
    let maxBush = 0;
    for (let i = 0; i < mask.data.length; i += 4) {
      maxTree = Math.max(maxTree, mask.data[i + 1] ?? 0);
      maxBush = Math.max(maxBush, mask.data[i + 2] ?? 0);
    }
    expect(maxTree).toBeGreaterThan(180);
    expect(maxBush).toBeGreaterThan(120);
  });
});

describe('poissonDisk', () => {
  it('is deterministic, respects min distance and the mask', () => {
    const make = () =>
      poissonDisk({
        minX: 0,
        maxX: 100,
        minZ: 0,
        maxZ: 100,
        minDistance: 10,
        accept: (x) => x > 20,
        maxPoints: 40,
        rng: new Random(42),
      });
    const a = make();
    const b = make();
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(5);
    expect(a.length).toBeLessThanOrEqual(40);
    for (let i = 0; i < a.length; i++) {
      expect(a[i]!.x).toBeGreaterThan(20);
      for (let j = i + 1; j < a.length; j++) {
        const dx = a[i]!.x - a[j]!.x;
        const dz = a[i]!.z - a[j]!.z;
        expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(10 - 1e-6);
      }
    }
  });
});

describe('vegetation budgets', () => {
  it('draws at least 100k grass blades on High and scales by preset', () => {
    expect(GRASS_QUALITY.high.blades).toBeGreaterThanOrEqual(100_000);
    expect(GRASS_QUALITY.low.blades).toBeLessThan(GRASS_QUALITY.medium.blades);
    expect(GRASS_QUALITY.medium.blades).toBeLessThan(GRASS_QUALITY.high.blades);
    expect(GRASS_QUALITY.high.blades).toBeLessThan(GRASS_QUALITY.ultra.blades);
    expect(TREE_QUALITY.high.nearTrees).toBeGreaterThan(TREE_QUALITY.low.nearTrees);
    expect(resolveQualityPreset('custom')).toBe('high');
    expect(resolveQualityPreset('ultra')).toBe('ultra');
  });
});

describe('createFoliageMaterial', () => {
  it('clones leaf materials with alpha-to-coverage, two-sided and wind/translucency hooks', () => {
    const source = new MeshStandardMaterial();
    source.name = 'M_leaf_oak';
    const wind = new WindSystem().uniforms;
    const leaf = createFoliageMaterial(source, wind) as MeshStandardMaterial;
    expect(leaf).not.toBe(source);
    expect(source.side).not.toBe(DoubleSide);
    expect(leaf.side).toBe(DoubleSide);
    expect(leaf.alphaTest).toBeGreaterThan(0);
    expect(leaf.alphaToCoverage).toBe(true);
    expect(leaf.transparent).toBe(false);
    expect(typeof leaf.onBeforeCompile).toBe('function');

    const barkSource = new MeshStandardMaterial();
    barkSource.name = 'M_bark_oak';
    const bark = createFoliageMaterial(barkSource, wind) as MeshStandardMaterial;
    expect(bark.side).not.toBe(DoubleSide);
    expect(bark.alphaToCoverage).toBe(false);
  });

  it('leaves non-standard materials alone apart from cloning', () => {
    const source = new MeshBasicMaterial();
    source.name = 'M_leaf_oak';
    const result = createFoliageMaterial(source, new WindSystem().uniforms);
    expect(result).not.toBe(source);
    expect(result.name).toBe('M_leaf_oak');
  });
});
