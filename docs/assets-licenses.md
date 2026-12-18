# Asset Licenses

Every asset in `assets-src/` or `public/assets/` that we didn't create from scratch **must** have a row here before it is merged. This covers models, textures, HDRIs, sounds, fonts, and assets that were modified or derived from third-party material.

## Allowed licenses

| License                                   | OK to use?  | Obligations                                                                                        |
| ----------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------- |
| CC0 / public domain                       | Yes         | None (record the source anyway)                                                                    |
| CC BY 4.0                                 | Yes         | Credit the author in the in-game Credits screen (US-8.1)                                           |
| CC BY-SA                                  | Ask first   | Share-alike may apply to derived assets. Needs team agreement                                      |
| CC BY-NC / NC-ND                          | **No**      | Non-commercial or no-derivatives terms are incompatible with shipping or modifying                 |
| Paid marketplace / store licenses         | Check terms | Must allow use in a web game and distribution in compiled form. Record the license name or version |
| Engine-restricted licenses                | Check terms | Some libraries restrict use to a specific engine. Confirm use with three.js / web is allowed       |
| "Free for personal use", unknown, missing | **No**      |                                                                                                    |

Common sources: [Poly Haven](https://polyhaven.com) (CC0), [ambientCG](https://ambientcg.com) (CC0), [Freesound](https://freesound.org) (check each sound: CC0 or CC BY only). For Quixel Megascans / Fab, check that the current license terms allow use outside Unreal Engine before using any asset.

## How to add an entry

1. Add a row to the table below, in the right category, sorted by asset path.
2. Keep a copy of the license text or receipt for paid assets in the team's shared drive. Link it in _Notes_.
3. If the license needs attribution, put the exact credit text in the _Attribution_ column. The Credits screen is generated from it.

## Register

<!--
Template row (copy, fill in, keep the column order):
| `public/assets/<path>` | Source name | <https://source.url/asset> | CC0 | Author Name | — | YYYY-MM-DD | Your name | Modified: resized, packed ORM |
-->

### Models

| Asset path                                | Source                                              | URL | License       | Author    | Attribution | Date added | Added by | Notes                                                                                   |
| ----------------------------------------- | --------------------------------------------------- | --- | ------------- | --------- | ----------- | ---------- | -------- | --------------------------------------------------------------------------------------- |
| `struct/*`, `prop/*`, `fx/*` range assets | Generated in Blender (`build_range_assets.py`)      | —   | Project-owned | Clay team | —           | 2026-12-18 | Claude   | US-1.2 trap/skeet buildings, stands, markers, props, clay debris; procedural PBR        |
| `veg/*` trees and bush                    | Generated in Blender (`build_vegetation_assets.py`) | —   | Project-owned | Clay team | —           | 2026-12-18 | Claude   | US-1.3 oak/birch/poplar/pine + hawthorn bush, LODs, billboard impostors, procedural PBR |
| `weapons/weapon_shotgun_ou/*`             | Generated in Blender (`build_weapon_asset.py`)      | —   | Project-owned | Clay team | —           | 2026-12-18 | Claude   | US-3.1 over-and-under shotgun + gloves, rig, 8 animation clips, procedural PBR          |

### Textures and materials

| Asset path                        | Source                                    | URL                                        | License       | Author             | Attribution | Date added | Added by | Notes                                                                 |
| --------------------------------- | ----------------------------------------- | ------------------------------------------ | ------------- | ------------------ | ----------- | ---------- | -------- | --------------------------------------------------------------------- |
| `terrain/layers/terrain_dirt/*`   | Poly Haven: brown_mud_dry                 | <https://polyhaven.com/a/brown_mud_dry>    | CC0           | Rob Tuytel         | —           | 2026-12-18 | Claude   | 2K JPG (diff, nor_gl, arm → BaseColor, Normal, ORM). Real size 1.3 m  |
| `terrain/layers/terrain_grass/*`  | Poly Haven: leafy_grass                   | <https://polyhaven.com/a/leafy_grass>      | CC0           | Charlotte Baglioni | —           | 2026-12-18 | Claude   | 2K JPG (diff, nor_gl, arm → BaseColor, Normal, ORM). Real size 2 m    |
| `terrain/layers/terrain_gravel/*` | Poly Haven: floor_pebbles_01              | <https://polyhaven.com/a/floor_pebbles_01> | CC0           | Rob Tuytel         | —           | 2026-12-18 | Claude   | 2K JPG (diff, nor_gl, arm → BaseColor, Normal, ORM). Real size 3 m    |
| `terrain/layers/terrain_rock/*`   | Poly Haven: mossy_rock                    | <https://polyhaven.com/a/mossy_rock>       | CC0           | Rob Tuytel         | —           | 2026-12-18 | Claude   | 2K JPG (diff, nor_gl, arm → BaseColor, Normal, ORM). Real size 3 m    |
| `terrain/countryside/*`           | Generated (`scripts/generate-terrain.ts`) | —                                          | Project-owned | Clay team          | —           | 2026-12-18 | Claude   | Heightmap, splat map and macro variation, generated from a fixed seed |

### HDRIs and skies

| Asset path                           | Source                                           | URL                                                            | License | Author                 | Attribution | Date added | Added by | Notes                                                           |
| ------------------------------------ | ------------------------------------------------ | -------------------------------------------------------------- | ------- | ---------------------- | ----------- | ---------- | -------- | --------------------------------------------------------------- |
| `sky/sky_kloofendal_partly_cloudy/*` | Poly Haven: kloofendal_48d_partly_cloudy_puresky | <https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky> | CC0     | Greg Zaal, Jarod Guest | —           | 2026-12-18 | Claude   | 2K HDR, unclipped (21 EV). Used for sky lighting and background |

### Audio

| Asset path | Source | URL | License | Author | Attribution | Date added | Added by | Notes |
| ---------- | ------ | --- | ------- | ------ | ----------- | ---------- | -------- | ----- |

### Fonts

| Asset path | Source | URL | License | Author | Attribution | Date added | Added by | Notes |
| ---------- | ------ | --- | ------- | ------ | ----------- | ---------- | -------- | ----- |

### Code libraries bundled with assets (decoders, transcoders)

| Asset path                          | Source                      | URL                                  | License    | Author       | Attribution | Date added | Added by | Notes                                                |
| ----------------------------------- | --------------------------- | ------------------------------------ | ---------- | ------------ | ----------- | ---------- | -------- | ---------------------------------------------------- |
| `assets/basis_transcoder-*` (build) | three.js (Basis transcoder) | <https://github.com/mrdoob/three.js> | Apache-2.0 | Binomial LLC | —           | 2026-12-18 | Claude   | Bundled by Vite from `three/examples/jsm/libs/basis` |
| `assets/draco_*` (build)            | three.js (Draco decoder)    | <https://github.com/mrdoob/three.js> | Apache-2.0 | Google       | —           | 2026-12-18 | Claude   | Bundled by Vite from `three/examples/jsm/libs/draco` |
