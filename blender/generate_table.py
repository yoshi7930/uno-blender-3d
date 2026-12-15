# -*- coding: utf-8 -*-
"""
Blender 5.3 用 3D UNOゲームテーブル生成・レンダリングスクリプト
高級感のある木枠＋ディープエメラルドフェルトの円形テーブルをモデリングし、
PC用(横長)とスマホ用(縦長)の2アングルでレンダリングする。
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector

# 出力先パス設定
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_DIR, "public", "assets", "scene")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    """シーン内の全オブジェクト・データブロックを初期化する"""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_principled(mat):
    """ローカライズに依存せず Principled BSDF ノードを取得する"""
    mat.use_nodes = True
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def set_input_safe(node, names, value):
    """Blenderバージョン差異を吸収してソケット値を設定する"""
    if isinstance(names, str):
        names = [names]
    for name in names:
        if name in node.inputs:
            node.inputs[name].default_value = value
            return node.inputs[name]
    return None


def create_felt_material():
    """高級カードテーブル用ディープエメラルド・フェルトマテリアル"""
    mat = bpy.data.materials.new(name="TableFelt")
    bsdf = get_principled(mat)
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    tex_coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (18.0, 18.0, 18.0)

    # 細かいフェルト繊維ノイズ
    noise_fine = nodes.new("ShaderNodeTexNoise")
    noise_fine.inputs["Scale"].default_value = 35.0
    noise_fine.inputs["Detail"].default_value = 8.0
    noise_fine.inputs["Roughness"].default_value = 0.75

    # 緩やかな色のムラ（中央をやや明るく、端を深く）
    grad = nodes.new("ShaderNodeTexGradient")
    grad.gradient_type = "QUADRATIC_SPHERE"
    grad_map = nodes.new("ShaderNodeMapping")
    grad_map.inputs["Scale"].default_value = (0.38, 0.38, 0.38)

    # カラーランプでリッチな深緑のグラデーションを作る
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.012, 0.055, 0.045, 1.0)  # 外周の深いエメラルド
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (0.032, 0.145, 0.112, 1.0)  # 中央の鮮やかな深緑

    # 繊維ノイズとグラデーションを微細に合成
    mix_col = nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.blend_type = "OVERLAY"
    mix_col.inputs["Factor"].default_value = 0.12

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.005

    links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], noise_fine.inputs["Vector"])
    links.new(tex_coord.outputs["Object"], grad_map.inputs["Vector"])
    links.new(grad_map.outputs["Vector"], grad.inputs["Vector"])
    links.new(grad.outputs["Fac"], ramp.inputs["Fac"])

    links.new(ramp.outputs["Color"], mix_col.inputs["A"])
    links.new(noise_fine.outputs["Fac"], mix_col.inputs["B"])
    links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])

    links.new(noise_fine.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    set_input_safe(bsdf, "Roughness", 0.88)
    set_input_safe(bsdf, ["Sheen Weight", "Sheen"], 0.45)
    set_input_safe(bsdf, "Specular IOR Level", 0.2)
    return mat


def create_wood_material():
    """ダークウォールナット木枠マテリアル"""
    mat = bpy.data.materials.new(name="WalnutWood")
    bsdf = get_principled(mat)
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    tex_coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.5, 6.0, 1.5)

    wave = nodes.new("ShaderNodeTexWave")
    wave.wave_type = "RINGS"
    wave.inputs["Scale"].default_value = 2.8
    wave.inputs["Distortion"].default_value = 6.5
    wave.inputs["Detail"].default_value = 5.0

    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.15
    ramp.color_ramp.elements[0].color = (0.035, 0.016, 0.008, 1.0)
    ramp.color_ramp.elements[1].position = 0.85
    ramp.color_ramp.elements[1].color = (0.115, 0.052, 0.022, 1.0)

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.06
    bump.inputs["Distance"].default_value = 0.004

    links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], wave.inputs["Vector"])
    links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(wave.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    set_input_safe(bsdf, "Roughness", 0.28)
    set_input_safe(bsdf, ["Coat Weight", "Clearcoat"], 0.55)
    set_input_safe(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.12)
    return mat


def create_brass_material():
    """真鍮・ゴールドインレイ用マテリアル"""
    mat = bpy.data.materials.new(name="BrushedBrass")
    bsdf = get_principled(mat)
    set_input_safe(bsdf, "Base Color", (0.82, 0.62, 0.24, 1.0))
    set_input_safe(bsdf, "Metallic", 0.92)
    set_input_safe(bsdf, "Roughness", 0.26)
    return mat


def create_leather_material():
    """テーブル外周のアームレスト用ダークレザーマテリアル"""
    mat = bpy.data.materials.new(name="DarkLeather")
    bsdf = get_principled(mat)
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    tex_coord = nodes.new("ShaderNodeTexCoord")
    vor = nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 95.0
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.003

    links.new(tex_coord.outputs["Object"], vor.inputs["Vector"])
    links.new(vor.outputs["Distance"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    set_input_safe(bsdf, "Base Color", (0.025, 0.022, 0.022, 1.0))
    set_input_safe(bsdf, "Roughness", 0.38)
    set_input_safe(bsdf, "Specular IOR Level", 0.45)
    return mat


def create_table_geometry():
    """円形カードテーブル本体・木枠・レザーリム・ゴールド装飾リングを構築"""
    mat_felt = create_felt_material()
    mat_wood = create_wood_material()
    mat_brass = create_brass_material()
    mat_leather = create_leather_material()

    # 1. フェルト天板
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=2.65, depth=0.12, location=(0, 0, -0.06))
    felt = bpy.context.active_object
    felt.name = "TableFeltTop"
    bpy.ops.object.shade_smooth()
    felt.data.materials.append(mat_felt)

    # 2. 中央のゴールド装飾リング（二重ライン）
    for idx, (r_major, r_minor) in enumerate([(0.92, 0.012), (0.98, 0.006), (1.92, 0.008)]):
        bpy.ops.mesh.primitive_torus_add(
            major_segments=96,
            minor_segments=20,
            major_radius=r_major,
            minor_radius=r_minor,
            location=(0, 0, 0.001),
        )
        ring = bpy.context.active_object
        ring.name = f"BrassInlayRing_{idx}"
        ring.scale.z = 0.25
        bpy.ops.object.shade_smooth()
        ring.data.materials.append(mat_brass)

    # 3. 4方向の装飾ダイヤモンドマーカー（各プレイヤー席のアクセント）
    for i in range(4):
        angle = i * (math.pi / 2.0)
        x = math.cos(angle) * 1.92
        y = math.sin(angle) * 1.92
        bpy.ops.mesh.primitive_cylinder_add(vertices=4, radius=0.055, depth=0.004, location=(x, y, 0.002))
        marker = bpy.context.active_object
        marker.name = f"SeatMarker_{i}"
        marker.rotation_euler.z = angle
        marker.data.materials.append(mat_brass)

    # 4. 内側の木枠リング（フェルトとレザーの間のウォールナット縁）
    bpy.ops.mesh.primitive_torus_add(
        major_segments=96,
        minor_segments=32,
        major_radius=2.68,
        minor_radius=0.14,
        location=(0, 0, 0.01),
    )
    wood_rim = bpy.context.active_object
    wood_rim.name = "WoodInnerRim"
    wood_rim.scale.z = 0.52
    bpy.ops.object.shade_smooth()
    wood_rim.data.materials.append(mat_wood)

    # 5. 真鍮のアクセントリング（木枠の内側境界）
    bpy.ops.mesh.primitive_torus_add(
        major_segments=96,
        minor_segments=20,
        major_radius=2.54,
        minor_radius=0.016,
        location=(0, 0, 0.025),
    )
    brass_rim = bpy.context.active_object
    brass_rim.name = "BrassRimTrim"
    bpy.ops.object.shade_smooth()
    brass_rim.data.materials.append(mat_brass)

    # 6. 外周クッションレザーアームレスト
    bpy.ops.mesh.primitive_torus_add(
        major_segments=96,
        minor_segments=32,
        major_radius=2.95,
        minor_radius=0.22,
        location=(0, 0, 0.045),
    )
    leather_rim = bpy.context.active_object
    leather_rim.name = "LeatherArmrest"
    leather_rim.scale.z = 0.65
    bpy.ops.object.shade_smooth()
    leather_rim.data.materials.append(mat_leather)

    # 7. 背景の暗い床（テーブル外の暗がり）
    bpy.ops.mesh.primitive_plane_add(size=20.0, location=(0, 0, -0.45))
    floor = bpy.context.active_object
    floor.name = "RoomFloor"
    mat_floor = bpy.data.materials.new("DarkFloor")
    bsdf_f = get_principled(mat_floor)
    set_input_safe(bsdf_f, "Base Color", (0.01, 0.012, 0.015, 1.0))
    set_input_safe(bsdf_f, "Roughness", 0.7)
    floor.data.materials.append(mat_floor)


def setup_lighting_and_world():
    """温かみと高級感のあるスタジオ・ラウンジ照明を設定"""
    scene = bpy.context.scene
    world = bpy.data.worlds.new("LoungeWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.012, 0.02, 0.022, 1.0)
    bg.inputs["Strength"].default_value = 0.6

    # 中央オーバーヘッド・スポットライト（テーブル中央を優しく照らす）
    bpy.ops.object.light_add(type="AREA", location=(0.0, 0.0, 4.6))
    key = bpy.context.active_object
    key.name = "OverheadKeyLight"
    key.data.shape = "DISK"
    key.data.size = 2.8
    key.data.energy = 320.0
    key.data.color = (1.0, 0.96, 0.90)

    # 左上からの暖色アクセントライト（木枠と真鍮に美しいハイライトを出す）
    bpy.ops.object.light_add(type="AREA", location=(-3.2, 2.2, 2.8))
    warm = bpy.context.active_object
    warm.name = "WarmRimLight"
    warm.data.shape = "RECTANGLE"
    warm.data.size = 2.4
    warm.data.size_y = 1.6
    warm.data.energy = 135.0
    warm.data.color = (1.0, 0.84, 0.64)
    direction = Vector((0, 0, 0)) - warm.location
    warm.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    # 右下からのクールなフィルライト（奥行きと立体感を強調）
    bpy.ops.object.light_add(type="AREA", location=(3.4, -2.5, 2.6))
    cool = bpy.context.active_object
    cool.name = "CoolFillLight"
    cool.data.shape = "RECTANGLE"
    cool.data.size = 2.6
    cool.data.size_y = 1.8
    cool.data.energy = 90.0
    cool.data.color = (0.72, 0.88, 1.0)
    direction = Vector((0, 0, 0)) - cool.location
    cool.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def configure_render():
    """EEVEE高品質レンダリング設定"""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 48
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.film_transparent = False

    # カラーマネジメント
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.15


def render_views():
    """PC用(横長)とスマホ用(縦長)の2アングルをレンダリング"""
    scene = bpy.context.scene

    bpy.ops.object.camera_add(location=(0.0, -2.2, 5.8))
    cam = bpy.context.active_object
    cam.name = "TableCamera"
    scene.camera = cam
    cam.data.lens = 38.0

    # --- 1. PC用 横長 (1920x1080) ---
    cam.location = (0.0, -1.55, 5.25)
    direction = Vector((0.0, 0.08, 0.0)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 36.0
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.filepath = os.path.join(OUT_DIR, "table_landscape.png")
    bpy.ops.render.render(write_still=True)

    # --- 2. スマホ用 縦長 (1080x1920) ---
    cam.location = (0.0, -1.35, 6.3)
    direction = Vector((0.0, 0.05, 0.0)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 34.0
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1920
    scene.render.resolution_percentage = 100
    scene.render.filepath = os.path.join(OUT_DIR, "table_portrait.png")
    bpy.ops.render.render(write_still=True)


def main():
    clear_scene()
    create_table_geometry()
    setup_lighting_and_world()
    configure_render()
    render_views()

    # .blend ファイルを保存
    blend_path = os.path.join(SCRIPT_DIR, "uno_table.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print("TABLE_RENDER_COMPLETE:", OUT_DIR)


if __name__ == "__main__":
    main()
