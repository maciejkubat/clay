/** What the browser and GPU can do. Detected once at startup, before the engine is created. */
export interface Capabilities {
  /** WebGL 2 is required to run the game. */
  webgl2: boolean;
  /** Context exists but the browser flags a major performance caveat (usually software rendering). */
  softwareRendering: boolean;
  /** GPU description when the browser exposes it, e.g. "ANGLE (NVIDIA GeForce RTX 3060 ...)". */
  gpu: string | undefined;
  maxTextureSize: number;
  /** GPU texture compression families usable for KTX2 transcoding (Basis falls back to RGBA). */
  compressedTextures: { astc: boolean; etc2: boolean; bc7: boolean; s3tc: boolean };
  /** Rendering to float textures (HDR post-processing, US-2.2). */
  floatRenderTargets: boolean;
  /** Reasons the game cannot run; empty when `webgl2` is true. */
  problems: string[];
}

export type CanvasFactory = () => { getContext(type: string, options?: object): unknown };

const defaultCanvasFactory: CanvasFactory = () => document.createElement('canvas');

/**
 * Probes WebGL 2 support and GPU features with a throwaway canvas (T-12.6.1).
 * Must not throw: browsers with WebGL disabled or blocklisted GPUs return null contexts.
 */
export function detectCapabilities(
  createCanvas: CanvasFactory = defaultCanvasFactory,
): Capabilities {
  const caps: Capabilities = {
    webgl2: false,
    softwareRendering: false,
    gpu: undefined,
    maxTextureSize: 0,
    compressedTextures: { astc: false, etc2: false, bc7: false, s3tc: false },
    floatRenderTargets: false,
    problems: [],
  };

  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = createCanvas().getContext('webgl2') as WebGL2RenderingContext | null;
  } catch {
    gl = null;
  }
  if (!gl) {
    caps.problems.push(
      'WebGL 2 is not available. It may be unsupported or disabled in this browser.',
    );
    return caps;
  }

  caps.webgl2 = true;
  caps.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const ext = (name: string) => gl.getExtension(name) !== null;
  caps.compressedTextures = {
    astc: ext('WEBGL_compressed_texture_astc'),
    etc2: ext('WEBGL_compressed_texture_etc'),
    bc7: ext('EXT_texture_compression_bptc'),
    s3tc: ext('WEBGL_compressed_texture_s3tc'),
  };
  caps.floatRenderTargets = ext('EXT_color_buffer_float');

  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info') as {
    UNMASKED_RENDERER_WEBGL: number;
  } | null;
  if (debugInfo) caps.gpu = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) as string;

  // A second probe that refuses slow (software) implementations
  try {
    const fast = createCanvas().getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    caps.softwareRendering = !fast;
    (fast as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    caps.softwareRendering = true;
  }
  if (caps.gpu && /swiftshader|llvmpipe|software|basic render/i.test(caps.gpu)) {
    caps.softwareRendering = true;
  }

  gl.getExtension('WEBGL_lose_context')?.loseContext(); // free the probe context
  return caps;
}

/** Whether WebGPU is usable (for the future WebGPU renderer, T-10.5.5). Resolves false on timeout. */
export async function detectWebGPU(timeoutMs = 2000): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    const adapter = await Promise.race([
      gpu.requestAdapter(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    return adapter !== null && adapter !== undefined;
  } catch {
    return false;
  }
}
