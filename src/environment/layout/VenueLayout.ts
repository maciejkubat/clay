import { Group, LOD, MathUtils, type Mesh, type Object3D } from 'three';
import type { Engine } from '@core/Engine';
import { SystemOrder, type System } from '@core/SystemRegistry';
import type { TerrainSystem } from '@environment/terrain/TerrainSystem';

export type LayoutPropValue = string | number | boolean;

export interface LayoutItem {
  /** GLB path relative to the asset root, e.g. `struct/struct_trap_house/struct_trap_house.glb`. */
  asset: string;
  /** Ground position [x, z] in metres. The y coordinate comes from the terrain height query. */
  position: [number, number];
  /** Rotation around the up axis in degrees. */
  rotationY?: number;
  /** Uniform scale or [x, y, z] scale factors. */
  scale?: number | [number, number, number];
  /** Metres above the terrain height (default 0). */
  yOffset?: number;
  /** Gameplay metadata copied to `object.userData` (e.g. station numbers, marker ids). */
  props?: Record<string, LayoutPropValue>;
}

export interface VenueLayout {
  id: string;
  version: number;
  items: LayoutItem[];
}

export class LayoutError extends Error {
  readonly issues: string[];

  constructor(source: string, issues: string[]) {
    super(`Invalid venue layout ${source}:\n  - ${issues.join('\n  - ')}`);
    this.name = 'LayoutError';
    this.issues = issues;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Validates raw layout JSON and returns a typed layout. Reports all problems at once. */
export function parseLayout(data: unknown, source = '(layout)'): VenueLayout {
  const issues: string[] = [];
  if (!isRecord(data)) throw new LayoutError(source, ['root must be an object']);

  if (typeof data.id !== 'string' || data.id === '') issues.push('"id" must be a non-empty string');
  if (!Number.isInteger(data.version)) issues.push('"version" must be an integer');
  if (!Array.isArray(data.items)) {
    issues.push('"items" must be an array');
  }

  const items: LayoutItem[] = [];
  if (Array.isArray(data.items)) {
    data.items.forEach((raw: unknown, i: number) => {
      const at = `items[${i}]`;
      if (!isRecord(raw)) {
        issues.push(`${at} must be an object`);
        return;
      }
      const before = issues.length;
      if (typeof raw.asset !== 'string' || raw.asset === '') {
        issues.push(`${at}.asset must be a non-empty string`);
      }
      const pos = raw.position;
      if (
        !Array.isArray(pos) ||
        pos.length !== 2 ||
        !isFiniteNumber(pos[0]) ||
        !isFiniteNumber(pos[1])
      ) {
        issues.push(`${at}.position must be [x, z] numbers`);
      }
      if (raw.rotationY !== undefined && !isFiniteNumber(raw.rotationY)) {
        issues.push(`${at}.rotationY must be a number`);
      }
      if (raw.yOffset !== undefined && !isFiniteNumber(raw.yOffset)) {
        issues.push(`${at}.yOffset must be a number`);
      }
      if (raw.scale !== undefined) {
        const scale = raw.scale;
        const validUniform = isFiniteNumber(scale) && scale > 0;
        const validVector =
          Array.isArray(scale) &&
          scale.length === 3 &&
          scale.every((v) => isFiniteNumber(v) && v > 0);
        if (!validUniform && !validVector) {
          issues.push(`${at}.scale must be a positive number or [x, y, z]`);
        }
      }
      if (raw.props !== undefined) {
        if (!isRecord(raw.props)) {
          issues.push(`${at}.props must be an object`);
        } else {
          for (const [key, value] of Object.entries(raw.props)) {
            if (
              typeof value !== 'string' &&
              typeof value !== 'number' &&
              typeof value !== 'boolean'
            ) {
              issues.push(`${at}.props.${key} must be a string, number or boolean`);
            }
          }
        }
      }
      if (issues.length === before) items.push(raw as unknown as LayoutItem);
    });
  }

  if (issues.length > 0) throw new LayoutError(source, issues);
  return { id: data.id as string, version: data.version as number, items };
}

/** Default LOD switch distances in metres (matches docs/asset-guidelines.md §6). */
export const DEFAULT_LOD_DISTANCES = [0, 30, 80] as const;
const LOD_SUFFIX = /_LOD(\d+)$/;

/**
 * Converts a cloned glTF scene containing `<asset>_LOD0..n` meshes into a `THREE.LOD`
 * object (same pivot/bounds, thresholds from `distances`). Assets without LOD meshes are
 * returned unchanged.
 */
export function buildLodInstance(
  source: Object3D,
  distances: readonly number[] = DEFAULT_LOD_DISTANCES,
): Object3D {
  source.updateMatrixWorld(true);
  const levels: { mesh: Object3D; level: number }[] = [];
  source.traverse((object) => {
    const match = LOD_SUFFIX.exec(object.name);
    if (!match) return;
    // A multi-material glTF mesh can be a Group named `_LOD<n>`: keep the outermost
    // matching object (skip children that are already inside a matching LOD node).
    let parent = object.parent;
    let nested = false;
    while (parent) {
      if (LOD_SUFFIX.test(parent.name)) {
        nested = true;
        break;
      }
      parent = parent.parent;
    }
    if (!nested) levels.push({ mesh: object, level: Number(match[1]) });
  });
  if (levels.length === 0) return source;

  levels.sort((a, b) => a.level - b.level);
  const lod = new LOD();
  const root = levels[0]?.mesh.parent;
  if (root) {
    lod.name = root.name;
    lod.userData = { ...root.userData };
  }
  for (const { mesh, level } of levels) {
    mesh.removeFromParent();
    lod.addLevel(mesh, distances[level] ?? level * 40);
  }
  return lod;
}

/**
 * Places venue structures and props from a layout JSON file (US-1.2, T-1.2.8) using
 * `AssetLoader.instantiate()` (shared geometry/materials) and terrain height queries.
 */
export class VenueLayoutSystem implements System<Engine> {
  readonly name = 'venue-layout';
  readonly order = SystemOrder.Camera + 20;
  private engine: Engine | undefined;
  private root: Group | undefined;
  private readonly assetUrls = new Set<string>();
  private _itemCount = 0;

  get itemCount(): number {
    return this._itemCount;
  }

  get object(): Group | undefined {
    return this.root;
  }

  init(engine: Engine): void {
    this.engine = engine;
    if (!this.root) {
      this.root = new Group();
      this.root.name = 'VenueLayout';
      engine.scene.add(this.root);
    }
  }

  async load(url: string, terrain: TerrainSystem): Promise<VenueLayout> {
    if (!this.engine) throw new Error('VenueLayoutSystem is not initialized');
    const data = await this.engine.assets.loadJSON(url);
    const layout = parseLayout(data, url);
    await this.place(layout, terrain);
    return layout;
  }

  private async place(layout: VenueLayout, terrain: TerrainSystem): Promise<void> {
    const engine = this.engine;
    if (!engine || !this.root) throw new Error('VenueLayoutSystem is not initialized');
    const clones = await Promise.all(
      layout.items.map((item) => engine.assets.instantiate(item.asset)),
    );
    for (let i = 0; i < layout.items.length; i++) {
      const item = layout.items[i]!;
      const clone = clones[i]!;
      this.assetUrls.add(item.asset);
      const object = buildLodInstance(clone);
      // Structures/props must participate in the CSM sun shadow maps and receive them.
      object.traverse((child) => {
        if ((child as Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      const [x, z] = item.position;
      const y = terrain.getHeightAt(x, z) + (item.yOffset ?? 0);
      object.position.set(x, y, z);
      object.rotation.y = MathUtils.degToRad(item.rotationY ?? 0);
      if (typeof item.scale === 'number') object.scale.setScalar(item.scale);
      else if (item.scale) object.scale.set(item.scale[0], item.scale[1], item.scale[2]);
      if (item.props) Object.assign(object.userData, item.props);
      object.userData.layoutAsset = item.asset;
      this.root.add(object);
      this._itemCount++;
    }
  }

  dispose(): void {
    this.root?.removeFromParent();
    this.root = undefined;
    if (this.engine) {
      for (const url of this.assetUrls) this.engine.assets.release('gltf', url);
    }
    this.assetUrls.clear();
    this._itemCount = 0;
    this.engine = undefined;
  }
}

/** Loads the venue layout once and returns its system. */
export async function loadVenueLayout(
  engine: Engine,
  terrain: TerrainSystem,
  url: string,
): Promise<VenueLayoutSystem> {
  const system =
    engine.systems.get<VenueLayoutSystem>('venue-layout') ??
    (await engine.systems.add(new VenueLayoutSystem()));
  await system.load(url, terrain);
  return system;
}
