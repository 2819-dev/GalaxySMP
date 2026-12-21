"""Groceries: the ingredients dishes are cooked from, canned and bottled drinks, and the Pizza Tray.

Ingredients  flour, dough, cheese... They have no crafting recipe: factories make them (public/js/industry-math.js) and stores
             sell them. The dishes themselves (draw_restaurant.py) are cooked from them at the Cooking Stove.
Drinks       Crafty Cola and friends. No recipe either: factories and stores only.
Pizza Tray   a round steel tray block (crafted from iron nuggets) that holds up to 8 slices of one kind of pizza. Eight make a
             whole pie. GalaxyLink (groceries.py) puts slices on it and gives them out one at a time.

Same texture rules as draw_restaurant.py: 16 x 16, one dark outline, small palettes, light from the top left.
DRINKS holds the same numbers as groceries.py (tests/test_groceries.py checks they match).

Usage: python3 draw_groceries.py [--preview out.png]
"""
import json
import math
import os
import sys

from PIL import Image

import draw_restaurant as R
import draw_shop_furniture as S
from draw_shop_furniture import MAT, Cube

RP, BP = S.RP, S.BP

INGREDIENTS = {
    "flour": "Flour", "pizza_dough": "Pizza Dough", "pizza_sauce": "Pizza Sauce", "cheese": "Cheese", "pepperoni": "Pepperoni",
    "sausage": "Sausage", "bun": "Bun", "pasta": "Pasta", "tortilla": "Tortilla",
}
# id: (name, nutrition, saturation modifier, "bottle" when it gives a glass bottle back)
DRINKS = {
    "crafty_cola": ("Crafty Cola", 2, 0.3, ""),
    "berry_soda": ("Berry Soda", 2, 0.3, ""),
    "citrus_soda": ("Citrus Soda", 2, 0.3, ""),
    "root_beer": ("Root Beer", 2, 0.4, "bottle"),
    "apple_juice": ("Apple Juice", 3, 0.4, "bottle"),
    "milkshake": ("Milkshake", 4, 0.5, ""),
}

CAN = [
    "................",
    "................",
    "....oooooooo....",
    "...oLLLLLLLlo...",
    "...ollllllllo...",
    "...owccccccCo...",
    "...owccccccCo...",
    "...owaaccaaCo...",
    "...owabaabaCo...",
    "...owaabbaaCo...",
    "...owccaaccCo...",
    "...owccccccCo...",
    "...owccccccCo...",
    "...ollllllllo...",
    "....oooooooo....",
    "................"]
BOTTLE = [
    "................",
    "......oooo......",
    "......okko......",
    "......oggo......",
    "......oggo......",
    ".....ogcCgo.....",
    "....ogccccgo....",
    "....owcccCgo....",
    "....oaaaaaao....",
    "....oabbbbao....",
    "....oabbbbao....",
    "....oaaaaaao....",
    "....owcccCgo....",
    "....ogccCCgo....",
    ".....oooooo.....",
    "................"]
METAL = {"L": "#e8ecef", "l": "#b8bdc4", "o": "#24262b"}
GLASS = {"o": "#2b2f36", "g": "#cfe4e8", "w": "#eefafc"}
ICONS = {
    "crafty_cola": ({**METAL, "c": "#4a2415", "C": "#32170c", "w": "#7a4630", "a": "#f0a02c", "b": "#fff1cf"}, CAN),
    "berry_soda": ({**METAL, "c": "#8a2f7c", "C": "#661f5c", "w": "#b85aa8", "a": "#f7a8c8", "b": "#d42a5a"}, CAN),
    "citrus_soda": ({**METAL, "c": "#4f9e3a", "C": "#38782a", "w": "#7cc562", "a": "#f8dc4a", "b": "#fff9d0"}, CAN),
    "root_beer": ({**GLASS, "k": "#c9a02c", "c": "#5a2c14", "C": "#42200e", "a": "#f0e2c0", "b": "#a8461e"}, BOTTLE),
    "apple_juice": ({**GLASS, "k": "#4f8a2f", "c": "#e8b03a", "C": "#cc9226", "a": "#f4f6f0", "b": "#d23a30"}, BOTTLE),
    "milkshake": ({"o": "#3b2a30", "s": "#e0473c", "S": "#ffffff", "w": "#ffffff", "W": "#e6dfe4", "p": "#f7a8c8", "P": "#e07aa6",
                   "l": "#fbd0e0", "r": "#d42a3a"}, [
        ".........s......",
        ".........S......",
        "......r..s......",
        ".....owwoS......",
        "....owwwwso.....",
        "...owwWwwwWo....",
        "...oWwwwWwWo....",
        "...oooooooooo...",
        "...olpppppPo....",
        "...olpppppPo....",
        "....olppppPo....",
        "....olpppPo.....",
        "....olpppPo.....",
        ".....olpPo......",
        ".....ooooo......",
        "................"]),
    "flour": ({"o": "#5a4630", "b": "#e9dcc0", "B": "#cdbd9b", "l": "#f7efdc", "w": "#ffffff", "y": "#d9a441", "Y": "#b8822c"}, [
        "................",
        "....oooooooo....",
        "...olwwwwwwBo...",
        "...oBBBBBBBBo...",
        "....olbbbbBo....",
        "...olbbbbbbBo...",
        "..olbbbyybbbBo..",
        "..olbbyyYYbbBo..",
        "..olbbbyYbbbBo..",
        "..olbyyyYYYbBo..",
        "..olbbbyYbbbBo..",
        "..olbbbyYbbbBo..",
        "..olbbbbbbbbBo..",
        "..oBBBBBBBBBBo..",
        "...oooooooooo...",
        "................"]),
    "pizza_dough": ({"o": "#7a5a34", "b": "#f0dcb0", "B": "#d8bd88", "l": "#fbf0d4"}, [
        "................",
        "................",
        "................",
        "................",
        ".....oooooo.....",
        "...oollllbboo...",
        "..ollllbbbbbbo..",
        ".olllbbbbbbbbBo.",
        ".ollbbbblbbbbBo.",
        ".olbbbbbbbbbBBo.",
        ".obbbBbbbbbBBBo.",
        "..oBBbbbbBBBBo..",
        "...ooBBBBBBoo...",
        ".....oooooo.....",
        "................",
        "................"]),
    "pizza_sauce": ({"o": "#3a1410", "k": "#d8dce0", "K": "#a8b0b8", "r": "#c8332c", "R": "#96211c", "l": "#e8635a", "w": "#f6efdc",
                     "g": "#4f8a2f"}, [
        "................",
        "....oooooooo....",
        "...okkkkkkKKo...",
        "...oKKKKKKKKo...",
        "....oooooooo....",
        "...olrrrrrrRo...",
        "..olrrrrrrrrRo..",
        "..owwwwwwwwwwo..",
        "..owwwwggwwwwo..",
        "..owwwrrrrwwwo..",
        "..owwwrrrrwwwo..",
        "..owwwwwwwwwwo..",
        "..olrrrrrrrrRo..",
        "..oRrrrrrrRRRo..",
        "...oooooooooo...",
        "................"]),
    "cheese": ({"o": "#7a4d10", "y": "#f8cc3e", "Y": "#dca526", "l": "#fde48a", "h": "#c48a18"}, [
        "................",
        "................",
        "................",
        "..........ooo...",
        ".......ooollyo..",
        "....ooollllyyo..",
        "..oollllllyyyyo.",
        ".ollllllyyyyyyo.",
        ".oyyyyyyyyyyyYo.",
        ".oyyhhyyyyyyyYo.",
        ".oyyhhyyyyhhyYo.",
        ".oyyyyyyhyhhyYo.",
        ".oYYYYYYYYYYYYo.",
        ".oooooooooooooo.",
        "................",
        "................"]),
    "pepperoni": ({"o": "#4a120e", "r": "#c0392b", "R": "#8e2a1f", "l": "#dc5a48", "w": "#f0b8a0"}, [
        "................",
        "................",
        ".....oooo.......",
        "...oollrroo.....",
        "..olrrwrrrRo....",
        "..olrrrrrrRo....",
        ".olrwrrrwrrRo...",
        ".olrrrrrroooooo.",
        ".orrrrwroolrrrRo",
        "..orrrrrolrrwrRo",
        "..oRRrrolrrrrrRo",
        "...ooRRolrwrrrRo",
        ".....ooorrrrwRRo",
        "........oRrrRRo.",
        ".........ooooo..",
        "................"]),
    "sausage": ({"o": "#4a1c10", "s": "#b0563a", "S": "#8a3e28", "l": "#d07c5a"}, [
        "................",
        "................",
        "............oo..",
        "..........oolso.",
        ".........olsssSo",
        "........olsssSo.",
        ".......olsssSo..",
        "......olsssSo...",
        ".....olsssSo....",
        "....olsssSo.....",
        "...olsssSo......",
        "..olsssSo.......",
        ".olsssSo........",
        ".osSSoo.........",
        "..ooo...........",
        "................"]),
    "bun": ({"o": "#5a3416", "b": "#d99a4a", "B": "#b97a33", "l": "#ecbc72", "w": "#fbeccb", "c": "#f0dcb0"}, [
        "................",
        "................",
        "................",
        ".....oooooo.....",
        "...oollwllboo...",
        "..ollwllllwbbo..",
        ".olllllwlbbbbBo.",
        ".olbbbbbbbbbbBo.",
        ".oBBBBBBBBBBBBo.",
        ".occcccccccccco.",
        ".oooooooooooooo.",
        ".olbbbbbbbbbbBo.",
        "..oBBBBBBBBBBo..",
        "...oooooooooo...",
        "................",
        "................"]),
    "pasta": ({"o": "#7a5a20", "y": "#f0cf6a", "Y": "#d2aa42", "l": "#fae7a4", "r": "#c8332c", "R": "#96211c"}, [
        "................",
        "...ly.lY.ly.Y...",
        "...ly.lY.lyYy...",
        "...lylylYlyYy...",
        "...lylylYlyYy...",
        "....lylylyYy....",
        "....lylylyYy....",
        "....orrrrrRo....",
        "....oRRRRRRo....",
        "....lylylyYy....",
        "....lylylyYy....",
        "...lylylYlyYy...",
        "...lylylYlyYy...",
        "...ly.lY.lyYy...",
        "...ly.lY.ly.Y...",
        "................"]),
    "tortilla": ({"o": "#8a6430", "b": "#f0d8a0", "B": "#dcbd7c", "l": "#faebc4", "s": "#c4924a"}, [
        "................",
        "................",
        ".....oooooo.....",
        "...oollllbboo...",
        "..ollsllbbbbbo..",
        "..olllbbbsbbbo..",
        ".ollbbbbbbbbbBo.",
        ".olbbsbbbbbsbBo.",
        ".olbbbbbsbbbbBo.",
        ".olbbbbbbbbbbBo.",
        "..obsbbbbbsbBo..",
        "..obbbbsbbbBBo..",
        "...ooBBBBBBoo...",
        ".....oooooo.....",
        "................",
        "................"]),
}


def icon(key):
    pal, rows = ICONS[key]
    assert len(rows) == 16, key
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for y, row in enumerate(rows):
        assert len(row) == 16, (key, y, row)
        for x, ch in enumerate(row):
            if ch != ".":
                im.putpixel((x, y), S.hx(pal[ch]))
    return im


def ingredient_json(key):
    return {"format_version": "1.21.40", "minecraft:item": {
        "description": {"identifier": f"galaxysmp:{key}", "menu_category": {"category": "items"}},
        "components": {"minecraft:icon": {"textures": {"default": f"galaxysmp_{key}"}},
                       "minecraft:display_name": {"value": INGREDIENTS[key]},
                       "minecraft:max_stack_size": 64,
                       "minecraft:tags": {"tags": ["galaxysmp:ingredient"]}}}}


def drink_json(key):
    name, food, sat, extra = DRINKS[key]
    comps = {"minecraft:icon": {"textures": {"default": f"galaxysmp_{key}"}},
             "minecraft:display_name": {"value": name},
             "minecraft:max_stack_size": 16,
             "minecraft:food": {"nutrition": food, "saturation_modifier": sat, "can_always_eat": True},
             "minecraft:use_animation": "drink",
             "minecraft:use_modifiers": {"use_duration": 1.6, "movement_modifier": 0.35},
             "minecraft:tags": {"tags": ["galaxysmp:drink"]}}
    if extra == "bottle":
        comps["minecraft:food"]["using_converts_to"] = "minecraft:glass_bottle"
    return {"format_version": "1.21.40", "minecraft:item": {
        "description": {"identifier": f"galaxysmp:{key}", "menu_category": {"category": "items", "group": "itemGroup.name.miscFood"}},
        "components": comps}}


# ---------------------------------------------------------------- the Pizza Tray block
SLICES = 8
TOPPINGS = ("cheese", "pepperoni", "veggie")
MAT["tray"] = S.speckle_tile(["#b9bec5", "#b0b5bc", "#c4c9cf", "#a6abb2"], "tray", (80, 9, 7, 4))
MAT["crust"] = S.speckle_tile(["#c98a3d", "#b97a33", "#d89b4b"], "crust", (70, 16, 14))
SPOTS = [(-4, -2), (-2, -4), (1, -5), (4, -2), (3, 1), (2, 3), (-2, 4), (-4, 1), (-1, -1), (0, 1)]   # where the toppings sit


def disc(radius):
    """{z: half width} of a round shape, one row of texels at a time (x runs from -w to w)."""
    rows = {}
    for z in range(-radius, radius):
        rows[z] = sum(1 for x in range(radius) if math.hypot(x + 0.5, z + 0.5) <= radius)
    return rows


def sector(x, z):
    """Which of the 8 slices the texel (x, z) belongs to: 0 starts at the front (-z) and they go round."""
    return int((math.atan2(x + 0.5, -(z + 0.5)) % (2 * math.pi)) / (2 * math.pi) * SLICES) % SLICES


def pizza_colour(x, z, topping):
    r = math.hypot(x + 0.5, z + 0.5)
    if r > 5:
        return "#d89b4b" if (x + z) % 3 else "#b97a33"            # the crust
    near = {sector(x + dx, z + dz) for dx, dz in ((1, 0), (0, 1))} - {sector(x, z)}
    if topping != "cheese":
        for i, (sx, sz) in enumerate(SPOTS):
            if sx <= x <= sx + 1 and sz <= z <= sz + 1:
                if topping == "pepperoni":
                    return "#cf4a3a" if (x, z) == (sx, sz) else "#b0322a"
                return ("#4f9e3a" if i % 2 else "#b59a7a") if (x + z) % 2 else ("#38782a" if i % 2 else "#8f7354")
    if near:
        return "#dcae3c"                                          # the cut between two slices
    return "#fae08a" if (x * 5 + z * 3) % 7 == 0 else "#f4cf5a"


def tray_cubes():
    rows, out, z = disc(8), [], -8
    while z < 8:                                                  # rows of the same width become one cube
        end = z
        while end < 8 and rows[end] == rows[z]:
            end += 1
        w = rows[z]
        out.append(Cube([-w, 0, z], [2 * w, 1, end - z], "tray", bevel=False))
        z = end
    return out


def pizza_cubes(count, topping):
    out = []
    for z, w in disc(6).items():
        x = -w
        while x < w:
            if sector(x, z) >= count:
                x += 1
                continue
            end = x
            while end < w and sector(end, z) < count:
                end += 1

            def top(face, x0=x, z0=z):
                for u in range(face.w):
                    face.px(u, 0, pizza_colour(x0 + u, z0, topping))
            out.append(Cube([x, 1, z], [end - x, 1, 1], "crust", decal={"up": top}, hide=("down",), bevel=False))
            x = end
    return out


def tray_spec(topping):
    parts = {str(n): tray_cubes() + pizza_cubes(n, topping) for n in range(SLICES + 1)}
    return dict(name="Pizza Tray", parts=parts, box=([-8, 0, -8], [16, 2, 16]), light=0, sound="metal", hardness=0.4, map="#b9bec5",
                recipe=(["NNN", "NIN", "NNN"], {"N": "minecraft:iron_nugget", "I": "minecraft:iron_ingot"}, 1))


def tray_block():
    spec = tray_spec("cheese")
    block = S.block_json("pizza_tray", spec)
    b = block["minecraft:block"]
    look = lambda n, t: {"minecraft:geometry": f"geometry.galaxysmp_pizza_tray_{n}",
                         "minecraft:material_instances": {"*": {"texture": f"galaxysmp_pizza_tray_{t}", "render_method": "alpha_test"}}}
    b["description"]["states"] = {"galaxysmp:slices": list(range(SLICES + 1)), "galaxysmp:topping": list(TOPPINGS)}
    b["components"].update(look(0, "cheese"))
    b["permutations"] += [{"condition": f"q.block_state('galaxysmp:slices') == {n} && q.block_state('galaxysmp:topping') == '{t}'",
                           "components": look(n, t)} for n in range(1, SLICES + 1) for t in TOPPINGS]
    return block


def dump(path, data):
    with open(path, "w") as f:
        json.dump(data, f, indent=2)


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    textures, lang_lines, shown = {}, ["tile.galaxysmp:pizza_tray.name=Pizza Tray"], []
    for key in list(INGREDIENTS) + list(DRINKS):
        icon(key).save(os.path.join(RP, "textures", "items", f"galaxysmp_{key}.png"))
        textures[f"galaxysmp_{key}"] = {"textures": f"textures/items/galaxysmp_{key}"}
        dump(os.path.join(BP, "items", f"{key}.json"), ingredient_json(key) if key in INGREDIENTS else drink_json(key))
        lang_lines.append(f"item.galaxysmp:{key}.name={INGREDIENTS.get(key) or DRINKS[key][0]}")
    S.merge_json(os.path.join(RP, "textures", "item_texture.json"), "texture_data", textures)
    # the tray: every topping has the same shapes, so the models are shared and only the texture changes
    terrain, first = {}, None
    for t in TOPPINGS:
        spec = tray_spec(t)
        img, geos = S.build("pizza_tray", spec)
        assert first in (None, geos), "the toppings must share one set of models"
        first = geos
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_pizza_tray_{t}.png"))
        terrain[f"galaxysmp_pizza_tray_{t}"] = {"textures": f"textures/blocks/galaxysmp_pizza_tray_{t}"}
        shown += [(f"{t}, {n} slices", S.faces_for_preview(spec, str(n), img, geos[str(n)])) for n in ((0, 3, 8) if t == "cheese" else (8,))]
    for n, geo in first.items():
        with open(os.path.join(RP, "models", "blocks", f"galaxysmp_pizza_tray_{n}.geo.json"), "w") as f:
            json.dump(geo, f, indent=1)
    dump(os.path.join(BP, "blocks", "pizza_tray.json"), tray_block())
    dump(os.path.join(BP, "recipes", "pizza_tray.json"), S.recipe_json("pizza_tray", tray_spec("cheese")))
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "blocks.json"), None, {"galaxysmp:pizza_tray": {"sound": "metal"}})
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)] + lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        new = ["pizza_slice", "pepperoni_pizza_slice", "veggie_pizza_slice", "hot_dog", "grilled_cheese", "donut"]
        icons = [icon(k) for k in DRINKS] + [R.icon(k) for k in new] + [icon(k) for k in INGREDIENTS]
        sheet = Image.new("RGBA", (6 * 136 + 8, 4 * 136 + 8), (198, 214, 226, 255))
        for i, im in enumerate(icons):
            sheet.alpha_composite(im.resize((128, 128), Image.NEAREST), (8 + i % 6 * 136, 8 + i // 6 * 136))
        sheet.save(prev_path)
        S.preview(shown, prev_path.replace(".png", "_tray.png"))
    print("wrote", len(INGREDIENTS), "ingredients,", len(DRINKS), "drinks and the Pizza Tray")


if __name__ == "__main__":
    main()
