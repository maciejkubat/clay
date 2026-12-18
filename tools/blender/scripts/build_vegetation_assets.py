# Builds the US-1.3 tree/bush assets and billboard impostors in Blender.
#
# Run from Blender's Python (through the MCP execute code tool):
#   PROJECT_ROOT = "/path/to/clay"
#   exec(compile(open(PROJECT_ROOT + "/tools/blender/scripts/build_vegetation_assets.py").read(),
#                "build_vegetation_assets.py", "exec"))
#
# Outputs:
#   assets-src/veg/veg_tree_{oak,birch,poplar,pine}/...glb   (LOD0-LOD2 meshes)
#   assets-src/veg/veg_bush_hawthorn/veg_bush_hawthorn.glb
#   assets-src/veg/impostors/veg_tree_*_impostor_BaseColor.png
#   assets-src/materials/_textures/{bark,leaf}_* texture sources

import math
import os
import random

import bpy
import numpy as np
from mathutils import Euler, Vector

PROJECT_ROOT = globals().get("PROJECT_ROOT", os.getcwd())
ASSET_ROOT = os.path.join(PROJECT_ROOT, "assets-src")
TEX_DIR = os.path.join(ASSET_ROOT, "materials", "_textures")
IMP_DIR = os.path.join(ASSET_ROOT, "veg", "impostors")
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(IMP_DIR, exist_ok=True)

TEX_SIZE = 512

MATERIAL_TEXTURES = {
    "M_bark_oak": "bark",
    "M_bark_pine": "bark",
    "M_bark_birch": "bark_birch",
    "M_leaf_oak": "leaf_oak",
    "M_leaf_birch": "leaf_birch",
    "M_leaf_poplar": "leaf_poplar",
    "M_leaf_pine": "leaf_pine",
}
# Leaf materials have alpha cutout / A2C in the game.
LEAF_MATERIALS = {name for name in MATERIAL_TEXTURES if name.startswith("M_leaf_")}


# ---------------------------------------------------------------------------
# Procedural textures

def fnoise(seed, beta=2.4, ax=1.0, ay=1.0, size=TEX_SIZE):
    rng = np.random.default_rng(seed)
    white = rng.standard_normal((size, size))
    spectrum = np.fft.fft2(white)
    fy = np.fft.fftfreq(size)[:, None]
    fx = np.fft.fftfreq(size)[None, :]
    k = np.sqrt((fx * ax * size) ** 2 + (fy * ay * size) ** 2)
    k[0, 0] = 1.0
    spectrum /= k ** (beta / 2.0)
    spectrum[0, 0] = 0.0
    n = np.real(np.fft.ifft2(spectrum))
    return ((n - n.min()) / (n.max() - n.min() + 1e-9)).astype(np.float32)


def normalize(n):
    return (n - n.min()) / (n.max() - n.min() + 1e-9)


def mix(a, b, t):
    if isinstance(t, np.ndarray) and t.ndim == 2:
        t = t[..., None]
    return a * (1 - t) + b * t


def normal_from_height(height, strength=1.2):
    gy, gx = np.gradient(height.astype(np.float32))
    nx = -gx * strength * TEX_SIZE / 64.0
    ny = gy * strength * TEX_SIZE / 64.0
    nz = np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack(
        [nx / length * 0.5 + 0.5, ny / length * 0.5 + 0.5, nz / length * 0.5 + 0.5], axis=-1
    ).astype(np.float32)


def save_texture(name, rgb, alpha=None):
    h, w, _ = rgb.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0, 1)
    if alpha is not None:
        rgba[:, :, 3] = np.clip(alpha, 0, 1)
    rgba = rgba[::-1, :, :]
    img = bpy.data.images.new(name, width=w, height=h, alpha=alpha is not None)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(TEX_DIR, name + ".png")
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def write_pbr(prefix, base, height, roughness, metallic=0.0, ao=1.0, alpha=None):
    save_texture(f"{prefix}_BaseColor", base, alpha)
    save_texture(f"{prefix}_Normal", normal_from_height(height))
    shape = height.shape
    if np.isscalar(roughness):
        roughness = np.full(shape, roughness, dtype=np.float32)
    if np.isscalar(metallic):
        metallic = np.full(shape, metallic, dtype=np.float32)
    if np.isscalar(ao):
        ao = np.full(shape, ao, dtype=np.float32)
    orm = np.stack([ao, roughness, metallic], axis=-1)
    save_texture(f"{prefix}_ORM", orm)


def generate_textures():
    size = TEX_SIZE
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)

    # --- Bark: vertical fissures, gray-brown, moss at the base
    fissure = fnoise(301, 2.2, 1.0, 5.0)
    fine = fnoise(302, 0.9, 1.0, 1.0)
    low = fnoise(303, 2.0, 1.0, 1.0)
    crack = np.clip((fissure - 0.5) * 8.0, 0, 1)
    base = np.array([0.24, 0.18, 0.13], dtype=np.float32) * (
        0.65 + 0.55 * low[..., None] + 0.35 * (1.0 - crack[..., None])
    )
    moss = np.clip((fnoise(304, 2.5, 1, 1) - 0.58) * 4.0, 0, 1) * 0.5
    base = mix(base, np.array([0.16, 0.23, 0.09], dtype=np.float32), moss)
    height = 0.45 * fissure + 0.35 * crack + 0.2 * fine
    write_pbr("bark", base, height, 0.82 + 0.1 * fine, 0, 0.72 + 0.28 * crack)

    # --- Birch bark: pale paper with dark horizontal lenticels
    streaks = fnoise(311, 1.9, 5.0, 1.0)
    dark = np.clip((streaks - 0.62) * 9.0, 0, 1)
    paper = np.array([0.78, 0.77, 0.7], dtype=np.float32) * (
        0.82 + 0.22 * fnoise(312, 1.4, 1, 1)[..., None]
    )
    base = mix(paper, np.array([0.10, 0.095, 0.09], dtype=np.float32), dark * 0.85)
    height = 0.35 * streaks + 0.25 * dark
    write_pbr("bark_birch", base, height, 0.7 + 0.15 * dark, 0, 0.85 + 0.15 * (1 - dark))


def leaf_atlas(prefix, seed, palette):
    """RGBA leaf-cluster card texture: many overlapping leaf silhouettes."""
    size = TEX_SIZE
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    alpha = np.zeros((size, size), dtype=np.float32)
    height = np.zeros((size, size), dtype=np.float32)
    color = np.zeros((size, size, 3), dtype=np.float32)
    leaves = 220
    for i in range(leaves):
        cx = rng.uniform(0.06, 0.94) * size
        cy = rng.uniform(0.06, 0.94) * size
        angle = rng.uniform(0, math.pi * 2)
        rx = rng.uniform(0.032, 0.065) * size
        ry = rx * rng.uniform(0.38, 0.55)
        dx = xx - cx
        dy = yy - cy
        ca, sa = math.cos(angle), math.sin(angle)
        lx = dx * ca + dy * sa
        ly = -dx * sa + dy * ca
        # Pointed ellipse-ish leaf silhouette
        q = (lx / rx) ** 2 + (ly / ry) ** 2
        mask = np.clip((1.0 - q) * 5.0, 0, 1)
        if not np.any(mask > 0):
            continue
        shade = rng.uniform(0.72, 1.18)
        c = np.array(palette[int(rng.integers(0, len(palette)))], dtype=np.float32) * shade
        # Darken a thin midrib to break up flat cards
        rib = np.abs(ly) < max(1.0, rx * 0.035)
        c = np.where(rib[..., None], c * 0.72, c)
        blend = (mask > 0)[..., None]
        color = np.where(blend, c, color)
        alpha = np.maximum(alpha, mask)
        height = np.maximum(height, mask * (0.4 + 0.6 * np.sqrt(np.clip(1 - q, 0, 1))))
    # Keep colour in transparent pixels from bleeding into mipmaps (match average leaf colour)
    avg = np.array(palette, dtype=np.float32).mean(axis=0)
    color = np.where(alpha[..., None] > 0.01, color, avg * 0.8)
    # Boost alpha contrast (cutout-friendly)
    alpha = np.clip((alpha - 0.12) * 1.35, 0, 1)
    write_pbr(
        prefix,
        color,
        height,
        0.62 + 0.15 * height,
        0,
        0.8 + 0.2 * height,
        alpha,
    )


def generate_leaf_textures():
    leaf_atlas(
        "leaf_oak",
        401,
        [(0.16, 0.30, 0.08), (0.20, 0.38, 0.10), (0.12, 0.25, 0.07), (0.26, 0.42, 0.12)],
    )
    leaf_atlas(
        "leaf_birch",
        402,
        [(0.42, 0.55, 0.14), (0.50, 0.63, 0.17), (0.34, 0.48, 0.11), (0.56, 0.66, 0.20)],
    )
    leaf_atlas(
        "leaf_poplar",
        403,
        [(0.24, 0.42, 0.10), (0.30, 0.48, 0.12), (0.18, 0.35, 0.08), (0.34, 0.52, 0.14)],
    )

    # Pine needle cluster: radiating needle strokes on a transparent card
    size = TEX_SIZE
    rng = np.random.default_rng(404)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    alpha = np.zeros((size, size), dtype=np.float32)
    color = np.zeros((size, size, 3), dtype=np.float32)
    palette = np.array(
        [[0.10, 0.24, 0.09], [0.14, 0.30, 0.11], [0.08, 0.20, 0.08], [0.18, 0.34, 0.13]],
        dtype=np.float32,
    )
    twigs = [(0.5, 0.55), (0.42, 0.45), (0.60, 0.46), (0.46, 0.72), (0.58, 0.72)]
    for ti, (tx, ty) in enumerate(twigs):
        for n in range(70):
            angle = rng.uniform(0, math.pi * 2)
            length = rng.uniform(0.08, 0.20) * size
            x0, y0 = tx * size, ty * size
            x1 = x0 + math.cos(angle) * length
            y1 = y0 + math.sin(angle) * length * 0.8
            vx, vy = x1 - x0, y1 - y0
            seg_len2 = vx * vx + vy * vy + 1e-6
            t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / seg_len2, 0, 1)
            px = x0 + t * vx
            py = y0 + t * vy
            dist = np.sqrt((xx - px) ** 2 + (yy - py) ** 2)
            width = rng.uniform(1.3, 2.6)
            mask = np.clip((width - dist) / 1.2, 0, 1) * np.clip((1 - t) * 1.8, 0, 1)
            if not np.any(mask > 0.01):
                continue
            c = palette[int(rng.integers(0, len(palette)))] * rng.uniform(0.75, 1.15)
            color = np.where((mask > 0)[..., None], c, color)
            alpha = np.maximum(alpha, mask)
    avg = palette.mean(axis=0)
    color = np.where(alpha[..., None] > 0.01, color, avg * 0.6)
    alpha = np.clip((alpha - 0.1) * 1.3, 0, 1)
    write_pbr("leaf_pine", color, alpha * 0.5, 0.7, 0, 0.85 + 0.15 * alpha, alpha)


# ---------------------------------------------------------------------------
# Impostor billboard silhouettes (256x512 RGBA, transparent background)

def save_impostor(name, rgb, alpha):
    h, w, _ = rgb.shape
    img = bpy.data.images.new(name, width=w, height=h, alpha=True)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0, 1)
    rgba[:, :, 3] = np.clip(alpha, 0, 1)
    rgba = rgba[::-1, :, :]
    img.pixels.foreach_set(rgba.ravel())
    path = os.path.join(IMP_DIR, f"{name}_BaseColor.png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def draw_impostor(name, species, palette, trunk_color, seed):
    w, h = 256, 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    # normalized coordinates: x -1..1, height 0..1 from bottom
    x = (xx / (w - 1)) * 2 - 1
    y = 1 - yy / (h - 1)
    rng = np.random.default_rng(seed)
    noise = normalize(fnoise(seed, 0.9, 1, 1, size=256))
    noise = np.resize(noise, (h, w)) if noise.shape != (h, w) else noise
    alpha = np.zeros((h, w), dtype=np.float32)
    color = np.zeros((h, w, 3), dtype=np.float32)
    pal = np.array(palette, dtype=np.float32)

    if species == "oak":
        cx = x * (1.0 + 0.03 * np.sin(y * 9))
        cy = (y - 0.62) / 0.34
        blob = 1.0 - (cx / 0.82) ** 2 - (cy / 1.0) ** 2 + (noise - 0.5) * 0.45
        canopy = blob > 0
        canopy &= y > 0.3
        trunk = (np.abs(x) < 0.055 + 0.02 * (1 - y)) & (y < 0.46)
    elif species == "birch":
        cx = x * 1.1
        cy = (y - 0.62) / 0.36
        blob = 1.0 - (cx / 0.52) ** 2 - (cy / 1.0) ** 2 + (noise - 0.5) * 0.5
        canopy = (blob > 0) & (y > 0.28)
        trunk = (np.abs(x) < 0.035 + 0.02 * (1 - y)) & (y < 0.55)
    elif species == "poplar":
        cx = x * 1.3
        cy = (y - 0.60) / 0.42
        blob = 1.0 - (cx / 0.36) ** 2 - (cy / 1.0) ** 2 + (noise - 0.5) * 0.42
        canopy = (blob > 0) & (y > 0.18)
        trunk = (np.abs(x) < 0.04 + 0.025 * (1 - y)) & (y < 0.42)
    else:  # pine
        width = 0.12 + 0.68 * np.clip((0.92 - y) / 0.78, 0, 1) ** 0.85
        crown = (np.abs(x) < width + (noise - 0.5) * 0.22) & (y > 0.15) & (y < 0.96)
        # Tiers / gaps between branch whorls
        tiers = 0.5 + 0.5 * np.sin(y * 38 + noise * 4)
        canopy = crown & (tiers > 0.18)
        trunk = (np.abs(x) < 0.035) & (y < 0.85)

    # Color canopy with noise mottling and shading, trunk underneath
    shade = 0.72 + 0.35 * noise + 0.18 * (y - 0.5)
    leaf_idx = np.clip((noise * len(pal)).astype(int), 0, len(pal) - 1)
    canopy_col = pal[leaf_idx] * shade[..., None]
    trunk_col = np.array(trunk_color, dtype=np.float32) * (0.8 + 0.35 * noise[..., None])
    color = np.where(canopy[..., None], canopy_col, color)
    alpha = np.where(canopy, 1.0, alpha)
    color = np.where(trunk[..., None], trunk_col, color)
    alpha = np.where(trunk, 1.0, alpha)
    # Soften silhouette edges by leaving a little noise dithering? Keep cutout crisp.
    save_impostor(name, color, alpha)


def generate_impostors():
    draw_impostor(
        "veg_tree_oak_impostor",
        "oak",
        [(0.16, 0.30, 0.08), (0.20, 0.38, 0.10), (0.12, 0.25, 0.07), (0.26, 0.42, 0.12)],
        (0.22, 0.16, 0.11),
        501,
    )
    draw_impostor(
        "veg_tree_birch_impostor",
        "birch",
        [(0.42, 0.55, 0.14), (0.50, 0.63, 0.17), (0.34, 0.48, 0.11), (0.56, 0.66, 0.20)],
        (0.72, 0.71, 0.65),
        502,
    )
    draw_impostor(
        "veg_tree_poplar_impostor",
        "poplar",
        [(0.24, 0.42, 0.10), (0.30, 0.48, 0.12), (0.18, 0.35, 0.08), (0.34, 0.52, 0.14)],
        (0.24, 0.19, 0.14),
        503,
    )
    draw_impostor(
        "veg_tree_pine_impostor",
        "pine",
        [(0.10, 0.24, 0.09), (0.14, 0.30, 0.11), (0.08, 0.20, 0.08), (0.18, 0.34, 0.13)],
        (0.25, 0.16, 0.10),
        504,
    )


# ---------------------------------------------------------------------------
# Materials / geometry helpers

_gltf_group = None


def get_gltf_group():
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
    bsdf = nodes.get("Principled BSDF")
    prefix = MATERIAL_TEXTURES[name]

    def load(kind, cs, loc):
        image = bpy.data.images.load(os.path.join(TEX_DIR, f"{prefix}_{kind}.png"), check_existing=True)
        image.colorspace_settings.name = cs
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        node.location = loc
        return node

    base = load("BaseColor", "sRGB", (-520, 260))
    links.new(base.outputs["Color"], bsdf.inputs["Base Color"])
    if name in LEAF_MATERIALS:
        links.new(base.outputs["Alpha"], bsdf.inputs["Alpha"])
        try:
            mat.surface_render_method = "DITHERED"
        except Exception:
            pass
    normal_tex = load("Normal", "Non-Color", (-520, -40))
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.inputs["Strength"].default_value = 0.6
    normal_map.location = (-220, -40)
    links.new(normal_tex.outputs["Color"], normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
    orm = load("ORM", "Non-Color", (-520, -340))
    sep = nodes.new("ShaderNodeSeparateColor")
    sep.location = (-220, -340)
    links.new(orm.outputs["Color"], sep.inputs["Color"])
    links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    try:
        out = nodes.new("ShaderNodeGroup")
        out.node_tree = get_gltf_group()
        out.location = (160, -340)
        links.new(sep.outputs["Red"], out.inputs["Occlusion"])
    except Exception:
        pass
    return mat


def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def _apply():
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def assign(obj, mat_name):
    obj.data.materials.clear()
    obj.data.materials.append(get_material(mat_name))


def add_branch(p0, p1, r0, r1, mat_name, verts=8):
    p0 = Vector(p0)
    p1 = Vector(p1)
    direction = p1 - p0
    length = direction.length
    if length < 1e-4:
        return None
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts,
        radius1=r0,
        radius2=max(r1, 0.01),
        depth=length,
        location=(p0 + p1) / 2,
    )
    obj = bpy.context.active_object
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
    _apply()
    assign(obj, mat_name)
    try:
        bpy.ops.object.shade_smooth()
    except Exception:
        pass
    return obj


def add_card(center, width, height, rotation, mat_name):
    mesh = bpy.data.meshes.new("card")
    verts = [
        (-width / 2, -height / 2, 0),
        (width / 2, -height / 2, 0),
        (width / 2, height / 2, 0),
        (-width / 2, height / 2, 0),
    ]
    faces = [(0, 1, 2, 3)]
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name="UVMap")
    for loop_index, co in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[loop_index].uv = co
    obj = bpy.data.objects.new("card", mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = center
    obj.rotation_euler = rotation
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    _apply()
    assign(obj, mat_name)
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


def join_parts(parts, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name
    triangulate(obj)
    return obj


# ---------------------------------------------------------------------------
# Tree builders

def card_rotation(rng):
    # Mostly upright cards around random yaw directions: fuller crowns from horizontal
    # sight lines than fully random 3D card orientation (which gives many edge-on slivers).
    return Euler(
        (rng.uniform(-0.3, 0.3), rng.uniform(0, math.pi * 2), rng.uniform(-0.25, 0.25))
    )


def build_oak(detail):
    rng = random.Random(1101)
    bark = "M_bark_oak"
    leaf = "M_leaf_oak"
    parts = []
    trunk_verts = 10 if detail == 0 else 6 if detail == 1 else 4
    # Trunk in 2-3 segments with a gentle lean
    top_z = 5.4 if detail == 0 else 5.2
    points = [Vector((0, 0, 0)), Vector((0.15, 0.05, top_z * 0.55)), Vector((-0.08, 0.1, top_z))]
    radii = [0.58, 0.44, 0.28]
    for i in range(len(points) - 1):
        parts.append(add_branch(points[i], points[i + 1], radii[i], radii[i + 1], bark, trunk_verts))
    # Main limbs
    limbs = 6 if detail == 0 else 3 if detail == 1 else 0
    branch_ends = []
    for i in range(limbs):
        angle = (i / max(1, limbs)) * math.pi * 2 + rng.uniform(-0.4, 0.4)
        start = points[1].lerp(points[2], rng.uniform(0.35, 0.95))
        reach = rng.uniform(3.2, 5.0) * (1.0 if detail == 0 else 0.95)
        end = Vector(
            (start.x + math.cos(angle) * reach, start.y + math.sin(angle) * reach, start.z + rng.uniform(1.2, 2.8))
        )
        parts.append(add_branch(start, end, 0.24, 0.09, bark, trunk_verts))
        branch_ends.append(end)
        if detail == 0 and i % 2 == 0:
            mid = start.lerp(end, 0.55)
            sub = end + Vector((rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2), rng.uniform(0.5, 1.4)))
            parts.append(add_branch(mid, sub, 0.12, 0.04, bark, 5))
            branch_ends.append(sub)
    # Crown cards distributed in a broad rounded ellipsoid
    counts = {0: 210, 1: 95, 2: 28}
    size = {0: 1.9, 1: 2.2, 2: 3.4}[detail]
    centers = branch_ends or [Vector((0, 0, 7.5))]
    for i in range(counts[detail]):
        if branch_ends and i < len(branch_ends):
            base = branch_ends[i % len(branch_ends)]
        else:
            base = centers[rng.randrange(len(centers))]
        off = Vector(
            (
                rng.gauss(0, 1.7),
                rng.gauss(0, 1.7),
                rng.gauss(0.6, 1.2),
            )
        )
        center = Vector((base.x * 0.75 + off.x, base.y * 0.75 + off.y, max(4.6, min(12.2, base.z + off.z))))
        parts.append(add_card(center, size * rng.uniform(0.8, 1.2), size * rng.uniform(0.8, 1.2), card_rotation(rng), leaf))
    return parts


def build_birch(detail):
    rng = random.Random(1202)
    bark = "M_bark_birch"
    leaf = "M_leaf_birch"
    parts = []
    trunk_verts = 10 if detail == 0 else 6 if detail == 1 else 4
    top = Vector((0.28, -0.12, 11.0))
    mid = Vector((0.12, -0.05, 5.5))
    points = [Vector((0, 0, 0)), mid, top]
    radii = [0.28, 0.19, 0.09]
    for i in range(len(points) - 1):
        parts.append(add_branch(points[i], points[i + 1], radii[i], radii[i + 1], bark, trunk_verts))
    limbs = 7 if detail == 0 else 4 if detail == 1 else 0
    ends = []
    for i in range(limbs):
        angle = rng.uniform(0, math.pi * 2)
        z = rng.uniform(5.0, 9.0)
        start = points[1].lerp(points[2], (z - 5.5) / 5.5)
        reach = rng.uniform(1.5, 2.8)
        end = Vector((start.x + math.cos(angle) * reach, start.y + math.sin(angle) * reach, z + rng.uniform(0.3, 1.3)))
        parts.append(add_branch(start, end, 0.10, 0.035, bark, 5))
        ends.append(end)
    counts = {0: 135, 1: 65, 2: 20}
    size = {0: 1.35, 1: 1.65, 2: 2.6}[detail]
    spine = [Vector((0.08, -0.03, z)) for z in (4.0, 6.0, 8.0, 10.0)]
    for i in range(counts[detail]):
        base = ends[rng.randrange(len(ends))] if ends and rng.random() < 0.6 else spine[rng.randrange(len(spine))]
        off = Vector((rng.gauss(0, 0.95), rng.gauss(0, 0.95), rng.gauss(0.2, 0.9)))
        center = Vector((base.x * 0.6 + off.x, base.y * 0.6 + off.y, max(3.4, min(11.6, base.z + off.z))))
        parts.append(add_card(center, size * rng.uniform(0.8, 1.2), size * rng.uniform(0.8, 1.2), card_rotation(rng), leaf))
    return parts


def build_poplar(detail):
    rng = random.Random(1303)
    bark = "M_bark_oak"
    leaf = "M_leaf_poplar"
    parts = []
    trunk_verts = 10 if detail == 0 else 6 if detail == 1 else 4
    top = Vector((0.0, 0.0, 14.0))
    mid = Vector((0.12, 0.06, 7.0))
    points = [Vector((0, 0, 0)), mid, top]
    radii = [0.36, 0.23, 0.08]
    for i in range(len(points) - 1):
        parts.append(add_branch(points[i], points[i + 1], radii[i], radii[i + 1], bark, trunk_verts))
    limits = 5 if detail == 0 else 2 if detail == 1 else 0
    for i in range(limits):
        z = rng.uniform(4.2, 11.5)
        angle = rng.uniform(0, math.pi * 2)
        start = Vector((0.1, 0.05, z))
        reach = rng.uniform(0.6, 1.0)
        end = Vector((math.cos(angle) * reach, math.sin(angle) * reach, z + rng.uniform(0.4, 1.1)))
        parts.append(add_branch(start, end, 0.09, 0.03, bark, 5))
    counts = {0: 160, 1: 75, 2: 22}
    size = {0: 1.55, 1: 1.9, 2: 2.8}[detail]
    for i in range(counts[detail]):
        angle = rng.uniform(0, math.pi * 2)
        z = rng.uniform(3.6, 13.6)
        taper = math.sin(((z - 3.0) / 10.8) * math.pi) ** 0.7
        radius = max(0.25, 1.45 * taper)
        r = abs(rng.gauss(0, 0.55)) * radius
        center = Vector((math.cos(angle) * r, math.sin(angle) * r, z))
        parts.append(add_card(center, size * rng.uniform(0.8, 1.15), size * rng.uniform(0.85, 1.2), card_rotation(rng), leaf))
    return parts


def build_pine(detail):
    rng = random.Random(1404)
    bark = "M_bark_pine"
    leaf = "M_leaf_pine"
    parts = []
    trunk_verts = 10 if detail == 0 else 6 if detail == 1 else 4
    top = Vector((0.0, 0.0, 15.0))
    points = [Vector((0, 0, 0)), Vector((0.05, 0.03, 7.5)), top]
    radii = [0.46, 0.26, 0.06]
    for i in range(len(points) - 1):
        parts.append(add_branch(points[i], points[i + 1], radii[i], radii[i + 1], bark, trunk_verts))
    whorls = 9 if detail == 0 else 4 if detail == 1 else 0
    tip_points = []
    for w in range(whorls):
        z = 4.5 + w * (10.0 / max(1, whorls))
        t = (z - 3.0) / 12.0
        length = 3.9 * (1.0 - t * 0.82)
        count = 5 if detail == 0 else 3
        for b in range(count):
            angle = (b / count) * math.pi * 2 + w * 0.7 + rng.uniform(-0.15, 0.15)
            end = Vector(
                (
                    math.cos(angle) * length,
                    math.sin(angle) * length,
                    z - rng.uniform(0.3, 0.9) * (1.0 - t * 0.5),
                )
            )
            start = Vector((0.04, 0.02, z))
            parts.append(add_branch(start, end, 0.11 * (1 - t * 0.4), 0.025, bark, 5))
            tip_points.append(end)
    counts = {0: 190, 1: 90, 2: 25}
    size = {0: 1.75, 1: 2.1, 2: 3.2}[detail]
    for i in range(counts[detail]):
        if tip_points and rng.random() < 0.72:
            base = tip_points[rng.randrange(len(tip_points))]
            off = Vector((rng.gauss(0, 0.55), rng.gauss(0, 0.55), rng.gauss(0.1, 0.55)))
        else:
            z = rng.uniform(4.2, 14.4)
            t = (z - 3.0) / 12.0
            radius = max(0.1, 2.6 * (1.0 - t * 0.86))
            angle = rng.uniform(0, math.pi * 2)
            r = rng.uniform(0, radius)
            base = Vector((math.cos(angle) * r, math.sin(angle) * r, z))
            off = Vector((0, 0, 0))
        center = Vector((base.x + off.x, base.y + off.y, base.z + off.z))
        # Pine needle clusters are wider than tall
        parts.append(add_card(center, size * rng.uniform(0.85, 1.25), size * rng.uniform(0.55, 0.8), card_rotation(rng), leaf))
    return parts


def build_bush(detail):
    rng = random.Random(1505)
    bark = "M_bark_oak"
    leaf = "M_leaf_oak"
    parts = []
    stems = 5 if detail == 0 else 2 if detail == 1 else 0
    for i in range(stems):
        angle = rng.uniform(0, math.pi * 2)
        end = Vector((math.cos(angle) * rng.uniform(0.5, 1.0), math.sin(angle) * rng.uniform(0.5, 1.0), rng.uniform(0.9, 1.6)))
        parts.append(add_branch((0, 0, 0), end, 0.07, 0.025, bark, 5))
    counts = {0: 85, 1: 40, 2: 14}
    size = {0: 1.1, 1: 1.35, 2: 2.0}[detail]
    for i in range(counts[detail]):
        angle = rng.uniform(0, math.pi * 2)
        r = abs(rng.gauss(0, 0.55))
        center = Vector((math.cos(angle) * r, math.sin(angle) * r, max(0.35, rng.uniform(0.35, 1.8))))
        parts.append(add_card(center, size * rng.uniform(0.8, 1.2), size * rng.uniform(0.8, 1.2), card_rotation(rng), leaf))
    return parts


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
    kwargs = {k: v for k, v in EXPORT_SETTINGS.items() if k in props}
    kwargs["filepath"] = filepath
    bpy.ops.export_scene.gltf(**kwargs)


def build_lod_asset(relative_path, asset_name, builder):
    reset_scene()
    root = bpy.data.objects.new(asset_name, None)
    root.empty_display_size = 0.3
    bpy.context.collection.objects.link(root)
    objects = [root]
    for index in range(3):
        mesh = join_parts(builder(index), f"{asset_name}_LOD{index}")
        mesh.parent = root
        objects.append(mesh)
    export_glb(os.path.join(ASSET_ROOT, relative_path), objects)


def main():
    generate_textures()
    generate_leaf_textures()
    generate_impostors()

    species = [
        ("veg_tree_oak", "veg/veg_tree_oak/veg_tree_oak.glb", build_oak),
        ("veg_tree_birch", "veg/veg_tree_birch/veg_tree_birch.glb", build_birch),
        ("veg_tree_poplar", "veg/veg_tree_poplar/veg_tree_poplar.glb", build_poplar),
        ("veg_tree_pine", "veg/veg_tree_pine/veg_tree_pine.glb", build_pine),
        (
            "veg_bush_hawthorn",
            "veg/veg_bush_hawthorn/veg_bush_hawthorn.glb",
            build_bush,
        ),
    ]
    for name, relative, builder in species:
        build_lod_asset(relative, name, builder)
        print("Built", relative)

    # Blender showcase: one of each species side by side.
    reset_scene()
    placements = [
        ("show_oak", build_oak, (-9, 0, 0)),
        ("show_birch", build_birch, (-3, 0, 0)),
        ("show_poplar", build_poplar, (3, 0, 0)),
        ("show_pine", build_pine, (9, 0, 0)),
        ("show_bush", build_bush, (13, 0, 0)),
    ]
    for name, builder, loc in placements:
        obj = join_parts(builder(1), name)
        obj.location = loc
    bpy.ops.object.light_add(type="SUN", location=(0, 0, 20))
    bpy.context.active_object.rotation_euler = (math.radians(35), 0, math.radians(20))
    print("Vegetation assets done.")


if not globals().get("CLAY_SKIP_MAIN"):
    main()
