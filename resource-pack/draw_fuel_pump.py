"""Draws the Fuel Pump (gas stations for cars) and writes every file it needs in both packs.

Fuel Pump  a petrol pump in a white cabinet with a red header, a lit price screen, a hose and a nozzle on its side.
           A player opens a gas station by placing one in their own plot and tapping it (GalaxyLink fuel.py). Drivers tap
           it to fill up their car (it must be parked within a few blocks).

Same texture rules as the Shop Furniture (draw_shop_furniture.py): one texel per model unit, 16 x 16 material tiles,
small palettes, light from the top left. Front is -z (north), which turns to face the player when placed.

Tuning Station  a red mechanic's tool chest with drawers and a diagnostic screen on top. A player opens a tuning shop
           the same way (GalaxyLink tuning.py): engine upgrades, special paints and horns for cars parked nearby.

Loading Dock  a wooden pallet with two cardboard boxes and a yellow-and-black dock post with a call button. A company's
           freight point (GalaxyLink freight.py): load and unload trucks parked nearby, and freight jobs between docks.

No crafting recipe for any of them: they're sold at the DMV ("Open a gas station"), and staff have it in the Creative inventory.

Usage: python3 draw_fuel_pump.py [--preview out.png]
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile

RP, BP = S.RP, S.BP

MAT.update({
    "pumpred": speckle_tile(["#c4352f", "#b9302a", "#cd3e37", "#ac2a25"], "pumpred"),
    "pumpwhite": speckle_tile(["#e6e8ea", "#dfe1e3", "#eceef0", "#d6d8da"], "pumpwhite", (78, 10, 8, 4)),
    "hose": speckle_tile(["#202124", "#1b1c1f", "#26272a"], "hose"),
    "carton": speckle_tile(["#b98a55", "#ad7f4b", "#c4955f", "#a37543"], "carton"),
    "hazard": speckle_tile(["#e8b52e", "#dcaa27", "#f0bf3c"], "hazard"),
})
BEVEL.update({"pumpred", "pumpwhite", "hose", "carton", "hazard"})


def pump_front(face):
    """White cabinet front (10 wide): the price screen, two grade buttons and a fuel badge."""
    w = face.w
    face.rect(1, 2, w - 2, 6, "#0b1020")                 # screen bezel
    face.rect(2, 3, w - 3, 5, "#16301c")                 # the screen
    face.rect(3, 3, w - 5, 3, "#5ff08a")                 # price digits
    face.rect(3, 5, w - 4, 5, "#3fc46a")
    face.rect(2, 8, 3, 9, "#f2c94c")                     # grade buttons
    face.rect(5, 8, 6, 9, "#2a8a4a")
    face.rect(w - 4, 8, w - 3, 9, "#2457eb")
    face.rect(2, 12, w - 3, 12, "#c9cdd3")               # a chrome strip


def header_front(face):
    face.rect(1, 1, face.w - 2, 1, "#f4f6fb")            # a white stripe on the red header


def drawers(face):
    """Tool chest front (12 wide): four drawers with chrome handles."""
    for i, y in enumerate((1, 5, 8, 11)):
        face.rect(1, y, face.w - 2, y, "#8f241f")           # drawer seam
        face.rect(face.w // 2 - 2, y + 1, face.w // 2 + 1, y + 1, "#d6dade")   # handle


def scan_screen(face):
    face.rect(1, 1, face.w - 2, face.h - 2, "#0b1020")
    face.rect(2, 2, face.w - 3, face.h - 3, "#12305e")
    face.rect(2, face.h - 4, 4, face.h - 3, "#5ff08a")      # a little bar graph
    face.rect(5, face.h - 5, 6, face.h - 3, "#f2c94c")
    face.rect(7, face.h - 6, 8, face.h - 3, "#e0574f")


def tape(face):
    face.rect(0, face.h // 2, face.w - 1, face.h // 2, "#d9c49a")          # packing tape across the box


def stripes(face):
    for y in range(0, face.h, 4):
        face.rect(0, y, face.w - 1, min(face.h - 1, y + 1), "#1d1e21")      # black hazard bands


def call_button(face):
    face.rect(0, 1, face.w - 1, 3, "#1d1e21")
    face.rect(1, 2, 1, 2, "#5ff08a")


def dock():
    return [
        Cube([-7, 0, -7], [14, 1, 14], "wood", hide=("down",)),                                       # pallet boards
        Cube([-7, 1, -7], [2, 1, 14], "wood"), Cube([-1, 1, -7], [2, 1, 14], "wood"), Cube([5, 1, -7], [2, 1, 14], "wood"),
        Cube([-7, 2, -7], [14, 1, 14], "wood"),
        Cube([-6, 3, -1], [7, 7, 7], "carton", decal={"north": tape, "up": tape, "east": tape}),      # boxes
        Cube([-5, 10, 0], [5, 5, 5], "carton", decal={"north": tape, "up": tape}),
        Cube([3, 3, -6], [3, 13, 3], "hazard", decal={"north": stripes, "east": stripes, "west": stripes, "south": stripes}),  # dock post
        Cube([3, 12, -7], [3, 4, 1], "black", decal={"north": call_button}),                           # call button
    ]


def tuning():
    return [
        Cube([-6, 0, -5], [12, 2, 10], "black", hide=("down",)),                                      # wheels base
        Cube([-6, 2, -5], [12, 13, 10], "pumpred", decal={"north": drawers}, hide=("down",)),         # the chest
        Cube([-6, 15, -5], [12, 1, 10], "steel"),                                                     # steel top
        Cube([-4, 16, 0], [8, 7, 1], "black", decal={"north": scan_screen}, hide=("down",)),          # diagnostic screen
        Cube([-1, 16, 1], [2, 2, 2], "black", hide=("down",)),                                        # its stand
        Cube([2, 16, -4], [3, 1, 2], "steel", hide=("down",)),                                        # a wrench
    ]


def pump():
    return [
        Cube([-6, 0, -5], [12, 2, 10], "black", hide=("down",)),                                      # island base
        Cube([-5, 2, -4], [10, 16, 8], "pumpwhite", decal={"north": pump_front, "south": pump_front}, hide=("down",)),
        Cube([-5, 18, -4], [10, 4, 8], "pumpred", decal={"north": header_front, "south": header_front}),  # red header
        Cube([5, 6, -2], [1, 10, 1], "hose", hide=("down",)),                                         # hose down the side
        Cube([5, 15, -2], [2, 1, 1], "hose"),
        Cube([5, 11, 0], [2, 4, 2], "steel"),                                                         # nozzle in its holster
        Cube([6, 10, 0], [1, 1, 2], "black"),
    ]


BLOCKS = {
    "loading_dock": dict(name="Loading Dock", parts={"": dock()}, box=([-7, 0, -7], [14, 16, 14]), light=0, sound="wood", hardness=1.5, map="#b98a55"),
    "tuning_station": dict(name="Tuning Station", parts={"": tuning()}, box=([-6, 0, -5], [12, 16, 10]), light=2, sound="metal", hardness=2.0, map="#c4352f"),
    "fuel_pump": dict(name="Fuel Pump", parts={"": pump()}, box=([-6, 0, -5], [12, 16, 10]), light=3, sound="metal", hardness=2.0, map="#c4352f"),
}


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    terrain, blocks_rp, lang_lines, shown = {}, {}, [], []
    for key, spec in BLOCKS.items():
        img, geos = S.build(key, spec)
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        with open(os.path.join(RP, "models", "blocks", f"galaxysmp_{key}.geo.json"), "w") as f:
            json.dump(geos[""], f, indent=1)
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        blocks_rp[f"galaxysmp:{key}"] = {"sound": spec["sound"]}
        lang_lines.append(f"tile.galaxysmp:{key}.name={spec['name']}")
        with open(os.path.join(BP, "blocks", f"{key}.json"), "w") as f:
            json.dump(S.block_json(key, spec), f, indent=2)
        shown.append((spec["name"], S.faces_for_preview(spec, "", img, geos[""])))
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)]
    lang += lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        S.preview(shown, prev_path, scale=14)
    print("wrote", len(BLOCKS), "car service blocks")


if __name__ == "__main__":
    main()
