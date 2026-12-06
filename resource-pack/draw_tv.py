"""Draws the decorative Flat-screen TV (galaxysmp:tv): its 64 x 64 block texture, its model and the 32 x 32 Store icon.

A plain, modern flat-screen TV: thin charcoal bezel, a slim back with a vent grid, a small port panel and VESA screw holes,
a slim steel neck on a flat steel foot, and a tiny power light under the screen.
The screen shows a simple home screen: a soft landscape wallpaper, a thin status bar, a "featured" card and a row of flat app tiles.
(No logos and no brand names anywhere.)

Everything stands on the same two-texels-per-block-unit grid as the Laptop and the Computers, so no pixel is stretched.

Texture layout (x, y, width x height), 64 x 64:
  (0,0)   32x21 front: bezel + screen         (32,0)  32x21 back
  (0,21)  32x2  panel top   (0,23) 32x2 panel bottom      (32,21) 28x3 shell top   (32,24) 28x3 shell bottom
  (0,25)  2x21  panel side  (2,25) 2x21 panel side        (4,25) 3x17 shell side   (7,25) 3x17 shell side
  (10,25) 8x6   port panel
  (18,27) 20x10 steel (light)   (38,27) 20x10 steel (dark)   (18,37) 28x17 charcoal plastic

Usage: python3 draw_tv.py [block texture.png] [shop icon.png]      (also rewrites src/models/blocks/galaxysmp_tv.geo.json)
"""
import os
import random
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo
from blockart import brushed, crop, vgrad

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_tv.geo.json")
TEXTURE = os.path.join(HERE, "src", "textures", "blocks", "galaxysmp_tv.png")
ICON = os.path.join(HERE, "src", "textures", "ui", "gsmp_tv_icon.png")

# materials: [highlight, base, shade, deep]
CHAR = [hx("#4b525f"), hx("#2b3039"), hx("#1d2129"), hx("#11141a")]          # charcoal plastic
STEEL = [hx("#d4d9e2"), hx("#a7aebb"), hx("#7e8593"), hx("#565c68")]         # brushed steel
BEZEL, BEZEL_HI, BEZEL_LO = hx("#0e1116"), hx("#2d333e"), hx("#07090c")
LED = hx("#eaf6ff")
# flat app tiles on the home screen: teal, orange, blue (selected), coral, green
TILES = [hx("#1fb5a8"), hx("#f28a3c"), hx("#4a78c9"), hx("#e8625a"), hx("#5cc46a")]


# ---------------------------------------------------------------- layout
def layout():
    cv = Canvas(64, 64)
    r = {}
    for name, (x, y, w, h) in {
        "front": (0, 0, 32, 21), "back": (32, 0, 32, 21),
        "slab_top": (0, 21, 32, 2), "slab_bottom": (0, 23, 32, 2), "shell_top": (32, 21, 28, 3), "shell_bottom": (32, 24, 28, 3),
        "slab_e": (0, 25, 2, 21), "slab_w": (2, 25, 2, 21), "shell_e": (4, 25, 3, 17), "shell_w": (7, 25, 3, 17),
        "port": (10, 25, 8, 6),
        "steel_l": (18, 27, 20, 10), "steel_d": (38, 27, 20, 10), "plastic": (18, 37, 28, 17),
    }.items():
        r[name] = cv.region(x, y, w, h, name)
    return cv, r


def cubes(r):
    """Per-face UV, two texels per block unit.  Front of the TV is -z (the north face)."""
    L, D, G = r["steel_l"], r["steel_d"], r["plastic"]
    out = []
    # the thin front panel: bezel and screen on the north face
    out.append(cube_faces([-8, 4.5, -1.5], [16, 10.5, 1], {
        "north": r["front"], "south": r["back"], "east": r["slab_e"], "west": r["slab_w"], "up": r["slab_top"], "down": r["slab_bottom"]}))
    # the slim back shell; its back face is a piece of the same picture as the panel's back, so the vents line up
    out.append(cube_faces([-7, 5.5, -0.5], [14, 8.5, 1.5], {
        "north": crop(G, 28, 17), "south": crop(r["back"], 28, 17, 2, 2), "east": r["shell_e"], "west": r["shell_w"],
        "up": r["shell_top"], "down": r["shell_bottom"]}))
    # the port panel on the back (seen from behind it is on the left)
    out.append(cube_faces([-6, 6.5, 1], [4, 3, 0.5], {
        "north": crop(G, 8, 6), "south": r["port"], "east": crop(G, 1, 6), "west": crop(G, 1, 6), "up": crop(G, 8, 1), "down": crop(G, 8, 1)}))
    # the stand: a bracket under the shell, a slim neck, a flat foot
    out.append(cube_faces([-4, 4.5, -0.5], [8, 1, 1.5], {
        "north": crop(D, 16, 2), "south": crop(D, 16, 2), "east": crop(D, 3, 2), "west": crop(D, 3, 2), "up": crop(L, 16, 3), "down": crop(D, 16, 3)}))
    out.append(cube_faces([-2, 1, -0.5], [4, 3.5, 1], {
        "north": crop(L, 8, 7), "south": crop(D, 8, 7), "east": crop(D, 2, 7), "west": crop(L, 2, 7), "up": crop(D, 8, 2), "down": crop(D, 8, 2)}))
    out.append(cube_faces([-5, 0, -2.5], [10, 1, 5], {
        "north": crop(L, 20, 2), "south": crop(D, 20, 2), "east": crop(D, 10, 2), "west": crop(L, 10, 2), "up": crop(L, 20, 10), "down": crop(D, 20, 10)}))
    return out


def write_model():
    _, r = layout()
    root = bone("tv", None, (0, 0, 0), None)
    panel = bone("panel", "tv", (0, 4.5, 0), cubes(r)[:3])
    stand = bone("stand", "tv", (0, 0, 0), cubes(r)[3:])
    write_geo(MODEL, "geometry.galaxysmp_tv", 64, 64, [root, panel, stand], (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- the screen
def tri(x, period, amp):
    """A little hill profile: 0 .. amp, repeating."""
    t = (x % period) / period
    return amp * (1 - abs(2 * t - 1))


def home_screen(reg, x0, y0, w, h):
    """Drawn into the rectangle (x0, y0, w, h): a soft landscape, a status bar, a featured card and a row of flat app tiles."""
    x1, y1 = x0 + w - 1, y0 + h - 1
    bar_top = y1 - 6                                                          # the tile bar covers the last 7 rows
    # sky: soft teal at the top, pale mint, then warm cream at the horizon
    vgrad(reg, [(0, hx("#6fb1c0")), (0.45, hx("#b9dccf")), (0.75, hx("#f3e3bc"))], x0, y0, x1, bar_top)
    # the sun with a soft halo, setting behind the far hills, and two thin clouds
    span = bar_top - y0
    sx, sy = x0 + int(w * 0.74), y0 + 4
    for y in range(sy - 4, sy + 5):
        for x in range(sx - 5, sx + 6):
            d = ((x - sx) ** 2 + ((y - sy) * 1.2) ** 2) ** 0.5
            if d < 2.6:
                reg.px(x, y, hx("#ffe28a"))
            elif d < 4.6:
                reg.tint(x, y, hx("#fff0b0"), 0.45)
    reg.hline(y0 + 3, x0 + 9, x0 + 14, hx("#e9f4ee")); reg.hline(y0 + 4, x0 + 11, x0 + 15, hx("#dcede8"))
    # three layers of hills: far (blue-green), middle, near (deep green)
    for x in range(x0, x1 + 1):
        far = y0 + int(span * 0.64 - tri(x - x0 + 10, 16, 2.8))
        mid = y0 + int(span * 0.74 - tri(x - x0 + 9, 12, 2.2))
        near = y0 + int(span * 0.88 - tri(x - x0, 9, 1.6))
        for y in range(far, bar_top + 1):
            reg.px(x, y, hx("#6c9ea0") if y == far else hx("#5f9096"))
        for y in range(mid, bar_top + 1):
            reg.px(x, y, hx("#6fb08c") if y == mid else hx("#418a6e"))
        for y in range(near, bar_top + 1):
            reg.px(x, y, hx("#4c9a64") if y == near else hx("#2f6e55"))
    # the status bar (top two rows): dark glass, three tabs on the left, wifi and a profile dot on the right
    for y in (y0, y0 + 1):
        for x in range(x0, x1 + 1):
            reg.tint(x, y, hx("#0b0e12"), 0.62)
    for a, b, c in ((2, 6, "#ffffff"), (8, 11, "#9fb0b8"), (13, 16, "#9fb0b8"), (18, 20, "#9fb0b8")):
        reg.hline(y0, x0 + a, x0 + b, hx(c))
    reg.hline(y0 + 1, x0 + 2, x0 + 6, hx("#ffb84d"))                          # the selected tab's underline
    reg.px(x1 - 7, y0 + 1, hx("#dfe8ec")); reg.px(x1 - 6, y0, hx("#dfe8ec")); reg.px(x1 - 6, y0 + 1, hx("#dfe8ec"))
    reg.rect(x1 - 3, y0, x1 - 2, y0 + 1, hx("#ff8f6b")); reg.px(x1 - 3, y0, hx("#ffc0a8"))
    # the featured card: dark glass with a title, a subtitle and an orange play button
    cx0, cy0, cx1, cy1 = x0 + 1, y0 + 3, x0 + 13, min(y0 + 11, bar_top - 1)
    for y in range(cy0, cy1 + 1):
        for x in range(cx0, cx1 + 1):
            reg.tint(x, y, hx("#0b1014"), 0.62)
    reg.hline(cy0, cx0, cx1, mix(reg.get(cx0, cy0), hx("#ffffff"), 0.25))
    reg.hline(cy0 + 2, cx0 + 1, cx0 + 8, hx("#ffffff"))
    reg.hline(cy0 + 4, cx0 + 1, cx0 + 11, hx("#9fb0b8"))
    if cy1 - cy0 >= 7:
        reg.rect(cx0 + 1, cy0 + 6, cx0 + 6, cy1 - 1, hx("#f28a3c")); reg.hline(cy0 + 6, cx0 + 1, cx0 + 6, hx("#ffb27a"))
        reg.px(cx0 + 3, cy0 + 7, hx("#ffffff")) if cy1 - 1 > cy0 + 6 else None
    # the tile bar: dark glass, a row of flat app tiles, the middle one selected (white frame)
    for y in range(bar_top, y1 + 1):
        for x in range(x0, x1 + 1):
            reg.tint(x, y, hx("#12161b"), 0.86)
    reg.hline(bar_top, x0, x1, hx("#3a424c"))
    gap = 2 if w >= 30 else 1
    total = 5 * 4 + 4 * gap
    tx = x0 + (w - total) // 2
    ty = y1 - 4
    for i, c in enumerate(TILES):
        x = tx + i * (4 + gap)
        reg.rect(x, ty, x + 3, ty + 3, c)
        reg.hline(ty, x, x + 3, mix(c, (255, 255, 255), 0.4))
        reg.hline(ty + 3, x, x + 3, mix(c, (0, 0, 0), 0.22))
        reg.px(x + 1, ty + 1, mix(c, (255, 255, 255), 0.75))
        if i == 2:                                                            # the selected tile
            reg.hline(ty - 1, x - 1, x + 4, hx("#ffffff")); reg.hline(ty + 4, x - 1, x + 4, hx("#ffffff"))
            reg.vline(x - 1, ty - 1, ty + 4, hx("#ffffff")); reg.vline(x + 4, ty - 1, ty + 4, hx("#ffffff"))
    # round the corners of the glass
    for x, y in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        reg.px(x, y, BEZEL)


# ---------------------------------------------------------------- the texture
def plastic(reg, seed):
    """Matte charcoal plastic: base tone, a few darker flecks, a light edge on the top and left."""
    reg.fill(CHAR[1])
    rnd = random.Random(seed)
    for _ in range(reg.w * reg.h // 14):
        reg.px(rnd.randrange(reg.w), rnd.randrange(reg.h), mix(CHAR[1], CHAR[2], 0.7))
    reg.hline(0, 0, reg.w - 1, CHAR[0]); reg.vline(0, 0, reg.h - 1, mix(CHAR[0], CHAR[1], 0.4))
    reg.hline(reg.h - 1, 0, reg.w - 1, CHAR[3])


def paint_front(f):
    f.fill(BEZEL)
    f.hline(0, 0, 31, BEZEL_HI); f.vline(0, 0, 20, BEZEL_HI)
    f.hline(20, 0, 31, BEZEL_LO); f.vline(31, 1, 20, BEZEL_LO)
    home_screen(f, 1, 1, 30, 18)
    # a soft glint on the glass (top left)
    for i in range(5):
        f.tint(8 - i, 2 + i, hx("#ffffff"), 0.22)
    for i in range(3):
        f.tint(11 - i, 2 + i, hx("#ffffff"), 0.12)
    # the tiny power light under the screen, with a faint glow
    f.px(16, 19, LED); f.px(15, 19, mix(BEZEL, LED, 0.35)); f.px(17, 19, mix(BEZEL, LED, 0.35)); f.px(16, 20, mix(BEZEL_LO, LED, 0.3))


def paint_back(b):
    """The whole back of the panel (32 x 21); the slim shell shows the middle 28 x 17 of it."""
    plastic(b, "tv_back")
    # the rim of the panel (the margin around the shell)
    b.hline(0, 0, 31, CHAR[0]); b.vline(0, 0, 20, CHAR[0]); b.hline(20, 0, 31, CHAR[3]); b.vline(31, 0, 20, CHAR[3])
    # the shell: a slightly lighter back with a light top-left edge
    b.rect(2, 2, 29, 18, CHAR[1]); b.hline(2, 2, 29, CHAR[0]); b.vline(2, 2, 18, CHAR[0])
    b.hline(18, 2, 29, CHAR[3]); b.vline(29, 2, 18, CHAR[3])
    # the vent grid: three rows of slots
    for y in (4, 6, 8):
        for x in range(9, 23, 3):
            b.hline(y, x, x + 1, CHAR[3])
            b.hline(y + 1, x, x + 1, CHAR[0]) if y == 8 else None            # a faint lit lip under the last row
    # four VESA screw holes
    for x, y in ((19, 12), (26, 12), (19, 17), (26, 17)):
        b.px(x, y, CHAR[3]); b.px(x + 1, y, CHAR[2]); b.px(x, y - 1, STEEL[2])
    # a small rating sticker
    b.rect(13, 15, 19, 16, hx("#7c848f")); b.hline(15, 13, 19, hx("#a3aab3")); b.hline(16, 14, 17, hx("#4d545e"))


def paint_edges(r):
    for name in ("slab_top",):
        r[name].fill(CHAR[1]); r[name].hline(0, 0, 31, CHAR[0])
    r["slab_bottom"].fill(CHAR[3])
    r["slab_w"].fill(CHAR[1]); r["slab_w"].vline(0, 0, 20, CHAR[0])
    r["slab_e"].fill(CHAR[2]); r["slab_e"].vline(1, 0, 20, CHAR[3])
    r["shell_top"].fill(CHAR[1]); r["shell_top"].hline(0, 0, 27, CHAR[0]); r["shell_top"].hline(2, 0, 27, CHAR[2])
    r["shell_bottom"].fill(CHAR[3])
    r["shell_w"].fill(CHAR[1]); r["shell_w"].vline(0, 0, 16, CHAR[0])
    r["shell_e"].fill(CHAR[2]); r["shell_e"].vline(2, 0, 16, CHAR[3])
    plastic(r["plastic"], "tv_plastic")
    # the port panel (south face, 8 x 6): a dark plate with three HDMI-style slots, a USB slot and a round power socket
    p = r["port"]
    p.fill(CHAR[3]); p.hline(0, 0, 7, CHAR[2]); p.vline(0, 0, 5, CHAR[2])
    for x in (1, 4):
        p.hline(1, x, x + 2, STEEL[3]); p.hline(2, x, x + 2, hx("#05070a"))
    p.hline(4, 1, 3, STEEL[3]); p.hline(5, 1, 3, hx("#05070a"))
    p.rect(5, 4, 6, 5, STEEL[2]); p.px(5, 4, STEEL[1]); p.px(6, 5, STEEL[3])
    # brushed steel for the stand
    s = r["steel_l"]
    brushed(s, STEEL, "tv_steel_l", tone=1)
    s.hline(0, 0, 19, STEEL[0]); s.vline(0, 0, 9, STEEL[0])
    d = r["steel_d"]
    brushed(d, STEEL, "tv_steel_d", tone=2)
    d.hline(0, 0, 19, STEEL[1])


def block_texture(path):
    cv, r = layout()
    paint_edges(r)
    paint_front(r["front"])
    paint_back(r["back"])
    cv.save(path)
    write_model()
    print("drew", path)


# ---------------------------------------------------------------- the Store icon
def shop_icon(path):
    """32 x 32 front view: the TV with its home screen, a slim neck, a flat foot and a soft shadow."""
    cv = Canvas(32, 32)
    f = cv.region(0, 0, 32, 32, "icon")
    f.rect(1, 4, 30, 22, BEZEL)
    f.hline(4, 1, 30, BEZEL_HI); f.vline(1, 5, 21, BEZEL_HI)
    f.hline(22, 2, 30, BEZEL_LO); f.vline(30, 5, 22, BEZEL_LO)
    home_screen(f, 2, 5, 28, 16)
    for i in range(4):
        f.tint(7 - i, 6 + i, hx("#ffffff"), 0.2)
    f.px(15, 21, LED); f.px(14, 21, mix(BEZEL, LED, 0.35)); f.px(16, 21, mix(BEZEL, LED, 0.35)); f.px(15, 22, mix(BEZEL_LO, LED, 0.3))
    for x, y in ((1, 4), (30, 4), (1, 22), (30, 22)):
        f.px(x, y, (0, 0, 0, 0))
    # the neck (lit on the left) and the foot
    f.rect(13, 23, 18, 25, STEEL[2]); f.vline(13, 23, 25, STEEL[1]); f.vline(18, 23, 25, STEEL[3])
    f.rect(8, 26, 23, 27, STEEL[1]); f.hline(26, 8, 23, STEEL[0]); f.hline(27, 8, 23, STEEL[3])
    f.px(8, 26, (0, 0, 0, 0)); f.px(23, 26, (0, 0, 0, 0))
    f.hline(28, 10, 21, (10, 13, 36, 90)); f.hline(29, 13, 18, (10, 13, 36, 50))
    cv.save(path)
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1] if len(sys.argv) > 1 else TEXTURE)
    shop_icon(sys.argv[2] if len(sys.argv) > 2 else ICON)
