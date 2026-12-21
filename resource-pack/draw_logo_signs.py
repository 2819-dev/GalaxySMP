"""Draws the Logo Sign, Logo Banner and Hanging Logo Sign, and writes every file they need in both packs.

These are the pieces a player places at the top right corner of a sign. Each is a small blank panel with a blue picture
mark; once a size and a picture are picked, GalaxyLink (logosigns.py) puts the real sign in its place.
Same texture rules as the Shop Furniture (draw_shop_furniture.py). The front of a model is -z (north).

Usage: python3 draw_logo_signs.py [--preview out.png]
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, plank_tile, speckle_tile

RP, BP = S.RP, S.BP
MAT.update({
    "logotrim": speckle_tile(["#2b2f38", "#272b33", "#30343e", "#23262e"], "logotrim"),
    "logopanel": speckle_tile(["#f1f3f7", "#eceff4", "#f6f7fa", "#e6e9ef"], "logopanel", (80, 9, 8, 3)),
    "logocloth": speckle_tile(["#e9e4d8", "#e3ddcf", "#efeadf", "#dbd4c4"], "logocloth", (66, 14, 12, 8)),
    "logorod": plank_tile(["#5a3d24", "#52371f", "#64452a", "#45301c"], "logorod"),
    "logochain": speckle_tile(["#4a4f5c", "#3d424e", "#585e6c", "#343842"], "logochain"),
})
BEVEL.update({"logotrim"})

MARK = ["bbbbbbbb",      # a picture: a frame with a sun and two hills
        "b......b",
        "b.y....b",
        "b....g.b",
        "b.g.gggb",
        "bgggGggb",
        "bbbbbbbb"]
TONE = {"b": "#2457eb", "y": "#f5b800", "g": "#5b8cff", "G": "#2457eb"}


def mark(top):
    def f(face):
        x0 = (face.w - 8) // 2
        for y, row in enumerate(MARK):
            for x, c in enumerate(row):
                if c != ".":
                    face.px(x0 + x, top + y, TONE[c])
    return f


def folds(face):
    for x in range(1, face.w, 4):
        for y in range(face.h):
            face.px(x, y, "#d3cbb9")
    for x in range(face.w):
        face.px(x, face.h - 2, "#c3baa6")
    mark(3)(face)


def sign():
    return [Cube([-8, 0, 6], [16, 16, 2], "logotrim"), Cube([-7, 1, 5], [14, 14, 1], "logopanel", decal={"north": mark(3)})]


def banner():
    return [Cube([-8, 14, 5], [16, 2, 2], "logorod"), Cube([-7, 0, 6], [14, 14, 1], "logocloth", decal={"north": folds})]


def hanging():
    c = [Cube([-6, 12, -1], [1, 4, 1], "logochain"), Cube([5, 12, -1], [1, 4, 1], "logochain"), Cube([-8, 0, -1], [16, 12, 2], "logotrim")]
    c.append(Cube([-7, 1, -2], [14, 10, 1], "logopanel", decal={"north": mark(1)}))
    c.append(Cube([-7, 1, 1], [14, 10, 1], "logopanel", decal={"south": mark(1)}))
    return c


W, P, F, T, I = "minecraft:white_wool", "minecraft:oak_planks", "minecraft:frame", "minecraft:stick", "minecraft:iron_ingot"
BLOCKS = {
    "logo_sign": dict(name="Logo Sign", parts={"": sign()}, box=([-8, 0, 5], [16, 16, 3]), light=0, sound="wood", hardness=0.6, map="#eceff4",
                      recipe=(["PPP", "PFP", " T "], {"P": P, "F": F, "T": T}, 1)),
    "logo_banner": dict(name="Logo Banner", parts={"": banner()}, box=([-8, 0, 5], [16, 16, 3]), light=0, sound="cloth", hardness=0.5, map="#e9e4d8",
                        recipe=(["TTT", "WFW", "WWW"], {"W": W, "F": F, "T": T}, 1)),
    "hanging_logo_sign": dict(name="Hanging Logo Sign", parts={"": hanging()}, box=([-8, 0, -2], [16, 16, 4]), light=0, sound="wood", hardness=0.6, map="#2b2f38",
                              recipe=(["I I", "PFP", "PFP"], {"P": P, "F": F, "I": I}, 1)),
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
        with open(os.path.join(BP, "recipes", f"{key}.json"), "w") as f:
            json.dump(S.recipe_json(key, spec), f, indent=2)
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
    print("wrote", len(BLOCKS), "logo sign pieces")


if __name__ == "__main__":
    main()
