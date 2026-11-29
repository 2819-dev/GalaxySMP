#!/usr/bin/env python3
"""Builds a Network Server add-on: a file (.mcaddon) to import into a world, a Realm or a server that can't run plugins.

    python3 build_addon.py --name "Retro Games" --owner SomePlayer123 --logo logo.png --ranks ranks.json [--out dir]
                           [--phone-down 24] [--height 10] [--pixel] [--owner-label "SERVER OWNER"]

What's inside the .mcaddon:
  RetroGames_RP   the network logo in the top-right corner (a little lower on phones and tablets, under the hunger bar)
  RetroGames_BP   rank tags above players' heads, and the rainbow SERVER OWNER role for the server's own owner
                  (Minecraft's stable scripting: no experiments to switch on)
And next to it, optional:
  RetroGames_Chat_Tags.mcpack   "[TAG] name: message" in chat (Minecraft still calls that part of scripting a beta,
                  so the world needs its "Beta APIs" experiment on, and the pack follows the game's beta version: --beta-version)

--ranks is the snapshot made by export_ranks.mjs (GalaxySMP's ranks and Galaxy+/Pro+ tags at one moment). A plugin can ask
galaxymc.us live; an add-on can't, so rebuild it to catch up with new ranks.
"""
import argparse
import ast
import io
import json
import re
import subprocess
import sys
import tempfile
import uuid
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "logo-pack"))
import build_logo_pack as logo_pack  # noqa: E402

RANKS_PY = HERE.parent.parent / "endstone-plugin" / "src" / "endstone_galaxylink" / "ranks.py"
NAMESPACE = uuid.UUID("0b7e6d2a-4c91-4f58-8a3d-6e1f9c2b7d40")   # GalaxySMP Network add-ons
SCRIPT_MODULE = "@minecraft/server"
MIN_ENGINE = [1, 21, 100]


def slug(name):
    return re.sub(r"[^A-Za-z0-9]+", "", name) or "Server"


def uid(key, purpose):
    return str(uuid.uuid5(NAMESPACE, f"{key}/{purpose}"))


def literal(name):
    """A plain dict/list (GRADIENTS, HEX) out of ranks.py, without importing the plugin."""
    tree = ast.parse(RANKS_PY.read_text("utf-8"))
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == name for t in node.targets):
            return ast.literal_eval(node.value)
    raise SystemExit(f"{name} not found in {RANKS_PY}")


def config_js(owner, owner_label, ranks, generated):
    chains = {k: v[1] for k, v in literal("GRADIENTS").items()}
    used = {r.get("gradient") for r in ranks.values() if r.get("gradient")} | {"rainbow"}
    missing = used - set(chains)
    if missing:
        raise SystemExit(f"Unknown gradient(s) in the ranks file: {', '.join(sorted(missing))}")
    cfg = {
        "owner": owner,
        "ownerLabel": owner_label,
        "snapshot": generated,
        "ranks": {k: {"prefix": v["prefix"], "color": v.get("color") or "f", "gradient": v.get("gradient")} for k, v in sorted(ranks.items())},
        "gradients": {k: chains[k] for k in sorted(used)},
    }
    return ("// Made by build_addon.py. The owner and the GalaxySMP ranks as they were on " + generated + ".\n"
            "export const CONFIG = " + json.dumps(cfg, indent=2, ensure_ascii=False) + ";\n")


def script_manifest(key, title, description, purpose, entry, version, module_version):
    return {
        "format_version": 2,
        "header": {"name": title, "description": description, "uuid": uid(key, purpose), "version": version, "min_engine_version": MIN_ENGINE},
        "modules": [{"type": "script", "language": "javascript", "uuid": uid(key, purpose + "/module"), "entry": entry, "version": version}],
        "dependencies": [{"module_name": SCRIPT_MODULE, "version": module_version}],
    }


def zip_folder(files, folder):
    """{path: bytes} -> {folder/path: bytes}"""
    return {f"{folder}/{p}": data for p, data in files.items()}


def write_zip(path, files):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name in sorted(files):
            z.writestr(zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0)), files[name], zipfile.ZIP_DEFLATED)


# ---------- a picture of how the tags will look ----------
def minecraft_text_lines(text):
    """'§c[A]§r\\n§fName' -> [[(char, colour hex, bold), ...] per line]  (the game's colour codes)."""
    hexes = literal("HEX")
    lines, line, colour, bold = [], [], "#FFFFFF", False
    i = 0
    while i < len(text):
        ch = text[i]
        if ch == "§" and i + 1 < len(text):
            code = text[i + 1]
            if code == "r":
                colour, bold = "#FFFFFF", False
            elif code == "l":
                bold = True
            elif code in hexes:
                colour, bold = hexes[code], False
            i += 2
            continue
        if ch == "\n":
            lines.append(line)
            line = []
        else:
            line.append((ch, colour, bold))
        i += 1
    lines.append(line)
    return lines


def preview_tags(path, samples, name):
    """samples: [(player, name tag text, chat line text)] -> a picture of tags over a night-sky background."""
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 20)
    bold = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf", 20)
    row_h, pad = 92, 22
    img = Image.new("RGB", (1000, pad * 2 + 54 + row_h * len(samples)), (24, 28, 52))
    d = ImageDraw.Draw(img)
    d.text((pad, 14), f"{name}: how rank tags look (a drawing, not a screenshot)", fill=(200, 205, 230), font=font)
    y = 54
    for who, tag, chat in samples:
        d.rectangle([pad, y, 1000 - pad, y + row_h - 8], fill=(14, 17, 34))
        tl = minecraft_text_lines(tag)
        for li, line in enumerate(tl):                       # over the head: centred in the left half
            w = sum(d.textlength(c, font=bold if b else font) for c, _, b in line)
            x = pad + 12 + max(0, (300 - w) / 2)
            for c, col, b in line:
                d.text((x, y + 8 + li * 26), c, fill=col, font=bold if b else font)
                x += d.textlength(c, font=bold if b else font)
        x = pad + 340                                         # in chat
        cl = minecraft_text_lines(chat)[0]
        for c, col, b in cl:
            d.text((x, y + 30), c, fill=col, font=bold if b else font)
            x += d.textlength(c, font=bold if b else font)
        y += row_h
    img.save(path)


def sample_lines(cfg, fmt, owner, ranks):
    """What the game will show for the owner and one player of each kind of tag: [(player, name tag, chat line)] from format.js itself."""
    pick, seen = [], set()
    for k, v in ranks.items():
        sig = (v["prefix"], v.get("gradient"))
        if sig not in seen and k != re.sub(r"\s+", " ", owner.lower()).strip():
            seen.add(sig)
            pick.append(v.get("gamertag") or k)
    names = [owner] + pick[:7]
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / "package.json").write_text('{"type":"module"}')
        (d / "format.js").write_bytes(fmt)
        (d / "config.js").write_bytes(cfg)
        (d / "run.mjs").write_text(
            "import { makeFormatter } from './format.js'; import { CONFIG } from './config.js';\n"
            "const f = makeFormatter(CONFIG);\n"
            "console.log(JSON.stringify(JSON.parse(process.argv[2]).map((n) => [n, f.nameTagFor(n), f.chatLineFor(n, 'hello everyone!')])));\n")
        res = subprocess.run(["node", str(d / "run.mjs"), json.dumps(names)], capture_output=True, text=True)
        if res.returncode:
            raise SystemExit("node couldn't run format.js:\n" + res.stderr)
        return [tuple(x) for x in json.loads(res.stdout)]


def build(name, owner, logo, ranks_file, out_dir, version, height, pixel, phone_down, owner_label, beta_version, stable_version):
    key = slug(name).lower()
    data = json.loads(Path(ranks_file).read_text("utf-8"))
    ranks, generated = data["ranks"], data.get("generated", "unknown")
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    cfg = config_js(owner, owner_label, ranks, generated).encode()
    fmt = (HERE / "src" / "format.js").read_bytes()
    icon_files, size, trimmed = logo_pack.pack_files(name, logo, version, height, pixel, phone_down)

    # the logo pack (a resource pack)
    rp = dict(icon_files)
    pack_icon = rp["pack_icon.png"]

    # the ranks pack (stable scripting)
    bp = {
        "manifest.json": json.dumps(script_manifest(
            key, f"{name} Ranks", f"Rank tags above players' heads and the {owner_label} role on {name}", "bp", "scripts/main.js", version, stable_version), indent=2).encode(),
        "pack_icon.png": pack_icon,
        "scripts/main.js": (HERE / "src" / "main.js").read_bytes(),
        "scripts/format.js": fmt,
        "scripts/config.js": cfg,
    }
    # the chat pack (beta scripting)
    chat = {
        "manifest.json": json.dumps(script_manifest(
            key, f"{name} Chat Tags (needs Beta APIs)", f"[TAG] name: message in chat on {name}. Needs the world's Beta APIs experiment.", "chat", "scripts/chat.js", version, beta_version), indent=2).encode(),
        "pack_icon.png": pack_icon,
        "scripts/chat.js": (HERE / "src" / "chat.js").read_bytes(),
        "scripts/format.js": fmt,
        "scripts/config.js": cfg,
    }

    base = slug(name)
    addon = out / f"{base}.mcaddon"
    write_zip(addon, {**zip_folder(rp, f"{base}_RP"), **zip_folder(bp, f"{base}_BP")})
    chat_pack = out / f"{base}_Chat_Tags.mcpack"
    write_zip(chat_pack, chat)

    # pictures: where the logo sits (desktop, touch) and how the tags look
    logo_pack.mockup(trimmed, size[1], out / f"{base}_logo_desktop.png", name)
    if phone_down is not None:
        logo_pack.mockup_touch(trimmed, size[1], phone_down, out / f"{base}_logo_phone.png", name)
    guide = (HERE / "ADDON_GUIDE.txt").read_text("utf-8")
    for k, v in {"{{SERVER}}": name, "{{OWNER}}": owner, "{{OWNER_LABEL}}": owner_label, "{{DATE}}": generated, "{{FILE}}": addon.name,
                 "{{CHAT_FILE}}": chat_pack.name, "{{BASE}}": base}.items():
        guide = guide.replace(k, v)
    (out / f"{base}_GUIDE.txt").write_text(guide, "utf-8")
    preview_tags(out / f"{base}_rank_tags.png", sample_lines(cfg, fmt, owner, ranks), name)   # drawn from the same code the game runs
    return addon, chat_pack, size, ranks


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", required=True)
    ap.add_argument("--owner", required=True, help="the Xbox gamertag of the server's own owner: the rainbow role")
    ap.add_argument("--owner-label", default="SERVER OWNER")
    ap.add_argument("--logo", required=True)
    ap.add_argument("--ranks", required=True, help="ranks.json from export_ranks.mjs")
    ap.add_argument("--out", default=str(HERE / "dist"))
    ap.add_argument("--version", default="1.0.0")
    ap.add_argument("--height", type=int, default=10)
    ap.add_argument("--pixel", action="store_true")
    ap.add_argument("--phone-down", type=int, default=24, help="UI units down from the top on touch screens (hunger bar is at 2, air bubbles at 12)")
    ap.add_argument("--beta-version", default="2.10.0-beta", help="the @minecraft/server beta the chat pack asks for (it has to match the game)")
    ap.add_argument("--stable-version", default="2.0.0", help="the @minecraft/server version the ranks pack asks for (newer minor versions satisfy it)")
    a = ap.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", a.version):
        sys.exit("--version looks like 1.0.0")
    if not re.fullmatch(r"[A-Za-z0-9_ ]{3,16}", a.owner):
        sys.exit("--owner is an Xbox gamertag (letters, numbers and spaces)")
    if not 6 <= a.height <= 16 or not 14 <= a.phone_down <= 60:
        sys.exit("--height is 6 to 16 and --phone-down is 14 to 60")
    addon, chat_pack, size, ranks = build(a.name, a.owner, a.logo, a.ranks, a.out, [int(x) for x in a.version.split(".")], a.height, a.pixel,
                                          a.phone_down, a.owner_label, a.beta_version, a.stable_version)
    print(f"{addon}\n{chat_pack}\nlogo {size[0]} x {size[1]} UI units; {len(ranks)} ranked players + the owner {a.owner}")


if __name__ == "__main__":
    main()
