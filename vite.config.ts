import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';
import { visualizer } from 'rollup-plugin-visualizer';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig(({ mode }) => ({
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
  },
  build: {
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
      exclude: ['src/**/*.test.ts', 'src/**/testBackends.ts', 'src/main.ts', 'src/vite-env.d.ts'],
      reporter: ['text', 'html'],
    },
  },
  plugins: [
    // KTX2 (Basis) transcoder and Draco decoder, loaded at runtime by AssetLoader
    viteStaticCopy({
      targets: [
        {
          src: 'node_modules/three/examples/jsm/libs/basis/basis_transcoder.*',
          dest: 'decoders/basis',
          rename: { stripBase: true },
        },
        {
          src: 'node_modules/three/examples/jsm/libs/draco/gltf/*',
          dest: 'decoders/draco',
          rename: { stripBase: true },
        },
      ],
    }),
    mode === 'analyze' &&
      visualizer({
        filename: 'dist/stats.html',
        template: 'treemap',
        gzipSize: true,
        brotliSize: true,
        open: false,
      }),
  ],
}));
