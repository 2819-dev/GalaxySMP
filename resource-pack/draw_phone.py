# The Phone item (galaxysmp:phone): a 16 x 16 item picture in vanilla Minecraft style (one texel per pixel).
# A dark phone with a blue GalaxySMP screen showing app tiles. Needs Pillow. Safe to run again.
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "src", "textures", "items", "galaxysmp_phone.png")

EDGE = (14, 16, 30, 255)
BODY = (34, 38, 64, 255)
BODY_LIGHT = (58, 64, 102, 255)
SCREEN_TOP = (53, 103, 242)
SCREEN_LOW = (24, 58, 170)
TILES = [(240, 86, 111), (16, 185, 129), (245, 158, 11), (14, 165, 233), (139, 92, 246), (236, 72, 153)]


def main():
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = img.load()
    x0, x1, y0, y1 = 4, 11, 1, 14
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            corner = (x in (x0, x1)) and (y in (y0, y1))
            if corner:
                continue
            edge = x in (x0, x1) or y in (y0, y1)
            px[x, y] = EDGE if edge else BODY
    px[x0 + 1, y0 + 1] = BODY_LIGHT   # a shine on the top-left corner
    # the screen
    for y in range(3, 12):
        k = (y - 3) / 8
        c = tuple(round(SCREEN_TOP[i] + (SCREEN_LOW[i] - SCREEN_TOP[i]) * k) for i in range(3)) + (255,)
        for x in range(5, 11):
            px[x, y] = c
    # app tiles: two columns of three
    for i, c in enumerate(TILES):
        x, y = 6 + (i % 2) * 3, 5 + (i // 2) * 2
        px[x, y] = c + (255,)
    px[7, 4] = px[8, 4] = (233, 235, 248, 255)   # the clock line
    px[7, 2] = px[8, 2] = (70, 76, 116, 255)     # the speaker
    px[7, 13] = px[8, 13] = BODY_LIGHT           # the home bar
    img.save(OUT)
    print("phone item written")


if __name__ == "__main__":
    main()
