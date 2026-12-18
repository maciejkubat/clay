import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WEAPON_ANIMATIONS } from './WeaponAnimator';

/** Reads the JSON chunk of a GLB and returns its parsed glTF document. */
function readGlbJson(path: string): Record<string, unknown> {
  const bytes = readFileSync(path);
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as Record<string, unknown>;
}

describe('first-person shotgun asset (US-3.1)', () => {
  it('contains the rig, skinned mesh and all animation clips', () => {
    const json = readGlbJson('public/assets/weapons/weapon_shotgun_ou/weapon_shotgun_ou.glb');
    const animations = (json.animations as { name?: string }[] | undefined)?.map((a) => a.name);
    expect(animations).toEqual(expect.arrayContaining([...WEAPON_ANIMATIONS]));
    expect(json.skins).toBeDefined();
    const nodes = json.nodes as { name?: string }[];
    const jointNames = ((json.skins as { joints: number[] }[])[0]?.joints ?? []).map(
      (index) => nodes[index]?.name,
    );
    expect(jointNames).toEqual(
      expect.arrayContaining(['root', 'gun', 'barrels', 'hand_r', 'hand_l', 'lever']),
    );
    expect(json.meshes).toBeDefined();
  });
});
