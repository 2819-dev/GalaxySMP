"""Shared drawing pieces for the block art (Computer, Minigame Computer, Laptop) and their 32x32 shop icons.

Planets, star fields, a tiny 3x5 pixel font, brushed silver and a monitor frame.  Everything is plain pixels
(see pixelkit.py for the Canvas / Region helpers); nothing here writes files.
"""
import math
import random

from pixelkit import hx, mix, ramp, CYAN, BLUE, INDIGO, VIOLET, PINK, STAR, GOLD

# ---------------------------------------------------------------- colours
SILVER = [hx("#f4f6fb"), hx("#d6dae4"), hx("#aeb4c4"), hx("#7f88a0")]       # hi, base, shade, deep (a cool, slightly blue aluminium)
BEZEL, BEZEL_HI = hx("#090b16"), hx("#2a3050")
NAVY = [hx("#0a0d24"), hx("#141a42"), hx("#232e7a"), hx("#3b4fb0")]


def lerp_stops(stops, t):
    """stops: [(t, colour), ...] sorted by t; returns the blended colour at t."""
    t = max(0.0, min(1.0, t))
    for (ta, ca), (tb, cb) in zip(stops, stops[1:]):
        if ta <= t <= tb:
            return mix(ca, cb, (t - ta) / ((tb - ta) or 1))
    return stops[-1][1]


def vgrad(reg, stops, x0=0, y0=0, x1=None, y1=None):
    """Vertical gradient through colour stops (t from 0 at the top row to 1 at the bottom row)."""
    x1 = reg.w - 1 if x1 is None else x1
    y1 = reg.h - 1 if y1 is None else y1
    for y in range(y0, y1 + 1):
        c = lerp_stops(stops, (y - y0) / max(1, y1 - y0))
        reg.hline(y, x0, x1, c)


def glow(reg, cx, cy, r, col, strength=0.5, x0=0, y0=0, x1=None, y1=None):
    """A soft round glow (nebula) blended over what is there."""
    x1 = reg.w - 1 if x1 is None else x1
    y1 = reg.h - 1 if y1 is None else y1
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            d = math.hypot(x - cx, (y - cy) * 1.4)
            if d < r:
                reg.tint(x, y, col, strength * (1 - d / r) ** 1.3)


def stars(reg, n, seed, x0=0, y0=0, x1=None, y1=None, cols=("#ffffff", "#bfe9ff", "#d9c8ff")):
    x1 = reg.w - 1 if x1 is None else x1
    y1 = reg.h - 1 if y1 is None else y1
    r = random.Random(seed)
    for _ in range(n):
        x, y = r.randint(x0, x1), r.randint(y0, y1)
        c = hx(r.choice(cols))
        reg.px(x, y, mix(reg.get(x, y), c, r.choice((0.55, 0.8, 1.0))))


def planet(reg, cx, cy, r, ramp4, ring=None, light=(-0.6, -0.7), clip=None, back_tint=(10, 14, 40)):
    """A shaded ball lit from the top left.  ring = (a, b, angle_degrees, colour) draws a tilted ring (back half behind, front half across).
    clip = (x0, y0, x1, y1) keeps everything inside a rectangle (the screen)."""
    def put(x, y, c):
        if clip is None or (clip[0] <= x <= clip[2] and clip[1] <= y <= clip[3]):
            reg.px(x, y, c)

    def ring_dots(front):
        a, b, ang, col = ring
        phi = math.radians(ang)
        for i in range(120):
            t = i / 120 * 2 * math.pi
            is_front = math.sin(t) > 0
            if is_front != front:
                continue
            x = cx + a * math.cos(t) * math.cos(phi) - b * math.sin(t) * math.sin(phi)
            y = cy + a * math.cos(t) * math.sin(phi) + b * math.sin(t) * math.cos(phi)
            put(int(round(x)), int(round(y)), col if front else mix(col, back_tint, 0.45))
    if ring:
        ring_dots(False)
    for y in range(int(cy - r - 1), int(cy + r + 2)):
        for x in range(int(cx - r - 1), int(cx + r + 2)):
            dx, dy = (x - cx) / r, (y - cy) / r
            d2 = dx * dx + dy * dy
            if d2 <= 1.0:
                nz = math.sqrt(1 - d2)
                lam = max(0.0, -(dx * light[0] + dy * light[1]) * 0.75 + nz * 0.55)
                idx = 0 if lam > 0.92 else 1 if lam > 0.6 else 2 if lam > 0.3 else 3
                put(x, y, ramp4[idx])
    if ring:
        ring_dots(True)


# ---------------------------------------------------------------- a 3x5 pixel font (digits, colon, a few letters)
FONT = {
    "0": ["###", "#.#", "#.#", "#.#", "###"], "1": [".#.", "##.", ".#.", ".#.", "###"], "2": ["###", "..#", "###", "#..", "###"],
    "3": ["###", "..#", "###", "..#", "###"], "4": ["#.#", "#.#", "###", "..#", "..#"], "5": ["###", "#..", "###", "..#", "###"],
    "6": ["###", "#..", "###", "#.#", "###"], "7": ["###", "..#", ".#.", ".#.", ".#."], "8": ["###", "#.#", "###", "#.#", "###"],
    "9": ["###", "#.#", "###", "..#", "###"], ":": [".", "#", ".", "#", "."],
}


def text(reg, x, y, s, col, gap=1):
    """Draw a string of font characters; returns the x after the last one."""
    for ch in s:
        g = FONT[ch]
        for dy, row in enumerate(g):
            for dx, c in enumerate(row):
                if c == "#":
                    reg.px(x + dx, y + dy, col)
        x += len(g[0]) + gap
    return x


def calm_screen(reg, x0, y0, w, h, sky=("#3f7fd6", "#6ea6e8"), hill="#2c62b4", dock=0):
    """The one screen style every device shares: a plain two-tone sky, one soft hill, and (optionally) a short row of white app dots."""
    for y in range(h):
        for x in range(w):
            top = h * 0.68 - math.sin((x + 2) / w * math.pi * 1.3) * h * 0.16
            reg.px(x0 + x, y0 + y, hx(hill) if y >= top else hx(sky[0]) if y < h * 0.3 else hx(sky[1]))
    for i in range(dock):
        x = x0 + w // 2 - (dock * 4 - 2) // 2 + i * 4
        reg.rect(x, y0 + h - 4, x + 1, y0 + h - 3, hx("#eef3fa"))


# ---------------------------------------------------------------- hardware
def brushed(reg, ramp4=SILVER, seed="brushed", tone=1):
    """Brushed aluminium: a base tone with faint horizontal streaks and a light edge on the top and left."""
    reg.fill(ramp4[tone])
    r = random.Random(seed)
    for y in range(reg.h):
        if r.random() < 0.35:
            reg.hline(y, 0, reg.w - 1, mix(ramp4[tone], ramp4[tone - 1 if tone else 0], 0.35))
    for _ in range(reg.w * reg.h // 18):
        reg.px(r.randrange(reg.w), r.randrange(reg.h), mix(ramp4[tone], ramp4[min(3, tone + 1)], 0.35))


def crop(reg, w, h, dx=0, dy=0):
    """A w x h piece of a bigger region (same pixels, so the UVs of small faces can share one brushed-metal tile)."""
    from pixelkit import Region
    assert dx + w <= reg.w and dy + h <= reg.h, f"crop {w}x{h} does not fit in {reg.name}"
    return Region(reg.c, reg.x + dx, reg.y + dy, w, h, reg.name + ".crop")


def monitor_face(reg, chin_rows, led=True):
    """The front of a monitor: near-black bezel with a light rim top-left, a silver chin with a small planet logo.
    Returns the screen rectangle (x0, y0, x1, y1) in region coordinates."""
    reg.fill(BEZEL)
    reg.hline(0, 0, reg.w - 1, BEZEL_HI); reg.vline(0, 0, reg.h - chin_rows - 1, BEZEL_HI)
    cy = reg.h - chin_rows
    for i in range(chin_rows):
        reg.hline(cy + i, 0, reg.w - 1, mix(SILVER[0], SILVER[2], i / max(1, chin_rows - 1) * 0.8))
    reg.hline(cy, 0, reg.w - 1, SILVER[0])
    reg.hline(reg.h - 1, 0, reg.w - 1, SILVER[2])
    # a tiny planet logo in the middle of the chin (a 4 x 3 ball with a one-pixel ring) and a power light on the right
    mx, my = reg.w // 2, cy + chin_rows // 2
    reg.sprite(mx - 3, my - 1, [".bbbb..", "rcccbbr", "..bbb.."], {"b": hx("#6f6bff"), "c": hx("#55eeff"), "r": hx("#ffffff")})
    reg.px(mx - 2, my - 1, hx("#bff6ff"))
    if led:
        reg.px(reg.w - 3, my, hx("#55ff9a"))
    return (2, 2, reg.w - 3, cy - 3)
