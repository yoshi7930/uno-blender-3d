# -*- coding: utf-8 -*-
"""
Blender 5.3 用 3D UNOカード全55種 生成・バッチレンダリングスクリプト
角丸3Dカードメッシュ・立体オーバルフレーム・エンボス文字/3Dアイコン・
スタジオ照明を組み合わせて全カード画像を透過PNGでレンダリングする。
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_DIR, "public", "assets", "cards")
os.makedirs(OUT_DIR, exist_ok=True)

FONT_BOLD_ITALIC = r"C:\Windows\Fonts\arialbi.ttf"
FONT_BOLD = r"C:\Windows\Fonts\arialbd.ttf"

# カード寸法 (比率 5:7 -> 500x700 px)
CARD_W = 2.0
CARD_H = 2.8
INNER_W = 1.80
INNER_H = 2.60

# カラーパレット (リニアRGB、AgXで鮮やかに発色する調整値)
COLORS = {
    "red": (0.72, 0.012, 0.016, 1.0),
    "blue": (0.008, 0.11, 0.72, 1.0),
    "green": (0.010, 0.36, 0.042, 1.0),
    "yellow": (0.92, 0.50, 0.005, 1.0),
    "black": (0.012, 0.014, 0.020, 1.0),
    "white": (0.94, 0.94, 0.96, 1.0),
    "shadow": (0.005, 0.005, 0.008, 1.0),
    "gold": (0.88, 0.62, 0.12, 1.0),
}

# 各色の内周アクセント（少し暗めのサテン調でオーバル内に奥行きを出す）
OVAL_INNER_COLORS = {
    "red": (0.48, 0.007, 0.010, 1.0),
    "blue": (0.005, 0.070, 0.48, 1.0),
    "green": (0.006, 0.23, 0.025, 1.0),
    "yellow": (0.72, 0.36, 0.003, 1.0),
    "black": (0.022, 0.025, 0.034, 1.0),
}


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def set_input_safe(node, names, value):
    if isinstance(names, str):
        names = [names]
    for name in names:
        if name in node.inputs:
            node.inputs[name].default_value = value
            return node.inputs[name]
    return None


def make_material(name, color, roughness=0.22, metallic=0.0, coat=0.6, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    bsdf = get_principled(mat)
    set_input_safe(bsdf, "Base Color", color)
    set_input_safe(bsdf, "Roughness", roughness)
    set_input_safe(bsdf, "Metallic", metallic)
    set_input_safe(bsdf, ["Coat Weight", "Clearcoat"], coat)
    set_input_safe(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.10)
    if emission_strength > 0.0:
        set_input_safe(bsdf, ["Emission Color", "Emission"], color)
        set_input_safe(bsdf, "Emission Strength", emission_strength)
    return mat


def create_rounded_rect_mesh(name, width, height, radius, depth, segments=10, bevel=0.008):
    """角丸長方形の3Dプレートメッシュをbmeshで生成する"""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    hw = width / 2.0 - radius
    hh = height / 2.0 - radius
    corners = [
        (hw, hh, 0.0),
        (-hw, hh, math.pi * 0.5),
        (-hw, -hh, math.pi),
        (hw, -hh, math.pi * 1.5),
    ]

    pts = []
    for cx, cy, start_ang in corners:
        for i in range(segments + 1):
            ang = start_ang + (math.pi * 0.5) * (i / segments)
            pts.append((cx + math.cos(ang) * radius, cy + math.sin(ang) * radius))

    verts = [bm.verts.new((x, y, 0.0)) for (x, y) in pts]
    face = bm.faces.new(verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Z方向へ押し出し
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    extruded_verts = [e for e in res["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=extruded_verts, vec=(0.0, 0.0, depth))

    if bevel > 0.0:
        edges = [e for e in bm.edges if abs(e.verts[0].co.z - depth) < 1e-4 and abs(e.verts[1].co.z - depth) < 1e-4]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=3, affect="EDGES", clamp_overlap=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def create_oval_ring_mesh(name, rx, ry, tube_r, segments=72):
    """斜めオーバルの立体リング（ベベルフレーム）を生成する"""
    bpy.ops.mesh.primitive_torus_add(
        major_segments=segments,
        minor_segments=20,
        major_radius=1.0,
        minor_radius=tube_r,
        location=(0, 0, 0),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (rx, ry, 0.55)
    bpy.ops.object.transform_apply(scale=True)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def create_oval_disc_mesh(name, rx, ry, depth, segments=72):
    """斜めオーバルの内部プレートを生成する"""
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=segments,
        radius=1.0,
        depth=depth,
        location=(0, 0, depth / 2.0),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (rx, ry, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def create_quadrant_oval(name, rx, ry, depth, q_index, segments=20):
    """ワイルドカード用の4象限（1/4楕円）3Dセクターを生成する"""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    start_ang = q_index * (math.pi / 2.0)
    end_ang = start_ang + (math.pi / 2.0)

    v_center = bm.verts.new((0.0, 0.0, 0.0))
    arc_verts = []
    for i in range(segments + 1):
        ang = start_ang + (end_ang - start_ang) * (i / segments)
        arc_verts.append(bm.verts.new((math.cos(ang) * rx, math.sin(ang) * ry, 0.0)))

    face = bm.faces.new([v_center] + arc_verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    extruded_verts = [e for e in res["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=extruded_verts, vec=(0.0, 0.0, depth))

    top_edges = [e for e in bm.edges if abs(e.verts[0].co.z - depth) < 1e-4 and abs(e.verts[1].co.z - depth) < 1e-4]
    bmesh.ops.bevel(bm, geom=top_edges, offset=0.008, segments=2, affect="EDGES", clamp_overlap=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def create_3d_text(name, text, font_obj, size, extrude, bevel, mat, location=(0, 0, 0), rot_z=0.0):
    """押し出し＋ベベル付きの立体3Dテキストオブジェクトを生成する"""
    curve = bpy.data.curves.new(type="FONT", name=name + "_Curve")
    curve.body = text
    curve.font = font_obj
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = extrude
    curve.bevel_depth = bevel
    curve.bevel_resolution = 3
    curve.space_character = 0.94

    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (0.0, 0.0, rot_z)
    obj.data.materials.append(mat)
    return obj


def create_skip_icon(parent_col, mat_main, mat_shadow, scale=1.0, z_base=0.085, loc=(0, 0)):
    """スキップ記号（禁止マーク）の3Dオブジェクト群を作成"""
    objs = []
    for is_shadow in (True, False):
        mat = mat_shadow if is_shadow else mat_main
        dx = 0.038 * scale if is_shadow else 0.0
        dy = -0.042 * scale if is_shadow else 0.0
        dz = z_base - 0.015 if is_shadow else z_base

        # 外周リング
        bpy.ops.mesh.primitive_torus_add(
            major_segments=48,
            minor_segments=16,
            major_radius=0.38 * scale,
            minor_radius=0.082 * scale,
            location=(loc[0] + dx, loc[1] + dy, dz),
        )
        ring = bpy.context.active_object
        ring.scale.z = 0.45
        bpy.ops.object.transform_apply(scale=True)
        for p in ring.data.polygons:
            p.use_smooth = True
        ring.data.materials.append(mat)
        objs.append(ring)

        # 斜めバー
        bar = create_rounded_rect_mesh(
            f"SkipBar_{is_shadow}",
            width=0.78 * scale,
            height=0.145 * scale,
            radius=0.04 * scale,
            depth=0.065 * scale,
            segments=6,
            bevel=0.012 * scale,
        )
        bar.location = (loc[0] + dx, loc[1] + dy, dz - 0.032 * scale)
        bar.rotation_euler = (0.0, 0.0, math.radians(-42))
        bar.data.materials.append(mat)
        objs.append(bar)
    return objs


def create_arrow_mesh(name, length, width, head_len, head_w, depth):
    """矢印1本分の3Dメッシュを生成"""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    hl = length / 2.0
    sw = width / 2.0
    hw = head_w / 2.0
    neck_x = hl - head_len

    pts = [
        (-hl, -sw),
        (neck_x, -sw),
        (neck_x, -hw),
        (hl, 0.0),
        (neck_x, hw),
        (neck_x, sw),
        (-hl, sw),
    ]
    verts = [bm.verts.new((x, y, 0.0)) for (x, y) in pts]
    face = bm.faces.new(verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    ex_v = [e for e in res["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=ex_v, vec=(0.0, 0.0, depth))

    top_edges = [e for e in bm.edges if abs(e.verts[0].co.z - depth) < 1e-4 and abs(e.verts[1].co.z - depth) < 1e-4]
    bmesh.ops.bevel(bm, geom=top_edges, offset=0.012, segments=2, affect="EDGES", clamp_overlap=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def create_reverse_icon(mat_main, mat_shadow, scale=1.0, z_base=0.065, loc=(0, 0)):
    """リバース記号（斜めにすれ違う双方向3D矢印）を作成"""
    objs = []
    angle = math.radians(38)
    ca, sa = math.cos(angle), math.sin(angle)

    for is_shadow in (True, False):
        mat = mat_shadow if is_shadow else mat_main
        dx_s = 0.038 * scale if is_shadow else 0.0
        dy_s = -0.042 * scale if is_shadow else 0.0
        dz = z_base - 0.015 if is_shadow else z_base

        # 上側矢印（右上向き）
        a1 = create_arrow_mesh(
            f"RevArrow1_{is_shadow}",
            length=0.82 * scale,
            width=0.14 * scale,
            head_len=0.30 * scale,
            head_w=0.34 * scale,
            depth=0.055 * scale,
        )
        off1 = (-sa * 0.16 * scale, ca * 0.16 * scale)
        a1.location = (loc[0] + off1[0] + dx_s, loc[1] + off1[1] + dy_s, dz)
        a1.rotation_euler = (0.0, 0.0, angle)
        a1.data.materials.append(mat)
        objs.append(a1)

        # 下側矢印（左下向き）
        a2 = create_arrow_mesh(
            f"RevArrow2_{is_shadow}",
            length=0.82 * scale,
            width=0.14 * scale,
            head_len=0.30 * scale,
            head_w=0.34 * scale,
            depth=0.055 * scale,
        )
        off2 = (sa * 0.16 * scale, -ca * 0.16 * scale)
        a2.location = (loc[0] + off2[0] + dx_s, loc[1] + off2[1] + dy_s, dz)
        a2.rotation_euler = (0.0, 0.0, angle + math.pi)
        a2.data.materials.append(mat)
        objs.append(a2)
    return objs


def create_mini_card(name, mat_border, mat_fill, mat_shadow, loc, rot_z, scale=1.0, z=0.07):
    """+2 / +4 用の立体ミニカード1枚を生成"""
    objs = []
    w = 0.44 * scale
    h = 0.64 * scale

    # ドロップシャドウ
    sh = create_rounded_rect_mesh(name + "_sh", w, h, 0.05 * scale, 0.025, segments=6, bevel=0.005)
    sh.location = (loc[0] + 0.03 * scale, loc[1] - 0.035 * scale, z - 0.014)
    sh.rotation_euler = (0.0, 0.0, rot_z)
    sh.data.materials.append(mat_shadow)
    objs.append(sh)

    # 白フチ
    base = create_rounded_rect_mesh(name + "_base", w, h, 0.05 * scale, 0.032, segments=6, bevel=0.008)
    base.location = (loc[0], loc[1], z)
    base.rotation_euler = (0.0, 0.0, rot_z)
    base.data.materials.append(mat_border)
    objs.append(base)

    # 色面
    inner = create_rounded_rect_mesh(name + "_in", w * 0.82, h * 0.84, 0.035 * scale, 0.018, segments=6, bevel=0.005)
    inner.location = (loc[0], loc[1], z + 0.024)
    inner.rotation_euler = (0.0, 0.0, rot_z)
    inner.data.materials.append(mat_fill)
    objs.append(inner)
    return objs


def create_wild_badge(mats_color, mat_gold, loc, scale=1.0, z=0.07, with_ring=True):
    """ワイルドカード用の4色立体楕円バッジ"""
    objs = []
    rot = math.radians(-30)
    order = ["red", "blue", "yellow", "green"]
    for i, cname in enumerate(order):
        q = create_quadrant_oval(f"WildQ_{cname}", 0.54 * scale, 0.79 * scale, 0.045 * scale, i, segments=18)
        q.location = (loc[0], loc[1], z)
        q.rotation_euler = (0.0, 0.0, rot)
        q.data.materials.append(mats_color[cname])
        objs.append(q)

    if with_ring:
        # 外周ゴールドリング
        ring = create_oval_ring_mesh("WildRing", 0.55 * scale, 0.80 * scale, 0.028 * scale, segments=64)
        ring.location = (loc[0], loc[1], z + 0.035 * scale)
        ring.rotation_euler = (0.0, 0.0, rot)
        ring.data.materials.append(mat_gold)
        objs.append(ring)
    return objs


def setup_studio():
    """カード撮影用のスタジオ照明・望遠カメラ・EEVEE設定を構築"""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 24

    scene.render.resolution_x = 500
    scene.render.resolution_y = 700
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = -0.15

    # 環境光（均一でクリーンなスタジオ反射）
    world = bpy.data.worlds.new("CardStudioWorld")
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.28, 0.29, 0.31, 1.0)
    bg.inputs["Strength"].default_value = 0.35

    # 望遠カメラ（カードにジャストフィット・ベベルの立体感を保持）
    bpy.ops.object.camera_add(location=(0.0, 0.0, 8.35))
    cam = bpy.context.active_object
    cam.name = "CardCamera"
    cam.rotation_euler = (0.0, 0.0, 0.0)
    cam.data.lens = 105.0
    cam.data.sensor_fit = "VERTICAL"
    cam.data.sensor_height = 36.0
    scene.camera = cam

    # キーライト（左上から柔らかく斜めに当ててエンボスと光沢を引き出す）
    bpy.ops.object.light_add(type="AREA", location=(-2.4, 2.8, 5.2))
    key = bpy.context.active_object
    key.name = "StudioKey"
    key.data.shape = "RECTANGLE"
    key.data.size = 4.2
    key.data.size_y = 3.2
    key.data.energy = 520.0
    key.data.color = (1.0, 0.99, 0.97)
    key.rotation_euler = (Vector((0, 0, 0)) - key.location).to_track_quat("-Z", "Y").to_euler()

    # フィルライト（右下から影を起こし、クリアコートに綺麗なグラデーション反射）
    bpy.ops.object.light_add(type="AREA", location=(2.8, -2.4, 4.6))
    fill = bpy.context.active_object
    fill.name = "StudioFill"
    fill.data.shape = "RECTANGLE"
    fill.data.size = 4.0
    fill.data.size_y = 3.5
    fill.data.energy = 260.0
    fill.data.color = (0.90, 0.95, 1.0)
    fill.rotation_euler = (Vector((0, 0, 0)) - fill.location).to_track_quat("-Z", "Y").to_euler()

    # トップリムライト（カード上部ベベルをキリッと光らせる）
    bpy.ops.object.light_add(type="AREA", location=(0.0, 3.2, 2.2))
    rim = bpy.context.active_object
    rim.name = "StudioRim"
    rim.data.shape = "RECTANGLE"
    rim.data.size = 3.5
    rim.data.size_y = 0.8
    rim.data.energy = 140.0
    rim.data.color = (1.0, 0.97, 0.92)
    rim.rotation_euler = (Vector((0, 0, 0)) - rim.location).to_track_quat("-Z", "Y").to_euler()


def delete_objects(objs):
    """一時オブジェクトとメッシュ/カーブデータをクリーンに削除"""
    for obj in objs:
        if obj is None:
            continue
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)


def main():
    clear_scene()
    setup_studio()

    font_bi = bpy.data.fonts.load(FONT_BOLD_ITALIC)
    font_b = bpy.data.fonts.load(FONT_BOLD)

    # マテリアル辞書を作成
    mats = {
        "red": make_material("MatRed", COLORS["red"], roughness=0.22, coat=0.75),
        "blue": make_material("MatBlue", COLORS["blue"], roughness=0.22, coat=0.75),
        "green": make_material("MatGreen", COLORS["green"], roughness=0.22, coat=0.75),
        "yellow": make_material("MatYellow", COLORS["yellow"], roughness=0.22, coat=0.75),
        "black": make_material("MatBlack", COLORS["black"], roughness=0.16, coat=0.90),
        "white": make_material("MatWhite", COLORS["white"], roughness=0.18, coat=0.65),
        "shadow": make_material("MatShadow", COLORS["shadow"], roughness=0.55, coat=0.1),
        "gold": make_material("MatGold", COLORS["gold"], roughness=0.22, metallic=0.88, coat=0.4),
    }
    oval_mats = {
        k: make_material(f"MatOval_{k}", v, roughness=0.28, coat=0.55)
        for k, v in OVAL_INNER_COLORS.items()
    }

    # --- 共通カードベース構築 ---
    card_base = create_rounded_rect_mesh("CardBase", CARD_W, CARD_H, 0.16, 0.045, segments=12, bevel=0.012)
    card_base.data.materials.append(mats["white"])

    card_inner = create_rounded_rect_mesh("CardInner", INNER_W, INNER_H, 0.11, 0.024, segments=12, bevel=0.008)
    card_inner.location.z = 0.036
    card_inner.data.materials.append(mats["red"])

    # 斜め立体オーバル（内部プレート + 外周リング）
    oval_rot = math.radians(-30)
    oval_disc = create_oval_disc_mesh("OvalDisc", 0.66, 0.98, 0.014, segments=72)
    oval_disc.location = (0.0, 0.0, 0.055)
    oval_disc.rotation_euler = (0.0, 0.0, oval_rot)
    oval_disc.data.materials.append(oval_mats["red"])

    oval_ring = create_oval_ring_mesh("OvalRing", 0.67, 0.99, 0.038, segments=72)
    oval_ring.location = (0.0, 0.0, 0.066)
    oval_ring.rotation_euler = (0.0, 0.0, oval_rot)
    oval_ring.data.materials.append(mats["white"])

    def set_card_theme(color_key, ring_mat_key="white", disc_mat=None):
        card_inner.data.materials[0] = mats[color_key]
        oval_ring.data.materials[0] = mats[ring_mat_key]
        oval_disc.data.materials[0] = disc_mat if disc_mat is not None else oval_mats[color_key]

    def render_to(filename):
        bpy.context.scene.render.filepath = os.path.join(OUT_DIR, filename)
        bpy.ops.render.render(write_still=True)

    # コーナー配置座標
    CORNER_TL = (-0.65, 1.00)
    CORNER_BR = (0.65, -1.00)

    def add_corner_text(text_str, objs):
        for (cx, cy), rz in ((CORNER_TL, 0.0), (CORNER_BR, math.pi)):
            # シャドウ
            sh = create_3d_text(
                "CornerSh", text_str, font_bi, 0.36, 0.014, 0.005, mats["shadow"],
                location=(cx + 0.016, cy - 0.018, 0.066), rot_z=rz,
            )
            # メイン
            fg = create_3d_text(
                "CornerFg", text_str, font_bi, 0.36, 0.018, 0.006, mats["white"],
                location=(cx, cy, 0.075), rot_z=rz,
            )
            objs.extend([sh, fg])

    # =========================================================
    # 1. カラーカード (赤・青・緑・黄) × (0-9, skip, reverse, draw2)
    # =========================================================
    color_list = ["red", "blue", "green", "yellow"]
    values = [str(n) for n in range(10)] + ["skip", "reverse", "draw2"]

    for cname in color_list:
        set_card_theme(cname, ring_mat_key="white")
        for val in values:
            temp_objs = []

            if val.isdigit():
                # 中央の大きな立体数字
                sh = create_3d_text(
                    "CenterSh", val, font_bi, 1.24, 0.028, 0.012, mats["shadow"],
                    location=(0.048, -0.056, 0.075),
                )
                fg = create_3d_text(
                    "CenterFg", val, font_bi, 1.24, 0.036, 0.015, mats["white"],
                    location=(0.0, 0.0, 0.095),
                )
                temp_objs.extend([sh, fg])

                # 6 と 9 は区別用アンダーバーを追加
                if val in ("6", "9"):
                    for is_sh in (True, False):
                        bar = create_rounded_rect_mesh(
                            f"UnderBar_{is_sh}", 0.42, 0.075, 0.025, 0.032, segments=6, bevel=0.008
                        )
                        bar.location = (
                            0.025 if is_sh else -0.02,
                            -0.61 if is_sh else -0.57,
                            0.066 if is_sh else 0.082,
                        )
                        bar.data.materials.append(mats["shadow"] if is_sh else mats["white"])
                        temp_objs.append(bar)

                add_corner_text(val, temp_objs)

            elif val == "skip":
                temp_objs.extend(create_skip_icon(None, mats["white"], mats["shadow"], scale=1.08, z_base=0.095, loc=(0, 0)))
                temp_objs.extend(create_skip_icon(None, mats["white"], mats["shadow"], scale=0.36, z_base=0.082, loc=CORNER_TL))
                temp_objs.extend(create_skip_icon(None, mats["white"], mats["shadow"], scale=0.36, z_base=0.082, loc=CORNER_BR))

            elif val == "reverse":
                temp_objs.extend(create_reverse_icon(mats["white"], mats["shadow"], scale=1.10, z_base=0.075, loc=(0, 0)))
                temp_objs.extend(create_reverse_icon(mats["white"], mats["shadow"], scale=0.38, z_base=0.072, loc=CORNER_TL))
                temp_objs.extend(create_reverse_icon(mats["white"], mats["shadow"], scale=0.38, z_base=0.072, loc=CORNER_BR))

            elif val == "draw2":
                # 重なり合う2枚の立体ミニカード
                temp_objs.extend(
                    create_mini_card("D2_Back", mats["white"], mats[cname], mats["shadow"], (-0.16, -0.14), math.radians(10), scale=1.18, z=0.075)
                )
                temp_objs.extend(
                    create_mini_card("D2_Front", mats["white"], mats[cname], mats["shadow"], (0.16, 0.14), math.radians(-8), scale=1.18, z=0.115)
                )
                add_corner_text("+2", temp_objs)

            render_to(f"{cname}_{val}.png")
            delete_objects(temp_objs)

    # =========================================================
    # 2. ワイルドカード (wild.png)
    # =========================================================
    set_card_theme("black", ring_mat_key="gold")
    temp_objs = []
    temp_objs.extend(create_wild_badge(mats, mats["gold"], (0.0, 0.0), scale=1.22, z=0.058, with_ring=False))
    temp_objs.extend(create_wild_badge(mats, mats["gold"], CORNER_TL, scale=0.34, z=0.070, with_ring=True))
    temp_objs.extend(create_wild_badge(mats, mats["gold"], CORNER_BR, scale=0.34, z=0.070, with_ring=True))
    render_to("wild.png")
    delete_objects(temp_objs)

    # =========================================================
    # 3. ワイルド ドロー4 (wild_draw4.png)
    # =========================================================
    set_card_theme("black", ring_mat_key="gold")
    temp_objs = []
    w4_cards = [
        ("red", (-0.30, -0.16), math.radians(16), 0.072),
        ("blue", (-0.10, 0.16), math.radians(6), 0.102),
        ("yellow", (0.12, -0.12), math.radians(-6), 0.132),
        ("green", (0.30, 0.18), math.radians(-16), 0.162),
    ]
    for idx, (col, pos, rot, zpos) in enumerate(w4_cards):
        temp_objs.extend(
            create_mini_card(f"W4_{idx}", mats["white"], mats[col], mats["shadow"], pos, rot, scale=0.92, z=zpos)
        )
    add_corner_text("+4", temp_objs)
    render_to("wild_draw4.png")
    delete_objects(temp_objs)

    # =========================================================
    # 4. カード裏面 (back.png) — 最後に残して .blend にも保存
    # =========================================================
    set_card_theme("black", ring_mat_key="gold", disc_mat=mats["red"])
    back_objs = []

    # 立体UNOロゴ（斜め14度、ゴールドイエロー＋黒立体シャドウ）
    uno_rot = math.radians(14)
    sh = create_3d_text(
        "UnoLogoSh", "UNO", font_bi, 0.66, 0.032, 0.012, mats["shadow"],
        location=(0.045, -0.055, 0.085), rot_z=uno_rot,
    )
    fg = create_3d_text(
        "UnoLogoFg", "UNO", font_bi, 0.66, 0.042, 0.016, mats["gold"],
        location=(0.0, 0.0, 0.108), rot_z=uno_rot,
    )
    back_objs.extend([sh, fg])
    render_to("back.png")

    # .blend ファイルを保存（裏面モデルが残った状態で確認可能）
    blend_path = os.path.join(SCRIPT_DIR, "uno_cards.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print("CARDS_RENDER_COMPLETE:", OUT_DIR)


if __name__ == "__main__":
    main()
