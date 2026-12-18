# Blender glTF export preset: "Clay Game Glb"
# See docs/asset-guidelines.md and tools/blender/README.md.
#
# Property names differ between Blender versions, so the preset only sets the
# ones the installed exporter knows about. Tested property names: Blender 4.2 LTS+.
import bpy

op = bpy.context.active_operator

settings = {
    # Output
    "export_format": "GLB",
    "export_copyright": "",
    "will_save_settings": False,
    # What to include: one asset at a time, no scene helpers
    "use_selection": True,
    "use_visible": False,
    "use_renderable": False,
    "use_active_collection": False,
    "export_cameras": False,
    "export_lights": False,
    "export_extras": True,  # custom properties -> glTF extras -> three.js userData
    # Transform
    "export_yup": True,
    # Geometry
    "export_apply": True,  # apply modifiers
    "export_texcoords": True,
    "export_normals": True,
    "export_tangents": True,  # match MikkTSpace-baked normal maps
    "export_vertex_color": "MATERIAL",  # Blender 4.2+
    "export_colors": True,  # Blender < 4.2
    "use_mesh_edges": False,
    "use_mesh_vertices": False,
    # Compression is done by `npm run assets:optimize` (Meshopt + KTX2), not here
    "export_draco_mesh_compression_enable": False,
    # Materials and textures (the pipeline converts textures to KTX2)
    "export_materials": "EXPORT",
    "export_image_format": "AUTO",
    "export_keep_originals": False,
    # Animation
    "export_animations": True,
    "export_animation_mode": "ACTIONS",
    "export_frame_range": False,
    "export_frame_step": 1,
    "export_force_sampling": True,
    "export_optimize_animation_size": True,
    "export_skins": True,
    "export_all_influences": False,  # max 4 bone influences per vertex
    "export_def_bones": True,
    "export_morph": True,
    "export_morph_normal": True,
    "export_morph_tangent": False,
}

for name, value in settings.items():
    if hasattr(op, name):
        setattr(op, name, value)
