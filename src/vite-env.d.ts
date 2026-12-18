/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" bundles debug tools into a production build (see __DEBUG__). */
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

/**
 * Compile-time debug flag (vite.config.ts): true on the dev server, in tests and with
 * VITE_DEBUG=true. Wrap debug-only code in `if (__DEBUG__)` so production builds drop it.
 */
declare const __DEBUG__: boolean;
