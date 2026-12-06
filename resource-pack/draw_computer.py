"""Draws the Minigame Computer (galaxysmp:computer) texture AND the model shared by both computers (geometry.galaxysmp_computer).

A shop till: the big staff screen faces the front (north / -z), a small customer screen sticks out of the back.
The decorative Computer (draw_desktop.py) uses the very same model and hardware, only the two screens differ.

The texture is 64 x 64: two texels per block pixel, so a screen has 24 x 14 real pixels to draw on (it used to have about 14 x 7).
Every cube uses per-face UV, and its faces use exactly 2 texels per block unit, so every pixel on the screen has the same size.

Usage: python3 draw_computer.py <texture.png>        (also rewrites src/models/blocks/galaxysmp_computer.geo.json)
"""
import os
import random
import sys

from pixelkit import Canvas, bone, cube_faces, hx, mix, write_geo, CYAN, BLUE, INDIGO, VIOLET, PINK, STAR, GOLD
from blockart import (SILVER, BEZEL, BEZEL_HI, brushed, crop, glow, monitor_face, planet, stars, text, vgrad)

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_computer.geo.json")
GAMES = [hx("#55eeff"), hx("#3b8bff"), hx("#9a6bff"), hx("#ff7ad9")]      # the four little game tiles in the dock


# ---------------------------------------------------------------- layout, hardware and model (shared by both computers)
def layout():
    """A fresh 64 x 64 canvas with every region reserved (in a fixed order, so the layout never changes by accident)."""
    cv = Canvas(64, 64)
    r = {"staff": cv.alloc(28, 22, "staff"), "customer": cv.alloc(16, 12, "customer"), "back": cv.alloc(24, 18, "back"),
         "base_top": cv.alloc(16, 12, "base_top"), "kb_top": cv.alloc(14, 4, "kb_top"),
         "light": cv.alloc(28, 22, "silver_light"), "dark": cv.alloc(28, 22, "silver_dark")}
    return cv, r


def hardware(r):
    """Everything that is not a screen: brushed silver, the back with its planet logo and vents, the base, the keyboard."""
    brushed(r["light"], tone=1, seed="light"); brushed(r["dark"], tone=2, seed="dark")
    # the back of the monitor: aluminium, a glossy planet logo, vents and a row of ports
    b = r["back"]
    brushed(b, tone=1, seed="back")
    b.hline(0, 0, 23, SILVER[0]); b.vline(0, 0, 17, SILVER[0]); b.hline(17, 0, 23, SILVER[2]); b.vline(23, 0, 17, SILVER[2])
    # Only the top strip (rows 0-3), the two side margins (cols 0-3 / 20-23) and the bottom rows show: the customer screen covers the middle.
    planet(b, 11.5, 1.5, 1.5, [hx("#d4fbff"), hx("#55eeff"), hx("#6f6bff"), hx("#3b3fa0")], ring=(4.2, 0.9, -10, hx("#ffffff")))
    for x in (1, 2, 21, 22):                                    # vent slots on both sides
        b.vline(x, 5, 13, SILVER[3])
    for x in (1, 2, 21, 22):
        b.px(x, 14, SILVER[0])
    for x in (4, 6):                                            # ports along the bottom
        b.rect(x, 16, x + 1, 16, hx("#2a3050"))
    b.px(19, 16, hx("#55ff9a"))
    # the base: darker aluminium with a soft ring where the stand sits
    t = r["base_top"]
    brushed(t, tone=2, seed="base")
    t.hline(0, 0, 15, SILVER[1]); t.vline(0, 0, 11, SILVER[1])
    glow(t, 8, 3, 5, hx(CYAN), 0.18)
    # the keyboard: a dark slab with light key caps and a long space bar
    k = r["kb_top"]
    k.fill(hx("#262c46"))
    for row, y in enumerate((0, 1, 2)):
        for x in range(1 + (row % 2), 13, 2):
            k.px(x, y, hx("#6a76a8") if row else hx("#8a96c8"))
    k.hline(3, 3, 10, hx("#6a76a8"))
    k.px(0, 3, hx("#55eeff"))


def cubes(r):
    """The model: faces use whole-number block sizes x 2 texels, so nothing is stretched."""
    L, D = r["light"], r["dark"]
    def faces(n, s, e, w, u, d):
        return {"north": n, "south": s, "east": e, "west": w, "up": u, "down": d}
    def metal(dims, tone, size_w, size_h, size_d):
        """Plain metal on every face of a cube of w x h x d block units."""
        src = L if tone == "light" else D
        return faces(crop(src, size_w * 2, size_h * 2), crop(src, size_w * 2, size_h * 2), crop(src, size_d * 2, size_h * 2),
                     crop(src, size_d * 2, size_h * 2), crop(src, size_w * 2, size_d * 2), crop(src, size_w * 2, size_d * 2))
    out = []
    # monitor front panel (screen on its front)
    f = metal(None, "light", 14, 11, 1); f["north"] = r["staff"]; f["south"] = crop(D, 28, 22)
    out.append(cube_faces([-7, 4, -2], [14, 11, 1], f))
    # the thicker rear shell
    f = metal(None, "dark", 12, 9, 1); f["south"] = r["back"]
    out.append(cube_faces([-6, 5, -1], [12, 9, 1], f))
    # neck between the shell and the customer screen
    out.append(cube_faces([-1, 8, 0], [2, 2, 1], metal(None, "dark", 2, 2, 1)))
    # customer screen (faces the players)
    f = metal(None, "dark", 8, 6, 1); f["south"] = r["customer"]
    out.append(cube_faces([-4, 6, 1], [8, 6, 1], f))
    # the stand under the monitor
    out.append(cube_faces([-2, 1, -2], [4, 3, 1], metal(None, "dark", 4, 3, 1)))
    # the foot
    f = metal(None, "light", 8, 1, 6); f["up"] = r["base_top"]
    out.append(cube_faces([-4, 0, -4], [8, 1, 6], f))
    # a little keyboard on the foot
    k = r["kb_top"]; edge = crop(D, 14, 1)
    out.append(cube_faces([-3.5, 1, -4], [7, 0.5, 2], faces(edge, edge, crop(D, 4, 1), crop(D, 4, 1), k, edge)))
    return out


def write_model():
    bones = [bone("computer", None, (0, 0, 0), None)]
    r_cv, r = layout()
    bones[0]["cubes"] = cubes(r)
    write_geo(MODEL, "geometry.galaxysmp_computer", 64, 64, bones, (2, 2), (0, 0.5, 0))


# ---------------------------------------------------------------- the screens
def galaxy_screen(reg, rect):
    """The Minigame Computer's wallpaper: deep space, a ringed planet, nebula glow, a menu bar and a dock of four game tiles."""
    x0, y0, x1, y1 = rect
    vgrad(reg, [(0, hx("#070a22")), (0.55, hx("#1b1368")), (1, hx("#3a1c8e"))], x0, y0, x1, y1)
    glow(reg, x0 + 3, y1 - 2, 10, hx(PINK), 0.55, x0, y0, x1, y1)
    glow(reg, x1 - 5, y0 + 4, 9, hx(CYAN), 0.40, x0, y0, x1, y1)
    stars(reg, 16, "galaxy", x0, y0 + 2, x1, y1 - 5)
    planet(reg, x0 + 15.5, y0 + 6.5, 3.9, [hx("#d4fbff"), hx("#55eeff"), hx("#6b6bff"), hx("#3a2f9a")],
           ring=(6.6, 1.5, -17, hx("#a8d8ff")), clip=rect)
    for sx, sy in ((x0 + 5, y0 + 4), (x0 + 21, y0 + 2)):        # two twinkles
        reg.px(sx, sy, hx("#ffffff"))
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            reg.tint(sx + dx, sy + dy, hx(CYAN), 0.5)
    # menu bar
    reg.hline(y0, x0, x1, hx("#05071a"))
    for i, c in enumerate((hx("#ff6f91"), hx("#ffd36b"), hx("#55ff9a"))):
        reg.px(x0 + 1 + i * 2, y0, c)
    reg.hline(y0, x1 - 4, x1 - 1, hx("#9fb2e8"))
    # the dock: four glowing game tiles with a light top edge
    reg.rect(x0 + 4, y1 - 3, x1 - 4, y1, hx("#0b0f33"))
    reg.hline(y1 - 3, x0 + 4, x1 - 4, hx("#2b3680"))
    for i, c in enumerate(GAMES):
        tx = x0 + 6 + i * 4
        reg.rect(tx, y1 - 2, tx + 2, y1 - 1, c)
        reg.hline(y1 - 2, tx, tx + 2, mix(c, (255, 255, 255), 0.55))


def galaxy_customer(reg):
    """The small screen that faces the players: a night-blue panel with a title bar, a Join and a Watch button."""
    reg.fill(BEZEL); reg.hline(0, 0, 15, BEZEL_HI); reg.vline(0, 0, 11, BEZEL_HI)
    rect = (1, 1, 14, 10)
    vgrad(reg, [(0, hx("#0c2a66")), (1, hx("#15207a"))], *rect)
    glow(reg, 12, 2, 6, hx(CYAN), 0.4, *rect)
    reg.hline(1, 1, 14, hx("#0a1240"))                                      # title bar
    reg.px(2, 1, hx(GOLD)); reg.hline(1, 5, 11, hx("#8fa8f0"))              # a star, and the title
    reg.rect(2, 4, 6, 7, hx("#ffc94a")); reg.hline(4, 2, 6, hx("#fff0a8")); reg.hline(7, 2, 6, hx("#d39a1c"))       # Join (gold)
    reg.rect(9, 4, 13, 7, hx("#45d98a")); reg.hline(4, 9, 13, hx("#b8ffd8")); reg.hline(7, 9, 13, hx("#22995c"))    # Watch (green)
    reg.hline(5, 3, 5, hx("#7a5200")); reg.hline(5, 10, 12, hx("#0b5a34"))
    reg.hline(10, 1, 14, hx("#0a1240"))


def paint(path):
    cv, r = layout()
    hardware(r)
    rect = monitor_face(r["staff"], 4)
    galaxy_screen(r["staff"], rect)
    galaxy_customer(r["customer"])
    cv.save(path)
    write_model()
    print("drew", path)


if __name__ == "__main__":
    paint(sys.argv[1])
