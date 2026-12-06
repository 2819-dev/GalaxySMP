# The ten preset activity pictures (64x64) shown on the Play > Servers screen and in the activity picker:
#   textures/ui/gsmp_act_<survival|pvp|bedwars|build|event|parkour|plots|shop|pets|adventure>.png
# "Voxel Nebula" style (see pixel_kit.py): a bevelled space-glass tile in the activity's colour, a stepped glow behind a
# big 3x pixel icon, a few stars, and a navy outline with a bright top-left rim.
# Usage: python3 draw_activities.py [src/textures/ui] [--web]
#   --web also copies the pictures to ../public/img/activities (the website shows the same pictures)
import os, random, shutil, sys
from PIL import Image
from pixel_kit import *
from draw_rank_icons import pickaxe, sword, star, coin, paw
from draw_ui_icons import bed, bricks, boot, house

HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith("--")]
OUT = args[0] if args else os.path.join(HERE, "src", "textures", "ui")
WEB = os.path.join(HERE, "..", "public", "img", "activities")


def treasure_map():
    """A rolled parchment map: a green island, blue sea, a dotted red path and an X."""
    im = new()
    paper = [(255, 248, 224), (246, 224, 172), (214, 176, 118), (160, 118, 84), (104, 74, 62)]
    rect(im, 3, 3, 12, 12, paper[1])
    rect(im, 3, 3, 12, 3, paper[0]); rect(im, 3, 3, 3, 12, paper[0]); rect(im, 12, 4, 12, 12, paper[2]); rect(im, 4, 12, 12, 12, paper[2])
    for x0, shade in ((1, False), (13, True)):                                   # the two rolls
        rect(im, x0, 2, x0 + 1, 13, paper[2] if shade else paper[1]); rect(im, x0, 2, x0, 13, paper[3] if shade else paper[0]); rect(im, x0 + 1, 2, x0 + 1, 13, paper[3])
    for x, y in ((4, 9), (5, 10), (6, 10), (4, 10)):                             # sea
        put(im, x, y, RAMPS["blue"][1])
    for x, y in ((6, 5), (7, 5), (6, 6), (7, 6), (8, 6), (5, 6), (7, 7)):        # island
        put(im, x, y, RAMPS["green"][2])
    put(im, 6, 5, RAMPS["green"][1])
    for x, y in ((8, 8), (9, 8), (10, 7)):                                       # the path
        put(im, x, y, RAMPS["red"][1] if x % 2 == 0 else (0, 0, 0, 0))
    for x, y in ((10, 9), (12, 9), (11, 10), (10, 11), (12, 11)):                # the X
        pass
    for x, y in ((9, 9), (11, 9), (10, 10), (9, 11), (11, 11)):
        put(im, x, y, RAMPS["red"][2])
    return outline(im)


ACTIVITIES = {   # key: (picture, colour at the top, colour at the bottom)
    "survival": (outline(pickaxe()), (74, 200, 116), (22, 104, 86)),
    "pvp": (outline(sword()), (244, 88, 104), (124, 28, 72)),
    "bedwars": (bed(), (255, 166, 74), (176, 70, 54)),
    "build": (bricks(), (78, 176, 255), (36, 82, 200)),
    "event": (outline(star()), (182, 116, 255), (88, 44, 186)),
    "parkour": (boot(), (86, 232, 242), (28, 130, 186)),
    "plots": (house(), (150, 220, 86), (52, 142, 72)),
    "shop": (outline(coin()), (255, 218, 86), (206, 128, 42)),
    "pets": (outline(paw()), (255, 148, 212), (176, 58, 148)),
    "adventure": (treasure_map(), (76, 214, 186), (28, 120, 128)),
}


def tile(icon, top, bottom, seed):
    im = Image.new("RGBA", (64, 64))
    bottom = lerp(bottom, NAVY_1, 0.35)
    for y in range(64):                                                           # the colour, fading towards deep space at the bottom
        for x in range(64):
            im.putpixel((x, y), lerp(lerp(top, bottom, y / 63), lerp(top, bottom, min(1, y / 63 + 0.25)), x / 63) + (255,))
    r = random.Random(seed)
    for _ in range(16):                                                           # stars
        x, y = r.randrange(3, 61), r.randrange(3, 61)
        im.putpixel((x, y), lerp(top, WHITE, r.choice((0.5, 0.7, 0.9))) + (255,))
    for x, y in ((9, 10), (53, 49), (51, 14)):                                    # twinkles
        sparkle(im, x, y, WHITE)
    for k, a in ((29, 38), (24, 28), (19, 20)):                                   # a stepped glow behind the icon
        for y in range(64):
            for x in range(64):
                if (x - 32) ** 2 + (y - 30) ** 2 <= k * k:
                    im.putpixel((x, y), mix(im.getpixel((x, y)), lerp(top, WHITE, 0.6), a / 255))
    big = icon.resize((48, 48), Image.NEAREST)
    shadow = Image.new("RGBA", big.size, (0, 0, 0, 0))
    shadow.putalpha(big.getchannel("A").point(lambda v: 110 if v else 0))
    shadow = Image.composite(Image.new("RGBA", big.size, rgba(NAVY_0)), shadow, shadow.getchannel("A"))
    shadow.putalpha(big.getchannel("A").point(lambda v: 120 if v else 0))
    im.alpha_composite(shadow, (11, 11)); im.alpha_composite(big, (8, 8))
    # the frame: navy outline with cut corners, bright top-left rim, shaded bottom-right edge
    px = im.load()
    for i in range(64):
        for ring, (hi, lo) in enumerate(((None, None), (0.55, 0.45), (0.18, 0.3))):
            for (x, y, lit) in ((i, ring, True), (ring, i, True), (i, 63 - ring, False), (63 - ring, i, False)):
                if ring == 0:
                    px[x, y] = rgba(NAVY_0)
                else:
                    px[x, y] = mix(px[x, y], WHITE, hi) if lit else mix(px[x, y], NAVY_0, lo)
    for x, y in ((0, 0), (1, 0), (0, 1), (63, 0), (62, 0), (63, 1), (0, 63), (1, 63), (0, 62), (63, 63), (62, 63), (63, 62)):
        px[x, y] = (0, 0, 0, 0)
    for x, y in ((2, 1), (1, 2), (61, 1), (62, 2), (1, 61), (2, 62), (62, 61), (61, 62)):
        px[x, y] = rgba(NAVY_0)
    return im


if __name__ == "__main__":
    for i, (key, (icon, top, bottom)) in enumerate(ACTIVITIES.items()):
        im = tile(icon, top, bottom, 40 + i)
        im.save(os.path.join(OUT, f"gsmp_act_{key}.png"))
        if "--web" in sys.argv:
            os.makedirs(WEB, exist_ok=True)
            shutil.copy(os.path.join(OUT, f"gsmp_act_{key}.png"), os.path.join(WEB, f"{key}.png"))
    print("drew", len(ACTIVITIES), "activity pictures")
