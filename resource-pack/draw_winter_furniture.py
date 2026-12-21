"""Draws the limited Winter Furniture set (winter event, Dec 2026) and writes every file it needs in both packs.

Blocks (front of every model is -z, the north face, which turns to face the player when placed):
  Fireplace        brick fireplace with a stone hearth, a dark-wood mantel and a crackling fire (gives light)
  Decorated Tree   a pine tree about one and a half blocks tall with baubles, lights and a gold star (glows softly)
  Gift Box         a wrapped present with a gold ribbon and a bow
  Snow Globe       a glass globe on a wooden base with a snowy little tree inside

Same texture rules as the Shop Furniture (draw_shop_furniture.py, whose helpers this uses): one texel per model unit,
16 x 16 material tiles placed at their real spot in the block, small palettes, light from the top left.

These are "limited": they have NO crafting recipe. Players get them from the winter gifts (GalaxyLink winter.py) and
the Winter Shop while the winter event runs. Blocks already placed stay for good.

Usage: python3 draw_winter_furniture.py [--preview out.png]
Writes:  resource-pack/src/textures/blocks/galaxysmp_<key>.png, src/models/blocks/galaxysmp_<key>.geo.json,
         behavior-pack/src/blocks/<key>.json; terrain_texture.json, blocks.json and en_US.lang get their entries.
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile, plank_tile, hx, CLEAR

RP, BP = S.RP, S.BP

# ---------------------------------------------------------------- materials
def brick_tile():
    """Red bricks, 4 rows of 4 x 8 bricks with light mortar, offset every other row (like vanilla bricks)."""
    t = [[hx("#9a4a3a")] * 16 for _ in range(16)]
    shades = [hx("#9a4a3a"), hx("#8e4232"), hx("#a65444"), hx("#904636")]
    mortar, mortar_d = hx("#c8b8a6"), hx("#b5a594")
    for y in range(16):
        row = y // 4
        for x in range(16):
            xx = (x + (4 if row % 2 else 0)) % 16
            if y % 4 == 3:
                t[y][x] = mortar_d if x % 3 else mortar
            elif xx % 8 == 7:
                t[y][x] = mortar
            else:
                t[y][x] = shades[(row * 2 + xx // 8 + (y == row * 4)) % 4]
    return t


def flame_tile():
    """Fire for the fireplace opening: a see-through tile with tongues of yellow and orange (alpha test)."""
    t = [[CLEAR] * 16 for _ in range(16)]
    heights = [5, 8, 11, 9, 6, 10, 13, 10, 7, 9, 12, 8, 5, 7, 9, 6]
    for x, h in enumerate(heights):
        for k in range(h):
            y = 15 - k
            c = "#fff1a8" if k < h * 0.35 else "#ffc23a" if k < h * 0.7 else "#f2702a"
            if k == h - 1 and h > 6:
                c = "#d94a1f"
            t[y][x] = hx(c)
    return t


def snow_glass_tile():
    """The globe's glass: clear, a light streak, and a few snowflakes floating inside."""
    t = [row[:] for row in S.glass_tile()]
    for x, y in ((3, 4), (9, 2), (13, 7), (6, 9), (11, 12), (2, 12), (8, 6)):
        t[y][x] = hx("#ffffff")
    return t


MAT.update({
    "brick": brick_tile(),
    "hearth": speckle_tile(["#8a8d92", "#808388", "#94979c", "#76797e"], "hearth"),          # stone hearth
    "soot": speckle_tile(["#2b2524", "#252020", "#322b29", "#1e1a19"], "soot"),             # inside the fireplace
    "mantel": plank_tile(["#5a3a22", "#664429", "#4c311c", "#3f2816"], "mantel"),           # dark oak
    "logwood": speckle_tile(["#6b4a2b", "#5e4025", "#7a5634", "#4f351e"], "logwood"),
    "ember": speckle_tile(["#e8641f", "#d9531a", "#f4903a", "#c4421a"], "ember", (60, 15, 15, 10)),
    "flame": flame_tile(),
    "pine": speckle_tile(["#2f6b3a", "#285f33", "#377843", "#21522b"], "pine", (64, 14, 14, 8)),
    "pine_dark": speckle_tile(["#1f4a29", "#1a4024", "#24552f"], "pine_dark"),
    "bark": speckle_tile(["#6b4a2b", "#5e4025", "#7a5634"], "bark"),
    "pot": speckle_tile(["#a8342c", "#9c2e27", "#b43c33", "#8f2922"], "pot"),
    "star": speckle_tile(["#ffd84a", "#f2c22c", "#ffe880"], "star", (70, 15, 15)),
    "paper": speckle_tile(["#b8242c", "#ad2028", "#c22d35", "#a11c24"], "paper", (78, 10, 8, 4)),   # red wrapping paper
    "ribbon": speckle_tile(["#f2c94c", "#e6b93a", "#f8dc76"], "ribbon", (76, 12, 12)),
    "snowglass": snow_glass_tile(),
    "snow": speckle_tile(["#f4f8fb", "#e8eff4", "#ffffff", "#dbe5ec"], "snow", (70, 12, 12, 6)),
    "base": plank_tile(["#6b4a2b", "#7a5634", "#5e4025", "#4f351e"], "base"),
})
BEVEL.update({"brick", "hearth", "mantel", "pine", "pot", "paper", "ribbon", "base", "snow"})


# ---------------------------------------------------------------- decals
def firebox(face):
    """The fireplace's front opening, seen through: dark soot walls with a glow at the bottom."""
    for y in range(face.h):
        for x in range(face.w):
            if y >= face.h - 2:
                face.px(x, y, "#5a2a18" if (x + y) % 3 else "#7a3a1e")


def mantel_front(face):
    """A thin lighter edge along the mantel's front, and three little gold hooks for stockings."""
    for x in range(face.w):
        face.px(x, 0, "#7a5634")
    for x in (3, 8, 12):
        face.px(x, face.h - 1, "#f2c94c")


def stocking(col):
    """A stocking hanging from the mantel (on the fireplace's brick front)."""
    shape = ["WW.", "CC.", "CC.", "CC.", "CCC", ".CC"]
    def f(face):
        for x0 in (2, 11):
            for dy, row in enumerate(shape):
                for dx, ch in enumerate(row):
                    if ch == "W":
                        face.px(x0 + dx, dy, "#f4f8fb")
                    elif ch == "C":
                        face.px(x0 + dx, dy, col if x0 == 2 else "#2f6b3a")
    return f


BAUBLES = ["#d23a30", "#f2c94c", "#3e7fc4", "#e2e4e5", "#c44fbf"]


def tree_side(seed):
    """Baubles and a string of warm lights on a tier of the tree (each side a bit different)."""
    def f(face):
        k = seed
        for x in range(1, face.w - 1, 3):  # a string of warm lights along the lower edge
            face.px(x, face.h - 2, "#fff3cf" if (x // 3 + seed) % 2 == 0 else "#ffcf5a")
        spots = ((2, 1), (face.w - 3, 0)) if face.w >= 8 else ((face.w // 2, 0),)
        for i, (x, y) in enumerate(spots):
            if 0 <= x < face.w and y < face.h - 3:
                c = BAUBLES[(i + k) % len(BAUBLES)]
                face.px(x, y, c)
                face.px(x, y + 1, S.shade(hx(c), 0.78))
    return f


def tree_top(face):
    """The top of a tier: darker needles under the tier above, a few lights."""
    for x, y in ((1, 1), (face.w - 2, 2), (2, face.h - 2), (face.w - 3, face.h - 2)):
        face.px(x, y, "#fff3cf")


def star_face(face):
    shape = ["..X..", "XXXXX", ".XXX.", ".X.X.", "X...X"]
    for y in range(face.h):
        for x in range(face.w):
            face.px(x, y, CLEAR)
    for y, row in enumerate(shape):
        for x, ch in enumerate(row):
            if ch == "X":
                face.px(x, y, "#ffe880" if y < 2 else "#ffd84a")
    face.px(2, 1, "#fffbe0")


def ribbon_v(face):           # a vertical gold band down the middle of a side
    m = face.w // 2
    for y in range(face.h):
        face.px(m - 1, y, "#f2c94c"); face.px(m, y, "#e6b93a")


def ribbon_cross(face):       # the lid: the two bands crossing
    m, n = face.w // 2, face.h // 2
    for y in range(face.h):
        face.px(m - 1, y, "#f2c94c"); face.px(m, y, "#e6b93a")
    for x in range(face.w):
        face.px(x, n - 1, "#f2c94c"); face.px(x, n, "#e6b93a")


def snowy_top(face):          # snow along the top edge of the globe's base
    for x in range(face.w):
        if x % 3:
            face.px(x, 0, "#f4f8fb")


def plaque(face):             # a little gold plate on the globe's base
    m = face.w // 2
    face.rect(m - 2, 0, m + 1, 0, "#f2c94c")


# ---------------------------------------------------------------- the blocks
def fireplace():
    return [
        Cube([-8, 0, -8], [16, 2, 16], "hearth"),                                           # hearth, sticks out in front
        Cube([-8, 2, -5], [4, 11, 13], "brick", hide=("down",)),                            # left pillar
        Cube([4, 2, -5], [4, 11, 13], "brick", hide=("down",)),                             # right pillar
        Cube([-4, 9, -5], [8, 4, 13], "brick", hide=("down", "up"), decal={"north": stocking("#c4352f")}),   # over the opening
        Cube([-4, 2, 3], [8, 7, 5], "soot", hide=("down", "up"), decal={"north": firebox}),  # back of the firebox
        Cube([-4, 8, -5], [8, 1, 8], "soot", hide=("up", "north", "south", "east", "west")),  # firebox ceiling
        Cube([-3, 2, -1], [6, 1, 2], "logwood", hide=("down",)),                             # logs
        Cube([-2, 3, 0], [4, 1, 2], "logwood", hide=("down",)),
        Cube([-3, 2, 1], [6, 1, 1], "ember", hide=("down",)),
        Cube([-3, 3, -1], [6, 5, 1], "flame", hide=("up", "down", "east", "west"), bevel=False),   # the fire (see-through tile)
        Cube([-8, 13, -7], [16, 2, 15], "mantel", decal={"north": mantel_front}),            # mantel shelf
        Cube([-7, 15, 3], [14, 1, 5], "brick", hide=("down",)),                              # chimney breast lip
    ]


def tree():
    c = [Cube([-4, 0, -4], [8, 3, 8], "pot", hide=("down",)),
         Cube([-1, 3, -1], [2, 2, 2], "bark", hide=("down", "up"))]
    tiers = [(5, 14, 5), (10, 12, 5), (15, 8, 5), (20, 4, 3)]   # (bottom y, width, height)
    for i, (y, w, h) in enumerate(tiers):
        h0 = -w // 2
        side = {f: tree_side(i * 2 + j) for j, f in enumerate(("north", "east", "south", "west"))}
        side["up"] = tree_top
        c.append(Cube([h0, y, h0], [w, h, w], "pine", decal=side, mats={"down": "pine_dark"}))
    c.append(Cube([-1, 23, -1], [2, 1, 2], "star", hide=("down",)))
    c.append(Cube([-2.5, 24, 0], [5, 5, 0.5], "star", decal={"north": star_face, "south": star_face},
                  hide=("up", "down", "east", "west"), bevel=False))
    return c


def gift_box():
    side = {"north": ribbon_v, "south": ribbon_v, "east": ribbon_v, "west": ribbon_v}
    return [Cube([-5, 0, -5], [10, 7, 10], "paper", decal=dict(side, up=ribbon_cross), hide=("down",)),
            Cube([-3, 7, -1], [2, 2, 2], "ribbon", hide=("down",)),     # the bow's two loops
            Cube([1, 7, -1], [2, 2, 2], "ribbon", hide=("down",)),
            Cube([-1, 7, -1], [2, 1, 2], "ribbon", hide=("down",))]


def snow_globe():
    return [Cube([-4, 0, -4], [8, 2, 8], "base", decal={"north": plaque}, hide=("down",)),
            Cube([-3, 2, -3], [6, 1, 6], "snow", hide=("down",)),
            Cube([-1, 3, -1], [2, 2, 2], "pine", hide=("down",)),
            Cube([-0.5, 5, -0.5], [1, 1, 1], "pine", hide=("down",)),
            Cube([-4, 2, -4], [8, 8, 8], "snowglass", hide=("down",), bevel=False)]


BLOCKS = {
    "fireplace": dict(name="Fireplace", parts={"": fireplace()}, box=([-8, 0, -8], [16, 16, 16]), light=13, sound="stone",
                      hardness=2.0, map="#9a4a3a"),
    "decorated_tree": dict(name="Decorated Tree", parts={"": tree()}, box=([-7, 0, -7], [14, 16, 14]), light=8, sound="grass",
                           hardness=0.8, map="#2f6b3a"),
    "gift_box": dict(name="Gift Box", parts={"": gift_box()}, box=([-5, 0, -5], [10, 9, 10]), light=0, sound="wood",
                     hardness=0.5, map="#b8242c"),
    "snow_globe": dict(name="Snow Globe", parts={"": snow_globe()}, box=([-4, 0, -4], [8, 10, 8]), light=4, sound="glass",
                       hardness=0.5, map="#e8eff4"),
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
        S.preview(shown, prev_path, scale=10)
    print("wrote", len(BLOCKS), "winter blocks")


if __name__ == "__main__":
    main()
