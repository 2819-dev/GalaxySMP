"""Draws the New York style street signs and writes every file they need in both packs.

What a player holds is the block galaxysmp:street_sign (a pole with two small blank green blades). It has no recipe. Once a
name is typed, GalaxyLink (streets.py) puts up poles (galaxysmp:street_pole) and one galaxysmp:street_blade entity per
street name on top.

How a blade shows any name: the entity has one number per letter (galaxysmp:c0 ... c17, 0 = nothing) and one for the raised
ending (galaxysmp:sfx: ST, AVE, ...). Every letter is a small see-through picture, drawn from Overpass (an open font made
after the Highway Gothic lettering of real road signs). The model works out by itself (Molang, pre_animation) how wide each
letter is, where it goes and how long the green blade has to be; a very long name is squeezed to fit. Both sides read the
right way round.

GLYPHS and ENDINGS must stay the same as in streets.py (tests/test_streets.py checks it).

Usage: python3 draw_street_signs.py [--preview out.png]
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile

RP, BP = S.RP, S.BP
HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, "fonts", "overpass-bold.ttf")
GREEN, WHITE = "#006a4d", "#f4f7f5"

SLOTS = 18                     # letters on one blade
CAP = 4.3                      # height of a letter, in model units (16 = one block)
RAISED = 2.7                   # height of the raised ending
HIGH = 7                       # height of a blade
ROOM = 40                      # the longest the text can be before it is squeezed
SHORTEST = 18                  # the shortest blade
BASE = 1.35                    # from the bottom of the blade to the foot of the letters
CELL, DPI = 7, 16              # a letter's picture covers 7 x 7 units, 16 pixels each
SFX_W, SFX_H = 12, 4
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'-.& "
ENDINGS = ["ST", "AVE", "RD", "WAY", "CT", "LN", "DR", "BLVD", "PL", "SQ", "TER", "CIR", "PKWY", "HWY", "PLZ", "ALY", "ROW", "LOOP", "TRL", "PATH"]


def font_for(cap):
    """The font at the size where a capital letter is `cap` units high."""
    probe = ImageFont.truetype(FONT, 1000)
    x0, y0, x1, y1 = probe.getbbox("H")
    return ImageFont.truetype(FONT, cap * DPI * 1000 / (y1 - y0))


def step(font, text, gap):
    """How far the next letter starts after this one, in units."""
    if text == " ":
        return 1.7
    x0, _, x1, _ = font.getbbox(text)
    return (x1 - x0) / DPI + gap


def picture(font, text, w, h):
    """White letters on nothing, their left edge at x 0 and their feet at the bottom of the picture."""
    big = Image.new("L", (w * DPI, h * DPI), 0)
    x0, _, _, _ = font.getbbox(text)
    feet = font.getbbox("H")[3]
    ImageDraw.Draw(big).text((-x0, h * DPI - 1 * DPI - feet), text, font=font, fill=255)     # one unit of room below (Q, &)
    img = Image.new("RGBA", big.size, tuple(int(WHITE[i:i + 2], 16) for i in (1, 3, 5)) + (0,))
    img.putalpha(big.point(lambda v: 255 if v >= 118 else 0))      # the game cuts letters out: every pixel is there or not
    return img


def steps(widths, var):
    """Molang for "how wide is number `var`" when the numbers are sorted by width: a few thresholds."""
    out, rest = [], sorted(set(widths))
    text = f"{rest[-1]:g}"
    for w in reversed(rest[:-1]):
        last = max(i for i, v in enumerate(widths) if v <= w) + 1       # numbers start at 1
        text = f"({var} <= {last} ? {w:g} : {text})"
    return text


def grouped(items, width_of, tol):
    """[(item, width)] narrowest first, widths rounded up to steps of `tol`."""
    rows = sorted(((c, width_of(c)) for c in items), key=lambda r: (r[1], r[0]))
    return [(c, round(-(-w // tol) * tol, 2)) for c, w in rows]


F_CAP, F_SFX = font_for(CAP), font_for(RAISED)
GLYPH_ROWS = grouped(LETTERS, lambda c: step(F_CAP, c, 0.55), 0.2)
GLYPHS = "".join(c for c, _ in GLYPH_ROWS)                 # number of a letter = its place here + 1
SFX_ROWS = grouped(ENDINGS, lambda t: step(F_SFX, t, 0.0), 0.3)
SFX = [t for t, _ in SFX_ROWS]


# ---------------------------------------------------------------- the blade (entity)
def rect(face, x, y, w, h, z, uv, uv_size):
    """A flat picture on the front (north, seen from -z: +x is to the right) or the back of the blade."""
    return {"origin": [x, y, z], "size": [w, h, 0], "uv": {face: {"uv": uv, "uv_size": uv_size}}}


def geometry():
    half = 0.4
    bones = [{"name": "root", "pivot": [0, 0, 0]}]
    solid = lambda x: {f: {"uv": [x, 0], "uv_size": [1, 1]} for f in ("north", "south", "east", "west", "up", "down")}
    bones.append({"name": "blade", "parent": "root", "pivot": [0, 0, 0], "cubes": [
        {"origin": [-8, 0, -half], "size": [16, HIGH, 2 * half], "uv": solid(0)},
        *[{"origin": [-8, y, -half - 0.03], "size": [16, 0.3, 2 * half + 0.06], "uv": solid(2)} for y in (0.35, HIGH - 0.65)]]})
    bones.append({"name": "clamp", "parent": "root", "pivot": [0, 0, 0], "cubes": [{"origin": [-1, -0.6, -1], "size": [2, 0.9, 2], "uv": solid(4)}]})
    # the white line at both ends, and the green just outside it (the blade is scaled, these are only moved)
    for name, s in (("end_a", 1), ("end_b", -1)):
        bones.append({"name": name, "parent": "root", "pivot": [0, 0, 0],
                      "cubes": [{"origin": [0.35 if s > 0 else -0.65, 0.35, -half - 0.03], "size": [0.3, HIGH - 0.7, 2 * half + 0.06], "uv": solid(2)}]})
    front, back = -half - 0.05, half + 0.05
    foot = BASE - 1                                      # the pictures have one unit of room under the letters
    for i in range(SLOTS):
        bones.append({"name": f"f{i}", "parent": "root", "pivot": [0, 0, 0], "cubes": [rect("north", 0, foot, CELL, CELL, front, [0, 0], [16, 16])]})
        bones.append({"name": f"b{i}", "parent": "root", "pivot": [0, 0, 0], "cubes": [rect("south", -CELL, foot, CELL, CELL, back, [0, 0], [16, 16])]})
    up = BASE + CAP - RAISED - 1
    bones.append({"name": "fs", "parent": "root", "pivot": [0, 0, 0], "cubes": [rect("north", 0, up, SFX_W, SFX_H, front, [0, 0], [16, 16])]})
    bones.append({"name": "bs", "parent": "root", "pivot": [0, 0, 0], "cubes": [rect("south", -SFX_W, up, SFX_W, SFX_H, back, [0, 0], [16, 16])]})
    return {"format_version": "1.12.0", "minecraft:geometry": [{"description": {
        "identifier": "geometry.galaxysmp_street_blade", "texture_width": 16, "texture_height": 16,
        "visible_bounds_width": 5, "visible_bounds_height": 2, "visible_bounds_offset": [0, 0.5, 0]}, "bones": bones}]}


def molang():
    """Where everything goes, worked out each frame from the numbers (a few dozen additions)."""
    lines = ["v.x0 = 0;"]
    for i in range(SLOTS):
        lines.append(f"v.c = q.property('galaxysmp:c{i}');")
        lines.append(f"v.x{i + 1} = v.x{i} + (v.c <= 0 ? 0 : {steps([w for _, w in GLYPH_ROWS], 'v.c')});")
    lines.append("v.c = q.property('galaxysmp:sfx');")
    lines.append(f"v.t = v.x{SLOTS} + (v.c <= 0 ? -0.55 : 0.7 + {steps([w for _, w in SFX_ROWS], 'v.c')});")
    lines.append(f"v.s = v.t > {ROOM} ? {ROOM} / v.t : 1;")
    lines.append("v.h = v.t * v.s / 2;")
    lines.append(f"v.l = math.max(v.h + 1.7, {SHORTEST / 2});")
    return lines


def animation():
    bones = {"blade": {"scale": ["v.l / 8", 1, 1]}, "end_a": {"position": ["-v.l", 0, 0]}, "end_b": {"position": ["v.l", 0, 0]}}
    for i in range(SLOTS):
        bones[f"f{i}"] = {"position": [f"v.x{i} * v.s - v.h", 0, 0], "scale": ["v.s", 1, 1]}
        bones[f"b{i}"] = {"position": [f"v.h - v.x{i} * v.s", 0, 0], "scale": ["v.s", 1, 1]}
    bones["fs"] = {"position": [f"(v.x{SLOTS} + 0.7) * v.s - v.h", 0, 0], "scale": ["v.s", 1, 1]}
    bones["bs"] = {"position": [f"v.h - (v.x{SLOTS} + 0.7) * v.s", 0, 0], "scale": ["v.s", 1, 1]}
    return {"format_version": "1.8.0", "animations": {"animation.galaxysmp_street_blade.layout": {"loop": True, "bones": bones}}}


def controllers():
    base = {"geometry": "Geometry.default", "materials": [{"*": "Material.default"}], "ignore_lighting": True}
    out = {"controller.render.galaxysmp_street_blade": {**base, "textures": ["Texture.blade"], "part_visibility": [
        {"*": False}, {"blade": True}, {"clamp": True}, {"end_a": True}, {"end_b": True}]}}
    glyphs = [f"Texture.g{i + 1}" for i in range(len(GLYPHS))]
    for i in range(SLOTS):
        out[f"controller.render.galaxysmp_street_c{i}"] = {**base, "arrays": {"textures": {"Array.glyphs": glyphs}},
            "textures": [f"Array.glyphs[math.max(q.property('galaxysmp:c{i}') - 1, 0)]"], "part_visibility": [{"*": False}, {f"f{i}": True}, {f"b{i}": True}]}
    out["controller.render.galaxysmp_street_sfx"] = {**base, "arrays": {"textures": {"Array.sfx": [f"Texture.s{i + 1}" for i in range(len(SFX))]}},
        "textures": ["Array.sfx[math.max(q.property('galaxysmp:sfx') - 1, 0)]"], "part_visibility": [{"*": False}, {"fs": True}, {"bs": True}]}
    return {"format_version": "1.8.0", "render_controllers": out}


def client_entity():
    folder = "textures/entity/street"
    tex = {"blade": f"{folder}/blade", **{f"g{i + 1}": f"{folder}/g{i + 1}" for i in range(len(GLYPHS))}, **{f"s{i + 1}": f"{folder}/s{i + 1}" for i in range(len(SFX))}}
    return {"format_version": "1.10.0", "minecraft:client_entity": {"description": {
        "identifier": "galaxysmp:street_blade", "materials": {"default": "entity_alphatest"}, "textures": tex,
        "geometry": {"default": "geometry.galaxysmp_street_blade"}, "animations": {"layout": "animation.galaxysmp_street_blade.layout"},
        "scripts": {"pre_animation": molang(), "animate": ["layout"]},
        "render_controllers": ["controller.render.galaxysmp_street_blade",
                               *[{f"controller.render.galaxysmp_street_c{i}": f"q.property('galaxysmp:c{i}') > 0"} for i in range(SLOTS)],
                               {"controller.render.galaxysmp_street_sfx": "q.property('galaxysmp:sfx') > 0"}]}}}


def server_entity():
    prop = lambda n: {"type": "int", "range": [0, n], "default": 0, "client_sync": True}
    events = {f"galaxysmp:c{i}_{n}": {"set_property": {f"galaxysmp:c{i}": n}} for i in range(SLOTS) for n in range(1, len(GLYPHS) + 1)}
    events.update({f"galaxysmp:sfx_{n}": {"set_property": {"galaxysmp:sfx": n}} for n in range(1, len(SFX) + 1)})
    old = json.load(open(os.path.join(BP, "entities", "portal_screen.json")))["minecraft:entity"]      # the same kind of "just a picture" entity
    comps = {**old["components"], "minecraft:type_family": {"family": ["inanimate", "galaxysmp_street"]}}
    return {"format_version": "1.21.40", "minecraft:entity": {
        "description": {"identifier": "galaxysmp:street_blade", "is_spawnable": False, "is_summonable": True, "is_experimental": False,
                        "properties": {**{f"galaxysmp:c{i}": prop(len(GLYPHS)) for i in range(SLOTS)}, "galaxysmp:sfx": prop(len(SFX))}},
        "component_groups": {}, "components": comps, "events": {**events, "minecraft:entity_spawned": {}}}}


# ---------------------------------------------------------------- the pole and the item (blocks)
MAT.update({
    "streetpole": speckle_tile(["#8d9496", "#868d8f", "#949b9d", "#7c8385"], "streetpole", (72, 12, 10, 6)),
    "streetgreen": speckle_tile([GREEN, "#00634a", "#027050", "#005f46"], "streetgreen", (84, 8, 6, 2)),
})
BEVEL.update({"streetgreen"})


def blank(face):               # a blank blade: a white line around it and two white bars where the name goes
    for x in range(face.w):
        face.px(x, 0, WHITE); face.px(x, face.h - 1, WHITE)
    for x in range(3, face.w - 3):
        if x % 4 != 2:
            face.px(x, face.h // 2, WHITE)


POLE = Cube([-1, 0, -1], [2, 16, 2], "streetpole")
BLOCKS = {
    "street_sign": dict(name="Street Sign", parts={"": [Cube([-1, 0, -1], [2, 7, 2], "streetpole"),
                        Cube([-8, 6, -1], [16, 5, 1], "streetgreen", decal={"north": blank, "south": blank}),
                        Cube([-1, 11, -8], [1, 5, 16], "streetgreen", decal={"east": blank, "west": blank})]},
                        box=([-4, 0, -4], [8, 16, 8]), light=0, sound="metal", hardness=0.8, map=GREEN),
    "street_pole": dict(name="Street Sign Pole", parts={"": [POLE]}, box=([-2, 0, -2], [4, 16, 4]), light=0, sound="metal", hardness=0.8, map="#8d9496"),
}


def write(path, data, small=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, **({"separators": (",", ":")} if small else {"indent": 1}))


def main():
    folder = os.path.join(RP, "textures", "entity", "street")
    os.makedirs(folder, exist_ok=True)
    blade = Image.new("RGBA", (16, 16), GREEN)
    ImageDraw.Draw(blade).rectangle([2, 0, 3, 15], fill=WHITE)
    ImageDraw.Draw(blade).rectangle([4, 0, 5, 15], fill="#8d9496")
    blade.save(os.path.join(folder, "blade.png"))
    for i, c in enumerate(GLYPHS):
        picture(F_CAP, c, CELL, CELL).save(os.path.join(folder, f"g{i + 1}.png"))
    for i, t in enumerate(SFX):
        picture(F_SFX, t, SFX_W, SFX_H).save(os.path.join(folder, f"s{i + 1}.png"))
    write(os.path.join(RP, "models", "entity", "galaxysmp_street_blade.geo.json"), geometry())
    write(os.path.join(RP, "animations", "street_blade.animation.json"), animation())
    write(os.path.join(RP, "render_controllers", "street_blade.render_controllers.json"), controllers())
    write(os.path.join(RP, "entity", "street_blade.entity.json"), client_entity())
    write(os.path.join(BP, "entities", "street_blade.json"), server_entity(), small=True)

    terrain, blocks_rp, lang_lines, shown = {}, {}, ["entity.galaxysmp:street_blade.name=Street Sign"], []
    for key, spec in BLOCKS.items():
        img, geos = S.build(key, spec)
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        write(os.path.join(RP, "models", "blocks", f"galaxysmp_{key}.geo.json"), geos[""])
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        blocks_rp[f"galaxysmp:{key}"] = {"sound": spec["sound"]}
        lang_lines.append(f"tile.galaxysmp:{key}.name={spec['name']}")
        data = S.block_json(key, spec)
        comps, desc = data["minecraft:block"]["components"], data["minecraft:block"]["description"]
        comps["minecraft:loot"] = "loot_tables/blocks/street_nothing.json"     # poles come down through the sign's menu; nothing to farm
        if key == "street_pole":
            desc["menu_category"] = {"category": "none"}
        else:
            del comps["minecraft:loot"]            # one that isn't set up yet gives itself back
        with open(os.path.join(BP, "blocks", f"{key}.json"), "w") as f:
            json.dump(data, f, indent=2)
        shown.append((spec["name"], S.faces_for_preview(spec, "", img, geos[""])))
    write(os.path.join(BP, "loot_tables", "blocks", "street_nothing.json"), {"pools": []})
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)] + lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    print("GLYPHS =", json.dumps(GLYPHS))
    print("SFX =", json.dumps(SFX))
    if "--preview" in sys.argv:
        S.preview(shown, sys.argv[sys.argv.index("--preview") + 1], scale=14)


if __name__ == "__main__":
    main()
