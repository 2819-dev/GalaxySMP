"""Draws the hotel set (GalaxyLink hotels.py) and writes every file it needs in both packs.

Front Desk      a reception counter: a dark oak front, a quartz top and a small gold bell. Tap it to check in.
Key Card Lock   a flat black card reader for the wall next to a room's door, with one light: green while the room is free,
                red while it's taken (the "galaxysmp:taken" state, set by GalaxyLink).
Key Card        the item guests get (no recipe: only a hotel hands them out). A navy card with a white stripe.

Same texture rules as the Home Furniture (draw_home_furniture.py, whose block files this uses).

Usage: python3 draw_hotel.py [--preview out.png]
"""
import json
import os
import sys

from PIL import Image

import draw_home_furniture as H
import draw_shop_furniture as S
from draw_shop_furniture import Cube

RP, BP = S.RP, S.BP


def panel(face):                # one sunk panel on the front of the desk
    face.rect(2, 2, face.w - 3, 2, "#45301e")
    face.rect(2, face.h - 3, face.w - 3, face.h - 3, "#684830")


def desk():
    return [
        Cube([-7, 0, -6], [14, 2, 14], "black", hide=("down",)),
        Cube([-8, 2, -7], [16, 12, 15], "oak_d", decal={"north": panel}, hide=("down",)),
        Cube([-8, 14, -8], [16, 2, 16], "quartz"),
        Cube([2, 16, -5], [4, 1, 4], "black", hide=("down",)),       # the bell
        Cube([3, 17, -4], [2, 1, 2], "gold", hide=("down",)),
    ]


def lock(taken):
    def reader(face):
        m = face.w // 2
        face.rect(m - 1, 1, m, 1, "#e0574f" if taken else "#6fcf72")          # the light
        face.rect(1, face.h - 3, face.w - 2, face.h - 3, "#6b7078")          # the card slot
    return [Cube([-2, 5, 7], [4, 7, 1], "black", decal={"north": reader}, hide=("south",))]


BLOCKS = {
    "hotel_desk": dict(name="Front Desk", parts={"": desk()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="wood", hardness=1.5, map="#5e4129",
                       recipe=(["GQQ", "PBP", "PPP"], {"G": "minecraft:gold_ingot", "Q": "minecraft:quartz_slab", "B": "minecraft:book",
                                                       "P": "minecraft:dark_oak_planks"}, 1)),
    "key_card_lock": dict(name="Key Card Lock", parts={"": lock(False), "taken": lock(True)}, toggle=("galaxysmp:taken", False, "taken"),
                          box=None, select=([-2, 5, 6], [4, 7, 2]), light=0, sound="metal", hardness=1.0, map="#2a2c30",
                          recipe=(["I", "R", "I"], {"I": "minecraft:iron_ingot", "R": "minecraft:redstone"}, 2)),
}


def card_item():
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = img.load()
    for y in range(4, 13):
        for x in range(1, 15):
            if (x in (1, 14)) and (y in (4, 12)):
                continue
            edge = x in (1, 14) or y in (4, 12)
            px[x, y] = (18, 33, 74, 255) if edge else (36, 87, 235, 255) if y < 8 else (30, 74, 206, 255)
    for x in range(2, 14):
        px[x, 6] = (233, 238, 250, 255)
    for x, y in ((3, 9), (4, 9), (3, 10), (4, 10)):     # the chip
        px[x, y] = (242, 201, 76, 255)
    return img


CARD = {"format_version": "1.21.40", "minecraft:item": {
    "description": {"identifier": "galaxysmp:room_key", "menu_category": {"category": "none"}},
    "components": {"minecraft:icon": {"textures": {"default": "galaxysmp_room_key"}}, "minecraft:display_name": {"value": "Key Card"},
                   "minecraft:max_stack_size": 1, "minecraft:use_modifiers": {"use_duration": 0.05},
                   "minecraft:cooldown": {"category": "galaxysmp_room_key", "duration": 0.5}}}}


def main():
    H.BLOCKS = BLOCKS       # the home furniture's writer does the rest (models, blocks, recipes, names)
    H.main()
    card_item().save(os.path.join(RP, "textures", "items", "galaxysmp_room_key.png"))
    with open(os.path.join(BP, "items", "room_key.json"), "w") as f:
        json.dump(CARD, f, indent=2)
    S.merge_json(os.path.join(RP, "textures", "item_texture.json"), "texture_data", {"galaxysmp_room_key": {"textures": "textures/items/galaxysmp_room_key"}})


if __name__ == "__main__":
    main()
