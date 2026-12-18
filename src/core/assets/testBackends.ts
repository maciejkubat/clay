import { DataTexture, Group, Mesh, BoxGeometry, MeshStandardMaterial, Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { vi } from 'vitest';
import type { AssetBackends } from './types';

/** Controllable fake backends for AssetLoader tests (no WebGL, no network). */
export function createFakeBackends() {
  const failures = new Set<string>();
  const delays = new Map<string, Promise<void>>();

  const gate = async (url: string) => {
    await delays.get(url);
    if (failures.has(url)) throw new Error(`404 ${url}`);
  };

  const backends = {
    maxAnisotropy: 8,
    gltf: vi.fn(async (url: string): Promise<GLTF> => {
      await gate(url);
      const scene = new Group();
      const material = new MeshStandardMaterial({ map: new Texture() });
      scene.add(new Mesh(new BoxGeometry(), material));
      return {
        scene,
        scenes: [scene],
        animations: [],
        cameras: [],
        asset: {},
        parser: {},
        userData: {},
      } as unknown as GLTF;
    }),
    texture: vi.fn(async (url: string) => {
      await gate(url);
      return new Texture();
    }),
    environment: vi.fn(async (url: string) => {
      await gate(url);
      return new DataTexture();
    }),
    json: vi.fn(async (url: string): Promise<unknown> => {
      await gate(url);
      return jsonResponses.get(url) ?? {};
    }),
    binary: vi.fn(async (url: string): Promise<ArrayBuffer> => {
      await gate(url);
      return new ArrayBuffer(8);
    }),
    dispose: vi.fn(),
  } satisfies AssetBackends;

  const jsonResponses = new Map<string, unknown>();

  return {
    backends,
    /** Make requests for `url` fail. */
    fail: (url: string) => failures.add(url),
    succeed: (url: string) => failures.delete(url),
    /** Hold requests for `url` until the returned function is called. */
    hold: (url: string) => {
      let release!: () => void;
      delays.set(url, new Promise<void>((r) => (release = r)));
      return () => {
        delays.delete(url);
        release();
      };
    },
    respondJSON: (url: string, data: unknown) => jsonResponses.set(url, data),
  };
}
