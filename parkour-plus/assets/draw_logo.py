#!/usr/bin/env python3
"""Draws the Parkour Plus logo (logo.png) and the square pack icon (pack_icon.png).

    python3 parkour-plus/assets/draw_logo.py [--out parkour-plus/assets]

Plain pixel art, made here with our own little pixel font (no system fonts), so it is the same every time you run it.
Parkour Plus has its OWN look: warm orange/yellow letters, a fresh teal/green plus and three rising step blocks, with a dark
outline so it reads on any background (a sky, a dark cave). Nothing here is space, galaxy or purple.

  logo.png       the HUD logo: transparent background, about 24 pixels tall.  The logo pack (endstone-partner/logo-pack)
                 shows it about 10 UI units tall, scaled up with hard edges when you pass --pixel.
  pack_icon.png  256 x 256, a bold plus made of blocks on a sky-blue gradient (drawn 64 x 64, enlarged 4x with hard edges).
"""
import argparse
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent


def hx(s):
    s = s.lstrip("#")
    return tuple(int(s[i:i + 2], 16) for i in range(0, 6, 2)) + (255,)


# ------------------------------------------------------------------ palette
OUTLINE = hx("#1d2236")            # dark navy-ink outline: shows on a sky and on a dark cave

ORANGE = dict(hi=hx("#fff0a0"), top=hx("#ffc82e"), low=hx("#ff9a1c"), shade=hx("#d8600c"))   # the letters
TEAL = dict(hi=hx("#b4ffe8"), top=hx("#2fe3b0"), low=hx("#14b48f"), shade=hx("#0a7f6c"))     # the plus
LIME = dict(hi=hx("#eaffa8"), top=hx("#9be83a"), low=hx("#5cc231"), shade=hx("#2f8a2a"))     # the step blocks (fresh green)
SUN = dict(hi=hx("#ffffff"), top=hx("#fff2a8"), low=hx("#ffd84a"), shade=hx("#f0a81c"))      # the little jump arrow

# ------------------------------------------------------------------ our own pixel font: 5 wide, 7 tall, '#' = paint, 'x' = paint but never rounded (diagonal bits)
GLYPHS = {
    "P": ["####.",
          "#...#",
          "#...#",
          "####.",
          "#....",
          "#....",
          "#...."],
    "A": [".###.",
          "#...#",
          "#...#",
          "#####",
          "#...#",
          "#...#",
          "#...#"],
    "R": ["####.",
          "#...#",
          "#...#",
          "####.",
          "#.x..",
          "#..x.",
          "#...x"],
    "K": ["#...x",
          "#..x.",
          "#.x..",
          "#x...",
          "#.x..",
          "#..x.",
          "#...x"],
    "O": [".###.",
          "#...#",
          "#...#",
          "#...#",
          "#...#",
          "#...#",
          ".###."],
    "U": ["#...#",
          "#...#",
          "#...#",
          "#...#",
          "#...#",
          "#...#",
          ".###."],
}

SCALE = 2          # every font pixel becomes 2 x 2 logo pixels, so the strokes are 2 pixels thick and stay readable when small
LETTER_GAP = 1     # empty pixels between letters (the outline fills it with one dark line)


# ------------------------------------------------------------------ small shape helpers (a shape is a set of (x, y))
def glyph_shape(rows, scale=SCALE):
    pts, keep = set(), set()
    for gy, row in enumerate(rows):
        for gx, ch in enumerate(row):
            if ch in "#x":
                # a diagonal piece is one pixel wider (except at the right edge), so it joins the next piece and the leg is solid
                wide = scale + 1 if ch == "x" and gx < len(row) - 1 else scale
                for dy in range(scale):
                    for dx in range(wide):
                        pts.add((gx * scale + dx, gy * scale + dy))
                        if ch == "x":
                            keep.add((gx * scale + dx, gy * scale + dy))
    return rounded(pts, keep)


def rounded(pts, keep=()):
    """Takes the single pixel off every outer corner so the letters are a little rounder (the `keep` pixels are left alone)."""
    out = set(pts)
    for (x, y) in pts:
        if (x, y) in keep:
            continue
        for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
            if (x + sx, y) not in pts and (x, y + sy) not in pts and (x + sx, y + sy) not in pts:
                out.discard((x, y))
    return out


def rect(x0, y0, x1, y1):
    return {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}


def plus_shape(size, thick):
    c = size // 2
    h = thick // 2
    return rounded({(x, y) for x in range(size) for y in range(size) if abs(x - c) <= h or abs(y - c) <= h})


def shift(pts, dx, dy):
    return {(x + dx, y + dy) for (x, y) in pts}


def paint(img, pts, mat, split=None):
    """Colours a shape: a light top edge, an upper and a lower body band, a darker bottom row."""
    ys = [y for _, y in pts]
    top, bottom = min(ys), max(ys)
    mid = split if split is not None else (top + bottom) // 2
    for (x, y) in pts:
        if (x, y - 1) not in pts:
            col = mat["hi"]
        elif y == bottom:
            col = mat["shade"]
        elif y <= mid:
            col = mat["top"]
        else:
            col = mat["low"]
        img[(x, y)] = col


def outlined(img):
    """Adds the 1-pixel dark outline around everything that is painted (up, down, left, right)."""
    out = dict(img)
    for (x, y) in img:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            out.setdefault((x + dx, y + dy), OUTLINE)
    return out


def to_image(pix, pad=0):
    xs = [x for x, _ in pix]
    ys = [y for _, y in pix]
    x0, y0 = min(xs), min(ys)
    im = Image.new("RGBA", (max(xs) - x0 + 1 + 2 * pad, max(ys) - y0 + 1 + 2 * pad), (0, 0, 0, 0))
    for (x, y), c in pix.items():
        im.putpixel((x - x0 + pad, y - y0 + pad), c)
    return im


# ------------------------------------------------------------------ the logo
def draw_logo():
    letter_h = 7 * SCALE                       # 14 pixels tall letters
    floor = letter_h - 1                       # the steps and the letters stand on the same floor (y = 13)
    paintings = {}                             # (x, y) -> colour, before the outline

    # three rising step blocks on the left: they climb toward the name
    step_w, step_hs = 6, (7, 13, 19)
    x, prev_top = 0, None
    for h in step_hs:
        top = floor - h + 1
        paint(paintings, rect(x, top, x + step_w - 1, floor), LIME)
        if prev_top is not None:               # a darker seam where this block meets the lower one, so they read as 3 blocks
            for yy in range(prev_top + 1, floor + 1):
                paintings[(x, yy)] = LIME["shade"] if yy > prev_top + 1 else LIME["low"]
        prev_top = top
        x += step_w - 1                        # blocks share one column
    steps_right = x + 1

    # the name: P A R K O U R
    cursor = steps_right + 2
    for ch in "PARKOUR":
        shape = shift(glyph_shape(GLYPHS[ch]), cursor, floor - letter_h + 1)
        paint(paintings, shape, ORANGE, split=floor - letter_h + 1 + 6)
        cursor += 5 * SCALE + LETTER_GAP

    # the plus: a bit bigger than the letters and lifted, like a jump
    paint(paintings, shift(plus_shape(15, 5), cursor + 1, floor - 18), TEAL)
    return to_image(outlined(paintings))


# ------------------------------------------------------------------ the square pack icon (64 x 64, enlarged 4x)
def draw_icon():
    n = 64
    im = {}
    sky = [hx("#4fb8f2"), hx("#62c4f6"), hx("#78d0f8"), hx("#8fdbfa"), hx("#a8e5fb"), hx("#c3effc")]
    for y in range(n):
        band = min(len(sky) - 1, y * len(sky) // 52)
        for x in range(n):
            im[(x, y)] = sky[band]
    # two small pixel clouds
    for (cx, cy, w) in ((7, 9, 10), (47, 14, 9)):
        for dx in range(w):
            for dy in range(3):
                if dy == 0 and (dx < 2 or dx >= w - 2):
                    continue
                im[(cx + dx, cy + dy)] = hx("#ffffff") if dy < 2 else hx("#dff4ff")
        for dx in range(2, w - 2):
            im[(cx + dx, cy - 1)] = hx("#ffffff")
    # a strip of green ground
    for x in range(n):
        for y in range(56, n):
            im[(x, y)] = hx("#5cc231") if y == 56 else (hx("#3fa326") if y < 59 else hx("#8a5a33"))
        im[(x, 56)] = hx("#9be83a")
        im[(x, 55)] = OUTLINE
    # the plus: five blocks, each with its own outline, light top and dark bottom
    cell = 14
    cx0, cy0 = (n - 3 * cell) // 2, 11
    blocks = [(1, 0), (0, 1), (1, 1), (2, 1), (1, 2)]
    for bx, by in blocks:
        x0, y0 = cx0 + bx * cell, cy0 + by * cell
        mat = SUN if (bx, by) == (1, 1) else ORANGE
        shape = rect(x0 + 1, y0 + 1, x0 + cell - 2, y0 + cell - 2)
        layer = {}
        paint(layer, shape, mat)
        # a light left edge too, so each block reads as a block
        for yy in range(y0 + 2, y0 + cell - 2):
            layer[(x0 + 1, yy)] = mat["hi"]
        for p, c in layer.items():
            im[p] = c
    # the dark outline around the whole plus (only where the plus meets sky, plus a line between blocks)
    plus_pts = set()
    for bx, by in blocks:
        x0, y0 = cx0 + bx * cell, cy0 + by * cell
        plus_pts |= rect(x0 + 1, y0 + 1, x0 + cell - 2, y0 + cell - 2)
    for bx, by in blocks:
        x0, y0 = cx0 + bx * cell, cy0 + by * cell
        for x in range(x0, x0 + cell):
            for y in range(y0, y0 + cell):
                if (x, y) not in plus_pts:
                    im[(x, y)] = OUTLINE
    img = Image.new("RGBA", (n, n))
    for (x, y), c in im.items():
        img.putpixel((x, y), c)
    return img.resize((256, 256), Image.NEAREST)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(HERE), help="folder for logo.png and pack_icon.png (default: next to this script)")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    logo = draw_logo()
    logo.save(out / "logo.png")
    draw_icon().save(out / "pack_icon.png")
    print(f"logo.png {logo.width} x {logo.height}, pack_icon.png 256 x 256 -> {out}")
