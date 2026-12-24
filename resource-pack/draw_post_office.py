"""Draws the Mailbox (Post Office) and writes every file it needs in both packs.

Mailbox   a street mail drop box in GalaxySMP blue on four short navy legs, with a rounded top, a pull-down letter
          slot and a white envelope on the front. Tapping one opens the Post Office
          (GalaxyLink postoffice.py): read letters, pick up parcels, send letters and items to any player, even offline.

Same texture rules as the Shop Furniture (draw_shop_furniture.py, whose helpers this uses): one texel per model unit,
16 x 16 material tiles placed at their real spot in the block, small palettes, light from the top left.
The front of the model is -z (north), which turns to face the player when placed.

No crafting recipe: staff place Mailboxes in Post Offices (Creative inventory, or /give @s galaxysmp:mailbox).

Usage: python3 draw_post_office.py [--preview out.png]
Writes:  resource-pack/src/textures/blocks/galaxysmp_mailbox.png, src/models/blocks/galaxysmp_mailbox.geo.json,
         behavior-pack/src/blocks/mailbox.json; terrain_texture.json, blocks.json and en_US.lang get their entries.
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile

RP, BP = S.RP, S.BP

MAT.update({
    "mailblue": speckle_tile(["#2457eb", "#2150d9", "#2a5ff2", "#1d48c4"], "mailblue", (74, 12, 10, 4)),
    "navy": speckle_tile(["#16234a", "#131f42", "#1b2a55", "#101a38"], "navy"),
})
BEVEL.update({"mailblue", "navy"})


# ---------------------------------------------------------------- decals
def envelope(face, x0, y0):
    """A small white envelope (5 x 3) with its flap."""
    for y in range(3):
        for x in range(5):
            face.px(x0 + x, y0 + y, "#f4f6fb")
    face.px(x0 + 1, y0, "#b9c6e8"); face.px(x0 + 3, y0, "#b9c6e8"); face.px(x0 + 2, y0 + 1, "#b9c6e8")


def front(face):
    """A plain dark letter slot, and the envelope under it."""
    face.rect(2, 2, face.w - 3, 2, "#0b1020")
    envelope(face, (face.w - 5) // 2 + 1, 5)


# ---------------------------------------------------------------- the block
def mailbox():
    c = []
    for x, z in ((-6, -5), (4, -5), (-6, 3), (4, 3)):
        c.append(Cube([x, 0, z], [2, 3, 2], "navy", hide=("down", "up")))
    c.append(Cube([-6, 3, -5], [12, 9, 10], "mailblue",
                  decal={"north": front}))
    c.append(Cube([-5, 12, -4], [10, 2, 8], "mailblue", hide=("down",)))
    return c


BLOCKS = {
    "mailbox": dict(name="Mailbox", parts={"": mailbox()}, box=([-6, 0, -5], [12, 15, 10]), light=0, sound="metal",
                    hardness=1.5, map="#2457eb"),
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
    print("wrote", len(BLOCKS), "post office blocks")


if __name__ == "__main__":
    main()
