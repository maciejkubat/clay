import { BoxGeometry, Group, LOD, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import countrysideLayout from '../../../assets-src/venues/countryside/layout.json';
import { buildLodInstance, LayoutError, parseLayout } from './VenueLayout';

const valid = {
  id: 'countryside',
  version: 1,
  items: [
    {
      asset: 'struct/struct_trap_house/struct_trap_house.glb',
      position: [0, 25],
      rotationY: 0,
      props: { discipline: 'trap' },
    },
    {
      asset: 'fx/fx_clay_debris/fx_clay_debris.glb',
      position: [-4, 30],
      rotationY: 42,
      scale: 1.2,
      yOffset: 0.02,
    },
  ],
};

describe('parseLayout', () => {
  it('accepts a valid layout and the shipped countryside layout', () => {
    const layout = parseLayout(valid);
    expect(layout.items).toHaveLength(2);
    expect(layout.items[0]?.position).toEqual([0, 25]);
    expect(() => parseLayout(countrysideLayout)).not.toThrow();
    expect(parseLayout(countrysideLayout).items.length).toBeGreaterThan(50);
  });

  it('reports all problems at once', () => {
    const bad = {
      version: 1.5,
      items: [
        { asset: '', position: [0] },
        { asset: 'a.glb', position: [0, 1], rotationY: 'north', scale: -1 },
        { asset: 'a.glb', position: [0, 1], scale: [1, 0, 1], props: { bad: null } },
        'nope',
      ],
    };
    try {
      parseLayout(bad, 'test.json');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(LayoutError);
      const { issues, message } = error as LayoutError;
      expect(message).toContain('test.json');
      expect(issues).toEqual([
        '"id" must be a non-empty string',
        '"version" must be an integer',
        'items[0].asset must be a non-empty string',
        'items[0].position must be [x, z] numbers',
        'items[1].rotationY must be a number',
        'items[1].scale must be a positive number or [x, y, z]',
        'items[2].scale must be a positive number or [x, y, z]',
        'items[2].props.bad must be a string, number or boolean',
        'items[3] must be an object',
      ]);
    }
  });
});

describe('buildLodInstance', () => {
  function lodSource(): Group {
    const root = new Group();
    root.name = 'struct_test';
    for (let i = 0; i < 3; i++) {
      const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
      mesh.name = `struct_test_LOD${i}`;
      root.add(mesh);
    }
    return root;
  }

  it('converts LOD meshes into a THREE.LOD with the configured distances', () => {
    const source = lodSource();
    const lod = buildLodInstance(source);
    expect(lod).toBeInstanceOf(LOD);
    expect(lod.name).toBe('struct_test');
    const levels = (lod as LOD).levels;
    expect(levels.map((entry) => entry.object.name)).toEqual([
      'struct_test_LOD0',
      'struct_test_LOD1',
      'struct_test_LOD2',
    ]);
    expect(levels.map((entry) => entry.distance)).toEqual([0, 30, 80]);
  });

  it('returns non-LOD assets unchanged', () => {
    const source = new Group();
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    mesh.name = 'fx_clay_debris_shard_a';
    source.add(mesh);
    expect(buildLodInstance(source)).toBe(source);
  });
});
