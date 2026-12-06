# Draws the penguin pointer glyphs into glyph_F7.png (row 0), in the GalaxySMP "Voxel Nebula" style:
#   U+F707 penguin icon, U+F708..U+F70F arrows (ahead, ahead-right, right, behind-right, behind, behind-left, left, ahead-left)
# Usage: python3 draw_pointer.py src/font/glyph_F7.png [preview.png]
import math, sys
from PIL import Image, ImageDraw
from pixel_kit import *


def penguin():
    """A little penguin: dark blue back, white face and belly, orange beak and feet."""
    body = [(120, 140, 230), (74, 92, 186), (44, 56, 130), (28, 34, 88), (16, 18, 56)]
    P = {"w": RAMPS["bone"][0], "l": RAMPS["bone"][1], "m": RAMPS["bone"][2], "s": RAMPS["bone"][3],
         "a": body[0], "b": body[1], "c": body[2], "e": body[3], "k": NAVY_0, "o": RAMPS["orange"][1], "O": RAMPS["orange"][2], "p": RAMPS["pink"][1]}
    im = grid(sym([
        "........",
        ".....aab",
        "....abbb",
        "...abbbb",
        "...abllw",
        "...abwkw",
        "...abwww",
        "...abbOo",
        "..abbwww",
        "..abwwlw",
        "..abwwll",
        "..abwwll",
        "..acbwll",
        "...ccbwm",
        "...ooOee"], shift={"a": "b", "b": "c", "c": "e", "w": "l", "l": "m", "m": "s", "o": "O"}), P)
    return im


def arrow(deg):
    """A chunky cyan arrow; deg 0 = pointing up (ahead), 90 = right. Drawn big, then cut to hard pixels."""
    im = Image.new("RGBA", (64, 64))
    d = ImageDraw.Draw(im)
    pts = [(0, -26), (18, 4), (6, 0), (6, 24), (-6, 24), (-6, 0), (-18, 4)]
    a = math.radians(deg)
    d.polygon([(32 + x * math.cos(a) - y * math.sin(a), 32 + x * math.sin(a) + y * math.cos(a)) for x, y in pts], fill=(255, 255, 255, 255))
    small = im.resize((14, 14), Image.LANCZOS)
    flat = new()
    for y in range(14):
        for x in range(14):
            if small.getpixel((x, y))[3] > 110:
                flat.putpixel((x + 1, y + 1), rgba(CYAN))
    lit = shade_flat(flat, hi=0.5, lo=0.45, tint=(20, 40, 150))
    return outline(lit)


if __name__ == "__main__":
    sheet = Image.open(sys.argv[1]).convert("RGBA")
    cells = [outline(penguin())] + [arrow(i * 45) for i in range(8)]
    for i, c in enumerate(cells):
        col = 7 + i
        sheet.paste(Image.new("RGBA", (16, 16)), (col * 16, 0))
        sheet.paste(glyph_ready(c), (col * 16, 0))
    sheet.save(sys.argv[1])
    if len(sys.argv) > 2:
        prev = Image.new("RGBA", (16 * 9, 16), rgba(NAVY_1))
        for i, c in enumerate(cells):
            prev.alpha_composite(c, (i * 16, 0))
        prev.resize((16 * 9 * 8, 128), Image.NEAREST).save(sys.argv[2], "PNG")
    print("penguin pointer glyphs: U+F707 to U+F70F")
