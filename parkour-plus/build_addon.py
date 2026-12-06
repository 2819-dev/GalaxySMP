#!/usr/bin/env python3
"""Builds the Parkour Plus add-on: dist/ParkourPlus.mcaddon (a file to import into the world).

    python3 parkour-plus/build_addon.py [--out dir] [--version 1.0.0] [--versioned]

--versioned is for the owner's test builds: every version gets its own name ("Parkour Plus v1.0.4"), its own ids and its own file
and folder names, so a world, the pack list and the downloads never mix two versions up. (A world keeps what it saved per pack, so a new
version starts empty: use it while testing, and build the final release without it so the ids stay the same.)

What is inside the .mcaddon (built the same way as the partner add-on in endstone-partner/addon):
  ParkourPlus_RP   the Parkour Plus logo in the top-right corner (a little lower on phones and tablets) and the
                   look of the leaderboard board entity (invisible, only its name tag shows)
  ParkourPlus_BP   the game scripts (src/*.js), the map data (data/levels.js and data/build.js) and the board entity.
                   Uses only Minecraft's stable scripting (@minecraft/server and @minecraft/server-ui): no experiments.

The logo has to be made first: assets/logo.png. This script never falls back to the GalaxySMP logo.
The map data is made by the map generator (data/levels.js and data/build.js).
"""
import argparse
import hashlib
import importlib.util
import json
import re
import shutil
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # do not leave __pycache__ folders in the partner code's folders

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
NAME = "Parkour Plus"
BASE = "ParkourPlus"
KEY = "parkourplus"
DEFAULT_VERSION = "1.0.0"
SCRIPT_MODULE = "@minecraft/server"
UI_MODULE = "@minecraft/server-ui"


def load_partner():
    """The partner add-on's builder (ids, zip writer, logo pack). Reused, not copied."""
    path = ROOT / "endstone-partner" / "addon" / "build_addon.py"
    spec = importlib.util.spec_from_file_location("partner_build_addon", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def fail(text):
    sys.exit(f"\nCould not build the add-on.\n{text}\n")


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def check_inputs(assets, data, logo_override, partner):
    logo = Path(logo_override) if logo_override else Path(assets) / "logo.png"
    if not logo.is_file():
        fail(f"The Parkour Plus logo is missing: {logo}\n"
             "Make the logo first (a plain pixel 'Parkour Plus' picture, PNG with a see-through background) and save it there.\n"
             "The GalaxySMP logo is never used instead.")
    default_logo = partner.logo_pack.HERE / "default_logo.png"
    if default_logo.is_file() and sha(logo) == sha(default_logo):
        fail(f"{logo} is the GalaxySMP logo. Parkour Plus needs its own logo.")
    for name in ("levels.js", "build.js"):
        if not (Path(data) / name).is_file():
            fail(f"The map file {Path(data) / name} is missing. Run the map generator first.")
    return logo


def script_files(data_dir, admins=(), version="dev"):
    """{path inside the pack: bytes} for every script and the two map files. Names in admins always get the Admin Menu."""
    files = {}
    src = HERE / "src"
    for path in sorted(src.glob("*.js")):
        text = path.read_text("utf-8")
        if path.name == "data.js":
            # in the repo the map files sit next to src/; in the pack they sit in scripts/data/
            if text.count('"../data/') != 2:
                fail("src/data.js should import exactly two files from ../data/ (levels.js and build.js).")
            text = text.replace('"../data/', '"./data/')
        elif '../data/' in text:
            fail(f"src/{path.name} imports the map data directly. Only src/data.js may do that.")
        if path.name == "config.js":
            if text.count('  version: "dev",') != 1:
                fail("src/config.js should have exactly one line '  version: \"dev\",' so the version can be written into it.")
            text = text.replace('  version: "dev",', "  version: " + json.dumps(version) + ",")
        if path.name == "config.js" and admins:
            if text.count("  admins: [],") != 1:
                fail("src/config.js should have exactly one line '  admins: [],' so names can be added to it.")
            text = text.replace("  admins: [],", "  admins: " + json.dumps(list(admins)) + ",")
        files[f"scripts/{path.name}"] = text.encode("utf-8")
    for name in ("levels.js", "build.js"):
        files[f"scripts/data/{name}"] = (Path(data_dir) / name).read_bytes()
    return files


def clean_admins(names):
    """Gamertags that always get the Admin Menu (letters, digits, spaces, dots, dashes, underscores)."""
    out = []
    for n in names or []:
        n = n.strip()
        if not re.fullmatch(r"[A-Za-z0-9 ._-]{1,32}", n):
            fail(f"'{n}' does not look like a gamertag (letters, numbers, spaces, dots, dashes and underscores only).")
        if n.lower() not in [x.lower() for x in out]:
            out.append(n)
    return out


def check_imports(files):
    """Every relative import in the scripts must point at a file that is in the pack."""
    pattern = re.compile(r'(?:import|export)\s[^;]*?from\s+"(\.{1,2}/[^"]+)"|import\s+"(\.{1,2}/[^"]+)"')
    for path, data in files.items():
        if not path.startswith("scripts/") or not path.endswith(".js"):
            continue
        base = Path(path).parent
        text = data.decode("utf-8")
        for match in pattern.finditer(text):
            target = match.group(1) or match.group(2)
            resolved = (base / target)
            parts = []
            for part in resolved.parts:
                if part == "..":
                    parts.pop()
                elif part != ".":
                    parts.append(part)
            if "/".join(parts) not in files:
                fail(f"{path} imports {target}, which is not in the add-on.")


def folder_files(folder):
    """Every file under a folder as {relative path: bytes}, in a fixed order."""
    folder = Path(folder)
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in sorted(folder.rglob("*")) if p.is_file()}


def build(a):
    partner = load_partner()
    logo_pack = partner.logo_pack
    assets = Path(a.assets)
    logo = check_inputs(assets, a.data, a.logo, partner)
    version = [int(x) for x in a.version.split(".")]
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    # the logo pack (a resource pack): the partner's own builder, for "Parkour Plus"
    tag = "v" + a.version
    base = f"{BASE}_{tag}" if a.versioned else BASE                 # the file and folder names
    key = f"{KEY}-{a.version}" if a.versioned else KEY              # the ids
    bp_name = f"{NAME} {tag}" if a.versioned else NAME
    rp_name = f"{NAME} Logo {tag}" if a.versioned else f"{NAME} Logo"
    rp, size, trimmed = logo_pack.pack_files(NAME, str(logo), version, a.height, not a.smooth, a.phone_down)
    manifest = json.loads(rp["manifest.json"])
    manifest["header"]["name"] = rp_name
    manifest["header"]["description"] = f"The {NAME} logo in the corner of the screen and the look of its leaderboards" + (f" (build {tag})" if a.versioned else "")
    if a.versioned:
        manifest["header"]["uuid"] = partner.uid(key, "rp")
        manifest["modules"][0]["uuid"] = partner.uid(key, "rp/data")
    rp["manifest.json"] = json.dumps(manifest, indent=2).encode()
    rp.update(folder_files(HERE / "pack" / "rp"))
    icon = Path(a.pack_icon) if a.pack_icon else assets / "pack_icon.png"
    pack_icon = icon.read_bytes() if icon.is_file() else rp["pack_icon.png"]
    rp["pack_icon.png"] = pack_icon

    # the game scripts (a behavior pack)
    files = script_files(a.data, clean_admins(a.admin), a.version)
    check_imports(files)
    bp = dict(files)
    bp.update(folder_files(HERE / "pack" / "bp"))
    bp["pack_icon.png"] = pack_icon
    bp["manifest.json"] = json.dumps({
        "format_version": 2,
        "header": {
            "name": bp_name,
            "description": "Parkour Plus: levels, timer, ranks, rewards and leaderboards (stable scripting, no experiments)" + (f" (build {tag})" if a.versioned else ""),
            "uuid": partner.uid(key, "bp"),
            "version": version,
            "min_engine_version": partner.MIN_ENGINE,
        },
        "modules": [
            {"type": "script", "language": "javascript", "uuid": partner.uid(key, "bp/script"), "entry": "scripts/main.js", "version": version},
        ],
        "dependencies": [
            {"module_name": SCRIPT_MODULE, "version": a.stable_version},
            {"module_name": UI_MODULE, "version": a.ui_version},
            {"uuid": manifest["header"]["uuid"], "version": version},  # the logo pack carries the board look, so it comes along
        ],
    }, indent=2).encode()

    addon = out / f"{base}.mcaddon"
    partner.write_zip(addon, {**partner.zip_folder(rp, f"{base}_RP"), **partner.zip_folder(bp, f"{base}_BP")})

    # pictures of where the logo sits (a drawing, not a screenshot)
    logo_pack.mockup(trimmed, size[1], out / f"{base}_logo_desktop.png", NAME)
    logo_pack.mockup_touch(trimmed, size[1], a.phone_down, out / f"{base}_logo_phone.png", NAME)
    readme = HERE / "README.txt"
    if readme.is_file():
        (out / f"{base}_README.txt").write_text(readme_text(readme.read_text(), a.version, a.versioned))
    return addon, size


def readme_text(text, version, versioned):
    """The owner guide for this build: the version number filled in, and (test builds) the versioned pack and file names."""
    text = text.replace("{{VERSION}}", version)
    if versioned:
        tag = f"v{version}"
        text = text.replace("ParkourPlus.mcaddon", f"{BASE}_{tag}.mcaddon")
        text = text.replace("Parkour Plus Logo", f"Parkour Plus Logo {tag}")
        text = text.replace("Tap Parkour Plus and tap Activate", f"Tap Parkour Plus {tag} and tap Activate")
        text = text.replace("  Parkour Plus        the game itself", f"  Parkour Plus {tag}  the game itself")
        text = text.replace("Tap Parkour Plus, then Deactivate", f"Tap Parkour Plus {tag}, then Deactivate")
        text = (f"TEST BUILD {tag}\n"
                f"Every part of this build has {tag} in its name. If a pack in your list does not say {tag},\n"
                f"it is an old copy: do not activate it. Best: make a NEW world for each test build.\n\n") + text
    return text


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(HERE / "dist"))
    ap.add_argument("--version", default=DEFAULT_VERSION, help="x.y.z; raise it when you change something so players download it again")
    ap.add_argument("--assets", default=str(HERE / "assets"), help="the folder with logo.png (and pack_icon.png)")
    ap.add_argument("--logo", help="a different logo file (normally assets/logo.png)")
    ap.add_argument("--pack-icon", help="a different pack icon (normally assets/pack_icon.png)")
    ap.add_argument("--data", default=str(HERE / "data"), help="the folder with levels.js and build.js from the map generator")
    ap.add_argument("--height", type=int, default=10, help="logo height in UI units")
    ap.add_argument("--smooth", action="store_true", help="smooth the logo when scaling (the default keeps hard pixel edges)")
    ap.add_argument("--phone-down", type=int, default=24, help="UI units down from the top on touch screens (under the hunger bar)")
    ap.add_argument("--versioned", action="store_true",
                    help="test build: the version is in the pack names, the ids and the file names, so two versions can never be mixed up")
    ap.add_argument("--admin", action="append", default=[], metavar="GAMERTAG",
                    help="a gamertag that always gets the Admin Menu, even if the game does not call it an operator (repeat for more)")
    ap.add_argument("--stable-version", default="2.0.0", help="the @minecraft/server version asked for. 2.0.0 runs on the most game versions (a game too old for the asked version runs NO scripts at all). 2.1.0 adds player.playerPermissionLevel, but the add-on does not need it: admins come from --admin names and /scriptevent pp:admin")
    ap.add_argument("--ui-version", default="2.0.0", help="the @minecraft/server-ui version asked for")
    a = ap.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", a.version):
        sys.exit("--version looks like 1.0.0")
    if not 6 <= a.height <= 16 or not 14 <= a.phone_down <= 60:
        sys.exit("--height is 6 to 16 and --phone-down is 14 to 60")
    addon, size = build(a)
    print(f"{addon}\nlogo {size[0]} x {size[1]} UI units, top-right corner")


if __name__ == "__main__":
    main()
