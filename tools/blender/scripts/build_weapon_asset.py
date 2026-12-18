# Builds the US-3.1 first-person over-and-under shotgun with gloved hands, rig and
# animation clips in Blender.
#
# Run in Blender's Python:
#   PROJECT_ROOT = "/path/to/clay"
#   exec(compile(open(PROJECT_ROOT + "/tools/blender/scripts/build_weapon_asset.py").read(),
#                "build_weapon_asset.py", "exec"))
#
# Output:
#   assets-src/weapons/weapon_shotgun_ou/weapon_shotgun_ou.glb
#   assets-src/materials/_textures/{gun_steel,gun_engraved,gun_walnut,glove}_*.png

import math
import os
import random

import bpy
import numpy as np
from mathutils import Vector

PROJECT_ROOT = globals().get("PROJECT_ROOT", os.getcwd())
ASSET_ROOT = os.path.join(PROJECT_ROOT, "assets-src")
TEX_DIR = os.path.join(ASSET_ROOT, "materials", "_textures")
OUT_GLB = os.path.join(ASSET_ROOT, "weapons", "weapon_shotgun_ou", "weapon_shotgun_ou.glb")
os.makedirs(TEX_DIR, exist_ok=True)
TEX_SIZE = 512

MATERIAL_TEXTURES = {
    "M_gun_steel": "gun_steel",
    "M_gun_engraved": "gun_engraved",
    "M_gun_walnut": "gun_walnut",
    "M_glove": "glove",
}
SOLID_MATERIALS = {
    "M_gun_bore": ((0.005, 0.005, 0.006, 1.0), 0.8, 0.0),
    "M_gun_bead": ((1.0, 0.42, 0.08, 1.0), 0.25, 0.1),
}

# ---------------------------------------------------------------------------
# Textures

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


def save_texture(name, rgb):
    h, w, _ = rgb.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0, 1)
    rgba = rgba[::-1, :, :]
    img = bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(TEX_DIR, name + ".png")
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def write_pbr(prefix, base, height, roughness, metallic, ao):
    save_texture(f"{prefix}_BaseColor", base)
    save_texture(f"{prefix}_Normal", normal_from_height(height))
    orm = np.stack([ao, roughness, metallic], axis=-1)
    save_texture(f"{prefix}_ORM", orm)


def generate_textures():
    size = TEX_SIZE
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    # --- Blued gun steel: fine scratches and subtle blue-black sheen
    low = fnoise(701, 2.2, 1, 1)
    scratches = fnoise(702, 1.5, 7.0, 1.0)
    fine = fnoise(703, 0.8, 1, 1)
    base = np.array([0.17, 0.21, 0.28], dtype=np.float32) * (
        0.78 + 0.38 * low[..., None] + 0.18 * (scratches[..., None] - 0.5)
    )
    base = mix(base, np.array([0.38, 0.43, 0.52], dtype=np.float32), np.clip((scratches - 0.7) * 4, 0, 1) * 0.35)
    height = 0.4 * low + 0.35 * scratches + 0.25 * fine
    write_pbr(
        "gun_steel",
        base,
        height,
        0.3 + 0.16 * low + 0.08 * fine,
        np.full_like(fine, 0.85),
        0.92 + 0.08 * low,
    )

    # --- Engraved receiver steel: silver scrollwork on a blued receiver
    y = yy * 2 - 1
    x = xx * 2 - 1
    scroll_a = np.sin(11 * x + 2.8 * np.sin(7 * y)) * np.sin(9 * y + 2.2 * np.cos(6 * x))
    scroll_b = np.sin(17 * x * y + 4 * np.sin(8 * (x + y))) * np.cos(8 * x - 5 * y)
    motif = np.abs(scroll_a * 0.65 + scroll_b * 0.35)
    lines = np.clip((0.28 - motif) * 9.0, 0, 1)
    border = np.minimum(np.minimum(np.abs(x) + 0.12, np.abs(y) + 0.12), 1.0)
    border_line = ((np.abs(x) > 0.84) | (np.abs(y) > 0.78)) & ((np.abs(np.abs(x) - 0.84) < 0.035) | (np.abs(np.abs(y) - 0.78) < 0.035))
    lines = np.maximum(lines, border_line.astype(np.float32))
    lines *= np.clip(border * 3.0, 0, 1)
    base = np.array([0.15, 0.19, 0.26], dtype=np.float32) * (0.8 + 0.35 * low[..., None])
    silver = np.array([0.78, 0.75, 0.66], dtype=np.float32) * (0.85 + 0.25 * fine[..., None])
    base = mix(base, silver, lines * 0.92)
    height = 0.5 * lines + 0.3 * low + 0.2 * fine
    write_pbr(
        "gun_engraved",
        base,
        height,
        0.36 + 0.18 * lines,
        0.85 - 0.2 * lines,
        0.9 + 0.1 * lines,
    )

    # --- Oiled walnut stock: warm brown with wavy grain
    waves = np.sin((yy * 22 + np.sin(xx * 18) * 1.6 + fnoise(711, 2.0, 2, 1) * 3.0) * 1.0)
    grain = normalize(waves * 0.5 + 0.5 * fnoise(712, 1.2, 8.0, 1.0))
    figure = fnoise(713, 2.4, 1.2, 1.0)
    base = np.array([0.48, 0.25, 0.11], dtype=np.float32) * (
        0.68 + 0.5 * figure[..., None] + 0.16 * (grain[..., None] - 0.5)
    )
    dark = np.clip((0.32 - grain) * 4.0, 0, 1)
    base = mix(base, np.array([0.22, 0.10, 0.045], dtype=np.float32), dark * 0.65)
    height = grain * 0.6 + figure * 0.4
    write_pbr(
        "gun_walnut",
        base,
        height,
        0.38 + 0.16 * grain,
        np.zeros_like(grain),
        0.86 + 0.14 * grain,
    )

    # --- Dark leather glove with pebbled grain
    pebble = fnoise(721, 1.0, 1, 1)
    low = fnoise(722, 2.0, 1, 1)
    base = np.array([0.24, 0.19, 0.15], dtype=np.float32) * (
        0.72 + 0.5 * low[..., None] + 0.22 * (pebble[..., None] - 0.5)
    )
    height = pebble * 0.65 + low * 0.35
    write_pbr(
        "glove",
        base,
        height,
        0.56 + 0.18 * pebble,
        np.zeros_like(pebble),
        0.78 + 0.22 * pebble,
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
    if name in SOLID_MATERIALS:
        color, roughness, metallic = SOLID_MATERIALS[name]
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        return mat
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
    normal_tex = load("Normal", "Non-Color", (-520, -40))
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.inputs["Strength"].default_value = 0.7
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
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        try:
            bpy.ops.object.mode_set(mode="OBJECT")
        except Exception:
            pass
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    for material in list(bpy.data.materials):
        bpy.data.materials.remove(material)
    for image in list(bpy.data.images):
        if image.users == 0:
            bpy.data.images.remove(image)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for armature in list(bpy.data.armatures):
        if armature.users == 0:
            bpy.data.armatures.remove(armature)


def _apply():
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def assign(obj, mat_name):
    obj.data.materials.clear()
    obj.data.materials.append(get_material(mat_name))


def set_bone(obj, bone_name):
    group = obj.vertex_groups.new(name=bone_name)
    group.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")


def add_box(size, loc, mat_name, rot=(0, 0, 0), bevel=0.0, bone="gun"):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.scale = size
    _apply()
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            pass
    assign(obj, mat_name)
    set_bone(obj, bone)
    return obj


def add_cylinder(radius, depth, loc, mat_name, rot=(0, 0, 0), verts=16, bone="gun"):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    _apply()
    assign(obj, mat_name)
    set_bone(obj, bone)
    try:
        bpy.ops.object.shade_smooth()
    except Exception:
        pass
    return obj


def add_sphere(radius, scale, loc, mat_name, rot=(0, 0, 0), bone="gun", segments=16, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments, ring_count=rings, radius=radius, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.scale = scale
    _apply()
    assign(obj, mat_name)
    set_bone(obj, bone)
    try:
        bpy.ops.object.shade_smooth()
    except Exception:
        pass
    return obj


def add_branch(p0, p1, r0, r1, mat_name, verts=10, bone="gun"):
    p0 = Vector(p0)
    p1 = Vector(p1)
    direction = p1 - p0
    length = direction.length
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts,
        radius1=r0,
        radius2=max(r1, 0.005),
        depth=length,
        location=(p0 + p1) / 2,
    )
    obj = bpy.context.active_object
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
    _apply()
    assign(obj, mat_name)
    set_bone(obj, bone)
    try:
        bpy.ops.object.shade_smooth()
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
    mod = obj.modifiers.new("Triangulate", "TRIANGULATE")
    mod.keep_custom_normals = False
    try:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except Exception:
        pass
    return obj


# ---------------------------------------------------------------------------
# Shotgun + hands geometry (Blender: +Y back toward shooter, -Y muzzle, +Z up)

def build_gun_parts():
    parts = []
    steel = "M_gun_steel"
    engraved = "M_gun_engraved"
    walnut = "M_gun_walnut"
    glove = "M_glove"

    # --- Blued over-and-under barrels (stacked vertically), muzzle towards -Y
    barrel_len = 0.74
    barrel_center_y = -0.16 - barrel_len / 2
    for z in (0.028, -0.004):
        parts.append(
            add_cylinder(
                0.0185,
                barrel_len,
                (0, barrel_center_y, z),
                steel,
                rot=(math.radians(90), 0, 0),
                verts=20,
                bone="barrels",
            )
        )
        # Dark bore opening at the muzzle
        parts.append(
            add_cylinder(
                0.0125,
                0.004,
                (0, -0.16 - barrel_len - 0.001, z),
                "M_gun_bore",
                rot=(math.radians(90), 0, 0),
                verts=18,
                bone="barrels",
            )
        )
    # Top ventilated rib and front bead
    parts.append(
        add_box((0.013, 0.69, 0.008), (0, -0.515, 0.053), steel, bevel=0.002, bone="barrels")
    )
    parts.append(
        add_sphere(0.0075, (1, 1, 1), (0, -0.86, 0.060), "M_gun_bead", bone="barrels", segments=10, rings=6)
    )
    # Mid-bead
    parts.append(
        add_sphere(0.0045, (1, 1, 1), (0, -0.48, 0.060), "M_gun_bead", bone="barrels", segments=8, rings=5)
    )
    # Barrel band / muzzle collars
    for y in (-0.24, -0.36):
        parts.append(
            add_box((0.044, 0.016, 0.066), (0, y, 0.012), steel, bevel=0.004, bone="barrels")
        )
    # Walnut fore-end under the barrels
    parts.append(
        add_box((0.052, 0.24, 0.040), (0, -0.40, -0.030), walnut, bevel=0.014, bone="barrels")
    )
    parts.append(
        add_box((0.042, 0.06, 0.032), (0, -0.29, -0.028), walnut, rot=(math.radians(-5), 0, 0), bevel=0.009, bone="barrels")
    )

    # --- Receiver (action body)
    parts.append(add_box((0.064, 0.20, 0.078), (0, -0.06, 0.012), steel, bevel=0.012, bone="gun"))
    # Engraved side plates
    for side in (-1, 1):
        parts.append(
            add_box(
                (0.004, 0.155, 0.055),
                (side * 0.0335, -0.06, 0.012),
                engraved,
                bevel=0.0015,
                bone="gun",
            )
        )
    # Top tang / rib transition
    parts.append(add_box((0.040, 0.11, 0.012), (0, -0.055, 0.055), steel, bevel=0.003, bone="gun"))
    # Hinge pin and fences around breech
    parts.append(
        add_cylinder(
            0.009,
            0.078,
            (0, -0.158, 0.008),
            steel,
            rot=(0, math.radians(90), 0),
            verts=14,
            bone="gun",
        )
    )
    parts.append(add_box((0.058, 0.015, 0.072), (0, -0.158, 0.012), steel, bevel=0.006, bone="gun"))
    # Top lever (animated on open/close)
    parts.append(add_box((0.018, 0.065, 0.010), (0.012, -0.045, 0.064), steel, bevel=0.004, bone="lever"))
    parts.append(
        add_sphere(0.008, (1.25, 1.0, 0.75), (0.040, -0.01, 0.065), steel, bone="lever", segments=10, rings=6)
    )

    # --- Trigger guard / triggers
    parts.append(add_box((0.016, 0.11, 0.007), (0, 0.005, -0.062), steel, bevel=0.003, bone="gun"))
    parts.append(add_box((0.014, 0.012, 0.045), (0, -0.048, -0.040), steel, bevel=0.003, bone="gun"))
    parts.append(add_box((0.014, 0.012, 0.048), (0, 0.060, -0.042), steel, bevel=0.003, bone="gun"))
    parts.append(
        add_box((0.008, 0.050, 0.010), (0, 0.006, -0.040), steel, rot=(math.radians(-18), 0, 0), bevel=0.003, bone="gun")
    )

    # --- Walnut stock: wrist, comb, butt and recoil pad
    parts.append(
        add_box((0.050, 0.16, 0.066), (0, 0.145, -0.006), walnut, rot=(math.radians(10), 0, 0), bevel=0.018, bone="gun")
    )
    parts.append(
        add_box((0.060, 0.23, 0.115), (0, 0.30, -0.035), walnut, rot=(math.radians(-7), 0, 0), bevel=0.025, bone="gun")
    )
    parts.append(
        add_box((0.056, 0.13, 0.055), (0, 0.24, 0.010), walnut, rot=(math.radians(-7), 0, 0), bevel=0.018, bone="gun")
    )
    parts.append(
        add_box((0.064, 0.026, 0.135), (0, 0.425, -0.052), "M_gun_bore", rot=(math.radians(-7), 0, 0), bevel=0.010, bone="gun")
    )
    # Small grip cap detail
    parts.append(
        add_box((0.036, 0.008, 0.024), (0, 0.110, -0.055), steel, bevel=0.003, bone="gun")
    )

    # --- Right gloved hand + forearm gripping the wrist
    parts.append(
        add_sphere(0.050, (1.25, 1.15, 1.0), (0.042, 0.145, -0.028), glove, rot=(0, 0, math.radians(25)), bone="hand_r", segments=14, rings=8)
    )
    # Four fingers curled around the grip
    for i in range(4):
        y = 0.105 + i * 0.026
        parts.append(
            add_sphere(
                0.017,
                (1.25, 1.55, 1.05),
                (-0.006, y, -0.030 + 0.004 * (i - 1.5)),
                glove,
                rot=(0, 0, math.radians(15)),
                bone="hand_r",
                segments=10,
                rings=6,
            )
        )
    # Thumb wrapped over the other side
    parts.append(
        add_sphere(0.018, (1.5, 1.0, 1.0), (0.034, 0.16, 0.018), glove, rot=(math.radians(12), 0, math.radians(-18)), bone="hand_r", segments=10, rings=6)
    )
    # Wrist and forearm extending toward the camera
    parts.append(
        add_branch((0.065, 0.185, -0.050), (0.180, 0.44, -0.190), 0.060, 0.085, glove, verts=12, bone="hand_r")
    )

    # --- Left gloved hand + forearm gripping the fore-end
    parts.append(
        add_sphere(0.052, (1.15, 1.25, 0.9), (-0.012, -0.375, -0.072), glove, rot=(0, 0, math.radians(-18)), bone="hand_l", segments=14, rings=8)
    )
    for i in range(4):
        y = -0.435 + i * 0.028
        parts.append(
            add_sphere(
                0.016,
                (1.15, 1.55, 1.0),
                (-0.012, y, -0.050 + 0.003 * (i - 1.5)),
                glove,
                rot=(0, 0, math.radians(-10)),
                bone="hand_l",
                segments=10,
                rings=6,
            )
        )
    parts.append(
        add_sphere(0.017, (1.4, 1.0, 1.0), (-0.044, -0.36, -0.045), glove, rot=(0, 0, math.radians(20)), bone="hand_l", segments=10, rings=6)
    )
    parts.append(
        add_branch((-0.040, -0.34, -0.095), (-0.210, -0.03, -0.220), 0.060, 0.082, glove, verts=12, bone="hand_l")
    )
    return parts


# ---------------------------------------------------------------------------
# Rig + actions

FPS = 60


def build_armature():
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    arm = bpy.context.object
    arm.name = "weapon_shotgun_ou_Rig"
    arm.data.name = "weapon_shotgun_ou_Rig"
    eb = arm.data.edit_bones
    for bone in list(eb):
        eb.remove(bone)

    def bone(name, head, tail, parent=None):
        b = eb.new(name)
        b.head = head
        b.tail = tail
        if parent:
            b.parent = parent
            b.use_connect = False
        return b

    root = bone("root", (0, 0, 0), (0, 0.1, 0))
    gun = bone("gun", (0, 0, 0), (0, 0.1, 0), root)
    barrels = bone("barrels", (0, -0.155, 0.010), (0, -0.055, 0.010), gun)
    lever = bone("lever", (0, -0.045, 0.064), (0, 0.045, 0.064), gun)
    hand_r = bone("hand_r", (0.04, 0.145, -0.03), (0.04, 0.245, -0.03), gun)
    hand_l = bone("hand_l", (-0.012, -0.375, -0.072), (-0.012, -0.275, -0.072), barrels)
    void = (root, lever, hand_r, hand_l)
    _ = void, barrels
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
    return arm


def make_action(arm, name, keyframes):
    """keyframes: [(frame, {'gun': {'loc': (x,y,z), 'rot': (rx,ry,rz)}, ...}), ...]"""
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = action
    # Blender 4.4+/5.x action slots: bind the armature slot when available.
    try:
        if hasattr(arm.animation_data, "action_slot") and action.slots:
            arm.animation_data.action_slot = action.slots[0]
    except Exception:
        pass
    all_bones = ["root", "gun", "barrels", "lever", "hand_r", "hand_l"]
    for frame, poses in keyframes:
        bpy.context.scene.frame_set(frame)
        for bone_name in all_bones:
            pb = arm.pose.bones[bone_name]
            pb.location = (0, 0, 0)
            pb.rotation_euler = (0, 0, 0)
            pb.scale = (1, 1, 1)
        for bone_name, pose in poses.items():
            pb = arm.pose.bones[bone_name]
            if "loc" in pose:
                pb.location = pose["loc"]
            if "rot" in pose:
                pb.rotation_euler = pose["rot"]
        for bone_name in all_bones:
            pb = arm.pose.bones[bone_name]
            pb.keyframe_insert(data_path="location", frame=frame)
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    return action


def build_actions(arm):
    bpy.context.scene.render.fps = FPS
    r = math.radians
    # Lowered pose used by mount/unmount
    lowered = {
        "gun": {"loc": (0.035, 0.075, -0.095), "rot": (r(26), 0, r(-12))},
        "hand_r": {"rot": (r(8), 0, 0)},
    }
    identity = {}
    make_action(
        arm,
        "idle",
        [
            (0, {"gun": {"loc": (0, 0, 0), "rot": (0, 0, 0)}}),
            (30, {"gun": {"loc": (0.0015, 0.002, 0.001), "rot": (r(0.22), r(0.18), r(0.28))}, "hand_r": {"rot": (r(0.2), 0, 0)}}),
            (60, {"gun": {"loc": (0, 0, 0), "rot": (r(0.42), 0, 0)}}),
            (90, {"gun": {"loc": (-0.0015, 0.002, -0.001), "rot": (r(0.22), r(-0.18), r(-0.28))}, "hand_r": {"rot": (r(-0.2), 0, 0)}}),
            (120, {"gun": {"loc": (0, 0, 0), "rot": (0, 0, 0)}}),
        ],
    )
    make_action(
        arm,
        "mount",
        [
            (0, lowered),
            (8, {"gun": {"loc": (0.02, 0.045, -0.06), "rot": (r(15), 0, r(-7))}, "hand_r": {"rot": (r(4), 0, 0)}}),
            (24, identity),
        ],
    )
    make_action(
        arm,
        "unmount",
        [
            (0, identity),
            (16, {"gun": {"loc": (0.02, 0.045, -0.06), "rot": (r(15), 0, r(-7))}, "hand_r": {"rot": (r(4), 0, 0)}}),
            (24, lowered),
        ],
    )
    make_action(
        arm,
        "fire",
        [
            (0, identity),
            (2, {"gun": {"loc": (0, 0.045, 0.012), "rot": (r(-7), 0, 0)}, "hand_r": {"rot": (r(-3), 0, 0)}}),
            (5, {"gun": {"loc": (0, 0.060, 0.020), "rot": (r(-10), 0, r(1.5))}, "hand_r": {"rot": (r(-4), 0, 0)}}),
            (10, {"gun": {"loc": (0, 0.020, 0.006), "rot": (r(-3), 0, 0)}}),
            (16, identity),
        ],
    )
    make_action(
        arm,
        "open",
        [
            (0, identity),
            (8, {"barrels": {"rot": (r(12), 0, 0)}, "lever": {"rot": (0, 0, r(22))}}),
            (22, {"barrels": {"rot": (r(32), 0, 0)}, "lever": {"rot": (0, 0, r(22))}}),
        ],
    )
    make_action(
        arm,
        "eject",
        [
            (0, {"barrels": {"rot": (r(32), 0, 0)}, "lever": {"rot": (0, 0, r(22))}}),
            (4, {"barrels": {"rot": (r(36), 0, 0)}, "gun": {"loc": (0, 0.010, 0)}}),
            (9, {"barrels": {"rot": (r(30), 0, 0)}, "gun": {"loc": (0, 0.012, 0)}}),
            (18, {"barrels": {"rot": (r(32), 0, 0)}, "lever": {"rot": (0, 0, r(22))}}),
        ],
    )
    make_action(
        arm,
        "load",
        [
            (0, {"barrels": {"rot": (r(32), 0, 0)}, "lever": {"rot": (0, 0, r(22))}}),
            (8, {"barrels": {"rot": (r(34), 0, 0)}, "gun": {"loc": (0, 0.004, 0.003), "rot": (0, 0, r(3))}}),
            (16, {"barrels": {"rot": (r(30), 0, 0)}, "gun": {"loc": (0, 0.006, -0.002), "rot": (0, 0, r(-2))}}),
            (26, {"barrels": {"rot": (r(32), 0, 0)}, "lever": {"rot": (0, 0, r(22))}}),
        ],
    )
    make_action(
        arm,
        "close",
        [
            (0, {"barrels": {"rot": (r(32), 0, 0)}, "lever": {"rot": (0, 0, r(22))}}),
            (8, {"barrels": {"rot": (r(16), 0, 0)}, "lever": {"rot": (0, 0, r(14))}}),
            (14, {"barrels": {"rot": (r(2), 0, 0)}, "lever": {"rot": (0, 0, r(4))}, "gun": {"loc": (0, 0.004, 0)}}),
            (20, identity),
        ],
    )


def export_glb(filepath, objects):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    settings = {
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
        "export_animations": True,
        "export_animation_mode": "ACTIONS",
        "export_frame_range": False,
        "export_force_sampling": True,
        "export_optimize_animation_size": True,
        "export_skins": True,
        "export_all_influences": False,
        "export_def_bones": True,
        "export_morph": False,
        "export_draco_mesh_compression_enable": False,
    }
    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = {k: v for k, v in settings.items() if k in props}
    kwargs["filepath"] = filepath
    bpy.ops.export_scene.gltf(**kwargs)


def main():
    generate_textures()
    reset_scene()
    gun_mesh = join_parts(build_gun_parts(), "weapon_shotgun_ou_LOD0")
    arm = build_armature()
    gun_mesh.parent = arm
    gun_mesh.matrix_parent_inverse = arm.matrix_world.inverted()
    mod = gun_mesh.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    build_actions(arm)
    # Leave the idle action active and frame 0 selected for a clean default pose.
    idle = bpy.data.actions.get("idle")
    if idle and arm.animation_data:
        arm.animation_data.action = idle
    bpy.context.scene.frame_set(0)
    export_glb(OUT_GLB, [arm, gun_mesh])
    print("Built", os.path.relpath(OUT_GLB, PROJECT_ROOT), os.path.getsize(OUT_GLB), "bytes")
    print("Actions:", [a.name for a in bpy.data.actions])


if not globals().get("CLAY_SKIP_MAIN"):
    main()
