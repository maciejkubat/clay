# Builds the US-1.2 range assets in Blender and exports them to assets-src/.
#
# Run from Blender's Python (e.g. through the MCP execute code tool):
#   PROJECT_ROOT = "/path/to/clay"
#   exec(compile(open(PROJECT_ROOT + "/tools/blender/scripts/build_range_assets.py").read(),
#                "build_range_assets.py", "exec"))
#
# Models are procedural placeholders with real-world dimensions and PBR texture sets,
# following tools/blender/README.md and docs/asset-guidelines.md. Re-running overwrites
# the generated GLBs and textures deterministically.

import math
import os

import bpy
import numpy as np

PROJECT_ROOT = globals().get("PROJECT_ROOT", os.getcwd())
ASSET_ROOT = os.path.join(PROJECT_ROOT, "assets-src")
TEX_DIR = os.path.join(ASSET_ROOT, "materials", "_textures")
os.makedirs(TEX_DIR, exist_ok=True)

TEX_SIZE = 512

MATERIAL_TEXTURES = {
    "M_weathered_wood": "wood",
    "M_rusted_metal": "metal",
    "M_concrete_mossy": "concrete",
    "M_clay_orange": "clay_orange",
    "M_clay_black": "clay_black",
    "M_painted_white": "paint",
}

SOLID_MATERIALS = {
    "M_interior_dark": ((0.015, 0.018, 0.022, 1.0), 0.9, 0.0),
    "M_number_paint": ((0.05, 0.045, 0.04, 1.0), 0.55, 0.0),
    "M_safety_orange": ((0.82, 0.31, 0.055, 1.0), 0.5, 0.0),
}


# ---------------------------------------------------------------------------
# Procedural PBR texture generation (deterministic numpy + FFT noise)

def fnoise(seed, beta=2.5, ax=1.0, ay=1.0, size=TEX_SIZE):
    rng = np.random.default_rng(seed)
    white = rng.standard_normal((size, size))
    spectrum = np.fft.fft2(white)
    fy = np.fft.fftfreq(size)[:, None]
    fx = np.fft.fftfreq(size)[None, :]
    k = np.sqrt((fx * ax * size) ** 2 + (fy * ay * size) ** 2)
    k[0, 0] = 1.0
    spectrum = spectrum / (k ** (beta / 2.0))
    spectrum[0, 0] = 0.0
    n = np.real(np.fft.ifft2(spectrum))
    n = (n - n.min()) / (n.max() - n.min() + 1e-9)
    return n.astype(np.float32)


def normalize(n):
    return (n - n.min()) / (n.max() - n.min() + 1e-9)


def mix(a, b, t):
    if isinstance(t, np.ndarray) and t.ndim == 2:
        t = t[..., None]
    return a * (1.0 - t) + b * t


def solid(rgb, size=TEX_SIZE):
    arr = np.empty((size, size, 3), dtype=np.float32)
    arr[...] = np.array(rgb, dtype=np.float32)
    return arr


def normal_from_height(height, strength=1.2):
    gy, gx = np.gradient(height.astype(np.float32))
    nx = -gx * strength * TEX_SIZE / 64.0
    ny = gy * strength * TEX_SIZE / 64.0  # OpenGL normal (+Y up)
    nz = np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack(
        [nx / length * 0.5 + 0.5, ny / length * 0.5 + 0.5, nz / length * 0.5 + 0.5], axis=-1
    ).astype(np.float32)


def save_texture(prefix, kind, rgb):
    name = f"{prefix}_{kind}"
    path = os.path.join(TEX_DIR, name + ".png")
    h, w, _ = rgb.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    # Blender image buffers are bottom-up.
    rgba = rgba[::-1, :, :]
    img = bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def write_pbr(prefix, base, height, roughness, metallic, ao):
    save_texture(prefix, "BaseColor", base)
    save_texture(prefix, "Normal", normal_from_height(height))
    orm = np.stack([np.clip(ao, 0, 1), np.clip(roughness, 0, 1), np.clip(metallic, 0, 1)], axis=-1)
    save_texture(prefix, "ORM", orm)


def generate_textures():
    size = TEX_SIZE
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    # --- Weathered wood: horizontal boards, grey silvering, cracks and moss
    grain_lo = fnoise(101, 2.8, 3.0, 1.0)
    grain_mid = fnoise(102, 1.7, 9.0, 1.4)
    grain_fine = fnoise(103, 0.8, 1.0, 1.0)
    grain = normalize(0.55 * grain_lo + 0.3 * grain_mid + 0.15 * grain_fine)
    plank_coord = yy * 5.0
    plank_idx = np.floor(plank_coord).astype(np.int32) % 5
    plank_frac = plank_coord - np.floor(plank_coord)
    gap = np.minimum(plank_frac, 1.0 - plank_frac)
    gap_mask = np.clip(gap / 0.035, 0.0, 1.0) ** 0.6
    tones = np.array([0.92, 1.0, 0.88, 1.05, 0.97], dtype=np.float32)[plank_idx]
    base = np.array([0.31, 0.19, 0.10], dtype=np.float32) * (0.62 + 0.58 * grain[..., None])
    base *= tones[..., None]
    weather = np.clip((fnoise(104, 2.2, 2.0, 2.0) - 0.43) * 2.4, 0, 1) * 0.62
    silver = np.array([0.46, 0.44, 0.39], dtype=np.float32) * (0.72 + 0.45 * grain_fine[..., None])
    base = mix(base, silver, weather)
    moss = np.clip((fnoise(105, 2.5, 1.0, 1.0) - 0.56) * 3.8, 0, 1) * 0.55
    base = mix(base, np.array([0.16, 0.24, 0.09], dtype=np.float32), moss)
    base *= (0.33 + 0.67 * gap_mask)[..., None]
    height = 0.42 * grain + 0.36 * gap_mask + 0.22 * moss
    ao = 0.55 + 0.45 * gap_mask
    roughness = 0.72 + 0.15 * grain_fine + 0.1 * moss
    write_pbr("wood", base, height, roughness, np.zeros_like(height), ao)

    # --- Rusted metal: blued steel with orange/brown rust patches
    patch = fnoise(201, 2.3, 1.0, 1.0)
    rust = np.clip((patch - 0.46) * 5.0, 0, 1)
    rust_col = mix(
        np.array([0.33, 0.13, 0.05], dtype=np.float32),
        np.array([0.57, 0.26, 0.08], dtype=np.float32),
        normalize(fnoise(202, 1.6, 1.0, 1.0)),
    )
    steel = np.array([0.20, 0.22, 0.25], dtype=np.float32) * (
        0.8 + 0.3 * fnoise(203, 1.2, 4.0, 1.0)[..., None]
    )
    base = mix(steel, rust_col, rust * 0.86)
    base *= 0.86 + 0.28 * fnoise(204, 0.7, 1.0, 1.0)[..., None]
    height = rust * 0.65 + 0.2 * fnoise(204, 0.7, 1.0, 1.0) + 0.15 * fnoise(203, 1.2, 4.0, 1.0)
    roughness = 0.34 + 0.55 * rust + 0.1 * fnoise(205, 0.9, 1.0, 1.0)
    metallic = 0.86 * (1.0 - rust) + 0.04 * rust
    ao = 1.0 - 0.18 * rust
    write_pbr("metal", base, height, roughness, metallic, ao)

    # --- Mossy, stained concrete
    low = fnoise(301, 2.6, 1.0, 1.0)
    fine = fnoise(302, 0.9, 1.0, 1.0)
    base = np.array([0.48, 0.48, 0.45], dtype=np.float32) * (
        0.72 + 0.42 * low[..., None] + 0.16 * (fine[..., None] - 0.5)
    )
    dirt = np.clip((fnoise(303, 2.2, 2.0, 2.0) - 0.54) * 4.0, 0, 1) * 0.55
    base = mix(base, np.array([0.28, 0.23, 0.16], dtype=np.float32), dirt)
    moss = np.clip((fnoise(304, 2.4, 1.5, 1.5) - 0.55) * 4.5, 0, 1) * 0.62
    base = mix(base, np.array([0.15, 0.23, 0.08], dtype=np.float32), moss)
    height = 0.45 * low + 0.35 * fine + 0.2 * moss
    roughness = 0.82 + 0.1 * fine + 0.05 * moss
    ao = 0.82 + 0.18 * low
    write_pbr("concrete", base, height, roughness, np.zeros_like(height), ao)

    # --- Clay target materials
    fine = fnoise(401, 1.2, 1.0, 1.0)
    orange = np.array([0.86, 0.35, 0.07], dtype=np.float32) * (
        0.86 + 0.26 * fine[..., None]
    )
    smudge = np.clip((fnoise(402, 2.0, 1, 1) - 0.6) * 4, 0, 1) * 0.28
    orange = mix(orange, np.array([0.25, 0.12, 0.05], dtype=np.float32), smudge)
    write_pbr(
        "clay_orange",
        orange,
        fine * 0.5,
        0.4 + 0.16 * fine,
        np.zeros_like(fine),
        0.9 + 0.1 * fine,
    )

    black = np.array([0.085, 0.08, 0.075], dtype=np.float32) * (0.8 + 0.4 * fine[..., None])
    write_pbr(
        "clay_black",
        black,
        fine * 0.5,
        0.42 + 0.16 * fine,
        np.zeros_like(fine),
        0.9 + 0.1 * fine,
    )

    # --- Aged white/cream paint with rust streaks and grime
    low = fnoise(501, 2.4, 1.0, 1.0)
    streaks = fnoise(502, 1.8, 4.0, 0.6)
    base = np.array([0.83, 0.80, 0.70], dtype=np.float32) * (
        0.82 + 0.22 * low[..., None] + 0.12 * (streaks[..., None] - 0.5)
    )
    grime = np.clip((fnoise(503, 2.1, 1.0, 2.0) - 0.5) * 3.5, 0, 1) * 0.42
    base = mix(base, np.array([0.38, 0.32, 0.24], dtype=np.float32), grime)
    chip = np.clip((fnoise(504, 1.4, 1.0, 1.0) - 0.72) * 8.0, 0, 1)
    base = mix(base, np.array([0.35, 0.16, 0.07], dtype=np.float32), chip)
    height = low * 0.4 + streaks * 0.35 + chip * 0.25
    roughness = 0.55 + 0.25 * grime + 0.15 * chip
    metallic = 0.02 + 0.25 * chip
    ao = 1.0 - 0.15 * chip
    write_pbr("paint", base, height, roughness, metallic, ao)


# ---------------------------------------------------------------------------
# Materials

_gltf_group = None


def get_gltf_output_group():
    global _gltf_group
    if _gltf_group is not None:
        return _gltf_group
    group = bpy.data.node_groups.get("glTF Material Output")
    if group is None:
        group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        try:
            group.interface.new_socket(
                name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat"
            )
        except Exception:
            pass
    _gltf_group = group
    return group


def get_material(name):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links

    if name in SOLID_MATERIALS:
        color, roughness, metallic = SOLID_MATERIALS[name]
        bsdf = nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = color
            bsdf.inputs["Roughness"].default_value = roughness
            bsdf.inputs["Metallic"].default_value = metallic
        return mat

    prefix = MATERIAL_TEXTURES.get(name)
    if prefix is None:
        raise ValueError(f"Unknown material {name}")
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")

    def tex_node(kind, color_space, loc):
        img_path = os.path.join(TEX_DIR, f"{prefix}_{kind}.png")
        image = bpy.data.images.load(img_path, check_existing=True)
        image.colorspace_settings.name = color_space
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        node.interpolation = "Linear"
        node.location = loc
        return node

    base = tex_node("BaseColor", "sRGB", (-520, 260))
    links.new(base.outputs["Color"], bsdf.inputs["Base Color"])

    normal_tex = tex_node("Normal", "Non-Color", (-520, -40))
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.inputs["Strength"].default_value = 0.65
    normal_map.location = (-220, -40)
    links.new(normal_tex.outputs["Color"], normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])

    orm_tex = tex_node("ORM", "Non-Color", (-520, -340))
    separate = nodes.new("ShaderNodeSeparateColor")
    separate.location = (-220, -340)
    links.new(orm_tex.outputs["Color"], separate.inputs["Color"])
    links.new(separate.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(separate.outputs["Blue"], bsdf.inputs["Metallic"])
    try:
        out = nodes.new("ShaderNodeGroup")
        out.node_tree = get_gltf_output_group()
        out.location = (160, -340)
        links.new(separate.outputs["Red"], out.inputs["Occlusion"])
    except Exception as error:
        print("glTF occlusion hookup skipped:", error)
    return mat


# ---------------------------------------------------------------------------
# Geometry helpers

def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def assign_material(obj, mat_name):
    obj.data.materials.clear()
    obj.data.materials.append(get_material(mat_name))


def _apply_transform():
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def add_box(size, loc, mat_name, rot=(0, 0, 0), bevel=0.0, name="part"):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    _apply_transform()
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            pass
    assign_material(obj, mat_name)
    return obj


def add_cylinder(radius, depth, loc, mat_name, rot=(0, 0, 0), verts=16, name="part"):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    _apply_transform()
    assign_material(obj, mat_name)
    try:
        bpy.ops.object.shade_smooth()
    except Exception:
        pass
    return obj


def add_text(text, size, loc, mat_name, rot=(math.radians(90), 0, 0), extrude=0.006):
    curve = bpy.data.curves.new("text_curve", "FONT")
    curve.body = text
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.size = size
    curve.extrude = extrude
    obj = bpy.data.objects.new("text", curve)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rot
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    _apply_transform()
    assign_material(obj, mat_name)
    return obj


def join_parts(parts, name):
    if not parts:
        raise ValueError(f"No geometry for {name}")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name
    return obj


def triangulate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new("Triangulate", "TRIANGULATE")
    mod.keep_custom_normals = False
    try:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except Exception:
        pass
    return obj


def add_mesh_object(name, verts, faces, mat_name, location=(0, 0, 0), rotation=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    _apply_transform()
    assign_material(obj, mat_name)
    return obj


# ---------------------------------------------------------------------------
# Asset builders

def build_trap_house(detail):
    parts = []
    bevel = 0.04 if detail == 0 else 0.0
    # Concrete bunker body, front faces Blender -Y (three.js +Z): 14 m wide, 3.2 m deep.
    parts.append(
        add_box((14.0, 3.2, 0.95), (0, 0, 0.475), "M_concrete_mossy", bevel=bevel, name="body")
    )
    # Roof slab with overhang, slightly sloped toward the front
    roof_rot = (math.radians(-3.5), 0, 0)
    parts.append(
        add_box((14.6, 3.8, 0.18), (0, 0, 1.06), "M_concrete_mossy", rot=roof_rot, bevel=bevel, name="roof")
    )
    # Dark firing slot along the front face where clays emerge
    parts.append(
        add_box((13.2, 0.08, 0.26), (0, -1.61, 0.73), "M_interior_dark", name="slot")
    )
    # Rusted metal lip / hatch frame above and below the slot
    parts.append(
        add_box((13.5, 0.12, 0.06), (0, -1.66, 0.91), "M_rusted_metal", name="lip_top")
    )
    parts.append(
        add_box((13.5, 0.16, 0.07), (0, -1.68, 0.54), "M_rusted_metal", name="lip_bottom")
    )
    # Painted safety stripe across the lower front
    parts.append(
        add_box((11.0, 0.03, 0.12), (0, -1.615, 0.31), "M_clay_orange", name="stripe")
    )
    if detail <= 1:
        # Concrete buttresses/fins on the front
        fin_count = 6 if detail == 0 else 4
        for i in range(fin_count):
            x = -6.25 + i * (12.5 / (fin_count - 1))
            parts.append(
                add_box((0.22, 0.32, 0.85), (x, -1.78, 0.43), "M_concrete_mossy", bevel=bevel, name=f"fin{i}")
            )
    if detail == 0:
        # Split metal hatches on the front face
        for i, x in enumerate((-4.6, 0.0, 4.6)):
            parts.append(
                add_box((3.8, 0.05, 0.28), (x, -1.67, 0.73), "M_rusted_metal", bevel=0.02, name=f"hatch{i}")
            )
        # Rear access door hint
        parts.append(
            add_box((1.0, 0.06, 0.62), (4.8, 1.63, 0.42), "M_rusted_metal", bevel=0.02, name="door")
        )
    return parts


def build_skeet_house(detail, high=True):
    width, depth = 3.6, 3.0
    base_h = 0.22
    wall_h = 3.45 if high else 1.22
    wall_top = base_h + wall_h
    window_z = 3.05 if high else 1.07
    window_size = (1.15, 0.52) if high else (1.25, 0.42)
    bevel = 0.03 if detail == 0 else 0.0
    parts = []
    # Concrete pad
    parts.append(
        add_box((width + 0.4, depth + 0.4, base_h), (0, 0, base_h / 2), "M_concrete_mossy", bevel=bevel, name="base")
    )
    # Wooden walls (solid box, textured as boards)
    parts.append(
        add_box((width, depth, wall_h), (0, 0, base_h + wall_h / 2), "M_weathered_wood", bevel=bevel, name="walls")
    )
    # Dark window opening on the front (-Y) face
    parts.append(
        add_box(
            (window_size[0], 0.06, window_size[1]),
            (0, -depth / 2 - 0.025, window_z),
            "M_interior_dark",
            name="window",
        )
    )
    # Painted window trim
    trim = 0.09
    for i, (sx, sz, x, z) in enumerate(
        [
            (window_size[0] + 2 * trim, trim, 0, window_z + window_size[1] / 2 + trim / 2),
            (window_size[0] + 2 * trim, trim, 0, window_z - window_size[1] / 2 - trim / 2),
            (trim, window_size[1], -window_size[0] / 2 - trim / 2, window_z),
            (trim, window_size[1], window_size[0] / 2 + trim / 2, window_z),
        ]
    ):
        parts.append(
            add_box((sx, 0.07, sz), (x, -depth / 2 - 0.06, z), "M_painted_white", name=f"trim{i}")
        )
    # Gable roof with overhang (ridge along Y).
    span = width + 0.5
    rise = 0.72 if high else 0.48
    angle = math.atan2(rise, span / 2)
    slope_len = math.hypot(span / 2, rise) + 0.08
    roof_z = wall_top + rise / 2
    parts.append(
        add_box(
            (slope_len, depth + 0.45, 0.09),
            (-span / 4, 0, roof_z),
            "M_rusted_metal",
            rot=(0, -angle, 0),
            bevel=bevel,
            name="roof_l",
        )
    )
    parts.append(
        add_box(
            (slope_len, depth + 0.45, 0.09),
            (span / 4, 0, roof_z),
            "M_rusted_metal",
            rot=(0, angle, 0),
            bevel=bevel,
            name="roof_r",
        )
    )
    # Corner and front support posts / battens
    if detail <= 1:
        post_x = width / 2 + 0.04
        for side in (-1, 1):
            parts.append(
                add_box(
                    (0.12, 0.12, wall_h),
                    (side * post_x, -depth / 2 - 0.04, base_h + wall_h / 2),
                    "M_weathered_wood",
                    bevel=bevel,
                    name="post_front",
                )
            )
        if detail == 0:
            batten_count = 7
            for i in range(batten_count):
                x = -width / 2 + 0.35 + i * ((width - 0.7) / (batten_count - 1))
                if abs(x) < window_size[0] / 2 + 0.12 and abs(window_z - (base_h + wall_h / 2)) < wall_h / 2:
                    # Skip battens crossing the window
                    if abs(x) < window_size[0] / 2 + 0.1:
                        continue
                parts.append(
                    add_box((0.07, 0.04, wall_h - 0.1), (x, -depth / 2 - 0.025, base_h + wall_h / 2), "M_weathered_wood", name="batten")
                )
            # Simple door on the side
            parts.append(
                add_box((0.06, 0.85, 1.85 if high else 1.0), (width / 2 + 0.03, 0.35, base_h + (0.95 if high else 0.55)), "M_weathered_wood", bevel=0.02, name="door")
            )
            parts.append(
                add_box((0.07, 0.08, 0.08), (width / 2 + 0.08, 0.12, base_h + (1.15 if high else 0.75)), "M_rusted_metal", name="handle")
            )
    return parts


def build_shooting_station(detail):
    parts = []
    bevel = 0.015 if detail == 0 else 0.0
    # Deck: 1.2 x 1.2 m wooden platform
    if detail == 0:
        for i in range(5):
            x = -0.48 + i * 0.24
            parts.append(
                add_box((0.22, 1.2, 0.08), (x, 0, 0.06), "M_weathered_wood", bevel=bevel, name=f"deck{i}")
            )
    else:
        parts.append(add_box((1.2, 1.2, 0.08), (0, 0, 0.06), "M_weathered_wood", bevel=bevel, name="deck"))
    # Cage posts and top rails (open toward the back, +Y)
    post_h = 1.15
    for side in (-1, 1):
        for y in (-0.55, 0.55):
            parts.append(
                add_box((0.075, 0.075, post_h), (side * 0.56, y, post_h / 2), "M_weathered_wood", bevel=bevel, name="post")
            )
    # Front gun rest rail and side rails
    parts.append(
        add_box((1.2, 0.1, 0.08), (0, -0.55, 1.05), "M_weathered_wood", bevel=bevel, name="front_rail")
    )
    parts.append(
        add_box((1.15, 0.08, 0.07), (0, 0.55, 1.05), "M_weathered_wood", bevel=bevel, name="back_rail")
    )
    for side in (-1, 1):
        parts.append(
            add_box((0.08, 1.1, 0.07), (side * 0.56, 0, 1.05), "M_weathered_wood", bevel=bevel, name="side_rail")
        )
    # Gun rest bracket on the front rail
    parts.append(
        add_box((0.18, 0.12, 0.1), (0, -0.55, 1.14), "M_rusted_metal", bevel=0.015, name="gun_rest")
    )
    parts.append(
        add_box((0.05, 0.05, 0.18), (0, -0.55, 0.95), "M_rusted_metal", name="gun_rest_stem")
    )
    if detail == 0:
        # Diagonal braces and a painted number plate base
        for side in (-1, 1):
            parts.append(
                add_box(
                    (0.055, 0.055, 0.8),
                    (side * 0.56, -0.32, 0.39),
                    "M_weathered_wood",
                    rot=(math.radians(28), 0, 0),
                    name="brace",
                )
            )
    if detail == 0:
        # Low front skirt boards
        for i in range(3):
            x = -0.4 + i * 0.4
            parts.append(add_box((0.36, 0.035, 0.32), (x, -0.56, 0.31), "M_weathered_wood", bevel=bevel, name="skirt"))
    return parts


def build_station_marker(number):
    def lod(detail):
        parts = [
            add_box((0.06, 0.06, 0.95), (0, 0, 0.475), "M_painted_white", bevel=0.01 if detail == 0 else 0),
            add_box((0.34, 0.035, 0.34), (0, -0.055, 0.95), "M_painted_white", bevel=0.01 if detail == 0 else 0),
            add_box((0.34, 0.02, 0.05), (0, -0.078, 0.8), "M_safety_orange"),
            add_text(str(number), 0.24, (0, -0.085, 0.99), "M_number_paint"),
        ]
        return parts

    return [
        lambda: lod(0),
        lambda: lod(1),
    ]


def build_fence(detail):
    parts = []
    bevel = 0.015 if detail == 0 else 0.0
    length = 2.4
    # Two posts
    for x in (-length / 2, length / 2):
        parts.append(
            add_box((0.11, 0.11, 1.25), (x, 0, 0.625), "M_weathered_wood", bevel=bevel, name="post")
        )
    # Horizontal rails
    for z in (0.42, 0.92):
        parts.append(
            add_box((length + 0.1, 0.055, 0.12), (0, -0.01, z), "M_weathered_wood", bevel=bevel, name="rail")
        )
    if detail == 0:
        # Diagonal brace and metal nails/brackets
        parts.append(
            add_box(
                (0.055, 0.05, 1.15),
                (0, 0.035, 0.66),
                "M_weathered_wood",
                rot=(0, math.radians(43), 0),
                name="brace",
            )
        )
        for x in (-length / 2, length / 2):
            parts.append(
                add_box((0.13, 0.12, 0.06), (x, 0, 1.12), "M_rusted_metal", name="cap")
            )
    return parts


def build_bench(detail):
    parts = []
    bevel = 0.015 if detail == 0 else 0.0
    # Seat slats
    for i in range(4 if detail == 0 else 1):
        if detail == 0:
            y = -0.17 + i * 0.115
            parts.append(add_box((1.8, 0.1, 0.055), (0, y, 0.46), "M_weathered_wood", bevel=bevel, name=f"seat{i}"))
        else:
            parts.append(add_box((1.8, 0.45, 0.06), (0, 0, 0.46), "M_weathered_wood", name="seat"))
    # Back rest slats (tilted slightly)
    for i in range(3 if detail == 0 else 1):
        z = 0.7 + i * 0.13 if detail == 0 else 0.82
        parts.append(
            add_box((1.8, 0.055, 0.1), (0, 0.23 + (z - 0.65) * 0.13, z), "M_weathered_wood", rot=(math.radians(-8), 0, 0), bevel=bevel, name="back")
        )
    # Rusted metal legs / supports
    for x in (-0.75, 0.75):
        for y in (-0.16, 0.16):
            parts.append(
                add_box((0.07, 0.07, 0.46), (x, y, 0.23), "M_rusted_metal", name="leg")
            )
        parts.append(
            add_box((0.07, 0.07, 0.55), (x, 0.25, 0.72), "M_rusted_metal", rot=(math.radians(-8), 0, 0), name="backpost")
        )
    if detail == 0:
        for x in (-0.8, 0.8):
            parts.append(add_box((0.06, 0.48, 0.06), (x, 0.03, 0.67), "M_rusted_metal", name="arm"))
    return parts


def build_shell_bin(detail):
    parts = []
    verts = 16 if detail == 0 else 10
    parts.append(add_cylinder(0.24, 0.78, (0, 0, 0.39), "M_rusted_metal", verts=verts, name="bin"))
    parts.append(add_cylinder(0.255, 0.06, (0, 0, 0.78), "M_rusted_metal", verts=verts, name="rim"))
    parts.append(add_cylinder(0.205, 0.015, (0, 0, 0.805), "M_interior_dark", verts=verts, name="opening"))
    if detail == 0:
        parts.append(add_cylinder(0.255, 0.05, (0, 0, 0.14), "M_rusted_metal", verts=verts, name="band"))
        parts.append(add_box((0.16, 0.04, 0.03), (0, -0.25, 0.55), "M_rusted_metal", name="handle"))
        parts.append(add_box((0.28, 0.025, 0.16), (0, -0.245, 0.42), "M_painted_white", name="label"))
    return parts


def build_signage(detail):
    parts = []
    bevel = 0.015 if detail == 0 else 0.0
    for x in (-0.78, 0.78):
        parts.append(add_box((0.085, 0.085, 1.9), (x, 0, 0.95), "M_weathered_wood", bevel=bevel, name="post"))
    parts.append(add_box((1.95, 0.075, 0.72), (0, -0.02, 1.5), "M_weathered_wood", bevel=bevel, name="board"))
    parts.append(add_box((1.72, 0.03, 0.52), (0, -0.07, 1.5), "M_painted_white", bevel=bevel, name="panel"))
    parts.append(add_box((1.72, 0.04, 0.045), (0, -0.085, 1.75), "M_clay_orange", name="stripe_top"))
    parts.append(add_box((1.72, 0.04, 0.045), (0, -0.085, 1.25), "M_clay_orange", name="stripe_bottom"))
    if detail == 0:
        parts.append(add_text("CLAY RANGE", 0.16, (0, -0.102, 1.5), "M_number_paint"))
    return parts


def build_clay_box(detail):
    parts = []
    bevel = 0.012 if detail == 0 else 0.0
    # Crate walls
    parts.append(add_box((0.68, 0.48, 0.035), (0, 0, 0.02), "M_weathered_wood", name="bottom"))
    for y in (-0.225, 0.225):
        parts.append(add_box((0.68, 0.035, 0.32), (0, y, 0.17), "M_weathered_wood", bevel=bevel, name="side"))
    for x in (-0.325, 0.325):
        parts.append(add_box((0.035, 0.45, 0.32), (x, 0, 0.17), "M_weathered_wood", bevel=bevel, name="side"))
    if detail == 0:
        # Slats/straps on the front and a metal latch
        for x in (-0.22, 0.0, 0.22):
            parts.append(add_box((0.045, 0.025, 0.34), (x, -0.252, 0.17), "M_rusted_metal", name="strap"))
        # Stack of clays peeking out of the top
        for i in range(4):
            z = 0.36 + i * 0.032
            parts.append(add_cylinder(0.11, 0.03, (0.02 * (i % 2), 0.01 * i, z), "M_clay_orange", verts=14, name=f"clay{i}"))
    else:
        parts.append(add_cylinder(0.13, 0.13, (0, 0, 0.36), "M_clay_orange", verts=8, name="clay"))
    return parts


def build_debris_scene():
    """One GLB with a cluster of broken clay shards and a flat debris patch."""
    reset_scene()
    root = bpy.data.objects.new("fx_clay_debris", None)
    root.empty_display_size = 0.2
    bpy.context.collection.objects.link(root)
    children = []
    # Irregular flat polygon ("decal") patches of orange/black clay dust and chips
    for i, (cx, cy, radius, mat) in enumerate(
        [
            (-0.15, 0.08, 0.17, "M_clay_orange"),
            (0.14, -0.1, 0.115, "M_clay_black"),
            (0.02, 0.19, 0.08, "M_clay_orange"),
        ]
    ):
        n = 7
        verts = []
        for k in range(n):
            angle = 2 * math.pi * k / n + i * 0.4
            r = radius * (0.72 + 0.28 * math.sin(k * 2.7 + i))
            verts.append((r * math.cos(angle), r * math.sin(angle) * 0.75, 0.0))
        faces = [tuple(range(n))]
        obj = add_mesh_object(f"fx_clay_debris_patch_{i}", verts, faces, mat, location=(cx, cy, 0.012))
        children.append(obj)
    # Solid shards
    for i, (cx, cy, size, mat) in enumerate(
        [
            (-0.08, -0.12, 0.11, "M_clay_orange"),
            (0.2, 0.13, 0.075, "M_clay_black"),
            (0.01, 0.03, 0.055, "M_clay_orange"),
            (-0.22, 0.2, 0.045, "M_clay_black"),
        ]
    ):
        obj = add_cylinder(
            radius=size,
            depth=0.02 + i * 0.005,
            loc=(cx, cy, 0.03 + i * 0.004),
            mat_name=mat,
            rot=(math.radians(12 + i * 7), math.radians(i * 22), math.radians(i * 35)),
            verts=5,
        )
        obj.scale = (1.0, 0.65, 1.0)
        obj.name = f"fx_clay_debris_shard_{chr(97 + i)}"
        children.append(obj)
    for obj in children:
        triangulate(obj)
    # Merge into one orange and one black mesh: two draw calls instead of seven per scatter
    # cluster (there are ~27 clusters in the venue layout).
    orange = [o for o in children if o.data.materials[0].name == "M_clay_orange"]
    black = [o for o in children if o.data.materials[0].name == "M_clay_black"]
    merged = []
    if orange:
        mesh = triangulate(join_parts(orange, "fx_clay_debris_orange"))
        mesh.parent = root
        merged.append(mesh)
    if black:
        mesh = triangulate(join_parts(black, "fx_clay_debris_black"))
        mesh.parent = root
        merged.append(mesh)
    export_glb(
        os.path.join(ASSET_ROOT, "fx", "fx_clay_debris", "fx_clay_debris.glb"),
        [root, *merged],
    )


# ---------------------------------------------------------------------------
# Export

EXPORT_SETTINGS = {
    "export_format": "GLB",
    "use_selection": True,
    "export_cameras": False,
    "export_lights": False,
    "export_extras": True,
    "export_yup": True,
    "export_apply": True,
    "export_texcoords": True,
    "export_normals": True,
    "export_tangents": True,
    "export_materials": "EXPORT",
    "export_image_format": "AUTO",
    "export_animations": False,
    "export_skins": False,
    "export_morph": False,
    "export_draco_mesh_compression_enable": False,
}


def export_glb(filepath, objects):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = {key: value for key, value in EXPORT_SETTINGS.items() if key in props}
    kwargs["filepath"] = filepath
    bpy.ops.export_scene.gltf(**kwargs)


def build_lod_asset(relative_path, asset_name, builders):
    reset_scene()
    root = bpy.data.objects.new(asset_name, None)
    root.empty_display_size = 0.3
    bpy.context.collection.objects.link(root)
    objects = [root]
    for index, builder in enumerate(builders):
        parts = builder()
        mesh = join_parts(parts, f"{asset_name}_LOD{index}")
        triangulate(mesh)
        mesh.parent = root
        objects.append(mesh)
    filepath = os.path.join(ASSET_ROOT, relative_path)
    export_glb(filepath, objects)
    return filepath


def main():
    generate_textures()
    built = []

    built.append(
        build_lod_asset(
            "struct/struct_trap_house/struct_trap_house.glb",
            "struct_trap_house",
            [
                lambda: build_trap_house(0),
                lambda: build_trap_house(1),
                lambda: build_trap_house(2),
            ],
        )
    )
    built.append(
        build_lod_asset(
            "struct/struct_skeet_high/struct_skeet_high.glb",
            "struct_skeet_high",
            [
                lambda: build_skeet_house(0, high=True),
                lambda: build_skeet_house(1, high=True),
                lambda: build_skeet_house(2, high=True),
            ],
        )
    )
    built.append(
        build_lod_asset(
            "struct/struct_skeet_low/struct_skeet_low.glb",
            "struct_skeet_low",
            [
                lambda: build_skeet_house(0, high=False),
                lambda: build_skeet_house(1, high=False),
                lambda: build_skeet_house(2, high=False),
            ],
        )
    )
    built.append(
        build_lod_asset(
            "struct/struct_shooting_station/struct_shooting_station.glb",
            "struct_shooting_station",
            [
                lambda: build_shooting_station(0),
                lambda: build_shooting_station(1),
                lambda: build_shooting_station(2),
            ],
        )
    )
    for number in range(1, 9):
        built.append(
            build_lod_asset(
                f"prop/prop_station_marker_{number}/prop_station_marker_{number}.glb",
                f"prop_station_marker_{number}",
                build_station_marker(number),
            )
        )
    built.append(
        build_lod_asset(
            "prop/prop_fence/prop_fence.glb",
            "prop_fence",
            [lambda: build_fence(0), lambda: build_fence(1)],
        )
    )
    built.append(
        build_lod_asset(
            "prop/prop_bench/prop_bench.glb",
            "prop_bench",
            [lambda: build_bench(0), lambda: build_bench(1)],
        )
    )
    built.append(
        build_lod_asset(
            "prop/prop_shell_bin/prop_shell_bin.glb",
            "prop_shell_bin",
            [lambda: build_shell_bin(0), lambda: build_shell_bin(1)],
        )
    )
    built.append(
        build_lod_asset(
            "prop/prop_signage/prop_signage.glb",
            "prop_signage",
            [lambda: build_signage(0), lambda: build_signage(1)],
        )
    )
    built.append(
        build_lod_asset(
            "prop/prop_clay_box/prop_clay_box.glb",
            "prop_clay_box",
            [lambda: build_clay_box(0), lambda: build_clay_box(1)],
        )
    )
    build_debris_scene()
    built.append(os.path.join(ASSET_ROOT, "fx", "fx_clay_debris", "fx_clay_debris.glb"))

    # Leave the scene with a small showcase of the finished assets so the user can inspect it.
    # Built directly instead of re-importing the GLBs (the custom glTF Material Output node
    # group is an export-only hook and confuses Blender's importer).
    reset_scene()
    showcase = [
        ("show_trap_house", lambda: build_trap_house(1), (0, 8, 0), 0),
        ("show_skeet_high", lambda: build_skeet_house(1, high=True), (-10, 8, 0), 0),
        ("show_skeet_low", lambda: build_skeet_house(1, high=False), (-14, 8, 0), 0),
        ("show_station", lambda: build_shooting_station(1), (0, 0, 0), 0),
        ("show_marker", lambda: build_station_marker(1)[0](), (2, 0, 0), 0),
        ("show_fence", lambda: build_fence(1), (5, 2, 0), 0),
        ("show_bench", lambda: build_bench(1), (5, 0, 0), 0),
        ("show_shell_bin", lambda: build_shell_bin(1), (3, 0, 0), 0),
        ("show_signage", lambda: build_signage(1), (0, -3, 0), 0),
        ("show_clay_box", lambda: build_clay_box(1), (-4, 0, 0), 0),
    ]
    for name, builder, loc, rot in showcase:
        obj = join_parts(builder(), name)
        obj.location = loc
        obj.rotation_euler[2] = rot
    bpy.ops.object.light_add(type="SUN", location=(0, 0, 10))
    bpy.context.active_object.rotation_euler = (math.radians(35), 0, math.radians(20))

    print("Built assets:")
    for path in built:
        print(" ", os.path.relpath(path, PROJECT_ROOT), os.path.getsize(path), "bytes")


if not globals().get("CLAY_SKIP_MAIN"):
    main()
