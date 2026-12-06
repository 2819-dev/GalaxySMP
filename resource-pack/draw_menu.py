# The soft "space" layers of the menus ("Voxel Nebula" style, see pixel_kit.py). The buttons and panels themselves are
# drawn by draw_modern.py; this script draws the decorations that sit on top of or behind them:
#   gsmp_stars.png     a tiling starfield (twinkles in cyan / violet / pink), over the menu card
#   gsmp_nebula.png    a soft cosmic cloud, stretched smoothly over the menu card
#   gsmp_divider.png   the glowing line under the logo, with a small gem in the middle
#   gsmp_sparkles.png  white twinkles that tile and fall on the holiday screens (the game tints them)
#   gsmp_fade.png      the dark edge shade round the title screen
# Usage: python3 draw_menu.py [src/textures/ui]
import os, random, sys
import numpy as np
from PIL import Image
from pixel_kit import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures", "ui")
os.makedirs(OUT, exist_ok=True)


def twinkle(im, x, y, arm, core, side, wrap=None):
    """A 4-point star: a bright core pixel with arms of `arm` pixels that fade out; `side` is the arm colour."""
    w, h = im.size
    def px(a, b, c):
        a, b = (a % w, b % h) if wrap else (a, b)
        if 0 <= a < w and 0 <= b < h and im.getpixel((a, b))[3] < c[3]:
            im.putpixel((a, b), c)
    px(x, y, core)
    for k in range(1, arm + 1):
        fade = round(side[3] * (1 - (k - 1) / arm))
        for dx, dy in ((k, 0), (-k, 0), (0, k), (0, -k)):
            px(x + dx, y + dy, side[:3] + (fade,))


# ---------------------------------------------------------------- starfield (64 x 64, tiles)
sky = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
r = random.Random(11)
dots = ((255, 255, 255), (190, 224, 255), (210, 190, 255), (255, 190, 236), (140, 240, 255))
for _ in range(30):                                   # small dots
    sky.putpixel((r.randrange(64), r.randrange(64)), r.choice(dots) + (r.choice((110, 150, 190, 230)),))
for x, y, side in ((12, 20, CYAN), (46, 12, VIOLET), (30, 46, PINK), (56, 52, CYAN)):     # twinkles
    twinkle(sky, x, y, 2, (255, 255, 255, 255), side + (170,), wrap=True)
twinkle(sky, 22, 34, 3, (255, 255, 255, 255), CYAN + (190,), wrap=True)                  # one big star
sky.save(os.path.join(OUT, "gsmp_stars.png"))


# ---------------------------------------------------------------- nebula (64 x 64, smooth)
def noise(seed, size=64, cells=(4, 8, 16), weights=(0.55, 0.3, 0.15)):
    """Soft fractal noise 0..1: random grids at a few sizes, smoothly blended."""
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size))
    for n, wgt in zip(cells, weights):
        g = rng.random((n + 1, n + 1))
        layer = np.array(Image.fromarray((g * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC)) / 255.0
        out += layer * wgt
    return out


ys, xs = np.mgrid[0:64, 0:64] / 63.0
cloud_a, cloud_b = noise(5), noise(9)
violet_blob = np.clip(1 - (((xs - 0.28) / 0.5) ** 2 + ((ys - 0.3) / 0.45) ** 2), 0, 1)
cyan_blob = np.clip(1 - (((xs - 0.74) / 0.42) ** 2 + ((ys - 0.72) / 0.4) ** 2), 0, 1)
pink_blob = np.clip(1 - (((xs - 0.6) / 0.22) ** 2 + ((ys - 0.38) / 0.18) ** 2), 0, 1)
neb = np.zeros((64, 64, 4))
weights = {"violet": violet_blob * (0.55 + cloud_a), "cyan": cyan_blob * (0.55 + cloud_b), "pink": pink_blob * cloud_a * 0.9}
total = sum(weights.values()) + 1e-6
for name, col in (("violet", VIOLET), ("cyan", SKY), ("pink", PINK)):
    for c in range(3):
        neb[..., c] += weights[name] / total * col[c]
edge = np.clip(np.minimum.reduce([xs, ys, 1 - xs, 1 - ys]) / 0.16, 0, 1)     # fade to nothing at the border so the stretched cloud has no hard edge
neb[..., 3] = np.clip(total * 52, 0, 78) * edge * edge * (3 - 2 * edge)
Image.fromarray(neb.astype(np.uint8), "RGBA").save(os.path.join(OUT, "gsmp_nebula.png"))

# ---------------------------------------------------------------- divider (128 x 3)
div = Image.new("RGBA", (128, 3), (0, 0, 0, 0))
for x in range(128):
    a = max(0.0, 1 - abs(x - 63.5) / 64) ** 0.8
    c = brand(x / 127)
    div.putpixel((x, 1), c + (round(255 * a),))
    for y in (0, 2):
        div.putpixel((x, y), c + (round(80 * a),))
for x in range(60, 68):                                    # a small gem in the middle
    k = abs(x - 63.5)
    div.putpixel((x, 1), (255, 255, 255, 255) if k < 1.6 else PINK + (255,) if k < 3 else lerp(brand(x / 127), WHITE, 0.5) + (255,))
for x in range(62, 66):
    div.putpixel((x, 0), PINK + (210,)); div.putpixel((x, 2), PINK + (210,))
div.save(os.path.join(OUT, "gsmp_divider.png"))

# ---------------------------------------------------------------- sparkles (256 x 256, tiles; white so the game can tint it)
sp = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
r = random.Random(23)
for _ in range(40):                                        # round soft dots
    x, y, big = r.randrange(256), r.randrange(256), r.random() < 0.4
    a = r.choice((150, 200, 255))
    for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)) if not big else ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1), (1, 1)):
        sp.putpixel(((x + dx) % 256, (y + dy) % 256), (255, 255, 255, a))
for _ in range(16):                                        # 4-point twinkles
    twinkle(sp, r.randrange(256), r.randrange(256), r.choice((2, 3, 4)), (255, 255, 255, 255), (255, 255, 255, 190), wrap=True)
sp.save(os.path.join(OUT, "gsmp_sparkles.png"))

# ---------------------------------------------------------------- title-screen edge shade (64 x 64, smooth, stretched)
ys, xs = np.mgrid[0:64, 0:64]
dx = np.abs(xs - 31.5) / 32
dy = (ys - 22) / 42
below = np.clip(dy, 0, None)
above = np.clip(22 - ys, 0, None) / 22
alpha = np.clip(16 * dx ** 2 + 49 * dx ** 4 + 64 * below + 121 * below ** 2 + 40 * above ** 2 - 3 * dx ** 2 * below, 0, 200)
fade = np.zeros((64, 64, 4), dtype=np.uint8)
for c in range(3):                                         # navy in the middle, a little deep violet towards the edges
    fade[..., c] = np.round(NAVY_0[c] + ((18, 10, 60)[c] - NAVY_0[c]) * (alpha / 200) * 0.7)
fade[..., 3] = np.round(alpha)
Image.fromarray(fade, "RGBA").save(os.path.join(OUT, "gsmp_fade.png"))
print("drew menu decorations")
