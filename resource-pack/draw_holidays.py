# The holiday pictures on the Play screen (textures/ui/gsmp_hol_*.png, 192x160, see-through background), in the
# "Voxel Nebula" style (see pixel_kit.py): chunky gold-and-colour pixel objects with a soft brand-colour glow.
# Each one is drawn on a small 48x40 grid and enlarged 4 times, so the pixels stay big and crisp.
#   chanukah_1..8 (a menorah with that many candles lit), lagbaomer (bonfire), pesach (matzah and cup), purim (mask),
#   rosh (pomegranate and honey), shavuot (wheat), sukkot (etrog and lulav), tubishvat (fruit tree)
# Usage: python3 draw_holidays.py [src/textures/ui]
import math, os, random, sys
from PIL import Image, ImageDraw
from pixel_kit import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures", "ui")
W, H = 48, 40
GOLD, STEEL = RAMPS["gold"], RAMPS["steel"]


def canvas():
    return Image.new("RGBA", (W, H))


def blob(im, cx, cy, rx, ry, ramp, light=(-0.5, -0.6)):
    """A shaded egg / ball (like pixel_kit.sphere, but wider than tall or the other way round)."""
    lx, ly = light
    lz = (1 - lx * lx - ly * ly) ** 0.5
    R = RAMPS[ramp] if isinstance(ramp, str) else ramp
    for y in range(im.height):
        for x in range(im.width):
            dx, dy = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry
            d2 = dx * dx + dy * dy
            if d2 > 1:
                continue
            k = dx * lx + dy * ly + (1 - d2) ** 0.5 * lz
            put(im, x, y, R[0 if k > 0.84 else 1 if k > 0.45 else 2 if k > 0.0 else 3 if k > -0.4 else 4])


def glow(im, cx, cy, r, color, strength=70):
    """A soft glow in three flat steps (pixel-art style) under the picture."""
    for y in range(im.height):
        for x in range(im.width):
            d = math.hypot(x + 0.5 - cx, (y + 0.5 - cy) * 1.15) / r
            if d < 1 and im.getpixel((x, y))[3] == 0:
                step = 3 if d < 0.45 else 2 if d < 0.72 else 1
                im.putpixel((x, y), rgba(color, strength * step // 3))


def flame(im, cx, y_base, h, hw):
    """A flame whose bottom is at y_base: orange outside, yellow, then a white-hot core. hw = half width at its widest."""
    for r in range(h):
        t = r / (h - 1)                                  # 0 at the tip .. 1 at the base
        half = hw * (math.sin(min(1.0, t * 1.25) * math.pi / 2) ** 1.3) * (1 - 0.25 * t * t)
        y = y_base - (h - 1) + r
        for x in range(cx - int(half + 0.5), cx + int(half + 0.5) + 1):
            d = abs(x - cx) / max(0.5, half)
            core = d < 0.4 and t > 0.45
            mid = d < 0.75 and t > 0.2
            put(im, x, y, RAMPS["orange"][1] if not mid else GOLD[1] if not core else GOLD[0])
    put(im, cx, y_base - h + 1, RAMPS["orange"][0] if h > 4 else RAMPS["orange"][1])


def finish(im, name, glow_at, color):
    im = outline(im, NAVY_0, 0.45)
    full = canvas()
    glow(full, *glow_at, color)
    full.alpha_composite(im)
    full.resize((W * 4, H * 4), Image.NEAREST).save(os.path.join(OUT, f"gsmp_hol_{name}.png"))


# ---------------------------------------------------------------- chanukah: a menorah, `lit` candles burning
def menorah(lit):
    im = canvas()
    xs = [7 + 4 * i for i in range(9)]                   # candle x positions, the middle one (the helper) is taller
    for x in range(5, 44):                               # the bowl-shaped arms: the lower half of a wide ellipse
        d = ((x + 0.5 - 24) / 19.5)
        if abs(d) <= 1:
            yy = 22 + 9 * math.sqrt(1 - d * d)
            for y in range(int(yy) - 1, int(yy) + 1):
                put(im, x, y, GOLD[0] if y == int(yy) - 1 and d < 0 else GOLD[2] if d < 0.3 else GOLD[3])
    rect(im, 22, 31, 25, 35, GOLD[2]); rect(im, 22, 31, 22, 35, GOLD[1]); rect(im, 25, 31, 25, 35, GOLD[3])   # the stem
    rect(im, 15, 36, 32, 37, GOLD[2]); rect(im, 15, 36, 32, 36, GOLD[1]); rect(im, 17, 38, 30, 38, GOLD[4])    # the foot
    put(im, 23, 33, GOLD[0]); put(im, 24, 33, GOLD[0])
    # which candles burn: night n lights the helper (middle) and the n candles starting from the right
    order = [8, 7, 6, 5, 3, 2, 1, 0]                     # right to left, the middle (4) is the helper
    burning = {4} | set(order[:lit])
    for i, x in enumerate(xs):
        top = 15 if i == 4 else 18
        d = (x + 0.5 - 24) / 19.5
        bottom = int(22 + 9 * math.sqrt(max(0, 1 - d * d))) - 1
        rect(im, x, top + 3, x + 1, 23, GOLD[3] if i != 4 else GOLD[2]); rect(im, x, top + 3, x, 23, GOLD[1])         # a post
        rect(im, x - 1, 24, x + 2, 24, GOLD[2]); rect(im, x - 1, 24, x - 1, 24, GOLD[1]) if False else None
        rect(im, x, top, x + 1, top + 4, RAMPS["bone"][1]); rect(im, x + 1, top, x + 1, top + 4, RAMPS["bone"][3]); put(im, x, top, RAMPS["bone"][0])   # the candle
        if i in burning:
            flame(im, x, top - 1, 5 if i == 4 else 4, 1)
            put(im, x + 1, top - 1, GOLD[1])
        else:
            put(im, x, top - 1, RAMPS["coal"][1]); put(im, x + 1, top - 1, RAMPS["coal"][2])   # a wick
    return im


for n in range(1, 9):
    finish(menorah(n), f"chanukah_{n}", (24, 20, 24), CYAN if n < 8 else PINK)
