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

def tex(base, jitter=10, size=16, pattern=None):
    im = Image.new("RGBA", (size, size), base + (255,))
    px = im.load()
    for x in range(size):
        for y in range(size):
            j = rnd.randint(-jitter, jitter)
            c = tuple(max(0, min(255, v + j)) for v in base)
            px[x, y] = c + (255,)
    if pattern: pattern(ImageDraw.Draw(im), size)
    return im.filter(ImageFilter.GaussianBlur(0.4))

def rounded(size, r, fill, outline=None, scale=8, width=1):
    w, h = size
    big = Image.new("RGBA", (w * scale, h * scale), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    d.rounded_rectangle([0, 0, w * scale - 1, h * scale - 1], r * scale, fill=fill, outline=outline, width=scale * width if outline else 0)
    return big.resize((w, h), Image.LANCZOS)

def textures():
    t = {}
    B = "textures/blocks/"
    t[B + "dirt.png"] = png(tex((196, 150, 108)))
    t[B + "stone.png"] = png(tex((200, 206, 218), 8))
    t[B + "cobblestone.png"] = png(tex((184, 192, 206), 14))
    t[B + "sand.png"] = png(tex((250, 232, 180), 6))
    t[B + "planks_oak.png"] = png(tex((236, 200, 140), 6))
    t[B + "log_oak.png"] = png(tex((190, 146, 98), 8))
    t[B + "log_oak_top.png"] = png(tex((236, 200, 140), 6))
    t[B + "leaves_oak.png"] = png(tex((255, 255, 255), 14))      # tinted by the foliage colour map
    t[B + "grass_top.png"] = png(tex((255, 255, 255), 10))       # tinted by the grass colour map
    # colour maps: bright minty grass and leaves, one gradient each
    for name, a, b in (("grass", (150, 235, 120), (110, 215, 150)), ("foliage", (120, 225, 130), (90, 205, 160))):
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
    return t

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
                k = 0.5 + 0.5 * v
                g = int(214 + 41 * k)
                px[x, f * size + y] = (g - 8, g, 255, 200 + int(40 * k))
    return strip

def sun_img(size=32):
    ss = 8; big = size * ss
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0)); px = im.load(); c = big / 2
    for y in range(big):
        for x in range(big):
            d = math.hypot(x - c, y - c) / c
            if d < 0.55: px[x, y] = (255, 250, 220, 255)
            elif d < 1.0:
                a = (1 - (d - 0.55) / 0.45) ** 2
                px[x, y] = (255, 214, 120, int(200 * a))
    return im.resize((size, size), Image.LANCZOS)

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
                px[x, y] = (255, 252, 238, 255) if lit else (150, 170, 205, 70)
        sheet.alpha_composite(im.resize((32, 32), Image.LANCZOS), ((k % 4) * 32, (k // 4) * 32))
    return sheet

def clouds_img(size=256):
    n = tile_noise(size, 14, 11)
    out = Image.new("RGBA", (size, size))
    out.putdata([(255, 255, 255, 0 if v < 135 else min(235, 90 + (v - 135) * 3)) for v in n.getdata()])
    return out

def sky_textures():
    t = {"textures/blocks/water_still.png": png(water_frames()),
         "textures/environment/sun.png": png(sun_img()),
         "textures/environment/moon_phases.png": png(moon_sheet()),
         "textures/environment/clouds.png": png(clouds_img()),
         "textures/flipbook_textures.json": json.dumps([
             {"flipbook_texture": "textures/blocks/water_still", "atlas_tile": "water_still", "ticks_per_frame": 3,
              "frames": list(range(32))}]).encode()}
    return t

def build(out, ver):
    out.mkdir(parents=True, exist_ok=True)
    t = textures()
    rp = {k: v for k, v in t.items()}
    rp["manifest.json"] = json.dumps({"format_version": 2,
        "header": {"name": "Brighter Visuals", "description": "A bright, soft look for Brighter Visuals Experience", "uuid": uid("rp"), "version": ver, "min_engine_version": [1, 21, 100]},
        "modules": [{"type": "resources", "uuid": uid("rp/m"), "version": ver}]}, indent=2).encode()
    rp["pack_icon.png"] = rp["textures/items/bve_help.png"]
    rp["textures/item_texture.json"] = json.dumps({"resource_pack_name": "bve", "texture_name": "atlas.items",
        "texture_data": {"bve_help": {"textures": "textures/items/bve_help"}}}).encode()
    rp["biomes_client.json"] = json.dumps({"biomes": {"default": {
        "water_surface_color": "#5CCBFF", "water_fog_color": "#9BE3FF", "water_surface_transparency": 0.7,
        "sky_color": "#8FD3FF"}}}, indent=2).encode()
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
    ap.add_argument("--version", nargs=3, type=int, default=[1, 0, 0]); a = ap.parse_args()
    build(Path(a.out), a.version)
