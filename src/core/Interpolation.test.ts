import { Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { InterpolatedTransform } from './Interpolation';

describe('InterpolatedTransform', () => {
  it('blends between the previous and current pose', () => {
    const t = new InterpolatedTransform();
    t.teleport(new Vector3(0, 0, 0));
    t.snapshot();
    t.position.set(10, 0, 0);
    t.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);

    const obj = new Object3D();
    t.apply(obj, 0.25);
    expect(obj.position.x).toBeCloseTo(2.5);
    const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 8);
    expect(obj.quaternion.angleTo(expected)).toBeCloseTo(0);
  });

  it('teleport() avoids blending from the old pose', () => {
    const t = new InterpolatedTransform();
    t.position.set(100, 0, 0);
    t.teleport(new Vector3(1, 2, 3));
    const obj = new Object3D();
    t.apply(obj, 0.5);
    expect(obj.position.toArray()).toEqual([1, 2, 3]);
  });
});
