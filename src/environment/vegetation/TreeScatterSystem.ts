import type { Mesh } from 'three';
import {
  DoubleSide,
  Group,
  InstancedMesh,
  LOD,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Engine } from '@core/Engine';
import { Random } from '@core/Random';
import { SystemOrder, type System } from '@core/SystemRegistry';
import { buildLodInstance } from '@environment/layout/VenueLayout';
import type { TerrainSystem } from '@environment/terrain/TerrainSystem';
import { createFoliageMaterial } from './FoliageMaterial';
import { poissonDisk } from './PoissonScatter';
import { resolveQualityPreset, TREE_QUALITY, type QualityPreset } from './VegetationBudget';
import type { VegetationMask } from './VegetationMask';
import type { WindSystem } from './WindSystem';

interface TreeSpecies {
  id: string;
  glb: string;
  impostor: string;
  /** World height in metres (for billboard sizing / LOD). */
  height: number;
  /** Billboard plane width / height ratio. */
  aspect: number;
  /** Relative scatter frequency. */
  weight: number;
}

const TREE_SPECIES: readonly TreeSpecies[] = [
  {
    id: 'oak',
    glb: 'veg/veg_tree_oak/veg_tree_oak.glb',
    impostor: 'veg/impostors/veg_tree_oak_impostor_BaseColor.webp',
    height: 13.5,
    aspect: 0.5,
    weight: 0.36,
  },
  {
    id: 'birch',
    glb: 'veg/veg_tree_birch/veg_tree_birch.glb',
    impostor: 'veg/impostors/veg_tree_birch_impostor_BaseColor.webp',
    height: 12.4,
    aspect: 0.5,
    weight: 0.2,
  },
  {
    id: 'poplar',
    glb: 'veg/veg_tree_poplar/veg_tree_poplar.glb',
    impostor: 'veg/impostors/veg_tree_poplar_impostor_BaseColor.webp',
    height: 15,
    aspect: 0.5,
    weight: 0.16,
  },
  {
    id: 'pine',
    glb: 'veg/veg_tree_pine/veg_tree_pine.glb',
    impostor: 'veg/impostors/veg_tree_pine_impostor_BaseColor.webp',
    height: 15.4,
    aspect: 0.5,
    weight: 0.28,
  },
];

const BUSH_GLB = 'veg/veg_bush_hawthorn/veg_bush_hawthorn.glb';
/** Trees stay in LOD0/1 longer than structures: the field trees sit 90-250 m away. */
const TREE_LOD_DISTANCES = [0, 45, 110] as const;
const TREE_IMPOSTOR_DISTANCE = 180;

interface RangeTreePlacement {
  species: 'oak' | 'birch' | 'poplar' | 'pine';
  /** Ground x, z in metres. */
  position: [number, number];
  rotation: number;
  scale: number;
}

/**
 * Hand-placed trees close to the range (T-1.3.5 models), behind the firing line and on the
 * west/east flanks. None sit in the trap/skeet shooting lanes or overlap structures/paths.
 */
const RANGE_TREES: readonly RangeTreePlacement[] = [
  { species: 'oak', position: [-18, 58], rotation: 0.4, scale: 0.95 },
  { species: 'birch', position: [24, 61], rotation: 1.2, scale: 1.0 },
  { species: 'pine', position: [-45, 53], rotation: 2.1, scale: 0.9 },
  { species: 'poplar', position: [52, 56], rotation: 0.8, scale: 1.0 },
  { species: 'birch', position: [-66, 30], rotation: 0.2, scale: 0.95 },
  { species: 'oak', position: [-78, 2], rotation: 1.7, scale: 1.1 },
  { species: 'pine', position: [-62, -28], rotation: 2.8, scale: 1.0 },
  { species: 'poplar', position: [-36, 76], rotation: 0.5, scale: 0.95 },
  { species: 'oak', position: [84, 34], rotation: 2.4, scale: 1.05 },
  { species: 'birch', position: [92, -4], rotation: 1.1, scale: 0.95 },
  { species: 'pine', position: [86, -55], rotation: 0.3, scale: 1.0 },
  { species: 'poplar', position: [62, 72], rotation: 1.8, scale: 0.95 },
  { species: 'oak', position: [-85, -48], rotation: 2.0, scale: 1.0 },
  // West flank trees are visible from the default stand while staying out of the trap lane.
  { species: 'birch', position: [-38, 12], rotation: 0.9, scale: 0.9 },
  { species: 'oak', position: [-58, 22], rotation: 2.7, scale: 0.95 },
];

interface LoadedSpecies extends TreeSpecies {
  gltf: GLTF;
  impostorTexture: Texture;
  spriteMaterial: SpriteMaterial;
  billboardMaterial: MeshBasicMaterial;
}

function createBillboardMaterial(map: Texture): MeshBasicMaterial {
  const material = new MeshBasicMaterial({
    map,
    alphaTest: 0.35,
    alphaToCoverage: true,
    transparent: false,
    side: DoubleSide,
    fog: true,
  });
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      /* glsl */ `
      vec4 mvPosition = vec4(0.0, 0.0, 0.0, 1.0);
      #ifdef USE_INSTANCING
        vec4 instancePos = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 instanceScale = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        mvPosition = modelViewMatrix * instancePos;
        mvPosition.xy += position.xy * instanceScale;
      #else
        mvPosition = modelViewMatrix * vec4(position, 1.0);
      #endif
      gl_Position = projectionMatrix * mvPosition;
      `,
    );
  };
  material.customProgramCacheKey = () => 'clay-tree-billboard-1';
  return material;
}

function createSpriteMaterial(map: Texture): SpriteMaterial {
  return new SpriteMaterial({
    map,
    alphaTest: 0.35,
    alphaToCoverage: true,
    transparent: false,
    fog: true,
  });
}

/**
 * Scatters near trees (LOD0–LOD2 + billboard impostor), far billboard impostors and bushes
 * (T-1.3.6–T-1.3.8) using Poisson-disk sampling driven by the vegetation mask. Near trees
 * use GLB meshes from Blender with shared geometry/materials, wind-animated foliage and
 * alpha-to-coverage cutout.
 */
export class TreeScatterSystem implements System<Engine> {
  readonly name = 'tree-scatter';
  readonly order = SystemOrder.Camera + 6;

  private engine: Engine | undefined;
  private wind: WindSystem | undefined;
  private terrain: TerrainSystem | undefined;
  private mask: VegetationMask | undefined;
  private root: Group | undefined;
  private planeGeometry: PlaneGeometry | undefined;
  private readonly species: LoadedSpecies[] = [];
  private bushGltf: GLTF | undefined;
  private quality: QualityPreset = 'high';
  private loaded = false;
  private nearCount = 0;
  private rangeCount = 0;
  private farCount = 0;
  private bushCount = 0;
  private readonly debugInfo = {
    preset: 'high',
    range: 0,
    near: 0,
    far: 0,
    bushes: 0,
    total: 0,
  };
  private readonly tempMatrix = new Matrix4();
  private readonly tempPosition = new Vector3();
  private readonly tempQuaternion = new Quaternion();
  private readonly tempScale = new Vector3(1, 1, 1);
  private readonly unsubscribe: (() => void)[] = [];

  get nearTrees(): number {
    return this.nearCount;
  }

  get farBillboards(): number {
    return this.farCount;
  }

  get bushes(): number {
    return this.bushCount;
  }

  get object(): Group | undefined {
    return this.root;
  }

  init(engine: Engine): void {
    this.engine = engine;
    this.wind = engine.systems.require<WindSystem>('wind');
    this.root = new Group();
    this.root.name = 'Vegetation';
    engine.scene.add(this.root);
    this.planeGeometry = new PlaneGeometry(1, 1);
    this.quality = resolveQualityPreset(engine.settings.current.graphics.preset);
    this.unsubscribe.push(
      engine.settings.select(
        (s) => s.graphics.preset,
        (preset) => this.setQuality(resolveQualityPreset(preset)),
      ),
    );
    engine.debug
      .folder('Trees')
      .monitor(this.debugInfo, 'preset')
      .monitor(this.debugInfo, 'range', { label: 'range trees' })
      .monitor(this.debugInfo, 'near', { label: 'near trees' })
      .monitor(this.debugInfo, 'far', { label: 'far billboards' })
      .monitor(this.debugInfo, 'bushes')
      .monitor(this.debugInfo, 'total', { label: 'total' });
  }

  async load(terrain: TerrainSystem, mask: VegetationMask): Promise<void> {
    if (!this.engine || !this.wind) return;
    this.terrain = terrain;
    this.mask = mask;
    const assets = this.engine.assets;
    const species = await Promise.all(
      TREE_SPECIES.map(async (config) => {
        const [gltf, impostorTexture] = await Promise.all([
          assets.loadGLTF(config.glb),
          assets.loadTexture(config.impostor),
        ]);
        this.patchSceneMaterials(gltf.scene);
        return {
          ...config,
          gltf,
          impostorTexture,
          spriteMaterial: createSpriteMaterial(impostorTexture),
          billboardMaterial: createBillboardMaterial(impostorTexture),
        } satisfies LoadedSpecies;
      }),
    );
    this.species.push(...species);
    const bushGltf = await assets.loadGLTF(BUSH_GLB);
    this.patchSceneMaterials(bushGltf.scene);
    this.bushGltf = bushGltf;
    this.loaded = true;
    this.rebuildScatter();
  }

  update(): void {
    this.debugInfo.preset = this.quality;
    this.debugInfo.range = this.rangeCount;
    this.debugInfo.near = this.nearCount;
    this.debugInfo.far = this.farCount;
    this.debugInfo.bushes = this.bushCount;
    this.debugInfo.total = this.nearCount + this.farCount + this.bushCount;
  }

  /** Number of hand-placed trees close to the range (validated landmarks). */
  get rangeTrees(): number {
    return this.rangeCount;
  }

  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    this.clearScatter();
    this.root?.removeFromParent();
    this.root = undefined;
    this.planeGeometry?.dispose();
    this.planeGeometry = undefined;
    for (const s of this.species) {
      s.spriteMaterial.dispose();
      s.billboardMaterial.dispose();
      s.impostorTexture.dispose();
    }
    this.species.length = 0;
    this.engine = undefined;
    this.terrain = undefined;
    this.mask = undefined;
    this.loaded = false;
  }

  private setQuality(quality: QualityPreset): void {
    if (quality === this.quality) return;
    this.quality = quality;
    if (this.loaded) this.rebuildScatter();
  }

  private patchSceneMaterials(scene: Group): void {
    const wind = this.wind;
    if (!wind) return;
    const patched = new Map<Material, Material>();
    scene.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const convert = (material: Material) => {
        let replacement = patched.get(material);
        if (!replacement) {
          replacement = createFoliageMaterial(material, wind.uniforms);
          patched.set(material, replacement);
        }
        return replacement;
      };
      if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(convert);
      else mesh.material = convert(mesh.material);
    });
  }

  private clearScatter(): void {
    if (!this.root) return;
    for (const child of [...this.root.children]) {
      child.removeFromParent();
      child.traverse((object) => {
        const mesh = object as InstancedMesh;
        if (mesh.isInstancedMesh) mesh.dispose();
      });
    }
    this.nearCount = 0;
    this.rangeCount = 0;
    this.farCount = 0;
    this.bushCount = 0;
  }

  private pickSpecies(rng: Random): LoadedSpecies {
    let r = rng.next();
    for (const species of this.species) {
      r -= species.weight;
      if (r <= 0) return species;
    }
    return this.species[this.species.length - 1]!;
  }

  private rebuildScatter(): void {
    if (
      !this.engine ||
      !this.terrain ||
      !this.mask ||
      !this.root ||
      this.species.length === 0 ||
      !this.bushGltf
    ) {
      return;
    }
    this.clearScatter();
    const terrain = this.terrain;
    const mask = this.mask;
    const budget = TREE_QUALITY[this.quality];
    const rng = new Random(0x7ee5cafe);

    // --- Hand-placed range trees: close landmarks behind the line and on the flanks
    for (const placement of RANGE_TREES) {
      const species = this.species.find((entry) => entry.id === placement.species);
      if (!species) continue;
      const lod = this.createTreeInstance(species);
      const [x, z] = placement.position;
      lod.position.set(x, terrain.getHeightAt(x, z), z);
      lod.rotation.y = placement.rotation;
      lod.scale.setScalar(placement.scale);
      this.root.add(lod);
      this.nearCount++;
      this.rangeCount++;
    }

    // --- Near trees: real GLB LODs around the shooting ground ring
    const nearCandidates = poissonDisk({
      minX: -250,
      maxX: 250,
      minZ: -250,
      maxZ: 250,
      minDistance: 20,
      accept: (x, z) => mask.sample(x, z, 'tree') > 0.35 && Math.hypot(x, z * 1.15) > 86,
      maxPoints: budget.nearTrees * 5,
      rng,
    });
    const nearPoints = rng.shuffle(nearCandidates).slice(0, budget.nearTrees);
    const nearPositions = new Map<number, { x: number; z: number }[]>();
    for (const point of nearPoints) {
      const species = this.pickSpecies(rng);
      const scale = 0.82 + rng.next() * 0.45;
      const rotation = rng.next() * Math.PI * 2;
      const lod = this.createTreeInstance(species);
      const y = terrain.getHeightAt(point.x, point.z);
      lod.position.set(point.x, y, point.z);
      lod.rotation.y = rotation;
      lod.scale.setScalar(scale);
      this.root.add(lod);
      this.nearCount++;
      const key = this.species.indexOf(species);
      const list = nearPositions.get(key) ?? [];
      list.push(point);
      nearPositions.set(key, list);
    }

    // --- Far billboards: instanced camera-facing quads grouped by species
    const farCandidates = poissonDisk({
      minX: -430,
      maxX: 430,
      minZ: -430,
      maxZ: 430,
      minDistance: 18,
      accept: (x, z) => {
        // Far billboard ring sits beyond the near tree belt so it never shows a flat
        // billboard close to the shooting ground.
        if (Math.hypot(x, z * 1.1) < 235) return false;
        if (mask.sample(x, z, 'tree') < 0.32) return false;
        for (const sp of nearPositions.values()) {
          for (const p of sp) if (Math.hypot(p.x - x, p.z - z) < 9) return false;
        }
        return true;
      },
      maxPoints: budget.farTrees * 2,
      rng,
    });
    const farPoints = rng.shuffle(farCandidates).slice(0, budget.farTrees);
    const farGroups = new Map<number, { x: number; z: number; scale: number }[]>();
    for (const point of farPoints) {
      const species = this.pickSpecies(rng);
      const key = this.species.indexOf(species);
      const list = farGroups.get(key) ?? [];
      list.push({ ...point, scale: 0.8 + rng.next() * 0.5 });
      farGroups.set(key, list);
    }
    for (const [key, list] of farGroups) {
      const species = this.species[key]!;
      if (list.length === 0 || !this.planeGeometry) continue;
      const mesh = new InstancedMesh(this.planeGeometry, species.billboardMaterial, list.length);
      mesh.name = `Billboard_${species.id}`;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      for (let i = 0; i < list.length; i++) {
        const p = list[i]!;
        const height = species.height * p.scale;
        const width = height * species.aspect;
        this.tempPosition.set(p.x, terrain.getHeightAt(p.x, p.z) + height * 0.5, p.z);
        this.tempScale.set(width, height, 1);
        this.tempMatrix.compose(this.tempPosition, this.tempQuaternion, this.tempScale);
        mesh.setMatrixAt(i, this.tempMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.root.add(mesh);
      this.farCount += list.length;
    }

    // --- Bushes around the field perimeter
    const bushCandidates = poissonDisk({
      minX: -170,
      maxX: 170,
      minZ: -170,
      maxZ: 170,
      minDistance: 12,
      accept: (x, z) => mask.sample(x, z, 'bush') > 0.35,
      maxPoints: budget.bushes * 3,
      rng,
    });
    const bushPoints = rng.shuffle(bushCandidates).slice(0, budget.bushes);
    for (const point of bushPoints) {
      const clone = cloneSkinned(this.bushGltf.scene);
      const lod = buildLodInstance(clone);
      const scale = 0.85 + rng.next() * 0.45;
      lod.position.set(point.x, terrain.getHeightAt(point.x, point.z), point.z);
      lod.rotation.y = rng.next() * Math.PI * 2;
      lod.scale.setScalar(scale);
      lod.traverse((object) => {
        if ((object as Mesh).isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      this.root.add(lod);
      this.bushCount++;
    }
  }

  private createTreeInstance(species: LoadedSpecies): Object3D {
    const clone = cloneSkinned(species.gltf.scene);
    const lod = buildLodInstance(clone, TREE_LOD_DISTANCES);
    if (lod instanceof LOD) {
      lod.levels.forEach((level) => {
        level.object.traverse((object) => {
          if ((object as Mesh).isMesh) {
            // Every LOD level casts: at range distance the visible trees are LOD1/LOD2.
            object.castShadow = true;
            object.receiveShadow = true;
          }
        });
      });
      const sprite = new Sprite(species.spriteMaterial);
      sprite.name = `${species.id}_impostor`;
      sprite.center.set(0.5, 0.5);
      sprite.position.set(0, species.height * 0.5, 0);
      sprite.scale.set(species.height * species.aspect, species.height, 1);
      lod.addLevel(sprite, TREE_IMPOSTOR_DISTANCE);
    }
    return lod;
  }
}
