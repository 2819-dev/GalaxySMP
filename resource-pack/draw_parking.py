"""Draws the parking blocks and writes every file they need in both packs (GalaxyLink parking.py).

Parking Meter         a grey post with a dark head: a small screen and a green lamp. The city's: staff place them by a street.
Parking Pay Station   a blue kiosk with a white P and a ticket screen. One runs a whole garage or parking lot: sold at the
                      DMV for a player's own plot, and staff use it for the city's garages.
No Parking Sign       a red ring with a crossed-out P on a post. Staff only: police can ticket and tow cars near it.

Same texture rules as the Shop Furniture (draw_shop_furniture.py): one texel per model unit, small palettes, one clear
shape. Front is -z (north), which turns to face the player when placed. No crafting recipe for any of them.

Usage: python3 draw_parking.py [--preview out.png]
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile

RP, BP = S.RP, S.BP

MAT.update({
    "post": speckle_tile(["#7d838b", "#777d85", "#838991"], "post"),
    "meterhead": speckle_tile(["#3a3f47", "#363b43", "#3e434b"], "meterhead"),
    "kioskblue": speckle_tile(["#2457eb", "#2252df", "#285cf0"], "kioskblue"),
    "signwhite": speckle_tile(["#eef0f2", "#eaecee", "#f2f4f6"], "signwhite"),
})
BEVEL.update({"kioskblue"})

RED, INK, PAPER = "#cf2e2e", "#23262b", "#f4f6fb"


def letter_p(face, x, y, col):
    """A 4 x 6 capital P with its top left at x, y."""
    face.rect(x, y, x, y + 5, col)
    face.rect(x + 1, y, x + 2, y, col)
    face.rect(x + 1, y + 3, x + 2, y + 3, col)
    face.rect(x + 3, y + 1, x + 3, y + 2, col)


def meter_front(face):
    face.rect(1, 1, face.w - 2, 3, "#bfe3c8")                 # the screen
    face.rect(2, 5, face.w - 3, 5, "#15171a")                 # coin slot


def lamp(face):
    face.rect(0, 0, face.w - 1, face.h - 1, "#3ecf6e")


def kiosk_front(face):
    letter_p(face, 3, 2, PAPER)
    face.rect(2, 10, face.w - 3, 13, "#16264d")               # ticket screen
    face.rect(3, 11, face.w - 4, 11, "#8fd0ff")
    face.rect(3, 16, face.w - 4, 16, "#16264d")               # ticket slot


def no_parking(face):
    n = face.w - 1
    for x in range(face.w):
        for y in range(face.h):
            d = ((x - n / 2) ** 2 + (y - n / 2) ** 2) ** 0.5
            if 4.6 <= d <= 6.2:
                face.px(x, y, RED)
    letter_p(face, 4, 3, INK)
    for i in range(2, n - 1):                                 # the slash, over the P
        face.px(n - i, i, RED)


def meter():
    return [
        Cube([-1, 0, -1], [2, 14, 2], "post", hide=("down",)),
        Cube([-3, 14, -2], [6, 8, 4], "meterhead", decal={"north": meter_front}),
        Cube([-1, 22, -1], [2, 1, 2], "meterhead", decal={f: lamp for f in ("north", "south", "east", "west", "up")}, hide=("down",)),
    ]


def station():
    return [
        Cube([-5, 0, -3], [10, 1, 6], "meterhead", hide=("down",)),
        Cube([-5, 1, -3], [10, 21, 6], "kioskblue", decal={"north": kiosk_front}, hide=("down",)),
        Cube([-6, 22, -4], [12, 1, 8], "meterhead"),
    ]


def sign():
    return [
        Cube([-1, 0, 0], [2, 26, 2], "post", hide=("down",)),
        Cube([-6, 14, -1], [12, 12, 1], "signwhite", decal={"north": no_parking}),
    ]


BLOCKS = {
    "parking_meter": dict(name="Parking Meter", parts={"": meter()}, box=([-3, 0, -2], [6, 16, 4]), light=0, sound="metal", hardness=2.0, map="#7d838b"),
    "parking_station": dict(name="Parking Pay Station", parts={"": station()}, box=([-5, 0, -3], [10, 16, 6]), light=3, sound="metal", hardness=2.0, map="#2457eb"),
    "no_parking_sign": dict(name="No Parking Sign", parts={"": sign()}, box=([-6, 0, -1], [12, 16, 3]), light=0, sound="metal", hardness=2.0, map="#eef0f2"),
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
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)] + lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        S.preview(shown, prev_path, scale=14)
    print("wrote", len(BLOCKS), "parking blocks")


if __name__ == "__main__":
    main()
