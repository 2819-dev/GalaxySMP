# The pack icon (128x128) of both packs, in the "Voxel Nebula" style (see pixel_kit.py): a glowing night sky in a
# bevelled frame, a ringed planet and a GalaxySMP block with the little creeper face floating in front of it.
# It is drawn on a 64x64 grid and doubled, so every pixel is chunky. Both packs get the same picture.
# Usage: python3 draw_pack_icon.py [out_dir_for_both_files]      (default: the two real pack_icon.png files)
import math, os, random, sys
from PIL import Image, ImageDraw
from pixel_kit import *

HERE = os.path.dirname(os.path.abspath(__file__))
N = 64


def sky():
    """Deep-space gradient with soft violet / cyan glows and a handful of stars."""
    im = Image.new("RGBA", (N, N))
    for y in range(N):
        for x in range(N):
            c = lerp(NAVY_0, NAVY_2, (y / N) ** 1.2)
            for (gx, gy, gr, col, k) in ((52, 8, 30, VIOLET, 0.38), (6, 58, 28, SKY, 0.30), (34, 30, 22, ROYAL, 0.16)):
                d = math.hypot(x - gx, y - gy) / gr
                if d < 1:
                    c = lerp(c, col, k * (1 - d) ** 2 * 1.4)
            im.putpixel((x, y), rgba(c))
    r = random.Random(4)
    for _ in range(26):                                  # small stars
        put(im, r.randrange(N), r.randrange(N), lerp(NAVY_2, r.choice((WHITE, CYAN, VIOLET, PINK)), r.choice((0.45, 0.7, 1.0))))
    for x, y, c in ((9, 8, CYAN), (56, 22, PINK), (50, 55, CYAN), (20, 52, VIOLET)):
        sparkle(im, x, y, lerp(c, WHITE, 0.55))
    return im


def planet(im, cx, cy, r):
    """A violet planet with a tilted cyan ring: the back of the ring is hidden by the planet, the front crosses it."""
    tilt = math.radians(-24)
    def ring_pixels():
        for y in range(N):
            for x in range(N):
                dx, dy = x + 0.5 - cx, y + 0.5 - cy
                u = dx * math.cos(tilt) + dy * math.sin(tilt)         # along the ring
                v = -dx * math.sin(tilt) + dy * math.cos(tilt)        # across the ring (squashed: we look at it from the side)
                e = math.hypot(u / 1.0, v / 0.30)
                if r * 1.28 <= e <= r * 1.78:
                    yield x, y, v, e
    def paint_ring(front):
        for x, y, v, e in ring_pixels():
            if (v > 0) != front:
                continue
            k = (e - r * 1.28) / (r * 0.5)                                  # 0 inner edge .. 1 outer edge
            tone = 0 if k < 0.2 else 1 if k < 0.55 else 2 if k < 0.85 else 3
            ramp = RAMPS["cyan"] if front else [lerp(c, NAVY_1, 0.45) for c in RAMPS["cyan"]]
            put(im, x, y, ramp[tone])
    paint_ring(False)
    ball = new(N)
    sphere(ball, cx, cy, r, "violet")
    for y in range(N):                                                      # a pink glow on the lower right of the planet
        for x in range(N):
            px = ball.getpixel((x, y))
            if px[3] and x + y > cx + cy + r * 0.55:
                ball.putpixel((x, y), rgba(lerp(px[:3], PINK, 0.30)))
    im.alpha_composite(outline(ball, NAVY_0, 0.7))
    paint_ring(True)


def block(im, x0, y0, s, depth):
    """The GalaxySMP block: a cyan -> blue front with the creeper face, a lit top and a shaded side (drawn slanted)."""
    top = [(x0, y0), (x0 + s, y0), (x0 + s + depth, y0 - depth), (x0 + depth, y0 - depth)]
    side = [(x0 + s, y0), (x0 + s + depth, y0 - depth), (x0 + s + depth, y0 - depth + s), (x0 + s, y0 + s)]
    for poly, ramp_t in ((top, 0.0), (side, 1.0)):                           # the lit top and the shaded right side
        flat = Image.new("L", (N, N), 0)
        ImageDraw.Draw(flat).polygon(poly, fill=255)
        for y in range(N):
            for x in range(N):
                if flat.getpixel((x, y)):
                    t = (x - x0) / (s + depth)
                    base = lerp(brand(0.05 + 0.4 * t), WHITE, 0.32) if ramp_t == 0.0 else lerp(brand(0.6 + 0.4 * t), NAVY_2, 0.4)
                    put(im, x, y, base)
    for y in range(s):                                                       # the front: light cyan on top, deeper blue below
        for x in range(s):
            u, v = x / (s - 1), y / (s - 1)
            c = lerp(lerp(CYAN, SKY, 0.15), ROYAL, v ** 0.85)
            c = lerp(c, VIOLET, 0.35 * u * v)
            put(im, x0 + x, y0 + y, c)
    for i in range(s):                                                       # rim light on the top-left, shade on the bottom-right
        put(im, x0 + i, y0, lerp(WHITE, CYAN, 0.2)); put(im, x0, y0 + i, lerp(WHITE, CYAN, 0.35))
        put(im, x0 + i, y0 + s - 1, lerp(ROYAL, NAVY_2, 0.55)); put(im, x0 + s - 1, y0 + i, lerp(ROYAL, NAVY_2, 0.55))
    ink, ink_hi = NAVY_1, lerp(NAVY_1, CYAN, 0.25)                            # the creeper face
    q = s // 6
    for ex in (1, 4):
        rect(im, x0 + ex * q + (0 if ex == 1 else q // 2), y0 + 2 * q, x0 + ex * q + q * 1 + (0 if ex == 1 else q // 2), y0 + 3 * q - 1, ink)
    mx = x0 + 2 * q + q // 2
    rect(im, mx, y0 + 3 * q + 1, mx + 2 * q + 1, y0 + 4 * q, ink)            # nose / mouth top
    rect(im, mx - q // 2 - 1, y0 + 4 * q + 1, mx + 2 * q + q // 2 + 2, y0 + 5 * q + 1, ink)
    rect(im, mx + q // 2 + 1, y0 + 4 * q + 1, mx + q + q // 2 + 2, y0 + 5 * q + q // 2, NAVY_0)
    for ex in (1, 4):                                                        # a tiny glint on each eye
        put(im, x0 + ex * q + (0 if ex == 1 else q // 2), y0 + 2 * q, ink_hi)


def make():
    base = sky()
    planet(base, 40, 41, 15)
    layer = Image.new("RGBA", (N, N))
    block(layer, 9, 20, 24, 6)
    layer = outline(layer, NAVY_0, 0.75)
    base.alpha_composite(layer)
    big = base.resize((128, 128), Image.NEAREST)
    # the frame: a chunky bevelled rounded square (4 px = 2 grid pixels per ring), the sky shows through the middle
    frame = bevel_box(64, 64, 9, [(lerp(NAVY_0, VIOLET, 0.25),) * 3,
                                   (lerp(CYAN, WHITE, 0.4), lerp(ROYAL, VIOLET, 0.5), lerp(NAVY_2, VIOLET, 0.3)),
                                   (lerp(SKY, NAVY_2, 0.3), lerp(ROYAL, NAVY_1, 0.55), lerp(NAVY_1, NAVY_0, 0.5))],
                      lambda x, y: base.getpixel((x, y)))
    out = frame.resize((128, 128), Image.NEAREST)
    return out


if __name__ == "__main__":
    out = make()
    if len(sys.argv) > 1:
        os.makedirs(sys.argv[1], exist_ok=True)
        out.save(os.path.join(sys.argv[1], "pack_icon.png"))
    else:
        out.save(os.path.join(HERE, "src", "pack_icon.png"))
        out.save(os.path.join(HERE, "..", "behavior-pack", "src", "pack_icon.png"))
    print("pack icon drawn:", out.size)
