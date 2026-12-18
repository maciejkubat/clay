import type { Engine } from '@core/Engine';
import type { DebugFolder } from '@core/debug/DebugRegistry';
import { SystemOrder, type System } from '@core/SystemRegistry';
import { loadTerrainResources, type LoadTerrainOptions } from './loadTerrain';
import { Terrain } from './Terrain';
import { TerrainDebugView } from './TerrainMaterial';

/**
 * Owns the venue terrain: loads it, updates the LOD selection every frame (after cameras
 * have moved), answers height queries and registers the "Terrain" debug folder (T-1.1.9).
 */
export class TerrainSystem implements System<Engine> {
  readonly name = 'terrain';
  readonly order = SystemOrder.Camera + 10;

  private engine: Engine | undefined;
  private _terrain: Terrain | undefined;
  private debugFolder: DebugFolder | undefined;

  get terrain(): Terrain | undefined {
    return this._terrain;
  }

  init(engine: Engine): void {
    this.engine = engine;
  }

  /** Loads a terrain definition (replacing any current terrain) and adds it to the scene. */
  async load(url: string, options: LoadTerrainOptions = {}): Promise<Terrain> {
    const engine = this.requireEngine();
    const resources = await loadTerrainResources(engine.assets, url, {
      anisotropy: Math.min(8, engine.renderer.capabilities.getMaxAnisotropy()),
      ...options,
    });
    this.unload();
    const terrain = new Terrain(resources);
    engine.scene.add(terrain.mesh);
    this._terrain = terrain;
    this.registerDebug(engine, terrain);
    return terrain;
  }

  /** Terrain height at world (x, z), or 0 without terrain (T-1.1.8). */
  getHeightAt(x: number, z: number): number {
    return this._terrain?.data.getHeightAt(x, z) ?? 0;
  }

  update(): void {
    if (this._terrain && this.engine) this._terrain.update(this.engine.rig.activeCamera);
  }

  unload(): void {
    this.debugFolder?.remove();
    this.debugFolder = undefined;
    this._terrain?.dispose();
    this._terrain = undefined;
  }

  dispose(): void {
    this.unload();
  }

  private requireEngine(): Engine {
    if (!this.engine)
      throw new Error('TerrainSystem is not initialized (add it to engine.systems)');
    return this.engine;
  }

  private registerDebug(engine: Engine, terrain: Terrain): void {
    const { material, quadtree } = terrain;
    const p = material.params;
    const sync = () => material.syncParams();
    let lodRange = quadtree.ranges[0]!;

    const view = {
      get mode() {
        return p.debugView;
      },
      set mode(value: TerrainDebugView) {
        p.debugView = value;
        sync();
      },
      get wireframe() {
        return material.wireframe;
      },
      set wireframe(value: boolean) {
        material.wireframe = value;
      },
      get freezeLod() {
        return terrain.freezeLod;
      },
      set freezeLod(value: boolean) {
        terrain.freezeLod = value;
      },
      get lodRange() {
        return lodRange;
      },
      set lodRange(value: number) {
        lodRange = value;
        terrain.setLodZeroRange(value);
      },
      get morphStart() {
        return quadtree.morphStartRatio;
      },
      set morphStart(value: number) {
        terrain.setMorphStartRatio(value);
      },
      get nodes() {
        return terrain.nodeCount;
      },
    };
    const shading = {
      get stochastic() {
        return p.stochastic;
      },
      set stochastic(value: boolean) {
        p.stochastic = value;
        sync();
      },
      get macroScale() {
        return p.macroScale;
      },
      set macroScale(value: number) {
        p.macroScale = value;
        sync();
      },
      get macroStrength() {
        return p.macroStrength;
      },
      set macroStrength(value: number) {
        p.macroStrength = value;
        sync();
      },
      get blendContrast() {
        return p.blendContrast;
      },
      set blendContrast(value: number) {
        p.blendContrast = value;
        sync();
      },
    };

    const folder = engine.debug.folder('Terrain');
    this.debugFolder = folder;
    folder
      .select(view, 'mode', TerrainDebugView, { label: 'view' })
      .boolean(view, 'wireframe')
      .boolean(view, 'freezeLod', { label: 'freeze LOD' })
      .number(view, 'lodRange', { min: 48, max: 256, step: 8, label: 'LOD 0 range (m)' })
      .number(view, 'morphStart', { min: 0.5, max: 0.95, step: 0.05, label: 'morph start' })
      .monitor(view, 'nodes', { label: 'nodes drawn' });

    folder
      .folder('Blending')
      .number(p.rockSlope, 'x', { min: 10, max: 60, step: 1, label: 'rock slope from (°)' })
      .number(p.rockSlope, 'y', { min: 10, max: 70, step: 1, label: 'rock slope to (°)' })
      .number(p.rockHeight, 'x', { min: 0, max: 120, step: 1, label: 'rock height from (m)' })
      .number(p.rockHeight, 'y', { min: 0, max: 140, step: 1, label: 'rock height to (m)' })
      .number(p.dirtSlope, 'x', { min: 0, max: 40, step: 1, label: 'dirt slope from (°)' })
      .number(p.dirtSlope, 'y', { min: 0, max: 50, step: 1, label: 'dirt slope to (°)' })
      .number(shading, 'blendContrast', { min: 0, max: 2, step: 0.05, label: 'height blend' });

    const layers = terrain.resources.definition.layers;
    const tints = folder.folder('Layer tints');
    for (let i = 0; i < p.tints.length; i++) {
      tints.color(p.tints, String(i) as '0', { label: layers[i]?.name ?? String(i) });
    }
    const tiling = folder.folder('Tiling');
    tiling
      .boolean(shading, 'stochastic', { label: 'stochastic tiling' })
      .number(shading, 'macroScale', { min: 20, max: 500, step: 5, label: 'macro scale (m)' })
      .number(shading, 'macroStrength', { min: 0, max: 1, step: 0.05, label: 'macro strength' });
    (['x', 'y', 'z', 'w'] as const).forEach((axis, i) =>
      tiling.number(p.tileSize, axis, {
        min: 0.25,
        max: 20,
        step: 0.05,
        label: `${layers[i]?.name ?? i} tile (m)`,
      }),
    );
  }
}
