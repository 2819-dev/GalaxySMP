# The operator tools and the menu item, in the "Voxel Nebula" style (see pixel_kit.py):
#   textures/items/galaxysmp_border_axe.png   16x16  the Border Axe: a cyan-blue axe head, wooden handle, glowing gem
#   textures/items/galaxysmp_portal_axe.png   16x16  the Portal Axe: the same axe with a violet-pink head
#   textures/items/galaxysmp_menu.png         16x16  the server-menu item: a glowing orb with a star
#   textures/particle/galaxysmp_border.png    32x32  one square of the world-border wall (a see-through striped panel)
# (The pet items - chips and the dumpling treat - belong to the mobs and are not touched here.)
# Usage: python3 draw_items.py [src/textures]
import math, os, sys
from PIL import ImageDraw
from pixel_kit import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures")


AXE_HEAD = [                      # the axe head, drawn without its outline: h rim light, l light, m base, s shade, g gem
    "........hhhh....",
    ".......hhllll...",
    "......hhllmmmm..",
    "......hllmmmmms.",
    "......hlmmmmmmss",
    ".....hhlmmmmmmss",
    ".....hllmmmmmss.",
    ".....hlmgmmsss..",
    "......hmmmss....",
    ".......ss.......",
]


def axe(head, gem):
    """A tilted axe: a thin wooden handle from the bottom-left, the head at the top-right, a glowing gem in the head.
    `head` and `gem` are ramp names from pixel_kit.RAMPS."""
    im = new()
    wood = RAMPS["wood"]
    for i in range(6):                                            # the handle: one pixel steps, lit on the upper-left
        put(im, 2 + i, 13 - i, wood[1] if i % 2 else wood[2])
        put(im, 3 + i, 13 - i, wood[3])                           # a darker underside so the handle has some body
    put(im, 1, 14, RAMPS[gem][1]); put(im, 2, 14, RAMPS[gem][3]); put(im, 1, 13, RAMPS[gem][0])   # the pommel gem
    palette = {k: v for k, v in zip("hlmsd", RAMPS[head])}
    palette["g"] = RAMPS[gem][1]
    blade = grid(AXE_HEAD, palette)
    put(blade, 12, 4, RAMPS["steel"][0]); put(blade, 13, 5, RAMPS["steel"][0]); put(blade, 14, 6, RAMPS["steel"][1])   # the sharp edge
    im.alpha_composite(blade)
    return outline(im, NAVY_0, 0.55)


def menu_item():
    """A glowing orb of night sky with a bright four-point star in its heart: the server menu."""
    im = new()
    sphere(im, 8, 8, 6.6, [(222, 204, 255), (158, 118, 255), (98, 66, 214), (58, 38, 150), (30, 20, 92)])
    for y in range(16):                                           # a pink-to-cyan swirl band across the middle
        for x in range(16):
            p = im.getpixel((x, y))
            if p[3] and abs((x - 8) * 0.6 + (y - 8) * 0.8 - 0.5) < 1.2 and p[0] < 200:
                put(im, x, y, lerp(p[:3], PINK if x + y > 15 else CYAN, 0.45))
    for d in range(-3, 4):                                        # the star: a plus with a white core
        c = WHITE if abs(d) < 2 else lerp(CYAN, WHITE, 0.4)
        if d:
            put(im, 8 + d, 7, c)
            put(im, 7, 8 + d, c)
    rect(im, 7, 7, 8, 8, WHITE)
    put(im, 5, 5, RAMPS["cyan"][1]); put(im, 10, 10, RAMPS["pink"][1])
    return outline(im, NAVY_0, 0.55)


def border_particle():
    """One square of the border wall: slanting stripes that fade cyan -> blue, a bright frame and corner studs.
    Same size, and it is still see-through, as before (the game fades it in and out with the particle's colour)."""
    im = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    for y in range(32):
        for x in range(32):
            stripe = ((x + y) // 4) % 2
            c = lerp(brand(0.04 + 0.30 * y / 31), WHITE, 0.10 if stripe else 0.0)
            im.putpixel((x, y), rgba(c, 120 if stripe else 168))
    for i in range(32):
        for k, (a, w) in enumerate(((255, 0), (190, 1))):         # a two-pixel frame: bright outside, softer inside
            for x, y in ((i, w), (i, 31 - w), (w, i), (31 - w, i)):
                c = WHITE if k == 0 else CYAN
                im.putpixel((x, y), rgba(lerp(c, brand(0.5), 0.15 * (x + y) / 62), a))
    for cx, cy in ((0, 0), (30, 0), (0, 30), (30, 30)):           # corner studs
        for dx in range(2):
            for dy in range(2):
                im.putpixel((cx + dx, cy + dy), rgba(PINK if dx == dy == 0 else VIOLET if dx + dy == 1 else WHITE))
    return im


if __name__ == "__main__":
    os.makedirs(os.path.join(OUT, "items"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "particle"), exist_ok=True)
    axe("cyan", "pink").save(os.path.join(OUT, "items", "galaxysmp_border_axe.png"))
    axe("violet", "cyan").save(os.path.join(OUT, "items", "galaxysmp_portal_axe.png"))
    menu_item().save(os.path.join(OUT, "items", "galaxysmp_menu.png"))
    border_particle().save(os.path.join(OUT, "particle", "galaxysmp_border.png"))
    print("items and particle drawn")
