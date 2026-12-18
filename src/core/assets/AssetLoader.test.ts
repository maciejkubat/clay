import { LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, Texture, type Mesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AssetLoader, resolveAssetUrl } from './AssetLoader';
import { createFakeBackends } from './testBackends';

function setup() {
  const fake = createFakeBackends();
  const loader = new AssetLoader(fake.backends, { baseUrl: '/assets/' });
  return { loader, ...fake };
}

describe('resolveAssetUrl', () => {
  it('joins relative URLs with the base and keeps absolute ones', () => {
    expect(resolveAssetUrl('/assets/', 'prop/bench.glb')).toBe('/assets/prop/bench.glb');
    expect(resolveAssetUrl('/assets', './prop/bench.glb')).toBe('/assets/prop/bench.glb');
    expect(resolveAssetUrl('https://cdn.example.com/a/', 'x.ktx2')).toBe(
      'https://cdn.example.com/a/x.ktx2',
    );
    expect(resolveAssetUrl('/assets/', '/decoders/x.js')).toBe('/decoders/x.js');
    expect(resolveAssetUrl('/assets/', 'https://other/x.glb')).toBe('https://other/x.glb');
    expect(resolveAssetUrl('/assets/', 'data:image/png;base64,AA')).toBe(
      'data:image/png;base64,AA',
    );
  });
});

describe('AssetLoader', () => {
  it('loads each asset once, also for concurrent requests', async () => {
    const { loader, backends } = setup();
    const [a, b] = await Promise.all([loader.loadGLTF('m.glb'), loader.loadGLTF('m.glb')]);
    const c = await loader.loadGLTF('m.glb');
    expect(a).toBe(b);
    expect(a).toBe(c);
    expect(backends.gltf).toHaveBeenCalledOnce();
    expect(backends.gltf).toHaveBeenCalledWith('/assets/m.glb');
  });

  it('reports pending and loaded assets', async () => {
    const { loader, hold } = setup();
    const release = hold('/assets/slow.glb');
    const promise = loader.loadGLTF('slow.glb');
    expect(loader.stats).toEqual({ cached: 1, pending: 1 });
    expect(loader.get('gltf', 'slow.glb')).toBeUndefined();
    release();
    await promise;
    expect(loader.stats).toEqual({ cached: 1, pending: 0 });
    expect(loader.isLoaded('gltf', 'slow.glb')).toBe(true);
  });

  it('does not cache failures, so loads can be retried', async () => {
    const { loader, fail, succeed, backends } = setup();
    fail('/assets/missing.glb');
    await expect(loader.loadGLTF('missing.glb')).rejects.toThrow(
      'Failed to load gltf "/assets/missing.glb"',
    );
    expect(loader.stats.cached).toBe(0);
    succeed('/assets/missing.glb');
    await expect(loader.loadGLTF('missing.glb')).resolves.toBeDefined();
    expect(backends.gltf).toHaveBeenCalledTimes(2);
  });

  it('applies texture options and caches each variant separately', async () => {
    const { loader, backends } = setup();
    const color = await loader.loadTexture('t.ktx2');
    const data = await loader.loadTexture('t.ktx2', {
      colorSpace: 'linear',
      repeat: true,
      anisotropy: 16,
    });
    expect(color.colorSpace).toBe(SRGBColorSpace);
    expect(color.anisotropy).toBe(8); // renderer max
    expect(data.colorSpace).toBe(LinearSRGBColorSpace);
    expect(data.wrapS).toBe(RepeatWrapping);
    expect(data.anisotropy).toBe(8); // capped at renderer max
    expect(backends.texture).toHaveBeenCalledTimes(2);
  });

  it('loads environment maps and JSON', async () => {
    const { loader, respondJSON } = setup();
    respondJSON('/assets/data.json', { hello: 'world' });
    await expect(loader.loadJSON<{ hello: string }>('data.json')).resolves.toEqual({
      hello: 'world',
    });
    await expect(loader.loadEnvironment('sky.hdr')).resolves.toBeDefined();
  });

  it('instantiates independent copies of a model that share resources', async () => {
    const { loader } = setup();
    const a = await loader.instantiate('m.glb');
    const b = await loader.instantiate('m.glb');
    expect(a).not.toBe(b);
    const meshA = a.children[0] as Mesh;
    const meshB = b.children[0] as Mesh;
    expect(meshA).not.toBe(meshB);
    expect(meshA.geometry).toBe(meshB.geometry);
  });

  it('disposes GPU resources on release', async () => {
    const { loader } = setup();
    const gltf = await loader.loadGLTF('m.glb');
    const mesh = gltf.scene.children[0] as Mesh;
    const geometryDispose = vi.spyOn(mesh.geometry, 'dispose');
    const material = mesh.material as unknown as { map: Texture };
    const mapDispose = vi.spyOn(material.map, 'dispose');
    const texture = await loader.loadTexture('t.png');
    const textureDispose = vi.spyOn(texture, 'dispose');

    loader.release('gltf', 'm.glb');
    expect(geometryDispose).toHaveBeenCalled();
    expect(mapDispose).toHaveBeenCalled();
    expect(loader.isLoaded('gltf', 'm.glb')).toBe(false);

    loader.releaseAll();
    expect(textureDispose).toHaveBeenCalled();
    expect(loader.stats.cached).toBe(0);
  });

  it('disposes an asset released while it was still loading', async () => {
    const { loader, hold } = setup();
    // The release handler runs before this test's await resumes, so spy on the prototype
    const dispose = vi.spyOn(Texture.prototype, 'dispose');
    const release = hold('/assets/t.png');
    const promise = loader.loadTexture('t.png');
    loader.release('texture', 't.png');
    release();
    const texture = await promise;
    expect(dispose.mock.contexts).toContain(texture);
    expect(loader.stats.cached).toBe(0);
    dispose.mockRestore();
  });

  it('shuts down backends on dispose', () => {
    const { loader, backends } = setup();
    loader.dispose();
    expect(backends.dispose).toHaveBeenCalledOnce();
  });
});
