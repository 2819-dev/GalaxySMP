"""Draws the ATM and the Bank Counter (banks in game) and writes every file they need in both packs.

ATM           a free-standing cash machine in GalaxySMP navy and blue: a lit screen in a dark bezel, a keypad shelf,
              a card slot and a cash slot. Tapping one opens the ATM (GalaxyLink bank.py): take out and put in cash,
              send money, cards.
Bank Counter  a teller's counter for bank branches: a navy front with a blue band, a stone top, and a glass screen
              with a teller window. Tapping one opens the bank at that branch (cash, cards, loans, change bank).

Same texture rules as the Shop Furniture (draw_shop_furniture.py, whose helpers this uses): one texel per model unit,
16 x 16 material tiles placed at their real spot in the block, small palettes, light from the top left.
The front of each model is -z (north), which turns to face the player when placed.

No crafting recipe: staff place them in banks (Creative inventory, or /give @s galaxysmp:atm, galaxysmp:bank_counter).

Usage: python3 draw_bank.py [--preview out.png]
Writes:  resource-pack/src/textures/blocks/galaxysmp_<atm|bank_counter>.png, src/models/blocks/galaxysmp_<..>.geo.json,
         behavior-pack/src/blocks/<..>.json; terrain_texture.json, blocks.json and en_US.lang get their entries.
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile

RP, BP = S.RP, S.BP

MAT.update({
    "banknavy": speckle_tile(["#1b2a55", "#18264d", "#1f305e", "#152147"], "banknavy"),
    "bankblue": speckle_tile(["#2457eb", "#2150d9", "#2a5ff2", "#1d48c4"], "bankblue", (74, 12, 10, 4)),
    "marble": speckle_tile(["#e9ebee", "#e3e5e9", "#f0f2f4", "#d9dce1"], "marble", (78, 10, 8, 4)),
})
BEVEL.update({"banknavy", "bankblue", "marble"})


# ---------------------------------------------------------------- decals
def atm_front(face):
    """The front of the machine (12 wide, 15 high): the blue header band, the screen, the card slot and the cash slot."""
    w = face.w
    face.rect(0, 0, w - 1, 1, "#2457eb")                 # header band
    face.rect(w // 2 - 1, 0, w // 2, 1, "#f4f6fb")       # a small white mark in it
    face.rect(1, 3, w - 2, 8, "#0b1020")                 # screen bezel
    face.rect(2, 4, w - 3, 7, "#1d4fd6")                 # the lit screen
    face.rect(3, 5, w - 5, 5, "#9cc0ff")                 # a line of text
    face.rect(3, 6, w - 7, 6, "#6f9cf5")
    face.rect(w - 4, 6, w - 3, 6, "#f4f6fb")             # an on-screen button
    face.rect(w - 4, 9, w - 2, 9, "#0b1020")             # card slot
    face.px(w - 5, 9, "#4fd38a")                        # its green light
    face.rect(2, 13, w - 3, 13, "#0b1020")               # cash slot
    face.rect(3, 12, w - 4, 12, "#2a3a6a")


def atm_side(face):
    for y in range(2, face.h - 1, 3):
        face.rect(2, y, face.w - 3, y, "#16234a")


def keypad_top(face):
    for y in range(1, face.h - 1, 2):
        for x in range(1, face.w - 1, 2):
            face.px(x, y, "#c9cdd3")
    face.px(face.w - 2, face.h - 2, "#4fd38a")
    face.px(face.w - 2, 1, "#e0574f")


def counter_front(face):
    """The customer side of the counter: a blue band near the top and a thin chrome line under it."""
    w = face.w
    face.rect(0, 1, w - 1, 2, "#2457eb")
    face.rect(0, 3, w - 1, 3, "#c9cdd3")
    for x in range(3, w - 2, 5):
        face.rect(x, 6, x, face.h - 2, "#16234a")      # panel seams


def counter_back(face):
    """The teller's side: a cash drawer and a shelf."""
    face.rect(3, 2, face.w - 4, 4, "#16234a")
    face.rect(face.w // 2 - 1, 3, face.w // 2, 3, "#c9cdd3")
    face.rect(1, 8, face.w - 2, 8, "#16234a")


def glass_window(face):
    """The glass screen, seen from the front: a slot at the bottom for passing money through."""
    face.rect(4, face.h - 1, face.w - 5, face.h - 1, (0, 0, 0, 0))


# ---------------------------------------------------------------- the blocks
def atm():
    return [
        Cube([-6, 0, -4], [12, 1, 9], "banknavy", hide=("down",)),                                   # plinth
        Cube([-6, 1, -3], [12, 15, 8], "banknavy", decal={"north": atm_front, "east": atm_side, "west": atm_side}, hide=("down",)),
        Cube([-5, 5, -6], [10, 1, 3], "steel", decal={"up": keypad_top}),                          # keypad shelf
        Cube([-6, 15, -4], [12, 1, 1], "bankblue", hide=("down",)),                                # a lip over the screen
    ]


def bank_counter():
    pane = ("east", "west", "up", "down")
    return [
        Cube([-8, 0, -6], [16, 1, 13], "black", hide=("down",)),
        Cube([-8, 1, -7], [16, 10, 15], "banknavy", decal={"north": counter_front, "south": counter_back}, hide=("down",)),
        Cube([-8, 11, -8], [16, 1, 16], "marble"),
        Cube([-8, 12, -1], [1, 4, 1], "chrome", hide=("down",)), Cube([7, 12, -1], [1, 4, 1], "chrome", hide=("down",)),
        Cube([-7, 13, -1], [14, 3, 1], "glass", hide=pane, decal={"north": glass_window, "south": glass_window}),
        Cube([-7, 15, -1], [14, 1, 1], "chrome", hide=("down",)),
        Cube([3, 12, -6], [2, 1, 2], "gold", hide=("down",)),                                      # a service bell
    ]


BLOCKS = {
    "atm": dict(name="ATM", parts={"": atm()}, box=([-6, 0, -6], [12, 16, 11]), light=4, sound="metal", hardness=2.0, map="#1b2a55"),
    "bank_counter": dict(name="Bank Counter", parts={"": bank_counter()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="stone", hardness=2.0, map="#1b2a55"),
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
    print("wrote", len(BLOCKS), "bank blocks")


if __name__ == "__main__":
    main()
