import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Quaternion,
  RGBADepthPacking,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Engine } from '@core/Engine';
import { SystemOrder, type System } from '@core/SystemRegistry';
import type { TerrainSystem } from '@environment/terrain/TerrainSystem';
import {
  GRASS_QUALITY,
  resolveQualityPreset,
  type GrassBudget,
  type QualityPreset,
} from './VegetationBudget';
import type { VegetationMask } from './VegetationMask';
import type { WindSystem, WindUniforms } from './WindSystem';

/** Size of one grass chunk in metres. */
export const GRASS_CHUNK_SIZE = 16;

const VERTEX_COMMON = /* glsl */ `
uniform float uWindTime;
uniform vec2 uWindDirection;
uniform float uWindStrength;
uniform float uWindGust;
varying float vGrassHeight;
varying float vGrassTint;
`;

const FRAGMENT_COMMON = /* glsl */ `
uniform float uGrassFadeStart;
uniform float uGrassFadeEnd;
uniform float uWindStrength;
varying float vGrassHeight;
varying float vGrassTint;
`;

/** Lit grass blade material (T-1.3.2, T-1.3.4): wind sway, fake translucency, dithered fade. */
export class GrassMaterial extends MeshStandardMaterial {
  private readonly wind: WindUniforms;
  private readonly fadeUniforms = {
    uGrassFadeStart: { value: 24 },
    uGrassFadeEnd: { value: 31 },
  };

  constructor(wind: WindUniforms) {
    super({
      color: new Color(0x4d732a),
      roughness: 0.92,
      metalness: 0,
      side: DoubleSide,
    });
    this.name = 'GrassMaterial';
    this.wind = wind;
    this.onBeforeCompile = (shader) => this.inject(shader);
    this.customProgramCacheKey = () => 'clay-grass-1';
  }

  setFade(start: number, end: number): void {
    this.fadeUniforms.uGrassFadeStart.value = start;
    this.fadeUniforms.uGrassFadeEnd.value = end;
  }

  private inject(shader: WebGLProgramParametersWithUniforms): void {
    Object.assign(shader.uniforms, this.wind, this.fadeUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_COMMON}`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 grassWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          grassWorld = instanceMatrix * grassWorld;
        #endif
        grassWorld = modelMatrix * grassWorld;
        float grassHeight = clamp(position.y, 0.0, 1.0);
        float grassPhase = dot(grassWorld.xz, vec2(0.37, 0.23)) + uWindTime * (1.2 + uWindStrength * 0.8);
        float grassSway = sin(grassPhase) * 0.65 + sin(grassPhase * 1.73 + 1.2) * 0.35;
        float grassBend = grassHeight * grassHeight;
        float grassAmp = uWindStrength * (0.55 + 0.45 * uWindGust);
        grassWorld.xz += uWindDirection * (grassSway * grassAmp * grassBend * 0.45);
        grassWorld.xz += vec2(-uWindDirection.y, uWindDirection.x) * (sin(grassPhase * 2.1 + 0.7) * grassAmp * grassBend * 0.08);
        vGrassHeight = grassHeight;
        vGrassTint = fract(sin(dot(grassWorld.xz, vec2(12.9898, 78.233))) * 43758.5453);
        vec4 mvPosition = viewMatrix * grassWorld;
        gl_Position = projectionMatrix * mvPosition;
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_COMMON}`)
      .replace(
        '#include <clipping_planes_fragment>',
        /* glsl */ `
        #include <clipping_planes_fragment>
        float grassDist = length(vViewPosition);
        float grassFade = 1.0 - smoothstep(uGrassFadeStart, uGrassFadeEnd, grassDist);
        if (grassFade < 0.999) {
          float grassIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (grassIgn > grassFade) discard;
        }
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float grassH = clamp(vGrassHeight, 0.0, 1.0);
        diffuseColor.rgb *= mix(0.55, 1.08, grassH) * mix(vec3(0.9, 1.0, 0.9), vec3(1.04, 1.02, 0.86), vGrassTint);
        `,
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        vec3 grassViewDir = normalize(vViewPosition);
        float grassRim = 1.0 - abs(dot(normalize(normal), grassViewDir));
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.55, 0.8, 0.25) *
          (0.18 + 0.32 * uWindStrength) * grassRim * (0.3 + 0.7 * clamp(vGrassHeight, 0.0, 1.0));
        `,
      );
  }
}

function createBladeGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.18, 1, 0, 0.18, 1, 0], 3),
  );
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  geometry.setAttribute(
    'normal',
    new Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  return geometry;
}

function hashCell(cellX: number, cellZ: number, seed: number): number {
  let h = Math.imul(cellX, 374761393) ^ Math.imul(cellZ, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    let t = (state = (state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

interface GrassChunk {
  mesh: InstancedMesh;
  cellX: number;
  cellZ: number;
  count: number;
  maxInstances: number;
}

/**
 * Instanced grass around the camera (T-1.3.1–T-1.3.4): a pool of 16 m chunks follows the
 * camera in a 5×5 grid, each drawn with one InstancedMesh. Blade positions come from a
 * seeded hash of the world cell, filtered by the vegetation mask (paths/stands excluded),
 * and fade out with distance via shader dithering.
 */
export class GrassSystem implements System<Engine> {
  readonly name = 'grass';
  readonly order = SystemOrder.Camera + 5;

  private engine: Engine | undefined;
  private wind: WindSystem | undefined;
  private terrain: TerrainSystem | undefined;
  private mask: VegetationMask | undefined;
  private material: GrassMaterial | undefined;
  private depthMaterial: MeshDepthMaterial | undefined;
  private geometry: BufferGeometry | undefined;
  private root: Group | undefined;
  private chunks: GrassChunk[] = [];
  private quality: QualityPreset = 'high';
  private maxPerChunk = 0;
  private activeBlades = 0;
  private readonly debugInfo = { preset: 'high', blades: 0, chunks: 0, triangles: 0 };
  private readonly tempPosition = new Vector3();
  private readonly tempMatrix = new Matrix4();
  private readonly tempPositionLocal = new Vector3();
  private readonly tempScale = new Vector3();
  private readonly tempQuaternion = new Quaternion();
  private readonly yAxis = new Vector3(0, 1, 0);
  private readonly unsubscribe: (() => void)[] = [];

  /** Active grass instance count (blades) currently submitted. */
  get bladeCount(): number {
    return this.activeBlades;
  }

  /** Current chunk pool root, for tests/debugging. */
  get object(): Group | undefined {
    return this.root;
  }

  init(engine: Engine): void {
    this.engine = engine;
    this.wind = engine.systems.require<WindSystem>('wind');
    this.material = new GrassMaterial(this.wind.uniforms);
    // Shadow-map depth material with the same wind bend, so grass shadows sway with the blades.
    this.depthMaterial = new MeshDepthMaterial({
      depthPacking: RGBADepthPacking,
      side: DoubleSide,
    });
    const windUniforms = this.wind.uniforms;
    this.depthMaterial.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, windUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_COMMON}`)
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
          vec4 grassWorld = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            grassWorld = instanceMatrix * grassWorld;
          #endif
          grassWorld = modelMatrix * grassWorld;
          float grassHeight = clamp(position.y, 0.0, 1.0);
          float grassPhase = dot(grassWorld.xz, vec2(0.37, 0.23)) + uWindTime * (1.2 + uWindStrength * 0.8);
          float grassSway = sin(grassPhase) * 0.65 + sin(grassPhase * 1.73 + 1.2) * 0.35;
          float grassBend = grassHeight * grassHeight;
          float grassAmp = uWindStrength * (0.55 + 0.45 * uWindGust);
          grassWorld.xz += uWindDirection * (grassSway * grassAmp * grassBend * 0.45);
          grassWorld.xz += vec2(-uWindDirection.y, uWindDirection.x) * (sin(grassPhase * 2.1 + 0.7) * grassAmp * grassBend * 0.08);
          vec4 mvPosition = viewMatrix * grassWorld;
          gl_Position = projectionMatrix * mvPosition;
          `,
        );
    };
    this.depthMaterial.customProgramCacheKey = () => 'clay-grass-depth-1';
    this.geometry = createBladeGeometry();
    this.root = new Group();
    this.root.name = 'Grass';
    engine.scene.add(this.root);
    this.quality = resolveQualityPreset(engine.settings.current.graphics.preset);
    this.maxPerChunk = this.perChunkBudget(this.quality);
    this.material.setFade(
      GRASS_QUALITY[this.quality].fadeStart,
      GRASS_QUALITY[this.quality].fadeEnd,
    );
    this.createPool();
    this.unsubscribe.push(
      engine.settings.select(
        (s) => s.graphics.preset,
        (preset) => this.setQuality(resolveQualityPreset(preset)),
      ),
    );
    engine.debug
      .folder('Grass')
      .monitor(this.debugInfo, 'preset')
      .monitor(this.debugInfo, 'blades', { label: 'active blades' })
      .monitor(this.debugInfo, 'chunks')
      .monitor(this.debugInfo, 'triangles');
  }

  /** Loads the vegetation mask and binds the terrain; called after the terrain is ready. */
  load(terrain: TerrainSystem, mask: VegetationMask): void {
    this.terrain = terrain;
    this.mask = mask;
    this.refreshChunks(true);
  }

  update(): void {
    if (!this.engine || !this.material || !this.root) return;
    this.refreshChunks(false);
    this.debugInfo.preset = this.quality;
    this.debugInfo.blades = this.activeBlades;
    this.debugInfo.chunks = this.chunks.length;
    this.debugInfo.triangles = this.activeBlades * 2;
  }

  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    this.clearPool();
    this.root?.removeFromParent();
    this.root = undefined;
    this.geometry?.dispose();
    this.geometry = undefined;
    this.material?.dispose();
    this.material = undefined;
    this.depthMaterial?.dispose();
    this.depthMaterial = undefined;
    this.engine = undefined;
    this.terrain = undefined;
    this.mask = undefined;
  }

  private perChunkBudget(quality: QualityPreset): number {
    const budget: GrassBudget = GRASS_QUALITY[quality];
    const cells = (2 * budget.chunkRadius + 1) ** 2;
    return Math.ceil(budget.blades / cells);
  }

  private cellRadius(): number {
    return GRASS_QUALITY[this.quality].chunkRadius;
  }

  private createPool(): void {
    if (!this.root || !this.geometry || !this.material) return;
    this.clearPool();
    const radius = this.cellRadius();
    const cells = (2 * radius + 1) ** 2;
    const geometry = this.geometry;
    const material = this.material;
    for (let i = 0; i < cells; i++) {
      const mesh = new InstancedMesh(geometry, material, this.maxPerChunk);
      mesh.name = `GrassChunk${i}`;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (this.depthMaterial) mesh.customDepthMaterial = this.depthMaterial;
      mesh.count = 0;
      const chunk: GrassChunk = {
        mesh,
        cellX: Number.NaN,
        cellZ: Number.NaN,
        count: 0,
        maxInstances: this.maxPerChunk,
      };
      this.chunks.push(chunk);
      this.root.add(mesh);
    }
    this.activeBlades = 0;
  }

  private clearPool(): void {
    for (const chunk of this.chunks) {
      chunk.mesh.removeFromParent();
      chunk.mesh.dispose();
    }
    this.chunks = [];
    this.activeBlades = 0;
  }

  private setQuality(quality: QualityPreset): void {
    if (quality === this.quality && this.chunks.length > 0) return;
    this.quality = quality;
    const budget = GRASS_QUALITY[quality];
    this.material?.setFade(budget.fadeStart, budget.fadeEnd);
    this.maxPerChunk = this.perChunkBudget(quality);
    this.createPool();
    this.refreshChunks(true);
  }

  private refreshChunks(force: boolean): void {
    if (
      !this.engine ||
      !this.terrain ||
      !this.mask ||
      !this.root ||
      !this.material ||
      this.chunks.length === 0
    ) {
      return;
    }
    this.engine.rig.activeCamera.getWorldPosition(this.tempPosition);
    const centerX = Math.floor(this.tempPosition.x / GRASS_CHUNK_SIZE);
    const centerZ = Math.floor(this.tempPosition.z / GRASS_CHUNK_SIZE);
    const radius = this.cellRadius();
    let slot = 0;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cellX = centerX + dx;
        const cellZ = centerZ + dz;
        const chunk = this.chunks[slot++]!;
        if (!force && chunk.cellX === cellX && chunk.cellZ === cellZ) continue;
        this.rebuildChunk(chunk, cellX, cellZ);
      }
    }
  }

  private rebuildChunk(chunk: GrassChunk, cellX: number, cellZ: number): void {
    const terrain = this.terrain!;
    const mask = this.mask!;
    const originX = cellX * GRASS_CHUNK_SIZE;
    const originZ = cellZ * GRASS_CHUNK_SIZE;
    chunk.mesh.position.set(originX, 0, originZ);
    chunk.cellX = cellX;
    chunk.cellZ = cellZ;
    const previous = chunk.count;
    const rand = mulberry32(hashCell(cellX, cellZ, 0x51a55));
    let accepted = 0;
    const maxAttempts = chunk.maxInstances * 4;
    for (let attempt = 0; attempt < maxAttempts && accepted < chunk.maxInstances; attempt++) {
      const lx = rand() * GRASS_CHUNK_SIZE;
      const lz = rand() * GRASS_CHUNK_SIZE;
      const wx = originX + lx;
      const wz = originZ + lz;
      const density = mask.sample(wx, wz, 'grass');
      if (density <= 0.02) continue;
      if (rand() > density) continue;
      const height = terrain.getHeightAt(wx, wz);
      const bladeHeight = 0.12 + rand() * 0.22;
      const bladeWidth = 0.016 + rand() * 0.02;
      const yaw = rand() * Math.PI * 2;
      this.tempPositionLocal.set(lx, height - 0.015, lz);
      this.tempScale.set(bladeWidth, bladeHeight, 1);
      this.tempQuaternion.setFromAxisAngle(this.yAxis, yaw);
      this.tempMatrix.compose(this.tempPositionLocal, this.tempQuaternion, this.tempScale);
      chunk.mesh.setMatrixAt(accepted, this.tempMatrix);
      accepted++;
    }
    chunk.count = accepted;
    chunk.mesh.count = accepted;
    chunk.mesh.instanceMatrix.needsUpdate = true;
    this.activeBlades += accepted - previous;
  }
}
