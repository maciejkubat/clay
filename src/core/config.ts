/**
 * Build-time configuration read from Vite env files (.env, .env.development, .env.production).
 * Only VITE_* variables are exposed to client code.
 */
export interface AppConfig {
  readonly version: string;
  readonly mode: string;
  readonly isDev: boolean;
  readonly isProd: boolean;
  readonly debug: boolean;
  readonly maxPixelRatio: number;
  readonly assetBaseUrl: string;
}

const env = import.meta.env;

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
}

function parseNumber(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) ? n : fallback;
}

export const config: AppConfig = Object.freeze({
  version: __APP_VERSION__,
  mode: env.MODE,
  isDev: env.DEV,
  isProd: env.PROD,
  debug: parseBool(env.VITE_DEBUG, env.DEV),
  maxPixelRatio: parseNumber(env.VITE_MAX_PIXEL_RATIO, 2),
  assetBaseUrl: env.VITE_ASSET_BASE_URL || `${env.BASE_URL}assets/`,
});
