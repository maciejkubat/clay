import { describe, expect, it, vi } from 'vitest';
import { detectCapabilities, type CanvasFactory } from './capabilities';

interface FakeGL {
  extensions?: string[];
  renderer?: string;
  /** Return null for contexts requested with failIfMajorPerformanceCaveat */
  slow?: boolean;
}

function fakeCanvas({ extensions = [], renderer, slow = false }: FakeGL): {
  factory: CanvasFactory;
  loseContext: ReturnType<typeof vi.fn>;
} {
  const loseContext = vi.fn();
  const gl = {
    MAX_TEXTURE_SIZE: 0x0d33,
    getParameter: (p: number) => (p === 0x0d33 ? 16384 : p === 0x9246 ? renderer : undefined),
    getExtension: (name: string) => {
      if (name === 'WEBGL_lose_context') return { loseContext };
      if (name === 'WEBGL_debug_renderer_info') {
        return renderer ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null;
      }
      return extensions.includes(name) ? {} : null;
    },
  };
  return {
    loseContext,
    factory: () => ({
      getContext: (type: string, options?: { failIfMajorPerformanceCaveat?: boolean }) => {
        if (type !== 'webgl2') return null;
        if (options?.failIfMajorPerformanceCaveat && slow) return null;
        return gl;
      },
    }),
  };
}

describe('detectCapabilities', () => {
  it('reports missing WebGL 2 with a reason', () => {
    const caps = detectCapabilities(() => ({ getContext: () => null }));
    expect(caps.webgl2).toBe(false);
    expect(caps.problems).toHaveLength(1);
    expect(caps.problems[0]).toMatch(/WebGL 2 is not available/);
  });

  it('treats a throwing getContext as unsupported', () => {
    const caps = detectCapabilities(() => ({
      getContext: () => {
        throw new Error('blocked');
      },
    }));
    expect(caps.webgl2).toBe(false);
  });

  it('collects GPU details and texture compression support', () => {
    const { factory, loseContext } = fakeCanvas({
      renderer: 'ANGLE (NVIDIA GeForce RTX 3060)',
      extensions: [
        'EXT_texture_compression_bptc',
        'WEBGL_compressed_texture_s3tc',
        'EXT_color_buffer_float',
      ],
    });
    const caps = detectCapabilities(factory);
    expect(caps).toMatchObject({
      webgl2: true,
      softwareRendering: false,
      gpu: 'ANGLE (NVIDIA GeForce RTX 3060)',
      maxTextureSize: 16384,
      compressedTextures: { astc: false, etc2: false, bc7: true, s3tc: true },
      floatRenderTargets: true,
      problems: [],
    });
    expect(loseContext).toHaveBeenCalled(); // probe contexts are released
  });

  it('flags software rendering via the performance-caveat probe', () => {
    expect(detectCapabilities(fakeCanvas({ slow: true }).factory).softwareRendering).toBe(true);
  });

  it('flags software rendering by renderer name', () => {
    const caps = detectCapabilities(
      fakeCanvas({ renderer: 'ANGLE (Google, SwiftShader Device)' }).factory,
    );
    expect(caps.webgl2).toBe(true);
    expect(caps.softwareRendering).toBe(true);
  });
});
