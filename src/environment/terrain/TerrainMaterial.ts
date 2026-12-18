import {
  Color,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  Vector2,
  Vector4,
  type DataArrayTexture,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';

export const TerrainDebugView = { Shaded: 0, Lod: 1, LayerWeights: 2, Normals: 3 } as const;
export type TerrainDebugView = (typeof TerrainDebugView)[keyof typeof TerrainDebugView];

export interface TerrainTextures {
  /** R32F heights in metres, NEAREST (filtered manually in the shader). */
  height: Texture;
  /** RGBA8 world-space normals at heightmap resolution. */
  normal: Texture;
  /** RGB8: R = dirt, G = gravel. */
  splat: Texture;
  /** R8 tileable macro variation. */
  macro: Texture;
  /** 4 layers each: grass, dirt, gravel, rock. */
  layerAlbedo: DataArrayTexture;
  layerNormal: DataArrayTexture;
  layerOrm: DataArrayTexture;
}

/** Shader parameters exposed for tuning (T-1.1.9). Angles in degrees, sizes in metres. */
export interface TerrainShadingParams {
  /** Color multiplier per layer (grass, dirt, gravel, rock), e.g. to make grass lusher. */
  tints: [Color, Color, Color, Color];
  rockSlope: Vector2;
  rockHeight: Vector2;
  dirtSlope: Vector2;
  tileSize: Vector4;
  macroScale: number;
  macroStrength: number;
  stochastic: boolean;
  blendContrast: number;
  debugView: TerrainDebugView;
}

const MAX_LODS = 8;

// ---------------------------------------------------------------------------------------------
// GLSL
// ---------------------------------------------------------------------------------------------

const VERTEX_COMMON = /* glsl */ `
uniform sampler2D uHeightMap;
uniform sampler2D uTerrainNormalMap;
uniform float uTerrainSize;
uniform float uHeightRes;
uniform float uGridDim;
uniform vec2 uMorph[${MAX_LODS}];
uniform vec3 uLodCamera;
attribute vec4 aNode; // origin x, origin z, size, lod
varying vec3 vTerrainPos;
flat varying float vTerrainLod; // flat: interpolation can turn 2.0 into 1.9999
varying float vTerrainMorph;

// Bilinear height, identical to TerrainData.getHeightAt
float terrainHeight(vec2 xz) {
  float spacing = uTerrainSize / (uHeightRes - 1.0);
  vec2 g = clamp((xz + 0.5 * uTerrainSize) / spacing, vec2(0.0), vec2(uHeightRes - 1.0));
  vec2 i0f = min(floor(g), vec2(uHeightRes - 2.0));
  vec2 f = g - i0f;
  ivec2 i0 = ivec2(i0f);
  float h00 = texelFetch(uHeightMap, i0, 0).r;
  float h10 = texelFetch(uHeightMap, i0 + ivec2(1, 0), 0).r;
  float h01 = texelFetch(uHeightMap, i0 + ivec2(0, 1), 0).r;
  float h11 = texelFetch(uHeightMap, i0 + ivec2(1, 1), 0).r;
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}

vec3 terrainNormalAt(vec2 xz) {
  float spacing = uTerrainSize / (uHeightRes - 1.0);
  vec2 uv = ((xz + 0.5 * uTerrainSize) / spacing + 0.5) / uHeightRes;
  return normalize(texture(uTerrainNormalMap, uv).xyz * 2.0 - 1.0);
}

// CDLOD: place the grid vertex for this node, morphing towards the coarser grid with distance
void terrainVertex(out vec3 pos, out vec3 nrm, out float morph) {
  vec2 grid = position.xz;
  vec2 origin = aNode.xy;
  float size = aNode.z;
  vec2 xz = origin + grid * size;
  float h = terrainHeight(xz);
  vec2 range = uMorph[int(aNode.w)];
  morph = clamp((distance(uLodCamera, vec3(xz.x, h, xz.y)) - range.x) / (range.y - range.x), 0.0, 1.0);
  grid -= fract(grid * uGridDim * 0.5) * 2.0 / uGridDim * morph;
  xz = origin + grid * size;
  pos = vec3(xz.x, terrainHeight(xz), xz.y);
  nrm = terrainNormalAt(xz);
  vTerrainPos = pos;
  vTerrainLod = aNode.w;
  vTerrainMorph = morph;
}
`;

const FRAGMENT_COMMON = /* glsl */ `
uniform sampler2D uTerrainNormalMap;
uniform sampler2D uSplatMap;
uniform sampler2D uMacroMap;
uniform highp sampler2DArray uLayerAlbedo;
uniform highp sampler2DArray uLayerNormal;
uniform highp sampler2DArray uLayerOrm;
uniform float uTerrainSize;
uniform float uHeightRes;
uniform vec4 uTileSize;
uniform vec3 uTint[4];
uniform vec2 uRockSlope;
uniform vec2 uRockHeight;
uniform vec2 uDirtSlope;
uniform float uMacroScale;
uniform float uMacroStrength;
uniform float uStochastic;
uniform float uBlendContrast;
uniform int uDebugView;
varying vec3 vTerrainPos;
flat varying float vTerrainLod; // flat: interpolation can turn 2.0 into 1.9999
varying float vTerrainMorph;

// One terrain layer: albedo (sRGB-decoded by the texture format), tangent normal, ORM.
// Stochastic tiling (Inigo Quilez, "texture repetition", technique 3): two lookups with
// random offsets picked by a low-frequency noise value, blended by a contrast-aware weight.
void sampleLayer(int index, vec2 xzFlip, out vec4 albedo, out vec3 tn, out vec3 orm) {
  vec2 uv = xzFlip / uTileSize[index];
  float layer = float(index);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  if (uStochastic > 0.5) {
    float k = texture(uMacroMap, xzFlip * (1.0 / 41.0)).r * 8.0;
    float ia = floor(k);
    float f = fract(k);
    vec2 offA = sin(vec2(3.0, 7.0) * ia);
    vec2 offB = sin(vec2(3.0, 7.0) * (ia + 1.0));
    vec4 a1 = textureGrad(uLayerAlbedo, vec3(uv + offA, layer), dx, dy);
    vec4 a2 = textureGrad(uLayerAlbedo, vec3(uv + offB, layer), dx, dy);
    float b = smoothstep(0.2, 0.8, f - 0.1 * dot(a1.rgb - a2.rgb, vec3(1.0)));
    albedo = mix(a1, a2, b);
    tn = mix(
      textureGrad(uLayerNormal, vec3(uv + offA, layer), dx, dy).xyz,
      textureGrad(uLayerNormal, vec3(uv + offB, layer), dx, dy).xyz, b);
    orm = mix(
      textureGrad(uLayerOrm, vec3(uv + offA, layer), dx, dy).xyz,
      textureGrad(uLayerOrm, vec3(uv + offB, layer), dx, dy).xyz, b);
  } else {
    albedo = textureGrad(uLayerAlbedo, vec3(uv, layer), dx, dy);
    tn = textureGrad(uLayerNormal, vec3(uv, layer), dx, dy).xyz;
    orm = textureGrad(uLayerOrm, vec3(uv, layer), dx, dy).xyz;
  }
  tn = tn * 2.0 - 1.0;
}

vec3 lodColor(float lod) {
  vec3 c[6] = vec3[6](vec3(1, 0.2, 0.2), vec3(1, 0.6, 0.1), vec3(1, 1, 0.2),
                      vec3(0.2, 1, 0.3), vec3(0.2, 0.6, 1), vec3(0.7, 0.3, 1));
  return c[int(lod + 0.5) % 6];
}
`;

// Replaces <map_fragment>: computes the blended layer surface used by later chunks
const SURFACE_FRAGMENT = /* glsl */ `
  float tSpacing = uTerrainSize / (uHeightRes - 1.0);
  vec2 tGridUv = ((vTerrainPos.xz + 0.5 * uTerrainSize) / tSpacing + 0.5) / uHeightRes;
  vec3 tN = normalize(texture(uTerrainNormalMap, tGridUv).xyz * 2.0 - 1.0);
  float tSlope = degrees(acos(clamp(tN.y, 0.0, 1.0)));
  float tMacro = texture(uMacroMap, vTerrainPos.xz / uMacroScale).r;
  vec3 tSplat = texture(uSplatMap, (vTerrainPos.xz + 0.5 * uTerrainSize) / uTerrainSize).rgb;

  // Base weights: rock from slope and height (T-1.1.5), dirt/gravel from the splat map
  float tRock = smoothstep(uRockSlope.x, uRockSlope.y, tSlope + (tMacro - 0.5) * 8.0);
  tRock = max(tRock, smoothstep(uRockHeight.x, uRockHeight.y, vTerrainPos.y + (tMacro - 0.5) * 12.0) * 0.85);
  float tDirt = max(tSplat.r, smoothstep(uDirtSlope.x, uDirtSlope.y, tSlope) * 0.7);
  float tGravel = tSplat.g;
  float tRest = 1.0 - tRock;
  vec4 tW = vec4(
    tRest * (1.0 - tGravel) * (1.0 - tDirt),
    tRest * (1.0 - tGravel) * tDirt,
    tRest * tGravel,
    tRock);

  vec2 tXZ = vec2(vTerrainPos.x, -vTerrainPos.z);
  vec4 tA[4];
  vec3 tTn[4];
  vec3 tOrm[4];
  for (int i = 0; i < 4; i++) {
    if (tW[i] > 0.001) {
      sampleLayer(i, tXZ, tA[i], tTn[i], tOrm[i]);
    } else {
      tA[i] = vec4(0.0); tTn[i] = vec3(0.0, 0.0, 1.0); tOrm[i] = vec3(1.0, 1.0, 0.0);
    }
  }

  // Height-based blending, using AO as a height proxy: crisp, natural transitions
  if (uBlendContrast > 0.0) {
    vec4 tH = vec4(tOrm[0].r, tOrm[1].r, tOrm[2].r, tOrm[3].r);
    vec4 tHb = (tW + tH * uBlendContrast) * step(0.001, tW);
    float tMax = max(max(tHb.x, tHb.y), max(tHb.z, tHb.w));
    vec4 tB = max(tHb - (tMax - 0.15), 0.0) * step(0.001, tW);
    tW = tB / max(dot(tB, vec4(1.0)), 1e-4);
  }

  vec3 tAlbedo = vec3(0.0);
  vec3 tTangentN = vec3(0.0);
  vec3 tSurf = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    tAlbedo += tA[i].rgb * uTint[i] * tW[i];
    tTangentN += tTn[i] * tW[i];
    tSurf += tOrm[i] * tW[i];
  }
  // Macro variation (T-1.1.6): large-scale brightness changes break up repetition
  tAlbedo *= mix(1.0, 0.78 + 0.44 * tMacro, uMacroStrength);

  // Detail normal in world space: tangent +X, bitangent -Z (UV v runs north)
  vec3 tT = normalize(vec3(1.0, 0.0, 0.0) - tN * tN.x);
  vec3 tB2 = cross(tN, tT);
  vec3 tWorldN = normalize(tT * tTangentN.x + tB2 * tTangentN.y + tN * max(tTangentN.z, 0.01));

  if (uDebugView == 1) {
    tAlbedo = lodColor(vTerrainLod) * (0.6 + 0.4 * (1.0 - vTerrainMorph));
  } else if (uDebugView == 2) {
    tAlbedo = tW.x * vec3(0.2, 0.7, 0.2) + tW.y * vec3(0.55, 0.35, 0.15) + tW.z * vec3(0.75, 0.75, 0.7) + tW.w * vec3(0.4, 0.4, 0.45);
  } else if (uDebugView == 3) {
    tAlbedo = tWorldN * 0.5 + 0.5;
  }
  diffuseColor.rgb *= tAlbedo;
`;

// ---------------------------------------------------------------------------------------------

/**
 * Terrain material (T-1.1.4–T-1.1.6): MeshStandardMaterial with injected CDLOD vertex
 * displacement and 4-layer splat/slope/height PBR blending, so it uses three.js's standard
 * lighting, fog and tone mapping. `depthMaterial` applies the same displacement for shadows.
 */
export class TerrainMaterial extends MeshStandardMaterial {
  readonly params: TerrainShadingParams;
  readonly depthMaterial: MeshDepthMaterial;
  readonly terrainUniforms: Record<string, { value: unknown }>;

  constructor(
    textures: TerrainTextures,
    options: { size: number; heightResolution: number; gridDim: number },
  ) {
    super({ roughness: 1, metalness: 0 });
    this.name = 'TerrainMaterial';

    this.params = {
      // Linear-space multipliers; the grass source texture is quite yellow (avg sRGB 151,131,89)
      tints: [
        new Color(0.62, 1.0, 0.5),
        new Color(1, 1, 1),
        new Color(1, 1, 1),
        new Color(1, 1, 1),
      ],
      rockSlope: new Vector2(30, 42),
      rockHeight: new Vector2(62, 78),
      dirtSlope: new Vector2(22, 34),
      tileSize: new Vector4(2, 1.3, 3, 6),
      macroScale: 160,
      macroStrength: 0.6,
      stochastic: true,
      blendContrast: 0.6,
      debugView: TerrainDebugView.Shaded,
    };

    const morph = Array.from({ length: MAX_LODS }, () => new Vector2(1e6, 1e6 + 1));
    this.terrainUniforms = {
      uHeightMap: { value: textures.height },
      uTerrainNormalMap: { value: textures.normal },
      uSplatMap: { value: textures.splat },
      uMacroMap: { value: textures.macro },
      uLayerAlbedo: { value: textures.layerAlbedo },
      uLayerNormal: { value: textures.layerNormal },
      uLayerOrm: { value: textures.layerOrm },
      uTerrainSize: { value: options.size },
      uHeightRes: { value: options.heightResolution },
      uGridDim: { value: options.gridDim },
      uMorph: { value: morph },
      uLodCamera: { value: null },
      uTileSize: { value: this.params.tileSize },
      uTint: { value: this.params.tints },
      uRockSlope: { value: this.params.rockSlope },
      uRockHeight: { value: this.params.rockHeight },
      uDirtSlope: { value: this.params.dirtSlope },
      uMacroScale: { value: 0 },
      uMacroStrength: { value: 0 },
      uStochastic: { value: 0 },
      uBlendContrast: { value: 0 },
      uDebugView: { value: 0 },
    };
    this.syncParams();

    this.onBeforeCompile = (shader) => this.inject(shader);
    this.customProgramCacheKey = () => 'clay-terrain-1';

    this.depthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    this.depthMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.terrainUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_COMMON}`)
        .replace(
          '#include <begin_vertex>',
          'vec3 tPos; vec3 tNrm; float tMorph; terrainVertex(tPos, tNrm, tMorph);\nvec3 transformed = tPos;',
        );
    };
    this.depthMaterial.customProgramCacheKey = () => 'clay-terrain-depth-1';
  }

  /** Copies `params` (scalars) into the uniforms; call after changing them. */
  syncParams(): void {
    const u = this.terrainUniforms;
    u.uMacroScale!.value = this.params.macroScale;
    u.uMacroStrength!.value = this.params.macroStrength;
    u.uStochastic!.value = this.params.stochastic ? 1 : 0;
    u.uBlendContrast!.value = this.params.blendContrast;
    u.uDebugView!.value = this.params.debugView;
  }

  /** Morph distances per LOD level (from the quadtree). */
  setMorphRanges(ranges: readonly [number, number][]): void {
    const morph = this.terrainUniforms.uMorph!.value as Vector2[];
    ranges.forEach(([start, end], i) => morph[i]?.set(start, Math.max(end, start + 0.01)));
  }

  setLodCamera(position: unknown): void {
    this.terrainUniforms.uLodCamera!.value = position;
  }

  private inject(shader: WebGLProgramParametersWithUniforms): void {
    Object.assign(shader.uniforms, this.terrainUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_COMMON}`)
      .replace(
        '#include <beginnormal_vertex>',
        'vec3 tPos; vec3 tNrm; float tMorph; terrainVertex(tPos, tNrm, tMorph);\nvec3 objectNormal = tNrm;',
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = tPos;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_COMMON}`)
      .replace('#include <map_fragment>', SURFACE_FRAGMENT)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * tSurf.g;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * tSurf.b;')
      .replace(
        '#include <normal_fragment_maps>',
        'normal = uDebugView == 0 ? normalize((viewMatrix * vec4(tWorldN, 0.0)).xyz) : normalize((viewMatrix * vec4(tN, 0.0)).xyz);',
      )
      .replace(
        '#include <aomap_fragment>',
        'reflectedLight.indirectDiffuse *= mix(1.0, tSurf.r, uDebugView == 0 ? 1.0 : 0.0);',
      );
  }

  override dispose(): void {
    this.depthMaterial.dispose();
    super.dispose();
  }
}
