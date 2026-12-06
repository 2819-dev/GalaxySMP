"""Draws the decorative Laptop (galaxysmp:laptop): its 64 x 64 block texture, its model and the 32 x 32 Store icon.

The laptop is a thin silver notebook, open on the desk, standing on the same two-texels-per-block-unit grid as the computers:
  * the screen shows a spiral-galaxy wallpaper with a glass clock widget and a dock (the Minigame Computer is a planet, the
    Computer is a dawn sky, so the three are easy to tell apart),
  * a raised, back-lit keyboard sits on the deck with a glass trackpad in front of it,
  * the lid back is brushed aluminium with a glowing planet badge that stands out a little from the metal.

Texture layout (x, y, width x height).  The first block is the old layout, unchanged, so the model keeps its uv rectangles:
  (0,0)   28x18  lid front: the screen          (28,0)  28x18  lid back
  (56,0)   2x18  lid side                       (58,0)   2x18  lid side            (60,0) 2x2 hinge
  (0,18)  28x2   lid top                        (28,18) 28x2   lid bottom
  (0,20)  28x20  deck top: keyboard, trackpad   (28,20) 28x20  underside
  (0,40)  28x2   deck front lip                 (28,40) 28x2   deck back
  (0,42)  20x2   deck side (ports)              (28,42) 20x2   deck side
New regions (the free rows below y = 44): keyboard edge, planet badge face, badge edge.

Usage: python3 draw_laptop.py <block texture.png> <shop icon.png>      (also rewrites src/models/blocks/galaxysmp_laptop.geo.json)
"""
import math
import os
import random
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo, CYAN, BLUE, INDIGO, VIOLET, PINK, STAR, GOLD
from blockart import SILVER, BEZEL, BEZEL_HI, brushed, crop, glow, planet, stars, text, vgrad

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_laptop.geo.json")
KEY_BED, KEY_CAP, KEY_HI = hx("#141a38"), hx("#8b97c8"), hx("#cfd8ff")
PORT = hx("#1c1f2e")


# ---------------------------------------------------------------- layout
def layout():
    cv = Canvas(64, 64)
    r = {}
    for name, (x, y, w, h) in {
        "screen": (0, 0, 28, 18), "back": (28, 0, 28, 18), "side_a": (56, 0, 2, 18), "side_b": (58, 0, 2, 18), "hinge": (60, 0, 2, 2),
        "lid_top": (0, 18, 28, 2), "lid_bottom": (28, 18, 28, 2), "deck": (0, 20, 28, 20), "under": (28, 20, 28, 20),
        "lip": (0, 40, 28, 2), "deck_back": (28, 40, 28, 2), "port_a": (0, 42, 20, 2), "port_b": (28, 42, 20, 2),
        "kb_edge": (0, 44, 4, 2), "badge": (4, 44, 10, 10), "badge_edge": (14, 44, 2, 2),
    }.items():
        r[name] = cv.region(x, y, w, h, name)
    return cv, r


def cubes(r):
    """Per-face UV, two texels per block unit.  The first three cubes are the original ones (deck, hinge, lid); the last two are cosmetic."""
    def all6(reg):
        return {f: reg for f in ("north", "south", "east", "west", "up", "down")}
    out = [
        # the deck (a thin slab)
        cube_faces([-7, 0, -5], [14, 1, 10], {"north": r["lip"], "south": r["deck_back"], "east": r["port_a"], "west": r["port_b"],
                                              "up": r["deck"], "down": r["under"]}),
        # the hinge
        cube_faces([-6, 1, 3.6], [12, 0.8, 0.6], all6(r["hinge"])),
        # the lid: screen on the north (front) face, the back on the south face; it stays upright
        cube_faces([-7, 1, 4.2], [14, 9, 0.8], {"north": r["screen"], "south": r["back"], "east": r["side_a"], "west": r["side_b"],
                                                "up": r["lid_top"], "down": r["lid_bottom"]}),
    ]
    # the raised keyboard: its top is a piece of the deck texture (24 x 10 texels = 12 x 5 units), so the keys are painted once
    edge = crop(r["kb_edge"], 4, 1)
    out.append(cube_faces([-6, 1, -1.5], [12, 0.4, 5], {"north": edge, "south": edge, "east": edge, "west": edge,
                                                         "up": crop(r["deck"], 24, 10, 2, 3), "down": edge}))
    # the glowing planet badge on the back of the lid (5 x 5 units, so it reads from far away)
    rim = crop(r["badge_edge"], 1, 1)
    out.append(cube_faces([-2.5, 3, 5], [5, 5, 0.25], {"north": rim, "south": r["badge"], "east": rim, "west": rim, "up": rim, "down": rim}))
    return out


def write_model():
    _, r = layout()
    bones = [bone("laptop", None, (0, 0, 0), None)]
    bones[0]["cubes"] = cubes(r)
    write_geo(MODEL, "geometry.galaxysmp_laptop", 64, 64, bones, (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- the screen
def galaxy_wallpaper(reg, x0, y0, w=26, h=16):
    """A spiral galaxy glowing in a dark-blue sky, a glass clock widget, a menu bar and a dock.  Drawn into the rectangle (x0, y0, w, h)."""
    x1, y1 = x0 + w - 1, y0 + h - 1
    vgrad(reg, [(0, hx("#080a2a")), (0.6, hx("#1a1466")), (1, hx("#2c1a80"))], x0, y0, x1, y1)
    glow(reg, x0 + 2, y1 - 1, 9, hx(CYAN), 0.38, x0, y0, x1, y1)
    stars(reg, 14, "laptop", x0, y0 + 1, x1, y1 - 5)
    # the spiral: two arms around a bright core, squashed so it looks tilted
    cx, cy = x0 + 19.5, y0 + 8
    for y in range(y0 + 1, y1 + 1):
        for x in range(x0, x1 + 1):
            dx, dy = x - cx, (y - cy) * 1.9
            r = math.hypot(dx, dy)
            arm = 0.5 + 0.5 * math.cos(2 * math.atan2(dy, dx) - 2.6 * math.log(r + 1.5))
            g = math.exp(-r / 7.0) * (0.3 + 0.75 * arm)
            g = round(g * 5) / 5                                   # five bands, so it stays pixel art
            if g > 0.1:
                col = (hx("#5b4cd8") if g < 0.35 else hx("#55b8ff") if g < 0.6 else hx("#9af0ff") if g < 0.85 else hx("#ffe6ff"))
                reg.px(x, y, mix(reg.get(x, y), col, min(0.9, g * 1.15)))
    reg.px(int(cx), int(cy), hx("#ffffff")); reg.px(int(cx) + 1, int(cy), hx("#fff0ff")); reg.px(int(cx), int(cy) + 1, hx("#ffd9f6"))
    # a pink nebula smudge and one twinkle
    glow(reg, cx + 2, cy - 5, 5, hx(PINK), 0.35, x0, y0, x1, y1)
    sx, sy = x0 + 8, y0 + 12
    reg.px(sx, sy, hx("#ffffff"))
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        reg.tint(sx + dx, sy + dy, hx(CYAN), 0.5)
    # glass clock widget (frosted violet glass: it tints whatever is under it, so the white digits stay easy to read)
    wx, wy = x0 + 2, y0 + 3
    for yy in range(wy, wy + 9):
        for xx in range(wx, wx + 14):
            reg.tint(xx, yy, hx("#5a4cd8"), 0.55)
    reg.hline(wy, wx, wx + 13, hx("#b9b2ff")); reg.vline(wx, wy, wy + 8, hx("#9f98f0"))
    text(reg, wx + 1, wy + 2, "7:30", hx("#ffffff"))
    reg.hline(wy + 7, wx + 2, wx + 11, hx("#8f86f0"))
    # menu bar
    reg.hline(y0, x0, x1, hx("#05071c"))
    for i, c in enumerate((hx("#ff6f91"), hx("#ffd36b"), hx("#55ff9a"))):
        reg.px(x0 + 1 + i * 2, y0, c)
    reg.hline(y0, x1 - 4, x1 - 1, hx("#9fb2e8"))
    # the dock: five little app icons on a dark glass bar
    reg.rect(x0 + 5, y1 - 2, x1 - 5, y1, hx("#0b0f33")); reg.hline(y1 - 2, x0 + 5, x1 - 5, hx("#2b3680"))
    for i, c in enumerate((hx("#ffc94a"), hx("#ff7a7a"), hx("#55eeff"), hx("#55e090"), hx("#c27bff"))):
        reg.rect(x0 + 6 + i * 3, y1 - 1, x0 + 7 + i * 3, y1, c)
        reg.px(x0 + 6 + i * 3, y1 - 1, mix(c, (255, 255, 255), 0.55))


# ---------------------------------------------------------------- the texture
def paint_lid(r):
    s = r["screen"]
    s.fill(BEZEL); s.hline(0, 0, 27, BEZEL_HI); s.vline(0, 0, 17, BEZEL_HI)
    galaxy_wallpaper(s, 1, 1)
    s.px(13, 0, hx("#3a4260")); s.px(14, 0, hx("#3a4260")); s.px(18, 0, hx("#55ff9a"))                  # the camera and its light
    # the lid back: brushed aluminium, lighter at the top left, with a soft cyan halo around the badge
    b = r["back"]
    brushed(b, tone=1, seed="lid_back")
    vgrad(b, [(0, SILVER[0]), (0.5, SILVER[1]), (1, SILVER[2])])
    brushed_streaks(b, "lid_back")
    b.hline(0, 0, 27, SILVER[0]); b.vline(0, 0, 17, SILVER[0]); b.hline(17, 0, 27, SILVER[3]); b.vline(27, 0, 17, SILVER[2])
    glow(b, 14, 9, 9, hx(CYAN), 0.28)
    glow(b, 17, 11, 8, hx(VIOLET), 0.22)
    # the badge: deep-blue glass, a ringed planet, a few stars and a bright rim (light on the top left, bluer on the bottom right)
    g = r["badge"]
    vgrad(g, [(0, hx("#1b1f6a")), (1, hx("#0b0d33"))])
    # an 8 x 8 hand-drawn ringed planet (H highlight, C cyan, B blue, D deep, w ring in front, g ring behind, s star)
    g.sprite(1, 1, ["......s.",
                    "..HHCB..",
                    ".HHCCBBg",
                    ".HCCCBD.",
                    ".CCwwwww",
                    "wwwBBDD.",
                    "g.BDDD..",
                    "s......p"],
             {"H": hx("#d4fbff"), "C": hx("#55eeff"), "B": hx("#6f6bff"), "D": hx("#3b3fa0"), "w": hx("#ffffff"),
              "g": hx("#8fa2e8"), "s": hx("#ffffff"), "p": hx("#ff7ad9")})
    for i in range(10):
        for c in ((i, 0), (i, 9), (0, i), (9, i)):
            g.px(*c, hx("#9fe9ff") if (c[0] + c[1]) < 10 else hx("#5f8fe8"))
    r["badge_edge"].fill(hx("#9fe9ff"))
    r["kb_edge"].fill(hx("#0b0e24")); r["kb_edge"].hline(0, 0, 3, hx("#2a3050"))
    for name in ("side_a", "side_b"):
        r[name].fill(SILVER[1]); r[name].vline(0, 0, 17, SILVER[0]); r[name].vline(1, 0, 17, SILVER[2])
    r["lid_top"].fill(SILVER[0]); r["lid_top"].hline(1, 0, 27, SILVER[1])
    r["lid_bottom"].fill(SILVER[2])
    h = r["hinge"]; h.fill(hx("#2a3048")); h.hline(0, 0, 1, hx("#6a7498")); h.hline(1, 0, 1, hx("#161a2c"))


def brushed_streaks(reg, seed):
    """Faint horizontal brushing on top of whatever is already there."""
    rnd = random.Random(seed)
    for y in range(reg.h):
        if rnd.random() < 0.4:
            for x in range(reg.w):
                reg.tint(x, y, hx("#ffffff") if rnd.random() < 0.5 else hx("#7f88a0"), 0.10)


def paint_deck(r):
    d = r["deck"]
    d.fill(SILVER[0])
    brushed(d, tone=0, seed="deck")
    for x in range(28):
        d.px(x, 0, SILVER[2]); d.px(x, 1, SILVER[1])                         # the strip under the hinge, a little darker
    # keyboard: dark bed with light key caps in rows, a long space bar, one cyan power key.  Rows 3-12, columns 2-25.
    for y in range(3, 13):
        for x in range(2, 26):
            d.px(x, y, KEY_BED)
    for row, y in enumerate((4, 6, 8)):
        for x in range(3 + (row % 2), 24, 3):
            d.rect(x, y, x + 1, y, KEY_CAP); d.px(x, y, KEY_HI if row == 0 else mix(KEY_CAP, KEY_HI, 0.45))
    for x0, x1 in ((3, 6), (8, 17), (19, 23)):                              # the bottom row: modifier keys and a long space bar
        d.hline(10, x0, x1, KEY_CAP); d.px(x0, 10, mix(KEY_CAP, KEY_HI, 0.45))
    d.px(23, 4, hx(CYAN)); d.px(24, 4, hx(CYAN))
    d.hline(12, 2, 25, hx("#2a3050"))                                         # a lit edge under the keys
    d.hline(3, 2, 25, hx("#0b0e24"))
    for y in range(4, 13, 2):                                                 # speaker grilles beside the keyboard
        d.px(0, y, SILVER[3]); d.px(27, y, SILVER[3])
    # the glass trackpad
    d.rect(9, 14, 18, 18, mix(SILVER[0], (255, 255, 255), 0.4))
    d.hline(14, 9, 18, hx("#ffffff")); d.vline(9, 14, 18, hx("#ffffff"))
    d.hline(18, 9, 18, SILVER[2]); d.vline(18, 14, 18, SILVER[2])
    d.px(13, 19, SILVER[3]); d.px(14, 19, SILVER[3])
    u = r["under"]
    u.fill(hx("#3a3f55")); brushed_streaks(u, "under")
    for fx, fy in ((1, 1), (25, 1), (1, 17), (25, 17)):                       # rubber feet
        u.rect(fx, fy, fx + 1, fy + 1, hx("#15171f"))
    u.rect(10, 8, 17, 11, hx("#303449")); u.hline(9, 11, 16, hx("#505a82"))
    r["lip"].fill(SILVER[1]); r["lip"].hline(0, 0, 27, SILVER[0]); r["lip"].hline(0, 12, 15, SILVER[3])     # front edge with the finger notch
    r["deck_back"].fill(SILVER[2])
    for name in ("port_a", "port_b"):
        p = r[name]
        p.fill(SILVER[1]); p.hline(0, 0, 19, SILVER[0]); p.hline(1, 0, 19, SILVER[2])
    r["port_a"].rect(4, 0, 6, 1, PORT); r["port_a"].rect(9, 0, 11, 1, PORT)             # two USB-C ports
    r["port_b"].rect(5, 0, 5, 1, PORT); r["port_b"].px(12, 0, hx("#55ff9a"))             # a headphone jack and a charging light


def block_texture(path):
    cv, r = layout()
    paint_lid(r)
    paint_deck(r)
    cv.save(path)
    write_model()
    print("drew", path)


# ---------------------------------------------------------------- the Store icon
def shop_icon(path):
    """32 x 32 front view: the open laptop with the galaxy on its screen, a silver base seen at a low angle, and a soft shadow."""
    cv = Canvas(32, 32)
    f = cv.region(0, 0, 32, 32, "icon")
    f.rect(2, 3, 29, 21, BEZEL); f.hline(3, 3, 28, BEZEL_HI); f.vline(2, 4, 20, BEZEL_HI)
    galaxy_wallpaper(f, 3, 4)
    f.px(15, 3, hx("#3a4260")); f.px(16, 3, hx("#3a4260"))
    for x, y in ((2, 3), (29, 3), (2, 21), (29, 21)):                           # round the lid corners
        f.px(x, y, (0, 0, 0, 0))
    # the base: a low trapezoid, light on top, a dark keyboard strip, a darker front edge
    for y in range(22, 27):
        x0, x1 = (1, 30) if y < 25 else (0, 31)
        f.hline(y, x0, x1, mix(SILVER[0], SILVER[1], (y - 22) / 4))
    f.hline(22, 1, 30, SILVER[0]); f.hline(22, 13, 18, SILVER[3])               # the finger notch in the lid gap
    f.hline(23, 3, 28, KEY_BED)
    for x in range(4, 28, 2):
        f.px(x, 23, KEY_CAP)
    f.hline(24, 12, 19, mix(SILVER[0], (255, 255, 255), 0.5))                     # the trackpad
    f.hline(26, 0, 31, SILVER[3])
    f.hline(27, 3, 28, (10, 13, 36, 90)); f.hline(28, 6, 25, (10, 13, 36, 50))     # a soft shadow on the desk
    cv.save(path)
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1])
    shop_icon(sys.argv[2])
