import {
  Color,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CascadedSun, SHADOW_QUALITY } from './CascadedSun';

function setup(quality: 'off' | 'low' | 'medium' | 'high' = 'high') {
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 16 / 9, 0.05, 5000);
  camera.updateMatrixWorld();
  return { scene, camera, sun: new CascadedSun(scene, camera, quality) };
}

const fakeShader = () =>
  ({
    uniforms: {},
    vertexShader: '',
    fragmentShader: '',
  }) as unknown as WebGLProgramParametersWithUniforms;

describe('CascadedSun', () => {
  it('creates one shadowed light per cascade', () => {
    const { sun } = setup('high');
    expect(sun.lights).toHaveLength(SHADOW_QUALITY.high.splits.length);
    expect(sun.lights.every((l) => l.castShadow)).toBe(true);
  });

  it('uses a single unshadowed light when shadows are off', () => {
    const { sun, scene } = setup('off');
    expect(sun.lights).toHaveLength(1);
    expect(sun.lights[0]!.castShadow).toBe(false);
    expect(scene.getObjectByName('Sun')).toBeDefined();
  });

  it('applies intensity and color to every cascade light', () => {
    const { sun } = setup('medium');
    sun.setIntensity(4.2);
    sun.setColor(new Color(1, 0.9, 0.8));
    for (const light of sun.lights) {
      expect(light.intensity).toBe(4.2);
      expect(light.color.g).toBeCloseTo(0.9);
    }
  });

  it('chains with existing onBeforeCompile hooks and restores them on dispose', () => {
    const { sun } = setup('high');
    const material = new MeshStandardMaterial();
    const original = vi.fn();
    material.onBeforeCompile = original;
    material.defines = { CUSTOM: 1 };

    sun.setupMaterial(material);
    expect(material.defines).toMatchObject({ CUSTOM: 1, USE_CSM: 1, CSM_CASCADES: 4 });
    const shader = fakeShader();
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    expect(original).toHaveBeenCalledOnce(); // the material's own hook still runs
    expect(shader.uniforms).toHaveProperty('CSM_cascades'); // and CSM's

    sun.dispose();
    expect(material.defines).toEqual({ CUSTOM: 1 });
    material.onBeforeCompile(fakeShader(), {} as WebGLRenderer);
    expect(original).toHaveBeenCalledTimes(2);
  });

  it('re-patches materials when the quality (cascade count) changes', () => {
    const { sun } = setup('high');
    const material = new MeshStandardMaterial();
    sun.setupMaterial(material);
    sun.setQuality('low');
    expect(sun.lights).toHaveLength(2);
    expect(material.defines!.CSM_CASCADES).toBe(2);
    sun.setQuality('off');
    expect(material.defines!.USE_CSM).toBeUndefined();
  });

  it('converts biases into each cascade: metres of depth and texels of normal offset', () => {
    const { sun } = setup('high');
    sun.setDirection(new Vector3(-0.5, -0.75, -0.4));
    sun.updateFrustums();
    sun.setBias(0.05, 2);
    for (const light of sun.lights) {
      const cam = light.shadow.camera;
      expect(light.shadow.bias * (cam.far - cam.near)).toBeCloseTo(-0.05, 6);
      const texel = (cam.right - cam.left) / light.shadow.mapSize.width;
      expect(light.shadow.normalBias).toBeCloseTo(texel * 2, 6);
    }
    // Finer cascades get proportionally smaller normal offsets
    const offsets = sun.lights.map((l) => l.shadow.normalBias);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
  });

  it('fits the first high-quality cascade tightly around the camera', () => {
    const { sun } = setup('high');
    sun.updateFrustums();
    const cam = sun.lights[0]!.shadow.camera;
    // ~13.5 m of view depth: tens of metres wide, i.e. ~2 cm texels at 2048²
    expect(cam.right - cam.left).toBeLessThan(60);
  });
});
