import type { Game } from '@core/Game';
import type { SectionSchema } from '@core/settings/schema';
import { SETTINGS_SCHEMA, type SettingsSection } from '@core/settings/settingsSchema';
import { DebugPanel } from './DebugPanel';
import { FreeFlyCamera } from './FreeFlyCamera';
import { StatsOverlay } from './StatsOverlay';

export interface DebugTools {
  panel: DebugPanel;
  stats: StatsOverlay;
  freeCamera: FreeFlyCamera;
  dispose(): void;
}

/** Keyboard shortcuts (debug builds only). */
export const DEBUG_SHORTCUTS = {
  Backquote: 'toggle debug panel',
  'Alt+1': 'toggle stats overlay',
  'Alt+2': 'toggle debug draw',
  'Alt+3': 'toggle free-fly camera',
} as const;

/**
 * Installs the dev tools: lil-gui panel, stats overlay and free-fly camera, plus a built-in
 * "Engine" folder and keyboard shortcuts. Load it with a dynamic import behind `__DEBUG__`
 * so production builds don't include it:
 *
 *   if (__DEBUG__) (await import('./debug')).installDebugTools(game);
 */
export async function installDebugTools(game: Game): Promise<DebugTools> {
  const { engine } = game;
  engine.debugDraw.enabled = true;

  const stats = await engine.systems.add(new StatsOverlay());
  const freeCamera = await engine.systems.add(new FreeFlyCamera());
  registerEngineControls(game, stats, freeCamera);
  const panel = new DebugPanel(engine.debug); // after the built-in folders, so they come first

  const toggleDraw = () => {
    engine.debugDraw.enabled = !engine.debugDraw.enabled;
    if (!engine.debugDraw.enabled) engine.debugDraw.clear();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (event.code === 'Backquote' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      panel.toggle();
    } else if (event.altKey && event.code === 'Digit1') {
      stats.visible = !stats.visible;
    } else if (event.altKey && event.code === 'Digit2') {
      toggleDraw();
    } else if (event.altKey && event.code === 'Digit3') {
      freeCamera.active = !freeCamera.active;
    } else {
      return;
    }
    event.preventDefault();
  };
  window.addEventListener('keydown', onKeyDown);

  console.info(
    '[clay] debug tools: ' +
      Object.entries(DEBUG_SHORTCUTS)
        .map(([key, action]) => `${key} = ${action}`)
        .join(', '),
  );

  return {
    panel,
    stats,
    freeCamera,
    dispose: () => {
      window.removeEventListener('keydown', onKeyDown);
      panel.dispose();
      engine.systems.remove(stats.name);
      engine.systems.remove(freeCamera.name);
    },
  };
}

function registerEngineControls(game: Game, stats: StatsOverlay, freeCamera: FreeFlyCamera): void {
  const { engine } = game;
  const { loop } = engine;

  // Getter/setter facades, so the panel can show and change engine state uniformly
  const view = {
    get state() {
      return game.states.current ?? '(none)';
    },
    get stats() {
      return stats.visible;
    },
    set stats(value: boolean) {
      stats.visible = value;
    },
    get debugDraw() {
      return engine.debugDraw.enabled;
    },
    set debugDraw(value: boolean) {
      engine.debugDraw.enabled = value;
      if (!value) engine.debugDraw.clear();
    },
    get freeCamera() {
      return freeCamera.active;
    },
    set freeCamera(value: boolean) {
      freeCamera.active = value;
    },
    get flySpeed() {
      return freeCamera.speed;
    },
    set flySpeed(value: number) {
      freeCamera.speed = value;
    },
  };

  engine.debug
    .folder('Engine')
    .monitor(view, 'state')
    .boolean(loop, 'paused')
    .number(loop, 'timeScale', { min: 0, max: 2, step: 0.05, label: 'time scale' })
    .button('copy values (JSON)', () => {
      const json = JSON.stringify(engine.debug.snapshot(), null, 2);
      void navigator.clipboard?.writeText(json);
      console.info('[clay] debug values\n' + json);
    });

  engine.debug
    .folder('View')
    .boolean(view, 'stats', { label: 'stats (Alt+1)' })
    .boolean(view, 'debugDraw', { label: 'debug draw (Alt+2)' })
    .boolean(view, 'freeCamera', { label: 'free camera (Alt+3)' })
    .number(view, 'flySpeed', { min: 0.5, max: 500, step: 0.5, label: 'fly speed (m/s)' });

  registerSettingsControls(engine);
}

/**
 * One panel control per player setting, generated from SETTINGS_SCHEMA. Changes go through
 * the SettingsStore, so they're validated, persisted and reach every subscriber.
 */
function registerSettingsControls(engine: Game['engine']): void {
  const { settings } = engine;
  const root = engine.debug.folder('Settings');

  for (const [section, fields] of Object.entries(SETTINGS_SCHEMA)) {
    const folder = root.folder(section);
    const sectionKey = section as SettingsSection;
    for (const [key, field] of Object.entries(fields as SectionSchema)) {
      // Facade property: reads the current value, writes through settings.set()
      const facade = {
        get value(): never {
          return (settings.get(sectionKey) as Record<string, unknown>)[key] as never;
        },
        set value(v: never) {
          settings.set(sectionKey, { [key]: v });
        },
      };
      const label = key;
      switch (field.kind) {
        case 'number':
          folder.number(facade, 'value', {
            label,
            min: field.min,
            max: field.max,
            ...(field.step !== undefined && { step: field.step }),
          });
          break;
        case 'boolean':
          folder.boolean(facade, 'value', { label });
          break;
        case 'enum':
          folder.select(facade, 'value', field.values as never[], { label });
          break;
        case 'color':
          folder.color(facade, 'value', { label });
          break;
      }
    }
  }

  root
    .button('reset all settings', () => settings.reset())
    .button('log settings', () => console.info('[clay] settings', settings.current));
}
