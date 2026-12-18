import type { GameStateId } from './GameState';

/**
 * Global game events. Each epic adds its own events here (e.g. 'shot:fired', 'clay:broken').
 * Use the "domain:action" naming convention.
 */
// A type alias (not an interface) so it satisfies the EventMap index constraint
export type GameEvents = {
  'engine:resize': { width: number; height: number; pixelRatio: number };
  'engine:visibility': { hidden: boolean };
  'state:change': { from: GameStateId | undefined; to: GameStateId };
};
