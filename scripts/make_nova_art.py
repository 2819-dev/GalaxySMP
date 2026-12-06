# Draws the pixel-art pictures the website's "Pixel Cosmos" look (public/css/nova.css) uses:
#   nebula-dark.png / nebula-light.png  a dithered sky (shown big, with crisp pixels)
#   stars.png, stars2.png               two tiles of square stars that twinkle
#   planet.png                          the home page planet with its ring (pixel art)
#   b-diamond.png, b-amethyst.png, b-emerald.png, b-gold.png   16x16 block textures for the floating cubes
# Usage: python3 scripts/make_nova_art.py        (writes into public/img/nova/)
import math
import os
import random

import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "img", "nova")
os.makedirs(OUT, exist_ok=True)
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16.0 - 0.5


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def fbm(w, h, seed, base=48, octaves=5):
    """Soft cloudy noise between 0 and 1 (several sizes of random blobs added together)."""
    rng = np.random.default_rng(seed)
    total, amp, norm = np.zeros((h, w)), 1.0, 0.0
    for o in range(octaves):
        size = max(2, base // (2 ** o))
        grid = rng.random((h // size + 3, w // size + 3))
        layer = np.asarray(Image.fromarray((grid * 255).astype(np.uint8)).resize((w + 2 * size, h + 2 * size), Image.BICUBIC), float) / 255
        total += layer[size:size + h, size:size + w] * amp
        norm += amp
        amp *= 0.5
    t = total / norm
    return (t - t.min()) / (t.max() - t.min())


def ramp_pick(value, colours, dither=0.9):
    """Maps a 0..1 field to the nearest colour of a ramp, dithered with the Bayer pattern (the pixel-art look)."""
    h, w = value.shape
    n = len(colours)
    dith = np.tile(BAYER, (h // 4 + 1, w // 4 + 1))[:h, :w]
    idx = np.clip(np.floor(value * (n - 1) + 0.5 + dith * dither).astype(int), 0, n - 1)
    pal = np.array(colours, np.uint8)
    return pal[idx]


# ---------- the sky ----------
def nebula(path, w, h, seed, deep, ramp_blue, ramp_violet, cyan, pink, light=False):
    a = fbm(w, h, seed, 64)
    b = fbm(w, h, seed + 7, 40)
    c = fbm(w, h, seed + 13, 28)
    yy, xx = np.mgrid[0:h, 0:w]
    # two glowing lobes (violet top-left, blue right) fade into the deep colour
    lobe1 = np.exp(-(((xx - w * 0.12) / (w * 0.55)) ** 2 + ((yy - h * 0.08) / (h * 0.7)) ** 2))
    lobe2 = np.exp(-(((xx - w * 0.9) / (w * 0.5)) ** 2 + ((yy - h * 0.0) / (h * 0.55)) ** 2))
    lobe3 = np.exp(-(((xx - w * 0.5) / (w * 0.8)) ** 2 + ((yy - h * 1.15) / (h * 0.5)) ** 2))
    blue = np.clip((a * 1.15 - 0.28) * (lobe2 * 1.2 + lobe3 * 0.9), 0, 1)
    violet = np.clip((b * 1.2 - 0.3) * (lobe1 * 1.3), 0, 1)
    wisp = np.clip((c - 0.7) * 3.0, 0, 1) * (lobe2 * 0.7 + lobe1 * 0.4)
    img = ramp_pick(np.zeros((h, w)), [deep])
    out = np.zeros((h, w, 3), np.uint8)
    out[:] = deep
    for field, ramp in ((blue, ramp_blue), (violet, ramp_violet)):
        mask = field > 0.04
        layer = ramp_pick(field, [deep] + ramp)
        out[mask] = layer[mask]
    for field, colour, gate in ((wisp, cyan, 0.55), (np.clip((c - 0.7) * 3.5, 0, 1) * lobe3, pink, 0.7)):
        mask = (field + BAYER[np.indices((h, w))[0] % 4, np.indices((h, w))[1] % 4] * 0.5) > gate
        out[mask] = colour
    Image.fromarray(out).save(path, optimize=True)


nebula(os.path.join(OUT, "nebula-dark.png"), 384, 216, 11, hexrgb("04061a"),
       [hexrgb(x) for x in ("0a1048", "10206e", "1a3498", "2a4fd0", "3d72f0")],
       [hexrgb(x) for x in ("120c40", "1f1266", "341a96", "5128c8", "7f4ff0")],
       hexrgb("2c8fc0"), hexrgb("b4509a"))
nebula(os.path.join(OUT, "nebula-light.png"), 384, 216, 11, hexrgb("eef2ff"),
       [hexrgb(x) for x in ("e4ebff", "d3defd", "bccdfa", "a3b9f6", "8aa4f0")],
       [hexrgb(x) for x in ("efeaff", "e1d8fe", "cfc0fb", "bba6f7", "a58bf0")],
       hexrgb("9fe9f7"), hexrgb("ffc2ec"), light=True)


# ---------- stars: square pixels, a few coloured, in two tiles that twinkle at different times ----------
def stars(path, seed, n, size=256):
    rnd = random.Random(seed)
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = im.load()
    for _ in range(n):
        x, y = rnd.randrange(size), rnd.randrange(size)
        col = rnd.choice([(255, 255, 255), (255, 255, 255), (190, 230, 255), (216, 204, 255), (255, 190, 238), (140, 245, 255)])
        a = rnd.choice([255, 220, 170])
        px[x, y] = col + (a,)
        if rnd.random() < 0.18:                                   # a bigger sparkle: a little plus sign
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                px[(x + dx) % size, (y + dy) % size] = col + (a // 2,)
    im.save(path, optimize=True)


stars(os.path.join(OUT, "stars.png"), 5, 46)
stars(os.path.join(OUT, "stars2.png"), 9, 34)


# ---------- the planet (96x96 logical pixels, ring included) ----------
def planet(path, size=96):
    S = 4                                                     # draw 4x bigger and shrink with nearest steps for clean edges
    W = size * S
    yy, xx = np.mgrid[0:W, 0:W]
    cx = cy = W / 2
    R = W * 0.30
    dx, dy = (xx - cx) / R, (yy - cy) / R
    r2 = dx * dx + dy * dy
    inside = r2 <= 1.0
    z = np.sqrt(np.clip(1 - r2, 0, 1))
    lx, ly, lz = -0.55, -0.6, 0.58
    light = np.clip(dx * lx + dy * ly + z * lz, 0, 1)         # 0 in the dark, 1 in the sun
    terrain = fbm(W, W, 21, 150, 5)
    bands = 0.5 + 0.5 * np.sin(dy * 7.5 + terrain * 5.0)
    surface = np.clip(0.55 * terrain + 0.45 * bands, 0, 1)
    shade = np.clip(light * 1.15 + (surface - 0.5) * 0.28, 0, 1)
    ramp = [hexrgb(x) for x in ("0a0a30", "251b7a", "2d3fc4", "3d86ee", "5cc4ff", "a0efff", "e6fcff")]
    img = np.zeros((W, W, 4), np.uint8)
    colour = ramp_pick(shade, ramp, 0.55)
    img[inside, :3] = colour[inside]
    img[inside, 3] = 255
    cloud = (fbm(W, W, 41, 60, 4) > 0.72) & inside & (light > 0.45)
    img[cloud, :3] = hexrgb("f2fdff")
    # a bright rim of atmosphere around the lit edge
    rim = inside & (r2 > 0.86) & (light > 0.2)
    img[rim, :3] = hexrgb("9af2ff")
    # the ring: a flat ellipse tilted -16 degrees; the back half is hidden by the planet, the front half crosses it
    ang = math.radians(-16)
    rx = (xx - cx) * math.cos(ang) + (yy - cy) * math.sin(ang)
    ry = -(xx - cx) * math.sin(ang) + (yy - cy) * math.cos(ang)
    e = (rx / (W * 0.46)) ** 2 + (ry / (W * 0.13)) ** 2
    ring = (e <= 1.0) & (e >= 0.52)
    stripe = (np.floor(e * 14) % 3 != 0)
    ringcol = ramp_pick(np.clip(0.2 + 0.8 * (rx / (W * 0.46) * 0.5 + 0.5), 0, 1), [hexrgb(x) for x in ("2a1b80", "5b3bd0", "9a6bff", "6fe6ff", "c9fbff")], 0.4)
    front = ry > 0
    draw_ring = ring & stripe & (front | ~inside)
    img[draw_ring, :3] = ringcol[draw_ring]
    img[draw_ring, 3] = 255
    # shadow of the planet on the ring is skipped; shrink to pixel size with hard edges
    im = Image.fromarray(img, "RGBA").resize((size, size), Image.NEAREST)
    a = np.array(im)
    a[..., 3] = np.where(a[..., 3] > 127, 255, 0)
    Image.fromarray(a, "RGBA").save(path, optimize=True)


planet(os.path.join(OUT, "planet.png"))


# ---------- 16x16 block textures for the floating cubes ----------
def block(path, base, dark, light, speck, kind):
    rnd = random.Random(hash(kind) & 0xFFFF)
    im = Image.new("RGB", (16, 16), base)
    px = im.load()
    for y in range(16):
        for x in range(16):
            r = rnd.random()
            px[x, y] = dark if r < 0.18 else light if r > 0.86 else base
    if kind == "diamond":       # stone with diamond veins
        for cx, cy in ((4, 4), (11, 5), (6, 11), (12, 12)):
            for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1), (-1, 0)):
                px[(cx + dx) % 16, (cy + dy) % 16] = speck
    elif kind == "amethyst":    # little crystals
        for cx, cy in ((3, 3), (9, 4), (5, 10), (12, 11), (8, 14)):
            px[cx, cy] = speck
            px[cx, cy - 1] = light
            px[cx, cy + 1 if cy < 15 else cy] = dark
    elif kind == "emerald":     # a block of emerald: bevelled
        for i in range(16):
            for edge in (0, 15):
                px[i, edge] = light
                px[edge, i] = dark
        for cx, cy in ((4, 4), (10, 6), (6, 11)):
            px[cx, cy] = speck
    elif kind == "gold":
        for i in range(16):
            px[i, 0] = light
            px[0, i] = light
            px[i, 15] = dark
            px[15, i] = dark
        for cx, cy in ((4, 5), (11, 4), (8, 10)):
            px[cx, cy] = speck
    im.save(path, optimize=True)


block(os.path.join(OUT, "b-diamond.png"), hexrgb("5b6178"), hexrgb("464b60"), hexrgb("6c7390"), hexrgb("5df3ff"), "diamond")
block(os.path.join(OUT, "b-amethyst.png"), hexrgb("7a4fd6"), hexrgb("5a35b0"), hexrgb("a283f2"), hexrgb("e6d6ff"), "amethyst")
block(os.path.join(OUT, "b-emerald.png"), hexrgb("22b872"), hexrgb("168a55"), hexrgb("5ee6a0"), hexrgb("c9ffe3"), "emerald")
block(os.path.join(OUT, "b-gold.png"), hexrgb("f2b83a"), hexrgb("d28a1c"), hexrgb("ffe27a"), hexrgb("fff4c2"), "gold")
print("drew the pixel art into", os.path.abspath(OUT))
