/**
 * Game actions (T-9.1.1). Gameplay code asks about actions ("is fire pressed?"), never about
 * keys or buttons, so controls can be remapped and other devices (gamepad, US-9.2) added
 * without touching gameplay.
 *
 * Mouse look is an analog input handled separately (sensitivity and invert-Y in settings).
 */
export const ACTIONS = {
  fire: { label: 'Fire', defaults: ['Mouse:0'] },
  mount: { label: 'Mount gun', defaults: ['Mouse:2'] },
  pull: { label: 'Call "Pull!"', defaults: ['Key:Space'] },
  reload: { label: 'Reload', defaults: ['Key:KeyR'] },
  pause: { label: 'Pause', defaults: ['Key:KeyP'] },
  toggleHud: { label: 'Toggle HUD', defaults: ['Key:KeyH'] },
} as const satisfies Record<string, { label: string; defaults: readonly string[] }>;

export type Action = keyof typeof ACTIONS;

export const ACTION_IDS = Object.keys(ACTIONS) as Action[];

/** Bindings per action: up to two (primary and secondary). */
export const MAX_BINDINGS_PER_ACTION = 2;
