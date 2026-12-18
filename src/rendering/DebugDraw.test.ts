import { type LineSegments, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DebugDraw } from './DebugDraw';
import { RenderLayer } from './RenderLayer';

function drawn(draw: DebugDraw, xray = false): number {
  const object = draw.object.children[xray ? 1 : 0] as LineSegments;
  return object.geometry.drawRange.count / 2; // segments
}

function positions(draw: DebugDraw): number[] {
  const object = draw.object.children[0] as LineSegments;
  const array = object.geometry.getAttribute('position').array as Float32Array;
  return Array.from(array.subarray(0, drawn(draw) * 6));
}

const o = new Vector3(0, 0, 0);

describe('DebugDraw', () => {
  it('ignores draw calls while disabled', () => {
    const draw = new DebugDraw();
    draw.line(o, new Vector3(1, 0, 0));
    draw.update(0.016);
    expect(drawn(draw)).toBe(0);
  });

  it('draws transient shapes for exactly one frame', () => {
    const draw = new DebugDraw({ enabled: true });
    draw.line(o, new Vector3(1, 2, 3));
    draw.update(0.016);
    expect(drawn(draw)).toBe(1);
    expect(positions(draw)).toEqual([0, 0, 0, 1, 2, 3]);
    draw.update(0.016);
    expect(drawn(draw)).toBe(0);
  });

  it('keeps timed shapes for their duration (real time)', () => {
    const draw = new DebugDraw({ enabled: true });
    draw.line(o, new Vector3(1, 0, 0), { duration: 0.05 });
    draw.update(0.02);
    expect(drawn(draw)).toBe(1);
    draw.update(0.02);
    expect(drawn(draw)).toBe(1);
    draw.update(0.02); // 0.06 s elapsed
    expect(drawn(draw)).toBe(0);
  });

  it('keeps timed shapes and drops transient ones in the same frame', () => {
    const draw = new DebugDraw({ enabled: true });
    draw.line(o, new Vector3(1, 0, 0)); // transient
    draw.line(o, new Vector3(0, 9, 0), { duration: 1 });
    draw.update(0.016);
    expect(drawn(draw)).toBe(2);
    draw.update(0.016);
    expect(positions(draw)).toEqual([0, 0, 0, 0, 9, 0]);
  });

  it('routes xray shapes to a batch that ignores depth', () => {
    const draw = new DebugDraw({ enabled: true });
    draw.point(o, 1, { xray: true });
    draw.update(0.016);
    expect(drawn(draw, true)).toBe(3);
    expect(drawn(draw, false)).toBe(0);
    const xray = draw.object.children[1] as LineSegments;
    expect((xray.material as { depthTest: boolean }).depthTest).toBe(false);
    // Regression: depth-tested lines must write depth so later opaque objects don't cover them
    const depth = draw.object.children[0] as LineSegments;
    expect((depth.material as { depthWrite: boolean }).depthWrite).toBe(true);
  });

  it('builds shapes with the expected number of segments', () => {
    const draw = new DebugDraw({ enabled: true });
    const count = (fn: () => void) => {
      fn();
      const n = draw.segmentCount;
      draw.clear();
      return n;
    };
    expect(count(() => draw.box(o, new Vector3(1, 1, 1)))).toBe(12);
    expect(count(() => draw.sphere(o, 1, {}, 16))).toBe(48);
    expect(count(() => draw.arrow(o, new Vector3(0, 0, -1), 5))).toBe(5);
    expect(count(() => draw.cone(o, new Vector3(0, 0, -1), 0.1, 30, {}, 16))).toBe(20);
    expect(count(() => draw.path([o, new Vector3(1, 0, 0), new Vector3(1, 1, 0)]))).toBe(2);
    expect(count(() => draw.ray(o, new Vector3(0, 2, 0), 10))).toBe(1);
  });

  it('draws a circle of the given radius around the normal', () => {
    const draw = new DebugDraw({ enabled: true });
    const center = new Vector3(5, 1, 0);
    draw.circle(center, new Vector3(0, 1, 0), 2, {}, 8);
    draw.update(0.016);
    const p = positions(draw);
    for (let i = 0; i < p.length; i += 3) {
      const v = new Vector3(p[i], p[i + 1], p[i + 2]);
      expect(v.distanceTo(center)).toBeCloseTo(2);
      expect(v.y).toBeCloseTo(1); // lies in the plane facing +Y
    }
  });

  it('applies colors per segment', () => {
    const draw = new DebugDraw({ enabled: true });
    draw.line(o, new Vector3(1, 0, 0), { color: 0xff0000 });
    draw.update(0.016);
    const object = draw.object.children[0] as LineSegments;
    const colors = Array.from(
      (object.geometry.getAttribute('color').array as Float32Array).subarray(0, 6),
    );
    expect(colors).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('drops segments beyond capacity and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const draw = new DebugDraw({ enabled: true, capacity: 2 });
    draw.box(o, new Vector3(1, 1, 1));
    draw.update(0.016);
    draw.box(o, new Vector3(1, 1, 1));
    draw.update(0.016);
    expect(drawn(draw)).toBe(2);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('renders on the debug layer only', () => {
    const draw = new DebugDraw();
    for (const child of draw.object.children) {
      expect(child.layers.isEnabled(RenderLayer.Debug)).toBe(true);
      expect(child.layers.isEnabled(RenderLayer.World)).toBe(false);
    }
  });
});
