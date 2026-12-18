# Blender tools

## glTF export preset: "Clay Game Glb"

[`presets/operator/export_scene.gltf/clay_game_glb.py`](presets/operator/export_scene.gltf/clay_game_glb.py) sets the glTF exporter options the asset pipeline expects: GLB, selected objects only, +Y up, modifiers applied, tangents, custom properties as extras, actions as animations, and no Draco (the pipeline compresses).

### Install

Copy the `presets` folder into your Blender user scripts folder (merge with what's there):

| OS      | Folder                                                     |
| ------- | ---------------------------------------------------------- |
| Windows | `%APPDATA%\Blender Foundation\Blender\<version>\scripts\`  |
| macOS   | `~/Library/Application Support/Blender/<version>/scripts/` |
| Linux   | `~/.config/blender/<version>/scripts/`                     |

On Windows (PowerShell), for Blender 4.2:

```powershell
Copy-Item -Recurse -Force tools\blender\presets "$env:APPDATA\Blender Foundation\Blender\4.2\scripts\"
```

Or, from the repo root in Git Bash / macOS / Linux, symlink it so updates apply automatically:

```bash
ln -s "$(pwd)/tools/blender/presets" "<blender scripts folder>/presets"
```

### Use

1. Select the asset's objects (meshes, LODs, armature, `MK_` markers).
2. **File > Export > glTF 2.0**.
3. In the **Operator Presets** dropdown at the top of the export panel, choose **Clay Game Glb**.
4. Save to `assets-src/<category>/<asset>/<asset>.glb`.
5. Run `npm run assets:optimize`.

Before exporting, go through the [export checklist](../../docs/asset-guidelines.md#export-checklist).
