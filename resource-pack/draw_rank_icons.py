# 16x16 pixel-art rank icons for chat and name tags ("Voxel Nebula" style, see pixel_kit.py).
# Each icon is a little text picture: one letter per pixel, drawn by hand, lit from the top-left.
#   h = bright rim light   l = light   m = base colour   s = shade   d = deepest shade   w = rim light that stays bright
#   (capital letters are a second colour in the same icon; the legend is at the top of each icon)
# The icons live in the font sheet glyph_F7.png: rank icons from U+F710 (cell order = the ICONS list below), staff icons
# from U+F760. The in-game order and the file names must never change, the rank list in the plugin points at them.
#
#   python3 draw_rank_icons.py OUT_DIR                     draws rank_<name>.png (+ a preview) into OUT_DIR
#   python3 draw_rank_icons.py OUT_DIR SHEET.png           also puts every icon into the font sheet
#   python3 draw_rank_icons.py OUT_DIR SHEET.png LIGHT_DIR [names...]   also writes light-page versions (for the website)
import os, sys
from PIL import Image, ImageDraw
from pixel_kit import *

RED, CYAN_L, CYAN_B = RAMPS["red"], RAMPS["cyan"][1], RAMPS["cyan"][2]


def pal(main, second=None, **extra):
    """Letters for an icon: lowercase = the main ramp, uppercase = an optional second ramp."""
    p = tones(main)
    if second:
        p.update(tones(second, "HLMSD"))
    p.update(extra)
    return p


def crown():
    # gold crown: three points with bright orbs, a ruby in the middle and two cyan gems on the band
    return grid(sym([
        "........",
        "........",
        ".......w",
        "..w....h",
        "..hl...h",
        "..hm..hl",
        "..hmm.hl",
        ".hhlmmlm",
        ".hllllll",
        ".hmmmmmL",
        ".hmcmmmM",
        ".hmmmmms",
        ".hssssss",
        "..ddddds"]), pal("gold", "red", c=CYAN_L))


def star():
    # a chunky five-point star with a small twinkle
    im = grid(sym([
        "........",
        ".......w",
        ".......h",
        "......hl",
        "......hl",
        ".whwhhhl",
        "..hllllm",
        "...hllmm",
        "....hlmm",
        "....hlms",
        "...hlmms",
        "...hmms.",
        "..hmms..",
        "..hss...",
        "..d....."]), pal("gold"))
    sparkle(im, 12, 3, WHITE)
    return im


SHIELD_HALF = [
    "........",
    ".wwwwwww",
    ".hLLLLLL",
    ".hLLLLLL",
    ".hLLLLLL",
    ".hLLLLLL",
    ".hLLLLLL",
    ".hLLLLLL",
    ".hLLLLLL",
    "..hLLLLL",
    "...hLLLL",
    "....hLLL",
    ".....hLM",
    "......hs",
    ".......d"]


def shield():
    # the Moderator shield: gold rim, blue field (lighter on the left), a gold star in the middle
    im = grid(sym(SHIELD_HALF), pal("gold", "blue"))
    g = RAMPS["gold"]
    for (x, y, c) in ((7, 4, g[0]), (8, 4, g[1]), (7, 5, g[0]), (8, 5, g[2]), (5, 6, g[1]), (6, 6, g[0]), (7, 6, g[0]), (8, 6, g[1]), (9, 6, g[2]), (10, 6, g[2]),
                      (6, 7, g[1]), (7, 7, g[1]), (8, 7, g[2]), (9, 7, g[3]), (6, 8, g[1]), (9, 8, g[3]), (5, 9, g[2]), (10, 9, g[3])):
        put(im, x, y, c)
    return im


def sword():
    im = new()
    blade = RAMPS["steel"]
    for t in range(8):                       # the blade runs from the tip (13, 2) down to the guard
        x, y = 13 - t, 2 + t
        put(im, x - 1, y, blade[0]); put(im, x, y, blade[1]); put(im, x + 1, y, blade[2])
    put(im, 13, 1, WHITE); put(im, 14, 1, blade[0]); put(im, 14, 2, blade[2])
    g = RAMPS["gold"]
    for i in range(5):                       # the guard, across the blade
        put(im, 3 + i, 6 + i + 1, g[1] if i < 2 else g[2]); put(im, 4 + i, 6 + i + 1, g[2] if i < 3 else g[3])
    w = RAMPS["wood"]
    for t in range(3):                       # the grip
        put(im, 5 - t, 10 + t + 1, w[1] if t % 2 else w[2]); put(im, 6 - t, 10 + t + 1, w[3])
    put(im, 2, 13, g[1]); put(im, 3, 14, g[3]); put(im, 2, 14, g[2])
    return im


def gem():
    # a cut gemstone: flat table on top, two light facets on the left, shade on the right
    return grid(sym([
        "........",
        "........",
        "...wwwww",
        "..hlllmm",
        ".hlmmmmm",
        ".wwwwwww",
        ".hllmmmm",
        "..hllmms",
        "...hlmms",
        "....hlms",
        ".....hms",
        "......hs",
        ".......d"]), pal("cyan"))


def heart():
    im = grid(sym([
        "........",
        "........",
        "..hhhh..",
        ".hlllmm.",
        ".hlmmmmm",
        ".hlmmmmm",
        "..hlmmmm",
        "...hlmmm",
        "....hmmm",
        ".....hmm",
        "......hm",
        ".......s"]), pal("red"))
    put(im, 3, 4, WHITE); put(im, 3, 5, RAMPS["red"][0])
    return im


def hammer():
    # a steel mallet: wide head with a gold band and a wooden handle
    P = {"a": RAMPS["steel"][0], "b": RAMPS["steel"][1], "c": RAMPS["steel"][2], "e": RAMPS["steel"][3], "f": RAMPS["steel"][4],
         "g": RAMPS["gold"][1], "G": RAMPS["gold"][2], "H": RAMPS["gold"][3], **tones("wood")}
    return grid([
        "................",
        "..aaaaaaaaaaaa..",
        "..abbbgggGcccf..",
        "..abbbgggGcccf..",
        "..abbbgGGHcccf..",
        "..acccgGGHceef..",
        "..affffgHHffff..",
        ".......hmm......",
        ".......hms......",
        ".......hms......",
        ".......hms......",
        ".......hss......",
        "......ghGHs.....",
        "......gGHHd.....",
        "................"], P)


def flame():
    # an orange flame leaning right, with a small tongue on the left, a gold inside and a white-hot core
    outer = spans({1: [(9, 9)], 2: [(8, 10)], 3: [(8, 10)], 4: [(4, 4), (7, 11)], 5: [(4, 5), (7, 12)], 6: [(3, 12)], 7: [(3, 13)],
                   8: [(2, 13)], 9: [(2, 13)], 10: [(2, 13)], 11: [(2, 13)], 12: [(3, 12)], 13: [(3, 12)], 14: [(4, 11)], 15: [(6, 9)]})
    im = cel(outer, "orange", 0.5)
    inner = spans({7: [(8, 9)], 8: [(7, 10)], 9: [(6, 11)], 10: [(5, 11)], 11: [(5, 11)], 12: [(5, 10)], 13: [(6, 10)], 14: [(7, 9)]})
    im.alpha_composite(cel(inner, "gold", 0.45))
    core = spans({10: [(8, 9)], 11: [(7, 9)], 12: [(7, 9)], 13: [(7, 8)]})
    im.alpha_composite(cel(core, [WHITE, (255, 252, 226), (255, 238, 170), (255, 226, 140), (255, 210, 100)], 0.5))
    return im


def bolt():
    m = silhouette(lambda d: d.polygon([(10, 1), (3, 9), (7, 9), (5, 14), (13, 6), (9, 6), (11, 1)], fill=255))
    im = cel(m, "gold", 0.5)
    put(im, 9, 2, WHITE); put(im, 8, 3, RAMPS["gold"][0])
    return im


def rocket():
    P = {**tones("bone"), **tones("red", "HLMSD"), "c": RAMPS["cyan"][1], "C": RAMPS["cyan"][2], "o": RAMPS["orange"][1], "y": RAMPS["gold"][1],
         "Y": RAMPS["gold"][0]}
    return grid(sym([
        "........",
        ".......H",
        "......HL",
        "......HL",
        ".....HLM",
        ".....wlm",
        ".....hcC",
        ".....hCc",
        ".....hlm",
        "....Mhlm",
        "...MLhlm",
        "...MLhlm",
        "...SMhls",
        ".....hss",
        "......oy",
        "......oY",
        ]), P)


def planet():
    # a violet planet with a pink-cyan ring tilted across it (the far half of the ring hides behind the planet)
    import math
    im = new()
    tilt = math.radians(-18)
    def ring_pt(a, rad):
        ex, ey = math.cos(a) * rad, math.sin(a) * rad * 0.36
        return 8 + ex * math.cos(tilt) - ey * math.sin(tilt), 8.2 + ex * math.sin(tilt) + ey * math.cos(tilt)
    for k in range(120):                                  # back of the ring
        a = math.pi + k * math.pi / 119
        x, y = ring_pt(a, 7.4)
        put(im, round(x), round(y), RAMPS["pink"][3])
    sphere(im, 8, 8, 4.8, "violet")
    for k in range(120):                                  # front of the ring
        a = k * math.pi / 119
        for rad, col in ((7.2, RAMPS["pink"][1]), (6.4, RAMPS["cyan"][2])):
            x, y = ring_pt(a, rad)
            put(im, round(x), round(y), col)
    return im


def leaf():
    m = silhouette(lambda d: d.polygon([(13, 2), (14, 7), (10, 12), (4, 13), (2, 9), (6, 4)], fill=255))
    im = cel(m, "green", 0.45)
    line(im, 3, 13, 11, 5, RAMPS["green"][4])     # the stem and middle vein
    line(im, 4, 12, 4, 13, RAMPS["wood"][2])
    return im


def pickaxe():
    # a diamond pickaxe: curved cyan head on a wooden handle
    head = silhouette(lambda d: (d.arc((0, 1, 15, 14), 196, 344, fill=255, width=3), d.rectangle((6, 1, 9, 4), fill=255)))
    im = cel(head, "cyan", 0.5)
    w = RAMPS["wood"]
    for y in range(4, 14):
        put(im, 7, y, w[1] if y % 3 == 0 else w[2]); put(im, 8, y, w[3])
    put(im, 6, 2, RAMPS["cyan"][0]); put(im, 2, 6, RAMPS["cyan"][1])
    return im


def axe():
    im = new()
    w = RAMPS["wood"]
    for t in range(11):                                   # the handle
        put(im, 3 + t, 14 - t, w[1] if t % 4 == 0 else w[2]); put(im, 4 + t, 14 - t, w[3])
    head = silhouette(lambda d: d.polygon([(8, 2), (13, 1), (15, 5), (13, 9), (10, 8), (9, 6)], fill=255))
    head = cel(head, "steel", 0.5)
    im.alpha_composite(head)
    line(im, 13, 2, 14, 5, WHITE)
    return im


def bow():
    # a wooden bow with its string drawn back, and an arrow ready to fly
    import math
    im = new()
    w = RAMPS["wood"]
    for k in range(70):
        a = math.radians(112 + k * 136 / 69)
        x, y = 10.4 + math.cos(a) * 6.4, 8 - math.sin(a) * 7
        put(im, round(x), round(y), w[1] if k < 22 else w[2] if k < 48 else w[3])
        put(im, round(x) + 1, round(y), w[3] if k > 10 else w[2])
    line(im, 8, 2, 8, 14, RAMPS["bone"][2])               # the string
    line(im, 4, 8, 14, 8, w[1])                          # the arrow shaft
    for x, y in ((12, 6), (13, 7), (13, 9), (12, 10)):
        put(im, x, y, RAMPS["steel"][1])
    put(im, 15, 8, RAMPS["steel"][0]); put(im, 14, 8, RAMPS["steel"][1]); put(im, 13, 8, RAMPS["steel"][2])
    put(im, 4, 7, RAMPS["red"][1]); put(im, 5, 6, RAMPS["red"][1]); put(im, 5, 10, RAMPS["red"][2]); put(im, 4, 9, RAMPS["red"][2])
    return im


def potion():
    # a round flask with swirling pink magic, a cork and a glassy shine
    im = new()
    w = RAMPS["wood"]
    rect(im, 6, 1, 9, 2, w[2]); rect(im, 6, 1, 9, 1, w[1]); rect(im, 9, 2, 9, 2, w[3])
    for y in (3, 4):
        put(im, 6, y, RAMPS["bone"][1]); put(im, 7, y, RAMPS["bone"][2]); put(im, 8, y, RAMPS["bone"][3]); put(im, 9, y, RAMPS["bone"][4])
    sphere(im, 8, 9.5, 5.4, "pink")
    for x, y in ((4, 6), (4, 7)): put(im, x, y, WHITE)
    put(im, 5, 5, RAMPS["pink"][0]); put(im, 10, 8, RAMPS["violet"][1]); put(im, 11, 9, RAMPS["violet"][2]); put(im, 7, 11, RAMPS["violet"][1])
    return im


def book():
    # a red spellbook with a gold star, page edges along the bottom
    return grid([
        "................",
        "..wwwwwwwwwwww..",
        "..hLLLLLLLLLLM..",
        "..hLLLLggLLLLM..",
        "..hLLLgGGgLLLM..",
        "..hLLggGGggLLM..",
        "..hLLLgGGgLLMM..",
        "..hLLLLggLLLMM..",
        "..hLLLLLLLLMMS..",
        "..hLLLLLLLLMMS..",
        "..hMMMMMMMMMSS..",
        "..hpppppppppDS..",
        "..hqqqqqqqqqDS..",
        "...dddddddddd...",
        "................"], {**tones("red", "hLMSd"), "w": RAMPS["red"][0], "L": RAMPS["red"][1], "M": RAMPS["red"][2], "S": RAMPS["red"][3],
                              "d": RAMPS["red"][4], "g": RAMPS["gold"][0], "G": RAMPS["gold"][1], "p": (255, 250, 236), "q": (216, 208, 226),
                              "D": (150, 142, 176), "h": RAMPS["red"][0]})


def key():
    # a golden key: round bow with a hole, long shaft, two teeth
    im = new()
    g = RAMPS["gold"]
    sphere(im, 5, 5, 3.6, "gold")
    put(im, 5, 5, (0, 0, 0, 0)); put(im, 4, 5, (0, 0, 0, 0)); put(im, 5, 4, (0, 0, 0, 0)); put(im, 4, 4, (0, 0, 0, 0))
    for t in range(8):
        put(im, 7 + t, 7 + t, g[1] if t < 3 else g[2]); put(im, 8 + t, 7 + t, g[3])
    for x, y in ((12, 11), (11, 12), (14, 13), (13, 14)):
        put(im, x, y, g[2]); put(im, x + 1, y, g[3])
    put(im, 8, 7, g[0])
    return im


def trophy():
    # a golden cup with handles and a marble base
    return grid(sym([
        "........",
        ".wwwwwww",
        ".hllllll",
        "hhlllmmm",
        "h.hllmmm",
        "h.hllmmm",
        "hh.hlmms",
        "..hhlmms",
        "...hlms.",
        "....hms.",
        ".....hs.",
        "....hmm.",
        "..bbbccc",
        "..bccccc",
        "..ddddd."]), {**tones("gold"), "b": RAMPS["bone"][1], "c": RAMPS["bone"][2], "e": RAMPS["bone"][3]})


def medal():
    # a gold medal on a red and blue ribbon, with a star in the middle
    im = new()
    for t in range(6):
        put(im, 4 + t // 2 + 0, 1 + t, RAMPS["blue"][2] if t < 5 else RAMPS["blue"][3]); put(im, 5 + t // 2, 1 + t, RAMPS["blue"][1])
        put(im, 11 - t // 2, 1 + t, RAMPS["red"][2]); put(im, 10 - t // 2, 1 + t, RAMPS["red"][1])
    sphere(im, 8, 10, 4.6, "gold")
    for x, y in ((8, 8), (7, 9), (8, 9), (9, 9), (8, 10), (7, 11), (9, 11)):
        put(im, x, y, RAMPS["gold"][0] if (x, y) != (9, 11) else RAMPS["gold"][1])
    return im


def code():
    # </> in terminal green
    im = new()
    g = RAMPS["green"]
    for (x0, y0, x1, y1, c) in ((5, 4, 2, 8, g[1]), (2, 8, 5, 12, g[2]), (10, 4, 13, 8, g[2]), (13, 8, 10, 12, g[3])):
        line(im, x0, y0, x1, y1, c)
        line(im, x0 + 1, y0, x1 + 1, y1, g[2] if c == g[1] else g[3])
    line(im, 9, 3, 6, 13, g[0]); line(im, 10, 3, 7, 13, g[2])             # the slash
    return im


def music():
    # two eighth notes joined by a beam
    im = new()
    b = RAMPS["cyan"]
    rect(im, 5, 2, 13, 3, b[1]); rect(im, 5, 4, 13, 4, b[2]); put(im, 5, 2, b[0]); put(im, 6, 2, b[0])
    for y in range(3, 12):
        put(im, 5, y, b[1]); put(im, 6, y, b[3]); put(im, 12, y - 1, b[1]); put(im, 13, y - 1, b[3])
    sphere(im, 4, 12, 2.9, "cyan"); sphere(im, 11, 11, 2.9, "cyan")
    return im


def paw():
    # an orange paw print: big pad, four toes
    im = new()
    for x, y in ((3.0, 7.2), (6.2, 3.6), (9.8, 3.6), (13.0, 7.2)):
        sphere(im, x, y, 1.95, "orange")
    sphere(im, 8, 11.2, 4.4, "orange")
    put(im, 6, 9, WHITE); put(im, 5, 10, RAMPS["orange"][0])
    return im


def fish():
    # a blue fish facing left: round body, forked tail, fin and a bright eye
    body = silhouette(lambda d: (d.ellipse((1, 4, 11, 12), fill=255), d.polygon([(10, 8), (15, 3), (13, 8), (15, 13)], fill=255)))
    im = cel(body, "blue", 0.5)
    c = RAMPS["cyan"]
    for x, y in ((3, 9), (4, 10), (5, 10), (6, 10), (7, 10), (8, 9)):    # pale belly
        put(im, x, y, c[1] if x < 6 else c[2])
    for x, y in ((5, 3), (6, 3), (7, 3), (8, 4)):                          # back fin
        put(im, x, y, RAMPS["blue"][3])
    put(im, 4, 6, WHITE); put(im, 4, 7, NAVY_0); put(im, 5, 7, NAVY_0)
    return im


def mushroom():
    # a red toadstool with white spots on a cream stem
    im = new()
    cap = silhouette(lambda d: (d.pieslice((1, 2, 15, 16), 180, 360, fill=255)))
    im.alpha_composite(cel(cap, "red", 0.5))
    st = RAMPS["bone"]
    rect(im, 6, 9, 10, 14, st[1]); rect(im, 6, 9, 6, 14, st[0]); rect(im, 9, 9, 10, 14, st[2]); rect(im, 10, 9, 10, 14, st[3])
    rect(im, 5, 9, 11, 9, RAMPS["red"][4])
    for x, y in ((4, 5), (5, 5), (4, 6), (9, 4), (10, 4), (9, 5), (12, 6), (11, 6), (12, 7)):
        put(im, x, y, WHITE if (x + y) % 2 else st[1])
    return im


def flower():
    # a pink flower with five round petals and a golden middle
    im = new()
    for x, y in ((8, 3.4), (12.4, 6.6), (10.7, 11.8), (5.3, 11.8), (3.6, 6.6)):
        sphere(im, x, y, 3.0, "pink")
    sphere(im, 8, 8, 2.7, "gold")
    return im


def moon():
    # a crescent moon with two tiny stars
    m = silhouette(lambda d: (d.ellipse((2, 1, 14, 13), fill=255), d.ellipse((6, -1, 17, 10), fill=0)))
    im = cel(m, "gold", 0.4)
    put(im, 12, 11, WHITE); put(im, 13, 12, RAMPS["gold"][1]); sparkle(im, 12, 4, WHITE)
    return im


def sun():
    # a round sun with short rays
    im = new()
    for a in range(8):
        import math
        x, y = 8 + math.cos(a * math.pi / 4) * 6.4, 8 + math.sin(a * math.pi / 4) * 6.4
        put(im, round(x - 0.4), round(y - 0.4), RAMPS["gold"][1] if a % 2 == 0 else RAMPS["orange"][1])
        if a % 2 == 0:
            x, y = 8 + math.cos(a * math.pi / 4) * 5.2, 8 + math.sin(a * math.pi / 4) * 5.2
            put(im, round(x - 0.4), round(y - 0.4), RAMPS["gold"][2])
    sphere(im, 8, 8, 3.9, "gold")
    return im


def snowflake():
    # an eight-armed ice crystal with little branches
    im = new()
    c = RAMPS["cyan"]
    for t in range(-6, 7):
        put(im, 8, 8 + t, c[1] if t < 0 else c[2]); put(im, 8 + t, 8, c[1] if t < 0 else c[2])
    for t in range(-5, 6):
        put(im, 8 + t, 8 + t, c[1] if t < 0 else c[3]); put(im, 8 - t, 8 + t, c[1] if t > 0 else c[3])
    for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)):                       # branches on the four long arms
        bx, by = 8 + dx * 4, 8 + dy * 4
        put(im, bx + dy, by + dx, c[0] if dx + dy < 0 else c[2]); put(im, bx - dy, by - dx, c[0] if dx + dy < 0 else c[2])
    put(im, 8, 8, WHITE); put(im, 7, 7, c[0]); put(im, 9, 9, c[1])
    return im


def skull():
    P = {**tones("bone"), "k": NAVY_0, "r": RAMPS["red"][1]}
    return grid(sym([
        "........",
        "...wwwww",
        "..whhhhh",
        ".whhhlll",
        ".hhllllm",
        ".hllllmm",
        ".hlkkkmm",
        ".hlkkkmm",
        ".hhlkllm",
        "..hhllkm",
        "...hlmmm",
        "...hmmkm",
        "...hmmkm",
        "....sssd"]), P)


def ghost():
    # a friendly ghost with round eyes and a wavy hem
    P = {**tones("bone"), "k": RAMPS["violet"][4], "p": RAMPS["pink"][1]}
    return grid(sym([
        "........",
        "....wwww",
        "..wwhhhh",
        ".whhhlll",
        ".hhlllll",
        ".hhlkklk",
        ".hhlkklk",
        ".hhllllm",
        ".hlllpmm",
        ".hllllmm",
        ".hlllmmm",
        ".hlmmmms",
        ".hmmmmss",
        ".hms.mss",
        ".ss..sss"]), P)


def eye():
    # a cosmic eye: almond-shaped lids, a violet iris and a bright pupil
    im = grid(sym([
        "........",
        "........",
        "....wwww",
        "..wwhhhh",
        ".whhhhhh",
        ".hhhhhhh",
        ".hhhhhhh",
        ".hhhhhhh",
        ".hhhhhhh",
        "..mllllm",
        "...mlllm",
        "....ssss"]), {**tones("bone")})
    sphere(im, 8, 7.5, 3.7, "violet")
    for x, y in ((7, 7), (8, 7), (7, 8), (8, 8)):
        put(im, x, y, NAVY_0)
    put(im, 6, 5, WHITE); put(im, 7, 5, RAMPS["cyan"][0]); put(im, 6, 6, RAMPS["cyan"][1])
    edge = [(x, y) for y in range(16) for x in range(16)
            if im.getpixel((x, y))[3] and any(not (0 <= x + dx < 16 and 0 <= y + dy < 16) or im.getpixel((x + dx, y + dy))[3] == 0
                                              for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    for x, y in edge:                                                        # the lids: a darker violet line round the white
        put(im, x, y, RAMPS["violet"][3] if y < 8 else RAMPS["violet"][4])
    return im




def coin():
    # a gold coin: bevelled rim, a deeper ring and a raised diamond in the middle
    im = new()
    disc(im, 8, 8, 6.6, "gold")
    for y in range(16):
        for x in range(16):
            d = ((x + 0.5 - 8) ** 2 + (y + 0.5 - 8) ** 2) ** 0.5
            if 4.4 <= d < 5.2:
                put(im, x, y, RAMPS["gold"][3] if x + y > 15 else RAMPS["gold"][2])
    for x, y, c in ((8, 6, 0), (7, 7, 0), (8, 7, 1), (9, 7, 2), (6, 8, 0), (7, 8, 1), (8, 8, 1), (9, 8, 2), (10, 8, 3), (7, 9, 2), (8, 9, 2), (9, 9, 3), (8, 10, 3)):
        put(im, x, y, RAMPS["gold"][c])
    return im


def moneybag():
    # a tied sack of coins with a green dollar sign
    im = new()
    w = [(238, 196, 140), (206, 150, 92), (162, 108, 66), (116, 74, 52), (70, 44, 44)]
    sphere(im, 8, 10.2, 5.2, w)
    rect(im, 6, 4, 9, 6, w[2]); rect(im, 6, 4, 6, 6, w[1]); rect(im, 9, 4, 9, 6, w[3])
    rect(im, 5, 2, 10, 3, w[1]); rect(im, 5, 2, 5, 3, w[0]); rect(im, 10, 2, 10, 3, w[3]); put(im, 7, 3, w[2]); put(im, 8, 3, w[2])
    g = RAMPS["gold"]
    rect(im, 5, 6, 10, 6, g[2]); rect(im, 5, 6, 6, 6, g[1]); put(im, 10, 6, g[3])
    for x, y in ((7, 8), (8, 8), (9, 8), (7, 9), (7, 10), (8, 10), (9, 10), (9, 11), (7, 12), (8, 12), (9, 12)):   # an S
        put(im, x, y, RAMPS["green"][1] if y < 11 else RAMPS["green"][2])
    put(im, 8, 7, RAMPS["green"][2]); put(im, 8, 13, RAMPS["green"][2])
    return im


def gift():
    # a pink present with a gold ribbon and bow
    return grid(sym([
        "........",
        "....HH..",
        "...HLLH.",
        "...HL.HL",
        "....HLLM",
        ".wwwwwHL",
        ".hlllLHL",
        ".hlllHLM",
        ".hlllHLM",
        ".hllllHL",
        ".hllllHL",
        ".hlmmmHL",
        ".hmmmmHM",
        ".hsssssS"]), pal("pink", "gold"))


def cake():
    # a birthday cake: sponge, pink icing with drips, a cherry and a lit candle
    P = {"w": (255, 252, 240), "a": (255, 226, 176), "b": (240, 186, 116), "c": (200, 134, 76), "e": (140, 84, 54), **tones("pink", "hlmsd"),
         "r": RAMPS["red"][2], "R": RAMPS["red"][1], "t": RAMPS["cyan"][1], "T": RAMPS["cyan"][2], "y": RAMPS["gold"][0], "Y": RAMPS["gold"][2]}
    P["w"] = (255, 252, 240)
    return grid([
        "................",
        ".......yY.......",
        ".......YY.......",
        ".......tT.......",
        ".......tT.......",
        "....hhhRRhhhm...",
        "..hhllllRllllmm.",
        ".hlllllllllllmms",
        ".hl.lmlllm.llmms",
        ".hmmmmmmmmmmmmss",
        ".waaaaaaaaaabbc.",
        ".waaaaaaaaaabbc.",
        ".wabbbbbbbbbccc.",
        ".wbbbbbbbbbbccc.",
        "..cccccccccceee.",
        "................"], P)


def cookie():
    # a chocolate-chip cookie with a bite out of the top-right
    ck = [(252, 220, 156), (234, 180, 108), (200, 138, 78), (150, 96, 56), (96, 60, 44)]
    im = new()
    sphere(im, 8, 8, 6.2, ck)
    for dx, dy in ((12, 3), (13, 3), (13, 4), (14, 5), (12, 4), (14, 4), (11, 2), (13, 2), (12, 2), (14, 3)):
        put(im, dx, dy, (0, 0, 0, 0))
    for x, y in ((5, 5), (9, 4), (10, 9), (5, 10), (8, 7), (12, 11)):
        rect(im, x, y, x + 1, y + 1, (88, 52, 42)); put(im, x, y, (150, 98, 70))
    return im


def apple():
    # a shiny red apple with a stem and a leaf
    im = new()
    sphere(im, 8, 9.6, 5.5, "red")
    for x, y in ((8, 4), (7, 4), (9, 4)):
        put(im, x, y, (0, 0, 0, 0))
    w, g = RAMPS["wood"], RAMPS["green"]
    line(im, 8, 2, 8, 5, w[2]); put(im, 9, 3, w[3])
    for x, y, c in ((9, 3, 1), (10, 2, 0), (11, 2, 1), (12, 2, 2), (10, 3, 2), (11, 3, 2), (12, 3, 3)):
        put(im, x, y, g[c])
    put(im, 5, 8, WHITE); put(im, 5, 9, RAMPS["red"][0]); put(im, 6, 7, RAMPS["red"][0])
    return im


def bell():
    # a golden bell with a clapper
    im = grid(sym([
        "........",
        "........",
        ".......w",
        "......hl",
        "....hhll",
        "....hlll",
        "...hllll",
        "...hllmm",
        "...hlmmm",
        "..hllmms",
        "..hlmmms",
        ".hllmmms",
        ".hhhhhhh",
        ".msssssd"]), pal("gold"))
    sphere(im, 8, 13.8, 1.9, "gold")
    return im


def lightbulb():
    # a glowing bulb with a metal screw base
    bulb = [(255, 255, 224), (255, 246, 156), (255, 226, 96), (238, 182, 52), (170, 104, 40)]
    im = new()
    sphere(im, 8, 6.4, 4.8, bulb)
    for y in (10, 11):
        rect(im, 6 + (y == 11) * 0, y, 9, y, bulb[2] if y == 10 else bulb[3])
    s = RAMPS["steel"]
    for y, c in ((12, s[1]), (13, s[2]), (14, s[3])):
        rect(im, 6, y, 9, y, c); put(im, 6, y, s[0] if y == 12 else c)
    put(im, 7, 13, s[3]); put(im, 8, 13, s[1])
    put(im, 7, 6, (214, 120, 40)); put(im, 8, 7, (214, 120, 40)); put(im, 9, 6, (214, 120, 40)); put(im, 6, 4, WHITE); put(im, 5, 5, WHITE)
    return im


def magnet():
    # a red horseshoe magnet with steel tips
    body = silhouette(lambda d: (d.pieslice((2, 1, 14, 13), 180, 360, fill=255), d.rectangle((2, 7, 5, 11), fill=255), d.rectangle((10, 7, 13, 11), fill=255),
                                 d.pieslice((5, 4, 11, 10), 180, 360, fill=0), d.rectangle((6, 7, 9, 11), fill=0)))
    im = cel(body, "red", 0.2)
    tips = silhouette(lambda d: (d.rectangle((2, 12, 5, 14), fill=255), d.rectangle((10, 12, 13, 14), fill=255)))
    im.alpha_composite(cel(tips, "steel", 0.5))
    put(im, 5, 3, WHITE); put(im, 4, 4, RAMPS["red"][0])
    return im


def compass():
    # a brass compass with a red and white needle
    im = new()
    disc(im, 8, 8, 7.0, "gold", face="bone", rim=1.6)
    for x, y in ((8, 3), (8, 13), (3, 8), (13, 8)):
        put(im, x, y, RAMPS["steel"][3])
    for x, y, c in ((11, 4, RAMPS["red"][1]), (10, 5, RAMPS["red"][1]), (9, 6, RAMPS["red"][2]), (10, 4, RAMPS["red"][2]), (11, 5, RAMPS["red"][3]), (9, 5, RAMPS["red"][1]), (10, 6, RAMPS["red"][3])):
        put(im, x, y, c)
    for x, y, c in ((5, 11, RAMPS["steel"][3]), (6, 10, RAMPS["steel"][2]), (7, 9, RAMPS["steel"][3]), (6, 11, RAMPS["steel"][4]), (5, 10, RAMPS["steel"][2]), (7, 10, RAMPS["steel"][4]), (6, 9, RAMPS["steel"][2])):
        put(im, x, y, c)
    put(im, 8, 8, RAMPS["gold"][1]); put(im, 7, 8, RAMPS["gold"][0])
    return im


def clock():
    # a golden clock showing ten past two
    im = new()
    disc(im, 8, 8, 7.0, "gold", face="bone", rim=1.6)
    k = RAMPS["steel"][4]
    for x, y in ((8, 3), (13, 8), (8, 13), (3, 8)):
        put(im, x, y, k)
    line(im, 8, 8, 8, 4, NAVY_2); line(im, 9, 8, 9, 4, NAVY_2)            # minute hand up
    line(im, 8, 8, 11, 10, RAMPS["red"][2])                               # hour hand
    put(im, 8, 8, RAMPS["gold"][1])
    return im


def hourglass():
    # an hourglass: wooden caps, glass, golden sand
    P = {**tones("wood"), **tones("bone", "HLMSD"), "g": RAMPS["gold"][1], "G": RAMPS["gold"][2], "q": (190, 224, 255, 150), "Q": (150, 190, 240, 150)}
    return grid(sym([
        "........",
        "..wwwwww",
        "..hllmmm",
        "...Hqqqq",
        "...HqggG",
        "....HqGG",
        ".....HqG",
        "......Hq",
        "......Hq",
        ".....HqG",
        "....HqGG",
        "...HqGGG",
        "...HGGGG",
        "..hmmmss",
        "..sssdd."]), P)


def flag():
    # a green flag on a steel pole, waving
    im = new()
    s = RAMPS["steel"]
    for y in range(1, 15):
        put(im, 3, y, s[1]); put(im, 4, y, s[3])
    sphere(im, 3.5, 1.6, 1.6, "gold")
    fl = silhouette(lambda d: d.polygon([(5, 2), (9, 1), (14, 3), (12, 6), (14, 9), (9, 8), (5, 9)], fill=255))
    im.alpha_composite(cel(fl, "green", 0.5))
    for x, y in ((8, 4), (9, 4), (8, 5)):
        put(im, x, y, WHITE if x == 8 and y == 4 else RAMPS["green"][0])
    return im


def anchor():
    # a steel anchor: ring, shank, crossbar and curved arms with flukes
    sil = silhouette(lambda d: (d.ellipse((6, 1, 10, 5), outline=255, width=1), d.rectangle((7, 5, 8, 13), fill=255), d.rectangle((4, 6, 11, 7), fill=255),
                                d.arc((2, 5, 14, 15), 15, 165, fill=255, width=2), d.polygon([(1, 9), (4, 9), (3, 12)], fill=255), d.polygon([(11, 9), (14, 9), (12, 12)], fill=255)))
    return cel(sil, "steel", 0.5)


def feather():
    # a soft white feather with a pale-blue shaft
    sil = silhouette(lambda d: d.polygon([(14, 1), (13, 5), (11, 9), (8, 12), (4, 13), (5, 9), (7, 6), (10, 3)], fill=255))
    im = cel(sil, "bone", 0.5)
    line(im, 3, 14, 13, 3, RAMPS["cyan"][2]); line(im, 4, 14, 13, 4, RAMPS["cyan"][3])
    for x, y in ((9, 6), (10, 6), (8, 8), (9, 8), (7, 10), (8, 10)):
        put(im, x, y, RAMPS["bone"][3])
    return im


def droplet():
    im = grid(sym([
        "........",
        ".......w",
        ".......h",
        "......hl",
        "......hl",
        ".....hll",
        ".....hll",
        "....hllm",
        "...hllmm",
        "...hllmm",
        "...hlmmm",
        "...hmmmm",
        "....hmms",
        ".....hss"]), pal("blue"))
    put(im, 5, 9, WHITE); put(im, 5, 10, WHITE); put(im, 6, 11, RAMPS["blue"][0])
    return im


def tree():
    # a round green tree: three lit leaf clusters on a wooden trunk
    im = new()
    w = RAMPS["wood"]
    rect(im, 7, 9, 9, 14, w[2]); rect(im, 7, 9, 7, 14, w[1]); rect(im, 9, 9, 9, 14, w[3]); put(im, 6, 14, w[3]); put(im, 10, 14, w[4])
    sphere(im, 5.8, 7.0, 4.0, "green"); sphere(im, 10.4, 7.2, 3.9, "green"); sphere(im, 8.2, 4.7, 4.2, "green")
    return im


def cactus():
    # a prickly cactus with two arms and a pink flower on top
    sil = silhouette(lambda d: (d.rectangle((6, 3, 9, 14), fill=255), d.rectangle((2, 7, 5, 9), fill=255), d.rectangle((2, 4, 3, 7), fill=255),
                                d.rectangle((10, 5, 13, 7), fill=255), d.rectangle((12, 3, 13, 5), fill=255)))
    im = cel(sil, "green", 0.5)
    for x, y in ((7, 6), (8, 9), (7, 12), (3, 5), (12, 4)):
        put(im, x, y, RAMPS["green"][0])
    for x, y, c in ((7, 2, 1), (8, 2, 2), (8, 1, 0), (7, 1, 1)):
        put(im, x, y, RAMPS["pink"][c])
    return im


def cloud():
    # a fluffy white cloud with a lilac underside
    sil = silhouette(lambda d: (d.ellipse((1, 7, 6, 12), fill=255), d.ellipse((4, 1, 11, 9), fill=255), d.ellipse((9, 5, 15, 12), fill=255), d.rectangle((3, 8, 12, 12), fill=255)))
    return cel(sil, "bone", 0.35)


def rainbow():
    # a rainbow arch between two little clouds
    import math
    im = new()
    bands = (("red", 7.9), ("orange", 6.8), ("gold", 5.7), ("green", 4.6), ("blue", 3.5))
    for y in range(13):
        for x in range(16):
            d = math.hypot(x + 0.5 - 8, y + 0.5 - 13.2)
            for i, (name, outer) in enumerate(bands):
                if outer - 1.0 <= d < outer:
                    R = RAMPS[name if name != "gold" else "gold"]
                    top = (y == 0) or math.hypot(x + 0.5 - 8, y - 0.5 - 13.2) >= outer
                    put(im, x, y, R[1] if top else R[2])
                    break
    for x, y, r in ((3.2, 12.4, 2.4), (12.8, 12.4, 2.4)):
        sphere(im, x, y, r, "bone")
    return im


def cat():
    # an orange cat's face: pointy ears, big eyes, pink nose and whiskers
    sil = silhouette(lambda d: (d.ellipse((2, 4, 14, 15), fill=255), d.polygon([(2, 8), (3, 1), (7, 5)], fill=255), d.polygon([(14, 8), (13, 1), (9, 5)], fill=255)))
    im = cel(sil, "orange", 0.5)
    for x, y in ((3, 3), (4, 3), (4, 4), (12, 3), (11, 3), (11, 4)):
        put(im, x, y, RAMPS["pink"][1])
    for x, y in ((5, 8), (5, 9), (10, 8), (10, 9)):
        put(im, x, y, NAVY_0)
    put(im, 5, 8, (120, 255, 190)); put(im, 10, 8, (120, 255, 190))
    put(im, 7, 11, RAMPS["pink"][2]); put(im, 8, 11, RAMPS["pink"][2]); put(im, 7, 12, NAVY_2); put(im, 8, 12, NAVY_2)
    for x in (1, 2, 13, 14):
        put(im, x, 11, WHITE if x < 8 else RAMPS["bone"][1])
    return im


def slime():
    # a bouncy green slime cube with a darker core, eyes and a mouth
    im = new()
    g = RAMPS["green"]
    rect(im, 2, 3, 13, 13, g[2])
    rect(im, 2, 3, 13, 3, g[0]); rect(im, 2, 3, 2, 13, g[0]); rect(im, 3, 4, 12, 4, g[1]); rect(im, 3, 4, 3, 12, g[1])
    rect(im, 13, 4, 13, 13, g[3]); rect(im, 3, 13, 13, 13, g[3]); rect(im, 12, 5, 12, 12, g[3])
    rect(im, 5, 6, 10, 11, g[3]); rect(im, 5, 6, 10, 6, g[2]); rect(im, 5, 6, 5, 11, g[2])
    rect(im, 6, 7, 7, 8, NAVY_1); rect(im, 9, 7, 10, 8, NAVY_1); put(im, 6, 7, g[1]); put(im, 9, 7, g[1])
    rect(im, 8, 10, 9, 10, NAVY_1)
    put(im, 4, 5, WHITE)
    return im


def dice():
    # a white die with violet pips and a tilted top face
    im = new()
    b = RAMPS["bone"]
    sil = silhouette(lambda d: d.polygon([(4, 1), (14, 1), (12, 4), (2, 4)], fill=255))
    im.alpha_composite(cel(sil, [WHITE, (255, 255, 255), (236, 242, 255), b[2], b[3]], 0.2))
    rect(im, 2, 4, 12, 14, b[1]); rect(im, 2, 4, 12, 4, WHITE); rect(im, 2, 4, 2, 14, WHITE); rect(im, 12, 4, 12, 14, b[2]); rect(im, 2, 14, 12, 14, b[3])
    rect(im, 13, 3, 13, 12, b[3]); put(im, 13, 2, b[3]); rect(im, 12, 13, 12, 13, b[3])
    for x, y in ((4, 6), (9, 6), (6, 9), (4, 12), (9, 12)):
        rect(im, x, y, x + 1, y + 1, RAMPS["violet"][3]); put(im, x, y, RAMPS["violet"][1])
    return im


def gamepad():
    # a game controller: violet body, a plus-shaped d-pad and two coloured buttons
    sil = silhouette(lambda d: (d.rectangle((3, 4, 12, 11), fill=255), d.ellipse((1, 5, 6, 14), fill=255), d.ellipse((9, 5, 14, 14), fill=255)))
    im = cel(sil, "violet", 0.5)
    k = RAMPS["violet"][4]
    rect(im, 4, 7, 6, 7, k); rect(im, 5, 6, 5, 8, k)
    put(im, 10, 7, RAMPS["cyan"][1]); put(im, 11, 6, RAMPS["pink"][1]); put(im, 11, 8, RAMPS["pink"][2]); put(im, 12, 7, RAMPS["cyan"][2])
    rect(im, 7, 7, 8, 8, RAMPS["violet"][3])
    put(im, 4, 5, RAMPS["violet"][0]); put(im, 3, 6, RAMPS["violet"][0])
    return im


def redstone():
    # a glowing pile of redstone dust with a few sparks
    mound = spans({8: [(7, 9)], 9: [(5, 11)], 10: [(3, 12)], 11: [(2, 13)], 12: [(1, 14)], 13: [(1, 14)], 14: [(2, 13)]})
    im = cel(mound, "red", 0.4)
    for x, y in ((6, 10), (9, 9), (11, 12), (4, 12), (8, 12), (7, 11)):
        put(im, x, y, RAMPS["red"][0])
    put(im, 8, 7, RAMPS["pink"][0]); put(im, 9, 7, WHITE); put(im, 5, 8, RAMPS["pink"][1]); put(im, 11, 9, RAMPS["pink"][0])
    return im


def diamond():
    # a Minecraft-style diamond: bright left facets, deeper right facets and a sparkle
    im = grid(sym([
        "........",
        ".......w",
        "......hl",
        ".....hll",
        "....hlll",
        "...hllll",
        "..hwllll",
        ".hllllmm",
        ".hlllmmm",
        "..hlmmmm",
        "...hlmmm",
        "....hlmm",
        ".....hms",
        "......hs",
        ".......s"]), pal("cyan"))
    put(im, 5, 6, WHITE); put(im, 6, 5, RAMPS["cyan"][0]); put(im, 10, 5, RAMPS["cyan"][2])
    return im


def emerald():
    # an emerald with a cut-corner outline and a bright table
    im = grid(sym([
        "........",
        "....wwww",
        "..whhhhh",
        ".whlllll",
        ".hlwwwww",
        ".hlwhhhh",
        ".hlwhhhh",
        ".hlwhhhh",
        ".hlwhhhh",
        ".hlmmmmm",
        "..hmmmmm",
        "...hssss"]), pal("green"))
    return im


def _ingot(top, front_l, front_d, edge):
    """An ingot seen from the front-top: a bright trapezoid on top, two faces in front."""
    im = new()
    t = silhouette(lambda d: d.polygon([(5, 4), (14, 4), (15, 8), (2, 8)], fill=255))
    im.alpha_composite(cel(t, top, 0.5))
    f = silhouette(lambda d: d.rectangle((2, 9, 15, 12), fill=255))
    im.alpha_composite(cel(f, [front_l, front_l, front_d, edge], 0.3))
    for x in range(2, 16):
        put(im, x, 8, front_l)
    return im


def netherite():
    # a dark purple-grey ingot with gold flecks
    ramp = [(150, 130, 160), (110, 92, 122), (78, 62, 88), (52, 40, 62), (32, 24, 40)]
    im = _ingot(ramp, ramp[1], ramp[2], ramp[3])
    for x, y in ((6, 6), (11, 5), (5, 10), (11, 11), (9, 8)):
        put(im, x, y, RAMPS["gold"][2])
    put(im, 8, 6, (170, 150, 180))
    return im


def goldingot():
    im = _ingot("gold", RAMPS["gold"][1], RAMPS["gold"][2], RAMPS["gold"][3])
    put(im, 6, 6, WHITE); put(im, 7, 6, RAMPS["gold"][0]); put(im, 4, 7, RAMPS["gold"][0])
    return im


def ironingot():
    im = _ingot("steel", RAMPS["steel"][1], RAMPS["steel"][2], RAMPS["steel"][3])
    put(im, 6, 6, WHITE); put(im, 7, 6, RAMPS["steel"][0]); put(im, 4, 7, RAMPS["steel"][0])
    return im


def amethyst():
    # a cluster of three violet crystals on a dark rock
    im = new()
    rock = spans({13: [(2, 13)], 14: [(1, 14)]})
    im.alpha_composite(cel(rock, "coal", 0.5))
    for poly, ramp in (([(3, 6), (5, 4), (7, 6), (7, 13), (2, 13), (2, 8)], "violet"), ([(10, 5), (12, 4), (14, 6), (14, 13), (9, 13), (9, 6)], "violet"),
                       ([(8, 1), (10, 3), (11, 13), (5, 13), (6, 3)], "violet")):
        sil = silhouette(lambda d, p=poly: d.polygon(p, fill=255))
        c = cel(sil, ramp, 0.4)
        im.alpha_composite(c)
    for x, y in ((8, 3), (8, 4), (8, 5), (4, 7), (4, 8), (12, 7), (12, 8)):
        put(im, x, y, RAMPS["violet"][0])
    return im


def lapis():
    # a chunk of lapis lazuli with gold flecks and white veins
    chunk = spans({2: [(6, 9)], 3: [(4, 11)], 4: [(3, 12)], 5: [(2, 13)], 6: [(2, 14)], 7: [(1, 14)], 8: [(1, 14)], 9: [(1, 14)], 10: [(2, 13)],
                   11: [(2, 13)], 12: [(3, 12)], 13: [(5, 10)]})
    im = cel(chunk, "blue", 0.55)
    for x, y, c in ((5, 5, 1), (9, 4, 0), (7, 8, 0), (11, 9, 1), (4, 10, 1), (8, 11, 1)):
        put(im, x, y, RAMPS["gold"][1] if c else WHITE)
    for x, y in ((6, 6), (7, 7), (10, 6), (9, 10)):
        put(im, x, y, RAMPS["blue"][4])
    return im


def shootingstar():
    # a gold star with a glowing tail trailing off to the lower left
    im = new()
    for k, c in enumerate((RAMPS["violet"][2], RAMPS["blue"][2], RAMPS["cyan"][2], RAMPS["cyan"][1])):
        for off in (-1, 0, 1):
            x0, y0 = 1 + k * 1, 14 - k * 1
            line(im, x0 + 0, y0 + off * 0, x0 + 5 - k, y0 - 5 + k, c + (190 - abs(off) * 70,) if False else c)
    cx, cy = 10.3, 5.6
    pts = []
    import math
    for i in range(10):
        r = 5.3 if i % 2 == 0 else 2.4
        a = math.radians(-90 + i * 36)
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    st = silhouette(lambda d: d.polygon(pts, fill=255))
    im.alpha_composite(cel(st, "gold", 0.5))
    put(im, 10, 4, WHITE); put(im, 9, 5, RAMPS["gold"][0])
    return im


def wingeddiamond():
    # a cyan diamond with white wings and a golden halo
    P = {**tones("bone"), "c": RAMPS["cyan"][1], "C": RAMPS["cyan"][2], "D": RAMPS["cyan"][3], "g": RAMPS["gold"][1], "G": RAMPS["gold"][2], "W": RAMPS["cyan"][0]}
    return grid(sym([
        "........",
        "......gg",
        ".......G",
        "........",
        "w.....Wc",
        "wh....cC",
        "whl..WcC",
        ".hlm.WcC",
        ".hlmmccC",
        "..hmm.cD",
        "...hs.cD",
        ".......D"], shift={**SHIFT, "c": "C", "C": "D"}), P)


# ---------- staff icons (U+F760 onward) ----------
def banhammer():
    # a mallet tipped over, steel head with a red ban stripe
    im = new()
    w = RAMPS["wood"]
    line(im, 9, 8, 3, 14, w[2], 2); line(im, 10, 8, 4, 14, w[3])
    head = silhouette(lambda d: d.polygon([(5, 3), (9, 0), (15, 6), (12, 9)], fill=255))
    im.alpha_composite(cel(head, "steel", 0.4))
    band = silhouette(lambda d: d.polygon([(8, 2), (10, 1), (14, 5), (12, 7)], fill=255))
    im.alpha_composite(cel(band, "red", 0.5))
    put(im, 2, 14, RAMPS["gold"][2]); put(im, 3, 14, RAMPS["gold"][3]); put(im, 2, 13, RAMPS["gold"][1])
    return im


def gavel():
    # a judge's wooden gavel with gold bands, resting on its sound block
    im = new()
    w = RAMPS["wood"]
    rect(im, 1, 13, 9, 14, w[2]); rect(im, 1, 13, 9, 13, w[1]); rect(im, 1, 14, 9, 14, w[3])
    line(im, 9, 6, 4, 11, w[1], 2); line(im, 10, 6, 5, 11, w[3])
    head = silhouette(lambda d: d.polygon([(5, 3), (8, 0), (14, 6), (11, 9)], fill=255))
    im.alpha_composite(cel(head, "wood", 0.5))
    for poly in ([(6, 4), (9, 1), (10, 2), (7, 5)], [(10, 8), (13, 5), (14, 6), (11, 9)]):
        band = silhouette(lambda d, p=poly: d.polygon(p, fill=255))
        im.alpha_composite(cel(band, "gold", 0.5))
    return im


def helmet():
    # a knight's helmet: steel dome, dark visor slit and a red plume
    P = {**tones("steel"), **tones("red", "HLMSD"), "k": NAVY_1}
    return grid(sym([
        "........",
        ".......H",
        "......HL",
        "......HM",
        "....wwhh",
        "...whhll",
        "..whllll",
        "..hllllm",
        "..hkkkkk",
        "..hllllm",
        "..hllkmm",
        "..hlmkmm",
        "..hmmmms",
        "...hssss"]), P)


def badge():
    # a sheriff's badge: gold star with ball tips and a blue gem in the middle
    im = new()
    import math
    pts = []
    for i in range(10):
        r = 7.0 if i % 2 == 0 else 3.6
        a = math.radians(-90 + i * 36)
        pts.append((8 + math.cos(a) * r, 8.4 + math.sin(a) * r))
    st = silhouette(lambda d: d.polygon(pts, fill=255))
    im = cel(st, "gold", 0.5)
    for i in range(5):
        a = math.radians(-90 + i * 72)
        sphere(im, 8 + math.cos(a) * 6.3, 8.4 + math.sin(a) * 6.3, 1.5, "gold")
    sphere(im, 8, 8.4, 2.4, "blue")
    return im


def siren():
    # a police light: red dome with a shine, steel base and flashing sparks on both sides
    im = new()
    dome = silhouette(lambda d: (d.ellipse((4, 3, 12, 14), fill=255), d.rectangle((4, 9, 12, 11), fill=255)))
    im.alpha_composite(cel(dome, "red", 0.45))
    base = silhouette(lambda d: d.rectangle((3, 11, 13, 13), fill=255))
    im.alpha_composite(cel(base, "steel", 0.5))
    put(im, 6, 5, WHITE); put(im, 6, 6, RAMPS["red"][0]); put(im, 7, 4, RAMPS["red"][0])
    for x, y, c in ((1, 5, RAMPS["red"][1]), (2, 7, RAMPS["red"][1]), (1, 9, RAMPS["red"][2]), (14, 5, RAMPS["cyan"][1]), (13, 7, RAMPS["cyan"][1]), (14, 9, RAMPS["cyan"][2])):
        put(im, x, y, c)
    return im


def handcuffs():
    # two steel cuffs joined by a short chain
    im = new()
    import math
    R = RAMPS["steel"]
    for cx in (4.2, 11.8):
        for y in range(16):
            for x in range(16):
                dx, dy = x + 0.5 - cx, y + 0.5 - 8.8
                d = math.hypot(dx, dy)
                if 1.7 <= d <= 3.9:
                    k = dx + dy
                    put(im, x, y, R[0] if k < -2.2 else R[1] if k < -0.4 else R[2] if k < 1.6 else R[3])
    for x, y, c in ((8, 8, R[1]), (7, 9, R[2]), (9, 9, R[2]), (7, 8, R[0]), (8, 9, R[3])):
        put(im, x, y, c)
    rect(im, 3, 3, 5, 4, R[3]); put(im, 3, 3, R[1]); rect(im, 10, 3, 12, 4, R[3]); put(im, 10, 3, R[1])
    return im


def ban():
    # a red "no" sign
    import math
    im = new()
    R = RAMPS["red"]
    for y in range(16):
        for x in range(16):
            dx, dy = x + 0.5 - 8, y + 0.5 - 8
            d = math.hypot(dx, dy)
            if 5.0 <= d <= 7.4:
                k = dx + dy
                put(im, x, y, R[0] if k < -5 else R[1] if k < -1 else R[2] if k < 4 else R[3])
            elif d < 5.0 and abs(dx - dy) <= 1.05:
                put(im, x, y, R[1] if dx + dy < 0 else R[2] if dx + dy < 2.5 else R[3])
            elif d < 5.0:
                put(im, x, y, RAMPS["bone"][0] if dx + dy < 1 else RAMPS["bone"][1])
    return im


def scales():
    # golden scales of justice: post, beam, chains and two pans
    im = new()
    g = RAMPS["gold"]
    rect(im, 7, 2, 8, 12, g[2]); rect(im, 7, 2, 7, 12, g[1]); rect(im, 8, 2, 8, 12, g[3])
    sphere(im, 8, 1.6, 1.4, "gold")
    rect(im, 2, 3, 13, 3, g[1]); rect(im, 2, 4, 13, 4, g[3]); put(im, 2, 3, g[0])
    for (ox, sgn) in ((2, 1), (13, -1)):
        line(im, ox, 5, ox - 2 * sgn, 9, g[2]); line(im, ox, 5, ox + 2 * sgn, 9, g[2])
    for x0 in (0, 10):
        rect(im, x0, 10, x0 + 4, 10, g[1]); rect(im, x0 + 1, 11, x0 + 3, 11, g[3]); put(im, x0, 10, g[0])
    rect(im, 4, 12, 11, 12, g[2]); rect(im, 5, 13, 10, 13, g[3]); rect(im, 4, 12, 4, 12, g[1])
    return im


def lock():
    # a golden padlock with a steel shackle and a keyhole
    P = {**tones("gold"), **tones("steel", "HLMSD"), "k": NAVY_1}
    return grid(sym([
        "........",
        "....HHHH",
        "...HHLLL",
        "...HL...",
        "...HL...",
        "...HL...",
        "..wwwwww",
        "..hllllm",
        "..hlllkk",
        "..hllkkk",
        "..hlllkk",
        "..hllllm",
        "..hmmmms",
        "..hsssss",
        "...ddddd"]), P)


def wrench():
    # a steel spanner: open jaw top-right, long handle
    im = new()
    sil = silhouette(lambda d: (d.line((3, 13, 10, 6), fill=255, width=4), d.ellipse((8, 1, 14, 7), fill=255), d.polygon([(11, 1), (15, 1), (15, 5), (13, 4)], fill=0),
                                d.ellipse((1, 11, 5, 15), fill=255)))
    im = cel(sil, "steel", 0.5)
    put(im, 3, 13, (0, 0, 0, 0)); put(im, 2, 13, (0, 0, 0, 0)) if False else None
    put(im, 9, 3, WHITE); put(im, 5, 11, RAMPS["steel"][0])
    return im


def headset():
    # a gaming headset: steel band, blue ear cups with soft pads and a microphone with a red tip
    im = new()
    band = silhouette(lambda d: d.arc((2, 1, 14, 13), 182, 358, fill=255, width=2))
    im.alpha_composite(cel(band, "steel", 0.5))
    for x0 in (1, 11):
        cup = silhouette(lambda d, x=x0: d.rectangle((x, 6, x + 3, 12), fill=255))
        im.alpha_composite(cel(cup, "blue", 0.5))
        rect(im, x0 + (3 if x0 == 1 else 0), 7, x0 + (3 if x0 == 1 else 0), 11, RAMPS["bone"][2])
    line(im, 3, 12, 6, 14, RAMPS["steel"][2]); line(im, 6, 14, 8, 14, RAMPS["steel"][2]); put(im, 9, 14, RAMPS["red"][1]); put(im, 8, 14, RAMPS["red"][2])
    return im


def megaphone():
    # a red megaphone with a white mouthpiece, shouting golden sound waves
    im = new()
    cone = silhouette(lambda d: d.polygon([(5, 6), (11, 2), (11, 12), (5, 9)], fill=255))
    im.alpha_composite(cel(cone, "red", 0.5))
    mp = silhouette(lambda d: d.rectangle((2, 6, 5, 9), fill=255))
    im.alpha_composite(cel(mp, "bone", 0.5))
    hd = silhouette(lambda d: d.rectangle((6, 10, 8, 14), fill=255))
    im.alpha_composite(cel(hd, "coal", 0.5))
    g = RAMPS["gold"]
    for x, y, c in ((13, 5, g[1]), (14, 7, g[1]), (14, 8, g[2]), (13, 10, g[2]), (13, 7, g[0]), (12, 7, g[0])):
        put(im, x, y, c)
    return im


def verified():
    # a green shield with a white check mark
    im = grid(sym(SHIELD_HALF), pal("bone", "green"))
    for x, y in ((5, 7), (6, 8), (7, 9), (8, 8), (9, 7), (10, 6), (11, 5), (5, 6), (6, 7), (7, 8), (8, 7), (9, 6), (10, 5), (11, 4)):
        put(im, x, y, WHITE)
    return im


ICONS = [("crown", crown), ("star", star), ("shield", shield), ("sword", sword), ("gem", gem), ("heart", heart),
         ("hammer", hammer), ("flame", flame), ("bolt", bolt), ("rocket", rocket), ("planet", planet), ("leaf", leaf),
         ("pickaxe", pickaxe), ("axe", axe), ("bow", bow), ("potion", potion), ("book", book), ("key", key),
         ("trophy", trophy), ("medal", medal), ("code", code), ("music", music), ("paw", paw), ("fish", fish),
         ("mushroom", mushroom), ("flower", flower), ("moon", moon), ("sun", sun), ("snowflake", snowflake),
         ("skull", skull), ("ghost", ghost), ("eye", eye),
         ("coin", coin), ("moneybag", moneybag), ("gift", gift), ("cake", cake), ("cookie", cookie), ("apple", apple),
         ("bell", bell), ("lightbulb", lightbulb), ("magnet", magnet), ("compass", compass), ("clock", clock),
         ("hourglass", hourglass), ("flag", flag), ("anchor", anchor), ("feather", feather), ("droplet", droplet),
         ("tree", tree), ("cactus", cactus), ("cloud", cloud), ("rainbow", rainbow), ("cat", cat), ("slime", slime),
         ("dice", dice), ("gamepad", gamepad),
         ("redstone", redstone), ("diamond", diamond), ("emerald", emerald), ("netherite", netherite),
         ("goldingot", goldingot), ("ironingot", ironingot), ("amethyst", amethyst), ("lapis", lapis),
         ("shootingstar", shootingstar), ("wingeddiamond", wingeddiamond)]
MOD_ICONS = [("banhammer", banhammer), ("gavel", gavel), ("helmet", helmet), ("badge", badge), ("siren", siren), ("handcuffs", handcuffs),
             ("ban", ban), ("scales", scales), ("lock", lock), ("wrench", wrench), ("headset", headset), ("megaphone", megaphone),
             ("verified", verified)]


def add_to_sheet(sheet_path):
    """Rank icons start at row 1 of glyph_F7.png: U+F710 (crown), U+F711 (star) ... U+F751 (wingeddiamond), then the staff icons from U+F760."""
    sheet = Image.open(sheet_path).convert("RGBA")
    blank = Image.new("RGBA", (16, 16))
    for i, (name, fn) in enumerate(ICONS):
        im = outline(fn())
        x, y = (i % 16) * 16, (1 + i // 16) * 16
        sheet.paste(blank, (x, y))
        sheet.paste(glyph_ready(im), (x, y))
    for j, (name, fn) in enumerate(MOD_ICONS):   # staff icons: U+F760 onward
        im = outline(fn())
        x, y = (j % 16) * 16, (6 + j // 16) * 16
        sheet.paste(blank, (x, y))
        sheet.paste(glyph_ready(im), (x, y))
    sheet.save(sheet_path)
    print("added rank icons to", sheet_path)


if __name__ == "__main__":
    OUT = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    ALL = ICONS + MOD_ICONS
    prev = Image.new("RGBA", (len(ALL) * 72, 72), NAVY_1 + (255,))
    for i, (name, fn) in enumerate(ALL):
        im = outline(fn()); im.save(os.path.join(OUT, f"rank_{name}.png"))
        big = im.resize((64, 64), Image.NEAREST); prev.paste(big, (i * 72 + 4, 4), big)
    prev.save(os.path.join(OUT, "_rank_preview.png"))
    print("drew", [n for n, _ in ALL])
    if len(sys.argv) > 2:
        add_to_sheet(sys.argv[2])
    if len(sys.argv) > 3:   # LIGHT_DIR [names...]: icons for white web pages (the outline is a darker shade of the colour, not navy)
        names = set(sys.argv[4:]) or {n for n, _ in ALL}
        for name, fn in ALL:
            if name in names:
                outline(fn(), soft=True).save(os.path.join(sys.argv[3], f"rank_{name}.png"))
        print("light icons:", sorted(names))
