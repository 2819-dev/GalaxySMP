#!/usr/bin/env python3
"""Draws the pictures for bve.galaxymc.us from the pack's own textures: python3 make_site_art.py  (writes ../public/img/bve/)"""
import io, math, random, sys, zipfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0, str(Path(__file__).parent))
import build_bve as B

OUT = Path(__file__).resolve().parent.parent / "public" / "img" / "bve"
OUT.mkdir(parents=True, exist_ok=True)
T = B.textures()
def tex(name): return Image.open(io.BytesIO(T[name])).convert("RGBA")
def tint(im, rgb):
    r, g, b, a = im.split()
    return Image.merge("RGBA", [r.point(lambda v: v * rgb[0] // 255), g.point(lambda v: v * rgb[1] // 255), b.point(lambda v: v * rgb[2] // 255), a])

def hero(w=1600, h=900):
    img = Image.new("RGBA", (w, h)); d = ImageDraw.Draw(img)
    for y in range(h):
        k = y / h; d.line([(0, y), (w, y)], fill=(int(120 + 110 * k), int(196 + 44 * k), 255, 255))
    sun = B.sun_img(32).resize((260, 260), Image.LANCZOS); img.alpha_composite(sun, (1180, 70))
    cl = Image.new("RGBA", (w, h), (0, 0, 0, 0)); cd = ImageDraw.Draw(cl)
    for cx, cy, sc in ((220, 150, 1.0), (640, 90, .7), (900, 230, 1.2), (1380, 200, .9), (1500, 80, .6)):
        for dx, dy, r in ((-70, 10, 55), (-20, -14, 70), (50, 0, 62), (100, 18, 44)):
            cd.rounded_rectangle([cx + (dx - r) * sc, cy + (dy - r * .5) * sc, cx + (dx + r) * sc, cy + (dy + r * .5) * sc], 8, fill=(255, 255, 255, 245))
    img.alpha_composite(cl)
    # soft rolling hills made of the pack's own grass and dirt
    g, dirt = tint(tex("textures/blocks/grass_top.png"), (150, 235, 120)), tex("textures/blocks/dirt.png")
    cell = 64
    prof = [int(h * 0.74 + 60 * math.sin(x / 260) + 40 * math.sin(x / 90 + 1)) for x in range(w)]
    for cx in range(0, w, cell):
        top = prof[min(w - 1, cx + cell // 2)] // cell * cell
        for cy in range(top, h, cell):
            img.alpha_composite((g if cy == top else dirt).resize((cell, cell), Image.NEAREST), (cx, cy))
    # rounded trees
    leaf, log = tint(tex("textures/blocks/leaves_oak.png"), (130, 225, 130)), tex("textures/blocks/log_oak.png")
    for tx in (90, 330, 1250, 1480):
        base = prof[tx] // cell * cell
        for i in range(2): img.alpha_composite(log.resize((cell, cell), Image.NEAREST), (tx, base - cell * (i + 1)))
        for dx, dy in ((-1, -3), (0, -3), (1, -3), (-1, -4), (0, -4), (1, -4), (0, -5)): img.alpha_composite(leaf.resize((cell, cell), Image.NEAREST), (tx + dx * cell, base + dy * cell))
    # a stream through the hills and a few flowers, from the pack's own water and plant textures
    wtr = tex("textures/blocks/water_still.png").crop((0, 0, 16, 16)); wb = Image.new("RGBA", (16, 16), (46, 155, 255, 255)); wb.alpha_composite(wtr); wb = wb.resize((cell, cell), Image.NEAREST)
    for cx in range(700, 940, cell):
        top = prof[min(w - 1, cx + cell // 2)] // cell * cell
        img.alpha_composite(wb, (cx, top))
    for fx, name in ((470, "flower_rose"), (560, "flower_dandelion"), (1130, "flower_allium"), (1200, "flower_oxeye_daisy"), (40, "flower_cornflower")):
        base = prof[min(w - 1, fx + 32)] // cell * cell
        img.alpha_composite(tex(f"textures/blocks/{name}.png").resize((cell, cell), Image.NEAREST), (fx, base - cell))
    img.convert("RGB").save(OUT / "hero.jpg", quality=90)
    img.convert("RGB").resize((1200, 675), Image.LANCZOS).save(OUT / "og.jpg", quality=86)

def strip(names, path, cols, cell=96, pad=14, rounded=True, bg=(255, 255, 255, 0), tinted=()):
    rows = (len(names) + cols - 1) // cols
    W, H = cols * (cell + pad) + pad, rows * (cell + pad) + pad
    img = Image.new("RGBA", (W, H), bg)
    for i, n in enumerate(names):
        im = tex(n)
        if any(k in n for k in tinted): im = tint(im, (150, 235, 120))
        im = im.resize((cell, cell), Image.NEAREST)
        if rounded:
            m = B.rounded((cell, cell), 18, (255, 255, 255, 255)).getchannel("A"); a = ImageChops_mul(im.getchannel("A"), m); im.putalpha(a)
        x, y = pad + (i % cols) * (cell + pad), pad + (i // cols) * (cell + pad)
        sh = Image.new("RGBA", (cell, cell), (0, 0, 0, 0)); sh.putalpha(im.getchannel("A").point(lambda v: v // 5))
        img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(6)), (x, y + 6)); img.alpha_composite(im, (x, y))
    img.save(path)

def ImageChops_mul(a, b):
    from PIL import ImageChops
    return ImageChops.multiply(a, b)

def mob_heads():
    """front of each mob's head, cropped from its skin, as a row of rounded tiles"""
    heads = [("textures/entity/pig/pig.png", (8, 8, 16, 16)), ("textures/entity/creeper/creeper.png", (8, 8, 16, 16)), ("textures/entity/zombie/zombie.png", (8, 8, 16, 16)),
             ("textures/entity/skeleton/skeleton.png", (8, 8, 16, 16)), ("textures/entity/cow/cow.png", (6, 6, 14, 14)), ("textures/entity/spider/spider.png", (40, 12, 48, 20)),
             ("textures/entity/fox/fox.png", (7, 11, 15, 17)), ("textures/entity/rabbit/gold.png", (37, 5, 42, 9))]
    cell, pad = 120, 16
    img = Image.new("RGBA", (len(heads) * (cell + pad) + pad, cell + 2 * pad), (0, 0, 0, 0))
    for i, (n, box) in enumerate(heads):
        im = tex(n).crop(box).resize((cell, cell), Image.NEAREST)
        m = B.rounded((cell, cell), 24, (255, 255, 255, 255)).getchannel("A"); im.putalpha(ImageChops_mul(im.getchannel("A"), m))
        img.alpha_composite(im, (pad + i * (cell + pad), pad))
    img.save(OUT / "mobs.png")

hero()
strip(["textures/blocks/grass_side.png", "textures/blocks/stone.png", "textures/blocks/planks_oak.png", "textures/blocks/sand.png", "textures/blocks/diamond_ore.png", "textures/blocks/glass.png",
       "textures/blocks/brick.png", "textures/blocks/glowstone.png", "textures/blocks/wool_colored_pink.png", "textures/blocks/concrete_light_blue.png", "textures/blocks/crafting_table_side.png", "textures/blocks/sea_lantern.png"],
      OUT / "blocks.png", 6)
strip(["textures/items/diamond_sword.png", "textures/items/gold_pickaxe.png", "textures/items/apple_golden.png", "textures/items/diamond.png", "textures/items/emerald.png", "textures/items/bow_standby.png"],
      OUT / "items.png", 6, cell=88)
mob_heads()
print("art written to", OUT)
