# Asset Guidelines

How to build, name, export and optimize 3D assets for Clay Shooting 3D, so they look photorealistic and still fit the performance budgets (US-10.2, US-10.5).

- **Export:** Blender preset and checklist, see [Export checklist](#export-checklist) and [`tools/blender/`](../tools/blender/README.md)
- **Optimization:** `npm run assets:optimize`, see [Pipeline](#pipeline)
- **Licenses:** every third-party asset must be recorded in [`assets-licenses.md`](./assets-licenses.md)

---

## 1. Units, axes and pivots

| Rule             | Value                                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit             | **1 unit = 1 metre.** Blender: Scene > Units > Metric, Unit Scale 1.0                                                                                            |
| Up axis          | Model Z-up in Blender. The glTF exporter converts to Y-up ("+Y Up" enabled in the preset)                                                                        |
| Forward          | The front of an asset faces Blender **-Y** (what you see in Front view, numpad 1). In three.js this becomes **+Z**                                               |
| Transforms       | Apply all transforms before export (Ctrl+A > All Transforms): location at the pivot, rotation 0, scale 1                                                         |
| Pivot (props)    | Bottom centre, on the ground plane, so the object can be placed with `terrain.getHeightAt()`                                                                     |
| Pivot (special)  | Trap machines: throwing-arm axis. Shotgun: grip point at the trigger hand. Clays: geometric centre                                                               |
| Real-world scale | Check against references: standard clay 110 mm diameter, 25–26 mm high. Skeet house window 1.07 m above ground. Shooting station 1 × 1 m. Eye height about 1.7 m |

## 2. Naming

Use lowercase `snake_case` ASCII, with no spaces. Names end up in URLs and code.

| Thing                   | Pattern                           | Example                             |
| ----------------------- | --------------------------------- | ----------------------------------- |
| Asset (file and folder) | `<category>_<name>[_<variant>]`   | `struct_trap_house`, `prop_bench_a` |
| Mesh object             | `<asset>[_<part>]_LOD<n>`         | `prop_bench_a_LOD0`                 |
| Collision mesh          | `<asset>_COL`                     | `struct_trap_house_COL`             |
| Material                | `M_<name>`                        | `M_weathered_wood`                  |
| Texture                 | `<asset or material>_<Map>.<ext>` | `prop_bench_a_BaseColor.png`        |
| Animation action        | `<verb>` (lowercase)              | `idle`, `mount`, `fire`, `reload`   |
| Gameplay marker (empty) | `MK_<purpose>[_<n>]`              | `MK_station_1`, `MK_trap_origin`    |

**Categories:** `struct` (range buildings), `prop`, `veg` (vegetation), `terrain`, `gun`, `clay`, `fx`, `sky`.

**Texture map suffixes:** `_BaseColor`, `_Normal`, `_ORM`, `_Emissive`, `_Opacity` (only if it isn't in the BaseColor alpha), `_Height` (terrain only).

Gameplay data (station numbers, trap ids) goes into **custom properties** on objects. They are exported as glTF `extras` and show up in three.js as `object.userData`.

## 3. Folder layout

```
assets-src/                 Source exports (glTF/GLB, PNG, HDR...), Git LFS, not shipped
  <category>/<asset>/       e.g. assets-src/struct/struct_trap_house/struct_trap_house.glb
public/assets/              Optimized output of `npm run assets:optimize`, shipped
  <category>/<asset>/       same structure as assets-src
  venues/<venue>/manifest.json   what each venue preloads and lazy-loads (see §9)
```

Keep `.blend` and Substance working files outside the repo (shared drive), or in `assets-src/` if the team agrees on LFS storage. Never put them in `public/`.

## 4. Geometry budgets

Triangle counts for **LOD0**. Each LOD should have about 50% fewer triangles than the previous one.

| Asset type                   | LOD0 triangles | LODs                 | Notes                                    |
| ---------------------------- | -------------: | -------------------- | ---------------------------------------- |
| First-person shotgun + hands |        50k–80k | 1                    | Hero asset, always on screen             |
| Clay target (each type)      |       500–1.5k | 1                    | Plus pre-fractured variants (US-4.4)     |
| Range structures             |         5k–20k | LOD0–LOD2            | Trap house, skeet houses, stands         |
| Props                        |        0.5k–5k | LOD0–LOD1            | Benches, signs, shell bins               |
| Trees                        |        20k–50k | LOD0–LOD2 + impostor | Impostor beyond about 150 m (US-1.3)     |
| Bushes                       |          2k–8k | LOD0–LOD1            | Instanced                                |
| Grass blade cluster          |          < 200 | 1                    | Instanced in large numbers. Keep it tiny |

General rules:

- Quads and tris only (no n-gons on deforming meshes), no loose vertices or zero-area faces.
- Use smooth shading with **auto-smooth / sharp edges** marked. Hard edges must have UV seams.
- **One material per mesh where possible.** Every material is an extra draw call.
- Reuse meshes through instancing rather than duplicating geometry in the file (Alt+D linked duplicates export as shared meshes).

## 5. Materials and textures

**Workflow:** PBR metallic/roughness, using the Principled BSDF only, with image textures connected directly. Bake procedural nodes, AO and complex node setups to textures before export. The exporter can't translate them.

| Map       | Color space | Channels                                | glTF slot                                       | Compression (pipeline) |
| --------- | ----------- | --------------------------------------- | ----------------------------------------------- | ---------------------- |
| BaseColor | sRGB        | RGB (+A for alpha mask)                 | `baseColorTexture`                              | KTX2 ETC1S             |
| Normal    | Linear      | RGB, **OpenGL convention (+Y up)**      | `normalTexture`                                 | KTX2 UASTC             |
| ORM       | Linear      | **R = AO, G = Roughness, B = Metallic** | `occlusionTexture` + `metallicRoughnessTexture` | KTX2 UASTC             |
| Emissive  | sRGB        | RGB                                     | `emissiveTexture`                               | KTX2 ETC1S             |

- **ORM packing:** one texture feeds both the occlusion and the metallic/roughness slots, which saves a texture fetch and memory. In Blender, connect the image through a _Separate Color_ node: G to Roughness, B to Metallic, and R to the _Occlusion_ input of a custom node group named `glTF Material Output`. The exporter reads occlusion only from that group.
- **Normal maps** must be baked in OpenGL format. Substance Painter's DirectX default must be switched to OpenGL. Bake with MikkTSpace tangents and export tangents (the preset does this).
- **Resolution:** powers of two (512, 1024, 2048). **4096 only for hero assets** (shotgun, terrain macro maps) and only with agreement. The pipeline caps textures at 2048 by default.
- **Texel density targets:**

  | Distance from the player | Density   | Examples                        |
  | ------------------------ | --------- | ------------------------------- |
  | First person (in hand)   | 4096 px/m | Shotgun, hands                  |
  | Near (stand, under 10 m) | 1024 px/m | Stand, gun rest, shell bin      |
  | Mid (10–50 m)            | 512 px/m  | Trap house, skeet houses, fence |
  | Far (over 50 m)          | 256 px/m  | Distant structures, tree LOD1+  |

- **Realism checklist:** albedo in physically plausible ranges (no pure black or white: sRGB about 30–240), roughness varies (no flat 0.5), and edge wear, dirt and moisture are visible where they make sense (US-1.2).
- **Alpha:** foliage and fences use alpha **MASK** (cutoff 0.5). Use **BLEND** only for glass and smoke, because it is expensive and sorts badly. Double-sided only for foliage and thin cards.

## 6. LODs

- Name meshes `_LOD0`, `_LOD1`, `_LOD2` as siblings under one parent empty named after the asset. The game builds a `THREE.LOD` from them (T-10.5.2).
- Keep the same pivot, bounds and materials across LODs.
- Starting switch distances, tuned per asset in-engine: LOD1 at about 30 m, LOD2 at about 80 m, impostor at about 150 m.

## 7. Animation

- Bake to keyframes at 30 fps. Use one **action per animation**, named like the clip (`idle`, `fire`, ...), with the "Actions" export mode.
- Rigged assets: one armature, at most 4 bone influences per vertex, root bone at the origin.
- Animated pivots (trap arm, gun action) must be real objects or bones. Don't use object-level parenting tricks that break when the hierarchy is flattened.

## 8. Pipeline

1. Export the asset with the **Clay Game Glb** Blender preset into `assets-src/<category>/<asset>/`.
2. Run:

   ```bash
   npm run assets:optimize              # only changed files
   npm run assets:optimize -- --force   # rebuild everything
   ```

   The pipeline ([`scripts/optimize-assets.ts`](../scripts/optimize-assets.ts)) does, per glTF/GLB:
   dedupe, instancing, weld, prune, animation resampling, texture resize (max 2048, power of two),
   **KTX2** compression (UASTC for normal/ORM, ETC1S for color) and **Meshopt** geometry compression.
   **Standalone textures** named with a map suffix (`_BaseColor`, `_Emissive`, `_Normal`, `_ORM`, e.g. terrain layers) are resized and converted to WebP: color maps lossy (quality 90), data maps near-lossless (each channel within ±4/255; lossy WebP would bleed between packed channels). A `_pipeline.json` file in a folder overrides settings for that folder and below, e.g. `{ "maxTextureSize": 1024 }` in `assets-src/terrain/layers/`.
   Other files (HDR, EXR, JSON, audio, heightmaps, splat maps) are copied unchanged.

3. Check the printed size report. Then commit both `assets-src/` and `public/assets/` (Git LFS stores the binaries).

**KTX2 needs [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) 4.4 or newer** (the `ktx` command on PATH). Without it the pipeline falls back to WebP textures and prints a warning. Release builds must use `--require-ktx2`.

Options: `--input <dir>`, `--output <dir>`, `--max-texture <px>`, `--draco` (Draco instead of Meshopt), `--no-ktx2`, `--require-ktx2`, `--force`. Run with `--help` for details.

## 9. Venue manifests

Each venue lists its assets in `public/assets/venues/<venue>/manifest.json` (schema: [`schemas/asset-manifest.schema.json`](../schemas/asset-manifest.schema.json)). `preload` entries load behind the loading screen. `lazy` entries load on demand.

```json
{
  "$schema": "../../../../schemas/asset-manifest.schema.json",
  "id": "countryside",
  "version": 1,
  "preload": [
    { "key": "sky", "type": "hdr", "url": "sky/countryside_noon_4k.hdr", "bytes": 24000000 },
    {
      "key": "trap_house",
      "type": "gltf",
      "url": "struct/struct_trap_house/struct_trap_house.glb"
    },
    {
      "key": "grass_albedo",
      "type": "texture",
      "url": "terrain/grass/grass_BaseColor.ktx2",
      "colorSpace": "srgb"
    }
  ],
  "lazy": [
    {
      "key": "skeet_high_house",
      "type": "gltf",
      "url": "struct/struct_skeet_high/struct_skeet_high.glb"
    }
  ]
}
```

URLs are relative to the asset root (`VITE_ASSET_BASE_URL`, default `/assets/`). `bytes` is optional and only makes the progress bar more accurate.

## Export checklist

Go through this before every export:

**Scene**

- [ ] Units metric, unit scale 1.0, and the asset matches real-world references (§1)
- [ ] All transforms applied (scale 1, rotation 0), pivot in the right place
- [ ] Front faces Blender -Y
- [ ] Names follow §2 (asset, meshes with `_LOD<n>`, materials `M_`, markers `MK_`)
- [ ] Only the asset's objects are selected. No cameras, lights or helper objects

**Geometry**

- [ ] Within the triangle budget (§4) and LODs present where required
- [ ] No n-gons on deforming parts, no loose geometry (Mesh > Clean Up > Delete Loose)
- [ ] Normals face outward (Overlay > Face Orientation is blue), sharp edges marked
- [ ] UVs in 0–1 (except tiling materials), no overlapping UVs on baked maps

**Materials**

- [ ] Principled BSDF only, image textures connected directly, procedurals baked
- [ ] Texture names and suffixes follow §2, sizes are powers of two
- [ ] BaseColor and Emissive set to sRGB, Normal and ORM set to Non-Color
- [ ] Normal maps in OpenGL format
- [ ] Alpha mode set correctly (Opaque, Alpha Clip or Alpha Blend)

**Animation (if any)**

- [ ] One action per clip, named per §2, baked at 30 fps
- [ ] At most 4 bone influences per vertex

**Export and after**

- [ ] Exported with the **Clay Game Glb** preset, _Selected Objects_ only
- [ ] Opens without warnings in <https://gltf.report> or <https://github.khronos.org/glTF-Validator/>
- [ ] `npm run assets:optimize` ran, and output size is within expectations
- [ ] Third-party sources recorded in `docs/assets-licenses.md`
