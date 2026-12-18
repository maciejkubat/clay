import {
  DoubleSide,
  MeshStandardMaterial,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { WindUniforms } from './WindSystem';

const VERTEX_COMMON = /* glsl */ `
uniform float uWindTime;
uniform vec2 uWindDirection;
uniform float uWindStrength;
uniform float uWindGust;
uniform float uFoliageWindBend;
uniform float uFoliageLeaf;
`;

const FRAGMENT_COMMON = /* glsl */ `
uniform float uWindStrength;
uniform float uFoliageLeaf;
`;

/** Should this glTF material be treated as alpha-cutout foliage? */
export function isFoliageMaterialName(name: string): boolean {
  return /leaf|foliage/i.test(name);
}

/**
 * Clones a glTF tree/foliage material and injects the shared wind sway (trunk + branches +
 * leaves) and a cheap translucency/backlight approximation (T-1.3.8). Leaf materials also
 * get two-sided alpha-to-coverage cutout with a standard alpha-test fallback.
 */
export function createFoliageMaterial(source: Material, wind: WindUniforms): Material {
  const material = source.clone();
  if (!(material instanceof MeshStandardMaterial)) return material;
  const leaf = isFoliageMaterialName(source.name || material.name);
  if (leaf) {
    material.side = DoubleSide;
    material.alphaTest = 0.35;
    material.alphaToCoverage = true;
    material.transparent = false;
    material.depthWrite = true;
  }
  material.shadowSide = DoubleSide;
  const uniforms = {
    ...wind,
    uFoliageWindBend: { value: leaf ? 0.95 : 0.34 },
    uFoliageLeaf: { value: leaf ? 1 : 0 },
  };
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_COMMON}`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 foliageWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          foliageWorld = instanceMatrix * foliageWorld;
        #endif
        foliageWorld = modelMatrix * foliageWorld;
        float foliageHeight = max(transformed.y, 0.0);
        float foliageBend = clamp(foliageHeight / 12.0, 0.0, 1.5);
        foliageBend *= foliageBend;
        float foliagePhase = dot(foliageWorld.xz, vec2(0.11, 0.17)) + uWindTime * 1.25;
        float foliageSway = sin(foliagePhase) * 0.65 + sin(foliagePhase * 1.9 + 0.8) * 0.35;
        float foliageAmp = uWindStrength * (0.35 + 0.65 * uWindGust);
        foliageWorld.xz += uWindDirection * (foliageSway * foliageAmp * foliageBend * uFoliageWindBend);
        float foliageFlutter = sin(uWindTime * 4.7 + dot(foliageWorld.xyz, vec3(1.3, 2.1, 1.7))) *
          0.07 * uFoliageLeaf * foliageAmp * foliageBend;
        foliageWorld.xz += uWindDirection * foliageFlutter;
        foliageWorld.y += cos(foliagePhase * 2.3) * foliageAmp * foliageBend * uFoliageLeaf * 0.04;
        vec4 mvPosition = viewMatrix * foliageWorld;
        gl_Position = projectionMatrix * mvPosition;
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_COMMON}`)
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        vec3 foliageViewDir = normalize(vViewPosition);
        float foliageRim = pow(1.0 - max(dot(normalize(normal), foliageViewDir), 0.0), 1.5);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.55, 0.85, 0.25) *
          0.24 * uFoliageLeaf * (0.35 + 0.65 * uWindStrength) * (0.35 + 0.65 * foliageRim);
        `,
      );
  };
  material.customProgramCacheKey = () => (leaf ? 'clay-foliage-leaf-1' : 'clay-foliage-bark-1');
  material.needsUpdate = true;
  return material;
}
