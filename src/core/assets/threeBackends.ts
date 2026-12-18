import {
  EquirectangularReflectionMapping,
  FileLoader,
  HalfFloatType,
  LoadingManager,
  TextureLoader,
  type WebGLRenderer,
} from 'three';
import { DRACO_GLTF_CONFIG, DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { AssetBackends } from './types';

export interface ThreeBackendOptions {
  /** Shared manager, so a loading screen can track progress across all loaders. */
  manager?: LoadingManager;
}

export interface ThreeBackends extends AssetBackends {
  readonly manager: LoadingManager;
}

function extensionOf(url: string): string {
  const path = url.split(/[?#]/, 1)[0] ?? '';
  return path.slice(path.lastIndexOf('.') + 1).toLowerCase();
}

/**
 * Asset backends built on the three.js loaders (GLTF + Draco + Meshopt + KTX2, HDR, EXR).
 *
 * The Draco decoder and Basis transcoder are referenced by the loaders with
 * `new URL(..., import.meta.url)` (as of the pinned r187), so Vite emits them as hashed assets and
 * no decoder path needs to be configured.
 */
export function createThreeBackends(
  renderer: WebGLRenderer,
  options: ThreeBackendOptions = {},
): ThreeBackends {
  const manager = options.manager ?? new LoadingManager();

  // The glTF-only Draco build is smaller than the default full decoder
  const draco = new DRACOLoader(manager).setDecoderPath(DRACO_GLTF_CONFIG);
  const ktx2 = new KTX2Loader(manager).detectSupport(renderer);
  const gltf = new GLTFLoader(manager)
    .setDRACOLoader(draco)
    .setKTX2Loader(ktx2)
    .setMeshoptDecoder(MeshoptDecoder);
  const images = new TextureLoader(manager);
  const hdr = new HDRLoader(manager).setDataType(HalfFloatType);
  const exr = new EXRLoader(manager).setDataType(HalfFloatType);
  const files = new FileLoader(manager).setResponseType('json');
  const binaries = new FileLoader(manager).setResponseType('arraybuffer');

  return {
    manager,
    maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),

    gltf: (url) => gltf.loadAsync(url),

    texture: (url) => (extensionOf(url) === 'ktx2' ? ktx2.loadAsync(url) : images.loadAsync(url)),

    environment: async (url) => {
      const ext = extensionOf(url);
      if (ext !== 'hdr' && ext !== 'exr') {
        throw new Error(`Unsupported environment map format ".${ext}" (use .hdr or .exr): ${url}`);
      }
      const texture = await (ext === 'exr' ? exr : hdr).loadAsync(url);
      texture.mapping = EquirectangularReflectionMapping;
      return texture;
    },

    json: (url) => files.loadAsync(url),

    binary: async (url) => (await binaries.loadAsync(url)) as ArrayBuffer,

    dispose: () => {
      draco.dispose();
      ktx2.dispose();
    },
  };
}
