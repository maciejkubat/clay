import { config } from './config';
import { Engine, type EngineOptions } from './Engine';
import { GAME_STATE_TRANSITIONS, type GameStatePayloads } from './GameState';
import { StateMachine, type StateDefinitions } from './StateMachine';
import { SystemOrder } from './SystemRegistry';

/**
 * Top-level game: the engine plus the game state flow
 * (Boot -> Menu -> Loading -> Playing <-> Paused -> Summary).
 *
 * The states are placeholders. Their behaviour is filled in by later stories: menus (US-8.1),
 * loading (US-8.4), rounds (Epic 5), pause (US-8.6) and summary (US-8.3).
 */
export class Game {
  readonly engine: Engine;
  readonly states: StateMachine<GameStatePayloads, Game>;

  constructor(options: EngineOptions) {
    this.engine = new Engine(options);
    this.states = new StateMachine<GameStatePayloads, Game>({
      context: this,
      states: createStates(),
      transitions: GAME_STATE_TRANSITIONS,
      onTransition: (from, to) => {
        // Exposed on <html data-game-state> for CSS and browser smoke tests
        document.documentElement.dataset.gameState = to;
        this.engine.events.emit('state:change', { from, to });
      },
    });

    // States update before gameplay systems in each fixed step and frame
    void this.engine.systems.add({
      name: 'game-state',
      order: SystemOrder.Input + 1,
      fixedUpdate: (dt) => this.states.fixedUpdate(dt),
      update: (dt, alpha) => this.states.update(dt, alpha),
    });

    if (config.debug) {
      this.engine.events.on('state:change', ({ from, to }) =>
        console.info(`[clay] state: ${from ?? '(none)'} -> ${to}`),
      );
    }
  }

  async start(): Promise<void> {
    await this.engine.start();
    this.states.start('boot');
  }

  dispose(): void {
    this.engine.dispose();
  }
}

function createStates(): StateDefinitions<GameStatePayloads, Game> {
  return {
    boot: {
      // Capabilities are checked in main.ts before the engine exists (T-12.6.1).
      // Settings load will go here (T-12.7.x)
      enter: (game) => game.states.transition('menu'),
    },
    menu: {},
    loading: {},
    playing: {},
    paused: {
      enter: (game) => {
        game.engine.loop.paused = true;
      },
      exit: (game) => {
        game.engine.loop.paused = false;
      },
    },
    summary: {},
  };
}
