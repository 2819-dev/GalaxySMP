"""Draws the limited Holiday Furniture (holiday events, GalaxyLink holidays.py) and writes every file it needs in both packs.

Blocks (front of every model is -z, the north face, which turns to face the player when placed):
  Firework Crate    New Year's: a wooden crate packed with rockets
  Rose Vase         Valentine's Day: a glass vase with red roses
  Easter Basket     Easter: a woven basket with a handle, full of painted eggs
  Painted Egg       Easter: a big egg painted with stripes and dots
  Apples & Honey    Rosh Hashanah: a plate of apples and a jar of honey
  Sukkah Lantern    Sukkot: a warm lantern with a gold frame (gives light)
  Menorah           Chanukah: a gold menorah, all nine candles lit (gives light)
  Dreidel           Chanukah: a wooden dreidel with Nun, Gimel, Hei and Shin
  Fruit Bowl        Tu BiShvat: a wooden bowl of pomegranates, figs, dates and grapes
  Purim Basket      Purim: Mishloach Manot, a basket of hamantaschen and treats with a bow
  Seder Plate       Pesach: a silver plate with the six foods, and matzah beside it
  Cheesecake        Shavuot: a tall cheesecake with berries on top

Same texture rules as the Shop and Winter Furniture (draw_shop_furniture.py, whose helpers this uses): one texel per
model unit, 16 x 16 material tiles placed at their real spot in the block, small palettes, light from the top left.

These are "limited": they have NO crafting recipe. Players get them from the holiday gifts and the Holiday Shop
while that holiday runs. Blocks already placed stay for good.

Usage: python3 draw_holiday_furniture.py [--preview out.png]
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
def wicker_tile(pal):
    """Woven basket: short over-and-under strands in a checker of light and dark."""
    a, b, c = [hx(x) for x in pal]
    t = [[a] * 16 for _ in range(16)]
    for y in range(16):
        for x in range(16):
            band, cell = y // 2, x // 3
            t[y][x] = a if (band + cell) % 2 else b
            if y % 2 == 1 and x % 3 == 2:
                t[y][x] = c
    return t


def tinted_glass(col):
    """See-through glass with a light tint and a streak (vases and jars)."""
    t = [[CLEAR] * 16 for _ in range(16)]
    tint = hx(col)[:3] + (110,)
    for y in range(16):
        for x in range(16):
            if (x + y) % 5 == 0:
                t[y][x] = tint
    for k in range(4):
        t[3 + k][11 - k] = hx("#eef8fa")
    return t


MAT.update({
    "crate": plank_tile(["#a77d4a", "#b58b56", "#946b3c", "#7c5830"], "crate"),
    "crate_dark": speckle_tile(["#6b4a2b", "#5e4025", "#7a5634"], "crate_dark"),
    "rocket_r": speckle_tile(["#d23a30", "#c1322a", "#e0473c"], "rocket_r"),
    "rocket_b": speckle_tile(["#3e7fc4", "#3573b5", "#4a8dd2"], "rocket_b"),
    "rocket_g": speckle_tile(["#3f9b4a", "#378a41", "#4aab55"], "rocket_g"),
    "rocket_y": speckle_tile(["#f2c94c", "#e6b93a", "#f8dc76"], "rocket_y"),
    "fuse": speckle_tile(["#4a4a4a", "#3f3f3f", "#565656"], "fuse"),
    "vase": tinted_glass("#cfe8ef"),
    "water": speckle_tile(["#7fb6d9", "#74abce", "#8ac1e3"], "water"),
    "stem": speckle_tile(["#3f8a3a", "#367c32", "#4a9944"], "stem"),
    "rose": speckle_tile(["#c4202c", "#b01a26", "#d92c38", "#9c1520"], "rose"),
    "wicker": wicker_tile(["#c9a065", "#b38a52", "#9c7441"]),
    "wicker_dark": wicker_tile(["#a77d4a", "#946b3c", "#7c5830"]),
    "grass": speckle_tile(["#7cc45a", "#6fb54f", "#8ad366", "#5fa242"], "egg_grass"),
    "egg_pink": speckle_tile(["#f29ac0", "#ec8db6", "#f7a9ca"], "egg_pink", (80, 10, 10)),
    "egg_blue": speckle_tile(["#8fc8f2", "#83bdea", "#9dd3f8"], "egg_blue", (80, 10, 10)),
    "egg_yellow": speckle_tile(["#f7de6e", "#f0d35c", "#fbe78a"], "egg_yellow", (80, 10, 10)),
    "egg_mint": speckle_tile(["#9be3c4", "#8ed8b8", "#aaedd0"], "egg_mint", (80, 10, 10)),
    "egg_lilac": speckle_tile(["#c6a6ef", "#ba98e6", "#d2b5f5"], "egg_lilac", (80, 10, 10)),
    "plate": speckle_tile(["#eef0f2", "#e6e8eb", "#f6f7f8", "#dcdfe3"], "plate", (78, 10, 8, 4)),
    "silver": speckle_tile(["#c9cdd3", "#bec2c8", "#d6dade", "#b2b6bc"], "silver"),
    "apple": speckle_tile(["#d23a30", "#c1322a", "#e0473c", "#b02b26"], "apple2"),
    "honey": speckle_tile(["#f0a92a", "#e69a1e", "#f6b940", "#d98b16"], "honey"),
    "jar": tinted_glass("#f6d58a"),
    "lid": speckle_tile(["#c4352f", "#bb302a", "#cd3e37"], "lid"),
    "gold": speckle_tile(["#f2c94c", "#e6b93a", "#f8dc76", "#d4a62c"], "gold2"),
    "glow": speckle_tile(["#ffe9a8", "#ffde84", "#fff2c8"], "glow", (70, 18, 12)),
    "candle": speckle_tile(["#f4f1e8", "#ebe7dc", "#fbf9f3"], "candle", (80, 12, 8)),
    "flame": speckle_tile(["#ff9a2a", "#ffc23a", "#f2702a"], "flame2", (55, 30, 15)),
    "dreidel": plank_tile(["#3e6fc4", "#4a7dd2", "#3462b3", "#2a529c"], "dreidel"),
    "bowl": plank_tile(["#8a5a35", "#9b6a40", "#7a4e2d", "#6e4428"], "bowl"),
    "pomegranate": speckle_tile(["#b3202c", "#a11a26", "#c42a36"], "pomegranate"),
    "fig": speckle_tile(["#6b3a6e", "#5e3262", "#784379"], "fig"),
    "date": speckle_tile(["#7a4a22", "#6b3f1c", "#8a5529"], "date"),
    "grape": speckle_tile(["#8fbf4a", "#82b03f", "#9ccc58"], "grape"),
    "pastry": speckle_tile(["#e0a958", "#d39a48", "#ebb86a", "#c88d3c"], "pastry"),
    "jam": speckle_tile(["#5a1f3c", "#4e1a34", "#672646"], "jam"),
    "ribbon": speckle_tile(["#8e4fd0", "#8045c2", "#9b5cdc"], "ribbon_p"),
    "cookie": speckle_tile(["#c98a3d", "#b97a33", "#d89b4b", "#5a3a1e"], "cookie2"),
    "matzah": speckle_tile(["#e8cf9c", "#dcc08a", "#f0dcae", "#b8935a"], "matzah", (64, 14, 12, 10)),
    "egg_white": speckle_tile(["#f1ece2", "#e9e3d7", "#f7f3ec"], "egg_white", (80, 10, 10)),
    "bone": speckle_tile(["#e8dcc4", "#dccfb5", "#f0e6d2"], "bone", (80, 10, 10)),
    "herb": speckle_tile(["#4f9a30", "#438a28", "#5fae3a"], "herb"),
    "charoset": speckle_tile(["#7a4a2a", "#6b3f22", "#8a5632"], "charoset"),
    "crust": speckle_tile(["#b98a4f", "#a87b43", "#c99a5d"], "crust"),
    "cream": speckle_tile(["#fbf3dc", "#f5ebcd", "#fffae9"], "cream", (80, 12, 8)),
    "berry": speckle_tile(["#c4202c", "#a81a26", "#d92c38"], "berry"),
    "dark": speckle_tile(["#2b2524", "#252020", "#322b29"], "dark2"),
})
BEVEL.update({"crate", "rocket_r", "rocket_b", "rocket_g", "rocket_y", "wicker", "wicker_dark", "plate", "silver", "lid",
              "gold", "dreidel", "bowl", "pastry", "matzah", "crust", "cream"})


# ---------------------------------------------------------------- decals
def crate_front(face):         # dark boards round the edge, and a stencilled star
    for x in range(face.w):
        face.px(x, 0, "#6b4a2b"); face.px(x, face.h - 1, "#5e4025")
    m, n = face.w // 2, face.h // 2
    for dx, dy in ((0, -2), (0, -1), (-2, 0), (-1, 0), (0, 0), (1, 0), (2, 0), (0, 1), (-1, 2), (1, 2)):
        face.px(m + dx, n + dy, "#3a2a18")


def rocket_band(col):          # a white band near the top of a rocket
    def f(face):
        for x in range(face.w):
            face.px(x, 1, "#f4f1e8")
            face.px(x, 2, col)
    return f


def stripes(cols):             # painted egg: coloured bands and a row of dots
    def f(face):
        for i, y in enumerate(range(1, face.h, 3)):
            c = cols[i % len(cols)]
            for x in range(face.w):
                face.px(x, y, c)
        for x in range(1, face.w, 3):
            if face.h > 4:
                face.px(x, face.h // 2 + 1, "#ffffff")
    return f


def egg_band(col):             # one painted band round a small egg
    def f(face):
        for x in range(face.w):
            face.px(x, face.h // 2, col)
    return f


def jar_label(face):           # a paper label with a little bee-yellow honeycomb
    for x in range(face.w):
        for y in range(1, 3):
            face.px(x, y, "#f4ecd8")
    face.px(face.w // 2, 2, "#e69a1e")


def lantern_pane(face):        # gold frame bars over the glowing panes
    for y in range(face.h):
        face.px(0, y, "#d4a62c"); face.px(face.w - 1, y, "#d4a62c")
    for x in range(face.w):
        face.px(x, face.h // 2, "#e6b93a")


LETTERS = {   # 4 x 5 pixel Hebrew letters for the dreidel's sides
    "nun": ["XXX.", "..X.", "..X.", "..X.", "XXX."],
    "gimel": [".XX.", "..X.", "..X.", ".XXX", ".X.X"],
    "hei": ["XXXX", "...X", "X..X", "X..X", "X..X"],
    "shin": ["X.X.X", "X.X.X", "X.X.X", "XX.XX", "XXXX."],
}


def letter(name):
    def f(face):
        rows = LETTERS[name]
        x0, y0 = (face.w - len(rows[0])) // 2, (face.h - len(rows)) // 2
        for dy, row in enumerate(rows):
            for dx, ch in enumerate(row):
                if ch == "X":
                    face.px(x0 + dx, y0 + dy, "#f2c94c")
    return f


def filling(face):             # the jam in the middle of a hamantasch
    m, n = face.w // 2, face.h // 2
    face.px(m, n, "#5a1f3c"); face.px(m - 1, n, "#672646")


def plate_rim(face):           # a thin raised-looking ring round the plate's top
    for x in range(face.w):
        face.px(x, 0, "#b2b6bc"); face.px(x, face.h - 1, "#b2b6bc")
    for y in range(face.h):
        face.px(0, y, "#b2b6bc"); face.px(face.w - 1, y, "#b2b6bc")


def matzah_dots(face):         # the rows of little holes in matzah
    for y in range(1, face.h, 2):
        for x in range(1, face.w, 2):
            face.px(x, y, "#b8935a")


def crust_line(face):          # the crust along the bottom of the cheesecake's side
    for x in range(face.w):
        face.px(x, face.h - 1, "#a87b43"); face.px(x, face.h - 2, "#b98a4f")


# ---------------------------------------------------------------- the blocks
def firework_crate():
    c = [Cube([-6, 0, -6], [12, 7, 12], "crate", decal={"north": crate_front, "south": crate_front}),
         Cube([-6, 7, -6], [12, 1, 12], "crate_dark", hide=("down",))]
    rockets = [(-4, -4, "rocket_r", "#e0473c"), (0, -4, "rocket_b", "#4a8dd2"), (3, -3, "rocket_y", "#f8dc76"),
               (-4, 0, "rocket_g", "#4aab55"), (0, 0, "rocket_r", "#e0473c"), (3, 1, "rocket_b", "#4a8dd2"),
               (-3, 3, "rocket_y", "#f8dc76"), (1, 3, "rocket_g", "#4aab55")]
    for i, (x, z, mat, col) in enumerate(rockets):
        h = 6 + (i * 5) % 4
        side = rocket_band(col)
        c.append(Cube([x, 8, z], [2, h, 2], mat, hide=("down",), decal={f: side for f in ("north", "south", "east", "west")}))
        c.append(Cube([x + 0.5, 8 + h, z + 0.5], [1, 1, 1], "fuse", hide=("down",), bevel=False))
    return c


def rose_vase():
    c = [Cube([-3, 0, -3], [6, 7, 6], "vase", bevel=False),
         Cube([-2.5, 0.5, -2.5], [5, 4, 5], "water", hide=("down",), bevel=False),
         Cube([-3, 7, -3], [6, 1, 6], "vase", hide=("down",), bevel=False)]
    for x, z, h in ((-1.5, -1.5, 8), (0.5, -1, 10), (-1, 0.5, 9), (1, 1, 7), (-0.5, -0.5, 11)):
        c.append(Cube([x, 4, z], [1, h, 1], "stem", hide=("down", "up"), bevel=False))
        c.append(Cube([x - 1, 4 + h, z - 1], [3, 3, 3], "rose"))
    c.append(Cube([1.5, 9, -2], [2, 1, 1], "stem", bevel=False))        # a couple of leaves
    c.append(Cube([-3, 10, 0.5], [2, 1, 1], "stem", bevel=False))
    return c


EGGS = [("egg_pink", "#e04f8f"), ("egg_blue", "#3e7fc4"), ("egg_yellow", "#e6a92a"), ("egg_mint", "#2f9a6a"), ("egg_lilac", "#8e4fd0")]


def easter_basket():
    c = [Cube([-6, 0, -6], [12, 6, 12], "wicker"),
         Cube([-5, 5, -5], [10, 1, 10], "grass", hide=("down",)),
         Cube([-6.5, 6, -0.5], [1, 9, 1], "wicker_dark", hide=("down",)),     # the handle
         Cube([5.5, 6, -0.5], [1, 9, 1], "wicker_dark", hide=("down",)),
         Cube([-6.5, 15, -0.5], [13, 1, 1], "wicker_dark")]
    for i, (x, z) in enumerate(((-4, -4), (0, -4), (-2, 0), (2, -1), (-4, 1.5), (1.5, 2))):
        mat, band = EGGS[i % len(EGGS)]
        side = egg_band(band)
        c.append(Cube([x, 6, z], [3, 4, 3], mat, decal={f: side for f in ("north", "south", "east", "west")}))
    return c


def painted_egg():
    cols = ["#e04f8f", "#3e7fc4", "#e6a92a"]
    side = stripes(cols)
    sides = {f: side for f in ("north", "south", "east", "west")}
    return [Cube([-3, 0, -3], [6, 1, 6], "egg_mint", hide=("down",)),
            Cube([-4, 1, -4], [8, 3, 8], "egg_mint", decal=sides, hide=("down",)),
            Cube([-5, 4, -5], [10, 5, 10], "egg_mint", decal=sides, hide=("down",)),
            Cube([-4, 9, -4], [8, 3, 8], "egg_mint", decal=sides, hide=("down",)),
            Cube([-3, 12, -3], [6, 2, 6], "egg_mint", hide=("down",)),
            Cube([-1.5, 14, -1.5], [3, 1, 3], "egg_mint", hide=("down",))]


def apples_honey():
    return [Cube([-7, 0, -7], [14, 1, 14], "plate", decal={"up": plate_rim}),
            Cube([-5, 1, -5], [4, 4, 4], "apple", hide=("down",)),
            Cube([-3.5, 5, -3.5], [1, 2, 1], "date", hide=("down",), bevel=False),
            Cube([-5, 1, 0], [4, 4, 4], "apple", hide=("down",)),
            Cube([-3.5, 5, 1.5], [1, 1, 1], "date", hide=("down",), bevel=False),
            Cube([-1, 1, 2.5], [3, 3, 3], "apple", hide=("down",)),
            Cube([1, 1, -4], [5, 6, 5], "honey", hide=("down",), decal={"north": jar_label}),
            Cube([1, 1, -4], [5, 6, 5], "jar", hide=("down",), bevel=False),
            Cube([1.5, 7, -3.5], [4, 1, 4], "lid", hide=("down",)),
            Cube([3, 8, -2], [1, 3, 1], "silver", hide=("down",), bevel=False)]      # the honey dipper


def sukkah_lantern():
    pane = {f: lantern_pane for f in ("north", "south", "east", "west")}
    return [Cube([-4, 0, -4], [8, 1, 8], "gold"),
            Cube([-3, 1, -3], [6, 8, 6], "glow", decal=pane, hide=("down",)),
            Cube([-4, 9, -4], [8, 1, 8], "gold"),
            Cube([-2, 10, -2], [4, 1, 4], "gold", hide=("down",)),
            Cube([-0.5, 11, -2], [1, 3, 0.5], "gold", hide=("down",), bevel=False),     # the ring to hang it by
            Cube([-0.5, 11, 1.5], [1, 3, 0.5], "gold", hide=("down",), bevel=False),
            Cube([-0.5, 13.5, -2], [1, 0.5, 4], "gold", bevel=False)]


def menorah():
    c = [Cube([-3, 0, -2], [6, 1, 4], "gold"),
         Cube([-1, 1, -1], [2, 7, 2], "gold", hide=("down",)),
         Cube([-7.5, 8, -1], [15, 1, 2], "gold")]
    xs = [-7, -5.5, -4, -2.5, 1.5, 3, 4.5, 6]
    for x in xs:
        c.append(Cube([x - 0.5, 9, -0.5], [1.5, 1, 1.5], "gold", hide=("down",), bevel=False))
        c.append(Cube([x - 0.25, 10, -0.25], [1, 3, 1], "candle", hide=("down",), bevel=False))
        c.append(Cube([x - 0.25, 13, -0.25], [1, 2, 1], "flame", hide=("down",), bevel=False))
    c += [Cube([-1, 9, -1], [2, 3, 2], "gold", hide=("down",)),             # the shamash stands higher
          Cube([-0.5, 12, -0.5], [1, 3, 1], "candle", hide=("down",), bevel=False),
          Cube([-0.5, 15, -0.5], [1, 2, 1], "flame", hide=("down",), bevel=False)]
    return c


def dreidel():
    sides = {"north": letter("nun"), "east": letter("gimel"), "south": letter("hei"), "west": letter("shin")}
    return [Cube([-1, 0, -1], [2, 1, 2], "dreidel", hide=("down",), bevel=False),
            Cube([-2, 1, -2], [4, 1, 4], "dreidel", hide=("down",)),
            Cube([-3, 2, -3], [6, 7, 6], "dreidel", decal=sides),
            Cube([-1, 9, -1], [2, 4, 2], "crate", hide=("down",))]


def fruit_bowl():
    return [Cube([-3, 0, -3], [6, 1, 6], "bowl"),
            Cube([-6, 1, -6], [12, 4, 12], "bowl", hide=("down",)),
            Cube([-5.5, 4.5, -5.5], [11, 0.5, 11], "dark", hide=("down",), bevel=False),
            Cube([-4, 5, -4], [4, 4, 4], "pomegranate", hide=("down",)),
            Cube([-2.5, 9, -2.5], [1, 1, 1], "date", hide=("down",), bevel=False),
            Cube([1, 5, -3], [3, 3, 3], "fig", hide=("down",)),
            Cube([0, 5, 1], [4, 2, 3], "grape", hide=("down",)),
            Cube([0.5, 7, 1.5], [3, 1, 2], "grape", hide=("down",)),
            Cube([-4, 5, 1], [3, 1.5, 2], "date", hide=("down",)),
            Cube([-3.5, 6.5, 2.5], [2, 1, 2], "date", hide=("down",))]


def purim_basket():
    c = [Cube([-5, 0, -5], [10, 5, 10], "wicker"),
         Cube([-4.5, 4.5, -4.5], [9, 0.5, 9], "dark", hide=("down",), bevel=False),
         Cube([-1, 5, 2], [2, 7, 2], "rocket_r", hide=("down",), decal={"north": rocket_band("#f2c94c")}),   # a bottle of juice
         Cube([-0.5, 12, 2.5], [1, 1, 1], "fuse", hide=("down",), bevel=False),
         Cube([1.5, 5, 1], [3, 3, 3], "apple", hide=("down",)),
         Cube([-4, 5, 1.5], [3, 1, 3], "cookie", hide=("down",))]
    for x, z in ((-4, -4), (0, -4), (-2, -1)):                        # hamantaschen
        c.append(Cube([x, 5, z], [3, 1, 3], "pastry", hide=("down",), decal={"up": filling}))
    c += [Cube([-5.5, 3, -5.5], [11, 1, 0.5], "ribbon", bevel=False),   # a purple ribbon and bow on the front
          Cube([-2, 2, -6], [2, 3, 0.5], "ribbon", bevel=False),
          Cube([0, 2, -6], [2, 3, 0.5], "ribbon", bevel=False)]
    return c


def seder_plate():
    return [Cube([-7, 0, -7], [14, 1, 14], "silver", decal={"up": plate_rim}),
            Cube([-5, 1, -5], [4, 1, 3], "bone", hide=("down",)),            # shank bone
            Cube([1.5, 1, -5], [3, 3, 3], "egg_white", hide=("down",)),       # egg
            Cube([-5.5, 1, -0.5], [3, 1.5, 3], "herb", hide=("down",)),       # maror
            Cube([3, 1, 0], [3, 1, 3], "charoset", hide=("down",)),           # charoset
            Cube([-2, 1, 3], [3, 1.5, 3], "herb", hide=("down",)),            # karpas
            Cube([2, 1, 4], [3, 1, 2], "herb", hide=("down",)),               # chazeret
            Cube([-1.5, 1, -1.5], [3, 0.5, 3], "plate", hide=("down",), bevel=False),
            Cube([-6, 1, 5], [5, 1, 2.5], "matzah", hide=("down",), decal={"up": matzah_dots})]


def cheesecake():
    side = {f: crust_line for f in ("north", "south", "east", "west")}
    c = [Cube([-6, 0, -6], [12, 1, 12], "plate", hide=("down",)),
         Cube([-5, 1, -5], [10, 7, 10], "cream", decal=side, hide=("down",))]
    for x, z in ((-3, -3), (0, -3.5), (2.5, -2), (-3.5, 0.5), (1, 1), (-1, 3), (3, 2.5)):
        c.append(Cube([x, 8, z], [1.5, 1, 1.5], "berry", hide=("down",), bevel=False))
    return c


BLOCKS = {
    "firework_crate": dict(name="Firework Crate", parts={"": firework_crate()}, box=([-6, 0, -6], [12, 12, 12]), light=0,
                           sound="wood", hardness=0.8, map="#a77d4a"),
    "rose_vase": dict(name="Rose Vase", parts={"": rose_vase()}, box=([-3, 0, -3], [6, 14, 6]), light=0, sound="glass",
                      hardness=0.5, map="#c4202c"),
    "easter_basket": dict(name="Easter Basket", parts={"": easter_basket()}, box=([-6, 0, -6], [12, 10, 12]), light=0,
                          sound="grass", hardness=0.5, map="#c9a065"),
    "painted_egg": dict(name="Painted Egg", parts={"": painted_egg()}, box=([-5, 0, -5], [10, 15, 10]), light=0,
                        sound="stone", hardness=0.5, map="#9be3c4"),
    "apples_honey": dict(name="Apples & Honey", parts={"": apples_honey()}, box=([-7, 0, -7], [14, 8, 14]), light=0,
                         sound="stone", hardness=0.5, map="#d23a30"),
    "sukkah_lantern": dict(name="Sukkah Lantern", parts={"": sukkah_lantern()}, box=([-4, 0, -4], [8, 14, 8]), light=14,
                           sound="stone", hardness=0.5, map="#f2c94c"),
    "menorah": dict(name="Menorah", parts={"": menorah()}, box=([-8, 0, -2], [16, 16, 4]), light=14, sound="stone",
                    hardness=0.8, map="#f2c94c"),
    "dreidel": dict(name="Dreidel", parts={"": dreidel()}, box=([-3, 0, -3], [6, 13, 6]), light=0, sound="wood",
                    hardness=0.5, map="#3e6fc4"),
    "fruit_bowl": dict(name="Fruit Bowl", parts={"": fruit_bowl()}, box=([-6, 0, -6], [12, 9, 12]), light=0, sound="wood",
                       hardness=0.5, map="#8a5a35"),
    "purim_basket": dict(name="Purim Basket", parts={"": purim_basket()}, box=([-5, 0, -5], [10, 12, 10]), light=0,
                         sound="grass", hardness=0.5, map="#8e4fd0"),
    "seder_plate": dict(name="Seder Plate", parts={"": seder_plate()}, box=([-7, 0, -7], [14, 4, 14]), light=0,
                        sound="stone", hardness=0.5, map="#c9cdd3"),
    "cheesecake": dict(name="Cheesecake", parts={"": cheesecake()}, box=([-6, 0, -6], [12, 9, 12]), light=0, sound="wood",
                       hardness=0.5, map="#fbf3dc"),
}


def hide_slivers(cubes):
    """Faces thinner than one texel (the 0.5-thick lantern ring, ribbons, the dark fill in bowls) are left out."""
    for c in cubes:
        for f in S.FACES:
            w, h = S.face_frame(c, f)[3:]
            if int(round(w)) == 0 or int(round(h)) == 0:
                c.hide.add(f)
    return cubes


for _spec in BLOCKS.values():
    hide_slivers(_spec["parts"][""])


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
    print("wrote", len(BLOCKS), "holiday blocks")


if __name__ == "__main__":
    main()
