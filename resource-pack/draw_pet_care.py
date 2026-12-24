"""Draws the Pet Supplies (Dec 2026) and writes every file they need in both packs. What they do: GalaxyLink petcare.py.

Items (16 x 16 icons, the same style as the pet treats in draw_pet_items.py):
  Pet Food     a paper bag of kibble with a bone on its label
  Pet Shampoo  a blue bottle with bubbles
  Toy Ball     a red and white ball
Blocks (same texture rules as the Shop and Home Furniture, draw_shop_furniture.py: one texel per model unit):
  Pet Bed      (galaxysmp:pet_cushion) a round navy cushion bed with a soft cream middle
  Food Bowl    (galaxysmp:pet_bowl) a steel bowl; the "galaxysmp:servings" state (0-4) shows how much kibble is in it

None of them has a crafting recipe: factories make them (Galaxy Business), stores sell them and the Shop has them under Pet Supplies.

Usage: python3 draw_pet_care.py [--preview out.png]
"""
import json
import os
import sys

from PIL import Image

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile

RP, BP = S.RP, S.BP
BOWL_MAX = 4

# ---------------------------------------------------------------- items
ITEMS = {"pet_food": "Pet Food", "pet_shampoo": "Pet Shampoo", "pet_ball": "Toy Ball"}
ICONS = {
    "pet_food": ({"o": "#3a2a1c", "b": "#c99a5b", "B": "#a87b42", "d": "#86602f", "l": "#f3ead6", "p": "#2457eb", "k": "#7a4a22"}, [
        "................",
        "....oooooooo....",
        "....obBbBbBo....",
        "....oooooooo....",
        "...obbbbbbbBo...",
        "...obllllllBo...",
        "...obllllllBo...",
        "...obpllllpBo...",
        "...obppppppBo...",
        "...obpllllpBo...",
        "...obllllllBo...",
        "...obbbbbbbBo...",
        "...obkbbkbbdo...",
        "...obbbbbbbdo...",
        "...oooooooooo...",
        "................"]),
    "pet_shampoo": ({"o": "#16224a", "c": "#f3f6fa", "C": "#c9d1dc", "b": "#4f8ff7", "B": "#2457eb", "D": "#1a3fae",
                     "w": "#bfe0ff", "s": "#ffffff", "l": "#eaf3ff"}, [
        "......s.........",
        "....s...s.......",
        ".......oooo.....",
        "......occCo.....",
        "......oooooo....",
        ".....obbbbBo....",
        "....obwbbbBDo...",
        "....obwlllBDo...",
        "....obwlBlBDo...",
        "....obwlllBDo...",
        "....obwbbbBDo...",
        "....obbbbbBDo...",
        "....obbbbBBDo...",
        "....oBBBBBDDo...",
        ".....oooooooo...",
        "................"]),
    "pet_ball": ({"o": "#3a1018", "r": "#e2413a", "R": "#b52a26", "d": "#861c1c", "w": "#f6f4ef", "W": "#d8d3c8", "h": "#ff9b8f"}, [
        "................",
        "................",
        ".....oooooo.....",
        "....ohrrrrRo....",
        "...ohrrrrrrRo...",
        "..orrrrrrrrRdo..",
        "..owwwwwwwwwWo..",
        "..owwwwwwwwwWo..",
        "..orrrrrrrrRdo..",
        "..orrrrrrrRRdo..",
        "...orrrrrRRdo...",
        "....oRRRRddo....",
        ".....oooooo.....",
        "................",
        "................",
        "................"]),
}


def icon(key):
    pal, rows = ICONS[key]
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for y, row in enumerate(rows):
        row = (row + "................")[:16]
        for x, ch in enumerate(row):
            if ch != "." and ch in pal:
                im.putpixel((x, y), S.hx(pal[ch]))
    return im


def item_json(key):
    comps = {"minecraft:icon": {"textures": {"default": f"galaxysmp_{key}"}},
             "minecraft:display_name": {"value": ITEMS[key]},
             "minecraft:max_stack_size": 1 if key == "pet_ball" else 64,
             "minecraft:tags": {"tags": ["galaxysmp:pet_supply"]}}
    return {"format_version": "1.21.40", "minecraft:item": {
        "description": {"identifier": f"galaxysmp:{key}", "menu_category": {"category": "items"}}, "components": comps}}


# ---------------------------------------------------------------- blocks
MAT.update({
    "bedfabric": speckle_tile(["#2b3f63", "#27395a", "#30466d", "#223352"], "bedfabric", (66, 14, 12, 8)),   # navy
    "bedpad": speckle_tile(["#efe6d2", "#e8dec8", "#f5eddc", "#e0d5bd"], "bedpad", (70, 14, 10, 6)),         # cream
    "bowl": speckle_tile(["#b9bec5", "#b0b5bc", "#c4c9cf", "#a6abb2"], "bowl", (80, 9, 7, 4)),
    "bowl_in": speckle_tile(["#8f949b", "#888d94", "#979ca3"], "bowl_in"),
    "kibble": speckle_tile(["#9a6633", "#83552a", "#ad773e", "#6e4622"], "kibble", (40, 25, 20, 15)),
})
BEVEL.update({"bedfabric", "bedpad", "bowl"})


def trim_top(face):             # a blue piping along the rim's top
    for x in range(face.w):
        face.px(x, 0, "#2457eb")


def cushion():
    """A round bed: four rim pieces with the corners cut, and the soft middle a little lower."""
    return [
        Cube([-7, 0, -7], [14, 1, 14], "bedfabric", hide=("down",)),                      # the bottom
        Cube([-6, 1, -7], [12, 4, 2], "bedfabric", decal={"up": trim_top}),              # front rim
        Cube([-6, 1, 5], [12, 5, 2], "bedfabric", decal={"up": trim_top}),               # back rim (a little higher)
        Cube([-7, 1, -6], [2, 4, 12], "bedfabric", decal={"up": trim_top}),              # sides
        Cube([5, 1, -6], [2, 4, 12], "bedfabric", decal={"up": trim_top}),
        Cube([-5, 1, -5], [10, 2, 10], "bedpad", hide=("down",)),                         # the soft middle
    ]


def bowl(n):
    cubes = [
        Cube([-4, 0, -4], [8, 1, 8], "bowl", hide=("down",)),
        Cube([-4, 1, -4], [8, 2, 1], "bowl"),
        Cube([-4, 1, 3], [8, 2, 1], "bowl"),
        Cube([-4, 1, -3], [1, 2, 6], "bowl", hide=("north", "south")),
        Cube([3, 1, -3], [1, 2, 6], "bowl", hide=("north", "south")),
    ]
    if n:
        h = 1 if n <= 2 else 2
        cubes.append(Cube([-3, 1, -3], [6, h, 6], "kibble", hide=("down", "north", "south", "east", "west") if h == 2 else ("down",)))
        if n == BOWL_MAX:
            cubes.append(Cube([-1, 3, -1], [2, 1, 2], "kibble", hide=("down",)))          # a little heap on top
    else:
        cubes.append(Cube([-3, 1, -3], [6, 0, 6], "bowl_in", bevel=False, hide=("down", "north", "south", "east", "west")))
    return cubes


BLOCKS = {
    "pet_cushion": dict(name="Pet Bed", parts={"": cushion()}, box=([-7, 0, -7], [14, 6, 14]), light=0, sound="cloth",
                        hardness=0.5, map="#2b3f63"),
    "pet_bowl": dict(name="Food Bowl", parts={str(n): bowl(n) for n in range(BOWL_MAX + 1)}, box=([-4, 0, -4], [8, 3, 8]),
                     light=0, sound="metal", hardness=0.4, map="#b9bec5"),
}


def bowl_json(spec):
    block = S.block_json("pet_bowl", spec)
    b = block["minecraft:block"]
    b["description"]["states"] = {"galaxysmp:servings": list(range(BOWL_MAX + 1))}
    b["components"]["minecraft:geometry"] = "geometry.galaxysmp_pet_bowl_0"
    b["permutations"] += [{"condition": f"q.block_state('galaxysmp:servings') == {n}",
                           "components": {"minecraft:geometry": f"geometry.galaxysmp_pet_bowl_{n}"}} for n in range(1, BOWL_MAX + 1)]
    return block


def dump(path, data):
    with open(path, "w") as f:
        json.dump(data, f, indent=2)


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    textures, terrain, blocks_rp, lang_lines, shown = {}, {}, {}, [], []
    for key, name in ITEMS.items():
        icon(key).save(os.path.join(RP, "textures", "items", f"galaxysmp_{key}.png"))
        textures[f"galaxysmp_{key}"] = {"textures": f"textures/items/galaxysmp_{key}"}
        dump(os.path.join(BP, "items", f"{key}.json"), item_json(key))
        lang_lines.append(f"item.galaxysmp:{key}.name={name}")
    for key, spec in BLOCKS.items():
        img, geos = S.build(key, spec)
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        for part, geo in geos.items():
            dump(os.path.join(RP, "models", "blocks", f"galaxysmp_{key}" + (f"_{part}" if part else "") + ".geo.json"), geo)
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        blocks_rp[f"galaxysmp:{key}"] = {"sound": spec["sound"]}
        lang_lines.append(f"tile.galaxysmp:{key}.name={spec['name']}")
        dump(os.path.join(BP, "blocks", f"{key}.json"), bowl_json(spec) if key == "pet_bowl" else S.block_json(key, spec))
        for part in spec["parts"]:
            shown.append((spec["name"] + (f" ({part})" if part else ""), S.faces_for_preview(spec, part, img, geos[part])))
    S.merge_json(os.path.join(RP, "textures", "item_texture.json"), "texture_data", textures)
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)] + lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        S.preview(shown, prev_path, scale=12)
        sheet = Image.new("RGBA", (16 * 3 * 8 + 16, 16 * 8), (30, 36, 52, 255))
        for i, key in enumerate(ITEMS):
            sheet.alpha_composite(icon(key).resize((128, 128), Image.NEAREST), (i * 136, 0))
        sheet.save(prev_path.replace(".png", "_items.png"))
    print("wrote", len(ITEMS), "pet supply items and", len(BLOCKS), "blocks")


if __name__ == "__main__":
    main()
