import type { GameStateId } from './GameState';
import type { ActionBindings } from './input/bindings';

/**
 * Global game events. Each epic adds its own events here (e.g. 'shot:fired', 'clay:broken').
 * Use the "domain:action" naming convention.
 */
// A type alias (not an interface) so it satisfies the EventMap index constraint
export type GameEvents = {
  'engine:resize': { width: number; height: number; pixelRatio: number };
  'engine:visibility': { hidden: boolean };
  'state:change': { from: GameStateId | undefined; to: GameStateId };
  /** Mouse captured for aiming or released (Esc, focus loss). `raw`: unaccelerated movement. */
  'input:pointerlock': { locked: boolean; raw: boolean };
  'input:bindings': { bindings: ActionBindings };
  /** Spent shotgun shells ejected when the action opens (T-1.6.2). */
  'weapon:eject': { count: number };
};
