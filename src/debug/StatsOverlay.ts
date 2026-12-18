import Stats from 'three/addons/libs/stats.module.js';
import type { Engine } from '@core/Engine';
import { SystemOrder, type System } from '@core/SystemRegistry';

/** How often the text panel refreshes (it touches the DOM, so not every frame). */
const INFO_INTERVAL = 0.25;

interface MemoryInfo {
  usedJSHeapSize: number;
}

function formatCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}

/**
 * Performance overlay (T-12.4.2): stats.js graphs (FPS, frame ms, JS heap MB) plus a text
 * panel with renderer counters (draw calls, triangles, geometries, textures, programs)
 * and simulation/engine figures.
 */
export class StatsOverlay implements System<Engine> {
  readonly name = 'debug-stats';
  readonly order = SystemOrder.Debug + 1; // after other debug systems

  private engine: Engine | undefined;
  private readonly root = document.createElement('div');
  private readonly info = document.createElement('pre');
  private readonly stats = new Stats();
  private sinceInfo = INFO_INTERVAL;
  private _visible = true;

  /** Latest values, also exposed for the debug panel and automated checks. */
  readonly values = {
    fps: 0,
    drawCalls: 0,
    triangles: 0,
    lines: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
  };

  private frames = 0;
  private fpsTime = 0;

  get visible(): boolean {
    return this._visible;
  }

  set visible(value: boolean) {
    this._visible = value;
    this.root.style.display = value ? '' : 'none';
  }

  init(engine: Engine): void {
    this.engine = engine;
    this.root.className = 'debug-stats';
    Object.assign(this.root.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      zIndex: '10000',
      pointerEvents: 'none',
      font: '11px/1.35 ui-monospace, Menlo, Consolas, monospace',
    });
    // stats.js positions its own DOM fixed at the top left; put it inside our container
    Object.assign(this.stats.dom.style, { position: 'relative', pointerEvents: 'auto' });
    this.stats.showPanel(0);
    Object.assign(this.info.style, {
      margin: '0',
      padding: '4px 6px',
      background: 'rgba(0, 0, 20, 0.75)',
      color: '#0ff',
      whiteSpace: 'pre',
    });
    this.root.append(this.stats.dom, this.info);
    document.body.appendChild(this.root);
  }

  update(): void {
    if (!this.engine) return;
    const engine = this.engine;
    this.stats.update();

    const realDt = engine.loop.frameDelta;
    this.frames++;
    this.fpsTime += realDt;
    this.sinceInfo += realDt;
    if (this.sinceInfo < INFO_INTERVAL) return;

    // renderer.info holds the previous frame's totals (reset at the start of each render)
    const { render, memory, programs } = engine.renderer.info;
    const v = this.values;
    v.fps = this.fpsTime > 0 ? Math.round(this.frames / this.fpsTime) : 0;
    v.drawCalls = render.calls;
    v.triangles = render.triangles;
    v.lines = render.lines;
    v.geometries = memory.geometries;
    v.textures = memory.textures;
    v.programs = programs?.length ?? 0;
    this.frames = 0;
    this.fpsTime = 0;
    this.sinceInfo = 0;
    if (!this._visible) return;

    const heap = (performance as Performance & { memory?: MemoryInfo }).memory;
    const assets = engine.assets.stats;
    const loop = engine.loop;
    this.info.textContent = [
      `fps        ${v.fps}`,
      `draw calls ${v.drawCalls}`,
      `triangles  ${formatCount(v.triangles)}`,
      `lines      ${formatCount(v.lines)}`,
      `geometries ${v.geometries}`,
      `textures   ${v.textures}`,
      `programs   ${v.programs}`,
      `sim steps  ${loop.lastSubSteps}/frame  x${loop.timeScale}${loop.paused ? '  PAUSED' : ''}`,
      `sim time   ${loop.simulationTime.toFixed(1)} s`,
      `entities   ${engine.world.entityCount}`,
      `assets     ${assets.cached}${assets.pending ? ` (${assets.pending} loading)` : ''}`,
      `debug segs ${engine.debugDraw.segmentCount}`,
      heap ? `js heap    ${(heap.usedJSHeapSize / 1048576).toFixed(0)} MB` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  dispose(): void {
    this.root.remove();
  }
}
