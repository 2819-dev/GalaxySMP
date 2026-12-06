#!/usr/bin/env python3
"""Builds BVE.mcaddon (resource pack + behavior pack) for Brighter Visuals Experience.
    python3 build_bve.py [--out dist] [--version 1 0 0]
Textures are drawn here (bright, soft, smooth); no vanilla art is copied."""
import argparse, json, random, uuid, zipfile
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

def rounded(size, r, fill, outline=None, scale=8):
    w, h = size
    big = Image.new("RGBA", (w * scale, h * scale), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    d.rounded_rectangle([0, 0, w * scale - 1, h * scale - 1], r * scale, fill=fill, outline=outline, width=scale if outline else 0)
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
    t[B + "water_still.png"] = png(tex((255, 255, 255), 6))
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
    t["textures/ui/selected_hotbar_slot.png"] = png(rounded((24, 24), 8, (255, 255, 255, 0), (88, 190, 255, 255), 4))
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
