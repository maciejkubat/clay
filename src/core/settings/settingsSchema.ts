import type { Migration } from './migrations';
import { boolean, color, number, oneOf, type InferSettings } from './schema';

/**
 * All player settings, with defaults and valid ranges (T-12.7.1). Sections follow the
 * stories that use them; add fields here and bump SETTINGS_VERSION only when stored data
 * needs converting (see SETTINGS_MIGRATIONS). Adding a field with a default needs no migration.
 */
export const SETTINGS_SCHEMA = {
  graphics: {
    /** US-10.1 quality preset; 'custom' once individual settings are changed. */
    preset: oneOf(['low', 'medium', 'high', 'ultra', 'custom'], 'high'),
    /** Upper bound for the renderer pixel ratio (also capped by VITE_MAX_PIXEL_RATIO). */
    maxPixelRatio: number(2, { min: 0.5, max: 3, step: 0.25 }),
    /** Dynamic resolution (US-10.3). */
    dynamicResolution: boolean(true),
    postProcessing: boolean(true),
    fov: number(70, { min: 50, max: 100, step: 1 }),
    /** Cascaded sun shadows (US-2.1); presets in rendering/lighting/CascadedSun.ts. */
    shadows: oneOf(['off', 'low', 'medium', 'high'], 'high'),
    /** Brightness on top of the automatic exposure, in stops (EV). */
    exposureCompensation: number(0, { min: -3, max: 3, step: 0.1 }),
  },
  audio: {
    // US-7.4 mix buses, 0..1
    master: number(0.8, { min: 0, max: 1, step: 0.05 }),
    effects: number(1, { min: 0, max: 1, step: 0.05 }),
    ambient: number(0.7, { min: 0, max: 1, step: 0.05 }),
    ui: number(0.6, { min: 0, max: 1, step: 0.05 }),
    voice: number(1, { min: 0, max: 1, step: 0.05 }),
    /** Muffled gunshots, like wearing ear defenders (T-7.4.2). */
    hearingProtection: boolean(false),
  },
  controls: {
    // US-3.2 / US-9.1
    mouseSensitivity: number(1, { min: 0.1, max: 5, step: 0.05 }),
    mountedSensitivity: number(0.8, { min: 0.1, max: 5, step: 0.05 }),
    invertY: boolean(false),
    /** Raw, unaccelerated mouse movement via Pointer Lock `unadjustedMovement` (T-9.1.2). */
    rawInput: boolean(true),
    gamepadDeadzone: number(0.15, { min: 0, max: 0.5, step: 0.01 }),
  },
  gameplay: {
    /** Off by default for realism (US-8.2). */
    crosshair: boolean(false),
    /** Mount the gun only after calling "Pull" (T-3.2.3). */
    lowGunStart: boolean(false),
    /** Random trap release delay upper bound in seconds (T-4.6.2). */
    maxReleaseDelay: number(0.5, { min: 0, max: 2, step: 0.05 }),
    voicePull: boolean(false),
  },
  accessibility: {
    // US-11.x
    uiScale: number(1, { min: 0.75, max: 2, step: 0.05 }),
    clayColor: color('#ff6a00'),
    highContrastTargets: boolean(false),
    recoilIntensity: number(1, { min: 0, max: 1, step: 0.05 }),
    cameraShake: number(1, { min: 0, max: 1, step: 0.05 }),
    motionBlur: boolean(true),
    subtitles: boolean(false),
  },
} as const;

export type SettingsSchemaType = typeof SETTINGS_SCHEMA;
export type Settings = InferSettings<SettingsSchemaType>;
export type SettingsSection = keyof Settings;

/** Version of the stored settings format. Bump together with a new migration. */
export const SETTINGS_VERSION = 1;

/**
 * Converts stored settings from older versions (T-12.7.3). Each step receives the raw
 * `settings` object of version `from` and returns version `from + 1`. Example for v2:
 *
 *   { from: 1, migrate: (s) => ({ ...s, audio: { ...s.audio, music: s.audio?.ambient } }) }
 */
export const SETTINGS_MIGRATIONS: readonly Migration[] = [];
