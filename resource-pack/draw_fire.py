"""Draws the Fire Department: station furniture, the fire itself, the hose and the extinguisher, and writes every file in
both packs. (The Fire Truck is a car model: draw_cars.py. What it all does: GalaxyLink firedept.py.)

  Fire Desk          the front desk of a fire station (menus, extinguishers). Staff only, no recipe.
  Gear Locker        a red locker: tap it to start or end a shift. Staff only, no recipe.
  Fire Hydrant       a red hydrant: hoses near it never run dry and it fills Fire Trucks. Staff only, no recipe.
  Fire Alarm         a small red alarm for a wall. A building with one can have a small fire; it rings. Has a recipe.
  Flames             the fire. Only GalaxyLink places it, only in empty air. It has no box (nobody can touch it, it hurts
                     nobody), isn't Minecraft's fire, never spreads, and drops nothing.
  Fire Hose, Fire Extinguisher     items (press use).
  galaxysmp:hose_water, galaxysmp:hose_foam     particles.

House style (project notes): one clear shape, two or three colours, at most one small detail a side.

Usage: python3 draw_fire.py [--preview out.png]
"""
import json
import math
import os
import sys

from PIL import Image

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, CLEAR, Cube, hx, speckle_tile

RP, BP = S.RP, S.BP

MAT.update({
    "firered": speckle_tile(["#c4352f", "#b9302a", "#cd3e37", "#ac2a25"], "firered"),
    "firesteel": speckle_tile(["#9aa1a8", "#949ba2", "#a1a8af", "#8c939a"], "firesteel"),
    "firedark": speckle_tile(["#2a2c30", "#26282c", "#2f3136", "#222428"], "firedark"),
})
BEVEL.update({"firered"})


# ---------------------------------------------------------------- decals
def white_band(face):
    face.rect(0, 2, face.w - 1, 3, "#eceef0")


def locker_front(face):
    """Two doors, each with a small handle, and vents on top."""
    m = face.w // 2
    face.rect(m, 1, m, face.h - 2, "#8f241f")
    face.rect(m - 3, 8, m - 3, 10, "#eceef0")
    face.rect(m + 3, 8, m + 3, 10, "#eceef0")


def alarm_front(face):
    """A white pull handle on the red box."""
    face.rect(2, face.h - 4, face.w - 3, face.h - 3, "#eceef0")


# ---------------------------------------------------------------- the blocks (the front is -z)
def fire_desk():
    return [
        Cube([-8, 0, -6], [16, 1, 13], "firedark", hide=("down",)),
        Cube([-8, 1, -7], [16, 12, 15], "firered", decal={"north": white_band}, hide=("down",)),
        Cube([-8, 13, -8], [16, 1, 16], "quartz"),
        Cube([2, 14, -1], [4, 1, 4], "firedark", hide=("down",)),          # the desk bell
        Cube([3, 15, 0], [2, 1, 2], "gold", hide=("down",)),
    ]


def gear_locker():
    return [
        Cube([-7, 0, -3], [14, 1, 10], "firedark", hide=("down",)),
        Cube([-8, 1, -4], [16, 15, 12], "firered", decal={"north": locker_front}, hide=("down",)),
    ]


def fire_hydrant():
    return [
        Cube([-4, 0, -4], [8, 2, 8], "firedark", hide=("down",)),
        Cube([-3, 2, -3], [6, 9, 6], "firered", hide=("down",)),
        Cube([-4, 11, -4], [8, 1, 8], "firered"),
        Cube([-2, 12, -2], [4, 2, 4], "firered", hide=("down",)),
        Cube([-5, 6, -2], [2, 4, 4], "firesteel", hide=("east",)), Cube([3, 6, -2], [2, 4, 4], "firesteel", hide=("west",)),   # the caps
        Cube([-2, 6, -5], [4, 4, 2], "firesteel", hide=("south",)),
    ]


def fire_alarm():
    return [Cube([-4, 4, 5], [8, 9, 3], "firered", decal={"north": alarm_front}, hide=("south",))]


BLOCKS = {
    "fire_desk": dict(name="Fire Desk", parts={"": fire_desk()}, box=([-8, 0, -8], [16, 16, 16]), light=2, sound="stone", hardness=2.0, map="#c4352f"),
    "gear_locker": dict(name="Gear Locker", parts={"": gear_locker()}, box=([-8, 0, -4], [16, 16, 12]), light=0, sound="metal", hardness=2.0, map="#c4352f"),
    "fire_hydrant": dict(name="Fire Hydrant", parts={"": fire_hydrant()}, box=([-5, 0, -5], [10, 14, 10]), light=0, sound="metal", hardness=2.0, map="#c4352f"),
    "fire_alarm": dict(name="Fire Alarm", parts={"": fire_alarm()}, box=None, select=([-4, 4, 5], [8, 9, 3]), light=0, sound="metal", hardness=0.5,
                       map="#c4352f", recipe=(["IDI", "RBR"], {"I": "minecraft:iron_ingot", "D": "minecraft:red_dye", "R": "minecraft:redstone",
                                                             "B": "minecraft:stone_button"}, 1)),
}


# ---------------------------------------------------------------- the flames: two crossed pictures, eight frames
FRAMES = 8


def flame_frame(n):
    """One 16 x 16 frame: three tongues of flame that sway, in three flat colours (orange, yellow, a pale heart)."""
    im = Image.new("RGBA", (16, 16), CLEAR)
    t = 2 * math.pi * n / FRAMES
    tongues = [(3.5, 3.0, 8 + 1.6 * math.sin(t)), (8.0, 4.0, 13 + 1.8 * math.sin(t + 2.1)), (12.5, 3.0, 9 + 1.6 * math.sin(t + 4.2))]
    for colour, k in (("#e2611f", 1.0), ("#f6a52b", 0.66), ("#ffe27a", 0.34)):
        for cx, half, high in tongues:
            top = high * (0.35 + 0.65 * k)
            for y in range(16):
                up = 15 - y
                if up >= top:
                    continue
                f = up / top
                lean = math.sin(t + f * 3 + cx) * 1.1 * f
                w = half * k * (1 - f ** 1.7)
                for x in range(16):
                    if abs(x + 0.5 - cx - lean) <= w:
                        im.putpixel((x, y), hx(colour))
    return im


def flames_files():
    sheet = Image.new("RGBA", (16, 16 * FRAMES), CLEAR)
    for n in range(FRAMES):
        sheet.paste(flame_frame(n), (0, 16 * n))
    sheet.save(os.path.join(RP, "textures", "blocks", "galaxysmp_flames.png"))
    plane = lambda turn: {"origin": [-8, 0, 0], "size": [16, 16, 0], "pivot": [0, 0, 0], "rotation": [0, turn, 0],
                          "uv": {"north": {"uv": [0, 0], "uv_size": [16, 16]}}}
    geo = {"format_version": "1.12.0", "minecraft:geometry": [{
        "description": {"identifier": "geometry.galaxysmp_flames", "texture_width": 16, "texture_height": 16,
                        "visible_bounds_width": 2, "visible_bounds_height": 2, "visible_bounds_offset": [0, 0.5, 0]},
        "bones": [{"name": "root", "pivot": [0, 0, 0], "cubes": [plane(45), plane(-45)]}]}]}
    write(os.path.join(RP, "models", "blocks", "galaxysmp_flames.geo.json"), geo)
    write(os.path.join(RP, "textures", "flipbook_textures.json"),
          [{"flipbook_texture": "textures/blocks/galaxysmp_flames", "atlas_tile": "galaxysmp_flames", "ticks_per_frame": 3}])
    write(os.path.join(BP, "blocks", "flames.json"), {"format_version": "1.21.40", "minecraft:block": {
        "description": {"identifier": "galaxysmp:flames", "menu_category": {"category": "none", "is_hidden_in_commands": False}},
        "components": {
            "minecraft:display_name": "Flames",
            "minecraft:geometry": "geometry.galaxysmp_flames",
            "minecraft:material_instances": {"*": {"texture": "galaxysmp_flames", "render_method": "alpha_test", "face_dimming": False,
                                                   "ambient_occlusion": False}},
            "minecraft:collision_box": False,
            "minecraft:selection_box": False,
            "minecraft:light_emission": 13,
            "minecraft:light_dampening": 0,
            "minecraft:replaceable": {},
            "minecraft:loot": "loot_tables/blocks/nothing.json",
            "minecraft:destructible_by_explosion": {"explosion_resistance": 0},
            "minecraft:map_color": "#e2611f"}}})
    write(os.path.join(BP, "loot_tables", "blocks", "nothing.json"), {"pools": []})


# ---------------------------------------------------------------- items
def outline(im, colour="#26110f"):
    """A dark one-pixel outline, like Minecraft's own item icons."""
    out = im.copy()
    for y in range(16):
        for x in range(16):
            if im.getpixel((x, y))[3]:
                continue
            if any(0 <= x + a < 16 and 0 <= y + b < 16 and im.getpixel((x + a, y + b))[3] for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                out.putpixel((x, y), hx(colour))
    return out


def rect(im, x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            im.putpixel((x, y), hx(c))


def hose_icon():
    """A coiled yellow hose with a steel nozzle."""
    im = Image.new("RGBA", (16, 16), CLEAR)
    for y in range(16):
        for x in range(16):
            d = math.hypot(x - 6.5, y - 8.5)
            if 2.2 <= d <= 5.4:
                im.putpixel((x, y), hx("#e8b52e" if d <= 4.4 else "#c8951f"))
    rect(im, 6, 3, 10, 4, "#e8b52e")
    rect(im, 11, 2, 12, 5, "#c4352f")
    rect(im, 13, 3, 14, 4, "#c9cdd3")
    return outline(im, "#3b2a0c")


def extinguisher_icon():
    im = Image.new("RGBA", (16, 16), CLEAR)
    rect(im, 5, 5, 10, 14, "#c4352f")
    rect(im, 5, 6, 5, 13, "#dc5650")
    rect(im, 10, 5, 10, 14, "#a12a25")
    rect(im, 6, 9, 9, 11, "#eceef0")          # the label
    rect(im, 7, 3, 8, 4, "#9aa1a8")           # the valve
    rect(im, 6, 2, 10, 2, "#4b4f55")          # the handle
    rect(im, 11, 3, 12, 3, "#4b4f55")
    rect(im, 12, 4, 12, 8, "#4b4f55")         # the hose
    return outline(im)


ITEMS = {"fire_hose": ("Fire Hose", hose_icon, 1, 0.2), "fire_extinguisher": ("Fire Extinguisher", extinguisher_icon, 16, 0.6)}


def item_json(key, name, stack, wait):
    return {"format_version": "1.21.40", "minecraft:item": {
        "description": {"identifier": f"galaxysmp:{key}", "menu_category": {"category": "items"}},
        "components": {"minecraft:icon": {"textures": {"default": f"galaxysmp_{key}"}},
                       "minecraft:display_name": {"value": name},
                       "minecraft:max_stack_size": stack,
                       "minecraft:use_modifiers": {"use_duration": 0.05},
                       "minecraft:cooldown": {"category": f"galaxysmp_{key}", "duration": wait}}}}


# ---------------------------------------------------------------- particles
def particle(name, count, spread, size, life, gravity, tint):
    return {"format_version": "1.10.0", "particle_effect": {
        "description": {"identifier": f"galaxysmp:{name}",
                        "basic_render_parameters": {"material": "particles_blend", "texture": "textures/particle/galaxysmp_drop"}},
        "components": {
            "minecraft:emitter_rate_instant": {"num_particles": count},
            "minecraft:emitter_lifetime_once": {"active_time": 0.05},
            "minecraft:emitter_shape_sphere": {"radius": spread, "direction": "outwards"},
            "minecraft:particle_lifetime_expression": {"max_lifetime": life},
            "minecraft:particle_initial_speed": 0.6,
            "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, gravity, 0]},
            "minecraft:particle_appearance_billboard": {"size": [size, size], "facing_camera_mode": "lookat_xyz",
                                                        "uv": {"texture_width": 8, "texture_height": 8, "uv": [0, 0], "uv_size": [8, 8]}},
            "minecraft:particle_appearance_tinting": {"color": tint}}}}


def particle_files():
    im = Image.new("RGBA", (8, 8), CLEAR)
    for y in range(8):
        for x in range(8):
            if math.hypot(x - 3.5, y - 3.5) <= 3.6:
                im.putpixel((x, y), (255, 255, 255, 255))
    im.save(os.path.join(RP, "textures", "particle", "galaxysmp_drop.png"))
    write(os.path.join(RP, "particles", "hose_water.json"), particle("hose_water", 5, 0.18, 0.07, 0.35, -6, [0.55, 0.78, 1.0, 0.85]))
    write(os.path.join(RP, "particles", "hose_foam.json"), particle("hose_foam", 8, 0.45, 0.16, 0.9, -0.4, [0.96, 0.97, 1.0, 0.8]))


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=1)


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    terrain, blocks_rp, lines, shown = {}, {}, [], []
    for key, spec in BLOCKS.items():
        img, geos = S.build(key, spec)
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        write(os.path.join(RP, "models", "blocks", f"galaxysmp_{key}.geo.json"), geos[""])
        write(os.path.join(BP, "blocks", f"{key}.json"), S.block_json(key, spec))
        if spec.get("recipe"):
            write(os.path.join(BP, "recipes", f"{key}.json"), S.recipe_json(key, spec))
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        blocks_rp[f"galaxysmp:{key}"] = {"sound": spec["sound"]}
        lines.append(f"tile.galaxysmp:{key}.name={spec['name']}")
        shown.append((spec["name"], S.faces_for_preview(spec, "", img, geos[""])))
    flames_files()
    particle_files()
    terrain["galaxysmp_flames"] = {"textures": "textures/blocks/galaxysmp_flames"}
    blocks_rp["galaxysmp:flames"] = {"sound": "cloth"}
    lines.append("tile.galaxysmp:flames.name=Flames")
    icons = {}
    for key, (name, draw, stack, wait) in ITEMS.items():
        draw().save(os.path.join(RP, "textures", "items", f"galaxysmp_{key}.png"))
        write(os.path.join(BP, "items", f"{key}.json"), item_json(key, name, stack, wait))
        icons[f"galaxysmp_{key}"] = {"textures": f"textures/items/galaxysmp_{key}"}
        lines.append(f"item.galaxysmp:{key}.name={name}")
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "textures", "item_texture.json"), "texture_data", icons)
    S.merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    mine = {x.split("=")[0] for x in lines}
    lang = [x for x in open(lang_path, encoding="utf-8").read().splitlines() if x.split("=")[0] not in mine] + lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        S.preview(shown, prev_path, scale=14)
        extra = Image.new("RGB", (16 * 12 * 6, 16 * 12), (198, 214, 226))
        for i, im in enumerate([flame_frame(0), flame_frame(2), flame_frame(4), flame_frame(6), hose_icon(), extinguisher_icon()]):
            big = im.resize((192, 192), Image.NEAREST)
            extra.paste(big, (192 * i, 0), big)
        extra.save(prev_path.replace(".png", "-items.png"))
    print("wrote", len(BLOCKS) + 1, "fire department blocks and", len(ITEMS), "items")


if __name__ == "__main__":
    main()
