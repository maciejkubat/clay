import { describe, expect, it } from 'vitest';
import { AssetLoader } from './AssetLoader';
import {
  AssetBundle,
  loadManifest,
  ManifestError,
  parseManifest,
  type AssetManifest,
} from './AssetManifest';
import { createFakeBackends } from './testBackends';
import countrysideManifest from '../../../public/assets/venues/countryside/manifest.json';

const valid = {
  id: 'countryside',
  version: 1,
  preload: [
    { key: 'sky', type: 'environment', url: 'sky/noon.hdr', bytes: 3_000_000 },
    { key: 'trap_house', type: 'gltf', url: 'struct/trap_house.glb', bytes: 1_000_000 },
    { key: 'grass', type: 'texture', url: 'terrain/grass.ktx2', colorSpace: 'srgb', repeat: true },
  ],
  lazy: [{ key: 'skeet_high', type: 'gltf', url: 'struct/skeet_high.glb' }],
};

describe('parseManifest', () => {
  it('accepts a valid manifest', () => {
    const manifest = parseManifest(valid);
    expect(manifest.preload).toHaveLength(3);
    expect(manifest.lazy).toHaveLength(1);
  });

  it('defaults lazy to an empty list', () => {
    expect(parseManifest({ id: 'x', version: 1, preload: [] }).lazy).toEqual([]);
  });

  it('reports all problems at once', () => {
    const bad = {
      version: 1.5,
      preload: [
        { key: 'Sky Box', type: 'environment', url: 'a.hdr' },
        { key: 'dup', type: 'model', url: '' },
        { key: 'dup', type: 'texture', url: 'b.ktx2', colorSpace: 'rgb', bytes: -1 },
        'nope',
      ],
    };
    try {
      parseManifest(bad, 'test.json');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ManifestError);
      const { issues, message } = error as ManifestError;
      expect(message).toContain('test.json');
      expect(issues).toEqual([
        '"id" must be a non-empty string',
        '"version" must be an integer',
        'preload[0].key must be lowercase letters, digits, "_", "-" or "."',
        'preload[1].type must be one of gltf, texture, environment, json, binary',
        'preload[1].url must be a non-empty string',
        'preload[2].key "dup" is duplicated',
        'preload[2].bytes must be a non-negative number',
        'preload[2].colorSpace must be "srgb" or "linear"',
        'preload[3] must be an object',
      ]);
    }
  });

  it('rejects keys duplicated across preload and lazy', () => {
    const manifest = { ...valid, lazy: [{ key: 'sky', type: 'gltf', url: 'x.glb' }] };
    expect(() => parseManifest(manifest)).toThrow('lazy[0].key "sky" is duplicated');
  });

  it('validates the venue manifests shipped in public/assets', () => {
    expect(() => parseManifest(countrysideManifest)).not.toThrow();
  });
});

describe('AssetBundle', () => {
  function setup(manifest: AssetManifest = parseManifest(valid)) {
    const fake = createFakeBackends();
    const loader = new AssetLoader(fake.backends, { baseUrl: '/assets/' });
    return { bundle: new AssetBundle(loader, manifest), loader, ...fake };
  }

  it('preloads only preload entries and reports weighted progress', async () => {
    const { bundle, backends } = setup();
    const progress: number[] = [];
    await bundle.preload((p) => progress.push(p));

    expect(backends.gltf).toHaveBeenCalledWith('/assets/struct/trap_house.glb');
    expect(backends.gltf).not.toHaveBeenCalledWith('/assets/struct/skeet_high.glb');
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b)); // monotonic
    expect(bundle.isLoaded('sky')).toBe(true);
    expect(bundle.isLoaded('skeet_high')).toBe(false);
  });

  it('reports full progress for an empty preload list', async () => {
    const { bundle } = setup(parseManifest({ id: 'empty', version: 1, preload: [] }));
    const progress: number[] = [];
    await bundle.preload((p) => progress.push(p));
    expect(progress).toEqual([1]);
  });

  it('gets loaded assets by key and type, and loads lazy entries on demand', async () => {
    const { bundle } = setup();
    await bundle.preload();
    expect(bundle.get('trap_house', 'gltf').scene).toBeDefined();
    expect(bundle.get('grass', 'texture').wrapS).toBe(1000); // RepeatWrapping from manifest
    expect(() => bundle.get('skeet_high', 'gltf')).toThrow('not loaded yet');
    await bundle.load('skeet_high', 'gltf');
    expect(bundle.get('skeet_high', 'gltf')).toBeDefined();
  });

  it('rejects unknown keys and wrong types', async () => {
    const { bundle } = setup();
    expect(() => bundle.get('nope', 'gltf')).toThrow('not in manifest "countryside"');
    await expect(async () => bundle.load('sky', 'gltf')).rejects.toThrow(
      'is a environment, not a gltf',
    );
  });

  it('releases all of its assets', async () => {
    const { bundle, loader } = setup();
    await bundle.preload();
    bundle.release();
    expect(loader.stats.cached).toBe(0);
  });

  it('loadManifest() fetches, validates and wraps a manifest', async () => {
    const { loader, respondJSON } = setup();
    respondJSON('/assets/venues/countryside/manifest.json', valid);
    const bundle = await loadManifest(loader, 'venues/countryside/manifest.json');
    expect(bundle.manifest.id).toBe('countryside');
    expect(bundle.has('trap_house')).toBe(true);

    respondJSON('/assets/venues/broken/manifest.json', { id: 'broken' });
    await expect(loadManifest(loader, 'venues/broken/manifest.json')).rejects.toThrow(
      ManifestError,
    );
  });
});
