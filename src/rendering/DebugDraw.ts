import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  LineBasicMaterial,
  LineSegments,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { RenderLayer } from './RenderLayer';

export interface DrawOptions {
  color?: ColorRepresentation;
  /** Seconds to keep the shape (real time). 0 = this frame only (default). */
  duration?: number;
  /** Draw on top of everything, ignoring depth (e.g. shot cones behind cover). */
  xray?: boolean;
}

const DEFAULT_COLOR = new Color(0xffff00);
const TRANSIENT = -1;

/** Fixed-capacity list of line segments: CPU storage plus the GPU geometry it uploads into. */
class SegmentBatch {
  readonly object: LineSegments;
  count = 0;
  overflowed = false;
  private readonly capacity: number;
  private readonly positions: Float32Array; // 6 floats per segment
  private readonly colors: Float32Array; // 6 floats per segment
  private readonly expiry: Float32Array; // 1 per segment, TRANSIENT or end time
  private readonly geometry = new BufferGeometry();
  private readonly gpuPositions: BufferAttribute;
  private readonly gpuColors: BufferAttribute;

  constructor(capacity: number, xray: boolean) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * 6);
    this.colors = new Float32Array(capacity * 6);
    this.expiry = new Float32Array(capacity);
    this.gpuPositions = new BufferAttribute(new Float32Array(capacity * 6), 3).setUsage(
      DynamicDrawUsage,
    );
    this.gpuColors = new BufferAttribute(new Float32Array(capacity * 6), 3).setUsage(
      DynamicDrawUsage,
    );
    this.geometry.setAttribute('position', this.gpuPositions);
    this.geometry.setAttribute('color', this.gpuColors);
    this.geometry.setDrawRange(0, 0);

    const material = new LineBasicMaterial({
      vertexColors: true,
      depthTest: !xray,
      // Depth-tested lines must write depth, or opaque objects drawn later (the ground)
      // paint over them
      depthWrite: !xray,
      transparent: xray,
      toneMapped: false,
    });
    this.object = new LineSegments(this.geometry, material);
    this.object.name = xray ? 'DebugDraw.xray' : 'DebugDraw';
    this.object.frustumCulled = false; // bounds change every frame
    this.object.renderOrder = xray ? 10_000 : 0;
    this.object.layers.set(RenderLayer.Debug);
  }

  push(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    color: Color,
    expiry: number,
  ): void {
    if (this.count >= this.capacity) {
      this.overflowed = true;
      return;
    }
    const p = this.count * 6;
    const pos = this.positions;
    pos[p] = ax;
    pos[p + 1] = ay;
    pos[p + 2] = az;
    pos[p + 3] = bx;
    pos[p + 4] = by;
    pos[p + 5] = bz;
    const col = this.colors;
    col[p] = col[p + 3] = color.r;
    col[p + 1] = col[p + 4] = color.g;
    col[p + 2] = col[p + 5] = color.b;
    this.expiry[this.count] = expiry;
    this.count++;
  }

  /** Drops expired timed segments, uploads the rest to the GPU, then drops transient ones. */
  flush(time: number): void {
    this.compact(time, false);

    const floats = this.count * 6;
    (this.gpuPositions.array as Float32Array).set(this.positions.subarray(0, floats));
    (this.gpuColors.array as Float32Array).set(this.colors.subarray(0, floats));
    this.gpuPositions.clearUpdateRanges();
    this.gpuPositions.addUpdateRange(0, floats);
    this.gpuPositions.needsUpdate = true;
    this.gpuColors.clearUpdateRanges();
    this.gpuColors.addUpdateRange(0, floats);
    this.gpuColors.needsUpdate = true;
    this.geometry.setDrawRange(0, this.count * 2);

    this.compact(time, true);
  }

  /** Removes expired segments (and transient ones if `dropTransient`), keeping order. */
  private compact(time: number, dropTransient: boolean): void {
    let kept = 0;
    for (let i = 0; i < this.count; i++) {
      const end = this.expiry[i] as number;
      if (end === TRANSIENT ? dropTransient : end <= time) continue;
      if (kept !== i) {
        this.positions.copyWithin(kept * 6, i * 6, i * 6 + 6);
        this.colors.copyWithin(kept * 6, i * 6, i * 6 + 6);
        this.expiry[kept] = end;
      }
      kept++;
    }
    this.count = kept;
  }

  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.geometry.dispose();
    (this.object.material as LineBasicMaterial).dispose();
  }
}

// Scratch objects, so drawing never allocates
const _color = new Color();
const _a = new Vector3();
const _b = new Vector3();
const _u = new Vector3();
const _v = new Vector3();
const _dir = new Vector3();

/**
 * Immediate-mode debug lines (T-12.4.3) for trajectories, shot cones, wind vectors and
 * bounding volumes. Call the draw methods from any system each frame (or with a `duration`).
 * The engine flushes once per frame, right before rendering.
 *
 * Drawing is a no-op while `enabled` is false (always false in production builds).
 */
export class DebugDraw {
  readonly object = new Group();
  enabled: boolean;
  private readonly depthBatch: SegmentBatch;
  private readonly xrayBatch: SegmentBatch;
  private time = 0;
  private warned = false;

  constructor(options: { enabled?: boolean; capacity?: number } = {}) {
    this.enabled = options.enabled ?? false;
    const capacity = options.capacity ?? 32_768;
    this.depthBatch = new SegmentBatch(capacity, false);
    this.xrayBatch = new SegmentBatch(capacity, true);
    this.object.name = 'DebugDraw';
    this.object.add(this.depthBatch.object, this.xrayBatch.object);
  }

  /** Segments currently stored (both batches). */
  get segmentCount(): number {
    return this.depthBatch.count + this.xrayBatch.count;
  }

  line(a: Vector3, b: Vector3, options?: DrawOptions): void {
    if (!this.enabled) return;
    this.segment(a.x, a.y, a.z, b.x, b.y, b.z, options);
  }

  /** Connected polyline, e.g. a clay trajectory. */
  path(points: readonly Vector3[], options?: DrawOptions): void {
    if (!this.enabled) return;
    for (let i = 1; i < points.length; i++) this.line(points[i - 1]!, points[i]!, options);
  }

  ray(origin: Vector3, direction: Vector3, length: number, options?: DrawOptions): void {
    if (!this.enabled) return;
    _b.copy(direction).normalize().multiplyScalar(length).add(origin);
    this.line(origin, _b, options);
  }

  /** Line with an arrow head, e.g. the wind vector or a velocity. */
  arrow(origin: Vector3, direction: Vector3, length: number, options?: DrawOptions): void {
    if (!this.enabled || length <= 0) return;
    _dir.copy(direction).normalize();
    const tip = _a.copy(_dir).multiplyScalar(length).add(origin);
    this.line(origin, tip, options);
    const head = Math.min(length * 0.2, 0.5);
    basis(_dir, _u, _v);
    for (let i = 0; i < 4; i++) {
      const side = i < 2 ? _u : _v;
      _b.copy(tip)
        .addScaledVector(_dir, -head)
        .addScaledVector(side, (i % 2 === 0 ? 1 : -1) * head * 0.4);
      this.line(tip, _b, options);
    }
  }

  /** Circle around `center` facing `normal`. */
  circle(
    center: Vector3,
    normal: Vector3,
    radius: number,
    options?: DrawOptions,
    segments = 24,
  ): void {
    if (!this.enabled) return;
    basis(_dir.copy(normal).normalize(), _u, _v);
    let px = center.x + _u.x * radius;
    let py = center.y + _u.y * radius;
    let pz = center.z + _u.z * radius;
    for (let i = 1; i <= segments; i++) {
      const t = (i / segments) * Math.PI * 2;
      const c = Math.cos(t) * radius;
      const s = Math.sin(t) * radius;
      const x = center.x + _u.x * c + _v.x * s;
      const y = center.y + _u.y * c + _v.y * s;
      const z = center.z + _u.z * c + _v.z * s;
      this.segment(px, py, pz, x, y, z, options);
      px = x;
      py = y;
      pz = z;
    }
  }

  /** Wire sphere drawn as three circles, e.g. a clay's hit volume. */
  sphere(center: Vector3, radius: number, options?: DrawOptions, segments = 16): void {
    if (!this.enabled) return;
    this.circle(center, _a.set(1, 0, 0), radius, options, segments);
    this.circle(center, _a.set(0, 1, 0), radius, options, segments);
    this.circle(center, _a.set(0, 0, 1), radius, options, segments);
  }

  /** Axis-aligned box from its min and max corners. */
  box(min: Vector3, max: Vector3, options?: DrawOptions): void {
    if (!this.enabled) return;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const yi = i ? max.y : min.y;
        const zj = j ? max.z : min.z;
        const xi = i ? max.x : min.x;
        const yj = j ? max.y : min.y;
        this.segment(min.x, yi, zj, max.x, yi, zj, options); // edges along X
        this.segment(xi, min.y, zj, xi, max.y, zj, options); // edges along Y
        this.segment(xi, yj, min.z, xi, yj, max.z, options); // edges along Z
      }
    }
  }

  /** Small 3-axis cross marking a point. */
  point(position: Vector3, size = 0.1, options?: DrawOptions): void {
    if (!this.enabled) return;
    const h = size / 2;
    const { x, y, z } = position;
    this.segment(x - h, y, z, x + h, y, z, options);
    this.segment(x, y - h, z, x, y + h, z, options);
    this.segment(x, y, z - h, x, y, z + h, options);
  }

  /** Cone from `apex` along `direction`, e.g. the shot pattern spread (US-3.3). */
  cone(
    apex: Vector3,
    direction: Vector3,
    halfAngle: number,
    length: number,
    options?: DrawOptions,
    segments = 16,
  ): void {
    if (!this.enabled) return;
    const dir = _dir.copy(direction).normalize();
    const radius = Math.tan(halfAngle) * length;
    const center = _a.copy(dir).multiplyScalar(length).add(apex);
    basis(dir, _u, _v);
    for (let i = 0; i < 4; i++) {
      const t = (i / 4) * Math.PI * 2;
      _b.copy(center)
        .addScaledVector(_u, Math.cos(t) * radius)
        .addScaledVector(_v, Math.sin(t) * radius);
      this.line(apex, _b, options);
    }
    this.circle(center, dir, radius, options, segments);
  }

  /** Called by the engine once per frame before rendering. `dt` is real time in seconds. */
  update(dt: number): void {
    this.time += dt;
    this.depthBatch.flush(this.time);
    this.xrayBatch.flush(this.time);
    if (!this.warned && (this.depthBatch.overflowed || this.xrayBatch.overflowed)) {
      this.warned = true;
      console.warn('[DebugDraw] segment capacity exceeded; extra lines are dropped');
    }
  }

  clear(): void {
    this.depthBatch.clear();
    this.xrayBatch.clear();
  }

  dispose(): void {
    this.depthBatch.dispose();
    this.xrayBatch.dispose();
    this.object.removeFromParent();
  }

  private segment(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    options: DrawOptions = {},
  ): void {
    const color = options.color === undefined ? DEFAULT_COLOR : _color.set(options.color);
    const expiry = options.duration ? this.time + options.duration : TRANSIENT;
    (options.xray ? this.xrayBatch : this.depthBatch).push(ax, ay, az, bx, by, bz, color, expiry);
  }
}

/** Two unit vectors perpendicular to `n` (and each other). */
function basis(n: Vector3, u: Vector3, v: Vector3): void {
  const helper = Math.abs(n.y) < 0.99 ? _b.set(0, 1, 0) : _b.set(1, 0, 0);
  u.crossVectors(helper, n).normalize();
  v.crossVectors(n, u);
}
