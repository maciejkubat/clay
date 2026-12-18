import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';
import { visualizer } from 'rollup-plugin-visualizer';

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // Compile-time flag: debug tools are only bundled when true (dev server, tests, or
  // VITE_DEBUG=true). Production builds drop them entirely.
  // 'e2e' is an optimized build that keeps the debug test harness, for Playwright
  const debug = env.VITE_DEBUG
    ? env.VITE_DEBUG === 'true'
    : mode === 'development' || mode === 'test' || mode === 'e2e';

  return {
    resolve: {
      // Keep in sync with "paths" in tsconfig.json
      alias: {
        '@core': src('core'),
        '@rendering': src('rendering'),
        '@environment': src('environment'),
        '@gameplay': src('gameplay'),
        '@physics': src('physics'),
        '@audio': src('audio'),
        '@ui': src('ui'),
        '@': src(''),
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
      __DEBUG__: JSON.stringify(debug),
    },
    build: {
      outDir: mode === 'e2e' ? 'dist-e2e' : 'dist',
      // Hashed build output (cached forever). /assets/ is reserved for game assets from
      // public/assets, which keep stable URLs and a short cache (see public/_headers)
      assetsDir: 'static',
      target: 'es2022',
      sourcemap: mode !== 'production',
      // three.js alone is ~700 kB minified; warn only on unexpectedly large chunks
      chunkSizeWarningLimit: 1000,
      reportCompressedSize: true,
    },
    test: {
      include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
      environment: 'node',
      coverage: {
        provider: 'v8',
        include: ['src/**/*.ts'],
        exclude: [
          'src/**/*.test.ts',
          'src/**/testBackends.ts',
          'src/test-utils/**',
          'src/debug/testScenes/**',
          'src/main.ts',
          'src/vite-env.d.ts',
        ],
        reporter: ['text', 'html'],
      },
    },
    plugins: [
      mode === 'analyze' &&
        visualizer({
          filename: 'dist/stats.html',
          template: 'treemap',
          gzipSize: true,
          brotliSize: true,
          open: false,
        }),
    ],
  };
});
