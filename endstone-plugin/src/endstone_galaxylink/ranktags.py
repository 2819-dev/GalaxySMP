"""Rank badges as pictures.

Bedrock text can't use hex colors or backgrounds, but it can show small pictures. So the plugin draws
every rank tag (and the Galaxy+ / Pro+ plan tags) as a badge: a rounded pill in the rank's colors with
the rank's icon and name in white (badges.py), and packs them into a tiny resource pack that it installs
itself: resource_packs/GalaxySMP_RankTags, listed in the world's world_resource_packs.json. (It used to rely
on the host's add-on installer, which didn't always install it.) When ranks change, the pack is rebuilt by
itself and the new badges show after the next restart (until then the tag is the normal colored text
[icon NAME], so nothing ever looks broken). Player names are normal colored text.

/ranktags off  switches back to the colored text right away; /ranktags on  turns badges back on.
"""

import json
import os
import shutil
import struct
import time
import zlib
from pathlib import Path

from endstone_galaxylink.badges import render_badge

PACK_UUID = "c1a5e6f2-7b3d-4e9a-8f21-5d6c7b8a9e01"
MODULE_UUID = "d2b6f7a3-8c4e-4fab-9a32-6e7d8c9bae12"
PAGES = [0xE9, 0xEA, 0xEB]         # badge pictures (F7, F8 = GalaxySMP Icons)
CELL = 16                          # 256x256 pages, 16 pixels per picture: 1 picture pixel = 1 text pixel (512 pages show twice as big)
FILE = "GalaxySMP_RankTags.mcpack"
FORMAT = 9                         # bump when the drawing changes, so everything is rebuilt
CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789[]+-_.!?&'"

# A 5x7 pixel font in the style of Minecraft's (# = pixel). Width = longest row.
FONT_ROWS = {
    "A": [" ### ", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"],
    "B": ["#### ", "#   #", "#   #", "#### ", "#   #", "#   #", "#### "],
    "C": [" ### ", "#   #", "#    ", "#    ", "#    ", "#   #", " ### "],
    "D": ["#### ", "#   #", "#   #", "#   #", "#   #", "#   #", "#### "],
    "E": ["#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#####"],
    "F": ["#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#    "],
    "G": [" ####", "#    ", "#    ", "#  ##", "#   #", "#   #", " ### "],
    "H": ["#   #", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"],
    "I": ["###", " # ", " # ", " # ", " # ", " # ", "###"],
    "J": ["    #", "    #", "    #", "    #", "#   #", "#   #", " ### "],
    "K": ["#   #", "#  # ", "# #  ", "##   ", "# #  ", "#  # ", "#   #"],
    "L": ["#    ", "#    ", "#    ", "#    ", "#    ", "#    ", "#####"],
    "M": ["#   #", "## ##", "# # #", "#   #", "#   #", "#   #", "#   #"],
    "N": ["#   #", "##  #", "# # #", "#  ##", "#   #", "#   #", "#   #"],
    "O": [" ### ", "#   #", "#   #", "#   #", "#   #", "#   #", " ### "],
    "P": ["#### ", "#   #", "#   #", "#### ", "#    ", "#    ", "#    "],
    "Q": [" ### ", "#   #", "#   #", "#   #", "#   #", "#  # ", " ## #"],
    "R": ["#### ", "#   #", "#   #", "#### ", "#  # ", "#   #", "#   #"],
    "S": [" ####", "#    ", "#    ", " ### ", "    #", "    #", "#### "],
    "T": ["#####", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", "  #  "],
    "U": ["#   #", "#   #", "#   #", "#   #", "#   #", "#   #", " ### "],
    "V": ["#   #", "#   #", "#   #", "#   #", " # # ", " # # ", "  #  "],
    "W": ["#   #", "#   #", "#   #", "#   #", "# # #", "## ##", "#   #"],
    "X": ["#   #", " # # ", "  #  ", "  #  ", "  #  ", " # # ", "#   #"],
    "Y": ["#   #", " # # ", "  #  ", "  #  ", "  #  ", "  #  ", "  #  "],
    "Z": ["#####", "    #", "   # ", "  #  ", " #   ", "#    ", "#####"],
    "0": [" ### ", "#   #", "#  ##", "# # #", "##  #", "#   #", " ### "],
    "1": ["  #  ", " ##  ", "  #  ", "  #  ", "  #  ", "  #  ", "#####"],
    "2": [" ### ", "#   #", "    #", "  ## ", " #   ", "#    ", "#####"],
    "3": [" ### ", "#   #", "    #", "  ## ", "    #", "#   #", " ### "],
    "4": ["   ##", "  # #", " #  #", "#   #", "#####", "    #", "    #"],
    "5": ["#####", "#    ", "#### ", "    #", "    #", "#   #", " ### "],
    "6": ["  ## ", " #   ", "#    ", "#### ", "#   #", "#   #", " ### "],
    "7": ["#####", "#   #", "    #", "   # ", "  #  ", "  #  ", "  #  "],
    "8": [" ### ", "#   #", "#   #", " ### ", "#   #", "#   #", " ### "],
    "9": [" ### ", "#   #", "#   #", " ####", "    #", "   # ", " ##  "],
    "+": ["     ", "  #  ", "  #  ", "#####", "  #  ", "  #  ", "     "],
    "-": ["     ", "     ", "     ", "#####", "     ", "     ", "     "],
    "!": ["#", "#", "#", "#", "#", " ", "#"],
    "?": [" ### ", "#   #", "    #", "   # ", "  #  ", "     ", "  #  "],
    ".": [" ", " ", " ", " ", " ", " ", "#"],
    "'": ["#", "#", " ", " ", " ", " ", " "],
    "&": [" ##  ", "#  # ", " ##  ", " ## #", "#  # ", "#  # ", " ## #"],
    "*": ["     ", "#   #", " # # ", "  #  ", " # # ", "#   #", "     "],
    "#": [" # # ", " # # ", "#####", " # # ", "#####", " # # ", " # # "],
    "/": ["    #", "   # ", "   # ", "  #  ", " #   ", " #   ", "#    "],
    ":": [" ", "#", "#", " ", " ", "#", "#"],
    "_": ["     ", "     ", "     ", "     ", "     ", "     ", "#####"],
    "(": ["  #", " # ", "#  ", "#  ", "#  ", " # ", "  #"],
    ")": ["#  ", " # ", "  #", "  #", "  #", " # ", "#  "],
    "[": ["###", "#  ", "#  ", "#  ", "#  ", "#  ", "###"],
    "]": ["###", "  #", "  #", "  #", "  #", "  #", "###"],
    "<": ["   #", "  # ", " #  ", "#   ", " #  ", "  # ", "   #"],
    ">": ["#   ", " #  ", "  # ", "   #", "  # ", " #  ", "#   "],
    "=": ["     ", "     ", "#####", "     ", "#####", "     ", "     "],
}


# Lowercase (8 rows: the last row is for the tails of g, j, p, q, y).
FONT_LOWER = {
    "a": ["     ", "     ", " ### ", "    #", " ####", "#   #", " ####", "     "],
    "b": ["#    ", "#    ", "# ## ", "##  #", "#   #", "#   #", "#### ", "     "],
    "c": ["     ", "     ", " ### ", "#   #", "#    ", "#   #", " ### ", "     "],
    "d": ["    #", "    #", " ## #", "#  ##", "#   #", "#   #", " ####", "     "],
    "e": ["     ", "     ", " ### ", "#   #", "#####", "#    ", " ####", "     "],
    "f": ["  ##", " #  ", "####", " #  ", " #  ", " #  ", " #  ", "    "],
    "g": ["     ", "     ", " ####", "#   #", "#   #", " ####", "    #", "#### "],
    "h": ["#    ", "#    ", "# ## ", "##  #", "#   #", "#   #", "#   #", "     "],
    "i": ["#", " ", "#", "#", "#", "#", "#", " "],
    "j": ["    #", "     ", "    #", "    #", "    #", "    #", "#   #", " ### "],
    "k": ["#   ", "#   ", "#  #", "# # ", "##  ", "# # ", "#  #", "    "],
    "l": ["# ", "# ", "# ", "# ", "# ", "# ", " #", "  "],
    "m": ["     ", "     ", "## # ", "# # #", "# # #", "#   #", "#   #", "     "],
    "n": ["     ", "     ", "#### ", "#   #", "#   #", "#   #", "#   #", "     "],
    "o": ["     ", "     ", " ### ", "#   #", "#   #", "#   #", " ### ", "     "],
    "p": ["     ", "     ", "# ## ", "##  #", "#   #", "#### ", "#    ", "#    "],
    "q": ["     ", "     ", " ## #", "#  ##", "#   #", " ####", "    #", "    #"],
    "r": ["     ", "     ", "# ## ", "##  #", "#    ", "#    ", "#    ", "     "],
    "s": ["     ", "     ", " ####", "#    ", " ### ", "    #", "#### ", "     "],
    "t": [" #  ", " #  ", "####", " #  ", " #  ", " #  ", "  ##", "    "],
    "u": ["     ", "     ", "#   #", "#   #", "#   #", "#   #", " ####", "     "],
    "v": ["     ", "     ", "#   #", "#   #", "#   #", " # # ", "  #  ", "     "],
    "w": ["     ", "     ", "#   #", "#   #", "# # #", "# # #", " ####", "     "],
    "x": ["     ", "     ", "#   #", " # # ", "  #  ", " # # ", "#   #", "     "],
    "y": ["     ", "     ", "#   #", "#   #", "#   #", " ####", "    #", "#### "],
    "z": ["     ", "     ", "#####", "   # ", "  #  ", " #   ", "#####", "     "],
}


def font_char(ch):
    rows = FONT_ROWS.get(ch) or FONT_LOWER.get(ch) or FONT_ROWS.get(ch.upper())
    if rows is None:
        return None
    width = max(len(r.rstrip()) for r in rows) or 1
    rows = [r.ljust(width)[:width] for r in rows]
    return rows + [" " * width] * (8 - len(rows))


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def color_at(stops, t):
    if len(stops) == 1:
        return rgb(stops[0])
    pos = max(0.0, min(1.0, t)) * (len(stops) - 1)
    i = min(int(pos), len(stops) - 2)
    f = pos - i
    a, b = rgb(stops[i]), rgb(stops[i + 1])
    return tuple(int(round(a[k] + (b[k] - a[k]) * f)) for k in range(3))


def tiles(pixels, width):
    """Cuts a badge into CELL-wide pictures. Each piece but the last gets a nearly invisible pixel at its
    right edge so Minecraft keeps its full width (no gaps, no overlap); the last one is trimmed to the badge."""
    out = []
    for left in range(0, width, CELL):
        tile = {}
        for x in range(CELL):
            for y in range(CELL):
                c = pixels.get((left + x, y))
                if c:
                    tile[(x, y)] = c
        tile.setdefault((0, CELL - 1), (255, 255, 255, 1))
        if left + CELL < width:
            tile.setdefault((CELL - 1, CELL - 1), (255, 255, 255, 1))
        out.append(tile)
    return out


def png(width, height, pixels):
    """A tiny PNG writer (no extra libraries needed). pixels: dict (x, y) -> (r, g, b, a)."""
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            raw.extend(pixels.get((x, y), (0, 0, 0, 0)))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def write_atomic(path, data):
    """Writes a file so it can never be left half-written (a stop, a crash or a restart in the middle): the new bytes go
    into a temp file next to it, which is then renamed over it. A half-written pack list can stop Bedrock from loading
    its packs (or from starting), so every file this module writes into the server's folders goes through here.
    Nothing is written when the file already has exactly these bytes. Returns True when it wrote."""
    path = Path(path)
    if isinstance(data, str):
        data = data.encode("utf-8")
    try:
        if path.is_file() and path.read_bytes() == data:
            return False
    except OSError:
        pass
    tmp = path.with_name(path.name + ".gsmp_tmp")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    return True


def version_of(entry):
    """A pack list entry's version as a list of numbers (so versions can always be compared)."""
    v = entry.get("version") if isinstance(entry, dict) else None
    return [x if isinstance(x, int) else 0 for x in v] if isinstance(v, list) else []


def level_folder():
    """worlds/<level-name> from server.properties."""
    name = "Bedrock level"
    try:
        for line in (Path.cwd() / "server.properties").read_text("utf-8", "ignore").splitlines():
            if line.startswith("level-name="):
                name = line.split("=", 1)[1].strip() or name
    except Exception:
        pass
    return Path.cwd() / "worlds" / name


def texturepack_required():
    """True/False from server.properties, or None if it can't be read."""
    try:
        for line in (Path.cwd() / "server.properties").read_text("utf-8", "ignore").splitlines():
            if line.startswith("texturepack-required="):
                return line.split("=", 1)[1].strip().lower() == "true"
    except Exception:
        pass
    return None


def world_packs(kind="resource"):
    """The packs the world loads: [(uuid, version list)] from world_resource_packs.json / world_behavior_packs.json."""
    try:
        data = json.loads((level_folder() / f"world_{kind}_packs.json").read_text("utf-8"))
        return [(str(e.get("pack_id")), list(e.get("version") or [])) for e in data if isinstance(e, dict)]
    except Exception:
        return []


def installed_version(pack_uuid):
    for pid, ver in world_packs("resource"):
        if pid == pack_uuid and len(ver) == 3:
            return ver[2]
    return None


def installed_pack_folder(pack_uuid):
    """The folder the server really loads our pack from (resource_packs/<something>), found by its manifest uuid."""
    roots = [Path.cwd() / "resource_packs", level_folder() / "resource_packs", Path.cwd() / "development_resource_packs"]
    for root in roots:
        if not root.is_dir():
            continue
        for manifest in root.glob("*/manifest.json"):
            try:
                if json.loads(manifest.read_text("utf-8")).get("header", {}).get("uuid") == pack_uuid:
                    return manifest.parent
            except Exception:
                continue
    return None


def fingerprint(files):
    """One hash for a set of glyph pictures {name: png bytes} (same pictures = same hash)."""
    import hashlib
    h = hashlib.sha1()
    for name in sorted(files):
        h.update(name.encode())
        h.update(hashlib.sha1(files[name]).digest())
    return h.hexdigest()[:16]


def installed_fingerprint(pack_uuid):
    folder = installed_pack_folder(pack_uuid)
    if folder is None or not (folder / "font").is_dir():
        return None
    try:
        return fingerprint({f.name: f.read_bytes() for f in (folder / "font").glob("glyph_*.png")})
    except Exception:
        return None


GALAXY_PACKS = [("resource", "6b0f4c3e-2d1a-4a8e-9c5b-1f7e3a9d2c41", "GalaxySMP Icons"),
                ("behavior", "27c58f05-2465-44d9-98cc-ff4e5bb2a019", "GalaxySMP Blocks"),
                ("resource", PACK_UUID, "GalaxySMP Rank Tags")]


def clean_world_packs(logger=None):
    """Removes old duplicate entries of our own packs from world_*_packs.json (keeps the newest version).
    Stale entries make Minecraft say "at least one of your packs failed to load". Takes effect next restart.
    Only rewrites a file when there is something to remove, and always atomically; entries are never reordered."""
    ours = {pid for _, pid, _ in GALAXY_PACKS}
    for kind in ("resource", "behavior"):
        path = level_folder() / f"world_{kind}_packs.json"
        try:
            data = json.loads(path.read_text("utf-8-sig"))
        except Exception:
            continue
        if not isinstance(data, list):
            continue
        best = {}
        for e in data:
            if isinstance(e, dict) and e.get("pack_id") in ours:
                v = version_of(e)
                if e["pack_id"] not in best or v > best[e["pack_id"]]:
                    best[e["pack_id"]] = v
        keep, removed = [], []
        for e in data:
            if isinstance(e, dict) and e.get("pack_id") in ours and version_of(e) != best[e["pack_id"]]:
                removed.append(e)
                continue
            if isinstance(e, dict) and e.get("pack_id") in ours and any(isinstance(k, dict) and k.get("pack_id") == e["pack_id"] for k in keep):
                removed.append(e)  # exact duplicate
                continue
            keep.append(e)
        if removed:
            write_atomic(path, json.dumps(keep, indent=2))
            if logger:
                logger.info(f"Removed {len(removed)} old duplicate GalaxySMP pack entr{'y' if len(removed) == 1 else 'ies'} "
                            f"from world_{kind}_packs.json (fixes 'a pack failed to load' after the next restart).")


def pack_report():
    """One line per GalaxySMP pack: which version the world loads, and duplicates (a common cause of
    'at least one of your packs failed to load')."""
    lines = []
    for kind, pid, name in GALAXY_PACKS:
        found = [v for p, v in world_packs(kind) if p == pid]
        if not found:
            lines.append(f"{name}: NOT in world_{kind}_packs.json")
        elif len(found) > 1:
            lines.append(f"{name}: listed {len(found)} times {found} - keep only the newest one")
        else:
            lines.append(f"{name}: version {'.'.join(map(str, found[0]))}")
    for pack, page in glyph_conflicts():
        lines.append(f"WARNING: '{pack}' also draws glyph page {page}, which GalaxySMP Icons uses. Move GalaxySMP Icons "
                     f"above it in the world's resource pack list (or remove that pack), or icons will look wrong.")
    return lines


ICON_PAGES = ("F7", "F8")  # glyph pages drawn by the GalaxySMP Icons pack
OLD_ICON_PAGES = ("E2", "E3")  # where they used to be (other add-ons use these, which broke our icons)


def glyph_conflicts():
    """Other packs on the server that draw the same glyph pages as GalaxySMP Icons (the pack higher in the
    list wins the WHOLE page, so icons show up as someone else's pictures). [(pack name, page)]"""
    import zipfile
    ours = {"6b0f4c3e-2d1a-4a8e-9c5b-1f7e3a9d2c41", PACK_UUID}
    pages = set(ICON_PAGES)
    found = []
    roots = [level_folder() / "resource_packs", Path.cwd() / "resource_packs"]
    for root in roots:
        try:
            entries = list(root.iterdir())
        except Exception:
            continue
        for entry in entries:
            try:
                if entry.is_dir():
                    manifest = json.loads((entry / "manifest.json").read_text("utf-8", "ignore"))
                    fonts = [f.name for f in (entry / "font").glob("glyph_*.png")] if (entry / "font").is_dir() else []
                elif entry.suffix.lower() in (".mcpack", ".zip"):
                    with zipfile.ZipFile(entry) as z:
                        names = z.namelist()
                        mf = next((n for n in names if n.endswith("manifest.json") and n.count("/") <= 1), None)
                        manifest = json.loads(z.read(mf).decode("utf-8", "ignore")) if mf else {}
                        fonts = [n.rsplit("/", 1)[-1] for n in names if "/font/glyph_" in "/" + n]
                else:
                    continue
                head = manifest.get("header") or {}
                if str(head.get("uuid")) in ours:
                    continue
                for f in fonts:
                    page = f[len("glyph_"):-len(".png")].upper()
                    if page in pages:
                        found.append((str(head.get("name") or entry.name), page))
            except Exception:
                continue
    return sorted(set(found))


def signature(item, fmt=None):
    return json.dumps([FORMAT if fmt is None else fmt, "badge", item.get("prefix", ""), item.get("stops"), item.get("icon")], separators=(",", ":"))


class RankTags:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        cfg = self.eco.get_config("ranktags") or {}
        self.enabled = cfg.get("enabled", True)
        self.chat_pictures = cfg.get("chat", True)    # Discord-style chat: a picture name line, then the message in normal font
        if not cfg.get("chat_on_2_85"):                # 2.85.0: rank badge pictures in chat for everyone (once; /ranktags chat off still works)
            self.chat_pictures = True
        self.version = cfg.get("version", 0)
        self.built = cfg.get("built") or {}           # signature -> glyph string, in the pack file on disk
        self.history = cfg.get("history") or {}       # pack version -> its glyphs (the last few builds)
        self.tried = set(cfg["tried"]) if isinstance(cfg.get("tried"), list) else None   # the tags the last build was made for (some may not have fit: no rebuild for them again, not even after a restart)
        self.retry_after = 0.0                        # after a failed build: wait before trying again (never a rebuild on every join)
        # Only use pictures from the pack version the world really loaded (world_resource_packs.json).
        self.installed = installed_version(PACK_UUID)
        self.active = self.pick_active()  # what the server loaded at this start
        try:
            self.ensure_installed()       # the newest build is in place for the next start
        except Exception as e:
            plugin.logger.warning(f"Couldn't install the rank badge pack: {e}")
        if not cfg.get("chat_on_2_85"):
            self.save()                   # remember that chat pictures were switched on once

    def pick_active(self):
        """The picture map for the pack the server REALLY loaded. The version number in the world's pack
        list can lag behind the pack's actual pictures (some hosts' add-on installers update the files but
        not the number), and using the wrong map shows wrong pieces of other tags (like "MEMBER]"). So the
        installed pictures are fingerprinted and matched to the build that made them. No match: colored
        text (always correct) until the next restart."""
        entries = {k: (v if isinstance(v, dict) and "glyphs" in v else {"glyphs": v, "hash": None}) for k, v in self.history.items()}
        found = installed_fingerprint(PACK_UUID)
        if found is not None:
            for k, e in entries.items():
                if e.get("hash") == found:
                    self.installed = int(k)
                    return dict(e["glyphs"] or {})
            return {}
        # The pack folder couldn't be read: trust the world's version number, as before.
        e = entries.get(str(self.installed))
        mapping = e["glyphs"] if e else (self.built if self.installed == self.version else None)
        return dict(mapping or {}) if self.installed else {}

    def save(self):
        keep = sorted(self.history, key=int)[-12:]
        self.history = {k: self.history[k] for k in keep}
        self.eco.set_config("ranktags", {"enabled": self.enabled, "chat": self.chat_pictures, "version": self.version,
                                         "built": self.built, "history": self.history, "chat_on_2_85": True,
                                         "tried": sorted(self.tried) if self.tried else []})

    def pack_path(self):
        folder = Path(self.plugin.data_folder)
        folder.mkdir(parents=True, exist_ok=True)
        return folder / FILE

    # ---------- installing the pack ourselves ----------
    def install(self, files):
        """files: {"manifest.json": bytes, "font/glyph_E9.png": bytes, ...}. Puts them in the pack folder the
        server loads and lists this version in world_resource_packs.json (takes effect at the next start).
        Every file is written atomically and only when it changed, so a stop in the middle never leaves a broken
        pack or pack list, and starting the server again never rewrites anything that is already right."""
        roots = [Path.cwd() / "resource_packs", level_folder() / "resource_packs", Path.cwd() / "development_resource_packs"]
        mine = []
        for root in roots:
            if root.is_dir():
                for manifest in root.glob("*/manifest.json"):
                    try:
                        if json.loads(manifest.read_text("utf-8")).get("header", {}).get("uuid") == PACK_UUID:
                            mine.append(manifest.parent)
                    except Exception:
                        continue
        folder = mine[0] if mine else Path.cwd() / "resource_packs" / "GalaxySMP_RankTags"
        for extra in mine[1:]:  # the same pack twice makes Minecraft refuse to load it
            shutil.rmtree(extra, ignore_errors=True)
        (folder / "font").mkdir(parents=True, exist_ok=True)
        for stale in list(folder.rglob("*.gsmp_tmp")):  # left behind by a stop in the middle of a write
            try:
                stale.unlink()
            except OSError:
                pass
        # the pictures first, the manifest (the version number) last
        for name in sorted(files, key=lambda n: n == "manifest.json"):
            target = folder / name
            target.parent.mkdir(parents=True, exist_ok=True)
            write_atomic(target, files[name])
        for old in (folder / "font").glob("glyph_*.png"):
            if f"font/{old.name}" not in files:
                old.unlink()
        self.list_pack(json.loads(files["manifest.json"])["header"]["version"])
        # the old copy for the host's add-on installer would install a second copy: remove it
        old = Path.cwd() / "BDS-Addons" / FILE
        if old.exists():
            try:
                old.unlink()
            except Exception:
                pass

    def list_pack(self, version):
        """The world's pack list: exactly one entry for this pack, at this version. Only OUR entry is touched: it
        stays where it is in the list (new ones go last), every other entry (GalaxySMP Icons...) keeps its place and
        version. A list that can't be read is left alone (it's never replaced by one that only has our pack)."""
        path = level_folder() / "world_resource_packs.json"
        if not path.parent.is_dir():
            return
        try:
            listed = json.loads(path.read_text("utf-8-sig")) if path.exists() else []
        except Exception as e:
            self.plugin.logger.warning(f"Rank badges: left world_resource_packs.json alone, it couldn't be read ({e}).")
            return
        if not isinstance(listed, list):
            self.plugin.logger.warning("Rank badges: left world_resource_packs.json alone, it isn't a list.")
            return
        entry = {"pack_id": PACK_UUID, "version": version}
        out, placed = [], False
        for e in listed:
            if isinstance(e, dict) and e.get("pack_id") == PACK_UUID:
                if not placed:
                    out.append(entry)
                    placed = True
                continue   # (a second copy of our own entry is dropped)
            out.append(e)
        if not placed:
            out.append(entry)
        if out != listed:
            write_atomic(path, json.dumps(out, indent=2))

    def ensure_installed(self):
        """At start: if the newest built pack isn't the one installed, install it (from the saved .mcpack)."""
        newest = self.history.get(str(self.version))
        want = newest.get("hash") if isinstance(newest, dict) else None
        if not want or (installed_fingerprint(PACK_UUID) == want and self.installed == self.version):
            return
        import zipfile
        src = self.pack_path()
        if not src.exists():
            old = Path.cwd() / "BDS-Addons" / FILE
            src = old if old.exists() else None
        if src is None:
            self.built = {}  # nothing to install from: rebuild when the ranks arrive
            return
        with zipfile.ZipFile(src) as z:
            files = {n: z.read(n) for n in z.namelist() if n == "manifest.json" or (n.startswith("font/glyph_") and n.endswith(".png"))}
        if "manifest.json" not in files:
            return
        self.install(files)
        self.plugin.logger.info(f"Installed the rank badge pack (version {self.version}). The badges show after the next restart.")

    # ---------- used by ranks.tag_text ----------
    def glyphs_for(self, tag):
        """The badge pictures for a rank tag {"prefix", "stops", "icon"}, or None to use colored text."""
        if not self.enabled or not tag or not tag.get("prefix") or not tag.get("stops"):
            return None
        found = self.active.get(signature(tag))
        if not found:
            # a newer drawing is waiting for the next restart: until then, the pictures the world loaded
            # (an earlier drawing of the same badge) still show, instead of plain colored text
            for old in range(FORMAT - 1, max(0, FORMAT - 4), -1):
                found = self.active.get(signature(tag, old))
                if found:
                    break
        return found if isinstance(found, str) and found else None

    # ---------- building the pack ----------
    def wanted(self, items):
        """items: rank and plan tags {"prefix", "stops", "icon"}."""
        out = {}
        for t in items:
            if t and t.get("prefix") and t.get("stops"):
                item = {"prefix": t["prefix"], "stops": t["stops"], "icon": t.get("icon")}
                out[signature(item)] = item
        return out

    def refresh(self, tags):
        """Called when ranks arrive from the website: rebuild the pack if any tag changed. Runs on the server thread
        (it's called from a scheduled task) and takes about 50 ms; nothing is downloaded here."""
        want = self.wanted(tags)
        newest = self.history.get(str(self.version))
        fingerprinted = isinstance(newest, dict) and bool(newest.get("hash"))  # builds before 2.26.1 have none: rebuild once
        if fingerprinted and (set(want) == set(self.built) or set(want) == self.tried):
            return False   # nothing changed (or the only difference is a badge that didn't fit last time)
        if time.time() < self.retry_after:
            return False   # the last build failed a moment ago: don't redo it (and rewrite files) on every join
        built, pages = {}, {}
        cp = [0]

        def place(tile_list):
            chars = []
            for tile in tile_list:
                page, idx = PAGES[cp[0] // 256], cp[0] % 256
                cx, cy = (idx % 16) * CELL, (idx // 16) * CELL
                page_px = pages.setdefault(page, {})
                for (x, y), c in tile.items():
                    page_px[(cx + x, cy + y)] = c
                chars.append(chr((page << 8) + idx))
                cp[0] += 1
            return "".join(chars)

        for sig, t in sorted(want.items()):
            try:
                pixels, width, _ = render_badge(t["prefix"], t["stops"], t.get("icon"), font_char)
            except Exception as e:   # one bad rank colour must not stop every other badge
                self.plugin.logger.warning(f"Rank badge for {t.get('prefix')!r} couldn't be drawn: {e}")
                continue
            if cp[0] + (width + CELL - 1) // CELL > len(PAGES) * 256:
                continue  # no room left: this one stays colored text
            built[sig] = place(tiles(pixels, width))
        version = self.version + 1
        try:
            prints = self.write_pack(pages, version)
        except Exception:
            self.retry_after = time.time() + 600
            raise
        self.version = version   # only once the pack is really written and listed
        self.built = built
        self.tried = set(want)
        self.history[str(self.version)] = {"glyphs": built, "hash": prints}
        self.save()
        self.plugin.logger.info(f"Rank badges updated ({len(built)} badges). They show after the next server restart.")
        for p in self.plugin.server.online_players:
            if p.is_op:
                p.send_message("§7New rank badges are ready. §eThey show after the next server restart.")
        return True

    def write_pack(self, pages, version=None):
        import io
        import zipfile
        version = self.version if version is None else version
        manifest = {
            "format_version": 2,
            "header": {"name": "GalaxySMP Rank Tags", "description": "Rank badges (made by the GalaxyLink plugin)",
                       "uuid": PACK_UUID, "version": [1, 0, version], "min_engine_version": [1, 21, 40]},
            "modules": [{"type": "resources", "uuid": MODULE_UUID, "version": [1, 0, version]}],
        }
        buf = io.BytesIO()
        files = {f"glyph_{page:02X}.png": png(16 * CELL, 16 * CELL, pixels) for page, pixels in pages.items()}
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("manifest.json", json.dumps(manifest, indent=2))
            for name, data in files.items():
                z.writestr(f"font/{name}", data)
        # the server's pack folder and pack list first: if that fails, the saved .mcpack still matches what is saved in the settings
        self.install({"manifest.json": json.dumps(manifest, indent=2).encode(), **{f"font/{n}": d for n, d in files.items()}})
        write_atomic(self.pack_path(), buf.getvalue())
        return fingerprint(files)

    def status(self):
        req = texturepack_required()
        return (f"Rank badges: {'on' if self.enabled else 'off'}; the world loads version {self.installed or 'none'}, "
                f"newest built {self.version}; {len(self.active)} badges ready."
                + ("" if req is not False else " NOTE: texturepack-required=false in server.properties, so players who "
                   "skip the resource packs see boxes instead of badges."))

    # ---------- /ranktags ----------
    def command(self, sender, args):
        what = " ".join(args).strip().lower()
        if what in ("chat on", "chat off"):
            self.chat_pictures = what == "chat on"
            self.save()
            sender.send_message("§7Chat style: " + ("§aDiscord style§7: a name line with the rank badge, then messages in the normal font." if self.chat_pictures
                                else "§eone line§7: [RANK] Name: message, colored text only."))
            return
        if what in ("on", "off"):
            self.enabled = what == "on"
            self.save()
            refresh = getattr(self.plugin, "refresh_tags", None)
            if refresh:
                refresh()
        state = "§aon" if self.enabled else "§coff"
        ready = (f"installed (version {self.installed})" if self.active else
                 f"waiting for a server restart (built version {self.version}, the world has {self.installed or 'none'})")
        sender.send_message(f"§7Rank badges are {state}§7 (pictures {ready}; installed in resource_packs/GalaxySMP_RankTags). "
                            "Use /ranktags on or /ranktags off.")
        sender.send_message("§8- " + self.status())
        for line in pack_report():
            sender.send_message("§8- " + line)
