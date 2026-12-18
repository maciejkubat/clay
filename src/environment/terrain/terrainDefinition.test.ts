import { describe, expect, it } from 'vitest';
import countryside from '../../../public/assets/terrain/countryside/terrain_countryside.json';
import { layerTextureUrls, parseTerrainDefinition } from './terrainDefinition';

describe('terrain definition', () => {
  it('accepts the shipped countryside terrain', () => {
    const def = parseTerrainDefinition(countryside);
    expect(def.size).toBe(1024);
    expect(def.layers.map((l) => l.name)).toEqual(['grass', 'dirt', 'gravel', 'rock']);
    expect(layerTextureUrls(def.layers[0]!)).toEqual({
      albedo: 'terrain/layers/terrain_grass/terrain_grass_BaseColor.webp',
      normal: 'terrain/layers/terrain_grass/terrain_grass_Normal.webp',
      orm: 'terrain/layers/terrain_grass/terrain_grass_ORM.webp',
    });
  });

  it('reports every problem at once', () => {
    expect(() =>
      parseTerrainDefinition(
        { id: 'x', size: -1, heightmap: '', macro: {}, layers: [{}] },
        't.json',
      ),
    ).toThrow(
      /t\.json[\s\S]*"heightmap" must be a string[\s\S]*"splatmap" must be a string[\s\S]*"size" must be a positive number[\s\S]*"heightScale"[\s\S]*"macro.texture"[\s\S]*exactly 4 layers/,
    );
  });
});
