# Clay Shooting 3D

A photorealistic 3D clay pigeon shooting game for the browser, built with [three.js](https://threejs.org).

- Product backlog: [`docs/user-stories.md`](docs/user-stories.md)
- Task breakdown and progress: [`docs/tasks.md`](docs/tasks.md)

## Requirements

- **Node.js** 22.22.1 or newer (`node -v`)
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
