# Draws the decorative Laptop (galaxysmp:laptop): a thin silver laptop, open on the desk, with a
# dark-blue galaxy desktop on its screen, a black keyboard with a trackpad, and a glowing planet on the lid.
# Also draws a flat front-view icon used by the /shop menu.
# Two pixels per block pixel (a 64x64 texture), so the screen and keys stay crisp.
#
# 64x64 texture layout (x, y, width x height), matching src/models/blocks/galaxysmp_laptop.geo.json:
#   (0,0)   28x18  screen (lid, front)         (28,0)  28x18  lid back, with the planet logo
#   (56,0)   2x18  lid side                    (58,0)   2x18  lid side
#   (0,18)  28x2   lid top                     (28,18) 28x2   lid bottom
#   (0,20)  28x20  deck: keyboard and trackpad (28,20) 28x20  underside
#   (0,40)  28x2   deck front lip              (28,40) 28x2   deck back
#   (0,42)  20x2   deck side (ports)           (28,42) 20x2   deck side
#   (60,0)   2x2   hinge
# Usage: python3 draw_laptop.py <block texture.png> <shop icon.png>
import math
import sys
from PIL import Image, ImageDraw

SILVER, SILVER_D, SILVER_L = (205, 208, 215, 255), (172, 176, 186, 255), (228, 230, 236, 255)
BEZEL = (12, 13, 18, 255)
KEY, KEY_GAP, WELL = (70, 74, 88, 255), (32, 34, 42, 255), (38, 40, 48, 255)
WHITE = (245, 247, 252, 255)


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)


def screen(im, d, x0, y0):
    """A 26x16 galaxy desktop: a dark-blue to purple sky, a menu bar, a small window, a widget and a dock."""
    w, h = 26, 16
    for y in range(h):
        for x in range(w):
            t = (x / (w - 1)) * 0.65 + (y / (h - 1)) * 0.35
            c = mix((18, 30, 96), (118, 62, 190), t)
            d.point((x0 + x, y0 + y), fill=c)
    # a soft cyan glow in the bottom-left
    for y in range(h):
        for x in range(w):
            r = ((x - 3) ** 2 + (y - 15) ** 2) ** 0.5
            if r < 7:
                base = im.getpixel((x0 + x, y0 + y))
                d.point((x0 + x, y0 + y), fill=mix(base[:3], (60, 200, 245), (1 - r / 7) * 0.45))
    for x, y in ((3, 4), (23, 3), (11, 14), (20, 12), (1, 9), (24, 9)):  # stars
        d.point((x0 + x, y0 + y), fill=(235, 240, 255, 255))
    d.rectangle((x0, y0, x0 + w - 1, y0), fill=(14, 18, 52, 255))           # menu bar
    d.point((x0 + 1, y0), fill=WHITE); d.point((x0 + 3, y0), fill=(190, 200, 240, 255))
    d.point((x0 + 5, y0), fill=(190, 200, 240, 255))
    d.line((x0 + 21, y0, x0 + 24, y0), fill=WHITE)                          # the clock
    # a window with a blue title bar and three lines of text
    d.rectangle((x0 + 5, y0 + 3, x0 + 17, y0 + 11), fill=(238, 241, 252, 255))
    d.rectangle((x0 + 5, y0 + 3, x0 + 17, y0 + 4), fill=(70, 120, 245, 255))
    d.point((x0 + 6, y0 + 3), fill=(255, 110, 120, 255)); d.point((x0 + 8, y0 + 3), fill=(255, 200, 90, 255))
    d.point((x0 + 10, y0 + 3), fill=(90, 220, 150, 255))
    for i, ln in enumerate((9, 7, 8)):
        d.line((x0 + 7, y0 + 6 + i * 2, x0 + 7 + ln - 1, y0 + 6 + i * 2), fill=(150, 160, 205, 255))
    d.rectangle((x0 + 14, y0 + 9, x0 + 16, y0 + 10), fill=(255, 190, 70, 255))
    # a glass widget on the right
    d.rectangle((x0 + 19, y0 + 3, x0 + 24, y0 + 8), fill=(150, 130, 230, 255))
    d.line((x0 + 19, y0 + 3, x0 + 24, y0 + 3), fill=(200, 190, 250, 255))
    d.rectangle((x0 + 20, y0 + 5, x0 + 21, y0 + 6), fill=(255, 255, 255, 255))
    # dock with five app icons
    d.rectangle((x0 + 5, y0 + 12, x0 + 20, y0 + 15), fill=(24, 28, 70, 255))
    for i, c in enumerate(((255, 196, 60), (240, 96, 96), (80, 170, 250), (120, 225, 150), (200, 120, 255))):
        d.rectangle((x0 + 6 + i * 3, y0 + 13, x0 + 7 + i * 3, y0 + 14), fill=c + (255,))


def block_texture(path):
    im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Screen (lid front): black bezel around the desktop
    d.rectangle((0, 0, 27, 17), fill=BEZEL)
    screen(im, d, 1, 1)
    d.point((13, 0), fill=(40, 44, 60, 255)); d.point((14, 0), fill=(40, 44, 60, 255))   # camera
    # Lid back: brushed silver with a glowing planet and a ring
    for y in range(18):
        d.line((28, y, 55, y), fill=mix(SILVER_L[:3], SILVER[:3], y / 17))
    cx, cy = 41, 8
    ring = [(round(5.4 * math.cos(t / 20 * math.pi)), round(1.7 * math.sin(t / 20 * math.pi) - 0.35 * math.cos(t / 20 * math.pi)))
            for t in range(40)]
    for t, (rx, ry) in enumerate(ring):                       # the back half of the ring, behind the planet
        if ry < 0:
            d.point((cx + rx, cy + ry), fill=(150, 156, 175, 255))
    for yy in range(-3, 4):
        for xx in range(-3, 4):
            r = (xx * xx + yy * yy) ** 0.5
            if r <= 3.2:
                t = max(0, min(1, (xx + yy + 3) / 6))
                d.point((cx + xx, cy + yy), fill=mix((111, 211, 251), (154, 107, 255), t))
    for rx, ry in ring:                                       # the front half, across the planet
        if ry >= 0:
            d.point((cx + rx, cy + ry), fill=(248, 250, 255, 255))
    # Lid top, bottom and sides
    d.rectangle((0, 18, 27, 19), fill=SILVER_L); d.rectangle((28, 18, 55, 19), fill=SILVER_D)
    d.rectangle((56, 0, 57, 17), fill=SILVER); d.rectangle((58, 0, 59, 17), fill=SILVER)
    # Deck (top): silver, a dark keyboard well with five rows of keys, speaker grilles and a trackpad
    d.rectangle((0, 20, 27, 39), fill=SILVER_L)
    d.rectangle((2, 21, 25, 31), fill=WELL)
    for r, y in enumerate((22, 24, 26, 28)):
        for x in range(3, 24, 3):
            d.line((x, y, x + 1, y), fill=KEY)
    d.line((4, 30, 8, 30), fill=KEY); d.line((10, 30, 17, 30), fill=KEY); d.line((19, 30, 23, 30), fill=KEY)   # bottom row, long space bar
    for y in range(22, 31, 2):                                                                               # speaker grilles
        d.point((0, y), fill=SILVER_D); d.point((27, y), fill=SILVER_D)
    d.rectangle((9, 33, 18, 38), fill=(222, 225, 233, 255), outline=(176, 181, 194, 255))                        # trackpad
    d.line((12, 39, 15, 39), fill=SILVER_D)                                                                  # finger lip
    # Underside, with four little rubber feet
    d.rectangle((28, 20, 55, 39), fill=(58, 62, 74, 255))
    for fx, fy in ((29, 21), (53, 21), (29, 37), (53, 37)):
        d.rectangle((fx, fy, fx + 1, fy + 1), fill=(24, 25, 32, 255))
    # Deck edges
    d.rectangle((0, 40, 27, 41), fill=SILVER); d.line((12, 40, 15, 40), fill=SILVER_D)                           # front, with the lip
    d.rectangle((28, 40, 55, 41), fill=SILVER_D)
    d.rectangle((0, 42, 19, 43), fill=SILVER); d.rectangle((5, 42, 7, 43), fill=(28, 30, 38, 255))             # side with a USB-C port
    d.rectangle((28, 42, 47, 43), fill=SILVER)
    d.rectangle((33, 42, 35, 43), fill=(28, 30, 38, 255))
    d.rectangle((60, 0, 61, 1), fill=(48, 52, 66, 255))                                                      # hinge
    im.save(path)
    print("drew", path)


def shop_icon(path):
    """32x32 front view: the open laptop, desktop on screen, silver base."""
    im = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((2, 3, 29, 21), radius=2, fill=BEZEL)
    screen(im, d, 3, 4)
    d.polygon(((1, 22), (30, 22), (31, 26), (0, 26)), fill=SILVER_L)
    d.line((0, 26, 31, 26), fill=SILVER_D)
    d.rectangle((12, 22, 19, 23), fill=SILVER_D)
    d.rectangle((6, 27, 25, 27), fill=(0, 0, 0, 70))   # a soft shadow
    im.save(path)
    print("drew", path)


block_texture(sys.argv[1])
shop_icon(sys.argv[2])
