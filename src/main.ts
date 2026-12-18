import { Color, REVISION } from 'three';
import { config } from '@core/config';
import { Game } from '@core/Game';
import './style.css';

const container = document.querySelector<HTMLDivElement>('#app');
if (!container) throw new Error('#app container not found');

const game = new Game({ container });

// Placeholder sky until the environment is built (US-1.4)
game.engine.scene.background = new Color(0x87a9c9);

if (config.debug) {
  console.info(`[clay] v${config.version} (${config.mode}), three r${REVISION}`);
  // Handy for poking at the running game from the browser console
  (window as unknown as { clay: Game }).clay = game;
}

game.start().catch((error: unknown) => {
  console.error('[clay] failed to start', error);
});

// Clean up GPU resources on Vite hot reload instead of stacking renderers
import.meta.hot?.dispose(() => game.dispose());
