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


_STARS = []


def star(x, y, c):
    """A twinkle, drawn after the outline so it stays clean (collected here and painted by finish())."""
    _STARS.append((x, y, c))


def finish(im, name, glow_at, color):
    im = outline(im, NAVY_0, 0.45)
    full = canvas()
    glow(full, *glow_at, color)
    full.alpha_composite(im)
    for x, y, c in _STARS:
        sparkle(full, x, y, c)
    _STARS.clear()
    full.resize((W * 4, H * 4), Image.NEAREST).save(os.path.join(OUT, f"gsmp_hol_{name}.png"))


# ---------------------------------------------------------------- chanukah: a menorah, `lit` candles burning
# A classic chanukiah: a footed stem, four curved arms on each side (nested like bowls, the inner pair leaving the stem
# highest), nine candle cups side by side with the helper (shamash) in the middle on its own higher cup.
def menorah(lit):
    im = canvas()
    CUP_Y, SH_Y = 21, 16                                   # top row of the candle cups (the helper's cup is higher)
    xs = [3 + 5 * i for i in range(9)]                      # left pixel of each 2-pixel candle (the middle one is the helper)
    joins = [25, 28, 31, 34]                                # where the arms leave the stem (inner pair first)
    stem_top, stem_bot = SH_Y + 3, 34
    # the arms: a quarter of an ellipse from the stem up to the cup, on both sides
    for k in range(4):
        y_join = joins[k]
        d = 5 * (k + 1)                                    # distance from the middle to this pair of cups
        ry = y_join - (CUP_Y + 2)
        for step in range(0, 181):
            t = math.radians(step / 2)                      # 0 = at the stem, 90 = under the cup
            for sign in (-1, 1):
                x = 24 + sign * d * math.sin(t)
                y = CUP_Y + 2 + ry * math.cos(t)
                px = int(math.floor(x if sign > 0 else x)) if sign > 0 else int(math.floor(x))
                py = int(round(y))
                top = t > math.radians(55)
                c = (GOLD[1] if top else GOLD[2]) if sign < 0 else (GOLD[2] if top else GOLD[3])
                put(im, px, py, c)
    # the stem (2 pixels wide, lit on the left) and a knob where each pair of arms leaves it
    rect(im, 23, stem_top, 24, stem_bot, GOLD[2]); rect(im, 23, stem_top, 23, stem_bot, GOLD[1]); rect(im, 24, stem_top, 24, stem_bot, GOLD[3])
    for y in joins:
        rect(im, 22, y - 1, 25, y, GOLD[2]); rect(im, 22, y - 1, 25, y - 1, GOLD[0]); rect(im, 25, y - 1, 25, y, GOLD[3])
    # the foot
    for i, (x0, x1) in enumerate([(21, 26), (19, 28), (16, 31)]):
        y = stem_bot + 1 + i
        rect(im, x0, y, x1, y, GOLD[2]); put(im, x0, y, GOLD[1]); rect(im, x1 - 1, y, x1, y, GOLD[3])
    rect(im, 16, stem_bot + 3, 31, stem_bot + 3, GOLD[4]); rect(im, 17, stem_bot + 3, 22, stem_bot + 3, GOLD[3])
    # night n lights the helper (middle) and the n candles starting from the right
    order = [8, 7, 6, 5, 3, 2, 1, 0]
    burning = {4} | set(order[:lit])
    for i in range(9):
        x = xs[i]
        cup = SH_Y if i == 4 else CUP_Y
        top = cup - 8                                       # top of the candle (8 pixels tall)
        rect(im, x - 1, cup, x + 2, cup, GOLD[1]); rect(im, x, cup + 1, x + 1, cup + 1, GOLD[2]); put(im, x + 1, cup + 1, GOLD[3])
        put(im, x - 1, cup, GOLD[0])
        on = i in burning
        c = RAMPS["cyan"] if on else [lerp(v, NAVY_2, 0.5) for v in RAMPS["cyan"]]
        rect(im, x, top, x + 1, cup - 1, c[2]); rect(im, x, top, x, cup - 1, c[1]); rect(im, x + 1, top, x + 1, cup - 1, c[3])
        put(im, x, top, c[0] if on else c[1])
        if on:
            flame(im, x, top - 1, 5 if i == 4 else 4, 1)
            put(im, x + 1, top - 1, GOLD[1]); put(im, x + 1, top - 2, RAMPS["orange"][1])
        else:
            put(im, x, top - 1, RAMPS["coal"][1]); put(im, x, top - 2, RAMPS["coal"][2])                              # a cold wick
    return im


os.makedirs(OUT, exist_ok=True)
for n in range(1, 9):
    finish(menorah(n), f"chanukah_{n}", (24, 20, 24), CYAN if n < 8 else PINK)


# ---------------------------------------------------------------- lag ba'omer: a bonfire
def bonfire():
    im = canvas()
    wood = RAMPS["wood"]
    for (x0, y0, x1, y1) in ((6, 36, 38, 28), (10, 28, 42, 36)):                   # two crossed logs, 4 pixels thick
        for k, c in enumerate((wood[1], wood[2], wood[2], wood[3])):
            line(im, x0, y0 + k - 2, x1, y1 + k - 2, c)
    for x, y in ((6, 34), (7, 35), (11, 28), (12, 29)):                              # the cut ends of the logs
        put(im, x, y, wood[0])
    flame(im, 24, 33, 24, 8)                                                         # the big flame, and two small tongues
    flame(im, 15, 33, 14, 4)
    flame(im, 33, 33, 15, 4)
    rng = random.Random(6)
    for _ in range(10):                                                              # sparks flying up
        put(im, rng.randrange(10, 38), rng.randrange(2, 16), rng.choice((RAMPS["orange"][1], GOLD[1], PINK, WHITE)))
    return im


finish(bonfire(), "lagbaomer", (24, 22, 24), RAMPS["orange"][2])


# ---------------------------------------------------------------- pesach: matzah and the cup
def seder():
    im = canvas()
    TAN = [(255, 240, 200), (240, 208, 148), (214, 170, 104), (170, 124, 80), (110, 76, 56)]
    for y in range(9, 31):                                                            # the matzah: a toasted square with holes
        for x in range(4, 26):
            u, v = (x - 4) / 21, (y - 9) / 21
            c = TAN[1] if u + v < 0.8 else TAN[2]
            if x in (4, 5) or y in (9, 10):
                c = TAN[0]
            elif x in (24, 25) or y in (29, 30):
                c = TAN[3]
            put(im, x, y, c)
    for gy in range(0, 4):
        for gx in range(0, 4):
            x, y = 8 + gx * 4, 13 + gy * 4
            put(im, x, y, TAN[4]); put(im, x + 1, y, TAN[3]); put(im, x, y + 1, TAN[3])
    for x, y in ((10, 12), (20, 17), (13, 25), (22, 27), (7, 21)):                    # toasted spots
        put(im, x, y, TAN[3])
    for y in range(14, 23):                                                           # the cup: a gold bowl with red wine in it
        for x in range(29, 44):
            d = math.hypot((x + 0.5 - 36) / 7.2, (y + 0.5 - 15) / 7.6)
            if d > 1:
                continue
            wall = d > 0.8 or y >= 20
            c = (GOLD[0] if y == 14 else GOLD[1] if x < 36 else GOLD[3]) if wall or y == 14 else (RAMPS["red"][1] if x < 34 and y < 17 else RAMPS["red"][2] if y < 18 else RAMPS["red"][3])
            put(im, x, y, c)
    rect(im, 35, 23, 36, 30, GOLD[2]); rect(im, 35, 23, 35, 30, GOLD[1]); put(im, 36, 26, GOLD[3])
    rect(im, 31, 31, 40, 32, GOLD[2]); rect(im, 31, 31, 40, 31, GOLD[0]); rect(im, 33, 33, 38, 33, GOLD[4])
    star(42, 8, WHITE); star(3, 6, CYAN)
    return im


finish(seder(), "pesach", (24, 20, 22), VIOLET)


# ---------------------------------------------------------------- purim: a masquerade mask
def mask():
    im = canvas()
    shape = silhouette(lambda d: d.polygon([(4, 18), (12, 12), (24, 15), (36, 12), (44, 18), (41, 26), (33, 29), (27, 23), (21, 23), (15, 29), (7, 26)], fill=255), size=48)
    body = cel(shape, "violet")
    im.alpha_composite(body)
    for cx in (15, 33):                                                               # the eye holes with a gold rim
        for y in range(48):
            for x in range(48):
                d = math.hypot((x + 0.5 - cx) / 5.2, (y + 0.5 - 20.5) / 3.3)
                if d <= 1.0:
                    im.putpixel((x, y), (0, 0, 0, 0)) if y < 40 else None
                elif d <= 1.35 and im.getpixel((x, y))[3]:
                    put(im, x, y, GOLD[0] if (x + y) % 5 == 0 else GOLD[1] if x < cx else GOLD[2])
    for x, y in ((24, 17), (24, 18), (23, 18), (25, 18)):                              # a gold gem on the brow
        put(im, x, y, GOLD[1]); put(im, 24, 17, GOLD[0])
    put(im, 24, 19, PINK)
    for x, y in ((9, 24), (39, 24), (12, 15), (36, 15)):                               # little gold studs
        put(im, x, y, GOLD[1]); put(im, x + 1, y + 1, GOLD[3])
    for k in range(10):                                                                # the stick
        put(im, 36 + k // 2, 28 + k, GOLD[2]); put(im, 37 + k // 2, 28 + k, GOLD[3])
    for k, c in enumerate((PINK, RAMPS["pink"][1], CYAN, RAMPS["cyan"][1])):          # feathers on the left
        line(im, 8 + k, 14 - k, 2 + k, 6 - k, c)
    return im


finish(mask(), "purim", (24, 20, 24), VIOLET)


# ---------------------------------------------------------------- rosh hashanah: a pomegranate and a drop of honey
def rosh():
    im = canvas()
    blob(im, 20, 23, 12, 12, "red")
    for x, y in ((14, 18), (18, 14), (25, 18), (22, 25), (28, 22), (15, 26), (19, 30)):    # glints on the skin
        put(im, x, y, RAMPS["red"][1])
    put(im, 13, 17, RAMPS["red"][0]); put(im, 14, 16, RAMPS["red"][0]); put(im, 15, 15, RAMPS["red"][0])
    for dx, hgt in ((-4, 2), (-2, 3), (0, 4), (2, 3), (4, 2)):                         # the crown
        for k in range(hgt):
            put(im, 20 + dx, 11 - k, GOLD[1] if dx <= 0 else GOLD[2])
    rect(im, 15, 11, 25, 12, GOLD[2]); rect(im, 15, 11, 25, 11, GOLD[1])
    drop = silhouette(lambda d: (d.polygon([(36, 11), (31, 24), (41, 24)], fill=255), d.ellipse([30, 20, 42, 33], fill=255)), size=48)
    im.alpha_composite(cel(drop, "gold"))                                              # the drop of honey
    put(im, 33, 27, GOLD[0]); put(im, 33, 28, GOLD[0]); put(im, 34, 25, GOLD[0])
    star(42, 12, WHITE); star(5, 30, PINK)
    return im


finish(rosh(), "rosh", (24, 22, 24), PINK)


# ---------------------------------------------------------------- shavuot: a bundle of wheat
def wheat():
    im = canvas()
    stalks = ((24, 38, 24, 10, 0), (22, 38, 14, 14, -1), (26, 38, 34, 14, 1))
    for x0, y0, x1, y1, side in stalks:
        pts = []
        for i in range(0, 26):
            t = i / 25
            pts.append((round(x0 + (x1 - x0) * t ** 1.6), round(y0 + (y1 - y0) * t)))
        for x, y in pts:
            put(im, x, y, GOLD[3])
        top = pts[-1]
        for k in range(6):                                                             # grains: pairs along the top
            gy = top[1] + k * 3
            gx = pts[min(25, max(0, 25 - k * 3))][0]
            for sgn in (-1, 1):
                for dx, dy in ((0, 0), (1 * sgn, 0), (1 * sgn, -1), (2 * sgn, -1), (2 * sgn, -2)):
                    put(im, gx + dx, gy + dy, GOLD[1] if sgn < 0 else GOLD[2])
                put(im, gx + 2 * sgn, gy - 2, GOLD[0] if sgn < 0 else GOLD[1])
            put(im, gx, gy - 1, GOLD[2])
        put(im, top[0], top[1] - 3, GOLD[0]); put(im, top[0], top[1] - 2, GOLD[1])
    rect(im, 18, 30, 30, 32, RAMPS["violet"][2]); rect(im, 18, 30, 30, 30, RAMPS["violet"][1]); rect(im, 18, 32, 30, 32, RAMPS["violet"][3])   # the ribbon
    rect(im, 22, 33, 23, 37, RAMPS["violet"][2]); rect(im, 26, 33, 27, 36, RAMPS["violet"][3])
    put(im, 21, 31, RAMPS["violet"][0]); put(im, 24, 31, RAMPS["violet"][0])
    star(8, 8, GOLD[0]); star(42, 24, WHITE)
    return im


finish(wheat(), "shavuot", (24, 20, 24), RAMPS["orange"][2])


# ---------------------------------------------------------------- sukkot: an etrog and a lulav
def sukkot():
    im = canvas()
    LEMON = [(252, 255, 196), (238, 240, 112), (206, 200, 52), (150, 140, 38), (92, 82, 40)]
    blob(im, 15, 27, 9, 10, LEMON)
    for x, y in ((12, 20), (17, 22), (10, 27), (14, 31), (19, 28), (12, 34), (18, 33), (21, 24)):   # the bumpy skin
        put(im, x, y, LEMON[3]); put(im, x - 1, y - 1, LEMON[0])
    put(im, 15, 16, RAMPS["wood"][2]); put(im, 15, 17, RAMPS["wood"][1]); put(im, 16, 16, RAMPS["green"][2]); put(im, 17, 15, RAMPS["green"][1])   # stem and a tiny leaf
    put(im, 15, 36, LEMON[3]); put(im, 15, 37, RAMPS["wood"][2]); put(im, 16, 36, LEMON[4])                    # the pointed tip
    G = RAMPS["green"]
    for y in range(4, 38):                                                                          # the lulav: a long palm frond, a spine with narrow leaves
        put(im, 34, y, G[3]); put(im, 35, y, G[2])
    for y in range(6, 28, 2):
        for sgn in (-1, 1):
            for i in (1, 2):
                put(im, 34 + sgn * i + (1 if sgn > 0 else 0), y + 1 - i, G[1] if sgn < 0 else G[2])
    for dx, c in ((-4, G[2]), (5, G[3])):                                                           # myrtle and willow stems beside it
        for y in range(20, 37):
            put(im, 34 + dx, y, c)
        for y in range(21, 30, 3):
            put(im, 34 + dx - 1, y, G[1]); put(im, 34 + dx + 1, y + 1, G[2])
    for y in (28, 32):                                                                              # the gold ties
        rect(im, 31, y, 38, y, GOLD[1]); rect(im, 31, y + 1, 38, y + 1, GOLD[3])
    star(42, 8, WHITE); star(5, 10, CYAN)
    return im


finish(sukkot(), "sukkot", (24, 22, 24), RAMPS["green"][2])


# ---------------------------------------------------------------- tu b'shvat: a fruit tree
def tree():
    im = canvas()
    wood = RAMPS["wood"]
    for y in range(22, 38):                                                                         # trunk, with roots
        half = 2 + (y - 22) // 6
        for x in range(24 - half, 24 + half):
            put(im, x, y, wood[1] if x < 24 - half + 1 else wood[3] if x >= 24 + half - 1 else wood[2])
    for k in range(5):
        put(im, 20 - k, 37, wood[3]); put(im, 27 + k, 37, wood[3])
    for (cx, cy, r) in ((15, 20, 8), (33, 20, 8), (24, 12, 10), (24, 21, 9), (11, 15, 5), (37, 15, 5)):   # the leafy crown
        blob(im, cx, cy, r, r, "green")
    for x, y, c in ((16, 16, PINK), (22, 10, RAMPS["orange"][1]), (30, 17, PINK), (12, 22, RAMPS["orange"][1]), (34, 24, PINK), (24, 22, RAMPS["orange"][1]),
                    (28, 8, PINK), (18, 25, RAMPS["orange"][1])):                                   # blossoms and fruit
        rect(im, x, y, x + 1, y + 1, c); put(im, x, y, lerp(c, WHITE, 0.55)); put(im, x + 1, y + 1, lerp(c, NAVY_2, 0.4))
    star(5, 6, WHITE); star(43, 8, CYAN)
    return im


finish(tree(), "tubishvat", (24, 20, 24), RAMPS["green"][2])
print("holiday pictures drawn")
