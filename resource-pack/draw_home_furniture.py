"""Draws the Home Furniture set (apartments, Dec 2026) and writes every file it needs in both packs.

Blocks (front of every model is -z, the north face, which turns to face the player when placed):
  Sofa              a grey two-seat sofa piece with arms and cushions (sit on it: tap it)
  Armchair          a tan leather armchair (sit on it: tap it)
  Coffee Table      a low oak table with a shelf and a mug
  Bed               two blocks long: a wooden frame, a navy blanket, white sheets, two pillows and a padded headboard.
                    Players place the foot; GalaxyLink (furniture.py) adds the head behind it. Tap it to set your respawn point.
  Floor Lamp        a black stand with a warm linen shade (gives light)
  Kitchen Counter   a white cabinet with two doors and a quartz top
  Kitchen Sink      the counter with a steel basin and a chrome tap (fills buckets and bottles with water)
  Oven              a steel range with a black glass door, knobs and four burners on top (cooks raw food)
  Fridge            two blocks tall: a white fridge with a freezer on top. GalaxyLink adds the top half and keeps the food
                    you put in it (owner, roommates and members share it).
  Light Switch      a plain white wall plate with a rocker (on the wall, like a button). Tapping it turns every Floor Lamp
                    and Ceiling Light nearby (in the same plot) on or off.
  Ceiling Light     a flat round light under the ceiling (on or off, with the switch or by tapping it)
  Doorbell          a small dark plate with a gold button by the door: rings for everyone who lives there
  Door Lock         a steel keypad by the door: while it's locked (red light), only the people who live there can open
                    doors next to it. Residents tap it to lock or unlock (green light).
(The Flat-screen TV already exists, draw_tv.py; GalaxyLink makes it work: channels, music.)

Same texture rules as the Shop Furniture (draw_shop_furniture.py, whose helpers this uses): one texel per model unit,
16 x 16 material tiles placed at their real spot in the block, small palettes, light from the top left.
Every block has a crafting recipe.

Two-block pieces have a "galaxysmp:part" state: false is the block the player placed, true is the half GalaxyLink adds.
Pieces that switch (lamps, the switch, the lock) have one on/off state ("toggle" in BLOCKS) with a model for each side.

Usage: python3 draw_home_furniture.py [--preview out.png]
Writes:  resource-pack/src/textures/blocks/galaxysmp_<key>.png, src/models/blocks/galaxysmp_<key>[_<part>].geo.json,
         behavior-pack/src/blocks/<key>.json, behavior-pack/src/recipes/<key>.json; terrain_texture.json, blocks.json and
         en_US.lang get their entries. Also the seat entity (behavior-pack/src/entities/seat.json + its client file).
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile, plank_tile, hx

RP, BP = S.RP, S.BP

# ---------------------------------------------------------------- materials
MAT.update({
    "fabric": speckle_tile(["#6f7781", "#68707a", "#767e88", "#616972"], "fabric", (66, 14, 12, 8)),     # grey sofa fabric
    "cushion": speckle_tile(["#7d858f", "#757d87", "#858d97", "#6d757f"], "cushion", (66, 14, 12, 8)),
    "leather": speckle_tile(["#a8733f", "#9c6a39", "#b47d47", "#8f6033"], "leather"),                    # tan leather
    "leather_d": speckle_tile(["#8f6033", "#855931", "#99683a"], "leather_d"),
    "oak": plank_tile(["#9c7448", "#a8804f", "#8a653d", "#7a5733"], "oak"),
    "oak_d": plank_tile(["#5e4129", "#684830", "#523823", "#45301e"], "oak_d"),
    "sheet": speckle_tile(["#eef1f4", "#e6eaee", "#f6f8fa", "#dde2e7"], "sheet", (78, 10, 8, 4)),
    "blanket": speckle_tile(["#2b3f63", "#27395a", "#30466d", "#223352"], "blanket", (66, 14, 12, 8)),   # navy
    "pillow": speckle_tile(["#f6f8fa", "#eef1f4", "#ffffff"], "pillow", (80, 12, 8)),
    "headboard": speckle_tile(["#c9c3b8", "#c1bbb0", "#d1cbc0", "#b8b2a7"], "headboard", (66, 14, 12, 8)),
    "shade": speckle_tile(["#efe3c6", "#e8dbbc", "#f5ebd2", "#e0d2b0"], "shade", (70, 14, 10, 6)),
    "cabinet": speckle_tile(["#eceef0", "#e6e8ea", "#f2f4f5", "#dfe1e3"], "cabinet", (80, 10, 6, 4)),
    "basin": speckle_tile(["#8f949b", "#888d94", "#979ca3"], "basin"),
    "ovenglass": speckle_tile(["#1d1f23", "#191b1e", "#23262a"], "ovenglass", (84, 10, 6)),
    "fridgewhite": speckle_tile(["#f1f3f4", "#eaeced", "#f6f7f8", "#e2e4e6"], "fridgewhite", (80, 10, 6, 4)),
})
MAT.update({
    "shade_off": speckle_tile(["#d8cdb2", "#d1c5a8", "#ded4bb", "#c9bd9f"], "shade_off", (70, 14, 10, 6)),
    "bulb_off": speckle_tile(["#d9d6cc", "#d1cec4", "#e0ddd4"], "bulb_off", (70, 18, 12)),
    "plate": speckle_tile(["#eef0f1", "#e8eaeb", "#f4f5f6"], "plate", (84, 10, 6)),
})
BEVEL.update({"shade_off", "plate", "fabric", "cushion", "leather", "leather_d", "oak", "oak_d", "sheet", "blanket", "pillow", "headboard",
              "shade", "cabinet", "fridgewhite"})


# ---------------------------------------------------------------- decals
def seam_top(face):             # a stitched seam across a cushion's top, front to back
    m = face.w // 2
    for y in range(face.h):
        if y % 2 == 0:
            face.px(m, y, "#6a727c")


def cushion_front(face):        # the cushion's front edge is a bit lighter (piping)
    for x in range(face.w):
        face.px(x, 0, "#9097a0")


def tufts(face):                # buttons on the armchair's back
    for x in range(2, face.w - 1, 4):
        for y in (2, 5):
            if y < face.h:
                face.px(x, y, "#7a4f28")


def mug(face):
    face.rect(0, 0, face.w - 1, 0, "#c9cdd3")


def blanket_fold(face):         # the blanket's turned-down edge on top of the bed
    for x in range(face.w):
        face.px(x, 0, "#eef1f4")
        face.px(x, 1, "#dde2e7")


def blanket_stripe(face):       # a thin light stripe near the foot of the blanket
    for x in range(face.w):
        face.px(x, face.h - 3 if face.h > 4 else 0, "#5470a0")


def headboard_panels(face):     # vertical channels on the padded headboard
    for x in range(2, face.w - 1, 3):
        for y in range(1, face.h - 1):
            face.px(x, y, "#b2aca1")


def lamp_glow(face):            # underside of the shade: the warm bulb
    m, n = face.w // 2, face.h // 2
    face.rect(m - 1, n - 1, m, n, "#fff3cf")


def cabinet_doors(face):        # two doors with slim steel handles, a shadow line between them
    m = face.w // 2
    for y in range(face.h):
        face.px(m - 1, y, "#cfd2d5")
    for x in range(face.w):
        face.px(x, 0, "#d5d8db")
    for y in range(2, 5):
        face.px(m - 3, y, "#8f949b")
        face.px(m + 2, y, "#8f949b")


def drawer_line(face):          # a drawer under the counter top
    for x in range(1, face.w - 1):
        face.px(x, face.h - 1, "#cfd2d5")
    m = face.w // 2
    face.rect(m - 2, face.h - 3, m + 1, face.h - 3, "#8f949b")


def oven_front(face):           # glass door with a handle bar, and a strip of knobs above it
    w, h = face.w, face.h
    face.rect(2, 4, w - 3, h - 3, "#1b1d21")
    face.rect(3, 5, w - 4, h - 4, "#2a2e34")
    for x in range(4, w - 4):   # a glint across the glass
        if (x // 2) % 3 == 0:
            face.px(x, 6, "#3c424a")
    face.rect(3, 3, w - 4, 3, "#d6dade")    # the handle
    for x in range(2, w - 2, 3):            # knobs
        face.px(x, 1, "#2a2c30")
    face.px(w - 3, 1, "#e0574f")            # the "on" light


def burners(face):              # four burner rings on the black cooktop
    for cx, cy in ((4, 4), (11, 4), (4, 11), (11, 11)):
        for dx, dy in ((-2, 0), (2, 0), (0, -2), (0, 2), (-1, -1), (1, -1), (-1, 1), (1, 1)):
            face.px(cx + dx, cy + dy, "#5a5e64")
        face.px(cx, cy, "#3a3d42")


def knobs(face):                # the back guard's clock
    m = face.w // 2
    face.rect(m - 2, 1, m + 1, 1, "#5bd1c7")


def freezer_front(face):        # the freezer door: a handle near the bottom edge, a shadow gap below
    for x in range(face.w):
        face.px(x, face.h - 1, "#c9cdd1")
    face.rect(face.w - 3, 2, face.w - 3, face.h - 4, "#a9aeb5")


def fridge_front(face):         # the fridge door: a long handle, and a little water dispenser
    for x in range(face.w):
        face.px(x, 0, "#c9cdd1")
    face.rect(face.w - 3, 2, face.w - 3, 10, "#a9aeb5")
    face.rect(2, 3, 5, 7, "#3a3d42")
    face.rect(3, 4, 4, 5, "#7ab8d8")


# ---------------------------------------------------------------- the blocks
def legs(x0, x1, z0, z1, h=1, mat="black"):
    return [Cube([x, 0, z], [1, h, 1], mat, hide=("down", "up")) for x in (x0, x1) for z in (z0, z1)]


def sofa():
    return legs(-7, 6, -6, 6) + [
        Cube([-8, 1, -7], [16, 4, 14], "fabric", hide=("down",)),                                     # base
        Cube([-6, 5, -7], [12, 2, 11], "cushion", decal={"up": seam_top, "north": cushion_front}),     # seat cushions
        Cube([-8, 5, 4], [16, 9, 3], "fabric"),                                                       # back
        Cube([-6, 7, 2], [12, 6, 2], "cushion", decal={"north": cushion_front}),                       # back cushions
        Cube([-8, 5, -7], [2, 4, 11], "fabric"),                                                      # arms
        Cube([6, 5, -7], [2, 4, 11], "fabric"),
    ]


def armchair():
    return legs(-6, 5, -6, 5, 2, "oak_d") + [
        Cube([-7, 2, -7], [14, 4, 13], "leather", hide=("down",)),
        Cube([-5, 6, -7], [10, 2, 10], "leather", decal={"north": lambda f: [f.px(x, 0, "#c08a52") for x in range(f.w)]}),
        Cube([-7, 6, 3], [14, 9, 3], "leather_d", decal={"north": tufts}),
        Cube([-7, 6, -7], [2, 5, 10], "leather_d"),
        Cube([5, 6, -7], [2, 5, 10], "leather_d"),
    ]


def coffee_table():
    return legs(-7, 6, -5, 4, 5, "oak_d") + [
        Cube([-6, 1, -4], [12, 1, 8], "oak_d"),                                     # lower shelf
        Cube([-7, 5, -5], [14, 1, 10], "oak"),                                      # top
        Cube([2, 6, -1], [2, 2, 2], "white", decal={"up": mug}, hide=("down",)),     # a mug
        Cube([-5, 6, -2], [4, 1, 3], "red", hide=("down",)),                         # a book
    ]


def bed_foot():
    return [
        Cube([-8, 0, -8], [16, 3, 16], "oak", hide=("south",)),                     # frame
        Cube([-8, 3, -8], [16, 4, 16], "blanket", decal={"north": blanket_stripe}, hide=("down", "south")),
        Cube([-8, 0, -8], [1, 6, 1], "oak_d", hide=("down",)), Cube([7, 0, -8], [1, 6, 1], "oak_d", hide=("down",)),   # foot posts
    ]


def bed_head():
    return [
        Cube([-8, 0, -8], [16, 3, 16], "oak", hide=("north",)),
        Cube([-8, 3, -8], [16, 4, 5], "blanket", decal={"up": blanket_fold}, hide=("down", "north")),
        Cube([-8, 3, -3], [16, 4, 10], "sheet", hide=("down",)),
        Cube([-7, 7, 1], [6, 2, 5], "pillow", hide=("down",)),
        Cube([1, 7, 1], [6, 2, 5], "pillow", hide=("down",)),
        Cube([-8, 0, 7], [16, 16, 1], "oak_d"),                                     # headboard frame
        Cube([-7, 5, 6], [14, 10, 1], "headboard", decal={"north": headboard_panels}, hide=("south",)),
    ]


def lamp(on=True):
    return [
        Cube([-3, 0, -3], [6, 1, 6], "black", hide=("down",)),
        Cube([-0.5, 1, -0.5], [1, 10, 1], "black", hide=("down", "up")),
        Cube([-4, 11, -4], [8, 5, 8], "shade" if on else "shade_off", mats={"down": "bulb" if on else "bulb_off"},
             decal={"down": lamp_glow} if on else {}, hide=("up",)),
        Cube([-3, 16, -3], [6, 1, 6], "shade" if on else "shade_off", hide=("down",)),
    ]


# ---------------------------------------------------------------- wall pieces (they sit against the block behind them: +z)
def switch(on):
    """A white rocker switch plate. The rocker's lit half is up when on."""
    def rocker(face):
        face.rect(0, 0, face.w - 1, face.h - 1, "#e4e6e8")
        face.rect(0, 0 if on else face.h - 1, face.w - 1, 0 if on else face.h - 1, "#ffffff")
    return [Cube([-2, 5, 7], [4, 6, 1], "plate", hide=("south",)),
            Cube([-1, 6 if on else 7, 6], [2, 3, 1], "plate", decal={"north": rocker}, hide=("south",))]


def ceiling_light(on):
    return [Cube([-4, 15, -4], [8, 1, 8], "plate", hide=("up",), mats={"down": "bulb" if on else "bulb_off"},
                 decal={"down": lambda f: [f.px(x, y, "#e4e6e8") for x in range(f.w) for y in range(f.h)
                                           if x in (0, f.w - 1) or y in (0, f.h - 1)]})]


def doorbell():
    def button(face):
        face.rect(0, 0, face.w - 1, face.h - 1, "#e6b93a")
        face.px(0, 0, "#f8dc76")
    return [Cube([-1.5, 7, 7], [3, 5, 1], "black", hide=("south",)),
            Cube([-1, 8, 6], [2, 2, 1], "gold", decal={"north": button}, hide=("south",)),
            Cube([-0.5, 11, 6.5], [1, 0.5, 0.5], "bulb", hide=("south",), bevel=False)]


def door_lock(locked):
    def keys(face):
        for y in range(1, face.h - 2, 2):
            for x in range(1, face.w - 1, 2):
                face.px(x, y, "#d6dade")
        face.rect(1, face.h - 2, face.w - 2, face.h - 2, "#e0574f" if locked else "#6fcf72")
    return [Cube([-2, 5, 7], [4, 7, 1], "steel", decal={"north": keys}, hide=("south",))]


def counter():
    return [
        Cube([-7, 0, -6], [14, 2, 14], "black", hide=("down",)),                                   # toe kick
        Cube([-8, 2, -7], [16, 12, 15], "cabinet", decal={"north": cabinet_doors}, hide=("down",)),
        Cube([-8, 14, -8], [16, 2, 16], "quartz", decal={"north": drawer_line}),                     # quartz top
    ]


def sink():
    return [
        Cube([-7, 0, -6], [14, 2, 14], "black", hide=("down",)),
        Cube([-8, 2, -7], [16, 10, 15], "cabinet", decal={"north": cabinet_doors}, mats={"up": "basin"}, hide=("down",)),
        Cube([-8, 12, -8], [16, 4, 3], "quartz"),                                   # top: front strip
        Cube([-8, 12, 3], [16, 4, 5], "quartz"),                                    # back strip
        Cube([-8, 12, -5], [3, 4, 8], "quartz", hide=("north", "south")),           # left of the basin
        Cube([5, 12, -5], [3, 4, 8], "quartz", hide=("north", "south")),            # right
        Cube([-1, 16, 4], [2, 4, 1], "chrome", hide=("down",)),                     # the tap
        Cube([-1, 19, 0], [2, 1, 4], "chrome"),                                     # its spout
        Cube([3, 16, 4], [1, 1, 1], "chrome", hide=("down",)),                      # handle
    ]


def oven():
    return [
        Cube([-8, 0, -7], [16, 14, 15], "steel", decal={"north": oven_front}, hide=("down",)),
        Cube([-8, 14, -8], [16, 1, 16], "black", decal={"up": burners}),
        Cube([-8, 15, 6], [16, 3, 2], "steel", decal={"north": knobs}, hide=("down",)),
    ]


def fridge_low():
    return [
        Cube([-7, 0, -7], [14, 1, 14], "black", hide=("down",)),
        Cube([-7, 1, -7], [14, 15, 14], "fridgewhite", decal={"north": fridge_front}, hide=("up",)),
    ]


def fridge_top():
    return [
        Cube([-7, 0, -7], [14, 5, 14], "fridgewhite", decal={"north": lambda f: f.rect(f.w - 3, 0, f.w - 3, f.h - 2, "#a9aeb5")}, hide=("down",)),
        Cube([-7, 5, -7], [14, 10, 14], "fridgewhite", decal={"north": freezer_front}),
    ]


BLOCKS = {
    "sofa": dict(name="Sofa", parts={"": sofa()}, box=([-8, 0, -7], [16, 13, 14]), light=0, sound="cloth", hardness=0.8,
                 map="#6f7781", recipe=(["W  ", "WWW", "P P"], {"W": "minecraft:gray_wool", "P": "minecraft:oak_planks"}, 2)),
    "armchair": dict(name="Armchair", parts={"": armchair()}, box=([-7, 0, -7], [14, 15, 13]), light=0, sound="cloth", hardness=0.8,
                     map="#a8733f", recipe=(["L  ", "LLL", "S S"], {"L": "minecraft:leather", "S": "minecraft:stick"}, 1)),
    "coffee_table": dict(name="Coffee Table", parts={"": coffee_table()}, box=([-7, 0, -5], [14, 6, 10]), light=0, sound="wood",
                         hardness=0.8, map="#9c7448", recipe=(["SSS", "F F"], {"S": "minecraft:oak_slab", "F": "minecraft:oak_fence"}, 1)),
    "home_bed": dict(name="Bed", parts={"": bed_foot(), "head": bed_head()}, box=([-8, 0, -8], [16, 7, 16]), light=0, sound="wood",
                     hardness=0.8, map="#2b3f63", extend="behind",
                     recipe=(["  W", "BBB", "PPP"], {"W": "minecraft:white_wool", "B": "minecraft:blue_wool", "P": "minecraft:dark_oak_planks"}, 1)),
    "floor_lamp": dict(name="Floor Lamp", parts={"": lamp(), "off": lamp(False)}, toggle=("galaxysmp:lit", True, "off"), box=([-4, 0, -4], [8, 16, 8]), light=14, sound="wood", hardness=0.5,
                       map="#efe3c6", recipe=(["WGW", " S ", " I "], {"W": "minecraft:white_wool", "G": "minecraft:glowstone_dust",
                                                                      "S": "minecraft:stick", "I": "minecraft:iron_ingot"}, 1)),
    "kitchen_counter": dict(name="Kitchen Counter", parts={"": counter()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="wood",
                            hardness=1.5, map="#eceef0", recipe=(["QQQ", "PCP", "PPP"], {"Q": "minecraft:quartz_slab", "P": "minecraft:birch_planks",
                                                                                         "C": "minecraft:chest"}, 2)),
    "kitchen_sink": dict(name="Kitchen Sink", parts={"": sink()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="metal",
                         hardness=1.5, map="#9fa4ab", recipe=(["I I", "QCQ", "PPP"], {"I": "minecraft:iron_ingot", "Q": "minecraft:quartz_slab",
                                                                                      "C": "minecraft:cauldron", "P": "minecraft:birch_planks"}, 1)),
    "oven": dict(name="Oven", parts={"": oven()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="metal", hardness=2.0,
                 map="#9fa4ab", recipe=(["III", "IFI", "IRI"], {"I": "minecraft:iron_ingot", "F": "minecraft:furnace", "R": "minecraft:redstone"}, 1)),
    "fridge": dict(name="Fridge", parts={"": fridge_low(), "top": fridge_top()}, box=([-7, 0, -7], [14, 16, 14]), light=0, sound="metal",
                   hardness=2.0, map="#f1f3f4", extend="above",
                   recipe=(["III", "ICI", "IRI"], {"I": "minecraft:iron_ingot", "C": "minecraft:chest", "R": "minecraft:redstone"}, 1)),
}
BLOCKS.update({
    "light_switch": dict(name="Light Switch", parts={"": switch(False), "on": switch(True)}, toggle=("galaxysmp:on", False, "on"),
                         box=None, select=([-2, 5, 6], [4, 6, 2]), light=0, sound="stone", hardness=0.3, map="#eef0f1",
                         recipe=(["Q", "L"], {"Q": "minecraft:quartz", "L": "minecraft:lever"}, 1)),
    "ceiling_light": dict(name="Ceiling Light", parts={"": ceiling_light(True), "off": ceiling_light(False)}, toggle=("galaxysmp:lit", True, "off"),
                          box=None, select=([-4, 14, -4], [8, 2, 8]), light=15, sound="glass", hardness=0.3, map="#fff3cf",
                          recipe=(["QQQ", " G "], {"Q": "minecraft:quartz_slab", "G": "minecraft:glowstone"}, 2)),
    "doorbell": dict(name="Doorbell", parts={"": doorbell()}, box=None, select=([-2, 7, 6], [4, 5, 2]), light=0, sound="stone",
                     hardness=0.3, map="#2a2c30", recipe=(["G", "B"], {"G": "minecraft:gold_nugget", "B": "minecraft:stone_button"}, 1)),
    "door_lock": dict(name="Door Lock", parts={"": door_lock(True), "open": door_lock(False)}, toggle=("galaxysmp:locked", True, "open"),
                      box=None, select=([-2, 5, 6], [4, 7, 2]), light=0, sound="metal", hardness=1.5, map="#9fa4ab",
                      recipe=(["I", "T", "R"], {"I": "minecraft:iron_ingot", "T": "minecraft:tripwire_hook", "R": "minecraft:redstone"}, 1)),
})
TOP_BOX = {"home_bed": ([-8, 0, -8], [16, 16, 16]), "fridge": ([-7, 0, -7], [14, 15, 14])}   # the added half's box


def block_json(key, spec):
    """Like the shop furniture's, plus a "galaxysmp:part" state (and its own model) for the two-block pieces."""
    data = S.block_json(key, spec)
    if spec.get("toggle"):
        state, default, other = spec["toggle"]
        b = data["minecraft:block"]
        b["description"]["states"] = {state: [default, not default]}
        b["components"].pop("minecraft:light_emission", None)
        perms = []
        for d, rot in S.DIRS:
            for value in (default, not default):
                comps = {"minecraft:transformation": {"rotation": [0, rot, 0]},
                         "minecraft:light_emission": spec["light"] if (value and spec["light"]) else 0}
                if value != default:
                    comps["minecraft:geometry"] = f"geometry.galaxysmp_{key}_{other}"
                perms.append({"condition": f"q.block_state('minecraft:cardinal_direction') == '{d}' && "
                                           f"q.block_state('{state}') == {str(value).lower()}", "components": comps})
        b["permutations"] = perms
        return data
    if not spec.get("extend"):
        return data
    b = data["minecraft:block"]
    b["description"]["states"] = {"galaxysmp:part": [False, True]}
    other = [p for p in spec["parts"] if p][0]
    perms = []
    for d, rot in S.DIRS:
        for part in (False, True):
            comps = {"minecraft:transformation": {"rotation": [0, rot, 0]}}
            if part:
                comps["minecraft:geometry"] = f"geometry.galaxysmp_{key}_{other}"
                comps["minecraft:collision_box"] = S.box_comp(TOP_BOX[key])
                comps["minecraft:selection_box"] = S.box_comp(TOP_BOX[key])
            perms.append({"condition": f"q.block_state('minecraft:cardinal_direction') == '{d}' && "
                                       f"q.block_state('galaxysmp:part') == {str(part).lower()}", "components": comps})
    b["permutations"] = perms
    return data


SEAT = {"format_version": "1.21.40", "minecraft:entity": {
    "description": {"identifier": "galaxysmp:seat", "is_spawnable": False, "is_summonable": True},
    "component_groups": {
        "galaxysmp:armed": {"minecraft:environment_sensor": {"triggers": [{
            "filters": {"test": "rider_count", "subject": "self", "operator": "==", "value": 0}, "event": "galaxysmp:empty"}]}},
        "galaxysmp:gone": {"minecraft:instant_despawn": {}},
    },
    "components": {
        "minecraft:type_family": {"family": ["inanimate", "galaxysmp_seat"]},
        "minecraft:collision_box": {"width": 0.01, "height": 0.01},
        "minecraft:physics": {"has_gravity": False, "has_collision": False},
        "minecraft:pushable": {"is_pushable": False, "is_pushable_by_piston": False},
        "minecraft:damage_sensor": {"triggers": {"cause": "all", "deals_damage": "no"}},
        "minecraft:knockback_resistance": {"value": 1.0},
        "minecraft:health": {"value": 1, "max": 1},
        "minecraft:fire_immune": {},
        "minecraft:rideable": {"seat_count": 1, "family_types": ["player"], "pull_in_entities": False,
                               "seats": [{"position": [0, 0.1, 0], "min_rider_count": 0, "max_rider_count": 1}]},
        # 2 seconds to sit down, then the seat goes away by itself as soon as nobody is on it
        "minecraft:timer": {"time": 2, "looping": False, "time_down_event": {"event": "galaxysmp:arm"}},
    },
    "events": {"galaxysmp:arm": {"add": {"component_groups": ["galaxysmp:armed"]}},
               "galaxysmp:empty": {"add": {"component_groups": ["galaxysmp:gone"]}}},
}}
SEAT_CLIENT = {"format_version": "1.10.0", "minecraft:client_entity": {"description": {
    "identifier": "galaxysmp:seat", "materials": {"default": "entity_alphatest"}, "textures": {"default": "textures/ui/gsmp_stars"},
    "geometry": {"default": "geometry.galaxysmp_empty"}, "render_controllers": ["controller.render.default"]}}}


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    terrain, blocks_rp, lang_lines, shown = {}, {}, [], []
    for key, spec in BLOCKS.items():
        img, geos = S.build(key, spec)
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        for part, geo in geos.items():
            with open(os.path.join(RP, "models", "blocks", f"galaxysmp_{key}" + (f"_{part}" if part else "") + ".geo.json"), "w") as f:
                json.dump(geo, f, indent=1)
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        blocks_rp[f"galaxysmp:{key}"] = {"sound": spec["sound"]}
        lang_lines.append(f"tile.galaxysmp:{key}.name={spec['name']}")
        with open(os.path.join(BP, "blocks", f"{key}.json"), "w") as f:
            json.dump(block_json(key, spec), f, indent=2)
        with open(os.path.join(BP, "recipes", f"{key}.json"), "w") as f:
            json.dump(S.recipe_json(key, spec), f, indent=2)
        faces = S.faces_for_preview(spec, "", img, geos[""])
        for part in [p for p in spec["parts"] if p and spec.get("extend")]:   # the added half, where it goes
            dx, dy, dz = (0, 16, 0) if spec["extend"] == "above" else (0, 0, 16)
            faces += [(Cube([c.o[0] + dx, c.o[1] + dy, c.o[2] + dz], c.s, c.mat), fn, pix)
                      for c, fn, pix in S.faces_for_preview(spec, part, img, geos[part])]
        shown.append((spec["name"], faces))
        if spec.get("toggle"):
            other = spec["toggle"][2]
            shown.append((f"{spec['name']} ({other})", S.faces_for_preview(spec, other, img, geos[other])))
    with open(os.path.join(BP, "entities", "seat.json"), "w") as f:
        json.dump(SEAT, f, indent=2)
    with open(os.path.join(RP, "entity", "seat.entity.json"), "w") as f:
        json.dump(SEAT_CLIENT, f, indent=2)
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)]
    lang += lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        S.preview(shown, prev_path, scale=10)
    print("wrote", len(BLOCKS), "home furniture blocks and the seat")


if __name__ == "__main__":
    main()
