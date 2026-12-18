import type { Game } from '@core/Game';
import { TEST_SCENES } from './testScenes';

export interface BenchmarkOptions {
  /** Measured frames. Default 300. */
  frames?: number;
  /** Frames run first and discarded (shader compilation, caches). Default 30. */
  warmup?: number;
}

export interface BenchmarkResult {
  frames: number;
  /** Per-frame CPU + GPU time in ms (simulation, update, render, then a GPU sync). */
  median: number;
  p95: number;
  mean: number;
  max: number;
  drawCalls: number;
  triangles: number;
}

/** Exposed as `window.__clayTest` when the page is opened with `?scene=<name>`. */
export interface TestHarness {
  readonly scene: string;
  readonly seed: number;
  /** Advances the simulation by whole frames of synthetic time (deterministic), then renders. */
  step(frames?: number, frameMs?: number): void;
  /** Renders the current state without advancing time. */
  renderFrame(): void;
  benchmark(options?: BenchmarkOptions): BenchmarkResult;
}

declare global {
  interface Window {
    __clayTest?: TestHarness;
  }
}

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

/**
 * Runs the game in test mode (T-12.5.6, T-12.5.7): starts the engine, stops the real-time
 * loop, builds a registered test scene and exposes a harness that drives frames with
 * synthetic time, so screenshots and benchmarks are reproducible.
 * Readiness is signalled with `<body data-test-ready="true">` (or `data-test-error`).
 */
export async function runTestScene(game: Game, name: string, seed: number): Promise<void> {
  const { engine } = game;
  const scene = TEST_SCENES[name];
  if (!scene) {
    document.body.dataset.testError = `Unknown test scene "${name}". Available: ${Object.keys(TEST_SCENES).join(', ')}`;
    throw new Error(document.body.dataset.testError);
  }

  engine.debugDraw.enabled = true;
  await game.start();
  engine.stop(); // frames are driven by the harness from here on
  await scene.setup(engine);
  await engine.renderer.compileAsync(engine.scene, engine.rig.activeCamera);

  let time = 0;
  engine.loop.resetTiming();
  engine.loop.tick(time); // first tick only sets the reference time

  const gl = engine.renderer.getContext();
  const pixel = new Uint8Array(4);
  const gpuSync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

  const harness: TestHarness = {
    scene: name,
    seed,
    step(frames = 1, frameMs = 1000 / 60) {
      for (let i = 0; i < frames; i++) {
        time += frameMs;
        engine.loop.tick(time);
      }
    },
    renderFrame() {
      engine.renderFrame();
    },
    benchmark({ frames = 300, warmup = 30 } = {}) {
      const samples: number[] = [];
      for (let i = 0; i < warmup + frames; i++) {
        const start = performance.now();
        time += 1000 / 60;
        engine.loop.tick(time);
        gpuSync(); // wait for the GPU, so render cost is included
        if (i >= warmup) samples.push(performance.now() - start);
      }
      const sorted = [...samples].sort((a, b) => a - b);
      const round = (n: number) => Math.round(n * 1000) / 1000;
      const { render } = engine.renderer.info;
      return {
        frames,
        median: round(percentile(sorted, 0.5)),
        p95: round(percentile(sorted, 0.95)),
        mean: round(samples.reduce((a, b) => a + b, 0) / samples.length),
        max: round(sorted.at(-1) ?? 0),
        drawCalls: render.calls,
        triangles: render.triangles,
      };
    },
  };

  harness.renderFrame();
  window.__clayTest = harness;
  document.body.dataset.testReady = 'true';
}
