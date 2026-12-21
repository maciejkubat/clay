# Clay Shooting 3D: Task Breakdown

This file splits each user story in [`user-stories.md`](./user-stories.md) into tasks a developer can implement.

**Document version:** 1.0, 2026-12-18

---

## Conventions

- **Task ID:** `T-<epic>.<story>.<n>`. For example, `T-3.3.2` is the 2nd task of story US-3.3.
- **Milestone tag** on every story: `[M1]` MVP "First Shot", `[M2]` "Full Range", `[M3]` "Polish & Community", `[Backlog]`.
- **Estimate:** ideal engineering hours (h), shown after each task.
- **Dep:** tasks that must be finished first. Dependencies on the setup and architecture stories (US-12.1, US-12.2) are implied for every task and are not listed.
- **Role hint:** `(Dev)` programming, `(Art)` 3D/texture/VFX art, `(Audio)` sound design, `(QA)` testing, `(UX)` UI/UX design.

## Suggested Implementation Order (MVP)

1. **Foundation:** US-12.1 → 12.2 → 12.4 → 12.3 → 12.7
2. **Rendering core:** US-2.1 → 1.1 → 1.4 → 2.2
3. **Shooting core:** US-3.1 → 3.2 → 4.1 → 4.2 → 4.6 → 3.3 → 3.4 → 3.5 → 4.4
4. **Range and content:** US-1.2 → 1.3 → 5.4 → 5.1 → 6.1 → 6.3
5. **Audio and UI:** US-7.1 → 7.2 → 7.4 → 8.4 → 8.1 → 8.2 → 8.6 → 8.3 → 9.1
6. **Polish and ship:** US-5.5 → 10.1 → 10.5 → 10.4 → 10.2 → 12.6

---

## Epic 12: Technical Foundation & Tooling

_This epic comes first because every other epic depends on it._

### US-12.1: Project setup `[M1]` ✅ Done (2026-12-18)

- [x] **T-12.1.1** Set up the Vite + TypeScript project (strict mode) and pin the `three` and `@types/three` versions (Dev). _2h_
  - Vite 8.4.4, TypeScript 6.0.3 (strict and extra checks), three/@types/three 0.187.0, all pinned exactly. TypeScript stays on 6.0.x because typescript-eslint 8 does not support 7.x yet. `tsconfig.json` (app) and `tsconfig.node.json` (tooling) are split so Node types stay out of browser code.
- [x] **T-12.1.2** Configure ESLint, Prettier, EditorConfig, and a Husky pre-commit hook with lint-staged (Dev). _2h_
  - ESLint 10 flat config with type-aware typescript-eslint rules plus eslint-config-prettier. Prettier 3. `.editorconfig`. Husky 9 `pre-commit` runs `lint-staged`.
- [x] **T-12.1.3** Create the folder structure (`src/core`, `rendering`, `environment`, `gameplay`, `physics`, `audio`, `ui`, `public/assets`) and path aliases (Dev). _1h_
  - Aliases `@/`, `@core/`, `@rendering/`, `@environment/`, `@gameplay/`, `@physics/`, `@audio/`, `@ui/` are defined in both `tsconfig.json` and `vite.config.ts`.
- [x] **T-12.1.4** Create the git repo, `.gitignore`, Git LFS for binary assets, and a README with setup instructions (Dev). _2h_
  - The repo already existed (origin: GitHub). Added `.gitignore`, `.gitattributes` (LFS for models, textures, HDRIs, audio and video; LF line endings) and `README.md`. Git LFS hooks are chained through Husky, because Husky overrides `core.hooksPath`.
- [x] **T-12.1.5** Add environment config (dev/prod flags, `import.meta.env`) and a build script that reports bundle size (Dev). _1h_
  - `src/core/config.ts` gives typed config (`VITE_DEBUG`, `VITE_MAX_PIXEL_RATIO`, `VITE_ASSET_BASE_URL`, `__APP_VERSION__`) with defaults in code. Overrides go in `.env.local`. `npm run analyze` writes a treemap to `dist/stats.html`, and every build prints gzip sizes.

### US-12.2: Game architecture `[M1]` ✅ Done (2026-12-18)

- [x] **T-12.2.1** Write the `Engine` bootstrap: renderer, scene, camera, resize handling and devicePixelRatio cap (Dev). _4h_
  - `src/core/Engine.ts` owns the WebGLRenderer, scene, camera rig, loop and the shared services (`systems`, `world`, `events`, `rng`). It resizes through a `ResizeObserver` on the container and re-checks the pixel ratio when the window moves to another monitor (matchMedia). The pixel ratio is capped by `maxPixelRatio`. `start()`, `stop()` and `dispose()` handle the lifecycle, and the frame loop runs through `renderer.setAnimationLoop` so WebXR works later. `src/core/Game.ts` combines the engine with the state machine. `main.ts` disposes the game on Vite hot reload, and in dev builds exposes it as `window.clay`. No unit tests, because it needs WebGL. It's covered by the browser tests from T-12.5.6 and T-12.5.7.
- [x] **T-12.2.2** Write the game loop with a fixed-timestep simulation (120 Hz), a variable-rate render loop and an interpolation alpha (Dev). _4h_
  - `src/core/GameLoop.ts` uses the accumulator pattern. It clamps long frames (0.25 s) and caps sub-steps (8) to avoid a spiral of death. `paused` freezes the simulation while rendering continues. `timeScale` gives slow motion and changes the step count, not the step size, so it stays deterministic. A float epsilon gives exactly one step per frame on 120 Hz displays. `src/core/Interpolation.ts` (`InterpolatedTransform`) blends the previous and current pose using alpha.
- [x] **T-12.2.3** Write the game state machine (Boot, Menu, Loading, Playing, Paused, Summary) with enter/exit hooks (Dev). _4h_
  - `src/core/StateMachine.ts` is a generic machine with a typed payload per state, an explicit transition table (invalid transitions throw) and transitions queued from inside hooks. `src/core/GameState.ts` defines the game states, the `LoadRequest` payload and the transition table. Paused sets `loop.paused`, and Boot goes straight to Menu. The other states are placeholders for later stories.
- [x] **T-12.2.4** Write a typed event bus (`EventBus<Events>`) for decoupled systems (Dev). _2h_
  - `src/core/EventBus.ts` provides `on`, `once`, `off` and `emit`, with payloads optional for `void` events. Each emit runs on a snapshot of its listeners. Global events are listed in `src/core/events.ts` (`engine:resize`, `engine:visibility`, `state:change`).
- [x] **T-12.2.5** Write the system/component registry (ECS-lite), with an update order and lifecycle (Dev). _6h_
  - `src/core/SystemRegistry.ts`: systems have `init` (async, awaited in order), `fixedUpdate`, `update` and `dispose` (reverse order). They are sorted by `order` (stable for ties) using `SystemOrder` bands, and can be enabled or disabled. `src/core/World.ts`: entities, typed components through `defineComponent<T>()`, and allocation-free `each()` queries.
- [x] **T-12.2.6** Write an object pool utility for clays, fragments, particles and shells (Dev). _3h_
  - `src/core/ObjectPool.ts` supports prewarm, `maxSize` (`acquire()` returns `undefined` when the pool is full), reset on release, O(1) swap-remove, and allocation-free `forEachActive` that can safely release the current item.
- [x] **T-12.2.7** Write a seeded RNG service (for example mulberry32), used by all gameplay randomness so replays are deterministic (Dev). _2h_
  - `src/core/Random.ts` provides `next`, `range`, `int`, `chance`, `sign`, `pick`, `gaussian` and `shuffle`. It supports `getState`/`setState` for replays and `fork()` for an independent generator per subsystem. A reference-output test guards against algorithm changes.
- [x] **T-12.2.8** Write a camera rig abstraction (player head, weapon camera, spectator) that leaves room for later WebXR support (Dev). _3h_
  - `src/rendering/CameraRig.ts` uses a hierarchy of root (station), head (eye height plus yaw/pitch, pitch clamped to ±89°), player camera and weapon camera (own FOV, Weapon layer). A separate spectator camera starts at the player's view. `setXRMode()` hands the head pose to the headset. Layer ids are in `src/rendering/RenderLayer.ts` (World, Weapon, Debug).

### US-12.3: Asset pipeline `[M1]` ✅ Done (2026-12-18)

- [x] **T-12.3.1** Write `docs/asset-guidelines.md`: units, axis, naming, LOD suffixes, ORM channel packing, texel density (Art). _3h_
  - `docs/asset-guidelines.md` covers units and axes (1 unit = 1 m, front faces Blender -Y, which becomes three.js +Z), pivots, naming (`<category>_<name>`, `_LOD<n>`, `_COL`, `M_`, `MK_` markers, map suffixes), folder layout, triangle budgets per asset type, PBR rules (ORM = R:AO G:Roughness B:Metallic, OpenGL normal maps, color spaces), texel density by distance, LODs, animation rules, pipeline usage and venue manifests.
- [x] **T-12.3.2** Write a Blender glTF export preset and a checklist (Art). _2h_
  - The preset is `tools/blender/presets/operator/export_scene.gltf/clay_game_glb.py` and shows in Blender as "Clay Game Glb". It sets GLB, selected objects only, +Y up, modifiers applied, tangents, extras, actions as animations, and no Draco. It only sets properties the installed exporter version has. `tools/blender/README.md` explains installation and use, and the export checklist is in `docs/asset-guidelines.md`. **Not yet tested inside Blender** (no Blender in this environment). The Python compiles.
- [x] **T-12.3.3** Write the `scripts/optimize-assets` script with `gltf-transform` (KTX2 UASTC/ETC1S, Meshopt, texture resizing, dedupe, prune) (Dev). _6h_
  - `npm run assets:optimize` runs `scripts/optimize-assets.ts`, with the logic in `scripts/lib/asset-pipeline.ts`. It mirrors `assets-src/` into `public/assets/` and processes only changed files (`--force` rebuilds all). Steps: dedup, instance, weld, resample, prune, resize to at most 2048 px, then KTX2 (UASTC for normal/ORM, ETC1S for color) and Meshopt (`--draco` optional). `.gltf` side files are embedded, and other files are copied. It prints a size report per file. KTX2 needs KTX-Software 4.4+. Without it the script falls back to WebP with a warning, and `--require-ktx2` makes it fail instead (for release builds). Has unit tests. Verified end to end with a generated sample (44.8 MB to 2.0 MB). **The KTX2 path is not yet verified** because KTX-Software isn't installed on this machine.
- [x] **T-12.3.4** Write the `AssetLoader` service: GLTFLoader + KTX2Loader + MeshoptDecoder + DRACOLoader + RGBELoader/EXRLoader, with caching (Dev). _5h_
  - `src/core/assets/AssetLoader.ts` is available as `engine.assets`, and `engine.loadingManager` tracks progress. It loads glTF, textures (KTX2 or images, with color space, repeat and anisotropy options), environment maps (HDR or EXR, using `HDRLoader` because `RGBELoader` is deprecated in r180+) and JSON. Concurrent requests for the same asset are fetched once, failures are not cached, `instantiate()` makes skinned-safe clones, and `release()`, `releaseAll()` and `dispose()` free GPU memory. The three.js loaders sit in `threeBackends.ts`, so tests can use fakes. The Basis and Draco decoders are bundled by Vite through the loaders' own `new URL(..., import.meta.url)` references, using the glTF-only Draco build (corrected during US-12.4: this replaced a redundant `vite-plugin-static-copy` step). Verified in headless Chrome: a Meshopt GLB and a Draco GLB with WebP textures both loaded.
- [x] **T-12.3.5** Write an asset manifest per venue (JSON) for preloading and lazy loading (Dev). _3h_
  - `src/core/assets/AssetManifest.ts` provides `parseManifest()` (validates and reports every issue at once), `AssetBundle` (`preload(onProgress)` weighted by `bytes`, `load(key, type)` for lazy entries, `get(key, type)` with a type check, `release()`) and `loadManifest()`. The JSON schema is `schemas/asset-manifest.schema.json`, which gives editor autocompletion. `public/assets/venues/countryside/manifest.json` is created with empty lists until art arrives.
- [x] **T-12.3.6** Create `docs/assets-licenses.md` and a license-tracking template (Art). _1h_
  - It lists allowed and disallowed licenses, common sources, how to add an entry, and register tables per category (models, textures, HDRIs, audio, fonts, decoders) with a template row. The bundled Basis and Draco decoders (Apache-2.0) are already recorded.
- **Dep:** T-12.3.4 needs T-12.2.1.

### US-12.4: Debug & profiling tools `[M1]` ✅ Done (2026-12-18)

- [x] **T-12.4.1** Add a `lil-gui` debug panel that is only included in dev builds (tree-shaken in production) (Dev). _2h_
  - `src/debug/DebugPanel.ts` uses lil-gui 0.21. Toggle it with the backquote key (`` ` ``). It has built-in **Engine** controls (state, pause, time scale, pixel-ratio cap, and a "copy values (JSON)" button) and **View** controls (stats, debug draw, free camera, fly speed, FOV). `src/debug/index.ts` (`installDebugTools`) is loaded with a dynamic import behind the new compile-time flag `__DEBUG__`, defined in `vite.config.ts`: true for the dev server and tests, or when `VITE_DEBUG=true`. Verified: the production bundle contains no lil-gui or debug code, and the debug build puts it in a separate 42 kB chunk.
- [x] **T-12.4.2** Add a `stats.js` / `three-perf` overlay (FPS, draw calls, triangles, geometries, textures, memory) (Dev). _2h_
  - `src/debug/StatsOverlay.ts` (toggle with Alt+1) shows the stats.js graphs (three's bundled `stats.module`) plus a text panel refreshed at 4 Hz: FPS, draw calls, triangles, lines, geometries, textures, shader programs, sim steps per frame, time scale and pause, sim time, entities, cached and loading assets, debug segments, and JS heap (Chrome only). The engine now sets `renderer.info.autoReset = false` and resets once per frame, so frames with several render passes report their full cost. three-perf wasn't used because it isn't needed.
- [x] **T-12.4.3** Add a debug-draw helper for lines, spheres and arrows, used for trajectories, shot cones and wind (Dev). _3h_
  - `src/rendering/DebugDraw.ts` is available as `engine.debugDraw` (toggle with Alt+2). It's immediate-mode: `line`, `path`, `ray`, `arrow`, `circle`, `sphere`, `box`, `point` and `cone`. Each takes options for `color`, `duration` (seconds of real time, 0 = one frame) and `xray` (drawn on top of geometry). It uses fixed-capacity typed arrays with no per-frame allocation, two line batches (depth-tested and x-ray), the Debug render layer, and the engine flushes it right before rendering. It's a no-op while disabled (always disabled in production).
- [x] **T-12.4.4** Add a free-fly debug camera toggle (Dev). _2h_
  - `src/debug/FreeFlyCamera.ts` (Alt+3, or the View folder) switches the rig to the spectator camera, starting from the player's view. Controls: WASD or arrows, Q/E (or C/Space) for down/up, Shift for fast, right-drag to look, mouse wheel for speed. It uses real time, so it also works while paused, and it ignores keys typed into panel inputs. The movement math is in `FreeFlyController.ts` and has unit tests.
- [x] **T-12.4.5** Add a debug panel registry so each system can register its own parameters (Dev). _2h_
  - `src/core/debug/DebugRegistry.ts` is available as `engine.debug`. It offers chainable, typed controls (`number`, `boolean`, `text`, `color`, `select`, `monitor`, `button`), nested folders found or created by name, `remove()` for disposed systems, events the panel follows live, and `snapshot()` to export tuned values. It's a no-op when `__DEBUG__` is false, so game code can register parameters unconditionally.

### US-12.5: Automated testing `[M2]` 🟡 Partly done (2026-12-18): infrastructure complete, three tasks blocked by features not built yet (T-12.5.2, T-12.5.3, T-12.5.4)

- [x] **T-12.5.1** Set up Vitest with coverage reporting (Dev). _2h_
  - Done early, together with US-12.2 (2026-12-18): Vitest 5 plus `@vitest/coverage-v8`, config in `vite.config.ts`. Scripts: `npm test`, `npm run test:watch`, `npm run coverage` (text and HTML in `coverage/`). There are now 107 unit tests. Unit tests have their own `tsconfig.test.json`, which allows Node APIs, so app code stays browser-only.
- [ ] **T-12.5.2** Write unit tests for ballistics and shot patterns (Dev). _4h_
  - **Blocked by US-3.3** (the ballistics module doesn't exist yet). Write these tests together with T-3.3.1–T-3.3.4. Use `expectGolden()` (see T-12.5.3) for pattern spread over distance per choke, and seeded `Random` for pellet distribution.
- [ ] **T-12.5.3** Write unit tests for clay flight physics, using deterministic golden trajectories (Dev). _4h_
  - **Blocked by US-4.2** (clay physics doesn't exist yet). The infrastructure is ready: `src/test-utils/golden.ts` provides `expectGolden(name, data, { absolute, relative })`, which compares numeric series (such as x/y/z sampled every 0.1 s) with tolerance against `__golden__/<test>/<name>.json`. It writes the file on first run, fails in CI if a file is missing, and `npm run test:update` rewrites it. It has unit tests.
- [ ] **T-12.5.4** Write unit tests for scoring rules per discipline (Dev). _4h_
  - **Blocked by US-5.1, US-5.2 and US-6.1** (the discipline rules and scorecard don't exist yet). Write these tests together with T-5.1.1–T-5.1.3, T-5.2.1 and T-6.1.1.
- [x] **T-12.5.5** Write unit tests for the state machine and settings migration (Dev). _2h_
  - **State machine:** `src/core/StateMachine.test.ts` has 7 tests: hooks and payloads, invalid transitions, start rules, queued transitions, updates, and the full game flow including pause and retry. **Settings migration (done with US-12.7, 2026-12-18):** `src/core/settings/migrations.test.ts` has 9 tests (step order, partial chains, already current, data from a newer version, missing steps, chain validation, including the real `SETTINGS_MIGRATIONS` chain). `SettingsStore.test.ts` covers migrating v1 data to v2 and saving it, legacy data without a version, keeping newer-version data untouched, and falling back to defaults with a backup when a migration throws. `database.test.ts` checks an IndexedDB v1 to v2 upgrade that keeps existing data.
- [x] **T-12.5.6** Set up Playwright visual regression with fixed seeds and a fixed camera for key scenes (Dev/QA). _6h_
  - Playwright 1.66 (`playwright.config.ts`, `tests/visual/scenes.spec.ts`) runs 6 tests against `vite build --mode e2e`, an optimized build that includes the debug harness (output in `dist-e2e/`). Rendering uses SwiftShader at a 640×360 viewport with pixel ratio 1, in the installed Chrome (`PW_CHANNEL=chromium` uses Playwright's own browser). Test scenes live in `src/debug/testScenes/` (`primitives`, `benchmark`) and open with `?scene=<name>&seed=<n>`. The harness `window.__clayTest` stops the real-time loop and drives frames with synthetic time (`step`, `renderFrame`, `benchmark`). The tests cover baseline screenshots (including one after 120 simulated frames), seed determinism (same seed renders identically, a different seed differs), and a clear error for unknown scenes. Baselines are per OS in `tests/visual/__screenshots__/`, kept out of Git LFS. Only `win32` baselines exist, so CI runs this suite on a `windows-latest` runner (T-12.6.2). Scripts: `npm run test:visual` and `npm run test:visual:update`. The engine got a public `renderFrame()`, and `index.html` an empty favicon to avoid a 404. On its first run the suite **caught a real bug**: depth-tested debug lines didn't write depth, so the ground painted over them. Fixed in `DebugDraw.ts`, with a regression test added.
- [x] **T-12.5.7** Add a CI performance benchmark scene that records frame time and fails when it regresses beyond a threshold (Dev). _5h_
  - `tests/perf/benchmark.spec.ts` runs the `benchmark` scene: 300 meshes with 12 materials (270 draw calls after culling), 3000 instanced icosahedrons animated in fixed steps, and debug drawing, about 213k triangles. It runs 120 measured frames after 20 warmup frames. Each frame's time covers simulation, update, render and a GPU sync, and the test reports median, p95, mean and max. It fails if the median exceeds 1.3× baseline + 1 ms, if p95 exceeds 1.5× + 2 ms, or if the draw-call count changes. Baselines are stored per environment in `tests/perf/baseline.json` (`PERF_BASELINE_KEY`, default `<os>-<arch>`). Without a baseline the test skips with a warning. Results are attached as JSON to the report. Scripts: `npm run test:perf` and `npm run test:perf:update`. Verified: passes 3 runs in a row (66.8–69.3 ms on this machine), fails on a simulated 2× slowdown, and skips on an unknown machine. In CI (T-12.6.2) it runs with `PERF_BASELINE_KEY=ci-windows-latest` and skips until that baseline is recorded through the workflow's manual _update-perf-baseline_ run.

### US-12.6: Browser compatibility & deployment `[M1]` 🟡 Almost done (2026-12-18): live at https://clay-cok.pages.dev; only the manual real-device QA pass (T-12.6.4) remains

- [x] **T-12.6.1** Add WebGL2/WebGPU capability detection and an "unsupported browser" fallback page (Dev). _2h_
  - `src/core/capabilities.ts`: `detectCapabilities()` probes WebGL 2, software rendering (`failIfMajorPerformanceCaveat` plus the renderer name), GPU name, max texture size, texture compression families (ASTC/ETC2/BC7/S3TC) and float render targets. It never throws, and it has 5 unit tests with fake contexts. `detectWebGPU()` is async with a timeout, for T-10.5.5. `main.ts` checks before creating the engine and also catches renderer creation errors. Either way it shows `src/ui/UnsupportedScreen.ts`, a friendly page with fixes (update the browser, enable hardware acceleration, update drivers), a link to get.webgl.org, and collapsible technical details. `Game` now sets `<html data-game-state="...">` (`unsupported` on the fallback page). Verified in all 6 smoke-test browser setups.
- [x] **T-12.6.2** Set up a CI pipeline (GitHub Actions): lint, typecheck, test, build (Dev). _3h_
  - `.github/workflows/ci.yml` runs on pushes to `main`, on PRs, and manually. Jobs: `checks` (lint, format check, typecheck, unit tests with coverage artifact, ubuntu), `build` (production build with LFS checkout, `dist` artifact), and `browser` (windows-latest so the `win32` screenshot baselines apply: visual regression, smoke tests in 6 browser setups, perf benchmark). A manual run with _update-perf-baseline_ records the runner's perf baseline as an artifact. Node comes from the new `.nvmrc` (24), actions are pinned to current majors (checkout v7, setup-node v7, upload-artifact v7, download-artifact v8, github-script v9), and the npm cache plus a concurrency group cancel superseded runs. **Verified on GitHub (2026-12-18):** PR #1 and the merge to `main` (run 50288276660, commit `f4bff17`) pass all jobs. The first PR run found two CI-only problems, both fixed in `6feffb3`. Firefox on the GPU-less Windows runner refused WebGL 2, so the `smoke-firefox` project now enables `webgl.force-enabled`. The header check also ran before the new deployment was fully live; `deploy:check` now retries and reports failed checks as GitHub annotations and a job summary. The perf benchmark skips in CI until a `ci-windows-latest` baseline is recorded (manual workflow run with _update-perf-baseline_). actionlint and action-validator couldn't be run in this environment, so the workflow was validated by YAML parsing, structural checks and real runs.
- [x] **T-12.6.3** Set up CD to static hosting (Netlify / Cloudflare Pages) with preview deploys for each PR (Dev). _3h_
  - **Verified live (2026-12-18).** Production: **https://clay-cok.pages.dev** (Cloudflare assigned `clay-cok` because `clay.pages.dev` was taken). It deployed from `main` at `f4bff17`, passes all 10 `deploy:check` checks (including Brotli), is indexable, and boots to the menu in headless Chrome with WebGL 2, no errors, no debug UI and no `window.clay`. PR preview: PR #1 got a sticky bot comment with the commit URL (`https://<hash>.clay-cok.pages.dev`) and the branch alias (`https://<branch>.clay-cok.pages.dev`), both passing 10/10 header checks, with `noindex` added automatically by Cloudflare. The Cloudflare secrets were added by the repo owner, and a custom domain can be added later in Cloudflare. The `deploy` job in `ci.yml` (Cloudflare Pages, chosen 2026-12-18) runs after `checks` and `build`. It created the Direct Upload project `clay` on the first run and is idempotent after that. It deploys with `cloudflare/wrangler-action@v4`, using the wrangler version pinned in package.json (4.176.0): `main` goes to production, and PRs and branches get preview deployments. GitHub environments (`production` and `preview`) show the URL, and a sticky PR comment lists the commit and branch preview URLs. `deploy:check` then verifies the live headers. Same-repo PRs only, because forks don't get secrets. Without the secrets the job is skipped with a notice. Setup steps are in the README, under "CI and deployment": a token with **Account → Cloudflare Pages → Edit**, plus `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets.
- [ ] **T-12.6.4** Run a cross-browser smoke test on Chrome, Edge, Firefox, Safari, iOS Safari and Android Chrome (QA). _4h_
  - **Automated part done:** `tests/smoke/boot.spec.ts` (`npm run test:smoke`, also in CI) runs against the production build in Chrome, Edge, Firefox, WebKit, Android emulation (Pixel 7) and iOS emulation (iPhone 15) locally; CI runs the Chrome project only (`npx playwright test --project=smoke-chrome`). It checks booting to the menu with WebGL 2, no console errors or failed requests, no debug UI and no `window.clay` in production, and the fallback page without WebGL 2. **12/12 pass locally and in CI** (windows-latest, on PR #1 and `main`). **Still pending:** a manual pass on real Safari (macOS), a real iPhone and a real Android phone, using the checklist in `docs/qa/cross-browser-checklist.md` against https://clay-cok.pages.dev or a PR preview. WebKit and emulation aren't the real devices. Tick this box when the results table there is filled in.
- [x] **T-12.6.5** Set cache headers and compression (Brotli) for assets (Dev). _1h_
  - `public/_headers` (Cloudflare Pages format, also read by Netlify) sets: HTML `no-cache`; hashed build output `public, max-age=31536000, immutable`; game assets `public, max-age=3600, stale-while-revalidate=86400`; plus `nosniff`, `Referrer-Policy` and `Permissions-Policy` (microphone allowed for voice "Pull!"). To make long caching safe, Vite's hashed output moved from `/assets/` to `/static/` (`build.assetsDir`), so `/assets/` holds only game assets. Brotli is applied by Cloudflare automatically, so no pre-compression is needed. `npm run deploy:check -- <url>` checks headers and compression (with retries for fresh deploys). `npm run preview:pages` emulates Cloudflare Pages locally (wrangler); all 10 checks pass there, including `content-encoding: br`. **Verified live:** 10/10 on production (https://clay-cok.pages.dev) and on both PR #1 preview URLs, with JavaScript served as `content-encoding: br`. The CI deploy job now runs this check on every deployment.

### US-12.7: Settings persistence `[M1]` ✅ Done (2026-12-18)

- [x] **T-12.7.1** Write `SettingsStore`, a typed settings model with defaults (Dev). _3h_
  - `src/core/settings/schema.ts` is a small schema format (`number` with min/max/step, `boolean`, `oneOf`, `color`). The settings TypeScript type, the defaults and validation all come from one schema, so they can't drift apart. `settingsSchema.ts` defines the game's sections: **graphics** (preset, maxPixelRatio, dynamicResolution, postProcessing, fov), **audio** (master/effects/ambient/ui/voice, hearingProtection), **controls** (mouse and mounted sensitivity, invertY, gamepadDeadzone), **gameplay** (crosshair, lowGunStart, maxReleaseDelay, voicePull) and **accessibility** (uiScale, clayColor, highContrastTargets, recoilIntensity, cameraShake, motionBlur, subtitles), each linked to its story. In `src/core/settings/SettingsStore.ts`, `set(section, patch)` clamps and rounds numbers and ignores invalid values and unknown keys with a warning. It also offers `get` and `reset(section?)`, returns frozen snapshots, and `createSettingsStore()` builds the game's store. Available as `engine.settings`. The debug panel's new **Settings** folder is generated from the schema, so every setting is editable in dev builds, persists, and has "reset all" and "log" buttons. It replaces the old pixel-ratio and FOV controls.
- [x] **T-12.7.2** Write persistence to localStorage (settings) and IndexedDB (stats, replays), using `idb` (Dev). _3h_
  - **Settings:** saved to localStorage key `clay.settings` as `{ version, settings }`, 300 ms after the last change (so slider drags don't spam storage), and flushed on `pagehide` or when the tab is hidden. `src/core/storage/keyValueStorage.ts` probes localStorage and falls back to memory when it's blocked. Failed writes (for example a full quota) keep settings in memory and set `persistent = false`. **IndexedDB:** `src/core/storage/database.ts` uses `idb` 8.0.4 with typed stores `scores` (indexes by discipline and venue, and by date), `stats` and `replays` (by date). `GameDatabase` provides `addScore`/`topScores` (highest first, earlier date wins ties), `getStat`/`putStat`/`incrementStat` (transactional) and `saveReplay` (prunes the oldest beyond count and byte limits, never the new one) plus `listReplays`/`getReplay`/`deleteReplay`. `openGameDatabase()` resolves to `undefined` where IndexedDB is unavailable, and closes itself when another tab needs to upgrade. It's ready for US-6.x and not opened at startup yet (no consumers). It has 5 tests using `fake-indexeddb`.
- [x] **T-12.7.3** Add a schema version and a migration framework (Dev). _2h_
  - `src/core/settings/migrations.ts`: `runMigrations()` applies `{ from, migrate }` steps in order and throws on a gap. Data from a newer game version (for example after a rollback) is flagged instead of wiped. `validateMigrations()` checks the chain is complete, and a test runs it on the real chain. Settings: `SETTINGS_VERSION = 1` with an empty `SETTINGS_MIGRATIONS` and a documented example. On load, the store migrates and sanitizes data, then rewrites the cleaned result. Data without a version envelope is treated as v1. Corrupt JSON or a failing migration falls back to defaults and keeps the raw data in `clay.settings.corrupt`. Newer-version data keeps the values this version understands and isn't overwritten until the player changes something. IndexedDB: `DB_UPGRADES[n]` upgrades version n to n+1, and `DB_VERSION` is the list's length. Verified with a v1 to v2 upgrade test that keeps data.
- [x] **T-12.7.4** Add reactive subscriptions so systems update when settings change (Dev). _2h_
  - `settings.subscribe((next, prev) => ...)` runs on real changes only, isolates listener errors, and returns an unsubscribe function. `settings.select(selector, listener, { immediate, equals })` fires only when the selected value changes; `immediate` applies the current value at startup. Unchanged sections keep their object identity, so selectors stay cheap. **First use, in the Engine:** `graphics.maxPixelRatio` drives renderer resolution (the old `setMaxPixelRatio()` is gone, and `VITE_MAX_PIXEL_RATIO` is now a hard upper limit) and `graphics.fov` drives the player camera. Verified in the running dev build: FOV 70→85 and pixel ratio 1→0.5 were applied immediately and saved, and reset restored both. **Browser tests:** `tests/smoke/settings.spec.ts` checks the production build in all 6 browser setups: stored pixel ratio is applied, out-of-range values are repaired and re-saved, and corrupt data boots with defaults plus a backup. 18/18 pass, after a re-run of one WebKit case that hit a Windows file lock on a Playwright trace file.

---

## Epic 1: Photorealistic Environment

### US-1.1: Realistic terrain `[M1]` ✅ Done (2026-12-18)

- [x] **T-1.1.1** Create or source a 1 km² heightmap (16-bit PNG/RAW) for the first venue (Art). _4h_
  - Generated by `scripts/generate-terrain.ts` (`npm run terrain:generate`), which is seeded and reproducible (seed 20261218). It writes `assets-src/terrain/countryside/`: `terrain_countryside_Height.png` (1025×1025, 16-bit grayscale, 1 m per sample, 0–120 m range), `_Splat.png` (R = dirt, G = gravel), `_Macro.png` (tileable variation) and `terrain_countryside.json` (size, height scale, layers and tiling). The layout puts a flat shooting ground at 20 m in the centre (radius about 90 m), rolling meadows around it, hills rising to the north (the shooting direction) with rocky outcrops, a car park in the south and a winding gravel path to the ground. Height range 13–77 m. The design was iterated with a hill-shaded preview (`--preview`) to get English countryside rather than alpine crags.
- [x] **T-1.1.2** Write chunked terrain mesh generation from the heightmap (Dev). _6h_
  - `src/environment/terrain/Terrain.ts` uses one shared 32×32-quad grid, drawn instanced once per selected node, with per-instance origin, size and LOD. The vertex shader reads heights from an R32F texture using `texelFetch` and manual bilinear filtering, identical to the CPU height query. Normals come per pixel from an RGBA8 normal map computed from the heightmap. The heightmap is decoded exactly by `png16.ts`, a 16-bit grayscale PNG decoder built on the native `DecompressionStream` (browsers' `<img>`/canvas only give 8 bits). Loading is in `loadTerrain.ts`, and `terrainDefinition.ts` validates the JSON. The loader gained a `binary` asset type.
- [x] **T-1.1.3** Add terrain LOD (chunk LOD or CDLOD) with geomorphing to avoid popping (Dev). _10h_
  - `cdlod.ts` implements CDLOD (Strugar 2009) with 6 levels (32 m to 1024 m nodes), a range per level of LOD-0 range × 2^k (default 64 m), frustum culling against a min/max height pyramid, and an allocation-free selection buffer. The vertex shader morphs odd vertices onto the coarser grid between 70% and 100% of each level's range, so neighbouring levels meet without cracks or popping. Unit tests check full coverage without overlap, fine-near/coarse-far selection, neighbours within one level (the crack-free condition), culling and overflow. Visually: LOD and wireframe views show continuous transitions; about 25–40 nodes (50–80k triangles, 3 draw calls) from the stand.
- [x] **T-1.1.4** Write a custom terrain shader (`onBeforeCompile` or TSL) with 4-layer splat-map PBR blending (Dev). _8h_
  - `TerrainMaterial.ts` is a `MeshStandardMaterial` with `onBeforeCompile` injection, so it keeps three.js lighting, fog and tone mapping. The layers are grass, dirt, gravel and rock, with albedo, normal and ORM each packed into a `DataArrayTexture` (3 samplers instead of 12; images decoded without color management so data maps stay exact). Weights combine the splat map, slope and height. Height-based blending uses AO as a height proxy for crisp, natural transitions. The world-space detail normal is built from the terrain normal plus the blended layer normals. Roughness and AO come from ORM, and per-layer tints are available (grass defaults to greener, because the source texture is yellow at avg sRGB 151,131,89, as measured). A matching `depthMaterial` is ready for shadows. TSL wasn't used because `WebGLRenderer` doesn't run node materials.
- [x] **T-1.1.5** Add automatic blending based on slope and height (rock on steep slopes) (Dev). _3h_
  - Rock appears on slopes from 30° to 42° and above 62–78 m, dirt on slopes from 22° to 34°, all broken up by macro noise. The defaults were tuned with the layer-weight debug view. The first version put dirt stripes on the banks around the flattened shooting ground, which was fixed by raising the dirt slope range and shrinking the splat wear patches.
- [x] **T-1.1.6** Add anti-tiling: macro variation texture and stochastic/hex tiling (Dev). _5h_
  - Macro variation is a tileable 512² noise texture over 160 m that modulates brightness (strength 0.6). Stochastic tiling uses Inigo Quilez's technique 3: two lookups with offsets picked by noise, blended with a contrast-aware weight, applied to albedo, normal and ORM with the same offsets so normals stay valid. Both can be switched off for low-end devices. A close-up shows no visible repetition.
- [x] **T-1.1.7** Source and prepare PBR texture sets for grass, dirt, gravel and rock (albedo, normal, ORM) (Art). _4h_
  - From Poly Haven, all CC0 and recorded in `docs/assets-licenses.md`: **leafy_grass** (2 m), **brown_mud_dry** (1.3 m), **floor_pebbles_01** (3 m) and **mossy_rock** (3 m, chosen over aerial_rocks_02, whose 50 m tile is too blurry up close). Each has 2K diffuse, `nor_gl` and `arm` maps, where `arm` matches our ORM packing. They're stored in `assets-src/terrain/layers/` under the guideline names. The pipeline was extended: standalone textures with a map suffix become WebP, color maps lossy at q90 and data maps near-lossless at q40 (max ±4/255 per channel, measured; lossy WebP produced errors up to 70/255 on normals). A `_pipeline.json` sets 1024 px for terrain layers. Result: 41.4 MB of sources became 8.9 MB of textures, about 11 MB including the terrain maps.
- [x] **T-1.1.8** Write a height query API (`getHeightAt(x, z)`) for placing objects and testing fragment ground collisions (Dev). _2h_
  - `TerrainData` provides `getHeightAt` (bilinear, matching the GPU), `getNormalAt`, `getSlopeAt`, `getHeightRange` and `contains`, with positions clamped to the edge. `TerrainSystem.getHeightAt(x, z)` is the entry point for game code. Verified live: the stand height is 20.07 m and the camera stands exactly on it. It has unit tests.
- [x] **T-1.1.9** Add debug GUI controls for blend thresholds and tiling scale (Dev). _1h_
  - The **Terrain** folder has: view (shaded, LOD, layer weights, normals), wireframe, freeze LOD, LOD-0 range, morph start, and a node count. **Blending:** rock and dirt slope ranges, rock height range, height-blend contrast. **Layer tints.** **Tiling:** stochastic toggle, macro scale and strength, tile size per layer. That's 19 tunable values, verified live: toggling "stochastic tiling" in the panel updated the shader. The folder is removed when the terrain unloads.
- **Dep:** T-2.1.1, T-12.3.4. **Note:** US-1.1 was built before US-2.1 with temporary lights. **US-2.1 (2026-12-18) has now replaced them** with HDR sky lighting, cascaded sun shadows (the terrain casts and receives through its `depthMaterial`; shadow casting only covers the nodes selected for the view) and tone mapping. US-1.4 replaces the fog with aerial perspective.
- **Tests:** 19 unit tests (PNG decoder against sharp-encoded files and the shipped heightmap, height and normal queries, CDLOD, definition parser). Visual baselines `terrain` and `terrain-lod`. The production build loads and renders the terrain in all 6 smoke-test browser setups (30/30). **CI:** the new composite action `.github/actions/lfs-public-assets` downloads only `public/assets/**` LFS files, cached by content, in the checks, build and browser jobs.
- **Follow-ups:** KTX2 texture arrays once KTX-Software is installed (GPU memory; currently about 64 MB with mips), triplanar mapping for steep rock, and a terrain perf benchmark.

### US-1.2: Shooting stands & range structures `[M1]` ✅ Done (2026-12-18)

- [x] **T-1.2.1** Write the range layout spec: ISSF/NSSA dimensions for trap and skeet fields (UX/Dev). _3h_
  - [`docs/range-layout.md`](./range-layout.md): trap line 15 m from the bunker, five 1 m stations at 3 m spacing; skeet houses 38.4 m apart (21 yd semicircle radius 19.2 m), high-house window 3.05 m and low-house window 1.07 m, seven arc stations plus station 8 midpoint. Coordinates match `layout.json`.
- [x] **T-1.2.2** Model the trap house (bunker) with LOD0–LOD2 (Art). _10h_
  - `assets-src/struct/struct_trap_house/` — 14 × 3.2 m concrete bunker with overhanging mossy roof, dark 13.2 m firing slot, rusted metal hatch/lips, safety stripe; LOD0–LOD2 (768 tris total before LOD selection).
- [x] **T-1.2.3** Model the skeet high house and low house (Art). _12h_
  - `struct_skeet_high` (3.05 m window) and `struct_skeet_low` (1.07 m window), timber walls with painted trim and rusted gable roofs, LOD0–LOD2.
- [x] **T-1.2.4** Model the shooting stations: wooden stand, gun rest, station number markers, cage (Art). _8h_
  - `struct_shooting_station` (1.2 m plank deck, cage posts/rails, front gun-rest bracket; LOD0–LOD2) and `prop_station_marker_1..8` (numbered plate markers; LOD0–LOD1).
- [x] **T-1.2.5** Model props: fencing, benches, shell bins, signage, clay boxes (Art). _10h_
  - `prop_fence`, `prop_bench`, `prop_shell_bin`, `prop_signage`, `prop_clay_box`, each with LOD0–LOD1.
- [x] **T-1.2.6** Texture all models with wear: weathered wood, rust, moss, dirt (Substance or a similar tool) (Art). _12h_
  - Six procedural PBR sets generated in Blender (`M_weathered_wood`, `M_rusted_metal`, `M_concrete_mossy`, `M_clay_orange`, `M_clay_black`, `M_painted_white`) with BaseColor/Normal/ORM and glTF occlusion hookup; solid materials for dark interiors/number paint.
- [x] **T-1.2.7** Add broken-clay debris decals and scatter meshes around the field (Art). _4h_
  - `fx_clay_debris`: orange/black flat debris patches plus 3D shards; 27 scatter clusters laid out across the trap and skeet grounds with seeded rotations/scales.
- [x] **T-1.2.8** Write a layout loader that places structures from a JSON venue file (Dev). _4h_
  - `schemas/venue-layout.schema.json`, `src/environment/layout/VenueLayout.ts` (`parseLayout`, `buildLodInstance` → `THREE.LOD` at 0/30/80 m, `VenueLayoutSystem`) and `venues/countryside/layout.json` (81 items); wired into `loadPreviewVenue()`. Unit tests plus e2e runtime check.
- [x] **T-1.2.9** Run all assets through the optimization pipeline and validate real-world scale (Art/Dev). _2h_
  - `npm run assets:optimize`: 18 range GLBs, ~46.3 MB source → 14.9 MB optimized (Meshopt + WebP fallback because `ktx` is not installed; release builds need KTX2). `_pipeline.json` now caps prop/fx textures at 256 px and applies folder config to GLBs. Dimensions follow the layout spec (1 unit = 1 m, pivot bottom-centre, front −Y in Blender).
- **Dep:** T-12.3.3, T-1.1.8.
- **Assets builder:** `tools/blender/scripts/build_range_assets.py` (reproducible in Blender 5.3, exports GLBs + procedural texture sources).

### US-1.3: Dense vegetation `[M1]` ✅ Done (2026-12-18)

- [x] **T-1.3.1** Write an instanced grass system (`InstancedMesh`) in chunks around the camera (Dev). _10h_
  - `GrassSystem` (`src/environment/vegetation/GrassSystem.ts`): 25 × 16 m chunk pool (5×5 grid) follows the camera cell; each chunk is one `InstancedMesh` of single-quad blades with deterministic per-cell positions from a cell hash. Chunks rebuild only when the camera crosses a 16 m boundary.
- [x] **T-1.3.2** Write a grass shader with a wind sway vertex animation and fake translucency (Dev). _6h_
  - `GrassMaterial` (`MeshStandardMaterial` + `onBeforeCompile`): height-weighted wind bend along `uWindDirection` using shared uniforms, cross-wind flutter, per-blade tint, fake translucent rim term. Grass chunks cast and receive CSM shadows; a wind-matched `MeshDepthMaterial` keeps shadows swaying with the blades.
- [x] **T-1.3.3** Add a grass density map so grass is excluded from paths and stand areas (Dev). _3h_
  - `scripts/generate-vegetation.ts` (`npm run vegetation:generate`) writes `terrain_countryside_VegetationMask.png` 1024² RGBA (1 m/texel): R grass / G tree / B bush; grass excluded from gravel/dirt paths, steep rock and structure/prop footprints from `layout.json` with a safety margin so bilinear sampling leaves zero grass at stations/benches/fences (no blades poking through meshes). `VegetationMask` samples bilinearly; unit tests check station/bench/path exclusion and ring density.
- [x] **T-1.3.4** Fade grass out with distance and dither it to avoid hard edges (Dev). _2h_
  - Fragment shader discards with interleaved-gradient dithering between `uGrassFadeStart`/`uGrassFadeEnd`, tuned per quality preset.
- [x] **T-1.3.5** Source or model 3–5 tree species with LOD0–LOD2 (Art). _16h_
  - Blender script `tools/blender/scripts/build_vegetation_assets.py` builds four trees (`veg_tree_oak`, `veg_tree_birch`, `veg_tree_poplar`, `veg_tree_pine`) plus `veg_bush_hawthorn`, each with LOD0–LOD2 and procedural PBR bark/leaf texture sets (leaf cards have alpha). Exported GLBs: 5, ~5.7 MB optimized with Meshopt + WebP.
- [x] **T-1.3.6** Generate tree impostors (octahedral or billboard) for the far distance (Art/Dev). _8h_
  - 256×512 RGBA billboard silhouettes per tree species in `assets-src/veg/impostors/` (WebP output), used by `Sprite` LOD at 180 m and an instanced camera-facing billboard ring (235–430 m) with a custom vertex shader.
- [x] **T-1.3.7** Write a tree and bush scatter system (Poisson disk, driven by a mask) (Dev). _5h_
  - `PoissonScatter.ts` (Bridson Poisson-disk with mask acceptance, seeded/deterministic) and `TreeScatterSystem.ts` scatter near LOD trees (84 m ring, 0/45/110 m LODs), far billboards and bushes; 15 hand-placed T-1.3.5 trees sit close to the range behind the firing line and on the flanks, outside the trap/skeet shooting lanes and structures. Unit tests verify determinism/min-distance/mask; e2e checks close range trees.
- [x] **T-1.3.8** Write the foliage material: alpha-to-coverage, two-sided, translucency, wind on branches (Dev). _6h_
  - `FoliageMaterial.ts` clones GLTF materials; leaf materials set `alphaTest 0.35`, `alphaToCoverage`, `DoubleSide`, no alpha blend; bark/leaf get height-weighted wind sway + leaf flutter and a view-angle translucency approximation.
- [x] **T-1.3.9** Write the global `WindSystem` (direction, strength, gust noise) as shared uniforms (Dev). _3h_
  - `WindSystem` registered in `Game`; shared uniforms `uWindTime/uWindDirection/uWindStrength/uWindGust`; compass direction, speed, bounded deterministic `gustAt()`, debug **Wind** folder.
- [x] **T-1.3.10** Profile and tune the density budget for each quality preset (Dev). _3h_
  - `VegetationBudget.ts`: low/medium/high/ultra grass budgets (20k/50k/**100k**/140k blades), fade ranges, near trees (20/45/70/90), far billboards (90/160/260/380) and bushes (16/32/48/60); `custom` → high. Debug **Grass**/**Trees** folders monitor active counts. Local High screenshot: 166–257 draw calls, ~535–635k tris.
- **Dep:** T-1.1.8.
- **Docs:** [`docs/vegetation.md`](./vegetation.md); e2e runtime test `tests/e2e/vegetation.spec.ts`.

### US-1.4: Distant scenery & skyline `[M1]`

- [ ] **T-1.4.1** Source a high-resolution HDRI (16k EXR) for the venue's sky (Art). _1h_
  - **Partly done in US-2.1:** a 2K HDR of the same sky (Poly Haven `kloofendal_48d_partly_cloudy_puresky`, CC0) lights the scene and is used as the background for now. Still needed: the high-resolution version (or a procedural sky, T-1.4.2) for a crisp background.
- [ ] **T-1.4.2** Write a procedural sky option (physical atmospheric scattering, extending three.js `Sky` or a custom version) (Dev). _6h_
- [ ] **T-1.4.3** Model distant hills and forest-line backdrop meshes (Art). _6h_
- [ ] **T-1.4.4** Add an aerial perspective/fog shader that blends to the sky color (Dev). _4h_
- [ ] **T-1.4.5** Check every station for visible world edges and fix any gaps (QA/Art). _2h_

### US-1.5: Multiple shooting locations `[M2 for venue 2, M3 for the rest]`

- [ ] **T-1.5.1** Write the venue definition schema (terrain, vegetation set, sky preset, ambient audio, layout) (Dev). _3h_
- [ ] **T-1.5.2** Write the venue loader/unloader, disposing GPU resources to prevent leaks (Dev). _5h_
- [ ] **T-1.5.3** Build a venue selection UI with thumbnails (UX/Dev). _4h_
- [ ] **T-1.5.4** Build venue 2, an alpine valley: terrain, vegetation, sky, layout (Art). _40h_
- [ ] **T-1.5.5** Build venue 3, a desert range (Art). _40h_ `[M3]`
- [ ] **T-1.5.6** Build venue 4, a coastal cliff (needs US-1.7) (Art). _40h_ `[M3]`
- **Dep:** T-12.3.5, T-8.4.x.

### US-1.6: Ambient life & details `[M2]`

- [ ] **T-1.6.1** Model a windsock and flags and animate them from `WindSystem` (vertex shader or cloth approximation) (Art/Dev). _5h_
- [x] **T-1.6.2** Add spent shell ejection physics with pooling and a lifetime cap (Dev). _3h_
  - `SpentShellSystem` (`src/gameplay/SpentShellSystem.ts`, registered as `game.spentShells`): listens for `weapon:eject` from the shotgun `eject` clip, spawns 12-gauge hulls (red plastic hull + brass base) from the receiver with deterministic ejection velocity/spin, simulates gravity + drag + tumble + terrain bounce (restitution 0.3, ground friction 0.58) at 120 Hz, and settles casings flat on `TerrainSystem.getHeightAt()`. Uses `ObjectPool` (max 24, prewarm 8); oldest resting casing is recycled when full. Lifetime cap 30 s with 1.5 s scale-out fade before returning to pool. Debug **Shells** folder monitors active/resting/free/spawned/pool size and has a test eject button. Unit tests cover fall/bounce/settle, pooling cap/recycling, fade/lifetime and empty ejections; e2e weapon test verifies 2 casings settle near the stand after reload.
- [ ] **T-1.6.3** Add ambient particle systems (dust motes, pollen, leaves) configured per venue (Dev). _4h_
- [ ] **T-1.6.4** Add birds flying in the far distance (boids, flocks of instanced meshes) (Dev). _5h_

### US-1.7: Water & reflections `[M3]`

- [ ] **T-1.7.1** Write a water shader: animated normals, Fresnel, refraction, depth-based color (Dev). _8h_
- [ ] **T-1.7.2** Add planar reflections (`Reflector`) or SSR, depending on the quality preset (Dev). _5h_
- [ ] **T-1.7.3** Add a splash particle effect when fragments hit water (Dev). _2h_
- [ ] **T-1.7.4** Add shoreline foam and wet sand blending (Dev/Art). _4h_

---

## Epic 2: Lighting, Atmosphere & Weather

### US-2.1: Physically based lighting `[M1]` ✅ Done (2026-12-18)

- [x] **T-2.1.1** Configure the renderer: sRGB output, ACES/AgX tone mapping, exposure, physically correct units (Dev). _2h_
  - The engine uses sRGB output, three.js physical light units (the default since r155), PCF shadows (`PCFSoftShadowMap` was removed in r186; softness comes from `shadow.radius`) and **Khronos PBR Neutral** tone mapping. Neutral was chosen after comparing all three side by side on the terrain: AgX washed out the grass and sky, ACES pushed greens toward lime, and Neutral kept material hues while still rolling off the sun and clouds. AgX and ACES stay selectable in the debug panel. **Exposure is metered, not guessed:** `middleGrayExposure()` sets it so an 18% gray card lying flat in the sky's light renders as scene-linear 0.18. New settings: `graphics.exposureCompensation` (±3 EV) and `graphics.shadows`.
- [x] **T-2.1.2** Add HDRI → PMREM environment map generation and scene environment lighting (Dev). _2h_
  - The sky is Poly Haven **kloofendal_48d_partly_cloudy_puresky**: CC0, 2K HDR, 21 EV unclipped (sun peak 73,503). `loadSkyEnvironment()` parses it (HDRLoader with FloatType), analyses it, **removes the sun disk** from the copy used for image-based lighting (the sun becomes a DirectionalLight with shadows, so it isn't counted twice), converts both copies to half-float equirect textures (filterable in core WebGL2) and prefilters the sunless one with PMREM for `scene.environment`. The original, with the sun, becomes `scene.background`. The fog color comes from the measured horizon radiance. Parsing and analysis take about 0.2 s.
- [x] **T-2.1.3** Set up the directional sun light, matched to the HDRI's sun direction (Dev). _2h_
  - `skyAnalysis.ts` finds the brightest pixel, refines it to a luminance-weighted centroid, and integrates the radiance above the surrounding sky over the sun disk (the excess × solid angle). That gives **direction, color and irradiance in the HDRI's own units**, so sun and sky are balanced exactly as in the photo. It measured a **sun elevation of 48.0°** on an HDRI named "48d", with sun 4.45 versus sky 1.51 irradiance (about 69% direct light on flat ground). Verified that the light direction matches the visible sun in the background and the shadow directions in a top-down view with a debug arrow. The debug panel can override azimuth and elevation.
- [x] **T-2.1.4** Add cascaded shadow maps (`three/addons/csm`), with cascades tuned for the range (Dev). _6h_
  - `CascadedSun.ts` wraps three.js CSM. CSM's `setupMaterial` overwrites `onBeforeCompile` and its `dispose` deletes it, which would break the terrain shader, so the wrapper chains both hooks and restores the originals on dispose. Every lit material is patched automatically (otherwise each cascade light would add its full intensity). Quality presets: **high** has 4 cascades, 2048², 450 m, with splits at 3/10/30/100%; **medium** 3, 2048², 300 m; **low** 2, 1024², 150 m; **off** is a plain unshadowed sun. Presets switch live from settings. CSM's "practical" split put the first cascade at about 56 m (±80 m wide, 8 cm texels); the custom splits make it 38.6 m wide (**1.9 cm texels**). There are 8 tests covering hook chaining and restore, re-patching on quality change, bias conversion and cascade fit.
- [x] **T-2.1.5** Tune soft shadows (PCF/PCSS), bias and normal bias so there is no acne or peter-panning (Dev). _3h_
  - **Bug found with the calibration scene:** spheres resting on the ground cast no shadow. Depth bias is in normalized depth, and over a 1–3000 m shadow range a bias of -0.0002 meant about **0.6 m**. Biases are now set in physical units and converted per cascade: depth 0.02 m divided by the cascade depth range, and normal offset 1.2 × the cascade texel size. The shadow far plane is margin + 2.5 × shadow distance instead of 3000 m. PCF radius is 1.5 texels; 2.5 showed visible noise without temporal AA. Result: grounded shadows with no acne on the terrain slopes or the calibration objects. Bias controls are in the debug panel (metres and texels).
- [x] **T-2.1.6** Create a material calibration scene (gray card, chrome ball, color checker) to validate PBR (Dev/Art). _3h_
  - `/?scene=calibration` (`src/debug/testScenes/calibration.ts`) has an 18% gray card lying flat (the metering reference), upright 18% / 90% / 4% cards, diffuse gray, chrome, rough gold and glossy red spheres, and an X-Rite ColorChecker (24 patches, standard sRGB values) on an 18% ground, all under the real sky lighting. A visual baseline plus an **automatic exposure check**: the test reads the gray card's rendered pixel, measured at **sRGB 109, 112, 118** against an ideal of 118 (the slight blue is real skylight; no white balance is applied).
- **Verified:** 185 unit tests (16 new). Visual 8/8 with new `calibration` and updated `terrain` baselines (primitives and benchmark are unchanged, since Neutral is near identity in their range). Smoke tests 30/30, with CSM and terrain shaders compiling in Chrome, Edge, Firefox, WebKit and mobile emulation. The perf benchmark passes (68.4 ms median). On the venue (Intel Arc): 60 fps at the display's limit, 8 draw calls, about 400k triangles including 4 shadow cascades. Settings switch shadows live, and +1 EV doubles exposure.
- **Shadows follow-up (fixed):** objects added after US-2.1 weren't casting/receiving CSM shadows. `VenueLayoutSystem` now enables `castShadow`/`receiveShadow` on every placed structure/prop mesh, and `TreeScatterSystem` enables shadow casting on all tree LOD levels and bushes (not just LOD0), so visible range objects and trees cast shadows in the cascades.
- **Follow-ups:** a high-resolution sky background (US-1.4), sun and shadow from time of day (US-2.3), shadow casting for terrain outside the view (separate LOD selection for the shadow cameras), and contact shadows / ambient occlusion (US-2.2).

### US-2.2: Post-processing pipeline `[M1]`

- [ ] **T-2.2.1** Integrate the `postprocessing` library (pmndrs) or the three.js `EffectComposer` / TSL post nodes (Dev). _3h_
- [ ] **T-2.2.2** Add SSAO/GTAO (N8AO or similar) (Dev). _3h_
- [ ] **T-2.2.3** Add bloom with threshold tuning for highlights and the sun (Dev). _2h_
- [ ] **T-2.2.4** Add color grading with LUT support, plus authoring a default LUT for each venue (Dev/Art). _4h_
- [ ] **T-2.2.5** Add anti-aliasing (SMAA default, TAA option with jitter and reprojection) (Dev). _6h_
- [ ] **T-2.2.6** Add a vignette and optional chromatic aberration (Dev). _1h_
- [ ] **T-2.2.7** Add depth of field that turns on when the gun is mounted (focus on the target distance) (Dev). _4h_
- [ ] **T-2.2.8** Add a lens flare toward the sun (occlusion-tested) (Dev). _3h_
- [ ] **T-2.2.9** Add optional motion blur (camera only) (Dev). _3h_
- [ ] **T-2.2.10** Connect each effect toggle to `SettingsStore` (Dev). _2h_

### US-2.3: Time of day `[M2]`

- [ ] **T-2.3.1** Write the `TimeOfDay` system: sun azimuth and elevation from the time value (Dev). _3h_
- [ ] **T-2.3.2** Add sky/HDRI blending or a procedural sky driven by sun position (Dev). _5h_
- [ ] **T-2.3.3** Add gradients for light color, intensity, fog color and exposure over the day (Dev). _3h_
- [ ] **T-2.3.4** Create presets for dawn, midday, golden hour and dusk (Art). _3h_
- [ ] **T-2.3.5** Add sun glare and visibility tuning for low sun (Dev). _2h_

### US-2.4: Dynamic weather `[M2]`

- [ ] **T-2.4.1** Write the `WeatherSystem` state model (clear, overcast, rain, fog) with transitions (Dev). _4h_
- [ ] **T-2.4.2** Add layered/volumetric cloud rendering (raymarched or noise-textured layers) (Dev). _12h_
- [ ] **T-2.4.3** Add an overcast lighting profile (softer shadows, lower contrast, a different IBL) (Dev). _3h_
- [ ] **T-2.4.4** Add GPU rain particles that follow the camera (Dev). _4h_
- [ ] **T-2.4.5** Add a wet-surface shader (darker albedo, lower roughness, puddle mask) (Dev). _6h_
- [ ] **T-2.4.6** Add height and exponential fog (Dev). _2h_
- [ ] **T-2.4.7** Connect wind settings to `WindSystem` and clay physics (Dev). _2h_
- [ ] **T-2.4.8** Add weather selection to the pre-round setup UI (UX/Dev). _2h_

### US-2.5: Volumetric atmosphere `[M3]`

- [ ] **T-2.5.1** Add screen-space god rays (radial blur from the sun's position) (Dev). _4h_
- [ ] **T-2.5.2** Tune aerial perspective to match each venue (Art). _2h_

---

## Epic 3: Shotgun & Shooting Mechanics

### US-3.1: First-person shotgun view `[M1]` ✅ Done (2026-12-18)

- [x] **T-3.1.1** Model a high-detail over-and-under shotgun, including first-person hands/gloves (Art). _24h_
  - `tools/blender/scripts/build_weapon_asset.py` builds `weapon_shotgun_ou` in Blender: stacked blued over/under barrels with rib, beads, muzzle bores and fore-end; receiver with side plates, hinge pin, top lever and trigger guard; walnut wrist/comb/butt with recoil pad; gloved right hand on the wrist and gloved left hand + forearms on the fore-end (4,244 tris, 6 materials). Exported to `assets-src/weapons/weapon_shotgun_ou/` and optimized to `public/assets/weapons/weapon_shotgun_ou/weapon_shotgun_ou.glb` (3.16 MB).
- [x] **T-3.1.2** Texture it with PBR: engraved receiver, walnut stock, blued barrels (Art). _12h_
  - Procedural PBR sets in `assets-src/materials/_textures/` with BaseColor/Normal/ORM + glTF occlusion: blued `gun_steel`, silver-scroll `gun_engraved` receiver plates, walnut `gun_walnut`, pebbled `glove`, plus solid bore/bead materials. Blender material nodes export tangent-space normal and ORM maps.
- [x] **T-3.1.3** Rig and animate it: idle, mount, unmount, fire, open, eject, load, close (Art). _16h_
  - Armature `weapon_shotgun_ou_Rig` with bones `root`, `gun`, `barrels`, `lever`, `hand_r`, `hand_l`; skinned mesh with vertex groups. Eight actions exported as GLB animation clips: `idle` (2 s loop), `mount`, `unmount`, `fire`, `open`, `eject`, `load`, `close`.
- [x] **T-3.1.4** Write the weapon render layer: a separate camera/pass with its own FOV and depth cleared so it never clips (Dev). _4h_
  - `Engine.renderFrame()` now does two passes: world pass with `activeCamera` (manual clear) then `renderer.clearDepth()` + `weaponCamera` pass (FOV 55°, near 0.01, `RenderLayer.Weapon` only) with scene background temporarily hidden so color is preserved. `CascadedSun` enables Weapon layer on sun/CSM lights; weapon is attached under `CameraRig.weaponCamera` and never casts/receives world shadows.
- [x] **T-3.1.5** Add procedural idle sway, breathing and movement bob (Dev). _3h_
  - `WeaponSway.ts` (`computeWeaponSway`): deterministic breathing/roll, figure-eight movement bob driven by smoothed player root velocity + bob phase, mouse-look lag and reduced amplitude while mounted. `WeaponSystem` applies offsets to a sway pivot under the weapon camera; debug **Weapon** folder exposes breathing/sway/bob/look-lag scales and monitors.
- [x] **T-3.1.6** Write a weapon animation state machine (`AnimationMixer`) (Dev). _4h_
  - `WeaponAnimator.ts`: `AnimationMixer`-based state machine with cross-fades, looping `idle`, one-shot clips, `playSequence()` chains, `onFinished` callbacks and `next` (default `idle`, or `null` to hold open/unmounted). `WeaponSystem` triggers `fire` on left click and toggles `mount`/`unmount` on right-mouse presses (a tap mounts and stays mounted; another tap unmounts; releasing does not lower the gun). Two-shell ammo tracking: after the second shot `fire` finishes, `open -> eject -> load -> close` plays automatically and refills both shells; `R` also reloads when mounted. Exposes `play`/`playOnce`/`clipNames`/`currentAnimation`/`isMounted`/`shells`/`isReloading`; unit tests + asset clip test + e2e weapon test cover clip order and reload sequence.
- **Docs:** [`docs/weapon.md`](./weapon.md).

### US-3.2: Mount & aim `[M1]` ✅ Done (2026-12-21)

- [x] **T-3.2.1** Add a mount/unmount input action with a blended camera transition to the rib/bead alignment (Dev). _4h_
  - Right mouse (`mount` action) cycles three gun positions: hip → mounted → unmounted → hip (default start is hip). `WeaponSystem` smoothly blends `mountBlend` over ~0.25 s, moving the **whole model** (barrel, receiver, stock, hands) from hip pose `(0.18,-0.12,-0.28)` to bead-aligned pose `(0,-0.105,-0.35)` with a small pitch (-0.04 rad); unmounted holds the lowered `unmount` clip and unmounted → hip plays `mount` back to `idle`. `CameraRig.setMountBlend()` also shifts the player eye toward the rib.
- [x] **T-3.2.2** Add separate sensitivity for hip and mounted aiming (Dev). _1h_
  - `PlayerLook` now reads `WeaponSystem.isMounted` instead of the old held-button workaround; hip uses `controls.mouseSensitivity`, mounted uses `controls.mountedSensitivity` (both editable in the Controls panel). E2E verifies yaw delta per mouse count in both states.
- [x] **T-3.2.3** Add an optional low-gun start rule (mounting only after "Pull") (Dev). _2h_
  - `gameplay.lowGunStart` setting: when enabled, the weapon loads unmounted/lowered with `pullReady=false`; right-click cycles to hip first, then hip → mounted is ignored until the `pull` action (`Space`) is called. Unmounting clears `pullReady` so the next mount needs another Pull. Debug **Weapon** folder monitors stance/low-gun/pull state.
- [x] **T-3.2.4** Narrow the FOV when mounted (optional, small zoom) (Dev). _1h_
  - `CameraRig` stores base FOV and applies `MOUNT_FOV_SCALE = 0.85` blended by `mountBlend` (70° → 59.5°), also preserving the mounted zoom when `graphics.fov` changes. Unit test covers FOV/eye offset blending.
- **Tests:** `CameraRig.test.ts` mount blend; `tests/e2e/mount.spec.ts` hip/mounted/unmounted cycle, whole-model mounted pose, FOV/sensitivity and low-gun start rule; `tests/e2e/weapon.spec.ts` verifies the three-position cycle.

### US-3.3: Firing & shot pattern `[M1]`

- [ ] **T-3.3.1** Write the `Ballistics` module: pellet count from the load, muzzle velocity, drag on pellets (Dev). _4h_
- [ ] **T-3.3.2** Write a choke model mapping choke type to spread over distance (Dev). _3h_
- [ ] **T-3.3.3** Write shot-cloud simulation: a moving pellet cloud with finite speed, checked against clays each tick (Dev). _8h_
- [ ] **T-3.3.4** Write the hit test: count pellets that intersect each clay's bounding volume and apply a configurable N-pellet threshold (Dev). _4h_
- [ ] **T-3.3.5** Emit a `ShotResolved` event with pellet hit count and impact point (Dev). _1h_
- [ ] **T-3.3.6** Add a debug visualization of the pattern and pellet positions (Dev). _2h_
- **Dep:** T-4.2.x (clay physics) must be done before the hit test.

### US-3.4: Two barrels & reloading `[M1]`

- [ ] **T-3.4.1** Write the barrel state model (2 barrels, loaded/fired) and fire selection (Dev). _2h_
- [ ] **T-3.4.2** Add the reload action and connect it to the animation sequence, with input locked during reload (Dev). _3h_
- [ ] **T-3.4.3** Emit events for the HUD barrel indicator (Dev). _1h_

### US-3.5: Recoil `[M1]`

- [ ] **T-3.5.1** Add procedural camera kick with spring-damper recovery of about 250 ms (Dev). _3h_
- [ ] **T-3.5.2** Add the weapon recoil animation layer (Dev). _2h_
- [ ] **T-3.5.3** Add a muzzle flash sprite, a short-lived point light and a smoke puff (Dev/Art). _4h_
- [ ] **T-3.5.4** Add a recoil intensity multiplier setting (Dev). _1h_

### US-3.6: Gun customization `[M3]`

- [ ] **T-3.6.1** Write the gun definition data model (handling stats, model, sounds) (Dev). _2h_
- [ ] **T-3.6.2** Model and texture a trap gun and a semi-auto (Art). _40h_
- [ ] **T-3.6.3** Write the loadout UI for gun, choke and cartridge (UX/Dev). _5h_
- [ ] **T-3.6.4** Save loadouts per discipline (Dev). _1h_

### US-3.7: Shot trail & hit feedback `[M2]`

- [ ] **T-3.7.1** Record shot-cloud and clay positions at the moment of the closest pass (Dev). _2h_
- [ ] **T-3.7.2** Render a ghost shot cloud and a clay marker overlay in training mode (Dev). _3h_
- [ ] **T-3.7.3** Classify each miss as behind, ahead, over or under, and show a text hint (Dev). _2h_

---

## Epic 4: Clay Targets & Physics

### US-4.1: Clay target models `[M1]`

- [ ] **T-4.1.1** Model the clay types at accurate dimensions: Standard, Midi, Mini, Battue, Rabbit, Rocket (Art). _6h_
- [ ] **T-4.1.2** Create PBR materials with color variants (orange, black, white, pink, green) (Art). _2h_
- [ ] **T-4.1.3** Write a `ClayType` config with mass, diameter, drag coefficient and lift coefficient (Dev). _2h_

### US-4.2: Realistic flight trajectory `[M1]`

- [ ] **T-4.2.1** Write the clay rigid-body integrator (semi-implicit Euler or RK4 at a fixed step) (Dev). _4h_
- [ ] **T-4.2.2** Add aerodynamics: drag, spin-induced lift, spin decay, angle of attack (Dev). _8h_
- [ ] **T-4.2.3** Add the Battue edge-on flight and the turn-over/drop behavior (Dev). _4h_
- [ ] **T-4.2.4** Add rabbit ground rolling and bouncing (ground collision through the height query) (Dev). _5h_
- [ ] **T-4.2.5** Tune parameters against real-world data (speed, range, flight time) (Dev). _4h_
- [ ] **T-4.2.6** Add render interpolation between physics steps (Dev). _1h_
- [ ] **T-4.2.7** Check determinism with the seeded RNG (Dev). _1h_

### US-4.3: Wind influence `[M2]`

- [ ] **T-4.3.1** Apply the wind vector as a relative airspeed in the drag/lift calculation (Dev). _2h_
- [ ] **T-4.3.2** Add gust noise with bounded amplitude (Dev). _1h_

### US-4.4: Satisfying target breaks `[M1]`

- [ ] **T-4.4.1** Pre-fracture clay meshes (Voronoi, in Blender) with 3 variants per type (Art). _6h_
- [ ] **T-4.4.2** Write the fragment simulation: inherited velocity, pellet impulse, rotation, gravity, ground collision (Dev). _6h_
- [ ] **T-4.4.3** Map hit severity to break type: chip (1–2 fragments), break, or smoke ball (dust only) (Dev). _3h_
- [ ] **T-4.4.4** Add a colored dust particle burst (GPU particles, soft particles) (Dev). _4h_
- [ ] **T-4.4.5** Pool fragments, fading them out after a lifetime, with a cap on active fragments (Dev). _2h_
- [ ] **T-4.4.6** Check that breaks don't cause frame hitches over 33 ms (QA). _1h_

### US-4.5: Trap machines `[M2]`

- [ ] **T-4.5.1** Model and animate a trap machine (throwing arm) (Art). _10h_
- [ ] **T-4.5.2** Write a `TrapMachine` entity with position, angle, elevation, speed, oscillation and target type (Dev). _4h_
- [ ] **T-4.5.3** Sync the launch animation with clay spawning (Dev). _1h_

### US-4.6: Pull & call system `[M1]`

- [ ] **T-4.6.1** Add the "Pull" input action that triggers the trap release (Dev). _1h_
- [ ] **T-4.6.2** Add a configurable random release delay using the seeded RNG (Dev). _1h_
- [ ] **T-4.6.3** Add optional voice "Pull" detection by microphone level threshold, with a Web Speech API fallback (Dev). _5h_
- [ ] **T-4.6.4** Handle microphone permission and add a calibration UI (UX/Dev). _2h_

---

## Epic 5: Game Modes & Disciplines

### US-5.1: Trap (DTL / Olympic Trap) `[M1]`

- [ ] **T-5.1.1** Write a discipline rule engine interface (`DisciplineRules`: sequence, shots allowed, scoring) (Dev). _4h_
- [ ] **T-5.1.2** Implement DTL rules: 5 stations, 25 targets, angles within 22°, 2 shots allowed (Dev). _4h_
- [ ] **T-5.1.3** Implement Olympic Trap rules: 15 traps, fixed schemes (Dev). _5h_
- [ ] **T-5.1.4** Add station rotation and a player transition between stations (Dev). _3h_
- [ ] **T-5.1.5** Set up the trap range layout in the venue (Dev/Art). _2h_

### US-5.2: Skeet `[M2]`

- [ ] **T-5.2.1** Implement skeet rules: 8 stations, high/low house sequence, doubles, option target (Dev). _6h_
- [ ] **T-5.2.2** Configure the high and low house trap machines (fixed trajectories) (Dev). _2h_
- [ ] **T-5.2.3** Set up the skeet field layout in the venue (Dev/Art). _2h_

### US-5.3: Sporting clays course `[M2]`

- [ ] **T-5.3.1** Write a stand definition format (presentations, pairs: report, simultaneous, on-report) (Dev). _4h_
- [ ] **T-5.3.2** Design 10 stands with varied presentations (UX). _6h_
- [ ] **T-5.3.3** Place the course in the venue (stand structures, trap positions hidden in cover) (Art/Dev). _8h_
- [ ] **T-5.3.4** Add the walk/teleport transition between stands (Dev). _3h_
- [ ] **T-5.3.5** Add a stand preview: watch the pair before shooting (Dev). _2h_

### US-5.4: Free practice `[M1]`

- [ ] **T-5.4.1** Build a practice configuration UI: type, speed, angle, distance, frequency, pairs (UX/Dev). _5h_
- [ ] **T-5.4.2** Configure trap machines live from the UI (Dev). _2h_
- [ ] **T-5.4.3** Add unlimited ammo and an auto-reload option (Dev). _1h_
- [ ] **T-5.4.4** Add a slow-motion time-scale toggle (Dev). _2h_

### US-5.5: Tutorial `[M1]`

- [ ] **T-5.5.1** Write a tutorial step framework (objectives, prompts, completion conditions) (Dev). _5h_
- [ ] **T-5.5.2** Write the lesson scripts: mount, pull, going-away target, crossing target with lead, doubles (UX). _4h_
- [ ] **T-5.5.3** Build context prompt UI overlays (UX/Dev). _3h_
- [ ] **T-5.5.4** Add skip/replay and save tutorial completion (Dev). _1h_

### US-5.6: Challenge / arcade mode `[M3]`

- [ ] **T-5.6.1** Write a wave spawner with a time limit (Dev). _4h_
- [ ] **T-5.6.2** Add combo multipliers and bonus targets (Dev). _3h_
- [ ] **T-5.6.3** Add an arcade HUD with timer and combo counter (UX/Dev). _2h_

### US-5.7: Local multiplayer (hot-seat) `[M3]`

- [ ] **T-5.7.1** Build player setup UI for 2–6 names (UX/Dev). _2h_
- [ ] **T-5.7.2** Write turn rotation logic for each discipline's rules (Dev). _4h_
- [ ] **T-5.7.3** Build a shared scorecard UI (UX/Dev). _3h_

### US-5.8: Online multiplayer `[Backlog]`

- [ ] **T-5.8.1** Spike: evaluate the networking approach (WebRTC or WebSocket, authoritative server) and write an ADR (Dev). _8h_

---

## Epic 6: Scoring, Progression & Stats

### US-6.1: Discipline-accurate scoring `[M1]`

- [ ] **T-6.1.1** Write a `Scorecard` model (per target: result, barrel used, station) (Dev). _3h_
- [ ] **T-6.1.2** Connect the rule engine to shot results to update the scorecard (Dev). _2h_
- [ ] **T-6.1.3** Add referee calls ("Dead" / "Lost") as events (Dev). _1h_

### US-6.2: Personal statistics `[M2]`

- [ ] **T-6.2.1** Write a stats aggregation service (hit % per discipline, station, target type and angle) (Dev). _4h_
- [ ] **T-6.2.2** Track reaction time (Pull to shot) and miss tendencies (Dev). _2h_
- [ ] **T-6.2.3** Store stats in IndexedDB (Dev). _1h_
- [ ] **T-6.2.4** Build a stats screen with charts (UX/Dev). _6h_

### US-6.3: Local high scores `[M1]`

- [ ] **T-6.3.1** Store a top 10 per discipline and venue, with date and settings (Dev). _2h_
- [ ] **T-6.3.2** Build a high score table UI (UX/Dev). _2h_

### US-6.4: Online leaderboards `[M3]`

- [ ] **T-6.4.1** Design the leaderboard backend API (serverless function and DB) (Dev). _4h_
- [ ] **T-6.4.2** Validate submissions on the server by replaying the seed and inputs (Dev). _10h_
- [ ] **T-6.4.3** Build the leaderboard UI with filters (discipline, venue, week, all time) (UX/Dev). _4h_
- [ ] **T-6.4.4** Add rate limiting and basic abuse protection (Dev). _3h_

### US-6.5: Achievements & unlocks `[M3]`

- [ ] **T-6.5.1** Write an achievement definition framework driven by event bus conditions (Dev). _4h_
- [ ] **T-6.5.2** Define the achievement list and unlock rewards (UX). _2h_
- [ ] **T-6.5.3** Build an achievement toast notification and gallery screen (UX/Dev). _4h_
- [ ] **T-6.5.4** Gate content (venues, guns, colors, times of day) behind unlocks (Dev). _2h_

### US-6.6: Replay system `[M3]`

- [ ] **T-6.6.1** Record inputs and the seed for each round (Dev). _3h_
- [ ] **T-6.6.2** Write deterministic playback through the simulation (Dev). _6h_
- [ ] **T-6.6.3** Add playback controls: play, pause, slow-mo, scrub (Dev). _4h_
- [ ] **T-6.6.4** Add a free orbit camera in replays (Dev). _2h_
- [ ] **T-6.6.5** Store replays in IndexedDB with a size cap (Dev). _1h_

---

## Epic 7: Audio

### US-7.1: Realistic gunshot audio `[M1]`

- [ ] **T-7.1.1** Source or record shotgun shot samples (at least 5 variations) (Audio). _4h_
- [ ] **T-7.1.2** Source or record mechanical sounds: open, eject, load, close (Audio). _2h_
- [ ] **T-7.1.3** Write an `AudioManager` with an `AudioListener` on the camera, mix buses and pooled sources (Dev). _4h_
- [ ] **T-7.1.4** Add a convolution reverb with an impulse response for each venue type (Dev/Audio). _3h_
- [ ] **T-7.1.5** Randomize pitch and volume on shot playback (Dev). _1h_
- [ ] **T-7.1.6** Unlock the audio context on first user interaction, as browser autoplay policy requires (Dev). _1h_

### US-7.2: Spatial audio `[M1]`

- [ ] **T-7.2.1** Add `PositionalAudio` (HRTF) for trap release, clay whoosh and breaks (Dev). _3h_
- [ ] **T-7.2.2** Source the clay whoosh, break and trap clunk samples (Audio). _2h_
- [ ] **T-7.2.3** Tune distance attenuation curves (Audio/Dev). _1h_

### US-7.3: Ambient soundscape `[M2]`

- [ ] **T-7.3.1** Create layered ambient loops per venue (birds, wind, distant shots) (Audio). _6h_
- [ ] **T-7.3.2** Change the ambient mix with weather and time of day (Dev). _2h_
- [ ] **T-7.3.3** Add rain and wind gust audio layers (Audio/Dev). _2h_

### US-7.4: Audio settings `[M1]`

- [ ] **T-7.4.1** Add volume sliders for each bus (Master, Effects, Ambient, UI, Voice) (Dev). _2h_
- [ ] **T-7.4.2** Add a hearing protection toggle (low-pass filter and compressor on the effects bus) (Dev). _1h_

---

## Epic 8: UI / HUD & Menus

### US-8.1: Main menu `[M1]`

- [ ] **T-8.1.1** Design the UI style guide: typography, colors, components (UX). _6h_
- [ ] **T-8.1.2** Choose a UI framework (plain DOM + CSS, or a lightweight framework such as Preact/Solid) and write a component base (Dev). _3h_
- [ ] **T-8.1.3** Build the main menu screen and navigation (UX/Dev). _4h_
- [ ] **T-8.1.4** Add a cinematic camera flythrough behind the menu (spline path) (Dev). _3h_

### US-8.2: Minimal, immersive HUD `[M1]`

- [ ] **T-8.2.1** Add HUD widgets: barrels, station, target count, score, wind indicator (UX/Dev). _4h_
- [ ] **T-8.2.2** Add a HUD visibility toggle (immersive mode) (Dev). _1h_
- [ ] **T-8.2.3** Add an optional crosshair/bead overlay, off by default (Dev). _1h_

### US-8.3: Round summary screen `[M1]`

- [ ] **T-8.3.1** Build the summary screen: scorecard grid, hit %, high score badge (UX/Dev). _3h_
- [ ] **T-8.3.2** Add Retry / Next / Menu actions connected to the state machine (Dev). _1h_

### US-8.4: Loading screen `[M1]`

- [ ] **T-8.4.1** Build a loading screen with a progress bar driven by `LoadingManager` (Dev). _2h_
- [ ] **T-8.4.2** Write a rotating tips component and its content (UX/Dev). _1h_
- [ ] **T-8.4.3** Precompile shaders (`renderer.compileAsync`) during loading to avoid hitches (Dev). _2h_

### US-8.5: Photo mode `[M3]`

- [ ] **T-8.5.1** Add photo mode state: pause simulation, free camera (Dev). _3h_
- [ ] **T-8.5.2** Add controls for FOV, DOF, exposure, filters and time of day (UX/Dev). _4h_
- [ ] **T-8.5.3** Export a high-resolution PNG (render to an offscreen target at 2–4× resolution) (Dev). _3h_

### US-8.6: Pause menu `[M1]`

- [ ] **T-8.6.1** Add pause on Esc/Start: release pointer lock and freeze the simulation (Dev). _2h_
- [ ] **T-8.6.2** Build the pause menu UI (Resume, Settings, Restart, Quit) (UX/Dev). _2h_
- [ ] **T-8.6.3** Pause automatically when the tab loses visibility (Dev). _1h_

---

## Epic 9: Controls & Input

### US-9.1: Mouse & keyboard `[M1]` ✅ Done (2026-12-18)

- [x] **T-9.1.1** Write an `InputManager` with an action-mapping layer (actions are separate from devices) (Dev). _4h_
  - `src/core/input/`:
    - **Actions:** `actions.ts` defines fire, mount, pull, reload, pause and toggleHud, plus WASD movement (`moveForward`, `moveBackward`, `moveLeft`, `moveRight`), each with a label and default bindings.
    - **Player movement:** `PlayerMovement` (`src/gameplay/PlayerMovement.ts`) walks the camera rig relative to yaw via `applyMovement()` (normalized diagonals, 4 m/s) and snaps it to `TerrainSystem.getHeightAt()` every fixed step. Spectator and VR modes are left alone.
    - **Bindings** are short strings (`Key:<code>` using the physical `KeyboardEvent.code`, `Mouse:0-4`, `Wheel:up|down`), with two slots per action.
    - **`InputState`** has no DOM dependency. Adapters call `press`/`release`/`impulse`/`addLook`, and gameplay asks `isDown`, `wasPressed`, `wasReleased` and `look`.
    - **Per-frame latching:** presses become visible at the start of a frame and stay visible for every fixed step in it, so a tap between two frames is never missed. For this, the engine got a new `beginFrame` hook (`GameLoop` → `SystemRegistry` → systems) that runs before the fixed steps.
    - **`domInput.ts`** handles keyboard events any time, except while typing in a field or with Ctrl/Meta held, so Ctrl+R still reloads. Mouse buttons, wheel and movement count only while the pointer is locked, so UI clicks never fire. It prevents defaults only for bound inputs (Space no longer scrolls), and it releases everything on blur, tab hide or lock loss, so no keys get stuck.
    - **`InputManager`** (`game.input`, system order Input) ties these together. It adds an `input:bindings` event, `input:pointerlock`, and a debug **Input** folder showing lock, raw input, look deltas and held actions.
    - Key names follow the player's layout through the Keyboard Map API (W shows as Z on AZERTY) where available (Chromium).
- [x] **T-9.1.2** Add Pointer Lock with `unadjustedMovement` raw input (Dev). _2h_
  - `PointerLock.ts`:
    - **Raw input:** it asks for `{ unadjustedMovement: true }` and falls back to a normal lock on `NotSupportedError` (e.g. macOS, Firefox).
    - **Browser differences:** it also handles browsers whose `requestPointerLock()` returns no promise.
    - **Reporting:** `rawInput` says whether the current lock is really raw.
    - **Locking and releasing:** clicking the canvas locks the pointer, but not while a panel is open, in the debug spectator camera, or in VR. Esc releases it (a browser rule).
    - **Spike filter:** it skips the first movement event after locking, which can carry the whole cursor travel, and drops deltas above 600 counts unless raw input is active.
    - **New setting:** `controls.rawInput` (default on); it applies the next time the mouse is captured.
    - **e2e test in real Chrome:** a click locks the pointer, mouse movement turns the camera the right way, and releasing the lock is reported.
- [x] **T-9.1.3** Add sensitivity and invert-Y settings (Dev). _1h_
  - **`PlayerLook`** (`src/gameplay/`, system order Camera) applies `input.state.look` to the camera rig through the pure function `applyLook()`:
    - Mouse right turns right, and mouse forward looks up (down with `invertY`).
    - It uses `controls.mouseSensitivity`, or `controls.mountedSensitivity` while `mount` is held (US-3.2 will replace that with the real gun-mount state).
    - It leaves the spectator camera and VR alone.
  - **Base rate:** `LOOK_RADIANS_PER_COUNT` = 0.0012 rad (0.069°) per count. That is a 360° turn in about 8 cm at 1600 DPI and sensitivity 1, quick enough to swing onto a crossing target and fine enough to track it.
  - The settings already existed in the schema (US-12.7) and are now used, editable in the Controls panel.
- [x] **T-9.1.4** Build a key rebinding UI and save bindings (UX/Dev). _4h_
  - **`ControlsPanel`** (`src/ui/`) is an accessible native `<dialog>` (modal, focus kept inside, `aria-live` status). It has sliders for both sensitivities, checkboxes for invert-Y and raw input, and a primary and a secondary slot per action.
  - **Capturing a binding:** click a slot, then press a key, click the slot with any mouse button, or turn the wheel over it.
    - Esc cancels the capture, and the next Esc closes the panel. Chrome can ignore the Esc that follows a cancelled close request, so the panel handles Esc itself.
    - Delete or Backspace clears the slot.
    - Reserved keys (Esc, Tab, Backquote for the debug panel, F1–F12, OS keys) are refused with a message.
  - **Conflicts:** a binding used by another action moves to the new one, and the panel says "Space moved from 'Call Pull!' to 'Reload'". Re-assigning an action's own key swaps its slots instead of dropping one; a unit test caught that bug.
  - **Reset to defaults** resets both the bindings and the controls settings.
  - **Game input** is suspended and the pointer released while the panel is open.
  - **Opening the panel:** for now, a small bottom-left **Controls** button (until the US-8.1/8.2 menus exist), or the debug Input folder. The button is hidden on touch-only devices and in deterministic test scenes.
  - **Saving:** bindings go in `localStorage` (`clay.input.bindings`), versioned with a migration list like the settings. `sanitizeBindings()` repairs untrusted data: unknown actions, invalid or reserved keys, and duplicates. Storage that throws falls back gracefully.
- **Verified:**
  - **Unit tests:** 225 (40 new: bindings, InputState, DOM adapter, PointerLock with fake document, applyLook, capture keys, beginFrame ordering).
  - **Browser tests:**
    - The new smoke test `controls.spec.ts` covers rebinding with a reload, conflicts, Esc and reserved keys, and saved settings. It passes in Chrome, Edge, Firefox and WebKit; mobile emulation checks that the button is hidden.
    - The new **`e2e` Playwright project** (`npm run test:e2e`, added to CI) has 3 tests: keys to actions, rebinding taking effect, and pointer lock with mouse look.
    - Full browser run: 60 passed, 12 skipped by design.
  - **Visual and perf:** visual 8/8 unchanged, and the perf benchmark passes (69.9 ms median).
  - **Follow-ups:**
    - Pause (P) and Toggle HUD (H) are bound but have no behaviour until US-8.6 and US-8.2.
    - Losing pointer lock during a round should pause the game (US-8.6).
    - Gamepad comes in US-9.2 through the same `InputState`.

### US-9.2: Gamepad support `[M2]`

- [ ] **T-9.2.1** Add a Gamepad API adapter for the `InputManager` (Xbox/PS mappings) (Dev). _3h_
- [ ] **T-9.2.2** Add dead zone and response curve settings (Dev). _2h_
- [ ] **T-9.2.3** Add optional aim slowdown assist (Dev). _2h_
- [ ] **T-9.2.4** Show button prompts that match the active device (UX/Dev). _2h_

### US-9.3: Touch controls `[M3]`

- [ ] **T-9.3.1** Add a touch adapter: drag to aim, on-screen fire, mount and pull buttons (Dev). _4h_
- [ ] **T-9.3.2** Add gyroscope aiming (DeviceOrientation, with the iOS permission flow) (Dev). _3h_
- [ ] **T-9.3.3** Build a responsive mobile UI layout (UX/Dev). _4h_

### US-9.4: VR support (WebXR) `[Backlog]`

- [ ] **T-9.4.1** Spike: build a WebXR prototype using the camera rig abstraction (T-12.2.8) and write an ADR (Dev). _8h_

---

## Epic 10: Performance & Graphics Settings

### US-10.1: Graphics quality presets `[M1]`

- [ ] **T-10.1.1** Define preset values (Low, Medium, High, Ultra) for every graphics setting (Dev). _3h_
- [ ] **T-10.1.2** Add GPU tier detection (`detect-gpu`) to choose a preset on first launch (Dev). _2h_
- [ ] **T-10.1.3** Build the graphics settings UI with individual overrides (UX/Dev). _4h_
- [ ] **T-10.1.4** Apply settings at runtime without a reload where possible (Dev). _4h_

### US-10.2: Target frame rate `[M1]`

- [ ] **T-10.2.1** Set up the reference hardware test matrix (RTX 3060, Iris Xe, Apple M1) (QA). _2h_
- [ ] **T-10.2.2** Profile on the reference hardware and record frame time breakdowns (Dev/QA). _6h_
- [ ] **T-10.2.3** Remove GC spikes: no per-frame allocations, reuse vectors and matrices (Dev). _4h_
- [ ] **T-10.2.4** Measure input latency and keep it under 50 ms (Dev/QA). _3h_
- [ ] **T-10.2.5** Optimization pass to meet budgets on all presets (Dev). _12h_

### US-10.3: Dynamic resolution `[M2]`

- [ ] **T-10.3.1** Write a frame-time monitor with a moving average (Dev). _1h_
- [ ] **T-10.3.2** Add render-scale adjustment between 50% and 100% with hysteresis (Dev). _3h_
- [ ] **T-10.3.3** Add an upscale and sharpening pass (FSR-like or CAS) (Dev). _4h_

### US-10.4: Fast loading & asset streaming `[M1]`

- [ ] **T-10.4.1** Split the code: lazy-load modes, editor/debug tools and venue modules (Dev). _3h_
- [ ] **T-10.4.2** Preload a menu-only asset subset, then stream the venue in the background (Dev). _4h_
- [ ] **T-10.4.3** Add a Service Worker asset cache (Workbox) (Dev). _3h_
- [ ] **T-10.4.4** Measure time to interactive on a throttled 50 Mbps connection and keep it under 5 s (QA). _1h_

### US-10.5: Rendering optimizations `[M1]`

- [ ] **T-10.5.1** Audit instancing/`BatchedMesh` use for props, vegetation and debris (Dev). _4h_
- [ ] **T-10.5.2** Add a LOD system for structures (`THREE.LOD`) with per-preset bias (Dev). _3h_
- [ ] **T-10.5.3** Limit shadow casters by distance and use a static shadow cache where possible (Dev). _4h_
- [ ] **T-10.5.4** Build texture atlases and material merging for small props (Art/Dev). _4h_
- [ ] **T-10.5.5** Add the WebGPU renderer path with a WebGL2 fallback, and verify that shaders/TSL work on both (Dev). _12h_
- [ ] **T-10.5.6** Show the budget (draw calls under 500, triangles under 3M) in the debug overlay, with warnings (Dev). _1h_

---

## Epic 11: Accessibility

### US-11.1: Colorblind-friendly targets `[M2]`

- [ ] **T-11.1.1** Add a clay color picker setting (Dev). _1h_
- [ ] **T-11.1.2** Add an optional high-contrast target outline (Dev). _3h_
- [ ] **T-11.1.3** Add colorblind-safe UI palette presets (UX/Dev). _2h_

### US-11.2: Reduced motion & recoil `[M2]`

- [ ] **T-11.2.1** Add separate sliders for camera shake, recoil, motion blur and head bob (Dev). _2h_
- [ ] **T-11.2.2** Respect `prefers-reduced-motion` for the defaults (Dev). _1h_

### US-11.3: Difficulty & assist options `[M2]`

- [ ] **T-11.3.1** Add assists: clay speed multiplier, hitbox scale, lead indicator (Dev). _4h_
- [ ] **T-11.3.2** Tag scores made with assists and exclude them from leaderboards (Dev). _1h_

### US-11.4: Subtitles & visual sound cues `[M2]`

- [ ] **T-11.4.1** Add a subtitle system for referee calls (Dev). _2h_
- [ ] **T-11.4.2** Add a visual indicator for launch direction (UX/Dev). _2h_

### US-11.5: Scalable UI `[M2]`

- [ ] **T-11.5.1** Add a UI scale setting from 75% to 200% (CSS rem-based) (Dev). _2h_
- [ ] **T-11.5.2** Audit menus for WCAG AA contrast and fix failures (UX/QA). _2h_

---

## Summary

| Epic                                | Stories |   Tasks | Est. hours |
| ----------------------------------- | ------: | ------: | ---------: |
| 1: Photorealistic Environment       |       7 |      47 |       ~357 |
| 2: Lighting, Atmosphere & Weather   |       5 |      31 |       ~106 |
| 3: Shotgun & Shooting Mechanics     |       7 |      30 |       ~164 |
| 4: Clay Targets & Physics           |       6 |      25 |        ~86 |
| 5: Game Modes & Disciplines         |       8 |      28 |       ~100 |
| 6: Scoring, Progression & Stats     |       6 |      22 |        ~72 |
| 7: Audio                            |       4 |      14 |        ~34 |
| 8: UI / HUD & Menus                 |       6 |      18 |        ~46 |
| 9: Controls & Input                 |       4 |      12 |        ~39 |
| 10: Performance & Graphics Settings |       5 |      22 |        ~87 |
| 11: Accessibility                   |       5 |      11 |        ~22 |
| 12: Technical Foundation & Tooling  |       7 |      40 |       ~117 |
| **Total**                           |  **70** | **300** | **~1,230** |

> Hour estimates are rough ideal-time sizes for planning. Re-estimate during sprint planning.
