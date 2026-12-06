"""Draws the decorative Computer (galaxysmp:desktop_computer): its 64 x 64 block texture, its own model (geometry.galaxysmp_desktop_computer)
and the 32 x 32 Store icon.

A plain, modern all-in-one desktop computer in clean silver aluminium (the Minigame Computer, draw_computer.py, is the same shape in soft blue):
  * a thin black bezel, a wide plain chin and a very thin slab body that is flat on the back (no logo anywhere),
  * a slim aluminium stand: a flat foot and a neck that leans like a tilted strut (stepped cubes, no rotation),
  * a small keyboard and a mouse on the desk in front,
  * a clean flat back with a couple of tiny ports.  There is NO customer screen.
The screen is a light-mode desktop: a soft colour-wave wallpaper, a thin translucent menu bar, a small window and a floating dock of flat app tiles.
Nothing here is space themed.

Everything uses the building blocks of draw_computer.py (same grid: two texels per block unit, so no pixel is stretched).
The model front is -z (the screen faces -z); the game rotates the block.

Usage: python3 draw_desktop.py [block texture.png] [shop icon.png]      (also rewrites src/models/blocks/galaxysmp_desktop_computer.geo.json)
"""
import os
import sys

from pixelkit import Canvas, hx, mix
from draw_computer import (FINISHES, CLEAR, dock, layout, menu_bar, paint_back, paint_front, paint_keyboard, paint_metal,
                           wave_scene, window, write_model)

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "src", "models", "blocks", "galaxysmp_desktop_computer.geo.json")
TEXTURE = os.path.join(HERE, "src", "textures", "blocks", "galaxysmp_desktop_computer.png")
ICON = os.path.join(HERE, "src", "textures", "ui", "gsmp_computer_icon.png")

APP_TILES = ["#4a90e2", "#52c77a", "#ff9f43", "#f0605a", "#ffd84a"]      # blue, green, orange, coral, yellow


def light_screen(reg, x0, y0, w, h):
    """The Computer's 28 x 16 screen: light-mode wallpaper, menu bar, a small window and a dock of five flat app tiles."""
    wave_scene(reg, x0, y0, w, h, False)
    menu_bar(reg, x0, y0, w, dark=False)
    wx, wy = x0 + 2, y0 + 2
    body, line = window(reg, wx, wy, 14, 7, False, hx("#4a90e2"))
    reg.rect(wx + 5, wy + 2, wx + 11, wy + 3, hx("#4a90e2")); reg.hline(wy + 2, wx + 5, wx + 11, hx("#7ab4f2"))
    reg.hline(wy + 5, wx + 5, wx + 12, line); reg.hline(wy + 6, wx + 5, wx + 9, line)
    dock(reg, x0 + w // 2, y0 + h - 6, APP_TILES, 1, 1, False)
    for x, y in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):         # round the corners of the glass
        reg.px(x0 + x, y0 + y, mix(reg.get(x0 + x, y0 + y), hx("#0b0c10"), 0.6))


# ---------------------------------------------------------------- the texture
def paint(r):
    fin = FINISHES["silver"]
    paint_metal(r, fin)
    paint_keyboard(r, fin)
    paint_front(r["front"], fin, light_screen)
    paint_back(r["back"], fin)


def block_texture(path=TEXTURE):
    cv, r = layout(False)
    paint(r)
    cv.save(path)
    write_model(MODEL, "geometry.galaxysmp_desktop_computer", r, False)
    print("drew", path)


# ---------------------------------------------------------------- the Store icon
def shop_icon(path=ICON):
    """32 x 32 front view: the computer with its own screen (the block's front, pixel for pixel), the stepped neck, the foot, the keyboard's edge and a soft shadow."""
    cv_tex, r = layout(False)
    paint(r)
    fin = FINISHES["silver"]
    alu = fin["alu"]
    cv = Canvas(32, 32)
    f = cv.region(0, 0, 32, 32, "icon")
    fr = r["front"]
    for y in range(22):
        for x in range(30):
            f.px(1 + x, 1 + y, fr.get(x, y))
    # the neck: four steps that recede (a little darker the further back they lean)
    for i in range(4):
        y = 23 + i
        f.hline(y, 12, 19, mix(alu[1], alu[3], i * 0.16))
        f.hline(y, 12, 12, alu[0]); f.hline(y, 19, 19, alu[3])
    f.hline(22, 12, 19, alu[3])
    # the foot and its dark rubber pad, the edge of the keyboard in front of it and the mouse beside it
    f.hline(27, 7, 24, alu[0]); f.hline(28, 7, 24, alu[2])
    f.hline(28, 8, 23, mix(alu[2], alu[3], 0.5))
    f.hline(29, 8, 23, fin["key_base"]); f.hline(29, 8, 23, mix(fin["key_base"], (255, 255, 255), 0.35))
    for x in range(10, 23, 2):
        f.px(x, 29, fin["key"])
    f.hline(29, 25, 26, fin["mouse"]); f.px(26, 29, mix(fin["mouse"], (0, 0, 0), 0.2))
    f.hline(30, 8, 23, (10, 13, 36, 90)); f.hline(30, 25, 26, (10, 13, 36, 60)); f.hline(31, 11, 20, (10, 13, 36, 40))
    cv.save(path)
    print("drew", path)


if __name__ == "__main__":
    block_texture(sys.argv[1] if len(sys.argv) > 1 else TEXTURE)
    shop_icon(sys.argv[2] if len(sys.argv) > 2 else ICON)
