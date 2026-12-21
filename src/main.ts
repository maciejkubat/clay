import { Color, REVISION } from 'three';
import { detectCapabilities, detectWebGPU } from '@core/capabilities';
import { config } from '@core/config';
import { Game } from '@core/Game';
import { loadPreviewVenue, type PreviewVenueOptions } from '@environment/previewVenue';
import { showUnsupportedScreen } from '@ui/UnsupportedScreen';
import type { DebugTools } from './debug';
import './style.css';

const container = document.querySelector<HTMLDivElement>('#app');
if (!container) throw new Error('#app container not found');

// Debug builds: `?scene=<name>&seed=<n>` opens a deterministic test scene (tests/visual, tests/perf)
const params = new URLSearchParams(window.location.search);
const testScene = __DEBUG__ ? params.get('scene') : null;
const seed = testScene ? Number(params.get('seed') ?? 1) : undefined;

/**
 * Debug/test-only URL presets (`?preview=...`) that load just the part of the venue a test
 * needs, so e2e flows don't pay for dense vegetation + layout + weapon during boot on
 * software WebGL. Without the param (or in production) the full preview venue loads.
 */
function previewOptions(): PreviewVenueOptions | undefined {
  if (!__DEBUG__ || testScene) return undefined;
  switch (params.get('preview')) {
    case 'terrain':
      return { layout: false, vegetation: false, weapon: false };
    case 'layout':
      return { vegetation: false, weapon: false };
    case 'vegetation':
      return { layout: false, weapon: false };
    case 'weapon':
      return { layout: false, vegetation: false };
    default:
      return undefined;
  }
}

let game: Game | undefined;
let debugTools: DebugTools | undefined;

async function boot(game: Game): Promise<void> {
  // __DEBUG__ is a compile-time constant: production builds drop this branch and the
  // debug chunk (lil-gui, stats) entirely
  if (__DEBUG__) {
    console.info(`[clay] v${config.version} (${config.mode}), three r${REVISION}`);
    // Handy for poking at the running game from the browser console
    (window as unknown as { clay: Game }).clay = game;
    if (testScene) {
      const { runTestScene } = await import('./debug/testHarness');
      await runTestScene(game, testScene, seed ?? 1);
      return;
    }
    const { installDebugTools } = await import('./debug');
    debugTools = await installDebugTools(game);
  }
  await game.start();
  await loadPreviewVenue(game.engine, previewOptions());
}

// Check WebGL 2 before creating the engine; show a friendly page instead of a blank screen
const capabilities = detectCapabilities();
if (!capabilities.webgl2) {
  showUnsupportedScreen(container, capabilities);
} else {
  try {
    game = new Game({
      container,
      ...(seed !== undefined && { seed }),
      controlsButton: !testScene,
    });
  } catch (error) {
    // e.g. context creation failed despite the probe (GPU blocklisted, out of memory)
    console.error('[clay] renderer failed to start', error);
    container.replaceChildren();
    showUnsupportedScreen(container, capabilities, error);
  }
}

if (game) {
  // Sky color while the venue loads (the real sky comes with US-1.4)
  game.engine.scene.background = new Color(0x9fb8d0);
  if (__DEBUG__) {
    const { gpu, softwareRendering, maxTextureSize } = capabilities;
    void detectWebGPU().then((webgpu) =>
      console.info('[clay] capabilities', { gpu, softwareRendering, maxTextureSize, webgpu }),
    );
  }
  boot(game).catch((error: unknown) => {
    console.error('[clay] failed to start', error);
  });
}

// Clean up GPU resources on Vite hot reload instead of stacking renderers
import.meta.hot?.dispose(() => {
  debugTools?.dispose();
  game?.dispose();
});
