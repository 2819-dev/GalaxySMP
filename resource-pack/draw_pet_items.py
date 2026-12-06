"""Draws the pet food icons (16 x 16): the four bags of potato chips and the dumpling treat.

  textures/items/galaxysmp_chips_classic.png / _spicy / _sour / _galaxy   a foil bag with crimped ends and a round label
  textures/items/galaxysmp_dumpling_treat.png                             a pleated dumpling with a sleepy smile

(The Border Axe, Portal Axe, menu item and border particle live in draw_items.py.)
Style: light from the top left, 3-4 tones per material, a dark outline that is never plain black, shadows slide to violet.
Usage: python3 draw_pet_items.py [src/textures]
"""
import os
import sys

from pixelkit import Canvas, hx, mix, ramp

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures")
INK = hx("#14123a")                                                   # the outline colour: deep navy-violet
CREAM = [hx("#fffbea"), hx("#fff0c8"), hx("#e8cf9c"), hx("#b99a78")]    # the bag label


def outline(reg, ink, strength=0.55):
    """Put a dark outline around everything that is drawn: each outline pixel is the ink mixed with the colour it touches."""
    im, w, h = reg.c.im, reg.w, reg.h
    todo = []
    for y in range(h):
        for x in range(w):
            if im.getpixel((x, y))[3]:
                continue
            near = [im.getpixel((x + dx, y + dy)) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                    if 0 <= x + dx < w and 0 <= y + dy < h and im.getpixel((x + dx, y + dy))[3]]
            if near:
                todo.append((x, y, mix(ink, near[0], 1 - strength)))
    for x, y, c in todo:
        reg.px(x, y, c)


# ---------------------------------------------------------------- the chip bags
# The bag silhouette: (first column, last column) of each row.  Rows 1-3 and 12-14 are the crimped ends.
BAG_ROWS = {1: (3, 12), 2: (3, 12), 3: (3, 12), 4: (2, 13), 5: (2, 13), 6: (2, 13), 7: (2, 13), 8: (2, 13), 9: (2, 13), 10: (2, 13),
            11: (2, 13), 12: (3, 12), 13: (3, 12), 14: (3, 12)}
# The round label (a lighter oval in the middle of the bag)
LABEL_ROWS = {5: (5, 10), 6: (4, 11), 7: (4, 11), 8: (4, 11), 9: (4, 11), 10: (5, 10)}
CHIP = {"h": hx("#fff0a8"), "c": hx("#f6c85a"), "d": hx("#c98b2c"), "o": hx("#8a5a22")}


def bag(name, base, accent, emblem, sparkles=()):
    """One chip bag.  base = the foil colour, accent = a bright second colour, emblem = a small sprite drawn on the label."""
    cv = Canvas(16, 16)
    r = cv.region(0, 0, 16, 16, name)
    rp = ramp(base)                                                       # [highlight, base, shade, deep]
    lite = mix(base, (255, 255, 255), 0.30)
    for y, (x0, x1) in BAG_ROWS.items():
        for x in range(x0, x1 + 1):
            c = rp[1]
            if x == x0 + 1 and 4 <= y <= 11:
                c = lite                                                  # light comes from the left: one bright column
            elif x == x1 - 1 and 4 <= y <= 11:
                c = rp[2]                                                 # the right side is in shade
            if y in (1, 14):
                c = rp[3]                                                 # the flat sealed edges, deep
            elif y in (2, 13):
                c = lite if (x + y) % 2 else rp[1]                        # the crimps: little teeth of light
            elif y in (3, 12):
                c = rp[2]
            r.px(x, y, c)
    for y, (x0, x1) in LABEL_ROWS.items():                                # the label: cream, shaded at the bottom
        for x in range(x0, x1 + 1):
            r.px(x, y, CREAM[2] if y == 10 else CREAM[0] if (x == x0 and y < 9) else CREAM[1])
    r.hline(4, 5, 10, accent); r.hline(11, 5, 10, accent)                  # a thin stripe in the accent colour above and below the label
    r.sprite(5, 6, emblem, {"h": CHIP["h"], "c": CHIP["c"], "d": CHIP["d"], "o": CHIP["o"], "a": accent, "A": mix(accent, (20, 18, 70), 0.35),
                            "w": hx("#ffffff"), "g": hx("#7ad060"), "G": hx("#3d9a4a"), "y": hx("#ffe36a"), "r": hx("#e8332f")})
    for x, y, c in sparkles:
        r.px(x, y, c)
    outline(r, INK, 0.8)
    cv.save(os.path.join(OUT, "items", f"galaxysmp_chips_{name}.png"))


# 6 x 4 emblems on the label: a crinkle chip, plus one extra for each flavour
CLASSIC = ["..hh..",
           ".hcccd",
           ".cccdd",
           "..ddd."]
SPICY = ["..hh.y",
         ".hccyr",
         ".cccrd",
         "..ddd."]
SOUR = ["..hh.g",
        ".hcggG",
        ".cccGd",
        "..ddd."]
GALAXY = ["h.hh.w",
          ".hccww",
          "wcccdd",
          "..dd.h"]


def bags():
    bag("classic", hx("#f4b630"), hx("#ff7a3d"), CLASSIC, sparkles=[(12, 2, hx("#fff3b0"))])
    bag("spicy", hx("#e03a3a"), hx("#ffc94a"), SPICY, sparkles=[(3, 13, hx("#ffb347"))])
    bag("sour", hx("#3cc26e"), hx("#e6ff7a"), SOUR, sparkles=[(12, 2, hx("#eaffb0"))])
    bag("galaxy", hx("#7a5cf0"), hx("#55eeff"), GALAXY,
        sparkles=[(3, 2, hx("#ffffff")), (12, 12, hx("#55eeff")), (13, 5, hx("#ff7ad9")), (3, 12, hx("#d9c8ff"))])


# ---------------------------------------------------------------- the dumpling treat
def treat():
    """A little pleated dumpling on its side: cream dough with seven pleats, a sleepy face, a pink blush and a sparkle."""
    cv = Canvas(16, 16)
    r = cv.region(0, 0, 16, 16, "treat")
    d = ramp(hx("#f2dcb4"))                                               # dough: [highlight, base, shade, deep]
    body = {5: (4, 11), 6: (2, 13), 7: (1, 14), 8: (1, 14), 9: (1, 14), 10: (2, 13), 11: (3, 12), 12: (5, 10)}
    for y, (x0, x1) in body.items():
        for x in range(x0, x1 + 1):
            c = d[1]
            if y <= 6 or x <= x0 + 1 and y < 10:
                c = mix(d[0], d[1], 0.35)
            if y >= 11 or x >= x1 - 1:
                c = d[2]
            if y == 12 or (y == 11 and x in (x0, x1)):
                c = d[3]
            r.px(x, y, c)
    # the pleated crest on top: five little ridges, each with a light left side and a shaded right side
    for i, x in enumerate((3, 5, 7, 9, 11)):
        h = 2 if i in (0, 4) else 3
        for y in range(5 - h + 1, 5):
            r.px(x, y, d[0]); r.px(x + 1, y, mix(d[1], d[2], 0.5))
    r.hline(5, 3, 12, d[0])
    # a sleepy face: closed eyes (a short dark line), pink cheeks, a tiny smile
    for x in (4, 10):
        r.hline(8, x, x + 1, hx("#4a2f55"))
    r.hline(9, 3, 4, hx("#ff9ac8")); r.hline(9, 11, 12, hx("#ff9ac8"))
    r.px(6, 9, hx("#4a2f55")); r.px(9, 9, hx("#4a2f55")); r.hline(10, 7, 8, hx("#4a2f55"))
    # a sparkle (the cosmic touch) and a little steam
    for x, y, c in ((13, 2, hx("#ffffff")), (13, 1, hx("#55eeff")), (13, 3, hx("#55eeff")), (12, 2, hx("#55eeff")), (14, 2, hx("#55eeff")), (2, 3, hx("#ff7ad9"))):
        r.px(x, y, c)
    outline(r, INK, 0.75)
    cv.save(os.path.join(OUT, "items", "galaxysmp_dumpling_treat.png"))


if __name__ == "__main__":
    os.makedirs(os.path.join(OUT, "items"), exist_ok=True)
    bags()
    treat()
    print("pet items drawn")
