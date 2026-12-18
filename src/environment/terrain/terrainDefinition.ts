import { isRecord } from '@core/settings/schema';

export interface TerrainLayerDefinition {
  name: string;
  /** Asset path without suffix; textures are `<path>_BaseColor.webp`, `_Normal.webp`, `_ORM.webp`. */
  path: string;
  /** Real-world size of one texture tile in metres. */
  tileSize: number;
}

/** A venue's terrain (e.g. terrain/countryside/terrain_countryside.json, from generate-terrain). */
export interface TerrainDefinition {
  id: string;
  /** Edge length in metres; the terrain is centred on the origin. */
  size: number;
  /** Metres represented by the full 16-bit heightmap range. */
  heightScale: number;
  heightmap: string;
  splatmap: string;
  macro: { texture: string; scale: number };
  /** Exactly 4 layers: base (grass), splat R (dirt), splat G (gravel), slope (rock). */
  layers: TerrainLayerDefinition[];
}

export const LAYER_COUNT = 4;

export function layerTextureUrls(layer: TerrainLayerDefinition): {
  albedo: string;
  normal: string;
  orm: string;
} {
  return {
    albedo: `${layer.path}_BaseColor.webp`,
    normal: `${layer.path}_Normal.webp`,
    orm: `${layer.path}_ORM.webp`,
  };
}

/** Validates a terrain definition from JSON; throws listing every problem. */
export function parseTerrainDefinition(data: unknown, source = '(terrain)'): TerrainDefinition {
  const issues: string[] = [];
  if (!isRecord(data)) throw new Error(`Invalid terrain definition ${source}: not an object`);
  const str = (key: string) => {
    if (typeof data[key] !== 'string' || data[key] === '') issues.push(`"${key}" must be a string`);
  };
  const positive = (value: unknown, name: string) => {
    if (typeof value !== 'number' || !(value > 0))
      issues.push(`"${name}" must be a positive number`);
  };
  str('id');
  str('heightmap');
  str('splatmap');
  positive(data.size, 'size');
  positive(data.heightScale, 'heightScale');
  if (!isRecord(data.macro) || typeof data.macro.texture !== 'string') {
    issues.push('"macro.texture" must be a string');
  } else {
    positive(data.macro.scale, 'macro.scale');
  }
  if (!Array.isArray(data.layers) || data.layers.length !== LAYER_COUNT) {
    issues.push(`"layers" must list exactly ${LAYER_COUNT} layers`);
  } else {
    data.layers.forEach((layer: unknown, i) => {
      if (!isRecord(layer) || typeof layer.name !== 'string' || typeof layer.path !== 'string') {
        issues.push(`layers[${i}] needs "name" and "path"`);
      } else {
        positive(layer.tileSize, `layers[${i}].tileSize`);
      }
    });
  }
  if (issues.length > 0) {
    throw new Error(`Invalid terrain definition ${source}:\n  - ${issues.join('\n  - ')}`);
  }
  return data as unknown as TerrainDefinition;
}
