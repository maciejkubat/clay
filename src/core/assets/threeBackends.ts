import {
  EquirectangularReflectionMapping,
  FileLoader,
  HalfFloatType,
  LoadingManager,
  TextureLoader,
  type WebGLRenderer,
} from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { AssetBackends } from './types';

export interface ThreeBackendOptions {
  /** URL of the folder holding `basis/` and `draco/` decoders (copied there at build time). */
  decoderPath: string;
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

/** Asset backends built on the three.js loaders (GLTF + Draco + Meshopt + KTX2, HDR, EXR). */
export function createThreeBackends(
  renderer: WebGLRenderer,
  options: ThreeBackendOptions,
): ThreeBackends {
  const manager = options.manager ?? new LoadingManager();
  const decoderPath = options.decoderPath.endsWith('/')
    ? options.decoderPath
    : `${options.decoderPath}/`;

  const draco = new DRACOLoader(manager).setDecoderPath(`${decoderPath}draco/`);
  const ktx2 = new KTX2Loader(manager)
    .setTranscoderPath(`${decoderPath}basis/`)
    .detectSupport(renderer);
  const gltf = new GLTFLoader(manager)
    .setDRACOLoader(draco)
    .setKTX2Loader(ktx2)
    .setMeshoptDecoder(MeshoptDecoder);
  const images = new TextureLoader(manager);
  const hdr = new HDRLoader(manager).setDataType(HalfFloatType);
  const exr = new EXRLoader(manager).setDataType(HalfFloatType);
  const files = new FileLoader(manager).setResponseType('json');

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

    dispose: () => {
      draco.dispose();
      ktx2.dispose();
    },
  };
}
