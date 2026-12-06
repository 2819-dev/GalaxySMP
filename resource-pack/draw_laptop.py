"""Draws the decorative Laptop (galaxysmp:laptop): its 64 x 64 block texture, its model and the 32 x 32 Store icon.

A plain, modern thin-and-light notebook, open on the desk:
  * a silver aluminium body with a slim base (a darker bottom plate under a thin deck), thin black bezel, a tiny camera dot,
  * the screen shows a soft colour-wave wallpaper, a thin translucent menu bar, a small round clock and a small floating dock of five flat app tiles,
  * the keyboard deck has speaker grilles, a keyboard with a function row and a space bar, and a big trackpad; two USB-C ports on one side,
  * the lid back is plain, clean aluminium with no marks of any kind.
It is just a normal, modern laptop.

Like the Tablet it uses per-face UV with exactly two texels per block unit, so every pixel has the same size.  Every cube is axis-aligned.
The model front is -Z (the screen faces -Z).  The rounded corners are real (stepped cubes): the front strip of the deck and the top strip of the lid are
0.5 units narrower.

Texture layout (x, y, width x height), 64 x 64:
  (0,0)   28x18  lid front: bezel + screen        (28,0)  28x18  lid back
  (56,0)  1x17   lid side (east)  (57,0) 1x17 lid side (west)   (58,0) 1x1 corner
  (0,18)  28x20  deck top: keyboard, trackpad      (28,18) 28x20  underside
  rows 38-43: thin strips (deck front edge and back, lid top edge, the two deck sides with the ports, the bottom plate sides)

Usage: python3 draw_laptop.py [block texture.png] [shop icon.png]      (also rewrites src/models/blocks/galaxysmp_laptop.geo.json)
"""
import math
import os
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo
from blockart import brushed, crop, lerp_stops, text, vgrad

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_laptop.geo.json")
TEXTURE = os.path.join(HERE, "src", "textures", "blocks", "galaxysmp_laptop.png")
ICON = os.path.join(HERE, "src", "textures", "ui", "gsmp_laptop_icon.png")

# a neutral silver aluminium (highlight, base, shade, deep), black glass and graphite plastic
ALU = [hx("#f3f4f6"), hx("#d5d8dd"), hx("#aab0b9"), hx("#7c828d")]
GLASS, GLASS_HI, GLASS_LO = hx("#0b0c0f"), hx("#1f222a"), hx("#040506")
KEY_WELL, KEY_CAP, KEY_CAP_HI = hx("#16181d"), hx("#4a505b"), hx("#6a7280")
RUBBER, PORT = hx("#17191e"), hx("#14161b")
CLEAR = (0, 0, 0, 0)

# screen layout inside the 28 x 18 lid picture: a one-texel bezel all around leaves a 26 x 16 (16:10) screen
SCREEN = (1, 1, 26, 16)


# ---------------------------------------------------------------- layout
def layout():
    """A fresh 64 x 64 canvas with every region reserved (fixed order, so the layout never changes by accident).  Sizes are texels = 2 x block units."""
    cv = Canvas(64, 64)
    r = {}
    for name, (x, y, w, h) in {
        "screen": (0, 0, 28, 18), "back": (28, 0, 28, 18), "lid_e": (56, 0, 1, 17), "lid_w": (57, 0, 1, 17), "corner": (58, 0, 1, 1),
        "deck": (0, 18, 28, 20), "under": (28, 18, 28, 20),
        "lip": (0, 38, 28, 1), "deck_back": (0, 39, 28, 1), "lid_top": (0, 40, 28, 1),
        "side_e": (0, 41, 19, 1), "side_w": (0, 42, 19, 1),
        "plate_n": (28, 38, 26, 1), "plate_s": (28, 39, 26, 1), "plate_e": (28, 40, 18, 1), "plate_w": (28, 41, 18, 1),
    }.items():
        r[name] = cv.region(x, y, w, h, name)
    return cv, r


def cubes(r):
    """The model.  Block units; the front is -Z.  Five cubes: the bottom plate, the deck, its front strip, the lid and the strip on top of the lid.
    Every face gets a region of exactly 2 x its size in texels (hidden faces borrow a piece of a visible picture)."""
    def F(origin, size, faces):
        dims = {"north": (size[0], size[1]), "south": (size[0], size[1]), "east": (size[2], size[1]), "west": (size[2], size[1]),
                "up": (size[0], size[2]), "down": (size[0], size[2])}
        for name, reg in faces.items():
            want = (round(dims[name][0] * 2), round(dims[name][1] * 2))
            assert (reg.w, reg.h) == want, f"cube {origin}: face {name} is {reg.w}x{reg.h} texels, needs {want}"
        return cube_faces(origin, size, faces)

    sc, bk, deck, under, lip, lid_top = r["screen"], r["back"], r["deck"], r["under"], r["lip"], r["lid_top"]
    corner = r["corner"]
    return [
        # the bottom plate (inset 0.5 all around, so the base looks like it has a chamfer)
        F([-6.5, 0, -4.5], [13, 0.5, 9], {"north": r["plate_n"], "south": r["plate_s"], "east": r["plate_e"], "west": r["plate_w"],
                                          "up": crop(deck, 26, 18, 1, 1), "down": crop(under, 26, 18, 1, 1)}),
        # the deck: a thin slab with the keyboard on top and the ports on its sides
        F([-7, 0.5, -4.5], [14, 0.5, 9.5], {"north": crop(lip, 28, 1), "south": r["deck_back"], "east": r["side_e"], "west": r["side_w"],
                                            "up": crop(deck, 28, 19), "down": crop(under, 28, 19, 0, 1)}),
        # the front strip of the deck, 0.5 narrower: rounded front corners
        F([-6.5, 0.5, -5], [13, 0.5, 0.5], {"north": crop(lip, 26, 1, 1, 0), "south": crop(lip, 26, 1, 1, 0), "east": crop(corner, 1, 1), "west": crop(corner, 1, 1),
                                            "up": crop(deck, 26, 1, 1, 19), "down": crop(under, 26, 1, 1, 0)}),
        # the lid: screen on the north (front) face, plain back on the south face; it stays upright
        F([-7, 1, 4.5], [14, 8.5, 0.5], {"north": crop(sc, 28, 17, 0, 1), "south": crop(bk, 28, 17, 0, 1), "east": r["lid_e"], "west": r["lid_w"],
                                         "up": lid_top, "down": crop(lid_top, 28, 1)}),
        # the top strip of the lid, 0.5 narrower: rounded top corners
        F([-6.5, 9.5, 4.5], [13, 0.5, 0.5], {"north": crop(sc, 26, 1, 1, 0), "south": crop(bk, 26, 1, 1, 0), "east": crop(corner, 1, 1), "west": crop(corner, 1, 1),
                                             "up": crop(lid_top, 26, 1, 1, 0), "down": crop(lid_top, 26, 1, 1, 0)}),
    ]


def write_model():
    _, r = layout()
    root = bone("laptop", None, (0, 0, 0), None)
    root["cubes"] = cubes(r)
    write_geo(MODEL, "geometry.galaxysmp_laptop", 64, 64, [root], (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- the screen
# A soft colour-wave wallpaper: a blue sky and three ribbons (azure, green-teal, sand-orange).  Each ribbon is a smooth curve; below it the colour runs from a light
# rim down to a deeper tone, and it casts a soft shadow on the ribbon behind it.  Hard edges (no blending between blue and teal) keep the colours clean.
SKY = [(0, hx("#173f93")), (0.4, hx("#2358bd")), (0.75, hx("#3f82dc")), (1, hx("#62a0ea"))]
# (base height, slope, wave size, waves across, phase, rim, top, bottom, depth in rows)
RIBBONS = [
    (0.40, -0.26, 0.10, 0.85, 0.15, "#bfe0ff", "#5aa8f6", "#2d67cf", 7),
    (0.60, -0.20, 0.10, 1.00, 0.70, "#d6f7e4", "#47ca9b", "#208e6e", 6),
    (0.80, -0.16, 0.09, 0.90, 0.25, "#fff2cc", "#f9ca6a", "#ee7c38", 5),
]
# the flat app tiles of the dock: graphite, blue, green, yellow, red
TILES = ["#3a4252", "#3f86ee", "#4cc36d", "#f7c63e", "#e8554a"]


def wave_wallpaper(reg, x0, y0, w, h):
    """The wallpaper only (no menu bar or widgets), drawn into the rectangle (x0, y0, w, h)."""
    for y in range(h):
        for x in range(w):
            u, v = (x + 0.5) / w, (y + 0.5) / h
            col = lerp_stops(SKY, v)
            for base, slope, amp, freq, phase, rim, top, bot, depth in RIBBONS:
                curve = base + slope * (u - 0.5) + amp * math.sin(2 * math.pi * (u * freq + phase))
                d = (v - curve) * h                                  # rows below the curve (negative above it)
                if d < -1.7:
                    continue
                if d < 0:                                            # the soft shadow this ribbon casts on the one behind it (plain darkening keeps the hue)
                    col = mix(col, (0, 0, 0), 0.26 * (1 + d / 1.7))
                    continue
                col = mix(hx(top), hx(bot), min(1.0, d / depth))
                if d < 1.0:                                          # the light rim along the top edge of the ribbon
                    col = mix(col, hx(rim), 0.85)
                elif d < 2.0:
                    col = mix(col, hx(rim), 0.22)
            reg.px(x0 + x, y0 + y, col)


def tile(reg, x, y, col):
    """A flat 3 x 3 app tile: a lighter top row, a slightly darker bottom row and rounded corners."""
    for dy in range(3):
        for dx in range(3):
            c = col
            if dy == 0:
                c = mix(col, (255, 255, 255), 0.25)
            elif dy == 2:
                c = mix(col, (20, 24, 40), 0.16)
            if dx in (0, 2) and dy in (0, 2):
                c = mix(reg.get(x + dx, y + dy), c, 0.5)
            reg.px(x + dx, y + dy, c)


def home_screen(reg, x0, y0, w=26, h=16):
    """The desktop: wave wallpaper, a thin translucent menu bar, a small round clock and a floating dock of five flat tiles."""
    x1, y1 = x0 + w - 1, y0 + h - 1
    wave_wallpaper(reg, x0, y0, w, h)
    # the menu bar: one dark, see-through row; a bold title and three menus on the left, status marks and a battery on the right
    for x in range(x0, x1 + 1):
        reg.tint(x, y0, hx("#08142e"), 0.55)
    reg.hline(y0, x0 + 1, x0 + 2, hx("#ffffff"))
    for a, b in ((4, 5), (7, 9), (11, 12)):
        reg.hline(y0, x0 + a, x0 + b, hx("#aab9d0"))
    reg.px(x1 - 7, y0, hx("#dfe8f4")); reg.px(x1 - 5, y0, hx("#dfe8f4"))
    reg.hline(y0, x1 - 3, x1 - 1, hx("#ffffff"))
    # the clock widget: a small round clock in dark frosted glass (5 x 5), top right, with its hands at three o'clock
    wx, wy = x1 - 6, y0 + 2
    for yy in range(5):
        for xx in range(5):
            if xx in (0, 4) and yy in (0, 4):
                continue                                                      # round the corners
            reg.tint(wx + xx, wy + yy, hx("#03070d"), 0.62)
    for hx_, hy_ in ((2, 1), (2, 2), (3, 2)):                                 # the hands: the long one up, the short one to the right (three o'clock)
        reg.px(wx + hx_, wy + hy_, hx("#ffffff"))
    reg.tint(wx + 2, wy, hx("#ffffff"), 0.7)                                  # the tip of the long hand fades into the rim
    # the dock: a frosted white bar floating a little above the bottom edge, with five flat tiles
    dx0, dx1, dy0, dy1 = x0 + 2, x0 + 22, y1 - 5, y1 - 1
    for yy in range(dy0, dy1 + 1):
        for xx in range(dx0, dx1 + 1):
            reg.tint(xx, yy, hx("#ffffff"), 0.6)
    reg.hline(dy0, dx0 + 1, dx1 - 1, mix(reg.get(dx0 + 1, dy0), hx("#ffffff"), 0.5))
    for i, c in enumerate(TILES):
        tile(reg, dx0 + 1 + i * 4, dy0 + 1, hx(c))


# ---------------------------------------------------------------- the texture
def paint_lid(r):
    s = r["screen"]
    s.fill(GLASS)
    s.hline(0, 0, 27, GLASS_HI); s.vline(0, 0, 17, GLASS_HI)                                        # a light rim on the top and the left
    s.vline(27, 1, 17, GLASS_LO); s.hline(17, 0, 27, GLASS_LO)                                      # a dark one on the bottom and the right
    home_screen(s, SCREEN[0], SCREEN[1], SCREEN[2], SCREEN[3])
    s.px(13, 0, hx("#4a5566")); s.px(14, 0, hx("#262b36"))                                          # the camera: a lens and a tiny dark ring
    # the lid back: plain aluminium, a little lighter at the top, a bright rim on the top and left, a darker one on the bottom and right.  No marks.
    b = r["back"]
    brushed(b, ALU, "lid_back", tone=1)
    vgrad(b, [(0, ALU[0]), (0.5, ALU[1]), (1, mix(ALU[1], ALU[2], 0.55))])
    brushed_streaks(b, "lid_back")
    b.hline(0, 0, 27, ALU[0]); b.vline(27, 0, 17, ALU[0]); b.hline(17, 0, 27, ALU[3]); b.vline(0, 0, 17, mix(ALU[1], ALU[2], 0.6))   # the light comes from +x: a bright rim on the right
    r["lid_e"].fill(ALU[1]); r["lid_e"].px(0, 0, ALU[0]); r["lid_e"].px(0, 16, ALU[2])
    r["lid_w"].fill(ALU[2]); r["lid_w"].px(0, 0, ALU[1]); r["lid_w"].px(0, 16, ALU[3])
    r["corner"].fill(ALU[1])
    r["lid_top"].fill(ALU[0]); r["lid_top"].hline(0, 0, 27, ALU[1]); r["lid_top"].hline(0, 1, 26, ALU[0])


def brushed_streaks(reg, seed):
    """Very faint horizontal brushing on top of whatever is already there."""
    import random
    rnd = random.Random(seed)
    for y in range(reg.h):
        if rnd.random() < 0.4:
            for x in range(reg.w):
                reg.tint(x, y, hx("#ffffff") if rnd.random() < 0.5 else hx("#7f88a0"), 0.07)


# the keyboard: each row is a list of key widths in texels, with a one-texel gap between keys, 20 texels in all


def keyboard(d):
    """Dark keyboard well with five rows of keys (a thin function row on top, a space bar at the bottom), centred in the 28-texel deck."""
    d.rect(3, 2, 24, 12, KEY_WELL)                                       # the well: 22 x 11
    d.hline(13, 3, 24, ALU[0]); d.hline(1, 3, 24, ALU[2])                # a light edge in front of the well, a shadow line behind it
    for x in range(4, 24, 2):                                            # function row: ten thin keys
        d.px(x, 3, KEY_CAP)
    rows = {5: [2, 2, 2, 2, 2, 2, 2], 7: [3, 2, 2, 2, 2, 4], 9: [4, 2, 2, 2, 2, 3], 11: [2, 2, 2, 5, 2, 2]}
    for y, widths in rows.items():
        x = 4
        for i, wdt in enumerate(widths):
            col = KEY_CAP_HI if (y == 11 and wdt == 5) else KEY_CAP
            d.hline(y, x, x + wdt - 1, col)
            x += wdt + 1
        assert x - 1 == 24, (y, x)


def paint_deck(r):
    d = r["deck"]
    brushed(d, ALU, "deck", tone=0)
    vgrad(d, [(0, mix(ALU[0], ALU[1], 0.25)), (1, ALU[0])])
    brushed_streaks(d, "deck")
    d.hline(0, 0, 27, ALU[2])                                            # under the lid
    d.hline(1, 0, 27, ALU[1])
    keyboard(d)
    for y in range(4, 12):                                               # speaker grilles on both sides of the keyboard: a little dot pattern
        for x in (1, 2, 25, 26):
            if (x + y) % 2 == 0:
                d.px(x, y, ALU[3])
    # the trackpad: a big, slightly lighter pad with a thin darker outline
    d.rect(8, 14, 19, 18, mix(ALU[0], (255, 255, 255), 0.6))
    d.hline(14, 8, 19, ALU[2]); d.hline(18, 8, 19, ALU[2]); d.vline(8, 14, 18, ALU[2]); d.vline(19, 14, 18, ALU[2])
    d.px(8, 14, mix(ALU[2], ALU[1], 0.5)); d.px(19, 14, mix(ALU[2], ALU[1], 0.5)); d.px(8, 18, mix(ALU[2], ALU[1], 0.5)); d.px(19, 18, mix(ALU[2], ALU[1], 0.5))
    d.hline(19, 0, 27, ALU[0])                                           # the bright front edge (the front strip uses this row)
    # the underside: darker aluminium, four rubber feet, a vent grille at the back and a small label
    u = r["under"]
    brushed(u, ALU, "under", tone=2)
    brushed_streaks(u, "under")
    for fx, fy in ((3, 2), (23, 2), (3, 16), (23, 16)):
        u.rect(fx, fy, fx + 1, fy + 1, RUBBER)
    for y in (15, 17):
        u.hline(y, 8, 19, ALU[3])
    u.rect(10, 6, 17, 9, ALU[1]); u.hline(6, 10, 17, ALU[0]); u.hline(9, 10, 17, ALU[3])
    u.hline(0, 0, 27, ALU[3])
    # the thin strips: front edge, back edge, the two sides (with the ports) and the bottom plate
    r["lip"].fill(ALU[1]); r["lip"].hline(0, 0, 27, mix(ALU[0], ALU[1], 0.5))
    r["deck_back"].fill(ALU[2])
    for name, tone in (("side_e", 1), ("side_w", 2)):
        p = r[name]
        p.fill(ALU[tone])
    # the ports: two USB-C slots on the east side (the viewer's left), a headphone jack on the west side; the picture of the east side runs back to front
    r["side_e"].hline(0, 6, 8, PORT); r["side_e"].hline(0, 10, 12, PORT)
    r["side_w"].px(7, 0, PORT); r["side_w"].px(8, 0, PORT)
    for name in ("plate_n", "plate_s", "plate_e", "plate_w"):
        r[name].fill(ALU[3])
    for name in ("plate_n", "plate_e"):
        r[name].hline(0, 0, r[name].w - 1, mix(ALU[2], ALU[3], 0.5))


def block_texture(path=TEXTURE):
    cv, r = layout()
    paint_lid(r)
    paint_deck(r)
    cv.save(path)
    write_model()
    print("drew", path)


# ---------------------------------------------------------------- the Store icon
def shop_icon(path=ICON):
    """32 x 32: the open laptop seen from the front with the base at a low angle, and a soft shadow.  It reuses the block's lid picture, pixel for pixel."""
    cv_tex, r = layout()
    paint_lid(r)
    paint_deck(r)
    cv = Canvas(32, 32)
    f = cv.region(0, 0, 32, 32, "icon")
    sc = r["screen"]
    for y in range(18):                                                   # the lid: 28 x 18 texels
        for x in range(28):
            f.px(2 + x, 3 + y, sc.get(x, y))
    for x, y in ((2, 3), (29, 3)):                                        # round the top corners
        f.px(x, y, CLEAR)
    f.px(3, 3, GLASS_HI)
    # the base seen at a low angle: the shadow under the lid, two rows of keyboard, the trackpad, the front edge and the bottom plate
    f.hline(21, 1, 30, ALU[2])
    for y in (22, 23):
        f.hline(y, 1, 30, ALU[0])
        f.hline(y, 4, 27, KEY_WELL)
        for x in range(5 if y == 22 else 6, 27, 2):                       # the keys (every other row is shifted by one)
            f.px(x, y, KEY_CAP_HI if y == 22 else KEY_CAP)
    f.hline(24, 0, 31, ALU[0]); f.hline(24, 12, 19, mix(ALU[2], ALU[1], 0.5))          # the front of the deck with the trackpad's top edge
    f.hline(25, 0, 31, ALU[1]); f.hline(25, 12, 19, mix(ALU[0], (255, 255, 255), 0.6))  # the trackpad
    f.hline(26, 1, 30, ALU[3])                                            # the bottom plate
    f.hline(27, 3, 28, (10, 13, 36, 90)); f.hline(28, 6, 25, (10, 13, 36, 40))      # a soft shadow on the desk
    cv.save(path)
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1] if len(sys.argv) > 1 else TEXTURE)
    shop_icon(sys.argv[2] if len(sys.argv) > 2 else ICON)
