# Clay Shooting 3D

A photorealistic 3D clay pigeon shooting game for the browser, built with [three.js](https://threejs.org).

- Product backlog: [`docs/user-stories.md`](docs/user-stories.md)
- Task breakdown and progress: [`docs/tasks.md`](docs/tasks.md)

## Requirements

- **Node.js** 22.22.1 or newer (`node -v`). CI uses the version in `.nvmrc` (24)
- **Git LFS** for binary assets (models, textures, audio): <https://git-lfs.com>
- **KTX-Software 4.4+** (`ktx` on PATH) to build KTX2 textures with `npm run assets:optimize`. Optional for code-only work: <https://github.com/KhronosGroup/KTX-Software/releases>

## Getting started

```bash
git lfs install          # once per machine
git clone https://github.com/maciejkubat/clay.git
cd clay
npm install              # also installs Git hooks (Husky)
npm run dev              # http://localhost:5173
```

## Scripts

| Command                   | Description                                                         |
| ------------------------- | ------------------------------------------------------------------- |
| `npm run dev`             | Start the Vite dev server with HMR                                  |
| `npm run build`           | Type-check and build for production into `dist/`                    |
| `npm run preview`         | Serve the production build locally                                  |
| `npm run analyze`         | Production build plus bundle size report at `dist/stats.html`       |
| `npm run assets:optimize` | Optimize `assets-src/` into `public/assets/` (see asset guidelines) |
| `npm test`                | Run unit tests once (`test:watch` for watch mode)                   |
| `npm run coverage`        | Unit tests with coverage report in `coverage/`                      |
| `npm run typecheck`       | Run the TypeScript compiler without emitting files                  |
| `npm run lint`            | Lint with ESLint (`lint:fix` to auto-fix)                           |
| `npm run format`          | Format all files with Prettier (`format:check` to verify only)      |

A pre-commit hook runs ESLint and Prettier on staged files (lint-staged).

## Project structure

```
assets-src/         Source asset exports (Git LFS), input of `npm run assets:optimize`
public/assets/      Optimized game assets (GLB, KTX2, HDRI, audio) and venue manifests
schemas/            JSON schemas (asset manifest)
scripts/            Build tooling (asset optimization pipeline)
tools/blender/      Blender glTF export preset
src/
  core/             Engine, game loop, state machine, events, config
  core/assets/      AssetLoader (glTF/KTX2/HDR/EXR, caching) and venue manifests
  core/debug/       Debug registry (tunable parameters, no-op in production)
  core/input/       Actions, key/mouse bindings, pointer lock, InputManager
  core/settings/    Player settings: schema, store, migrations
  core/storage/     localStorage wrapper, IndexedDB (scores, stats, replays)
  environment/terrain/  Heightmap terrain: CDLOD, splat shading, height queries
  rendering/lighting/   HDR sky lighting, cascaded sun shadows, exposure metering
  debug/            Dev-only tools: lil-gui panel, stats overlay, free-fly camera
  rendering/        Renderer setup, post-processing, materials, shaders
  environment/      Terrain, vegetation, sky, weather, venues
  gameplay/         Shotgun, disciplines, scoring, game modes
  physics/          Clay flight, ballistics, fragments
  audio/            Audio manager, spatial audio, ambience
  ui/               Menus, HUD, settings screens
  main.ts           Entry point
docs/               User stories, tasks, guidelines
```

### Import aliases

Use aliases instead of long relative paths. They are defined in both `tsconfig.json` and `vite.config.ts`, so keep the two in sync.

```ts
import { config } from '@core/config';
```

Available: `@/`, `@core/`, `@rendering/`, `@environment/`, `@gameplay/`, `@physics/`, `@audio/`, `@ui/`.

## Configuration

Build-time settings are read from Vite env variables (only `VITE_*` reach client code) and exposed via `src/core/config.ts`:

| Variable               | Default                     | Description                                |
| ---------------------- | --------------------------- | ------------------------------------------ |
| `VITE_DEBUG`           | `true` in dev, else `false` | Debug logging, overlays and dev-only tools |
| `VITE_MAX_PIXEL_RATIO` | `2`                         | Upper bound for the renderer pixel ratio   |
| `VITE_ASSET_BASE_URL`  | `<base>/assets/`            | Asset root (local folder or CDN)           |

To override locally, create `.env.local` (git-ignored), for example:

```ini
VITE_DEBUG=true
VITE_MAX_PIXEL_RATIO=1.5
```

Never put secrets in env files. Everything in `VITE_*` ends up in the public bundle.

## Terrain

The countryside venue's terrain (`src/environment/terrain/`) is a 1 km² heightmap rendered with CDLOD (quadtree LOD with geomorphing). It's displaced and shaded on the GPU with 4 PBR layers (grass, dirt, gravel, rock).

- **Regenerate the terrain** (heightmap, splat map, macro variation, definition JSON) from its seed, then optimize:

  ```bash
  npm run terrain:generate            # writes assets-src/terrain/countryside/
  npm run assets:optimize
  ```

- **Heights for gameplay:** `engine.systems.get<TerrainSystem>('terrain').getHeightAt(x, z)`. It matches the rendered surface at the finest LOD.
- **Tuning:** the debug panel's **Terrain** folder has view modes (shaded, LOD, layer weights, normals), wireframe, freeze LOD, LOD distances, slope and height blend thresholds, tiling sizes, macro variation and layer tints.
- **Layer textures:** CC0 from Poly Haven (see `docs/assets-licenses.md`), packed into GPU texture arrays at runtime.

## Range structures (US-1.2)

The countryside venue loads its static range from [`assets-src/venues/countryside/layout.json`](assets-src/venues/countryside/layout.json) via `VenueLayoutSystem` (`src/environment/layout/VenueLayout.ts`): trap bunker and five stands, skeet high/low houses and eight stands, numbered markers, fencing, benches, shell bins, signage, clay boxes and broken-clay debris. GLBs with `_LOD0/_LOD1/_LOD2` meshes become `THREE.LOD` objects (0/30/80 m); positions snap to `TerrainSystem.getHeightAt()`.

- Dimensions and field coordinates: [`docs/range-layout.md`](docs/range-layout.md)
- Source models/textures are built by [`tools/blender/scripts/build_range_assets.py`](tools/blender/scripts/build_range_assets.py), then `npm run assets:optimize` writes the optimized GLBs to `public/assets/`.
- Layout files are validated by `parseLayout()` against `schemas/venue-layout.schema.json`; gameplay metadata lives in each item's `props` (`userData`).

## Dense vegetation (US-1.3)

Grass, trees, bushes and wind live in `src/environment/vegetation/`:

- **Wind:** `WindSystem` (registered in `Game`) owns shared uniforms (`uWindTime`, `uWindDirection`, `uWindStrength`, `uWindGust`); debug **Wind** folder tunes direction/speed/gusts.
- **Grass:** `GrassSystem` draws 100k instanced blades on High in 25 camera-following 16 m chunks, filtered by `terrain/countryside/terrain_countryside_VegetationMask.png` (R grass / G tree / B bush) and dithered out with distance. Shader adds wind sway and a translucency rim.
- **Trees:** four Blender-built species (oak, birch, poplar, pine) plus hawthorn bush with LOD0–LOD2, billboard impostors and instanced far billboards; foliage materials use alpha-to-coverage, two-sided cutout, wind and translucency. `TreeScatterSystem` uses masked Poisson-disk scatter.
- **Regenerate:** `npm run vegetation:generate` (mask from splat/height/layout) and `npm run assets:optimize`; tree GLBs/impostors come from `tools/blender/scripts/build_vegetation_assets.py`.
- **Budgets:** `VegetationBudget.ts` scales blade/tree/bush counts for Low/Medium/High/Ultra. See [`docs/vegetation.md`](docs/vegetation.md).

## First-person shotgun (US-3.1)

`WeaponSystem` (`src/gameplay/WeaponSystem.ts`) loads the Blender-built over-and-under shotgun with gloved hands (`assets-src/weapons/weapon_shotgun_ou/weapon_shotgun_ou.glb`) and draws it in a dedicated weapon-camera pass on `RenderLayer.Weapon` (55° FOV, depth cleared, never clips the world). The skinned rig (`root`, `gun`, `barrels`, `lever`, `hand_r`, `hand_l`) has eight clips: `idle`, `mount`, `unmount`, `fire`, `open`, `eject`, `load`, `close`.

- **Animation state machine:** `WeaponAnimator` wraps `AnimationMixer` with cross-fades, one-shots that return to `idle` or hold (`next: null`); debug **Weapon** buttons play every clip; left click triggers `fire`, right mouse triggers `mount`/`unmount`.
- **Mount & aim (US-3.2):** right mouse cycles the three gun positions — hip → mounted → unmounted → hip — blending the whole view model (barrel, receiver, stock, hands) and eye toward bead alignment, with a 0.85× mounted FOV zoom, separate hip/mounted mouse sensitivity, and optional `gameplay.lowGunStart` requiring **Pull** (`Space`) before mounting.
- **Procedural sway:** `WeaponSway.ts` adds breathing, movement bob and mouse-look lag to a sway pivot.
- **Spent shells (T-1.6.2):** opening the gun after firing ejects pooled 12-gauge hulls from the receiver; `SpentShellSystem` (`game.spentShells`) simulates gravity, tumbling, terrain bounces, settles them near the stand and recycles them after a lifetime cap/fade.
- **Assets/docs:** `tools/blender/scripts/build_weapon_asset.py`; details in [`docs/weapon.md`](docs/weapon.md).

## Lighting

Physically based lighting (`src/rendering/lighting/`, US-2.1) comes from an HDR sky (`LightingSystem.loadSky()`):

- **Sky analysis:** the sun's direction, color and irradiance are measured from the HDRI, and the sun disk is removed from the copy used for image-based lighting.
- **Sun:** a cascaded-shadow `DirectionalLight` (`CascadedSun`) at the measured strength, so sun and sky are balanced exactly as in the photo.
- **Exposure:** metered so an 18% gray card on the ground renders as middle gray. **Khronos PBR Neutral** tone mapping, sRGB output.
- **Settings:** `graphics.shadows` (off, low, medium, high) and `graphics.exposureCompensation` (EV).
- **Debug:** the **Lighting** folder has tone mapping, sun scale and position override, environment and sky intensity, and shadow biases (in metres and texels).
- **Calibration:** `/?scene=calibration` shows gray cards, chrome and diffuse spheres and a ColorChecker under the real lighting. A visual test checks that the gray card meters to middle gray.

New lit materials (`MeshStandardMaterial`, Lambert, Phong) are patched for the shadow cascades automatically.

## Input

Keyboard and mouse input (`src/core/input/`, US-9.1) goes through **actions** (`fire`, `mount`, `pull`, `reload`, `pause`, `toggleHud` in `actions.ts`). Gameplay never checks keys:

```ts
const { state } = game.input; // InputManager
if (state.wasPressed('fire')) shoot(); // pressed since the previous frame
if (state.isDown('mount')) aimFine(); // held right now
state.look; // mouse movement this frame, in counts
```

- **Per-frame latching:** presses become visible at the start of a frame and stay visible for every fixed step in it, so a quick tap is never missed.
- **Movement:** WASD walks the player (`moveForward`, `moveBackward`, `moveLeft`, `moveRight`) relative to where they're looking; `PlayerMovement` keeps the camera on the terrain height. Bindings can be changed in the Controls panel like any other action.
- **Mouse:** clicking the canvas locks the pointer, and Esc releases it. The lock asks for raw, unaccelerated movement (`unadjustedMovement`) and falls back to a normal lock where that isn't supported. Mouse buttons and movement count only while locked, so clicks on menus never fire. `PlayerLook` turns the camera using `controls.mouseSensitivity`, `controls.mountedSensitivity` (while the gun is mounted), `controls.invertY` and `controls.rawInput`.
- **Rebinding:** use the **Controls** panel (the bottom-left button until the settings menu exists, or the debug panel's **Input** folder). Each action has two slots. A binding used elsewhere moves to the new action, and the panel says so. Esc, Tab, Backquote, F1–F12 and OS keys can't be bound. Bindings are saved in `localStorage` (`clay.input.bindings`), versioned like the settings.
- **New action:** add it to `ACTIONS` with a label and default bindings. It appears in the Controls panel automatically.

## Settings and saved data

Player settings live in `engine.settings` (`src/core/settings/`). They're stored in `localStorage` (`clay.settings`), with an in-memory fallback when storage is blocked.

- **Add a setting:** add a field to `SETTINGS_SCHEMA` in `settingsSchema.ts` (type, default, range). The TypeScript type, defaults, validation and the debug panel's **Settings** folder all follow from it.
- **Read and react:** `settings.current.audio.master`, or subscribe so a system follows changes:

  ```ts
  settings.select(
    (s) => s.audio.master,
    (volume) => (masterGain.gain.value = volume),
    { immediate: true },
  );
  ```

- **Change:** `settings.set('audio', { master: 0.5 })`. Values are clamped and validated, saved after 300 ms, and flushed when the page is hidden.
- **Changing the stored format** (renaming or moving fields): bump `SETTINGS_VERSION` and append a step to `SETTINGS_MIGRATIONS`. Adding a field with a default needs no migration. Corrupt data falls back to defaults, with a backup kept in `clay.settings.corrupt`.

Scores, statistics and replays go to IndexedDB through `openGameDatabase()` (`src/core/storage/database.ts`). Schema changes are appended to `DB_UPGRADES`; never edit a released step.

## Testing

| Command                      | What it runs                                                                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                   | Unit tests (Vitest, Node). `npm run coverage` for a coverage report                                                                                      |
| `npm run test:update`        | Unit tests, rewriting golden files and snapshots after an intentional change                                                                             |
| `npm run test:visual`        | Visual regression: screenshots of deterministic test scenes vs `tests/visual/__screenshots__/`                                                           |
| `npm run test:visual:update` | Re-record visual baselines (review the diff in `playwright-report/` first)                                                                               |
| `npm run test:perf`          | Frame-time benchmark vs `tests/perf/baseline.json` (skips if this machine has no baseline)                                                               |
| `npm run test:perf:update`   | Record the perf baseline for this machine (`PERF_BASELINE_KEY`, default `<os>-<arch>`)                                                                   |
| `npm run test:smoke`         | Production build boots in Chrome, Edge, Firefox, WebKit and mobile emulation locally (`npx playwright install firefox webkit` once); CI runs Chrome only |
| `npm run test:e2e`           | Gameplay through real browser input (keyboard, Controls panel, pointer lock and mouse look) in the e2e build                                             |

Browser tests (`tests/`, Playwright) build the game with `vite build --mode e2e`. That's an optimized build that includes the debug test harness. They render with SwiftShader (software WebGL), so results don't depend on the GPU. They use the installed Google Chrome. Set `PW_CHANNEL=chromium` to use Playwright's own browser (`npx playwright install chromium`).

- **Test scenes** live in `src/debug/testScenes/`. Open one in the dev server with `/?scene=primitives&seed=1`. In that mode `window.__clayTest` drives frames with synthetic time (`step()`, `renderFrame()`, `benchmark()`).
- **Screenshot baselines are per OS** (`*-win32.png`, `*-linux.png`). Record the Linux ones on Linux or in CI before enabling the check there.
- **Golden files** for deterministic simulations: `expectGolden(name, data)` from `src/test-utils/golden.ts` compares numeric series with tolerance against `__golden__/` files next to the test.

## CI and deployment

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push to `main` and every pull request:

| Job       | What it does                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------- |
| `checks`  | Lint, format check, typecheck, unit tests with coverage                                               |
| `build`   | Production build (uploaded as the `dist` artifact)                                                    |
| `browser` | Visual regression, Chrome smoke tests, perf benchmark (Windows runner, matching the baselines)        |
| `deploy`  | Cloudflare Pages: **production** from `main`, a **preview URL** for every PR (posted as a PR comment) |

### One-time Cloudflare setup

1. In Cloudflare: **My Profile → API Tokens → Create Token → Create Custom Token** with permission **Account → Cloudflare Pages → Edit**, limited to your account.
2. Copy your **Account ID** (Workers & Pages overview, right sidebar).
3. In GitHub: **Settings → Secrets and variables → Actions**, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

The first deploy creates the Pages project `clay` (Direct Upload, production branch `main`). Don't also connect the repo through Cloudflare's Git integration. Without the secrets, the deploy job is skipped with a notice.

### Headers and caching

`public/_headers` sets cache and security headers. HTML always revalidates, hashed files in `/static/` are cached forever, and game assets in `/assets/` are cached for an hour with background revalidation. Cloudflare compresses responses (Brotli) automatically.

```bash
npm run build && npm run preview:pages        # local Cloudflare Pages emulation on :8788
npm run deploy:check -- http://localhost:8788 # or a deployed URL, e.g. https://clay.pages.dev
```

The deploy job runs `deploy:check` against every new deployment.

### Perf baseline for CI

The benchmark skips on CI until a baseline for the runner exists. To record one, run the workflow manually (**Actions → CI → Run workflow**, tick _update-perf-baseline_). Download the `perf-baseline` artifact, copy its `ci-windows-latest` entry into `tests/perf/baseline.json`, and commit.

## Debug tools

Development builds (`npm run dev`) include a debug panel, a stats overlay, debug drawing and a free-fly camera. Production builds leave them out entirely (`__DEBUG__` compile-time flag). Set `VITE_DEBUG=true` in `.env.local` to include them in a build anyway.

| Key     | Action                                                                                         |
| ------- | ---------------------------------------------------------------------------------------------- |
| `` ` `` | Toggle the debug panel (lil-gui)                                                               |
| `Alt+1` | Toggle the stats overlay (FPS, frame ms, draw calls, triangles, textures, memory)              |
| `Alt+2` | Toggle debug drawing                                                                           |
| `Alt+3` | Toggle the free-fly camera: WASD/arrows, Q/E down/up, Shift fast, right-drag look, wheel speed |

In code, register tunable values and draw helpers. Both are no-ops in production:

```ts
engine.debug.folder('Wind').number(wind, 'speed', { min: 0, max: 30 }).monitor(wind, 'gust');
engine.debugDraw.arrow(origin, windDirection, wind.speed, { color: 0x00aaff });
engine.debugDraw.path(trajectoryPoints, { duration: 2, xray: true });
```

The panel's **copy values (JSON)** button copies all current values so you can paste tuned numbers back into code. The running game is available as `window.clay` in the browser console.

## Assets

Artists: read [`docs/asset-guidelines.md`](docs/asset-guidelines.md) (units, naming, budgets, export checklist) and install the Blender preset from [`tools/blender/`](tools/blender/README.md). Record third-party assets in [`docs/assets-licenses.md`](docs/assets-licenses.md).

In code, load assets through `engine.assets` or a venue manifest:

```ts
const bundle = await loadManifest(engine.assets, 'venues/countryside/manifest.json');
await bundle.preload((progress) => updateLoadingBar(progress));
const trapHouse = bundle.get('trap_house', 'gltf').scene;
```

## Tech stack

- three.js r187 (pinned), TypeScript 6 (strict), Vite 8
- Vitest 5 for unit tests
- ESLint 10 (typescript-eslint, type-aware rules) and Prettier 3
- Husky and lint-staged for Git hooks, Git LFS for assets
- gltf-transform, Meshopt and KTX-Software for the asset pipeline
