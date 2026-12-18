import {
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  PMREMGenerator,
  RGBAFormat,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import type { AssetLoader } from '@core/assets/AssetLoader';
import { analyzeSky, middleGrayExposure, removeSun, type SkyAnalysis } from './skyAnalysis';

export interface SkyEnvironment {
  analysis: SkyAnalysis;
  /** Original HDRI (with the sun disk), for `scene.background`. */
  background: DataTexture;
  /** Prefiltered (PMREM) environment without the sun, for `scene.environment`. */
  environment: Texture;
  /** Tone-mapping exposure for middle gray under this sky (before compensation). */
  exposure: number;
  dispose(): void;
}

function equirectTexture(width: number, height: number, data: Float32Array): DataTexture {
  // Half floats: linear filtering is core in WebGL2 (float32 filtering is an extension)
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = DataUtils.toHalfFloat(Math.min(data[i]!, 65000));
  const texture = new DataTexture(half, width, height, RGBAFormat, HalfFloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = true; // HDR rows run top to bottom, like HDRLoader's own textures
  texture.needsUpdate = true;
  return texture;
}

/**
 * Loads an equirectangular HDR sky and prepares it for physically based lighting (T-2.1.2):
 * analyses the sun (direction, color, irradiance), removes the sun disk from the copy used
 * for image-based lighting (the sun is a DirectionalLight with shadows instead), prefilters
 * it with PMREM, and computes a middle-gray exposure.
 */
export async function loadSkyEnvironment(
  renderer: WebGLRenderer,
  assets: AssetLoader,
  url: string,
): Promise<SkyEnvironment> {
  const bytes = await assets.loadBinary(url);
  const hdr = new HDRLoader().setDataType(FloatType).parse(bytes);
  assets.release('binary', url);
  if (!hdr.width || !hdr.height) throw new Error(`Invalid HDR image: ${url}`);
  const image = { width: hdr.width, height: hdr.height, data: hdr.data as Float32Array };

  const analysis = analyzeSky(image);
  const background = equirectTexture(image.width, image.height, image.data);
  const sunless = equirectTexture(image.width, image.height, removeSun(image, analysis));

  const pmrem = new PMREMGenerator(renderer);
  const target: WebGLRenderTarget = pmrem.fromEquirectangular(sunless);
  pmrem.dispose();
  sunless.dispose();

  return {
    analysis,
    background,
    environment: target.texture,
    exposure: middleGrayExposure(analysis),
    dispose: () => {
      background.dispose();
      target.dispose();
    },
  };
}
