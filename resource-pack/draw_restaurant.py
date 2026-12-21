"""Restaurants: draws the Cooking Stove and the restaurant dishes, and writes every file they need in both packs.

Cooking Stove  a steel kitchen range: four burners on a black cooktop (one lit), an oven door with a window, knobs.
               It works like a crafting table that only makes dishes: tap it to cook (3 x 3 grid, recipes tagged
               "galaxysmp_stove"). Crafted at a normal crafting table. GalaxyLink (restaurants.py) lets a restaurant's
               Chefs use the stoves in its plot.

Dishes         real food items: each fills a different amount of hunger (nutrition) and keeps you full for a different
               time (saturation), on the same scale as vanilla food (a steak fills 8). DISHES below is the one list;
               GalaxyLink reads the same numbers from restaurants.py FOODS (a test checks they match).

Same texture rules as the Shop Furniture (draw_shop_furniture.py) and vanilla items: 16 x 16, one dark outline, small
palettes, light from the top left.

Usage: python3 draw_restaurant.py [--preview out.png]
"""
import json
import os
import sys

from PIL import Image

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube

RP, BP = S.RP, S.BP
TAG = "galaxysmp_stove"

# id: (name, nutrition, saturation modifier, recipe ingredients (cooked at the stove), how many it makes, extras)
#   extras: "bowl" (gives the bowl back), "bottle" (a drink: gives the glass bottle back), "snack" (can eat when full)
DISHES = {
    "burger":        ("Burger", 10, 0.8, ["galaxysmp:bun", "cooked_beef", "galaxysmp:cheese"], 1, ""),
    "pizza_slice":   ("Pizza Slice", 6, 0.6, ["galaxysmp:pizza_dough", "galaxysmp:pizza_sauce", "galaxysmp:cheese"], 4, ""),
    "pepperoni_pizza_slice": ("Pepperoni Pizza Slice", 7, 0.7, ["galaxysmp:pizza_dough", "galaxysmp:pizza_sauce", "galaxysmp:cheese", "galaxysmp:pepperoni"], 4, ""),
    "veggie_pizza_slice": ("Veggie Pizza Slice", 6, 0.7, ["galaxysmp:pizza_dough", "galaxysmp:pizza_sauce", "galaxysmp:cheese", "brown_mushroom"], 4, ""),
    "hot_dog":       ("Hot Dog", 7, 0.6, ["galaxysmp:bun", "galaxysmp:sausage"], 1, ""),
    "grilled_cheese": ("Grilled Cheese", 7, 0.6, ["bread", "galaxysmp:cheese"], 1, ""),
    "donut":         ("Donut", 3, 0.3, ["galaxysmp:flour", "sugar", "cocoa_beans"], 2, "snack"),
    "spaghetti":     ("Spaghetti", 8, 0.7, ["bowl", "galaxysmp:pasta", "galaxysmp:pizza_sauce", "cooked_beef"], 1, "bowl"),
    "taco":          ("Taco", 6, 0.6, ["galaxysmp:tortilla", "cooked_chicken", "galaxysmp:cheese"], 2, ""),
    "sushi":         ("Sushi", 5, 0.6, ["salmon", "dried_kelp", "dried_kelp"], 2, ""),
    "fries":         ("Fries", 3, 0.4, ["baked_potato", "baked_potato"], 2, ""),
    "salad":         ("Salad", 4, 0.6, ["bowl", "carrot", "beetroot", "sweet_berries"], 1, "bowl"),
    "pancakes":      ("Pancakes", 6, 0.5, ["galaxysmp:flour", "egg", "sugar"], 2, ""),
    "fried_chicken": ("Fried Chicken", 8, 0.8, ["cooked_chicken", "galaxysmp:flour", "egg"], 1, ""),
    "ice_cream":     ("Ice Cream", 3, 0.3, ["snowball", "sugar", "cocoa_beans"], 2, "snack"),
    "hot_cocoa":     ("Hot Cocoa", 2, 0.4, ["glass_bottle", "cocoa_beans", "sugar"], 1, "bottle snack"),
    "steak_dinner":  ("Steak Dinner", 12, 1.0, ["bowl", "cooked_beef", "baked_potato", "carrot"], 1, "bowl"),
}

# ---------------------------------------------------------------- dish icons (vanilla style, 16 x 16)
O = "#3b2412"   # the outline most food uses (dark brown, like vanilla bread or steak)
BOWL = {"W": "#a77b47", "w": "#8a6236", "v": "#6b4a28", "o": "#3b2412"}
ICONS = {
    "burger": ({"o": O, "b": "#d08a3a", "B": "#b06c2a", "w": "#f6e9c8", "g": "#5fae3c", "r": "#c8332c", "m": "#6b3a20",
                "M": "#4e2a17"}, [
        "................",
        "................",
        ".....oooooo.....",
        "...oobbbwbbboo..",
        "..obbwbbbbbwbbo.",
        "..obbbbbwbbbbbo.",
        ".obbbbbbbbbbbbBo",
        ".ogggggggggggggo",
        ".orrrrrrrrrrrrro",
        ".ommmmmmmmmmmmmo",
        ".oMMMMMMMMMMMMMo",
        ".obbbbbbbbbbbbBo",
        "..oBBBBBBBBBBBo.",
        "...ooooooooooo..",
        "................",
        "................"]),
    "pizza_slice": ({"o": "#5a3416", "c": "#c98a3d", "C": "#a86c2b", "y": "#f4cf5a", "Y": "#e0b23e", "r": "#b8302a",
                     "g": "#4f8a2f"}, [
        "................",
        ".oooooooooooooo.",
        ".occccccccccCCo.",
        ".oyyyyyyyyyyyYo.",
        "..oyrryyygyyyo..",
        "..oyrryyyyrryo..",
        "...oyyyyyyrro...",
        "...oyygyyyyYo...",
        "....oyyyrryo....",
        "....oyyyrrYo....",
        ".....oyyyyo.....",
        ".....oyygYo.....",
        "......oyyo......",
        "......oyYo......",
        ".......oo.......",
        "................"]),
    "spaghetti": ({"s": "#f0d27a", "S": "#d9b45a", "r": "#c0392b", "R": "#8e2a1f", "m": "#6b3a20", "g": "#5fae3c", **BOWL}, [
        "................",
        "................",
        "................",
        ".......g........",
        "......rmmr......",
        "...sssrRmrsss...",
        "..sSssrrrrsSss..",
        ".ssSsssrrssssSs.",
        "oWWWWWWWWWWWWWWo",
        "owwwwwwwwwwwwwwo",
        ".owwwwwwwwwwwwo.",
        ".owwwwwwwwwwwvo.",
        "..owwwwwwwwwvo..",
        "...ovvvvvvvvo...",
        "....oooooooo....",
        "................"]),
    "taco": ({"o": "#5a3416", "t": "#e8b85c", "T": "#c9963e", "g": "#5fae3c", "G": "#3f8a2a", "m": "#7a4424", "r": "#c8332c",
              "y": "#f4cf5a"}, [
        "................",
        "................",
        "................",
        "................",
        "....gGgrgGyg....",
        "..ogmrmgmymGmo..",
        ".otmmmgmrmmmmto.",
        ".otttttttttttto.",
        "otttttttttttttTo",
        "otttttttttttttTo",
        ".otttttttttttTo.",
        "..oTTtttttttTo..",
        "...ooTTTTTTo....",
        ".....oooooo.....",
        "................",
        "................"]),
    "sushi": ({"o": "#1c2a1c", "k": "#2f4a2a", "K": "#22381f", "w": "#f4f4ee", "W": "#d9d9d0", "s": "#f08a5d", "S": "#d86c42",
               "l": "#ffc2a3"}, [
        "................",
        "................",
        "................",
        "....oooooooo....",
        "...osslsslsso...",
        "..osssSsssSsso..",
        "..oSsssSsssSSo..",
        "..owwwwwwwwwwo..",
        "..owwwWwwwwwWo..",
        "..okkkkkkkkkko..",
        "..okKkkkkKkkKo..",
        "..okkkkkkkkkko..",
        "...oKKKKKKKKo...",
        "....oooooooo....",
        "................",
        "................"]),
    "fries": ({"o": "#5a1410", "p": "#d8362c", "P": "#b02a22", "w": "#f2f2f2", "f": "#f6d25e", "F": "#dcae3a"}, [
        "................",
        "....f..f.f......",
        "...ofofofof.f...",
        "...ofFfoffoFfo..",
        "..offofFfofFfo..",
        "..oFffofffFofo..",
        "..ofFffoFfffFo..",
        "..opppppppppppo.",
        "..oppwwwwwwpPo..",
        "..oppwpppwwpPo..",
        "...opwwwwwpPo...",
        "...oppppppppo...",
        "...oppppppPPo...",
        "....oPPPPPPo....",
        "....oooooooo....",
        "................"]),
    "salad": ({"g": "#6cc04a", "G": "#3f8a2a", "r": "#c8332c", "c": "#f08a2c", "b": "#9b1f3a", "y": "#f4e27a", **BOWL}, [
        "................",
        "................",
        "................",
        "......g.G.......",
        "....gGgrgGgc....",
        "...gGcgGgrgGg...",
        "..gGgrgbgGcgGg..",
        ".gGgGgGgGygGgGg.",
        "oWWWWWWWWWWWWWWo",
        "owwwwwwwwwwwwwwo",
        ".owwwwwwwwwwwwo.",
        ".owwwwwwwwwwwvo.",
        "..owwwwwwwwwvo..",
        "...ovvvvvvvvo...",
        "....oooooooo....",
        "................"]),
    "pancakes": ({"o": "#5a3416", "p": "#e2a957", "P": "#c08236", "e": "#a86a28", "b": "#f8e08a", "s": "#9b4a16",
                  "S": "#7a3510", "w": "#ffffff", "x": "#d0d6dc", "X": "#a8b0b8"}, [
        "................",
        "................",
        "......bbb.......",
        "....sbbbbbs.....",
        "...opsppppppo...",
        "..oppSppsppppo..",
        "..oeeeeeseeeeo..",
        "..oppppppSpppo..",
        "..oeeeeeeeseeo..",
        "..opppppppppPo..",
        "..oeeeeeeeeeeo..",
        ".xxxxxxxxxxxxxx.",
        "xwwwwwwwwwwwwwwx",
        ".XXxxxxxxxxxxXX.",
        "...XXXXXXXXXX...",
        "................"]),
    "fried_chicken": ({"o": "#4a2410", "c": "#d9923a", "C": "#b8722a", "d": "#9a5a1e", "h": "#f0b85a", "b": "#f2efe6",
                       "B": "#cfc8b8"}, [
        "................",
        "................",
        "....oooooo......",
        "...ohhchccoo....",
        "..ohcccchcCco...",
        "..occhcccccdo...",
        ".ohcccccchcCdo..",
        ".occcchcccCddo..",
        ".oCccccccCddo...",
        "..oCdcccCddoo...",
        "...oddCdddoBo...",
        "....ooooooBBo...",
        "..........obbo..",
        ".........obBBbo.",
        "..........oooo..",
        "................"]),
    "ice_cream": ({"o": "#5a3416", "p": "#f7a8c8", "P": "#e07aa6", "w": "#fbf3e4", "W": "#e8dcc4", "c": "#6b3a20", "r": "#d42a3a",
                   "k": "#d9a35a", "K": "#b07c38"}, [
        "................",
        ".......r........",
        "......orr.......",
        ".....oppppo.....",
        "....opppPppo....",
        "...opppppPPpo...",
        "...occcccccPo...",
        "..owwwWwwwwwWo..",
        "..owwwwwwWwwWo..",
        "...okkKkkKkko...",
        "....okKkkKko....",
        "....okkKkkKo....",
        ".....oKkkKo.....",
        "......okKo......",
        ".......oo.......",
        "................"]),
    "hot_cocoa": ({"o": "#2b1a10", "m": "#e8e8ee", "M": "#c4c4d0", "c": "#6b3a20", "C": "#4e2a17", "w": "#ffffff", "s": "#cfd6df",
                   "r": "#c8332c", "R": "#9a2420"}, [
        "................",
        ".....s..s.......",
        "......s..s......",
        ".....s..s.......",
        "...owwwwwwwo....",
        "...occCcccco....",
        "...orrrrrrrooo..",
        "...orrwrrrrRoRo.",
        "...orrrrrrrRo.o.",
        "...orwwwwwrRo.o.",
        "...orrrrrrrRoRo.",
        "...orrrrrrrRoo..",
        "...oRrrrrrRRo...",
        "....oRRRRRRo....",
        ".....ooooooo....",
        "................"]),
    "steak_dinner": ({"x": "#f4f6f8", "X": "#cfd6dc", "Z": "#a8b0b8", "m": "#7a3e22", "M": "#5a2c17", "l": "#a85a34", "f": "#f0e2c0",
                      "p": "#e8c070", "P": "#c99a46", "c": "#f08a2c", "g": "#5fae3c", "o": "#3b2412"}, [
        "................",
        "................",
        "................",
        "................",
        "......oooo......",
        "...gooommmoo....",
        "..cgcolmmmMmo.pp",
        ".cgcollmmmMMoppP",
        ".xxxomlmmMMMoPPx",
        "xxxxxooooooooxxx",
        "xxxxxxxxxxxxxxxX",
        ".XxxxxxxxxxxxxX.",
        "..ZXXXXXXXXXXZ..",
        "....ZZZZZZZZ....",
        "................",
        "................"]),
}


# The three pizza slices share one shape: plain cheese, pepperoni, and mushrooms with peppers.
_PAL, _SLICE = ICONS["pizza_slice"]
ICONS["pepperoni_pizza_slice"] = (_PAL, _SLICE)
ICONS["pizza_slice"] = ({**_PAL, "r": "#f9de7e", "g": "#e0b23e"}, _SLICE)
ICONS["veggie_pizza_slice"] = ({**_PAL, "r": "#a98a6a", "g": "#3f8a2a"}, _SLICE)
ICONS.update({
    "hot_dog": ({"o": "#5a3416", "b": "#d99a4a", "B": "#b97a33", "l": "#eab869", "s": "#b0452c", "S": "#8a3220", "m": "#f4cf3a"}, [
        "................",
        "................",
        "................",
        "..........ooo...",
        "........oollbo..",
        "......oollbsso..",
        "....oollbsmsSbo.",
        "...olllsmssSbBo.",
        "..ollssmsSSbBo..",
        ".osssmsSSbbBo...",
        ".osmssSbbBBo....",
        "..oSSbbBBoo.....",
        "..obbBBoo.......",
        "...oooo.........",
        "................",
        "................"]),
    "grilled_cheese": ({"o": "#5a3416", "b": "#dca050", "B": "#b97a33", "l": "#ecc07a", "g": "#8f5722", "y": "#f8c93a", "Y": "#dfa722"}, [
        "................",
        "................",
        "................",
        "...oooooooooo...",
        "..ollllllllllo..",
        "..olbgbbgbbgbBo.",
        "..olgbbgbbgbbBo.",
        "..olbbgbbgbbgBo.",
        "..oBBBBBBBBBBBo.",
        "..yyyyyyyyyyyyY.",
        "..oyYbbyybbbyBo.",
        "..obYbbYbbbbYBo.",
        "..oBBBBBBBBBBBo.",
        "...ooooooooooo..",
        "................",
        "................"]),
    "donut": ({"o": "#4a2410", "c": "#6b3a20", "C": "#54290f", "l": "#8a5230", "d": "#d99a4a", "D": "#b97a33", "r": "#e8556a",
               "y": "#f4cf5a", "b": "#5aa8e0"}, [
        "................",
        "................",
        ".....oooooo.....",
        "...oollclccoo...",
        "..olcrccycccCo..",
        ".olccccccccbcCo.",
        ".occycoooocccCo.",
        ".occcoo..oocrCo.",
        ".ocbccoooocccCo.",
        ".oCcccccccyccCo.",
        ".odCcrccbcccCDo.",
        "..oddCCCCCCdDo..",
        "...ooDDDDDDoo...",
        ".....oooooo.....",
        "................",
        "................"]),
})


def icon(key):
    pal, rows = ICONS[key]
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    assert len(rows) == 16, key
    for y, row in enumerate(rows):
        assert len(row) == 16, (key, y, row)
        for x, ch in enumerate(row):
            if ch != ".":
                im.putpixel((x, y), S.hx(pal[ch]))
    return im


def item_json(key):
    name, food, sat, _, _, extra = DISHES[key]
    comps = {
        "minecraft:icon": {"textures": {"default": f"galaxysmp_{key}"}},
        "minecraft:display_name": {"value": name},
        "minecraft:max_stack_size": 16 if "bowl" in extra or "bottle" in extra else 64,
        "minecraft:food": {"nutrition": food, "saturation_modifier": sat, "can_always_eat": "snack" in extra},
        "minecraft:use_animation": "drink" if "bottle" in extra else "eat",
        "minecraft:use_modifiers": {"use_duration": 1.6, "movement_modifier": 0.35},
        "minecraft:tags": {"tags": ["galaxysmp:dish", "minecraft:is_food"]},
    }
    if "bowl" in extra:
        comps["minecraft:food"]["using_converts_to"] = "minecraft:bowl"
    if "bottle" in extra:
        comps["minecraft:food"]["using_converts_to"] = "minecraft:glass_bottle"
    return {"format_version": "1.21.40", "minecraft:item": {
        "description": {"identifier": f"galaxysmp:{key}", "menu_category": {"category": "items", "group": "itemGroup.name.miscFood"}},
        "components": comps}}


def dish_recipe(key):
    name, _, _, ings, count, _ = DISHES[key]
    return {"format_version": "1.20.10", "minecraft:recipe_shapeless": {
        "description": {"identifier": f"galaxysmp:cook_{key}"}, "tags": [TAG],
        "ingredients": [{"item": i if ":" in i else f"minecraft:{i}"} for i in ings],
        "unlock": {"context": "AlwaysUnlocked"},
        "result": {"item": f"galaxysmp:{key}", "count": count}}}


# ---------------------------------------------------------------- the Cooking Stove block
MAT.update({
    "stove": S.speckle_tile(["#d9dde2", "#d1d5da", "#e1e4e8", "#c7cbd0"], "stove", (78, 10, 8, 4)),
    "cooktop": S.speckle_tile(["#1d1f23", "#191b1e", "#222428"], "cooktop", (84, 10, 6)),
})
BEVEL.update({"stove", "cooktop"})


def oven_front(face):
    """The front (16 wide, 13 tall): a knob row, then the oven door with its handle and a lit window."""
    w = face.w
    face.rect(0, 0, w - 1, 1, "#2a2c30")                 # control strip
    for x in (2, 5, 10, 13):
        face.px(x, 0, "#c9cdd3")                          # knobs
        face.px(x, 1, "#8f949b")
    face.px(7, 1, "#ff7a2a")                              # the "on" light
    face.px(8, 1, "#ff7a2a")
    face.rect(1, 3, w - 2, 12, "#3e4349")                # oven door
    face.rect(2, 3, w - 3, 3, "#d6dade")                 # handle
    face.rect(3, 6, w - 4, 10, "#15171a")                # the window
    face.rect(4, 8, w - 5, 9, "#a8461e")                 # warm glow inside
    face.rect(5, 9, w - 6, 9, "#f0782e")
    face.px(4, 6, "#5c6470")                              # a glint on the glass
    face.px(5, 7, "#5c6470")


def cooktop(face):
    """The top (16 x 16, v = 0 at the front): four burners, the front-left one lit."""
    def ring(cx, cy, col, inner):
        for dx, dy in ((-2, -1), (-2, 0), (-2, 1), (2, -1), (2, 0), (2, 1), (-1, -2), (0, -2), (1, -2), (-1, 2), (0, 2), (1, 2)):
            face.px(cx + dx, cy + dy, col)
        face.px(cx, cy, inner)
    ring(4, 4, "#ff6a1e", "#ffb050")
    ring(11, 4, "#55595f", "#3a3d42")
    ring(4, 11, "#55595f", "#3a3d42")
    ring(11, 11, "#55595f", "#3a3d42")


def side_panel(face):
    face.rect(0, 0, face.w - 1, 0, "#2a2c30")


def stove():
    return [
        Cube([-8, 0, -8], [16, 13, 16], "stove", decal={"north": oven_front, "east": side_panel, "west": side_panel},
             hide=("down",)),
        Cube([-8, 13, -8], [16, 1, 16], "cooktop", decal={"up": cooktop}),
        Cube([-8, 14, 6], [16, 2, 2], "stove"),                                            # backsplash
    ]


STOVE = dict(name="Cooking Stove", parts={"": stove()}, box=([-8, 0, -8], [16, 16, 16]), light=4, sound="metal",
             hardness=2.0, map="#d9dde2",
             recipe=(["III", "IFI", "SSS"], {"I": "minecraft:iron_ingot", "F": "minecraft:furnace", "S": "minecraft:smooth_stone"}, 1))


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    # the stove
    img, geos = S.build("cooking_stove", STOVE)
    img.save(os.path.join(RP, "textures", "blocks", "galaxysmp_cooking_stove.png"))
    with open(os.path.join(RP, "models", "blocks", "galaxysmp_cooking_stove.geo.json"), "w") as f:
        json.dump(geos[""], f, indent=1)
    block = S.block_json("cooking_stove", STOVE)
    block["minecraft:block"]["components"]["minecraft:crafting_table"] = {"crafting_tags": [TAG], "table_name": "Cooking Stove"}
    with open(os.path.join(BP, "blocks", "cooking_stove.json"), "w") as f:
        json.dump(block, f, indent=2)
    with open(os.path.join(BP, "recipes", "cooking_stove.json"), "w") as f:
        json.dump(S.recipe_json("cooking_stove", STOVE), f, indent=2)
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data",
                 {"galaxysmp_cooking_stove": {"textures": "textures/blocks/galaxysmp_cooking_stove"}})
    S.merge_json(os.path.join(RP, "blocks.json"), None, {"galaxysmp:cooking_stove": {"sound": "metal"}})
    # the dishes
    textures, lang_lines = {}, ["tile.galaxysmp:cooking_stove.name=Cooking Stove"]
    for key, d in DISHES.items():
        icon(key).save(os.path.join(RP, "textures", "items", f"galaxysmp_{key}.png"))
        textures[f"galaxysmp_{key}"] = {"textures": f"textures/items/galaxysmp_{key}"}
        with open(os.path.join(BP, "items", f"{key}.json"), "w") as f:
            json.dump(item_json(key), f, indent=2)
        with open(os.path.join(BP, "recipes", f"cook_{key}.json"), "w") as f:
            json.dump(dish_recipe(key), f, indent=2)
        lang_lines.append(f"item.galaxysmp:{key}.name={d[0]}")
    S.merge_json(os.path.join(RP, "textures", "item_texture.json"), "texture_data", textures)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)]
    lang += lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        sheet = Image.new("RGBA", (16 * 6 * 12 + 8 * 13, (16 * 12 + 8) * ((len(DISHES) + 5) // 6) + 30), (198, 214, 226, 255))
        for i, key in enumerate(DISHES):
            big = icon(key).resize((16 * 12, 16 * 12), Image.NEAREST)
            sheet.alpha_composite(big, (8 + (i % 6) * (16 * 12 + 8) + 0, 8 + (i // 6) * (16 * 12 + 8)))
        sheet.save(prev_path)
        S.preview([("Cooking Stove", S.faces_for_preview(STOVE, "", img, geos[""]))], prev_path.replace(".png", "_stove.png"))
    print("wrote the Cooking Stove and", len(DISHES), "dishes")


if __name__ == "__main__":
    main()
