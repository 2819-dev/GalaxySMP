#!/usr/bin/env python3
"""Builds BVE.mcaddon (resource pack + behavior pack) for Brighter Visuals Experience.
    python3 build_bve.py [--out dist] [--version 1 0 0]
Textures are drawn here (bright, soft, smooth); no vanilla art is copied."""
import argparse, json, math, random, uuid, zipfile
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
NS = uuid.UUID("0b7e6d2a-4c91-4f58-8a3d-6e1f9c2b7d41")
uid = lambda k: str(uuid.uuid5(NS, "bve/" + k))
rnd = random.Random(7)

def png(img):
    b = BytesIO(); img.save(b, "PNG"); return b.getvalue()

def emboss(im, k=14):
    """crisp pixel-art lighting: a pixel lighter than its upper-left neighbour gets a highlight, darker gets a shadow"""
    src = im.convert("RGBA"); out = src.copy(); a, o = src.load(), out.load(); W, H = src.size
    lum = lambda c: c[0] * .3 + c[1] * .59 + c[2] * .11
    for y in range(H):
        for x in range(W):
            c = a[x, y]
            if c[3] < 128: continue
            n = a[(x - 1) % W, (y - 1) % H]
            if n[3] < 128: continue
            d = lum(c) - lum(n)
            if abs(d) > 6:
                f = k if d > 0 else -k
                o[x, y] = tuple(max(0, min(255, v + f)) for v in c[:3]) + (c[3],)
    return out

def tex(base, jitter=10, size=16, pattern=None):
    im = Image.new("RGBA", (size, size), base + (255,))
    px = im.load()
    for x in range(size):
        for y in range(size):
            j = rnd.randint(-jitter, jitter)
            c = tuple(max(0, min(255, v + j)) for v in base)
            px[x, y] = c + (255,)
    if pattern: pattern(ImageDraw.Draw(im), size)
    return emboss(im)

def rounded(size, r, fill, outline=None, scale=8, width=1):
    w, h = size
    big = Image.new("RGBA", (w * scale, h * scale), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    d.rounded_rectangle([0, 0, w * scale - 1, h * scale - 1], r * scale, fill=fill, outline=outline, width=scale * width if outline else 0)
    return big.resize((w, h), Image.LANCZOS)

VANILLA = None   # folder holding Mojang's resource_pack/textures (see --vanilla); None = use the pack's own drawn art

def vibrant_vanilla(root, color=1.2, contrast=1.1):
    """Minecraft's own textures, unchanged in shape and pattern, with natural, slightly enriched colour and depth: realistic, not cartoonish."""
    from PIL import ImageEnhance
    root = Path(root); out = {}
    folders = ["blocks", "items", "entity", "models/armor", "environment", "colormap", "painting", "particle"]
    skip = ("destroy_stage", "weather", "end_", "steve", "alex", "persona", "_mers", "_normal", "_heightmap", "_bump")
    for f in folders:
        for fp in sorted((root / f).rglob("*.png")):
            if any(x in fp.name for x in skip): continue
            im = Image.open(fp).convert("RGBA"); a = im.getchannel("A")
            c = color + (0.2 if f == "colormap" else 0)
            rgb = ImageEnhance.Contrast(ImageEnhance.Color(im.convert("RGB")).enhance(c)).enhance(contrast); rgb.putalpha(a)
            out["textures/" + str(fp.relative_to(root)).replace("\\", "/")] = png(rgb)
    return out

def textures():
    t = {}
    t.update(block_textures())
    t.update(utility_blocks())
    t.update(more_blocks())
    t.update(plant_textures())
    t.update(item_textures())
    t.update(mob_textures())
    t.update(more_mobs())
    t.update(villagers_and_animals())
    t.update(extra_creatures())
    t.update(rest_of_mobs())
    t.update(armor_textures())
    # richer colour: boost saturation and contrast on every drawn texture except those the game tints itself
    from PIL import ImageEnhance
    skip = ("grass_top", "leaves_", "tallgrass", "fern", "double_plant", "vine", "water_", "colormap", "environment", "/ui/", "bve_help")
    for k in list(t):
        if not k.endswith(".png") or any(x in k for x in skip) or not (k.startswith("textures/blocks/") or k.startswith("textures/items/") or k.startswith("textures/entity/") or k.startswith("textures/models/")): continue
        im = Image.open(BytesIO(t[k])).convert("RGBA"); a = im.getchannel("A"); rgb = ImageEnhance.Contrast(ImageEnhance.Color(im.convert("RGB")).enhance(1.65 if k.startswith(("textures/entity/", "textures/models/")) else 1.35)).enhance(1.12)
        rgb.putalpha(a); t[k] = png(rgb)
    # colour maps: bright minty grass and leaves, one gradient each
    for name, a, b in (("grass", (150, 224, 64), (96, 200, 84)), ("foliage", (116, 208, 60), (64, 184, 84))):
        im = Image.new("RGBA", (256, 256))
        d = ImageDraw.Draw(im)
        for y in range(256):
            d.line([(0, y), (255, y)], fill=tuple(int(a[i] + (b[i] - a[i]) * y / 255) for i in range(3)) + (255,))
        t[f"textures/colormap/{name}.png"] = png(im)
    # Help item: rounded blue tile with a white question mark
    s = 64
    im = rounded((s, s), 14, (88, 190, 255, 255), (255, 255, 255, 255))
    d = ImageDraw.Draw(im)
    try: f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 46)
    except OSError: f = ImageFont.load_default()
    d.text((s / 2, s / 2 + 2), "?", font=f, fill="white", anchor="mm")
    t["textures/items/bve_help.png"] = png(im)
    # rounded hotbar: 9 slots and the highlight
    for i in range(9):
        t[f"textures/ui/hotbar_{i}.png"] = png(rounded((20, 22), 6, (255, 255, 255, 150), (255, 255, 255, 220), 4))
    t["textures/ui/selected_hotbar_slot.png"] = png(rounded((24, 24), 8, (88, 190, 255, 70), (10, 132, 255, 255), 4, 2))
    t.update(ui_textures())
    t.update(sky_textures())
    if VANILLA:
        keep = ("textures/ui/", "textures/items/bve_help.png", "textures/item_texture.json")
        for k in list(t):
            if k.startswith(("textures/blocks/", "textures/items/", "textures/entity/", "textures/models/", "textures/environment/", "textures/colormap/", "textures/flipbook_textures.json")) and not k.startswith(keep):
                del t[k]
        t.update(vibrant_vanilla(VANILLA))
        t.update(pbr_pass(t))
        t.update(grass_pass())
    return t


def pbr_pass(t):
    """Realism: for every square block texture, derive a normal map (surface relief from the texture's own light/dark detail) and a
    metalness/emissive/roughness map, and tie them together with a texture set. Used by Bedrock's PBR renderers (Vibrant Visuals / RTX)."""
    import numpy as np
    out = {}
    METAL = ("iron_block", "gold_block", "copper_block", "netherite_block", "raw_iron_block", "raw_gold_block", "raw_copper_block",
             "cut_copper", "chiseled_copper", "copper_grate", "iron_bars", "chain", "lantern", "anvil", "cauldron", "hopper", "heavy_core")
    GLOW = ("lava", "glowstone", "sea_lantern", "shroomlight", "magma", "redstone_lamp_on", "lit_", "froglight", "jack_o_lantern",
            "torch", "campfire_fire", "fire_", "crying_obsidian", "end_rod", "beacon", "respawn_anchor_top_on", "ochre", "verdant", "pearlescent")
    SMOOTH = {"glass": 25, "ice": 30, "water": 20, "obsidian": 40, "quartz": 70, "polished": 80, "concrete": 150, "gold_block": 50, "iron_block": 60, "diamond_block": 45, "emerald_block": 50}
    ROUGH = {"leaves": 235, "grass": 230, "dirt": 240, "sand": 225, "gravel": 235, "wool": 245, "log": 215, "planks": 175, "stone": 190, "ore": 160, "bricks": 185, "snow": 120}
    for k, v in list(t.items()):
        if not (k.startswith("textures/blocks/") and k.endswith(".png")): continue
        name = k[len("textures/blocks/"):-4]
        if "/" in name or name.endswith(("_normal", "_mer", "_heightmap")): continue
        im = Image.open(BytesIO(v)).convert("RGBA")
        if im.width != im.height or im.width < 16: continue
        a = np.asarray(im).astype(np.float32); lum = (0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]) / 255.0
        h = lum * (a[..., 3] > 8)
        # wrap-around gradients so tiles stay seamless
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
        strength = 4.0
        n = np.stack([-dx * strength, -dy * strength, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
        nm = np.dstack([(n * 0.5 + 0.5) * 255, np.full(h.shape, 255)]).clip(0, 255).astype(np.uint8)
        metal = 255 if any(m in name for m in METAL) else 0
        glow = any(g in name for g in GLOW)
        rough = 200
        for key, val in {**ROUGH, **SMOOTH}.items():
            if key in name: rough = val
        if metal: rough = min(rough, 70)
        mer = np.zeros(h.shape + (4,), np.uint8); mer[..., 0] = metal
        mer[..., 1] = (np.clip(lum * 1.4, 0, 1) * 255).astype(np.uint8) if glow else 0
        mer[..., 2] = np.clip(rough + (0.5 - h) * 40, 0, 255).astype(np.uint8); mer[..., 3] = 255
        out[f"textures/blocks/{name}_normal.png"] = png(Image.fromarray(nm, "RGBA"))
        out[f"textures/blocks/{name}_mer.png"] = png(Image.fromarray(mer, "RGBA"))
        ts = {"color": name, "metalness_emissive_roughness": f"{name}_mer", "normal": f"{name}_normal"}
        if not any(x in name for x in ("glass", "ice", "water", "leaves", "portal", "bars", "lantern", "torch")) and a[..., 3].min() > 200:
            # height map: darker detail sinks, lighter detail rises (smoothed, contrast-stretched) so surfaces get real depth
            hh = (h - h.min()) / max(h.max() - h.min(), 1e-3); hh = (hh + np.roll(hh, 1, 0) + np.roll(hh, -1, 0) + np.roll(hh, 1, 1) + np.roll(hh, -1, 1)) / 5
            hh = (hh - hh.min()) / max(hh.max() - hh.min(), 1e-3)
            out[f"textures/blocks/{name}_heightmap.png"] = png(Image.fromarray(np.dstack([hh * 255] * 3 + [np.full(h.shape, 255)]).astype(np.uint8), "RGBA"))
            ts["heightmap"] = f"{name}_heightmap"
        out[f"textures/blocks/{name}.texture_set.json"] = json.dumps({"format_version": "1.16.100", "minecraft:texture_set": ts}).encode()
    return out

def grass_pass():
    """Grass top as dense, vivid blades: thin slanted spikes, bright tips, dark roots (grey, so the biome colour tints it), with a strong
    normal map and a height map so Vibrant Visuals / RTX shows the blades standing up. Block geometry itself cannot be changed by a pack."""
    import numpy as np
    rnd = random.Random(7); N = 16
    hgt = np.zeros((N, N)); lum = np.full((N, N), 120.0)
    for _ in range(95):
        x, y = rnd.randrange(N), rnd.randrange(N); ln = rnd.randint(3, 6); lean = rnd.choice((-1, 0, 0, 1))
        for i in range(ln):
            xx, yy = (x + (lean * i) // 3) % N, (y - i) % N; f = i / (ln - 1)
            if hgt[yy, xx] <= f + 0.05:
                hgt[yy, xx] = f + 0.05; lum[yy, xx] = 78 + 160 * f ** 0.8 + rnd.randint(-6, 6)
    for y in range(N):
        for x in range(N):
            if hgt[y, x] == 0: lum[y, x] = 60 + rnd.randint(0, 18)   # shadowed gaps between blades
    col = np.dstack([lum] * 3).clip(0, 255).astype(np.uint8)
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.5; dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 0.5
    n = np.stack([-dx * 5, -dy * 5, np.ones_like(hgt)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    nm = np.dstack([(n * 0.5 + 0.5) * 255, np.full((N, N), 255)]).clip(0, 255).astype(np.uint8)
    mer = np.zeros((N, N, 4), np.uint8); mer[..., 2] = (215 - hgt * 40).astype(np.uint8); mer[..., 3] = 255
    hm = np.dstack([hgt * 255] * 3 + [np.full((N, N), 255)]).clip(0, 255).astype(np.uint8)
    rgba = lambda a: Image.fromarray(np.dstack([a, np.full((N, N), 255, np.uint8)]) if a.shape[-1] == 3 else a, "RGBA")
    return {"textures/blocks/grass_top.png": png(rgba(col)), "textures/blocks/grass_top_normal.png": png(rgba(nm)),
            "textures/blocks/grass_top_mer.png": png(rgba(mer)), "textures/blocks/grass_top_heightmap.png": png(rgba(hm)),
            "textures/blocks/grass_top.texture_set.json": json.dumps({"format_version": "1.16.100", "minecraft:texture_set": {
                "color": "grass_top", "metalness_emissive_roughness": "grass_top_mer", "normal": "grass_top_normal", "heightmap": "grass_top_heightmap"}}).encode()}

# ---- Apple-style UI: soft frosted panels and pill buttons, 9-sliced so any size stays round ----
BLUE, BLUE_HOVER, BLUE_PRESSED = (10, 132, 255, 255), (64, 156, 255, 255), (0, 98, 214, 255)
PANEL = (248, 248, 252, 245)

def nine(name, size, radius, fill, outline=None):
    """a rounded 9-slice texture + its .json (the corner size is the radius plus a little)"""
    corner = radius + 2
    return {f"textures/ui/{name}.png": png(rounded((size, size), radius, fill, outline, 8)),
            f"textures/ui/{name}.json": json.dumps({"nine_slice_size": corner, "base_size": [size, size]}).encode()}

def shadowed(size, radius, fill, outline):
    """a soft drop shadow under a panel (drawn into the texture's lower edge)"""
    big = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sh = rounded((size - 4, size - 4), radius, (0, 0, 0, 60)).filter(ImageFilter.GaussianBlur(1.2))
    big.alpha_composite(sh, (2, 3))
    big.alpha_composite(rounded((size - 4, size - 6), radius, fill, outline), (2, 1))
    return big

def ui_textures():
    t = {}
    # panels: forms, dialogs and the pause menu background
    for name in ("dialog_background_opaque", "dialog_background_opaque_black_no_border", "pocket_screen_background"):
        t.update(nine(name, 32, 10, PANEL, (214, 216, 224, 255)))
    t.update(nine("dialog_background_hollow_1", 32, 10, (255, 255, 255, 40), (255, 255, 255, 160)))
    # buttons (Apple blue, lighter on hover, deeper when pressed)
    for base in ("button_borderless_light", "button_borderless_dark"):
        t.update(nine(base, 32, 11, BLUE))
        t.update(nine(base + "hover", 32, 11, BLUE_HOVER))
        t.update(nine(base + "pressed", 32, 11, BLUE_PRESSED))
        t.update(nine(base + "locked", 32, 11, (174, 174, 178, 255)))
    # inventory slot: a soft rounded cell
    t.update(nine("item_cell", 20, 5, (255, 255, 255, 120), (255, 255, 255, 190)))
    return t

# ---- core blocks: soft pastel palette, gentle noise, rounded details (all drawn here) ----
def lighten(c, k): return tuple(max(0, min(255, int(v + k))) for v in c)

def pebbles(base, spots, light, n, seed, size=16, rmin=1.5, rmax=3):
    """base colour + soft rounded blobs"""
    r = random.Random(seed)
    big = Image.new("RGBA", (size * 8, size * 8), base + (255,))
    d = ImageDraw.Draw(big)
    for _ in range(n):
        x, y, rad = r.uniform(0, size), r.uniform(0, size), r.uniform(rmin, rmax)
        col = r.choice(spots) if r.random() > .4 else light
        for dx in (-size, 0, size):                # wrap so the tile is seamless
            for dy in (-size, 0, size):
                d.ellipse([(x + dx - rad) * 8, (y + dy - rad) * 8, (x + dx + rad) * 8, (y + dy + rad) * 8], fill=col + (255,))
    return emboss(big.resize((size, size), Image.NEAREST))

def planks(base, seed):
    im = tex(base, 4)
    d = ImageDraw.Draw(im)
    for y in (3, 7, 11, 15): d.line([(0, y), (15, y)], fill=lighten(base, -22) + (255,))
    for y, x in ((0, 5), (4, 11), (8, 3), (12, 9)): d.point((x, y + 1), fill=lighten(base, -22) + (255,))
    return emboss(im, 10)

def log_side(base):
    im = tex(base, 4); d = ImageDraw.Draw(im)
    for x in (2, 6, 10, 13): d.line([(x, 0), (x, 15)], fill=lighten(base, -26) + (255,))
    for x in (4, 8, 12): d.line([(x, 0), (x, 15)], fill=lighten(base, 12) + (255,))
    return emboss(im, 10)

def log_top(base, ring):
    im = Image.new("RGBA", (16, 16), base + (255,)); d = ImageDraw.Draw(im)
    for r in (7, 4, 1): d.ellipse([7.5 - r, 7.5 - r, 7.5 + r, 7.5 + r], outline=ring + (255,))
    return im

def ore(stone, fleck, seed):
    im = pebbles(stone, [lighten(stone, -10)], lighten(stone, 6), 8, 3, rmin=1, rmax=2)
    r = random.Random(seed); d = ImageDraw.Draw(im)
    for _ in range(5):
        x, y = r.randint(2, 13), r.randint(2, 13)
        d.ellipse([x - 1.3, y - 1.3, x + 1.3, y + 1.3], fill=fleck + (255,))
        d.point((x - 1, y - 1), fill=lighten(fleck, 60) + (255,))
    return emboss(im, 8)

def bricks(base, mortar):
    im = Image.new("RGBA", (16, 16), mortar + (255,)); d = ImageDraw.Draw(im)
    for row, y in enumerate((0, 4, 8, 12)):
        off = 0 if row % 2 == 0 else 4
        for x in range(-8 + off, 16, 8):
            d.rounded_rectangle([x + 1, y + 1, x + 6, y + 3], 1, fill=lighten(base, random.Random(x * 7 + y).randint(-8, 8)) + (255,))
    return im

def glass():
    im = Image.new("RGBA", (16, 16), (210, 240, 255, 50)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, 15, 15], 2, outline=(255, 255, 255, 235), width=1)
    d.line([(3, 4), (6, 2)], fill=(255, 255, 255, 230)); d.line([(3, 7), (9, 2)], fill=(255, 255, 255, 150))
    return im

def block(base, jitter=5, seed=0): return tex(base, jitter)

def block_textures():
    B = "textures/blocks/"; t = {}
    def add(name, im): t[B + name + ".png"] = png(im)
    dirt = (200, 156, 116); stone = (203, 209, 222); sandc = (252, 236, 186)
    add("dirt", pebbles(dirt, [(186, 140, 100), (214, 172, 132)], (220, 180, 140), 14, 1))
    add("coarse_dirt", pebbles((188, 148, 112), [(170, 130, 98)], (208, 170, 134), 18, 2))
    add("stone", pebbles(stone, [(190, 197, 212)], (216, 222, 234), 16, 3))
    add("cobblestone", pebbles((186, 194, 208), [(170, 178, 194), (200, 208, 222)], (206, 214, 228), 12, 4, rmin=2.2, rmax=3.4))
    add("stone_andesite", pebbles((196, 198, 206), [(180, 184, 194)], (212, 214, 222), 14, 5))
    add("stone_diorite", pebbles((236, 236, 242), [(214, 216, 226)], (248, 248, 252), 14, 6))
    add("stone_granite", pebbles((226, 170, 156), [(206, 148, 136)], (240, 190, 176), 14, 7))
    add("sand", pebbles(sandc, [(240, 220, 166)], (255, 246, 208), 14, 8, rmin=.8, rmax=1.6))
    add("gravel", pebbles((196, 192, 200), [(174, 170, 182), (214, 210, 218)], (226, 222, 230), 18, 9, rmin=1.4, rmax=2.4))
    add("clay", pebbles((190, 206, 226), [(178, 196, 218)], (204, 218, 236), 8, 10))
    add("snow", block((250, 253, 255), 2))
    add("ice", block((190, 232, 255), 5))
    add("bedrock", pebbles((120, 124, 140), [(100, 104, 120), (140, 144, 160)], (150, 154, 170), 18, 11))
    add("obsidian", pebbles((86, 70, 120), [(70, 56, 104), (110, 92, 150)], (126, 108, 168), 12, 12))
    add("netherrack", pebbles((232, 128, 140), [(212, 108, 124), (248, 150, 160)], (250, 164, 172), 16, 13))
    add("glass", glass())
    # woods
    woods = {"oak": (238, 202, 142), "spruce": (186, 150, 112), "birch": (246, 232, 190), "jungle": (226, 170, 122),
             "acacia": (244, 168, 120), "big_oak": (176, 130, 100)}
    for name, c in woods.items():
        add(f"planks_{name}", planks(c, 1))
        add(f"log_{name}", log_side(lighten(c, -28)))
        add(f"log_{name}_top", log_top(c, lighten(c, -34)))
    add("log_birch", log_side((236, 232, 220)))
    for name in ("oak", "spruce", "birch", "jungle", "acacia", "big_oak"):
        add(f"leaves_{name}", pebbles((255, 255, 255), [(236, 244, 236)], (255, 255, 255), 14, 20 + len(name), rmin=1.4, rmax=2.6))
    # grass: top is tinted by the colour map, the side is dirt with a soft mint cap
    add("grass_top", pebbles((255, 255, 255), [(240, 250, 240)], (255, 255, 255), 10, 30))
    side = pebbles(dirt, [(186, 140, 100)], (220, 180, 140), 12, 31)
    cap = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(cap)
    d.rectangle([0, 0, 15, 3], fill=(150, 232, 128, 255))
    for x in range(0, 16, 3): d.ellipse([x - 1, 2, x + 2, 5], fill=(150, 232, 128, 255))
    side.alpha_composite(cap); add("grass_side", side); add("grass_side_carried", side)
    add("water_still", water_frames())
    # ores
    for name, (c, base) in {"coal": ((70, 74, 96), stone), "iron": ((238, 190, 160), stone), "gold": ((255, 214, 80), stone),
                            "diamond": ((90, 230, 240), stone), "emerald": ((80, 220, 130), stone), "lapis": ((70, 120, 240), stone),
                            "redstone": ((255, 90, 100), stone), "copper": ((244, 150, 100), stone)}.items():
        add(f"{name}_ore", ore(base, c, len(name)))
    # mineral blocks, crafted blocks
    for name, c in {"coal_block": (74, 78, 100), "iron_block": (240, 244, 250), "gold_block": (255, 224, 110), "diamond_block": (120, 236, 244),
                    "emerald_block": (110, 226, 150), "lapis_block": (96, 140, 244), "redstone_block": (255, 110, 118)}.items():
        add(name, pebbles(c, [lighten(c, -14)], lighten(c, 28), 8, len(name), rmin=1, rmax=2))
    add("brick", bricks((240, 150, 140), (250, 236, 230)))
    add("stonebrick", bricks((206, 212, 226), (230, 234, 242)))
    add("sandstone_top", pebbles((250, 232, 180), [(240, 218, 162)], (255, 244, 204), 8, 40))
    add("sandstone_normal", pebbles((250, 232, 180), [(240, 218, 162)], (255, 244, 204), 8, 41))
    add("sandstone_bottom", pebbles((246, 226, 170), [(236, 212, 154)], (252, 240, 196), 8, 42))
    add("bookshelf", planks((238, 202, 142), 2))
    add("hardened_clay", block((240, 190, 160), 3))
    add("wool_colored_white", pebbles((252, 252, 255), [(238, 240, 248)], (255, 255, 255), 14, 50, rmin=.8, rmax=1.6))
    return t

# ---- crafting and utility blocks ----
def rr(im, box, r, fill, outline=None):
    ImageDraw.Draw(im).rounded_rectangle(box, r, fill=fill + (255,) if len(fill) == 3 else fill, outline=(outline + (255,)) if outline else None)
    return im

def furnace_front(on, base=(206, 212, 226), dark=(96, 104, 130)):
    im = pebbles(base, [lighten(base, -10)], lighten(base, 8), 8, 60)
    rr(im, [3, 8, 12, 14], 2, dark)
    if on:
        rr(im, [4, 10, 11, 14], 2, (255, 168, 64)); rr(im, [6, 11, 9, 14], 1, (255, 232, 120))
    rr(im, [4, 2, 11, 5], 1, lighten(base, -22))
    return im

def utility_blocks():
    B = "textures/blocks/"; t = {}
    def add(name, im): t[B + name + ".png"] = png(im)
    wood = (238, 202, 142); stone = (206, 212, 226)
    # crafting table
    top = planks(wood, 1); rr(top, [2, 2, 13, 13], 2, lighten(wood, 14), lighten(wood, -40))
    d = ImageDraw.Draw(top)
    for v in (5, 9): d.line([(v, 3), (v, 12)], fill=lighten(wood, -40) + (255,)); d.line([(3, v), (12, v)], fill=lighten(wood, -40) + (255,))
    add("crafting_table_top", top)
    side = planks(wood, 1); rr(side, [1, 1, 14, 14], 3, lighten(wood, 6), lighten(wood, -36))
    d = ImageDraw.Draw(side); d.rounded_rectangle([4, 4, 8, 6], 1, fill=(150, 160, 190, 255)); d.line([(10, 4), (10, 11)], fill=(170, 120, 90, 255), width=2)
    add("crafting_table_side", side); add("crafting_table_front", side)
    # furnace family
    for fam, base, accent in (("furnace", stone, (96, 104, 130)), ("blast_furnace", (176, 184, 204), (70, 78, 104)), ("smoker", (232, 214, 190), (120, 90, 80))):
        add(f"{fam}_front_off", furnace_front(False, base, accent)); add(f"{fam}_front_on", furnace_front(True, base, accent))
        add(f"{fam}_side", pebbles(base, [lighten(base, -10)], lighten(base, 8), 8, 61))
        add(f"{fam}_top", pebbles(lighten(base, -6), [lighten(base, -16)], lighten(base, 10), 8, 62))
    add("smoker_bottom", pebbles((232, 214, 190), [(214, 196, 172)], (244, 228, 206), 8, 63))
    # doors (upper + lower), trapdoors
    for name, c, edge in (("wood", wood, lighten(wood, -44)), ("iron", (236, 240, 248), (150, 158, 178))):
        up = Image.new("RGBA", (16, 16), c + (255,)); lo = Image.new("RGBA", (16, 16), c + (255,))
        rr(up, [0, 0, 15, 15], 3, c, edge); rr(lo, [0, 0, 15, 15], 3, c, edge)
        rr(up, [3, 3, 12, 12], 2, lighten(c, 14), edge); rr(lo, [3, 3, 12, 12], 2, lighten(c, 14), edge)
        ImageDraw.Draw(lo).ellipse([11, 6, 13, 8], fill=(255, 214, 90, 255))
        add(f"door_{name}_upper", up); add(f"door_{name}_lower", lo)
    tr = planks(wood, 2); ImageDraw.Draw(tr).rounded_rectangle([0, 0, 15, 15], 3, outline=lighten(wood, -44) + (255,)); add("trapdoor", tr)
    it = Image.new("RGBA", (16, 16), (236, 240, 248, 255)); rr(it, [0, 0, 15, 15], 3, (236, 240, 248), (150, 158, 178)); add("iron_trapdoor", it)
    # ladder (transparent), torch (transparent, glowing)
    lad = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(lad)
    for x in (2, 12): d.rounded_rectangle([x, 0, x + 1, 15], 1, fill=lighten(wood, -30) + (255,))
    for y in (2, 6, 10, 14): d.rounded_rectangle([2, y, 13, y + 1], 1, fill=lighten(wood, -10) + (255,))
    add("ladder", lad)
    tor = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(tor)
    d.rounded_rectangle([7, 7, 8, 15], 1, fill=lighten(wood, -30) + (255,))
    d.ellipse([5, 2, 10, 8], fill=(255, 190, 70, 255)); d.ellipse([6, 3, 9, 6], fill=(255, 244, 170, 255))
    add("torch_on", tor)
    # tnt, glowstone, sea lantern, jukebox, note block, enchanting table, barrel
    tnt = Image.new("RGBA", (16, 16), (255, 126, 126, 255)); rr(tnt, [0, 5, 15, 10], 1, (255, 248, 244))
    rr(tnt, [2, 6, 13, 9], 1, (255, 248, 244)); ImageDraw.Draw(tnt).line([(4, 7), (11, 7)], fill=(210, 70, 80, 255)); add("tnt_side", tnt)
    add("tnt_top", pebbles((255, 140, 140), [(240, 110, 120)], (255, 170, 170), 6, 64)); add("tnt_bottom", pebbles((255, 140, 140), [(240, 110, 120)], (255, 170, 170), 6, 64))
    add("glowstone", pebbles((255, 224, 130), [(255, 206, 96)], (255, 246, 190), 14, 65))
    add("sea_lantern", pebbles((218, 248, 244), [(190, 236, 236)], (255, 255, 255), 10, 66))
    add("jukebox_side", planks((176, 130, 100), 3)); add("jukebox_top", rr(planks((176, 130, 100), 3), [4, 4, 11, 11], 4, (70, 60, 90)))
    add("noteblock", rr(planks((190, 146, 110), 4), [3, 3, 12, 12], 4, (230, 200, 160), (110, 80, 60)))
    et = pebbles((120, 90, 160), [(104, 76, 146)], (150, 120, 190), 8, 67); rr(et, [3, 3, 12, 12], 3, (200, 80, 110)); add("enchanting_table_top", et)
    es = pebbles((120, 90, 160), [(104, 76, 146)], (150, 120, 190), 8, 68); rr(es, [0, 0, 15, 4], 2, (200, 80, 110)); add("enchanting_table_side", es)
    add("enchanting_table_bottom", pebbles((120, 90, 160), [(104, 76, 146)], (150, 120, 190), 8, 69))
    add("barrel_side", log_side((200, 156, 112))); add("barrel_bottom", planks((200, 156, 112), 5))
    bt = planks((200, 156, 112), 5); rr(bt, [2, 2, 13, 13], 4, (120, 86, 64)); add("barrel_top", bt); add("barrel_top_open", bt)
    return t

# ---- more woods, stones, wool, concrete and terracotta ----
DYES = {"white": (252, 252, 255), "orange": (255, 190, 120), "magenta": (240, 150, 235), "light_blue": (140, 210, 255),
        "yellow": (255, 240, 130), "lime": (190, 245, 120), "pink": (255, 190, 215), "gray": (170, 176, 190),
        "silver": (214, 218, 228), "cyan": (120, 226, 230), "purple": (190, 150, 245), "blue": (130, 160, 255),
        "brown": (206, 160, 120), "green": (130, 215, 150), "red": (255, 130, 140), "black": (96, 102, 124)}

def more_blocks():
    B = "textures/blocks/"; t = {}
    def add(name, im, *aliases):
        for n in (name,) + aliases: t[B + n + ".png"] = png(im)
    # woods: Bedrock has used both "planks_x" and "x_planks" style names, so both are written
    for name, c in {"mangrove": (214, 120, 120), "cherry": (252, 200, 214), "bamboo": (240, 226, 130), "crimson": (200, 110, 150), "warped": (110, 200, 190)}.items():
        add(f"planks_{name}", planks(c, 1), f"{name}_planks")
        add(f"log_{name}", log_side(lighten(c, -28)), f"{name}_log")
        add(f"log_{name}_top", log_top(c, lighten(c, -34)), f"{name}_log_top")
    for name, c in {"mangrove": (130, 210, 150), "cherry": (255, 205, 225)}.items():
        add(f"leaves_{name}", pebbles(c, [lighten(c, -14)], lighten(c, 10), 14, len(name) + 70, rmin=1.4, rmax=2.6), f"{name}_leaves")
    # stones
    add("cobblestone_mossy", pebbles((178, 200, 190), [(150, 210, 150), (166, 186, 196)], (200, 232, 204), 14, 80, rmin=2.2, rmax=3.4))
    add("stone_andesite_smooth", pebbles((208, 210, 218), [(200, 202, 212)], (222, 224, 232), 6, 81))
    add("stone_diorite_smooth", pebbles((244, 244, 250), [(232, 234, 242)], (252, 252, 255), 6, 82))
    add("stone_granite_smooth", pebbles((236, 186, 172), [(226, 174, 160)], (246, 202, 190), 6, 83))
    add("stone_slab_top", pebbles((222, 228, 240), [(212, 218, 232)], (236, 240, 250), 6, 84))
    add("tuff", pebbles((190, 196, 182), [(176, 184, 170), (204, 208, 196)], (214, 218, 206), 14, 85))
    add("calcite", pebbles((250, 250, 252), [(238, 240, 246)], (255, 255, 255), 8, 86))
    add("blackstone", pebbles((110, 106, 130), [(96, 92, 118), (126, 122, 148)], (140, 136, 160), 14, 87))
    add("end_stone", pebbles((252, 244, 190), [(240, 230, 170)], (255, 252, 214), 12, 88))
    add("nether_brick", bricks((200, 110, 130), (230, 180, 190)))
    add("red_sand", pebbles((255, 190, 150), [(244, 172, 132)], (255, 212, 180), 14, 89, rmin=.8, rmax=1.6))
    add("soul_sand", pebbles((190, 160, 150), [(172, 142, 134)], (210, 184, 176), 12, 90))
    add("mycelium_top", pebbles((220, 190, 230), [(200, 170, 214)], (236, 214, 244), 14, 91))
    add("dirt_podzol_top", pebbles((220, 170, 120), [(200, 150, 104)], (236, 190, 140), 14, 92))
    add("prismarine_rough", pebbles((150, 230, 220), [(120, 214, 204)], (190, 246, 238), 12, 93))
    add("quartz_block_side", pebbles((252, 250, 250), [(240, 238, 240)], (255, 255, 255), 6, 94))
    add("quartz_block_top", pebbles((252, 250, 250), [(240, 238, 240)], (255, 255, 255), 6, 95))
    add("quartz_block_bottom", pebbles((252, 250, 250), [(240, 238, 240)], (255, 255, 255), 6, 96))
    # deepslate lives in its own folder in the game's packs
    D = "textures/blocks/deepslate/"
    for name, im in {"deepslate": pebbles((130, 134, 160), [(116, 120, 148)], (150, 154, 180), 14, 97), "deepslate_top": pebbles((136, 140, 166), [(122, 126, 154)], (156, 160, 186), 14, 98),
                     "cobbled_deepslate": pebbles((120, 124, 150), [(104, 108, 136), (136, 140, 166)], (150, 154, 180), 12, 99, rmin=2.2, rmax=3.4),
                     "polished_deepslate": pebbles((140, 144, 170), [(132, 136, 162)], (154, 158, 184), 6, 100),
                     "deepslate_bricks": bricks((130, 134, 160), (96, 100, 126))}.items():
        t[D + name + ".png"] = png(im)
    # dyed blocks: soft fuzzy wool, smooth concrete, matte terracotta
    for name, c in DYES.items():
        add(f"wool_colored_{name}", pebbles(c, [lighten(c, -12)], lighten(c, 14), 14, len(name) + 110, rmin=.8, rmax=1.6))
        add(f"concrete_{name}", tex(c, 2))
        tc = tuple(int(v * .86 + 30) for v in c)
        add(f"hardened_clay_stained_{name}", pebbles(tc, [lighten(tc, -8)], lighten(tc, 8), 6, len(name) + 130))
    return t

# ---- plants, crops, farmland and flowing water ----
def sprite(): 
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)

def blades(color, heights, xs, width=2):
    im, d = sprite()
    for x, h in zip(xs, heights):
        d.rounded_rectangle([x, 15 - h, x + width - 1, 15], 1, fill=color + (255,))
        d.point((x, 15 - h), fill=lighten(color, 40) + (255,))
    return im

def flower(petal, center=(255, 236, 130), stem=(110, 210, 120), kind="round"):
    im, d = sprite()
    d.rounded_rectangle([7, 7, 8, 15], 1, fill=stem + (255,))
    d.ellipse([10, 11, 13, 13], fill=stem + (255,)); d.ellipse([2, 10, 5, 12], fill=stem + (255,))
    if kind == "tulip":
        d.rounded_rectangle([5, 2, 10, 8], 3, fill=petal + (255,)); d.polygon([(5, 2), (6, 0), (7, 2)], fill=petal + (255,)); d.polygon([(8, 2), (9, 0), (10, 2)], fill=petal + (255,))
    elif kind == "bell":
        d.ellipse([4, 1, 11, 8], fill=petal + (255,)); d.ellipse([6, 3, 9, 6], fill=lighten(petal, 40) + (255,))
    else:
        for dx, dy in ((0, -3), (3, 0), (0, 3), (-3, 0), (2, -2), (2, 2), (-2, 2), (-2, -2)):
            d.ellipse([7.5 + dx - 2, 5 + dy - 2, 7.5 + dx + 2, 5 + dy + 2], fill=petal + (255,))
        d.ellipse([5.5, 3, 9.5, 7], fill=center + (255,))
    return im

def crop(stage, stages, leaf, ripe, rows=3):
    im, d = sprite(); k = (stage + 1) / stages
    for x in (2, 7, 12):
        h = int(3 + 11 * k)
        d.rounded_rectangle([x, 15 - h, x + 1, 15], 1, fill=(lighten(leaf, 0) if k < 1 else ripe) + (255,))
        if k > .3: d.ellipse([x - 2, 15 - h + 2, x + 3, 15 - h + 5], fill=leaf + (255,))
        if k >= 1: d.ellipse([x - 1, 15 - h - 1, x + 2, 15 - h + 3], fill=ripe + (255,))
    return im

def flow_frames(n=32, size=32):
    """flowing water: soft light streaks moving down the tile, seamless in both directions"""
    strip = Image.new("RGBA", (size, size * n)); px = strip.load()
    for f in range(n):
        ph = 2 * math.pi * f / n
        for y in range(size):
            for x in range(size):
                v = (math.sin(2 * math.pi * x / size * 2 + 0.6 * math.sin(2 * math.pi * y / size)) + math.sin(2 * math.pi * y / size * 2 - ph) + math.sin(2 * math.pi * (x / size + y / size) - ph)) / 3
                k = round((.5 + .5 * v) * 3) / 3; g = int(150 + 105 * k)
                px[x, f * size + y] = (g - 20, g, 255, 205 + int(40 * k))
    return strip

def plant_textures():
    B = "textures/blocks/"; t = {}
    def add(name, im, *aliases):
        for n in (name,) + aliases: t[B + n + ".png"] = png(im)
    white = (235, 250, 235)                     # grass and ferns are tinted by the grass colour map
    add("tallgrass", blades(white, (6, 10, 8, 12, 7), (1, 4, 7, 10, 13)))
    add("fern", blades((226, 246, 226), (9, 12, 10, 13, 8), (1, 4, 7, 10, 13)))
    add("double_plant_grass_bottom", blades(white, (14, 16, 15, 16, 13), (1, 4, 7, 10, 13)), "double_plant_fern_bottom")
    add("double_plant_grass_top", blades(white, (8, 10, 9, 11, 7), (1, 4, 7, 10, 13)), "double_plant_fern_top")
    add("deadbush", blades((206, 170, 130), (7, 10, 8), (3, 7, 11)))
    add("reeds", blades((150, 226, 140), (16, 16, 16), (3, 7, 11)))
    for name, args in {"dandelion": ((255, 226, 90), (255, 190, 60)), "rose": ((255, 110, 130), (255, 170, 180)), "allium": ((210, 150, 255), (240, 200, 255)),
                       "blue_orchid": ((110, 200, 255), (200, 236, 255)), "oxeye_daisy": ((255, 255, 255), (255, 214, 90)),
                       "cornflower": ((130, 150, 255), (200, 210, 255)), "houstonia": ((235, 240, 255), (255, 232, 130))}.items():
        add(f"flower_{name}", flower(args[0], args[1]))
    add("flower_tulip_red", flower((255, 110, 120), kind="tulip")); add("flower_tulip_orange", flower((255, 170, 100), kind="tulip"))
    add("flower_tulip_white", flower((255, 255, 255), kind="tulip")); add("flower_tulip_pink", flower((255, 170, 210), kind="tulip"))
    add("flower_lily_of_the_valley", flower((255, 255, 255), kind="bell"))
    for name, c in {"oak": (140, 226, 130), "spruce": (110, 206, 150), "birch": (170, 236, 130), "jungle": (120, 230, 120), "acacia": (160, 226, 120), "roofed_oak": (110, 210, 120)}.items():
        im, d = sprite(); d.rounded_rectangle([7, 8, 8, 15], 1, fill=(190, 146, 98, 255))
        for dx, dy in ((0, 0), (-3, 2), (3, 2), (0, -3)): d.ellipse([7.5 + dx - 3, 5 + dy - 3, 7.5 + dx + 3, 5 + dy + 3], fill=c + (255,))
        add(f"sapling_{name}", im)
    for i in range(8): add(f"wheat_stage_{i}", crop(i, 8, (140, 226, 130), (250, 214, 100)))
    for kind, ripe in (("carrots", (255, 170, 90)), ("potatoes", (240, 214, 160)), ("beetroots", (230, 100, 140))):
        for i in range(4 if kind != "beetroots" else 4): add(f"{kind}_stage_{i}", crop(i, 4, (140, 226, 130), ripe))
    # blocks
    add("farmland_dry", pebbles((200, 150, 110), [(186, 136, 98)], (216, 170, 130), 10, 150)); add("farmland_wet", pebbles((160, 110, 84), [(144, 98, 74)], (180, 130, 100), 10, 151))
    add("cactus_side", pebbles((130, 226, 150), [(110, 206, 134)], (170, 240, 184), 8, 152)); add("cactus_top", pebbles((140, 232, 160), [(120, 214, 142)], (180, 244, 194), 6, 153)); add("cactus_bottom", pebbles((130, 226, 150), [(110, 206, 134)], (170, 240, 184), 6, 154))
    add("pumpkin_side", pebbles((255, 186, 100), [(244, 168, 84)], (255, 208, 140), 8, 155)); add("pumpkin_top", pebbles((255, 196, 112), [(244, 176, 92)], (255, 216, 150), 8, 156))
    add("melon_side", pebbles((170, 236, 130), [(140, 220, 110)], (200, 246, 160), 8, 157)); add("melon_top", pebbles((180, 240, 140), [(150, 224, 120)], (206, 248, 170), 8, 158))
    add("hay_block_side", pebbles((255, 224, 120), [(244, 204, 96)], (255, 240, 160), 10, 159)); add("hay_block_top", pebbles((255, 224, 120), [(244, 204, 96)], (255, 240, 160), 10, 160))
    add("mushroom_red", flower((255, 120, 130), (255, 255, 255), (255, 240, 230), "bell")); add("mushroom_brown", flower((206, 160, 120), (230, 200, 160), (255, 240, 230), "bell"))
    vine = pebbles((255, 255, 255), [(236, 248, 236)], (255, 255, 255), 10, 161)
    mask = Image.new("L", (16, 16), 0); md = ImageDraw.Draw(mask)
    for x in (1, 5, 9, 13): md.rounded_rectangle([x, 0, x + 1, 15], 1, fill=255)
    vine.putalpha(mask); add("vine", vine)
    lily, d = sprite(); d.ellipse([1, 3, 14, 13], fill=(130, 226, 150, 255)); d.polygon([(8, 8), (15, 3), (15, 8)], fill=(0, 0, 0, 0)); add("waterlily", lily)
    t["textures/blocks/water_flow.png"] = png(flow_frames())
    return t

# ---- items, tools, armour, food (drawn big, then shrunk, so every edge is smooth) ----
K = 8
class Pen:
    def __init__(self): self.im = Image.new("RGBA", (16 * K, 16 * K), (0, 0, 0, 0)); self.d = ImageDraw.Draw(self.im)
    def _p(self, pts): return [(x * K, y * K) for x, y in pts]
    def line(self, pts, w, col, edge=None):
        if edge: self.d.line(self._p(pts), fill=edge + (255,), width=int((w + 1.2) * K), joint="curve"); [self.d.ellipse([x * K - (w + 1.2) * K / 2, y * K - (w + 1.2) * K / 2, x * K + (w + 1.2) * K / 2, y * K + (w + 1.2) * K / 2], fill=edge + (255,)) for x, y in (pts[0], pts[-1])]
        self.d.line(self._p(pts), fill=col + (255,), width=int(w * K), joint="curve")
        for x, y in (pts[0], pts[-1]): self.d.ellipse([x * K - w * K / 2, y * K - w * K / 2, x * K + w * K / 2, y * K + w * K / 2], fill=col + (255,))
    def poly(self, pts, col, edge=None):
        self.d.polygon(self._p(pts), fill=col + (255,), outline=(edge + (255,)) if edge else None, width=K if edge else 0)
    def ell(self, box, col, edge=None):
        self.d.ellipse([v * K for v in box], fill=col + (255,), outline=(edge + (255,)) if edge else None, width=K if edge else 0)
    def rr(self, box, r, col, edge=None):
        self.d.rounded_rectangle([v * K for v in box], r * K, fill=col + (255,), outline=(edge + (255,)) if edge else None, width=K if edge else 0)
    def done(self):
        im = self.im.resize((16, 16), Image.LANCZOS); im.putalpha(im.getchannel("A").point(lambda v: 255 if v > 110 else 0)); return im

METAL = {"wooden": (238, 202, 142), "stone": (206, 212, 226), "iron": (240, 244, 250), "golden": (255, 224, 110),
         "diamond": (120, 236, 244), "netherite": (126, 112, 160)}
STICK = (196, 150, 100)
def dk(c): return lighten(c, -48)

def tool(kind, c):
    p = Pen(); e = dk(c)
    p.line([(2.5, 13.5), (9, 7)], 1.6, STICK, dk(STICK))
    if kind == "sword":
        p.line([(7.5, 8.5), (13.5, 2.5)], 2.6, c, e); p.line([(5.5, 9), (9, 12.5)], 1.7, lighten(c, -20), e)
    elif kind == "pickaxe":
        p.line([(4.5, 6), (6.5, 3.2), (10, 2.4), (13, 4.5), (13.6, 8)], 2.2, c, e)
    elif kind == "axe":
        p.poly([(7, 3), (12, 2), (13.5, 6.5), (10, 8.5), (8, 7.5)], c, e)
    elif kind == "shovel":
        p.ell([8.5, 1.5, 14, 7], c, e)
    elif kind == "hoe":
        p.line([(7, 3.5), (11, 2.5), (13.5, 4.5)], 2.0, c, e)
    return p.done()

def armor(kind, c):
    p = Pen(); e = dk(c); hi = lighten(c, 14)
    if kind == "helmet":
        p.rr([3, 4, 13, 13], 3.5, c, e); p.d.rectangle([5.5 * K, 9 * K, 10.5 * K, 13.9 * K], fill=(0, 0, 0, 0)); p.line([(5.2, 9), (10.8, 9)], .7, e); p.line([(5.2, 9), (5.2, 13.5)], .7, e); p.line([(10.8, 9), (10.8, 13.5)], .7, e)
    elif kind == "chestplate":
        p.rr([2, 2.5, 6, 8], 1.8, c, e); p.rr([10, 2.5, 14, 8], 1.8, c, e); p.rr([3.5, 3.5, 12.5, 14.5], 2.5, c, e); p.line([(8, 5), (8, 14)], .8, hi)
    elif kind == "leggings":
        p.rr([3, 2, 13, 6], 1.5, c, e); p.rr([3, 5, 7.3, 14.5], 1.6, c, e); p.rr([8.7, 5, 13, 14.5], 1.6, c, e)
    elif kind == "boots":
        p.rr([2.5, 6, 7, 13.5], 1.6, c, e); p.rr([9, 6, 13.5, 13.5], 1.6, c, e); p.rr([1.5, 11, 7.2, 14.5], 1.5, lighten(c, -10), e); p.rr([8.8, 11, 14.5, 14.5], 1.5, lighten(c, -10), e)
    return p.done()

def ingot(c):
    p = Pen(); e = dk(c); p.poly([(2.5, 11), (5, 6.5), (13.5, 6.5), (11, 11)], lighten(c, 14), e); p.poly([(2.5, 11), (11, 11), (11, 13), (2.5, 13)], c, e); p.poly([(11, 11), (13.5, 6.5), (13.5, 8.8), (11, 13)], lighten(c, -14), e); return p.done()

def gem(c):
    p = Pen(); e = dk(c); p.poly([(8, 1.8), (13.5, 6), (8, 14.2), (2.5, 6)], c, e); p.poly([(8, 1.8), (10.5, 6), (8, 14.2), (5.5, 6)], lighten(c, 22)); p.line([(2.8, 6), (13.2, 6)], .7, lighten(c, -20)); return p.done()

def food_round(c, leaf=None, stem=(150, 110, 80)):
    p = Pen(); e = dk(c); p.ell([2.5, 3.5, 13.5, 14], c, e); p.ell([4.5, 5, 7, 8], lighten(c, 30)); p.line([(8, 4), (8.5, 1.5)], 1, stem)
    if leaf: p.ell([8.5, 1.5, 12.5, 4], leaf, dk(leaf))
    return p.done()

def meat(c, bone=True):
    p = Pen(); e = dk(c)
    if bone: p.line([(4, 12), (7, 9)], 1.6, (255, 248, 236), (216, 204, 190))
    p.ell([5, 3, 14, 11.5], c, e); p.ell([7, 4.8, 10, 7], lighten(c, 30)); return p.done()

def simple(kind):
    p = Pen()
    if kind == "bread": p.rr([2, 5.5, 14, 12.5], 3.5, (255, 214, 140), (196, 150, 90)); [p.line([(x, 6.8), (x + 1.4, 9.5)], .8, (222, 170, 100)) for x in (5, 8, 11)]
    elif kind == "stick": p.line([(3, 13), (13, 3)], 1.8, STICK, dk(STICK))
    elif kind == "coal": p.ell([3, 3.5, 13, 13.5], (96, 104, 130), (62, 68, 92)); p.ell([5, 5.5, 8, 8], (150, 158, 184))
    elif kind == "redstone": p.ell([3, 7, 13, 13.5], (255, 90, 110), (200, 50, 80)); p.ell([5, 8, 8, 10.5], (255, 170, 180))
    elif kind == "string": p.line([(3, 13), (6, 8), (10, 10), (13, 3)], .9, (250, 250, 255), (200, 204, 216))
    elif kind == "feather": p.poly([(3, 13.5), (4, 7), (11, 2), (13.5, 3), (12, 9), (6, 13)], (255, 255, 255), (200, 210, 230)); p.line([(3.5, 13.5), (11, 4)], .7, (200, 210, 230))
    elif kind == "bone": p.line([(4, 12), (12, 4)], 2.2, (255, 250, 240), (212, 204, 190)); [p.ell([a, b, a + 3, b + 3], (255, 250, 240), (212, 204, 190)) for a, b in ((2, 10.5), (3.5, 12), (10.5, 2), (12, 3.5))]
    elif kind == "paper": p.rr([3.5, 2.5, 12.5, 13.5], 1, (255, 255, 255), (206, 214, 232)); [p.line([(5.5, y), (10.5, y)], .6, (190, 200, 224)) for y in (5, 7.5, 10)]
    elif kind == "book": p.rr([3, 2.5, 13, 13.5], 1.5, (120, 160, 255), (70, 100, 200)); p.rr([4.5, 4, 11.5, 12], .8, (255, 252, 240)); 
    elif kind == "bucket": p.poly([(3.5, 4.5), (12.5, 4.5), (11, 13.5), (5, 13.5)], (236, 240, 248), (150, 158, 178)); p.line([(4.5, 5), (8, 2.5), (11.5, 5)], .8, (150, 158, 178))
    elif kind == "arrow": p.line([(3, 13), (12, 4)], 1.0, STICK, dk(STICK)); p.poly([(11, 1.8), (14.2, 1.8), (14.2, 5)], (206, 212, 226), (150, 158, 178)); p.poly([(2.5, 11), (2.5, 13.5), (5, 13.5)], (255, 255, 255), (200, 210, 230))
    elif kind == "bow": p.line([(4, 2.5), (11, 8), (4, 13.5)], 1.6, STICK, dk(STICK)); p.line([(4, 2.5), (4, 13.5)], .5, (250, 250, 255))
    elif kind == "ender_pearl": p.ell([3, 3, 13, 13], (130, 226, 190), (70, 150, 130)); p.ell([5, 5, 8, 8], (210, 255, 240))
    elif kind == "snowball": p.ell([3, 3, 13, 13], (255, 255, 255), (190, 214, 240)); p.ell([5, 5, 8, 8], (240, 248, 255))
    elif kind == "egg": p.ell([4, 2.5, 12, 13.5], (255, 246, 226), (214, 196, 160)); p.ell([6, 4, 8.3, 7], (255, 255, 255))
    elif kind == "flint": p.poly([(4, 12), (3, 6), (8, 2.5), (13, 6), (11, 12.5)], (150, 156, 176), (96, 102, 128)); p.line([(6, 6), (9, 4.5)], .8, (200, 206, 224))
    elif kind == "leather": p.rr([3, 3, 13, 13], 2.5, (214, 150, 110), (160, 100, 70)); p.line([(5, 6), (11, 6)], .6, (240, 190, 150))
    elif kind == "cookie": p.ell([2.5, 2.5, 13.5, 13.5], (236, 186, 120), (176, 126, 76)); [p.ell([a, b, a + 2, b + 2], (110, 76, 60)) for a, b in ((5, 5), (9, 6), (6, 9.5), (10, 10))]
    elif kind == "wheat": p.line([(8, 14), (8, 3)], .9, (206, 176, 100)); [p.ell([6, y, 10, y + 2.6], (255, 214, 100), (206, 160, 60)) for y in (2, 4.8, 7.6)]
    return p.done()

def item_textures():
    I = "textures/items/"; t = {}
    def add(name, im, *aliases):
        for n in (name,) + aliases: t[I + n + ".png"] = png(im)
    for mat, c in METAL.items():
        tag = {"wooden": "wood", "golden": "gold"}.get(mat, mat)
        for kind in ("sword", "pickaxe", "axe", "shovel", "hoe"): add(f"{tag}_{kind}", tool(kind, c))
    armor_mats = {"leather": (214, 150, 110), "chainmail": (210, 216, 230), "iron": METAL["iron"], "gold": METAL["golden"], "diamond": METAL["diamond"], "netherite": METAL["netherite"]}
    for mat, c in armor_mats.items():
        for kind in ("helmet", "chestplate", "leggings", "boots"): add(f"{mat}_{kind}", armor(kind, c))
    for name, c in {"iron_ingot": METAL["iron"], "gold_ingot": METAL["golden"], "copper_ingot": (255, 168, 120), "netherite_ingot": METAL["netherite"]}.items(): add(name, ingot(c))
    for name, c in {"diamond": METAL["diamond"], "emerald": (110, 232, 150), "quartz": (252, 248, 248), "amethyst_shard": (200, 160, 250)}.items(): add(name, gem(c))
    add("apple", food_round((255, 120, 130), (150, 226, 130))); add("apple_golden", food_round((255, 220, 100), (150, 226, 130)))
    add("carrot", meat((255, 170, 90), False)); add("potato", food_round((236, 210, 160))); add("potato_baked", food_round((250, 190, 110)))
    add("beef_raw", meat((255, 130, 140))); add("beef_cooked", meat((206, 130, 90)), "cooked_beef")
    add("porkchop_raw", meat((255, 170, 180))); add("porkchop_cooked", meat((226, 160, 110)))
    add("chicken_raw", meat((255, 200, 190))); add("chicken_cooked", meat((236, 180, 110)))
    add("fish_cod_raw", meat((190, 210, 240), False)); add("fish_cod_cooked", meat((236, 190, 130), False))
    for k in ("bread", "stick", "coal", "redstone", "string", "feather", "bone", "paper", "book", "arrow", "bow", "ender_pearl", "snowball", "egg", "flint", "leather", "cookie", "wheat"):
        add({"bow": "bow_standby", "redstone": "redstone_dust", "ender_pearl": "ender_pearl"}.get(k, k), simple(k))
    add("bucket_empty", simple("bucket")); add("melon", food_round((140, 226, 130), (150, 226, 130)), "melon_slice")
    add("wheat_seeds", simple("wheat"))
    return t

# ---- mobs and worn armour: painted onto the game's box layout (each body part is a box unfolded like a cross) ----
def faces(u, v, w, h, d):
    """the six faces of a box with its unfolded corner at (u, v): name -> (x, y, width, height)"""
    return {"top": (u + d, v, w, d), "bottom": (u + d + w, v, w, d), "right": (u, v + d, d, h), "front": (u + d, v + d, w, h),
            "left": (u + d + w, v + d, d, h), "back": (u + d + w + d, v + d, w, h)}

def paint_box(im, u, v, w, h, d, base, shade=18, edge=None):
    """soft pastel faces: lighter on top, darker underneath, a gentle bevel at the edges"""
    px = im.load()
    for name, (x, y, fw, fh) in faces(u, v, w, h, d).items():
        k = {"top": shade, "bottom": -shade, "front": 4, "back": -4, "left": -8, "right": 6}[name]
        for i in range(fw):
            for j in range(fh):
                if x + i >= im.width or y + j >= im.height: continue
                c = lighten(base, k)
                if edge and (i in (0, fw - 1) or j in (0, fh - 1)): c = edge
                g = ((x + i) * 7 + (y + j) * 13 + (x + i) * (y + j)) % 11 - 5
                px[x + i, y + j] = lighten(c, g) + (255,)

def spots(im, box, col, n, seed):
    r = random.Random(seed); d = ImageDraw.Draw(im); x0, y0, x1, y1 = box
    for _ in range(n):
        x, y = r.randint(x0, x1 - 1), r.randint(y0, y1 - 1)
        if im.getpixel((x, y))[3]: d.point((x, y), fill=col + (255,))   # only on painted faces

def eyes(im, x, y, col=(40, 48, 80), gap=4):
    d = ImageDraw.Draw(im); d.rectangle([x, y, x + 1, y + 1], fill=col + (255,)); d.rectangle([x + gap, y, x + gap + 1, y + 1], fill=col + (255,))

def mob_textures():
    t = {}; E = "textures/entity/"
    # creeper: minty green with a soft sad face
    im = Image.new("RGBA", (64, 32), (0, 0, 0, 0)); g = (150, 226, 140)
    paint_box(im, 0, 0, 8, 8, 8, g); paint_box(im, 16, 16, 8, 12, 4, lighten(g, -6)); paint_box(im, 0, 16, 4, 6, 4, lighten(g, -12))
    spots(im, (8, 8, 16, 16), lighten(g, -24), 10, 1); eyes(im, 9, 10, (40, 70, 60)); ImageDraw.Draw(im).rectangle([11, 13, 12, 15], fill=(40, 70, 60, 255))
    t[E + "creeper/creeper.png"] = png(im)
    # zombie: soft teal skin, lavender clothes (64x64 layout)
    im = Image.new("RGBA", (64, 64), (0, 0, 0, 0)); skin, shirt, pants = (150, 214, 190), (150, 170, 245), (130, 140, 210)
    paint_box(im, 0, 0, 8, 8, 8, skin); paint_box(im, 16, 16, 8, 12, 4, shirt); paint_box(im, 40, 16, 4, 12, 4, skin); paint_box(im, 32, 48, 4, 12, 4, skin)
    paint_box(im, 0, 16, 4, 12, 4, pants); paint_box(im, 16, 48, 4, 12, 4, pants)
    eyes(im, 9, 12, (60, 90, 120)); ImageDraw.Draw(im).line([(10, 14), (13, 14)], fill=(110, 150, 150, 255))
    t[E + "zombie/zombie.png"] = png(im)
    # skeleton: warm ivory
    im = Image.new("RGBA", (64, 32), (0, 0, 0, 0)); bone = (250, 244, 232)
    paint_box(im, 0, 0, 8, 8, 8, bone); paint_box(im, 16, 16, 8, 12, 4, lighten(bone, -8)); paint_box(im, 40, 16, 2, 12, 2, bone); paint_box(im, 0, 16, 2, 12, 2, bone)
    eyes(im, 9, 12, (90, 96, 120)); ImageDraw.Draw(im).line([(10, 14), (13, 14)], fill=(170, 164, 152, 255))
    for y in (19, 22, 25): ImageDraw.Draw(im).line([(21, y), (26, y)], fill=(200, 194, 180, 255))
    t[E + "skeleton/skeleton.png"] = png(im)
    # pig: bubblegum pink
    im = Image.new("RGBA", (64, 32), (0, 0, 0, 0)); pink = (255, 190, 205)
    paint_box(im, 0, 0, 8, 8, 8, pink); paint_box(im, 16, 16, 4, 3, 1, (255, 150, 170)); paint_box(im, 28, 8, 10, 16, 8, lighten(pink, -4)); paint_box(im, 0, 16, 4, 6, 4, lighten(pink, -10))
    eyes(im, 9, 11, (60, 40, 70)); ImageDraw.Draw(im).rectangle([17, 20, 17, 20], fill=(200, 100, 130, 255)); ImageDraw.Draw(im).rectangle([19, 20, 19, 20], fill=(200, 100, 130, 255))
    t[E + "pig/pig.png"] = png(im)
    # chicken: fluffy white
    im = Image.new("RGBA", (32, 32), (0, 0, 0, 0)); w = (255, 255, 255)
    paint_box(im, 0, 0, 4, 6, 3, w); paint_box(im, 14, 0, 4, 2, 2, (255, 200, 110)); paint_box(im, 14, 4, 2, 2, 2, (255, 130, 140)); paint_box(im, 0, 9, 6, 8, 6, lighten(w, -4))
    paint_box(im, 26, 0, 3, 5, 3, (255, 200, 110)); paint_box(im, 24, 13, 1, 4, 6, lighten(w, -8))
    eyes(im, 3, 4, (50, 50, 90), 2)
    t[E + "chicken.png"] = png(im)
    return t

def more_mobs():
    t = {}; E = "textures/entity/"
    def canvas(w=64, h=32): return Image.new("RGBA", (w, h), (0, 0, 0, 0))
    # cow: cream with soft lilac patches
    im = canvas(); cream, patch = (255, 244, 230), (190, 170, 230)
    paint_box(im, 0, 0, 8, 8, 6, cream); paint_box(im, 22, 0, 1, 3, 1, (255, 255, 255)); paint_box(im, 18, 4, 12, 18, 10, cream); paint_box(im, 0, 16, 4, 12, 4, lighten(cream, -8))
    for box, n in (((18, 14, 46, 32), 40), ((6, 6, 14, 14), 4)): spots(im, box, patch, n, 5)
    ImageDraw.Draw(im).rectangle([7, 12, 10, 13], fill=(255, 200, 190, 255)); eyes(im, 7, 8, (60, 50, 80), 4)
    t[E + "cow/cow.png"] = png(im)
    # sheep: face + body, then a fluffy fur layer
    im = canvas(); face = (255, 224, 214)
    paint_box(im, 0, 0, 6, 6, 8, face); paint_box(im, 28, 8, 8, 16, 6, face); paint_box(im, 0, 16, 4, 12, 4, face)
    eyes(im, 8, 10, (60, 50, 80), 3); t[E + "sheep/sheep.png"] = png(im)
    fur = canvas(); wool = (255, 255, 255)
    paint_box(fur, 0, 0, 6, 6, 6, wool); paint_box(fur, 28, 8, 8, 16, 6, wool); paint_box(fur, 0, 16, 6, 6, 6, lighten(wool, -6))
    spots(fur, (28, 8, 64, 30), (236, 240, 250), 70, 6)
    t[E + "sheep/sheep_fur.png"] = png(fur); t[E + "sheep.png"] = png(im)
    # spider: dusky plum with big glowing-pink eyes
    im = canvas(); sp = (170, 150, 210)
    paint_box(im, 32, 4, 8, 8, 8, sp); paint_box(im, 0, 0, 6, 6, 6, lighten(sp, -10)); paint_box(im, 0, 12, 10, 8, 12, lighten(sp, -6)); paint_box(im, 18, 0, 16, 2, 2, lighten(sp, -16))
    d = ImageDraw.Draw(im); [d.rectangle([x, 14, x + 1, 15], fill=(255, 130, 190, 255)) for x in (42, 45, 48, 51)][:0]; d.rectangle([43, 14, 44, 15], fill=(255, 130, 190, 255)); d.rectangle([48, 14, 49, 15], fill=(255, 130, 190, 255))
    t[E + "spider/spider.png"] = png(im)
    # enderman: deep dusk blue-violet, long and elegant
    im = canvas(); en = (92, 86, 150)
    paint_box(im, 0, 0, 8, 8, 8, en); paint_box(im, 32, 16, 8, 12, 4, lighten(en, -6)); paint_box(im, 56, 0, 2, 30, 2, lighten(en, -12))
    t[E + "enderman/enderman.png"] = png(im)
    # slime: translucent mint jelly with a darker core
    im = canvas(); out = Image.new("RGBA", (64, 32), (0, 0, 0, 0)); paint_box(out, 0, 0, 8, 8, 8, (150, 240, 190)); a = out.getchannel("A").point(lambda v: 170 if v else 0); out.putalpha(a)
    im.alpha_composite(out); paint_box(im, 0, 16, 6, 6, 6, (96, 206, 150)); ImageDraw.Draw(im).rectangle([6, 23, 7, 24], fill=(50, 90, 80, 255)); ImageDraw.Draw(im).rectangle([10, 23, 11, 24], fill=(50, 90, 80, 255))
    t[E + "slime/slime.png"] = png(im)
    return t

def villagers_and_animals():
    t = {}; E = "textures/entity/"
    def canvas(w=64, h=32): return Image.new("RGBA", (w, h), (0, 0, 0, 0))
    # villager (64x64): peachy skin, big soft nose, robe colour by job
    jobs = {"villager": ((196, 170, 140), None), "farmer": ((255, 226, 130), (130, 200, 120)), "librarian": ((250, 246, 255), (190, 170, 230)),
            "priest": ((200, 160, 240), (255, 244, 200)), "smith": ((120, 128, 160), (70, 76, 104)), "butcher": ((255, 255, 255), (255, 150, 150)),
            "cleric": ((200, 160, 240), (255, 244, 200)), "nitwit": ((150, 220, 160), (110, 190, 130)), "fletcher": ((200, 230, 170), (150, 190, 120)),
            "cartographer": ((190, 215, 250), (140, 170, 230)), "armorer": ((170, 176, 196), (110, 116, 140)), "fisherman": ((150, 210, 240), (110, 170, 210)),
            "shepherd": ((240, 220, 200), (200, 180, 160)), "toolsmith": ((176, 184, 200), (120, 128, 150)), "weaponsmith": ((160, 164, 184), (100, 104, 128)),
            "mason": ((220, 196, 160), (180, 156, 120)), "leatherworker": ((230, 170, 130), (180, 120, 90))}
    for job, (robe, trim) in jobs.items():
        im = canvas(64, 64); skin = (255, 214, 190)
        paint_box(im, 0, 0, 8, 10, 8, skin); paint_box(im, 24, 0, 2, 4, 2, lighten(skin, -14)); paint_box(im, 16, 20, 8, 12, 6, robe)
        paint_box(im, 44, 22, 4, 8, 4, robe); paint_box(im, 0, 22, 4, 12, 4, lighten(robe, -14)); paint_box(im, 0, 38, 8, 20, 6, lighten(robe, -4))
        d = ImageDraw.Draw(im); d.rectangle([9, 14, 10, 15], fill=(110, 190, 140, 255)); d.rectangle([13, 14, 14, 15], fill=(110, 190, 140, 255))
        d.line([(9, 13), (14, 13)], fill=(150, 110, 100, 255))
        if trim: d.line([(24, 21), (24, 31)], fill=trim + (255,)); d.line([(16, 26), (35, 26)], fill=trim + (255,))
        for path in (f"villager/{job}.png", f"villager2/{job}.png"): t[E + path] = png(im)
    # wolf: silvery cream; tame wolves get a soft peach tint, angry ones rosy eyes
    for name, base, eye in (("wolf", (240, 240, 250), (60, 60, 90)), ("wolf_tame", (250, 236, 230), (60, 60, 90)), ("wolf_angry", (250, 220, 224), (230, 80, 100))):
        im = canvas(); 
        paint_box(im, 0, 0, 6, 6, 4, base); paint_box(im, 16, 14, 2, 2, 1, lighten(base, -12)); paint_box(im, 0, 10, 3, 3, 4, lighten(base, -6)); paint_box(im, 18, 14, 6, 9, 6, base)
        paint_box(im, 21, 0, 8, 6, 7, lighten(base, 6)); paint_box(im, 0, 18, 2, 8, 2, lighten(base, -10)); paint_box(im, 9, 18, 2, 8, 2, base)
        d = ImageDraw.Draw(im); d.rectangle([5, 6, 6, 7], fill=eye + (255,)); d.rectangle([9, 6, 10, 7], fill=eye + (255,)); d.rectangle([5, 10, 5, 10], fill=(70, 60, 90, 255))
        t[E + f"wolf/{name}.png"] = png(im)
    return t

def lava_frames(n=32, size=16):
    """warm coral lava that loops: slow glowing blobs drifting, opaque"""
    strip = Image.new("RGBA", (size, size * n)); px = strip.load()
    for f in range(n):
        ph = 2 * math.pi * f / n
        for y in range(size):
            for x in range(size):
                v = (math.sin(2 * math.pi * x / size * 2 + ph) + math.sin(2 * math.pi * y / size * 2 - ph) + math.sin(2 * math.pi * (x + y) / size + ph)) / 3
                k = round((.5 + .5 * v) * 3) / 3
                px[x, f * size + y] = (255, int(70 + 150 * k), int(20 + 60 * k), 255)
    return strip

def fire_frames(n=32, size=16, seed=0):
    strip = Image.new("RGBA", (size, size * n)); px = strip.load()
    for f in range(n):
        ph = 2 * math.pi * f / n
        for x in range(size):
            h = 9 + 5 * math.sin(2 * math.pi * x / size * 2 + ph + seed) + 2 * math.sin(2 * math.pi * x / size * 5 - 2 * ph)
            for y in range(size):
                up = size - 1 - y
                if up <= h:
                    k = up / max(h, 1)
                    col = (255, int(236 - 100 * k), int(150 - 90 * k), 255 if k < .85 else int(255 * (1 - (k - .85) / .15)))
                    px[x, f * size + y] = col
    return strip

def extra_creatures():
    t = {}; E = "textures/entity/"
    def canvas(w=64, h=32): return Image.new("RGBA", (w, h), (0, 0, 0, 0))
    # cats: eleven soft coats (Java-style layout)
    coats = {"tabby": (236, 190, 140), "black": (96, 100, 124), "all_black": (80, 84, 108), "red": (255, 176, 120), "siamese": (250, 236, 220), "british": (190, 200, 220),
             "calico": (255, 240, 226), "persian": (255, 248, 236), "ragdoll": (240, 236, 250), "white": (255, 255, 255), "jellie": (200, 200, 214)}
    for name, c in coats.items():
        im = canvas(); dark = lighten(c, -30)
        paint_box(im, 0, 0, 5, 4, 5, c); paint_box(im, 0, 24, 3, 2, 2, (255, 190, 200)); paint_box(im, 0, 10, 1, 1, 2, c); paint_box(im, 6, 10, 1, 1, 2, c)
        paint_box(im, 20, 0, 4, 16, 6, c); paint_box(im, 0, 15, 1, 8, 1, dark); paint_box(im, 4, 15, 1, 8, 1, dark); paint_box(im, 8, 13, 2, 6, 2, c); paint_box(im, 40, 0, 2, 10, 2, c)
        d = ImageDraw.Draw(im); d.point((6, 6), fill=(90, 190, 140, 255)); d.point((9, 6), fill=(90, 190, 140, 255))
        if name in ("tabby", "calico", "jellie"): spots(im, (20, 6, 40, 22), dark, 18, 7)
        t[E + f"cat/{name}.png"] = png(im)
    # horses (64x64, Java layout): soft coats with a pale mane
    horses = {"white": (252, 252, 255), "creamy": (255, 236, 200), "chestnut": (236, 160, 120), "brown": (206, 150, 110), "black": (110, 114, 140), "gray": (200, 206, 220), "darkbrown": (170, 120, 96)}
    for name, c in horses.items():
        im = canvas(64, 64); mane = lighten(c, -30) if name != "white" else (226, 230, 244)
        paint_box(im, 0, 13, 6, 5, 7, c); paint_box(im, 0, 25, 4, 5, 5, lighten(c, -8)); paint_box(im, 19, 16, 2, 3, 1, c); paint_box(im, 0, 35, 4, 12, 7, c); paint_box(im, 58, 0, 2, 16, 4, mane)
        paint_box(im, 0, 32, 10, 10, 22, c); paint_box(im, 42, 36, 4, 14, 4, mane); paint_box(im, 48, 21, 4, 11, 4, lighten(c, -10)); paint_box(im, 48, 21, 4, 11, 4, lighten(c, -10))
        d = ImageDraw.Draw(im); d.point((9, 16), fill=(60, 50, 80, 255)); d.point((13, 16), fill=(60, 50, 80, 255))
        t[E + f"horse2/horse_{name}.png"] = png(im); t[E + f"horse/horse_{name}.png"] = png(im)
    # mooshroom: strawberry red or caramel brown with cream spots (cow layout)
    for name, c in (("mooshroom", (255, 150, 160)), ("brown_mooshroom", (214, 166, 130))):
        im = canvas(); paint_box(im, 0, 0, 8, 8, 6, c); paint_box(im, 22, 0, 1, 3, 1, (255, 255, 255)); paint_box(im, 18, 4, 12, 18, 10, c); paint_box(im, 0, 16, 4, 12, 4, lighten(c, -8))
        spots(im, (18, 4, 64, 32), (255, 250, 240), 60, 9); eyes(im, 7, 8, (60, 50, 80), 4); t[E + f"cow/{name}.png"] = png(im)
    # iron golem (128x128)
    im = canvas(128, 128); st = (214, 224, 240)
    paint_box(im, 0, 0, 8, 10, 8, st); paint_box(im, 24, 0, 2, 4, 2, lighten(st, -16)); paint_box(im, 0, 40, 18, 12, 11, st); paint_box(im, 60, 21, 4, 30, 6, lighten(st, -8)); paint_box(im, 37, 0, 6, 16, 5, lighten(st, -14))
    ImageDraw.Draw(im).rectangle([9, 12, 10, 13], fill=(230, 90, 100, 255)); ImageDraw.Draw(im).rectangle([14, 12, 15, 13], fill=(230, 90, 100, 255))
    spots(im, (0, 40, 60, 80), (150, 220, 160), 50, 11)
    t[E + "iron_golem/iron_golem.png"] = png(im)
    # husk and drowned (zombie layout)
    for name, skin, cloth in (("husk", (240, 214, 160), (222, 196, 150)), ("drowned", (150, 226, 226), (110, 190, 220))):
        im = canvas(64, 64); paint_box(im, 0, 0, 8, 8, 8, skin); paint_box(im, 16, 16, 8, 12, 4, cloth); paint_box(im, 40, 16, 4, 12, 4, skin); paint_box(im, 32, 48, 4, 12, 4, skin)
        paint_box(im, 0, 16, 4, 12, 4, lighten(cloth, -12)); paint_box(im, 16, 48, 4, 12, 4, lighten(cloth, -12)); eyes(im, 9, 12, (70, 90, 110))
        t[E + f"zombie/{name}.png"] = png(im)
    # lava and fire
    t["textures/blocks/lava_still.png"] = png(lava_frames()); t["textures/blocks/lava_flow.png"] = png(lava_frames(32, 32))
    t["textures/blocks/fire_0.png"] = png(fire_frames(seed=0)); t["textures/blocks/fire_1.png"] = png(fire_frames(seed=2))
    return t

def rest_of_mobs():
    t = {}; E = "textures/entity/"
    def canvas(w=64, h=32): return Image.new("RGBA", (w, h), (0, 0, 0, 0))
    def put(path, im, *more):
        for pp in (path,) + more: t[E + pp] = png(im)
    # donkey and mule (horse layout)
    for name, c in (("donkey", (190, 196, 214)), ("mule", (206, 170, 150))):
        im = canvas(64, 64); mane = lighten(c, -28)
        paint_box(im, 0, 13, 6, 5, 7, c); paint_box(im, 0, 25, 4, 5, 5, lighten(c, -8)); paint_box(im, 19, 16, 2, 7, 1, c); paint_box(im, 0, 35, 4, 12, 7, c)
        paint_box(im, 58, 0, 2, 16, 4, mane); paint_box(im, 0, 32, 10, 10, 22, c); paint_box(im, 42, 36, 4, 14, 4, mane); paint_box(im, 48, 21, 4, 11, 4, lighten(c, -10))
        put(f"horse2/{name}.png", im, f"horse/{name}.png")
    # rabbits
    for name, c in {"brown": (214, 170, 130), "white": (255, 255, 255), "black": (110, 114, 140), "gold": (250, 214, 140), "salt": (230, 224, 220), "white_splotched": (255, 250, 246)}.items():
        im = canvas(); dk_ = lighten(c, -16)
        paint_box(im, 0, 0, 6, 5, 10, c); paint_box(im, 32, 0, 5, 4, 5, c); paint_box(im, 52, 0, 2, 5, 1, c); paint_box(im, 58, 0, 2, 5, 1, c); paint_box(im, 52, 6, 2, 2, 1, (255, 255, 255))
        paint_box(im, 30, 15, 2, 4, 2, dk_); paint_box(im, 16, 15, 2, 4, 2, dk_); paint_box(im, 8, 15, 2, 7, 2, dk_); paint_box(im, 0, 15, 2, 7, 2, dk_); paint_box(im, 26, 24, 2, 1, 2, dk_); paint_box(im, 8, 24, 2, 1, 2, dk_)
        d = ImageDraw.Draw(im); d.point((38, 6), fill=(60, 50, 80, 255)); d.point((41, 6), fill=(60, 50, 80, 255)); d.point((39, 9), fill=(255, 150, 170, 255))
        if name == "white_splotched": spots(im, (0, 0, 20, 16), (140, 130, 150), 30, 13)
        put(f"rabbit/{name}.png", im)
    # foxes (48x32 layout)
    for name, c, belly in (("fox", (255, 190, 130), (255, 250, 240)), ("snow_fox", (250, 252, 255), (240, 246, 255))):
        im = canvas(48, 32)
        paint_box(im, 1, 5, 8, 6, 6, c); paint_box(im, 8, 1, 2, 1, 1, dk(c)); paint_box(im, 15, 1, 2, 1, 1, dk(c)); paint_box(im, 6, 18, 4, 2, 3, (70, 60, 80))
        paint_box(im, 24, 15, 6, 11, 6, c); paint_box(im, 13, 24, 2, 6, 2, dk(c)); paint_box(im, 30, 0, 4, 9, 5, belly)
        d = ImageDraw.Draw(im); d.point((9, 12), fill=(60, 50, 80, 255)); d.point((13, 12), fill=(60, 50, 80, 255))
        put(f"fox/{name}.png", im)
    # squid
    im = canvas(); sq = (150, 190, 250)
    paint_box(im, 0, 0, 12, 16, 12, sq); paint_box(im, 48, 0, 2, 18, 2, lighten(sq, -14)); eyes(im, 14, 20, (50, 60, 110), 5); put("squid/squid.png", im, "squid.png")
    # bat
    im = canvas(64, 64); b = (170, 150, 210)
    paint_box(im, 0, 0, 6, 6, 6, b); paint_box(im, 24, 0, 3, 4, 1, lighten(b, 8)); paint_box(im, 0, 16, 6, 12, 6, lighten(b, -6)); paint_box(im, 42, 0, 6, 12, 1, lighten(b, -12)); paint_box(im, 24, 16, 8, 12, 1, lighten(b, -18))
    ImageDraw.Draw(im).rectangle([7, 8, 8, 9], fill=(255, 130, 190, 255)); put("bat.png", im, "bat/bat.png")
    # snow golem
    im = canvas(64, 64)
    paint_box(im, 0, 0, 8, 8, 8, (255, 255, 255)); paint_box(im, 0, 16, 10, 10, 10, (250, 252, 255)); paint_box(im, 0, 36, 12, 12, 12, (245, 249, 255)); paint_box(im, 32, 0, 12, 2, 2, (206, 160, 120))
    d = ImageDraw.Draw(im); d.rectangle([9, 10, 10, 11], fill=(60, 60, 100, 255)); d.rectangle([13, 10, 14, 11], fill=(60, 60, 100, 255))
    put("snow_golem.png", im, "snowman.png")
    # blaze
    im = canvas(); bl = (255, 214, 120)
    paint_box(im, 0, 0, 8, 8, 8, bl); paint_box(im, 0, 16, 2, 8, 2, (255, 236, 160)); eyes(im, 9, 12, (200, 90, 60)); put("blaze.png", im)
    # skeleton cousins
    for name, c in (("wither_skeleton", (110, 116, 150)), ("stray", (200, 232, 250))):
        im = canvas()
        paint_box(im, 0, 0, 8, 8, 8, c); paint_box(im, 16, 16, 8, 12, 4, lighten(c, -8)); paint_box(im, 40, 16, 2, 12, 2, c); paint_box(im, 0, 16, 2, 12, 2, c); eyes(im, 9, 12, (50, 56, 90))
        put(f"skeleton/{name}.png", im)
    return t

def armor_textures():
    """worn armour, two layers per material: _1 = helmet, chestplate, arms, boots; _2 = leggings and belt"""
    t = {}; M = "textures/models/armor/"
    for name, c in {"iron": METAL["iron"], "gold": METAL["golden"], "diamond": METAL["diamond"], "chainmail": (210, 216, 230), "netherite": METAL["netherite"], "leather": (214, 150, 110)}.items():
        e, hi = dk(c), lighten(c, 18)
        for layer in (1, 2):
            im = Image.new("RGBA", (64, 32), (0, 0, 0, 0))
            if layer == 1:
                paint_box(im, 0, 0, 8, 8, 8, c, edge=e); paint_box(im, 16, 16, 8, 12, 4, c, edge=e); paint_box(im, 40, 16, 4, 12, 4, c, edge=e)
                paint_box(im, 0, 16, 4, 12, 4, lighten(c, -8), edge=e)
                d = ImageDraw.Draw(im); d.rectangle([10, 13, 13, 15], fill=(0, 0, 0, 0))                  # the face opening on the helmet
                d.line([(20, 20), (20, 27)], fill=hi + (255,)); d.line([(0, 26), (15, 26)], fill=dk(c) + (255,))   # chest ridge, boot soles
            else:
                paint_box(im, 16, 16, 8, 12, 4, lighten(c, -6), edge=e); paint_box(im, 0, 16, 4, 12, 4, c, edge=e)
                d = ImageDraw.Draw(im); d.line([(20, 17), (27, 17)], fill=hi + (255,)); d.line([(16, 19), (31, 19)], fill=e + (255,))   # belt
            t[f"{M}{name}_{layer}.png"] = png(im)
    return t

# ---- water, sun, moon, clouds ----
def tile_noise(size, blur, seed):
    """seamless soft noise (grey 0..255): random dots, tiled 3x3, blurred, centre cropped"""
    r = random.Random(seed)
    base = Image.new("L", (size, size))
    base.putdata([r.randint(0, 255) for _ in range(size * size)])
    big = Image.new("L", (size * 3, size * 3))
    for i in range(3):
        for j in range(3): big.paste(base, (i * size, j * size))
    big = big.filter(ImageFilter.GaussianBlur(blur))
    c = big.crop((size, size, size * 2, size * 2))
    lo, hi = min(c.getdata()), max(c.getdata())
    return c.point(lambda v: int((v - lo) * 255 / max(1, hi - lo)))

def water_frames(n=32, size=16):
    """light, glittery water that loops: sine ripples drifting one full wavelength over the frames (tinted by the biome water colour)"""
    strip = Image.new("RGBA", (size, size * n))
    px = strip.load()
    for f in range(n):
        ph = 2 * math.pi * f / n
        for y in range(size):
            for x in range(size):
                v = (math.sin(2 * math.pi * x / size * 2 + ph) + math.sin(2 * math.pi * y / size + ph * 2) + math.sin(2 * math.pi * (x + y) / size + ph)) / 3
                k = round((0.5 + 0.5 * v) * 3) / 3
                g = int(150 + 105 * k)
                px[x, f * size + y] = (g - 20, g, 255, 205 + int(40 * k))
    return strip

def sun_img(size=32):
    ss = 8; big = size * ss
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0)); px = im.load(); c = big / 2
    for y in range(big):
        for x in range(big):
            d = math.hypot(x - c, y - c) / c
            if d < 0.55: px[x, y] = (255, 244, 170, 255)
            elif d < 0.72: px[x, y] = (255, 214, 70, 255)
            elif d < 1.0 and (int(math.atan2(y - c, x - c) / (math.pi / 8)) % 2 == 0): px[x, y] = (255, 190, 50, 255)
    return im.resize((size, size), Image.NEAREST)

def moon_sheet():
    sheet = Image.new("RGBA", (128, 64), (0, 0, 0, 0))
    ss = 4; S = 32 * ss
    for k in range(8):
        a = k * math.pi / 4
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); px = im.load(); c = S / 2; R = S * 0.38
        for y in range(S):
            for x in range(S):
                nx, ny = (x - c) / R, (y - c) / R
                if nx * nx + ny * ny > 1: continue
                xt = math.cos(a) * math.sqrt(max(0, 1 - ny * ny))
                side = 1 if k >= 5 else -1                     # waxing: lit on the right; waning: on the left
                lit = (side * nx >= -xt) if k not in (0, 4) else (k == 0)
                px[x, y] = ((255, 252, 230, 255) if (nx * 7 + ny * 3) % 1.7 > .3 else (236, 232, 206, 255)) if lit else (110, 130, 180, 90)
        sheet.alpha_composite(im.resize((32, 32), Image.NEAREST), ((k % 4) * 32, (k // 4) * 32))
    return sheet

def clouds_img(size=256):
    n = tile_noise(size, 14, 11)
    out = Image.new("RGBA", (size, size))
    out.putdata([(255, 255, 255, 0) if v < 135 else ((255, 255, 255, 255) if v < 185 else (232, 240, 255, 255)) for v in n.getdata()])
    return out

def sky_textures():
    t = {"textures/blocks/water_still.png": png(water_frames()),
         "textures/environment/sun.png": png(sun_img()),
         "textures/environment/moon_phases.png": png(moon_sheet()),
         "textures/environment/clouds.png": png(clouds_img()),
         "textures/flipbook_textures.json": json.dumps([
             {"flipbook_texture": "textures/blocks/water_still", "atlas_tile": "water_still", "ticks_per_frame": 3,
              "frames": list(range(32))},
             {"flipbook_texture": "textures/blocks/lava_still", "atlas_tile": "lava_still", "ticks_per_frame": 6, "frames": list(range(32))},
             {"flipbook_texture": "textures/blocks/lava_flow", "atlas_tile": "lava_flow", "ticks_per_frame": 4, "frames": list(range(32))},
             {"flipbook_texture": "textures/blocks/fire_0", "atlas_tile": "fire_0", "ticks_per_frame": 2, "frames": list(range(32))},
             {"flipbook_texture": "textures/blocks/fire_1", "atlas_tile": "fire_1", "ticks_per_frame": 2, "frames": list(range(32))},
             {"flipbook_texture": "textures/blocks/water_flow", "atlas_tile": "water_flow", "ticks_per_frame": 2,
              "frames": list(range(32))}]).encode()}
    return t

def build(out, ver):
    out.mkdir(parents=True, exist_ok=True)
    t = textures()
    rp = {k: v for k, v in t.items()}
    rp["manifest.json"] = json.dumps({"format_version": 2,
        "header": {"name": "Brighter Visuals", "description": "A realistic, beautiful look for Brighter Visuals Experience", "uuid": uid("rp"), "version": ver, "min_engine_version": [1, 21, 100]},
        "modules": [{"type": "resources", "uuid": uid("rp/m"), "version": ver}],
        "capabilities": ["pbr"]}, indent=2).encode()
    rp["pack_icon.png"] = (HERE / "pack_icon.png").read_bytes()
    rp["textures/item_texture.json"] = json.dumps({"resource_pack_name": "bve", "texture_name": "atlas.items",
        "texture_data": {"bve_help": {"textures": "textures/items/bve_help"}}}).encode()
    rp["biomes_client.json"] = json.dumps({"biomes": {"default": {
        "water_surface_color": "#3A86DC", "water_fog_color": "#2C66B0", "water_surface_transparency": 0.7,
        "sky_color": "#7FB2EE"}}}, indent=2).encode()
    bp = {"manifest.json": json.dumps({"format_version": 2,
        "header": {"name": "Brighter Visuals Experience", "description": "Spawn box, whitelist door, starter chest and Help item", "uuid": uid("bp"), "version": ver, "min_engine_version": [1, 21, 100]},
        "modules": [{"type": "script", "language": "javascript", "uuid": uid("bp/m"), "entry": "scripts/main.js", "version": ver}],
        "dependencies": [{"uuid": uid("rp"), "version": ver},
                         {"module_name": "@minecraft/server", "version": "2.0.0"},
                         {"module_name": "@minecraft/server-ui", "version": "2.0.0"}]}, indent=2).encode(),
        "pack_icon.png": rp["pack_icon.png"]}
    for p in (HERE / "src" / "bp").rglob("*"):
        if p.is_file(): bp[str(p.relative_to(HERE / "src" / "bp"))] = p.read_bytes()
    def z(files):
        b = BytesIO()
        with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as zf:
            for n in sorted(files): zf.writestr(zipfile.ZipInfo(n, (2026, 1, 1, 0, 0, 0)), files[n], zipfile.ZIP_DEFLATED)
        return b.getvalue()
    with zipfile.ZipFile(out / "BVE.mcaddon", "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("BVE_RP.mcpack", z(rp)); zf.writestr("BVE_BP.mcpack", z(bp))
    print("wrote", out / "BVE.mcaddon")

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--out", default=str(HERE / "dist"))
    ap.add_argument("--version", nargs=3, type=int, default=[1, 0, 0])
    ap.add_argument("--vanilla", help="path to Mojang's resource_pack/textures (from github.com/Mojang/bedrock-samples): use Minecraft's own art with richer colour instead of the pack's drawn textures")
    a = ap.parse_args()
    if a.vanilla: VANILLA = a.vanilla
    build(Path(a.out), a.version)
