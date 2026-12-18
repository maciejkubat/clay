import { Vector2 } from 'three';
import type { Engine } from '@core/Engine';
import { SystemOrder, type System } from '@core/SystemRegistry';

/** Shared uniforms injected into grass and foliage materials (T-1.3.9). */
export interface WindUniforms {
  uWindTime: { value: number };
  uWindDirection: { value: Vector2 };
  uWindStrength: { value: number };
  uWindGust: { value: number };
}

export interface WindParams {
  /** Compass direction the wind blows toward, degrees clockwise from north (-Z). */
  directionDeg: number;
  /** Mean wind speed in m/s. */
  speed: number;
  /** Gust modulation amount, 0 = steady wind, 1 = strong gusts. */
  gustStrength: number;
}

/** Deterministic bounded gust noise in [0, 1] used by the shared wind uniform. */
export function gustAt(time: number): number {
  const n =
    Math.sin(time * 0.37 + 0.8) * 0.45 +
    Math.sin(time * 0.91 + 2.1) * 0.3 +
    Math.sin(time * 1.73 + 4.4) * 0.25;
  return Math.min(1, Math.max(0, 0.5 + n * 0.5));
}

/**
 * Global wind (T-1.3.9): direction, strength and gust noise as shared uniforms that every
 * vegetation material reads, so wind changes propagate without per-material updates.
 */
export class WindSystem implements System<Engine> {
  readonly name = 'wind';
  readonly order = SystemOrder.Animation - 50;

  readonly params: WindParams = {
    directionDeg: 35,
    speed: 6,
    gustStrength: 0.55,
  };

  readonly uniforms: WindUniforms = {
    uWindTime: { value: 0 },
    uWindDirection: { value: new Vector2(Math.sin(0.61), -Math.cos(0.61)) },
    uWindStrength: { value: 0.6 },
    uWindGust: { value: 0.5 },
  };

  private time = 0;
  private readonly monitor = { gust: 0.5, time: 0 };

  init(engine: Engine): void {
    this.syncUniforms();
    engine.debug
      .folder('Wind')
      .number(this.params, 'directionDeg', {
        min: 0,
        max: 360,
        step: 1,
        label: 'direction (°)',
      })
      .number(this.params, 'speed', { min: 0, max: 20, step: 0.1, label: 'speed (m/s)' })
      .number(this.params, 'gustStrength', {
        min: 0,
        max: 1,
        step: 0.05,
        label: 'gust strength',
      })
      .monitor(this.monitor, 'gust', { label: 'current gust', decimals: 2 })
      .monitor(this.monitor, 'time', { label: 'time', decimals: 1 });
  }

  update(dt: number): void {
    this.time += dt;
    this.syncUniforms();
  }

  dispose(): void {
    // No external resources; uniforms live with the material inputs.
  }

  private syncUniforms(): void {
    const p = this.params;
    const angle = (p.directionDeg * Math.PI) / 180;
    this.uniforms.uWindDirection.value.set(Math.sin(angle), -Math.cos(angle)).normalize();
    // 10 m/s = strength 1 (shader scales its sway amplitude)
    this.uniforms.uWindStrength.value = Math.min(2, Math.max(0, p.speed / 10));
    const gust = gustAt(this.time);
    this.monitor.gust = gust;
    this.monitor.time = this.time;
    this.uniforms.uWindGust.value = 1 - p.gustStrength + gust * p.gustStrength;
    this.uniforms.uWindTime.value = this.time;
  }
}
