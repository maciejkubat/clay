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

| Asset path | Source | URL | License | Author | Attribution | Date added | Added by | Notes |
| ---------- | ------ | --- | ------- | ------ | ----------- | ---------- | -------- | ----- |

### Textures and materials

| Asset path | Source | URL | License | Author | Attribution | Date added | Added by | Notes |
| ---------- | ------ | --- | ------- | ------ | ----------- | ---------- | -------- | ----- |

### HDRIs and skies

| Asset path | Source | URL | License | Author | Attribution | Date added | Added by | Notes |
| ---------- | ------ | --- | ------- | ------ | ----------- | ---------- | -------- | ----- |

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
