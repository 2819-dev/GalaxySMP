# The little UI pictures on the Play screen buttons and the Main Menu tiles ("Voxel Nebula" style, see pixel_kit.py):
#   textures/ui/gsmp_icon_<add|home|move|rename|star|trash|warp>.png   16x16 buttons on the home / warp lists
#   textures/ui/gsmp_live_<daily|event|friends|online>.png             8x8 pictures on the live info tiles
# Usage: python3 draw_small_icons.py [src/textures/ui]
import os, sys
from PIL import Image
from pixel_kit import *
from draw_rank_icons import star
from draw_ui_icons import house

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures", "ui")


def add():
    """A green plus with a bevel."""
    im = new()
    sil = silhouette(lambda d: (d.rectangle((6, 2, 9, 13), fill=255), d.rectangle((2, 6, 13, 9), fill=255)))
    im = cel(sil, "green", 0.5)
    put(im, 7, 4, WHITE)
    return outline(im)


def move():
    """A map pin: a round blue head with a bright spot, ending in a point."""
    im = new()
    tail = silhouette(lambda d: d.polygon([(4, 8), (12, 8), (8, 15)], fill=255))
    im.alpha_composite(cel(tail, "blue", 0.5))
    sphere(im, 8, 6, 5.0, "cyan")
    sphere(im, 8, 6, 2.0, [WHITE, WHITE, (232, 244, 255), (190, 214, 255), (140, 170, 240)])
    return outline(im)


def rename():
    """A pencil lying at an angle: pink eraser, steel band, gold body, wooden tip."""
    im = new()
    for t in range(10):
        x, y = 3 + t, 12 - t
        col = RAMPS["gold"]
        put(im, x, y, col[1]); put(im, x + 1, y, col[2]); put(im, x, y - 1, col[0] if t > 1 else col[1]); put(im, x + 1, y + 1, col[3])
    for x, y, c in ((12, 3, 1), (13, 2, 1), (12, 2, 0), (13, 3, 2), (14, 3, 2), (13, 1, 0)):
        put(im, x, y, RAMPS["pink"][c])
    for x, y in ((11, 4), (12, 4), (10, 5), (11, 5)):
        put(im, x, y, RAMPS["steel"][1] if (x + y) % 2 else RAMPS["steel"][2])
    for x, y, c in ((2, 13, RAMPS["wood"][1]), (3, 13, RAMPS["wood"][2]), (2, 14, RAMPS["wood"][3]), (3, 12, RAMPS["wood"][1]), (1, 14, NAVY_2)):
        put(im, x, y, c)
    return outline(im)


def trash():
    """A bin: lid with a handle, ridged body, red like the 'delete' buttons."""
    im = new()
    R = RAMPS["red"]
    rect(im, 6, 1, 9, 2, R[2]); put(im, 6, 1, R[1])
    rect(im, 2, 3, 13, 4, R[1]); rect(im, 2, 3, 13, 3, R[0]); rect(im, 12, 4, 13, 4, R[2])
    body = silhouette(lambda d: d.polygon([(3, 5), (12, 5), (11, 14), (4, 14)], fill=255))
    im.alpha_composite(cel(body, "red", 0.5))
    for x in (6, 9):
        rect(im, x, 7, x, 12, R[4]); put(im, x + 1, 7, R[3])
    return outline(im)


def warp():
    """A swirling portal ring: violet rim, glowing cyan middle with a white core."""
    im = new()
    sphere(im, 8, 8, 6.8, "violet")
    for y in range(16):
        for x in range(16):
            d = ((x + 0.5 - 8) ** 2 + (y + 0.5 - 8) ** 2) ** 0.5
            if d < 4.0:
                t = d / 4.0
                put(im, x, y, WHITE if d < 1.3 else RAMPS["cyan"][0] if t < 0.5 else RAMPS["cyan"][1] if t < 0.8 else RAMPS["cyan"][2])
    for x, y in ((3, 4), (12, 11), (12, 3)):
        put(im, x, y, RAMPS["pink"][1])
    return outline(im)


# ---- 8x8 pictures for the live tiles: drawn with the same ramps, with a 1px outline inside the 8x8 ----
def live_online():
    im = new(8)
    sphere(im, 4, 4, 2.9, "green")
    put(im, 3, 3, WHITE)
    return outline(im)


def live_daily():
    """A gift: pink box, gold ribbon and bow."""
    im = new(8)
    rect(im, 1, 3, 6, 6, RAMPS["pink"][2]); rect(im, 1, 3, 6, 3, RAMPS["pink"][1]); rect(im, 1, 6, 6, 6, RAMPS["pink"][3]); put(im, 1, 3, RAMPS["pink"][0])
    rect(im, 3, 3, 4, 6, RAMPS["gold"][1]); put(im, 4, 6, RAMPS["gold"][3])
    put(im, 2, 2, RAMPS["gold"][1]); put(im, 3, 1, RAMPS["gold"][0]); put(im, 4, 1, RAMPS["gold"][1]); put(im, 5, 2, RAMPS["gold"][2])
    return outline(im)


def live_event():
    """A calendar page: blue header with two rings, white page with a gold day marker."""
    im = new(8)
    rect(im, 1, 2, 6, 6, RAMPS["bone"][1]); rect(im, 1, 2, 6, 3, RAMPS["blue"][2]); rect(im, 1, 2, 6, 2, RAMPS["blue"][1]); rect(im, 6, 3, 6, 6, RAMPS["bone"][3]); rect(im, 1, 6, 6, 6, RAMPS["bone"][3])
    put(im, 2, 1, RAMPS["steel"][1]); put(im, 5, 1, RAMPS["steel"][1])
    rect(im, 3, 4, 4, 5, RAMPS["gold"][1]); put(im, 4, 5, RAMPS["gold"][3]); put(im, 3, 4, RAMPS["gold"][0])
    return outline(im)


def live_friends():
    """Two little friends: a green one and a cyan one."""
    im = new(8)
    sphere(im, 2.8, 2.6, 1.5, "green"); rect(im, 1, 4, 4, 6, RAMPS["green"][2]); rect(im, 1, 4, 4, 4, RAMPS["green"][1]); rect(im, 4, 5, 4, 6, RAMPS["green"][3])
    sphere(im, 5.6, 2.2, 1.4, "cyan"); rect(im, 4, 3, 7, 6, RAMPS["cyan"][2]); rect(im, 5, 3, 7, 3, RAMPS["cyan"][1]); rect(im, 7, 4, 7, 6, RAMPS["cyan"][3])
    return outline(im)


ICONS = {"gsmp_icon_add": add(), "gsmp_icon_home": house(), "gsmp_icon_move": move(), "gsmp_icon_rename": rename(), "gsmp_icon_star": outline(star()),
         "gsmp_icon_trash": trash(), "gsmp_icon_warp": warp(),
         "gsmp_live_daily": live_daily(), "gsmp_live_event": live_event(), "gsmp_live_friends": live_friends(), "gsmp_live_online": live_online()}

if __name__ == "__main__":
    for name, im in ICONS.items():
        im.save(os.path.join(OUT, name + ".png"))
    print("drew", ", ".join(ICONS))
