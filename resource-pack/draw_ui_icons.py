# Small icons for the Featured Servers sidebar, drawn into glyph_F7.png ("Voxel Nebula" style, see pixel_kit.py):
#   U+F752..F755  ping bars (great / good / okay / bad), U+F756 players
#   U+F757 survival (pickaxe), F758 pvp (sword), F759 minigames (bed), F75A building (bricks), F75B events (star),
#   F75C parkour (boot), F75D plots (house), F75E economy (coin), F75F other (diamond)
# The pickaxe, sword, star, coin and diamond are the same pictures as the rank icons (draw_rank_icons.py).
# Usage: python3 draw_ui_icons.py src/font/glyph_F7.png
import sys
from PIL import Image
from pixel_kit import *
from draw_rank_icons import pickaxe, sword, star, coin, gem


def bars(n, ramp):
    """Four signal bars, the first n lit in `ramp`, the rest a dim grey-blue."""
    im = new()
    for i in range(4):
        x0, h = 2 + i * 3, 3 + i * 3
        col = (RAMPS[ramp] if isinstance(ramp, str) else ramp) if i < n else RAMPS["coal"]
        rect(im, x0, 14 - h, x0 + 1, 13, col[2])
        rect(im, x0, 14 - h, x0, 13, col[1]); put(im, x0, 14 - h, col[0]); put(im, x0 + 1, 14 - h, col[1])
        rect(im, x0 + 1, 15 - h, x0 + 1, 13, col[3])
    return outline(im)


def players():
    """Two players side by side: a cyan one in front, a violet one behind (a dark gap keeps them apart)."""
    im = new()
    sphere(im, 11.4, 5.2, 2.4, "violet")
    back = silhouette(lambda d: d.ellipse((7, 9, 16, 19), fill=255))
    im.alpha_composite(cel(back, "violet", 0.5))
    gap = silhouette(lambda d: (d.ellipse((0, 7, 11, 20), fill=255), d.ellipse((3, 2, 10, 9), fill=255)))     # a slightly bigger shape than the front player
    for y in range(16):
        for x in range(16):
            if gap.getpixel((x, y))[3] and x >= 7:
                im.putpixel((x, y), rgba(NAVY_0))
    sphere(im, 6, 5.4, 2.9, "bone")
    front = silhouette(lambda d: d.ellipse((1, 9, 11, 19), fill=255))
    im.alpha_composite(cel(front, "cyan", 0.5))
    return outline(im)


def bed():
    """A bed from the side: wooden frame and legs, red blanket, white pillow."""
    im = new()
    w, r, b = RAMPS["wood"], RAMPS["red"], RAMPS["bone"]
    rect(im, 1, 10, 14, 11, w[2]); rect(im, 1, 10, 14, 10, w[1]); rect(im, 1, 11, 14, 11, w[3])
    rect(im, 1, 12, 2, 14, w[2]); rect(im, 13, 12, 14, 14, w[3]); put(im, 1, 12, w[1]); put(im, 1, 13, w[1])
    rect(im, 6, 6, 14, 9, r[2]); rect(im, 6, 6, 14, 6, r[1]); rect(im, 6, 9, 14, 9, r[3]); rect(im, 14, 7, 14, 9, r[3]); put(im, 6, 6, r[0])
    for x in (9, 12):
        put(im, x, 7, r[1]); put(im, x, 8, r[3])
    rect(im, 1, 6, 5, 9, b[1]); rect(im, 1, 6, 5, 6, b[0]); rect(im, 1, 6, 1, 9, b[0]); rect(im, 5, 7, 5, 9, b[3]); rect(im, 1, 9, 5, 9, b[2])
    rect(im, 1, 3, 1, 11, w[1]); rect(im, 2, 3, 2, 5, w[2])
    return outline(im)


def bricks():
    """A little brick wall with pale mortar between the bricks."""
    im = new()
    R = [(255, 150, 112), (226, 98, 74), (186, 66, 62), (134, 44, 56), (86, 28, 48)]
    mortar = (206, 194, 214)
    rect(im, 1, 2, 14, 13, mortar)
    for row in range(4):
        y0 = 2 + row * 3
        xs = (1, 8) if row % 2 == 0 else (1 - 3, 5, 12)
        for x0 in xs:
            x1 = min(14, x0 + 5)
            x0c = max(1, x0)
            if x1 - x0c < 2:
                continue
            rect(im, x0c, y0, x1, y0 + 1, R[2])
            rect(im, x0c, y0, x1, y0, R[1]); rect(im, x0c, y0, x0c, y0 + 1, R[0]) if x0 >= 1 else None
            rect(im, x1, y0 + 1, x1, y0 + 1, R[3])
    return outline(im)


def boot():
    """A blue boot with a white cuff."""
    im = new()
    sil = silhouette(lambda d: (d.rectangle((5, 3, 9, 11), fill=255), d.polygon([(5, 10), (14, 10), (14, 14), (5, 14)], fill=255)))
    im.alpha_composite(cel(sil, "blue", 0.5))
    rect(im, 5, 2, 9, 3, RAMPS["bone"][1]); rect(im, 5, 2, 9, 2, WHITE); rect(im, 9, 3, 9, 3, RAMPS["bone"][3])
    for y in (5, 7):
        put(im, 7, y, RAMPS["cyan"][0]); put(im, 8, y, RAMPS["cyan"][1])
    rect(im, 5, 14, 14, 14, RAMPS["blue"][4]); put(im, 13, 11, RAMPS["blue"][0])
    return outline(im)


def house():
    """A little house with a red roof, a wooden door and a lit window."""
    im = new()
    roof = silhouette(lambda d: d.polygon([(8, 1), (15, 8), (1, 8)], fill=255))
    im.alpha_composite(cel(roof, "red", 0.5))
    wall = silhouette(lambda d: d.rectangle((3, 8, 12, 14), fill=255))
    im.alpha_composite(cel(wall, [(255, 240, 214), (244, 214, 168), (222, 178, 124), (168, 120, 84), (110, 76, 60)], 0.4))
    door = silhouette(lambda d: d.rectangle((7, 10, 9, 14), fill=255))
    im.alpha_composite(cel(door, "wood", 0.5))
    rect(im, 4, 10, 5, 11, RAMPS["gold"][1]); put(im, 4, 10, WHITE)
    rect(im, 10, 10, 11, 11, RAMPS["cyan"][1]); put(im, 10, 10, WHITE)
    return outline(im)


ICONS = [bars(4, "green"), bars(3, ([(236, 255, 160), (196, 236, 80), (150, 206, 52), (96, 150, 44), (56, 86, 44)])), bars(2, "orange"), bars(1, "red"), players(),
         outline(pickaxe()), outline(sword()), bed(), bricks(), outline(star()), boot(), house(), outline(coin()), outline(gem())]

if __name__ == "__main__":
    sheet = Image.open(sys.argv[1]).convert("RGBA")
    for i, ic in enumerate(ICONS):
        code = 0x52 + i
        r, c = code >> 4, code & 15
        sheet.paste(Image.new("RGBA", (16, 16)), (c * 16, r * 16))
        sheet.paste(glyph_ready(ic), (c * 16, r * 16))
    sheet.save(sys.argv[1])
    print("sidebar icons: U+F752 to U+%X" % (0xF752 + len(ICONS) - 1))
