import {
  type LoadingManager,
  NeutralToneMapping,
  PCFShadowMap,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { CameraRig, type CameraRigOptions } from '@rendering/CameraRig';
import { DebugDraw } from '@rendering/DebugDraw';
import { AssetLoader } from './assets/AssetLoader';
import { createThreeBackends } from './assets/threeBackends';
import { config } from './config';
import { DebugRegistry } from './debug/DebugRegistry';
import { createSettingsStore, type SettingsStore } from './settings/SettingsStore';
import { EventBus } from './EventBus';
import type { GameEvents } from './events';
import { GameLoop, type GameLoopOptions } from './GameLoop';
import { Random } from './Random';
import { SystemRegistry } from './SystemRegistry';
import { World } from './World';

export interface EngineOptions {
  /** Element the canvas is appended to. The canvas fills it and follows its size. */
  container: HTMLElement;
  /** Seed for `engine.rng`. Random when omitted. */
  seed?: number;
  /**
   * Hard upper bound for the renderer pixel ratio, applied on top of the player's
   * `graphics.maxPixelRatio` setting. Default from config (VITE_MAX_PIXEL_RATIO).
   */
  maxPixelRatio?: number;
  /** Player settings. Default: the game's store, persisted in localStorage. */
  settings?: SettingsStore;
  loop?: GameLoopOptions;
  camera?: CameraRigOptions;
}

/**
 * Owns the renderer, scene, camera rig, game loop and the shared services every system uses
 * (systems, world, events, rng, assets, settings, debug). Game-specific flow (states, modes)
 * lives outside, in `Game`.
 *
 * Frame order: fixed steps (systems.fixedUpdate) -> systems.update -> debugDraw flush -> render.
 */
export class Engine {
  readonly container: HTMLElement;
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly rig: CameraRig;
  readonly loop: GameLoop;
  readonly systems = new SystemRegistry<Engine>();
  readonly world = new World();
  readonly events = new EventBus<GameEvents>();
  readonly rng: Random;
  readonly assets: AssetLoader;
  /** Tracks every file the asset loaders fetch; drives the loading screen (T-8.4.1). */
  readonly loadingManager: LoadingManager;
  /** Tunable parameters for the dev-only debug panel. No-op in production builds. */
  readonly debug = new DebugRegistry(__DEBUG__);
  /** Immediate-mode debug lines. Disabled by default; toggled from the debug panel. */
  readonly debugDraw = new DebugDraw();
  /** Player settings; systems subscribe with `settings.select(...)` (T-12.7.4). */
  readonly settings: SettingsStore;

  private readonly pixelRatioLimit: number;
  private readonly ownsSettings: boolean;
  private readonly settingsSubscriptions: (() => void)[] = [];
  private running = false;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;
  private dprQuery: MediaQueryList | undefined;

  constructor(options: EngineOptions) {
    this.container = options.container;
    this.pixelRatioLimit = options.maxPixelRatio ?? config.maxPixelRatio;
    this.rng = new Random(options.seed);
    this.ownsSettings = !options.settings;
    this.settings = options.settings ?? createSettingsStore();
    if (__DEBUG__ && this.settings.loadIssues.length > 0) {
      console.warn('[settings]', this.settings.loadIssues);
    }

    // WebGPU with WebGL2 fallback comes in US-10.5 (T-10.5.5).
    this.renderer = new WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.domElement.tabIndex = 0; // focusable, for keyboard input and pointer lock
    // Reset per frame (not per render call) so multi-pass frames report their full cost
    this.renderer.info.autoReset = false;
    // Color pipeline (T-2.1.1): linear HDR lighting in physical units (three.js default since
    // r155), Khronos PBR Neutral tone mapping, sRGB output. Neutral keeps base colors' hue and
    // saturation (AgX washed out grass and sky, ACES shifted greens; compared side by side) and
    // still rolls off sun and cloud highlights. Exposure comes from the LightingSystem.
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    // Soft shadows: PCF with a per-light blur radius (PCFSoftShadowMap was removed in r186)
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.container.appendChild(this.renderer.domElement);

    const backends = createThreeBackends(this.renderer);
    this.loadingManager = backends.manager;
    this.assets = new AssetLoader(backends, { baseUrl: config.assetBaseUrl });

    this.rig = new CameraRig(options.camera);
    this.scene.add(this.rig.root, this.debugDraw.object);

    this.loop = new GameLoop(
      {
        beginFrame: () => this.systems.beginFrame(),
        fixedUpdate: (dt) => this.systems.fixedUpdate(dt),
        update: (dt, alpha) => this.systems.update(dt, alpha),
        render: () => this.renderFrame(),
      },
      options.loop,
    );

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.watchPixelRatio();
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.resize();
    this.bindSettings();
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Initializes all registered systems, then starts the frame loop. */
  async start(): Promise<void> {
    if (this.disposed) throw new Error('Engine has been disposed');
    if (this.running) return;
    if (!this.systems.initialized) await this.systems.init(this);
    this.running = true;
    this.loop.resetTiming();
    // setAnimationLoop (not requestAnimationFrame) so WebXR sessions drive frames too
    this.renderer.setAnimationLoop((time) => this.loop.tick(time));
  }

  stop(): void {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  /**
   * Draws one frame (debug-draw flush + scene render). Called by the loop every frame; call it
   * directly to render a stopped engine, e.g. in visual regression tests.
   */
  renderFrame(): void {
    this.debugDraw.update(this.loop.frameDelta);
    const { renderer, scene, rig } = this;
    const background = scene.background;
    const autoClear = renderer.autoClear;
    this.renderer.info.reset();

    // Main world pass. With manual clearing we can then clear depth and draw the
    // first-person weapon pass without wiping the world color buffer (T-3.1.4).
    renderer.autoClear = false;
    renderer.clear(true, true, false);
    renderer.render(scene, rig.activeCamera);

    // Weapon pass: weapon camera owns its FOV, only the Weapon layer is visible and depth
    // is cleared so the gun never clips into the environment. Hide the scene background so
    // the second render doesn't clear the color buffer.
    scene.background = null;
    renderer.clearDepth();
    renderer.render(scene, rig.weaponCamera);
    scene.background = background;
    renderer.autoClear = autoClear;
  }

  resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      this.settings.current.graphics.maxPixelRatio,
      this.pixelRatioLimit,
    );

    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false); // CSS size is handled by the stylesheet
    this.rig.setAspect(width / height);
    this.events.emit('engine:resize', { width, height, pixelRatio });
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.systems.dispose();
    this.world.clear();
    this.assets.dispose();
    this.debugDraw.dispose();
    this.settingsSubscriptions.forEach((off) => off());
    if (this.ownsSettings) this.settings.dispose();
    this.resizeObserver.disconnect();
    this.dprQuery?.removeEventListener('change', this.onPixelRatioChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.events.clear();
  }

  /** Applies engine-level settings now and whenever they change. */
  private bindSettings(): void {
    const { settings } = this;
    this.settingsSubscriptions.push(
      settings.select(
        (s) => s.graphics.maxPixelRatio,
        () => this.resize(),
      ),
      settings.select(
        (s) => s.graphics.fov,
        (fov) => this.rig.setFov(fov),
        { immediate: true },
      ),
    );
  }

  // ResizeObserver doesn't fire when the window moves to a monitor with a different DPR
  private watchPixelRatio(): void {
    this.dprQuery?.removeEventListener('change', this.onPixelRatioChange);
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    this.dprQuery.addEventListener('change', this.onPixelRatioChange);
  }

  private readonly onPixelRatioChange = (): void => {
    this.watchPixelRatio();
    this.resize();
  };

  private readonly onVisibilityChange = (): void => {
    const hidden = document.hidden;
    // Avoid one huge frame delta after the tab was in the background
    if (!hidden) this.loop.resetTiming();
    this.events.emit('engine:visibility', { hidden });
  };
}
