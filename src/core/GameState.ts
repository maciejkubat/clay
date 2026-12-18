import type { TransitionTable } from './StateMachine';

/** What the Loading state should load and start. */
export interface LoadRequest {
  venueId: string;
  /** Game mode / discipline id, e.g. 'trap-dtl', 'skeet', 'practice', 'tutorial'. */
  modeId: string;
}

/** Top-level game states and the payload each one receives on enter. */
// A type alias (not an interface) so it satisfies the StatePayloads index constraint
export type GameStatePayloads = {
  boot: void;
  menu: void;
  loading: LoadRequest;
  playing: void;
  paused: void;
  summary: void;
};

export type GameStateId = keyof GameStatePayloads;

export const GAME_STATE_TRANSITIONS: TransitionTable<GameStatePayloads> = {
  boot: ['menu'],
  menu: ['loading'],
  loading: ['playing', 'menu'], // menu: load cancelled or failed
  playing: ['paused', 'summary', 'loading', 'menu'], // loading: restart round
  paused: ['playing', 'loading', 'menu'],
  summary: ['loading', 'menu'], // loading: retry / next stand
};
