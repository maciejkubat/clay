import { defineConfig, devices } from '@playwright/test';

const E2E_PORT = 4180;
const PROD_PORT = 4181;

/** Chromium flags: allow software WebGL (SwiftShader) when there's no GPU, e.g. in CI. */
const SOFTWARE_GL_FALLBACK = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const chromium = (channel: string, args: string[]) => ({
  browserName: 'chromium' as const,
  channel,
  launchOptions: { args },
});

const chrome = process.env.PW_CHANNEL ?? 'chrome';
const e2e = { baseURL: `http://localhost:${E2E_PORT}` };
const prod = { baseURL: `http://localhost:${PROD_PORT}` };
const smoke = /smoke\/.*\.spec\.ts$/;
// Smoke tests boot the real scene (terrain + HDR sky + range layout) twice in the reload test.
// On CI's software WebGL a single boot can take ~20-40 s, so give each test plenty of headroom.
const SMOKE_TIMEOUT = 120_000;

/**
 * Browser tests (Playwright):
 *
 * - visual: screenshots of deterministic test scenes (T-12.5.6)
 * - perf:   frame-time benchmark against a stored baseline (T-12.5.7)
 *   Both run against `vite build --mode e2e` (optimized build plus the debug test harness) and
 *   force SwiftShader (software WebGL), so results don't depend on the GPU or driver.
 * - e2e:    gameplay flows through real browser input (e.g. keyboard/mouse, US-9.1), using
 *           `window.clay` from the same e2e build
 * - smoke-*: the production build boots in each browser (T-12.6.4)
 *
 * Chromium projects use the installed Google Chrome / Edge. Set PW_CHANNEL=chromium to use
 * Playwright's bundled Chromium. Firefox and WebKit need `npx playwright install firefox webkit`.
 */
export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  // Baselines per OS: rasterization can differ slightly between platforms
  snapshotPathTemplate: '{testDir}/{testFileDir}/__screenshots__/{arg}-{platform}{ext}',
  fullyParallel: false,
  workers: 1, // benchmarks need the machine to themselves; the other suites are fast anyway
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    viewport: { width: 640, height: 360 },
    deviceScaleFactor: 1,
    // No screencast frames: on Windows, file locks on them made context cleanup flaky (EBUSY)
    trace: { mode: 'retain-on-failure', screenshots: false },
  },
  expect: {
    toHaveScreenshot: {
      // Small tolerance for anti-aliasing noise; real regressions change far more pixels
      maxDiffPixelRatio: 0.002,
      threshold: 0.1,
    },
  },
  projects: [
    {
      name: 'visual',
      testMatch: /visual\/.*\.spec\.ts$/,
      use: { ...e2e, ...chromium(chrome, ['--use-angle=swiftshader', ...SOFTWARE_GL_FALLBACK]) },
    },
    {
      name: 'perf',
      testMatch: /perf\/.*\.spec\.ts$/,
      timeout: 120_000,
      use: { ...e2e, ...chromium(chrome, ['--use-angle=swiftshader', ...SOFTWARE_GL_FALLBACK]) },
    },
    {
      name: 'e2e',
      testMatch: /e2e\/.*\.spec\.ts$/,
      // Dense vegetation makes software-WebGL CI frames much slower (10-40 s/test)
      timeout: 120_000,
      use: { ...e2e, ...chromium(chrome, SOFTWARE_GL_FALLBACK) },
    },
    {
      name: 'smoke-chrome',
      testMatch: smoke,
      timeout: SMOKE_TIMEOUT,
      use: { ...prod, ...chromium(chrome, SOFTWARE_GL_FALLBACK) },
    },
    {
      name: 'smoke-edge',
      testMatch: smoke,
      timeout: SMOKE_TIMEOUT,
      use: { ...prod, ...chromium('msedge', SOFTWARE_GL_FALLBACK) },
    },
    {
      name: 'smoke-firefox',
      testMatch: smoke,
      timeout: SMOKE_TIMEOUT,
      use: {
        ...prod,
        browserName: 'firefox',
        // Like SOFTWARE_GL_FALLBACK: allow WebGL without a GPU (CI runners)
        launchOptions: {
          firefoxUserPrefs: {
            'webgl.force-enabled': true,
            'webgl.disable-fail-if-major-performance-caveat': true,
          },
        },
      },
    },
    {
      name: 'smoke-webkit',
      testMatch: smoke,
      timeout: SMOKE_TIMEOUT,
      use: { ...prod, browserName: 'webkit' },
    },
    {
      name: 'smoke-android',
      testMatch: smoke,
      timeout: SMOKE_TIMEOUT,
      use: { ...devices['Pixel 7'], ...prod, ...chromium(chrome, SOFTWARE_GL_FALLBACK) },
    },
    {
      name: 'smoke-ios',
      testMatch: smoke,
      timeout: SMOKE_TIMEOUT,
      use: { ...devices['iPhone 15'], ...prod },
    },
  ],
  webServer: [
    {
      command: `npm run build:e2e && npx vite preview --mode e2e --port ${E2E_PORT} --strictPort`,
      url: e2e.baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
    {
      command: `npx vite build && npx vite preview --port ${PROD_PORT} --strictPort`,
      url: prod.baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
