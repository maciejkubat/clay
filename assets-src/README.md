# assets-src

Source exports for game assets (GLB/glTF from Blender, HDRIs, audio). Binary files are stored in Git LFS.

- Layout: `assets-src/<category>/<asset>/...`, mirrored into `public/assets/` by `npm run assets:optimize`
- Rules: [docs/asset-guidelines.md](../docs/asset-guidelines.md)
- Licenses: record every third-party asset in [docs/assets-licenses.md](../docs/assets-licenses.md)

Files starting with `.` or `_`, Markdown files and working files (`.blend`, `.spp`, `.psd`) are ignored by the pipeline.
