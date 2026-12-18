/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Enables debug overlays, logging and dev-only tools. */
  readonly VITE_DEBUG: string;
  /** Upper bound for renderer pixel ratio, to keep fill rate in budget. */
  readonly VITE_MAX_PIXEL_RATIO: string;
  /** Base URL for game assets (local folder or CDN). */
  readonly VITE_ASSET_BASE_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Injected by vite.config.ts from package.json. */
declare const __APP_VERSION__: string;
