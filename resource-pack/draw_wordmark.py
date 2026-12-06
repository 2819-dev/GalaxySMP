# Re-colours the GalaxySMP pixel wordmark in the "Voxel Nebula" style (see pixel_kit.py), keeping the letter shapes and
# the little creeper faces exactly as they are. The shapes come from logo_shape.png (the original wordmark).
#   - the letter faces: the brand gradient runs left to right (cyan -> blue -> violet), lighter at the top, with a bright
#     1-3px rim on the top-left edges and a darker shade line on the bottom-right edges
#   - the dark parts (the letters' thick bottom edge and the creeper faces): deep indigo in the colour of the letter above,
#     lit along the top edge so every dark shape looks carved into the block
#   - the outline: deepest navy; a few tiny stars twinkle in the dark parts
# Usage: python3 draw_wordmark.py [src/textures/ui/galaxysmp_logo.png]
# Then run draw_hud_logo.py and draw_logo.py (the small HUD copy and the font-sheet copy are made from this one).
import os, random, sys
import numpy as np
from PIL import Image
from pixel_kit import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures", "ui", "galaxysmp_logo.png")
src = np.array(Image.open(os.path.join(HERE, "logo_shape.png")).convert("RGBA")).astype(int)
H, W = src.shape[:2]
alpha = src[..., 3]
lum = src[..., 0] * 0.3 + src[..., 1] * 0.59 + src[..., 2] * 0.11
sat = src[..., :3].max(-1) - src[..., :3].min(-1)
solid = alpha > 200
FACE = solid & (sat > 60)                       # the bright letter faces
DARK = solid & (sat <= 60) & (lum >= 18)         # the thick bottom edges and the creeper faces
LINE = (alpha > 0) & ~FACE & ~DARK              # the black outline (and its soft edge)


def run_lengths(mask):
    """For every pixel of `mask`: how many mask pixels in a row lie above / left / below / right of it (0 = on the edge)."""
    out = {}
    for name, (dy, dx) in {"up": (-1, 0), "left": (0, -1), "down": (1, 0), "right": (0, 1)}.items():
        run = np.zeros(mask.shape, int)
        ys = range(H) if dy <= 0 else range(H - 1, -1, -1)
        xs = range(W) if dx <= 0 else range(W - 1, -1, -1)
        if dx == 0:
            for y in ys:
                prev = run[y + dy] if 0 <= y + dy < H else np.full(W, -1)
                run[y] = np.where(mask[y], np.where(prev >= 0, prev + 1, 0), -1)
                run[y] = np.where(mask[y] & (prev < 0), 0, run[y])
        else:
            for x in xs:
                prev = run[:, x + dx] if 0 <= x + dx < W else np.full(H, -1)
                run[:, x] = np.where(mask[:, x], np.where(prev >= 0, prev + 1, 0), -1)
                run[:, x] = np.where(mask[:, x] & (prev < 0), 0, run[:, x])
        out[name] = run
    return out


face_run, dark_run = run_lengths(FACE), run_lengths(DARK)
top_of_face = np.argwhere(FACE).min(0)[0]
bottom_of_face = np.argwhere(FACE).max(0)[0]
img = np.zeros((H, W, 4), np.uint8)
rng = random.Random(8)
for y in range(H):
    for x in range(W):
        a = alpha[y, x]
        if a == 0:
            continue
        u = min(1.0, max(0.0, 0.04 + 0.92 * x / (W - 1)))
        base = brand(u)
        if FACE[y, x]:
            vy = min(1.0, max(0.0, (y - top_of_face) / (bottom_of_face - top_of_face)))
            c = lerp(lerp(base, WHITE, 0.12 * (1 - vy)), NAVY_2, 0.16 * vy)       # lighter at the top, a little deeper at the bottom
            up, left, down, right = (face_run[k][y, x] for k in ("up", "left", "down", "right"))
            edge = min(up, left)
            if edge <= 2 and not (min(down, right) <= 1):                         # the rim light on the top-left edge
                c = lerp(c, WHITE, (0.62, 0.38, 0.18)[edge])
            elif min(down, right) <= 1:                                           # the shade line on the bottom-right edge
                c = lerp(c, NAVY_2, (0.45, 0.22)[min(down, right)])
        elif DARK[y, x]:
            up, left = dark_run["up"][y, x], dark_run["left"][y, x]
            deep = lerp(lerp(base, NAVY_1, 0.62), NAVY_0, min(1.0, up / 16) * 0.75)    # deep indigo, deeper the lower it goes
            c = lerp(deep, lerp(base, WHITE, 0.15), 0.55) if up <= 1 else deep           # lit along the top edge
            if left == 0:
                c = lerp(c, lerp(base, NAVY_1, 0.3), 0.5)
            if rng.random() < 0.0016 and up > 3:                                          # a tiny star
                c = lerp(base, WHITE, 0.7)
        else:
            c = NAVY_0
        img[y, x] = (*c, a)
Image.fromarray(img, "RGBA").save(OUT)
print("wordmark drawn:", OUT, f"{W}x{H}")
