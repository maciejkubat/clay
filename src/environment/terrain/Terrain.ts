import {
  BufferAttribute,
  DynamicDrawUsage,
  Frustum,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  Sphere,
  Vector3,
  type Camera,
} from 'three';
import { CdlodQuadtree, type CdlodOptions } from './cdlod';
import type { TerrainResources } from './loadTerrain';
import { TerrainMaterial } from './TerrainMaterial';

/** Quads per node edge. Matches leafSize / heightmap spacing so LOD 0 is 1 vertex per sample. */
export const GRID_DIM = 32;

/** Unit grid (0..1 on x/z) shared by every node; the vertex shader places and displaces it. */
export function createGridGeometry(gridDim: number, maxNodes: number): InstancedBufferGeometry {
  const n = gridDim + 1;
  const positions = new Float32Array(n * n * 3);
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const o = (z * n + x) * 3;
      positions[o] = x / gridDim;
      positions[o + 2] = z / gridDim;
    }
  }
  const indices = new Uint16Array(gridDim * gridDim * 6);
  let k = 0;
  for (let z = 0; z < gridDim; z++) {
    for (let x = 0; x < gridDim; x++) {
      const a = z * n + x;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      // Alternate the diagonal for a more even triangulation
      if ((x + z) % 2 === 0) indices.set([a, c, b, b, c, d], k);
      else indices.set([a, c, d, a, d, b], k);
      k += 6;
    }
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  const nodes = new InstancedBufferAttribute(new Float32Array(maxNodes * 4), 4);
  nodes.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aNode', nodes);
  geometry.instanceCount = 0;
  return geometry;
}

const _projView = new Matrix4();

/**
 * Renderable terrain (T-1.1.2, T-1.1.3): one grid mesh drawn once per selected CDLOD node
 * (instanced), displaced and shaded on the GPU. Call `update(camera)` every frame before
 * rendering. Heights for gameplay come from `data.getHeightAt()`.
 */
export class Terrain {
  readonly mesh: Mesh<InstancedBufferGeometry, TerrainMaterial>;
  readonly quadtree: CdlodQuadtree;
  readonly material: TerrainMaterial;
  readonly resources: TerrainResources;
  /** Keep the current LOD selection (inspect it with the free camera). */
  freezeLod = false;

  private readonly frustum = new Frustum();
  private readonly lodCamera = new Vector3();
  private readonly nodes: InstancedBufferAttribute;

  constructor(resources: TerrainResources, options: CdlodOptions = {}) {
    this.resources = resources;
    const { data, textures } = resources;
    const maxNodes = options.maxNodes ?? 2048;
    this.quadtree = new CdlodQuadtree(data, {
      leafSize: data.spacing * GRID_DIM,
      ...options,
      maxNodes,
    });
    this.material = new TerrainMaterial(textures, {
      size: data.size,
      heightResolution: data.resolution,
      gridDim: GRID_DIM,
    });
    resources.definition.layers.forEach((layer, i) =>
      this.material.params.tileSize.setComponent(i, layer.tileSize),
    );
    this.material.params.macroScale = resources.definition.macro.scale;
    this.material.syncParams();
    this.material.setLodCamera(this.lodCamera);
    this.syncMorphRanges();

    const geometry = createGridGeometry(GRID_DIM, maxNodes);
    // Instances are culled by the quadtree; give three.js bounds that never cull the mesh
    geometry.boundingSphere = new Sphere(
      new Vector3(0, (data.minHeight + data.maxHeight) / 2, 0),
      data.size,
    );
    this.nodes = geometry.getAttribute('aNode') as InstancedBufferAttribute;

    this.mesh = new Mesh(geometry, this.material);
    this.mesh.name = 'Terrain';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = this.material.depthMaterial;
  }

  get data() {
    return this.resources.data;
  }

  /** Number of nodes drawn last frame. */
  get nodeCount(): number {
    return this.mesh.geometry.instanceCount;
  }

  /** Changes LOD distances (and the matching morph ranges). */
  setLodZeroRange(range: number): void {
    this.quadtree.setLodZeroRange(range);
    this.syncMorphRanges();
  }

  setMorphStartRatio(ratio: number): void {
    this.quadtree.morphStartRatio = ratio;
    this.syncMorphRanges();
  }

  /** Selects LOD nodes for `camera` and uploads them. */
  update(camera: Camera): void {
    if (this.freezeLod) return;
    camera.updateMatrixWorld();
    _projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(_projView);
    camera.getWorldPosition(this.lodCamera);

    const selection = this.quadtree.select(this.lodCamera, this.frustum);
    const floats = selection.count * 4;
    (this.nodes.array as Float32Array).set(selection.nodes.subarray(0, floats));
    this.nodes.clearUpdateRanges();
    this.nodes.addUpdateRange(0, floats);
    this.nodes.needsUpdate = true;
    this.mesh.geometry.instanceCount = selection.count;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.resources.dispose();
  }

  private syncMorphRanges(): void {
    const ranges = Array.from({ length: this.quadtree.levels }, (_, i) =>
      this.quadtree.morphRange(i),
    );
    this.material.setMorphRanges(ranges);
  }
}
