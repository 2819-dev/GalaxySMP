# "Voxel Nebula" art kit: the colours and tiny helpers every draw_*.py script shares, so all the in-game art
# (buttons, panels, icons, badges, logo) looks like one family.
#
# THE STYLE IN ONE PARAGRAPH
#   Chunky Minecraft-style pixels in a glowing cosmic palette. Light always comes from the TOP-LEFT: every shape has
#   a bright 1px rim on its top-left edge, 2-4 tones of its own colour in the middle, and a darker shade on its
#   bottom-right edge. Outlines are never plain black: they are a very dark navy mixed with the colour next to
#   them. Glow is soft and only in the brand colours (cyan, blue, violet, pink). No anti-aliasing: hard pixels.
from PIL import Image

# ---- the brand ----
NAVY_0 = (4, 6, 26)        # #04061a  deepest space
NAVY_1 = (12, 18, 50)      # #0c1232
NAVY_2 = (20, 28, 72)
NAVY_3 = (34, 46, 110)
CYAN = (85, 238, 255)      # #55eeff
SKY = (61, 170, 244)       # #3daaf4
ROYAL = (59, 107, 255)     # #3b6bff
VIOLET = (154, 107, 255)   # #9a6bff
PINK = (255, 122, 217)     # #ff7ad9
WHITE = (255, 255, 255)

# ---- material ramps: (rim light, light, base, shade, deep shade), lit from the top-left ----
RAMPS = {
    "gold":   [(255, 249, 184), (255, 216, 76), (243, 164, 30), (182, 100, 26), (108, 54, 34)],
    "steel":  [(244, 249, 255), (200, 212, 236), (144, 160, 200), (92, 102, 154), (48, 54, 100)],
    "cyan":   [(226, 255, 255), (118, 240, 255), (52, 196, 244), (32, 124, 206), (22, 64, 146)],
    "blue":   [(214, 236, 255), (110, 180, 255), (62, 126, 255), (40, 76, 206), (28, 40, 134)],
    "violet": [(244, 230, 255), (196, 156, 255), (146, 100, 244), (96, 58, 194), (54, 30, 124)],
    "pink":   [(255, 226, 246), (255, 164, 228), (240, 104, 204), (178, 58, 156), (104, 34, 106)],
    "red":    [(255, 206, 200), (255, 104, 108), (228, 52, 72), (154, 28, 62), (86, 16, 52)],
    "orange": [(255, 232, 170), (255, 170, 66), (248, 112, 36), (188, 66, 40), (104, 36, 44)],
    "green":  [(214, 255, 196), (116, 232, 124), (56, 192, 100), (30, 130, 88), (18, 72, 68)],
    "wood":   [(230, 182, 122), (190, 130, 78), (138, 90, 54), (90, 56, 46), (52, 32, 42)],
    "bone":   [(255, 255, 255), (234, 240, 255), (192, 204, 238), (140, 152, 206), (92, 98, 156)],
    "coal":   [(150, 150, 190), (98, 98, 142), (62, 62, 104), (40, 40, 78), (24, 22, 54)],
}


def lerp(a, b, t):
    """Mix two colours (any length) by t in 0..1."""
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(min(len(a), len(b))))


def mix(a, b, t):
    """Like lerp, but keeps the alpha of `a` (or 255)."""
    return lerp(a[:3], b[:3], t) + ((a[3],) if len(a) > 3 else (255,))


def rgba(c, a=255):
    return tuple(c[:3]) + (a,)


def brand(t):
    """The GalaxySMP gradient at 0..1: cyan -> blue -> violet."""
    return lerp(CYAN, ROYAL, t * 2) if t < 0.5 else lerp(ROYAL, VIOLET, (t - 0.5) * 2)


def hex_to_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


# ---------------------------------------------------------------- pixel-art icons (16x16)
def grid(rows, palette, size=16):
    """Draw from a text grid: one character per pixel, '.' is empty. `palette` maps character -> colour.
    Short rows are padded on the right and missing rows at the bottom with empty pixels."""
    rows = [r.ljust(size, ".") for r in rows] + ["." * size] * (size - len(rows))
    assert len(rows) == size and all(len(r) == size for r in rows), [len(r) for r in rows]
    im = Image.new("RGBA", (size, size))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != "." and ch != " ":
                c = palette[ch]
                im.putpixel((x, y), rgba(c) if len(c) == 3 else c)
    return im


SHIFT = {"h": "l", "l": "m", "m": "s", "s": "d", "H": "L", "L": "M", "M": "S", "S": "D"}   # one step darker: used on the shaded (right) half of a symmetrical drawing


def sym(half, shift=SHIFT):
    """Mirror the left half of a symmetrical drawing (8 characters per row) to make the full 16 columns. The mirrored
    right half is shaded one step darker (light comes from the top-left); `shift` says which letters become which."""
    rows = []
    for r in half:
        r = r.ljust(8, ".")
        rows.append(r + "".join(shift.get(c, c) for c in reversed(r)))
    return rows


def tones(name, letters="hlmsd"):
    """A palette from a ramp: tones("gold") -> {'h': rim light, 'l': light, 'm': base, 's': shade, 'd': deep shade,
    'w': the rim light again (a highlight that does NOT get darker on the mirrored half of a sym() drawing)}.
    Pass other letters (for example "HLMSD") to use a second ramp in the same drawing."""
    t = dict(zip(letters, RAMPS[name]))
    t[letters[0].replace(letters[0], "w" if letters[0].islower() else "W")] = RAMPS[name][0]
    return t


def outline(im, ink=NAVY_0, strength=0.5, soft=False):
    """1px outline round every shape: the neighbour colour, darkened and pulled towards deep navy (never flat black).
    Pixels that already touch the canvas edge simply have no outline there.
    soft=True is for white web pages: just a darker shade of the neighbour colour, no navy."""
    w, h = im.size
    px = im.load()
    out = im.copy()
    po = out.load()
    for y in range(h):
        for x in range(w):
            if px[x, y][3]:
                continue
            near = [px[x + dx, y + dy] for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                    if (dx or dy) and 0 <= x + dx < w and 0 <= y + dy < h and px[x + dx, y + dy][3]]
            if not near:
                continue
            # lit-side neighbours (above / left) tint the outline a little brighter than shaded ones
            avg = tuple(sum(n[i] for n in near) / len(near) for i in range(3))
            if soft:
                po[x, y] = tuple(round(v * 0.55) for v in avg) + (255,)
            else:
                po[x, y] = lerp(tuple(v * 0.26 for v in avg), ink, strength) + (255,)
    return out


def shade_flat(im, hi=0.42, lo=0.34, tint=(30, 12, 90)):
    """Give a flat one-colour drawing the style: a bright rim where it faces the top-left, a shadow (pulled towards
    indigo, not grey) where it faces the bottom-right. Used for shapes that are drawn by code (arrows, discs)."""
    w, h = im.size
    px = im.load()
    out = im.copy()
    po = out.load()
    empty = lambda x, y: not (0 <= x < w and 0 <= y < h) or px[x, y][3] == 0
    for y in range(h):
        for x in range(w):
            c = px[x, y]
            if not c[3]:
                continue
            lit = empty(x, y - 1) or empty(x - 1, y)
            dark = empty(x, y + 1) or empty(x + 1, y)
            if lit and not dark:
                po[x, y] = mix(c, WHITE, hi)
            elif dark and not lit:
                po[x, y] = mix(c, tint, lo)
    return out


def glyph_ready(im, cut=100):
    """A copy for the font sheets: every pixel is either solid or empty (the old sheets had no half-see-through pixels, and the
    game measures a glyph by its non-empty columns, so no faint glow may stick out). Pixels weaker than `cut` vanish."""
    out = im.copy()
    out.putalpha(im.getchannel("A").point(lambda a: 255 if a >= cut else 0))
    return out


def sparkle(im, x, y, c=WHITE):
    """A tiny 4-point twinkle (plus sign) centred at x, y; the arms are half strength."""
    im.putpixel((x, y), rgba(c))
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        if 0 <= x + dx < im.width and 0 <= y + dy < im.height and im.getpixel((x + dx, y + dy))[3] == 0:
            im.putpixel((x + dx, y + dy), rgba(c, 130))


def on_navy(im, scale=1, bg=NAVY_1):
    """Put an image over the space background (for previews)."""
    b = Image.new("RGBA", im.size, rgba(bg))
    b.alpha_composite(im.convert("RGBA"))
    return b.resize((im.width * scale, im.height * scale), Image.NEAREST) if scale != 1 else b


# ---------------------------------------------------------------- bevelled boxes for nine-slice textures
def _inside(x, y, w, h, r):
    """Is the centre of pixel (x, y) inside a w x h rectangle whose corners are cut with radius r?"""
    if r <= 0:
        return True
    dx = max(r - (x + 0.5), 0, (x + 0.5) - (w - r))
    dy = max(r - (y + 0.5), 0, (y + 0.5) - (h - r))
    return dx * dx + dy * dy <= r * r


def bevel_box(w, h, r, rings, fill, studs=None):
    """A chunky pixel-art box, hard edges only.
    rings: from the outside in, a (light, middle, shade) colour triple per ring (a colour or a function of x, y).
           Ring 0 is the outline; the light colour is used on the top/left sides, the shade on the bottom/right.
    fill:  a colour, or a function (x, y) -> rgba, for everything inside the rings.
    studs: optional (offset, light, shade): a 2x2 gem in each corner, `offset` pixels in from the corner
           (light and shade are colours or functions of x, y)."""
    inside = [[_inside(x, y, w, h, r) for x in range(w)] for y in range(h)]
    # ring number = steps (up/down/left/right) to the nearest outside pixel, minus one
    ring = [[-1] * w for _ in range(h)]
    frontier = []
    for y in range(h):
        for x in range(w):
            if inside[y][x] and any(not (0 <= x + dx < w and 0 <= y + dy < h) or not inside[y + dy][x + dx]
                                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                ring[y][x] = 0
                frontier.append((x, y))
    n = 0
    while frontier:
        n += 1
        nxt = []
        for x, y in frontier:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                a, b = x + dx, y + dy
                if 0 <= a < w and 0 <= b < h and inside[b][a] and ring[b][a] < 0:
                    ring[b][a] = n
                    nxt.append((a, b))
        frontier = nxt
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = im.load()
    pick = lambda c, x, y: c(x, y) if callable(c) else c
    for y in range(h):
        for x in range(w):
            if not inside[y][x]:
                continue
            k = ring[y][x]
            if k >= len(rings):
                px[x, y] = pick(fill, x, y)
                continue
            # which sides face outward? (the neighbour one ring lower, or outside the box)
            def lower(dx, dy):
                a, b = x + dx, y + dy
                return not (0 <= a < w and 0 <= b < h) or ring[b][a] < k and ring[b][a] >= 0 or not inside[b][a]
            up, left, down, right = lower(0, -1), lower(-1, 0), lower(0, 1), lower(1, 0)
            lit, dark = (up or left) and not (down or right), (down or right) and not (up or left)
            light, middle, shade = rings[k]
            px[x, y] = pick(light if lit else shade if dark else middle, x, y)
    if studs:
        off, light, shade = studs
        for cx, cy in ((off, off), (w - off - 2, off), (off, h - off - 2), (w - off - 2, h - off - 2)):
            for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)):
                x, y = cx + dx, cy + dy
                a, b = pick(light, x, y), pick(shade, x, y)
                px[x, y] = a if (dx, dy) == (0, 0) else b if (dx, dy) == (1, 1) else mix(a, b, 0.5)
    return im


# ---------------------------------------------------------------- shapes that are drawn by code (still lit from the top-left)
def new(size=16):
    return Image.new("RGBA", (size, size))


def put(im, x, y, c):
    """Set one pixel (ignores anything off the canvas). `c` is a colour with or without alpha."""
    if 0 <= x < im.width and 0 <= y < im.height:
        im.putpixel((x, y), rgba(c) if len(c) == 3 else c)


def line(im, x0, y0, x1, y1, c, width=1):
    """A hard pixel line (Bresenham); width 2 adds the pixel to the right."""
    dx, dy = abs(x1 - x0), -abs(y1 - y0)
    sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
    err = dx + dy
    while True:
        for k in range(width):
            put(im, x0 + k, y0, c)
        if (x0, y0) == (x1, y1):
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x0 += sx
        if e2 <= dx:
            err += dx
            y0 += sy


def rect(im, x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            put(im, x, y, c)


def sphere(im, cx, cy, r, ramp, light=(-0.55, -0.65), steps=(0.82, 0.42, 0.0, -0.4)):
    """A shaded ball: bright spot top-left, 5 tones of the ramp down to a dark shade bottom-right."""
    lx, ly = light
    lz = (1 - lx * lx - ly * ly) ** 0.5
    for y in range(im.height):
        for x in range(im.width):
            dx, dy = (x + 0.5 - cx) / r, (y + 0.5 - cy) / r
            d2 = dx * dx + dy * dy
            if d2 > 1:
                continue
            nz = (1 - d2) ** 0.5
            k = dx * lx + dy * ly + nz * lz
            tone = 0 if k > steps[0] else 1 if k > steps[1] else 2 if k > steps[2] else 3 if k > steps[3] else 4
            put(im, x, y, RAMPS[ramp][tone] if isinstance(ramp, str) else ramp[tone])


def cel(mask, ramp, split=0.55):
    """Colour a flat silhouette (any opaque pixels) with a ramp: rim light on the top/left edge, deep shade on the
    bottom/right edge, and across the middle the light tone fading to the base tone towards the bottom-right."""
    w, h = mask.size
    px = mask.load()
    out = new(w)
    box = mask.getchannel("A").getbbox() or (0, 0, w, h)
    span = (box[2] - box[0]) + (box[3] - box[1])
    empty = lambda x, y: not (0 <= x < w and 0 <= y < h) or px[x, y][3] == 0
    R = RAMPS[ramp] if isinstance(ramp, str) else ramp
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0:
                continue
            t = ((x - box[0]) + (y - box[1])) / max(1, span)
            lit = empty(x, y - 1) or empty(x - 1, y)
            dark = empty(x, y + 1) or empty(x + 1, y)
            tone = 1 if t < split else 2
            if lit and not dark:
                tone = 0
            elif dark and not lit:
                tone = 3
            elif lit and dark:
                tone = 2
            put(out, x, y, R[tone])
    return out


def silhouette(draw_fn, size=16):
    """Draw a flat shape with `draw_fn(draw)` (a PIL ImageDraw, paint with fill=255) and return it as a mask for cel()."""
    from PIL import ImageDraw
    flat = Image.new("L", (size, size), 0)
    draw_fn(ImageDraw.Draw(flat))          # the drawing code paints with fill=255
    im = new(size)
    px = im.load()
    for y in range(size):
        for x in range(size):
            if flat.getpixel((x, y)):
                px[x, y] = (255, 255, 255, 255)
    return im


def spans(rows, size=16):
    """A flat silhouette from row spans: {y: [(x_from, x_to), ...]} (both ends included). Good for flames, clouds, hills."""
    im = new(size)
    for y, runs in rows.items():
        for x0, x1 in runs:
            for x in range(x0, x1 + 1):
                put(im, x, y, WHITE)
    return im


def disc(im, cx, cy, r, ramp, face=None, rim=1.4):
    """A flat round plate (coin, clock): a bevelled rim (bright top-left, dark bottom-right) round a face that fades
    from light to base towards the bottom-right. `face` can be a second ramp for a different coloured face."""
    R = RAMPS[ramp] if isinstance(ramp, str) else ramp
    F = (RAMPS[face] if isinstance(face, str) else face) if face else R
    for y in range(im.height):
        for x in range(im.width):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            d = (dx * dx + dy * dy) ** 0.5
            if d > r:
                continue
            if d > r - rim:
                put(im, x, y, R[0] if dx + dy < -0.35 * r else R[3] if dx + dy > 0.35 * r else R[2])
            else:
                put(im, x, y, F[1] if dx + dy < 0.2 * r else F[2])
