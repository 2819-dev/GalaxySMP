"""Streets, street signs and addresses.

Street Sign (galaxysmp:street_sign, resource-pack/draw_street_signs.py): no recipe and never sold. Admins get it with
/street (which also has the Road Builder, roads.py) or /give. Place it on the ground and type a name, pick the ending (St, Ave, Way...) and, for a corner, the cross street. A
pole goes up with green New York style blades on top. The first blade runs left to right as you place it, the same way as
its street; the cross street's blade sits above it, the other way. The blades are galaxysmp:street_blade entities (one per
name) that spell the name letter by letter through their own numbers (c0 ... c17, sfx); the name tag "gsmp_street_<id>_<a|b>"
says which is which. Tap the pole to change the names or take the sign down.

Streets are made by their signs: every sign with the same name (within JOIN blocks) is on the same street, and the street
runs through its signs. Plots within REACH blocks of a street get a house number by themselves (odd on one side, even on the
other, rising along the street); the owner can change it in the Plot Manager. Places that aren't plots can get one too, from
the GPS app. Apartments in one building share a number and have their own Apt.

Addresses in chat: "123 Galaxy Ave" is coloured in game chat and /gps takes you there (gps.py). The website's chat filter
blocks real-life addresses, so the website is told which addresses exist here ("streets" message) and lets just those through.
"""

import json
import math
import re
import time

from endstone.form import ActionForm, Dropdown, ModalForm, Slider, TextInput, Toggle

from endstone_galaxylink import money, ui
from endstone_galaxylink.floating import dim_cmd
from endstone_galaxylink.safety import alive, area_loaded, run_cmd

ITEM, POLE, BLADE = "galaxysmp:street_sign", "galaxysmp:street_pole", "galaxysmp:street_blade"
SLOTS = 18                 # letters on one blade
MAX_SIGNS = 30             # per player (staff: no limit)
MAX_POLE = 5
JOIN = 512                 # blocks: a sign with the same name further away than this is refused (one Main St per area)
REACH = 24                 # a plot this close to a street gets a number on it
PICK = 96                  # streets this close can be picked for an address
TAIL = 48                  # a street goes on this far past its last sign
SPOT_REACH = 64
MAX_SPOTS = 5              # addresses for places that aren't plots, per player
UPPER = 0.475              # the cross street's blade, above the first one
FACING = "minecraft:cardinal_direction"
EMPTY = {"minecraft:air", "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern", "minecraft:snow_layer", "minecraft:deadbush", "minecraft:vine"}

# The number of each letter and ending on a blade is its place here + 1 (the same order as draw_street_signs.py prints).
GLYPHS = " '.I1-7JFL3T2569SE84CPZ0GVXYBR&ADKUHNOQMW"
SFX = ["PL", "ST", "CT", "LN", "SQ", "DR", "RD", "CIR", "TRL", "ALY", "PLZ", "AVE", "TER", "WAY", "HWY", "ROW", "PATH", "BLVD", "LOOP", "PKWY"]
# ending -> (how it reads, other spellings)
ENDINGS = {"st": ("St", "street str"), "ave": ("Ave", "avenue av"), "rd": ("Rd", "road"), "way": ("Way", ""), "ct": ("Ct", "court"), "ln": ("Ln", "lane"),
           "dr": ("Dr", "drive"), "blvd": ("Blvd", "boulevard"), "pl": ("Pl", "place"), "sq": ("Sq", "square"), "ter": ("Ter", "terrace"),
           "cir": ("Cir", "circle"), "pkwy": ("Pkwy", "parkway"), "hwy": ("Hwy", "highway"), "plz": ("Plz", "plaza"), "aly": ("Aly", "alley"),
           "row": ("Row", ""), "loop": ("Loop", ""), "trl": ("Trl", "trail"), "path": ("Path", "")}
ALIAS = {w: k for k, (_, more) in ENDINGS.items() for w in [k, *more.split()]}
ORDER = list(ENDINGS) + [""]
LABELS = [f"{ENDINGS[k][0]}" + (f" ({ENDINGS[k][1].split()[0].capitalize()})" if ENDINGS[k][1] else "") for k in ENDINGS] + ["No ending (like Broadway)"]
ICON = {"sign": "textures/ui/gsmp_mi_target", "map": "textures/ui/gsmp_mi_map", "edit": "textures/ui/gsmp_mi_edit", "down": "textures/ui/gsmp_mi_trash", "home": "textures/ui/gsmp_mi_home",
        "add": "textures/ui/gsmp_mi_add"}


# ---------------------------------------------------------------- names
def words_of(text):
    """'O'Hare-Main' -> ['ohare', 'main'] (how names are compared)."""
    return re.findall(r"[a-z0-9]+", re.sub(r"['’.]", "", str(text).lower()))


def street_key(name, sfx):
    return " ".join(words_of(name) + ([sfx] if sfx else []))


def full_name(name, sfx):
    return f"{name} {ENDINGS[sfx][0]}" if sfx else name


def clean_name(text, sfx):
    """(name, ending) from what was typed and the picked ending, or raises ValueError with what's wrong."""
    text = re.sub(r"\s+", " ", re.sub("§.?", "", str(text or "")).replace("’", "'")).strip()
    bits = text.split(" ")
    last = ALIAS.get("".join(words_of(bits[-1])))
    if len(bits) > 1 and last and (last == sfx or sfx == ORDER[0]):   # they typed the ending too ("5th Avenue")
        text, sfx = " ".join(bits[:-1]), last
    if not words_of(text):
        raise ValueError("Type a street name.")
    if len(text) > SLOTS:
        raise ValueError(f"A street name can be up to {SLOTS} letters.")
    if any(len(c.upper()) != 1 or c.upper() not in GLYPHS for c in text):   # ("ß" would become "SS")
        raise ValueError("A street name can have letters, numbers, spaces and ' . - &")
    text = " ".join(w[0].upper() + w[1:] if w.islower() else w for w in text.split(" "))
    return text, sfx


TOKEN = re.compile(r"[A-Za-z0-9'’.&-]+")
UNIT = re.compile(r"\s*,?\s*(?:(?:apt|apartment|unit)\b\.?|#)\s*#?([A-Za-z0-9]{1,4})\b", re.I)


def find_addresses(text, known):
    """[(start, end, key, unit)] of the addresses in a text that are in `known` ({'123 galaxy ave'}). The longest one wins.
    (The website does the same: public/js/addresses.js.)"""
    toks = list(TOKEN.finditer(text))
    out, i = [], 0
    while i < len(toks):
        hit = None
        if re.fullmatch(r"\d{1,5}", toks[i].group()):
            so_far = []
            for j in range(i + 1, min(len(toks), i + 10)):
                if not re.fullmatch(r"[ \t]+", text[toks[j - 1].end():toks[j].start()]):
                    break
                w = words_of(toks[j].group())
                so_far += w
                end = toks[j].start() + len(toks[j].group().rstrip(".-&'’"))
                forms = [so_far] + ([so_far[:-1] + [ALIAS[so_far[-1]]]] if so_far and so_far[-1] in ALIAS else [])
                for f in forms:
                    key = f"{int(toks[i].group())} {' '.join(f)}"
                    if f and key in known:
                        hit = (toks[i].start(), end, key, j)
        if hit:
            u = UNIT.match(text, hit[1])
            out.append((hit[0], u.end() if u else hit[1], hit[2], u.group(1).upper() if u else ""))
            i = hit[3]
        i += 1
    return out


# ---------------------------------------------------------------- where a street runs
def path_of(street):
    """The street's line: through its signs in order, and TAIL blocks past both ends."""
    x_way = street["axis"] == "x"
    pts = sorted(set(street["pts"]), key=lambda p: p[0] if x_way else p[1])
    (ax, az), (bx, bz) = pts[0], pts[-1]
    return [(ax - TAIL, az), *pts, (bx + TAIL, bz)] if x_way else [(ax, az - TAIL), *pts, (bx, bz + TAIL)]


def nearest_on(path, x, z):
    """(distance, x, z, segment) of the spot on a line of points closest to x, z."""
    best = None
    for i in range(len(path) - 1):
        (ax, az), (bx, bz) = path[i], path[i + 1]
        dx, dz = bx - ax, bz - az
        n = dx * dx + dz * dz
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / n)) if n else 0.0
        px, pz = ax + dx * t, az + dz * t
        d = math.dist((x, z), (px, pz))
        if best is None or d < best[0]:
            best = (d, px, pz, i)
    return best


def gap(box, x, z):
    """Blocks between a spot and a plot's box (0 inside)."""
    return math.hypot(max(box["x1"] - x, 0, x - box["x2"]), max(box["z1"] - z, 0, z - box["z2"]))


def house_number(street, x, z):
    """The number that fits a spot: two numbers for every 8 blocks, odd on one side and even on the other."""
    _, px, pz, _ = nearest_on(path_of(street), x, z)
    along, side = (px, z - pz) if street["axis"] == "x" else (pz, px - x)
    return max(0, 2 * math.floor((along - street["o"] + 200) / 8)) + (1 if side >= 0 else 2)


class Streets:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = self.eco.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS street_signs (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS street_lines (key TEXT PRIMARY KEY, axis TEXT NOT NULL, origin INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS addresses (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL);
        """)
        self.db.commit()
        self.signs = {i: json.loads(b) for i, b in self.db.execute("SELECT id, body FROM street_signs")}
        self.adr = {i: json.loads(b) for i, b in self.db.execute("SELECT id, body FROM addresses")}
        self.cells = {}          # (dim, x, y, z) -> sign id: the poles
        self.streets = {}        # key -> {"key", "name", "sfx", "dim", "axis", "pts", "o"}
        self.known = {}          # '123 galaxy ave' -> [address ids] (only on streets that have a sign)
        self.by_plot = {}        # plot id -> address id
        self.last = {}
        self.mended = {}         # sign id -> when its blades were last put back
        self.missed = set()      # signs whose blades weren't there at the last look
        self.shared = None       # (address id, who, when): the last address someone wrote in chat
        self.hinted = {}         # player -> when they were last told about /gps
        self.dirty, self.sent_to, self.turn = True, None, 0
        self.rebuild()

    # ---------- records ----------
    def rebuild(self):
        """Streets and lookups from the signs and addresses."""
        self.cells, old, self.streets = {}, self.streets, {}
        lines = {k: (a, o) for k, a, o in self.db.execute("SELECT key, axis, origin FROM street_lines")}
        for sid, s in self.signs.items():
            for c in self.poles(s):
                self.cells[(s["dim"], *c)] = sid
            for which in ("a", "b"):
                if not s.get(which):
                    continue
                name, sfx = s[which]
                key = street_key(name, sfx)
                axis = self.axis(s, which)
                st = self.streets.get(key)
                if st is None:
                    if key not in lines or key not in old and not any(a["key"] == key for a in self.adr.values()):
                        lines[key] = (axis, s["x"] if axis == "x" else s["z"])
                        self.db.execute("INSERT OR REPLACE INTO street_lines (key, axis, origin) VALUES (?, ?, ?)", (key, *lines[key]))
                    st = self.streets[key] = {"key": key, "name": name, "sfx": sfx, "dim": s["dim"], "axis": lines[key][0], "o": lines[key][1], "pts": []}
                st["pts"].append((s["x"] + 0.5, s["z"] + 0.5))
        self.db.commit()
        self.index()

    def index(self):
        self.known, self.by_plot = {}, {}
        for aid, a in self.adr.items():
            if a.get("plot") is not None:
                self.by_plot[a["plot"]] = aid
            if a["key"] in self.streets:
                self.known.setdefault(f"{a['n']} {a['key']}", []).append(aid)
        self.dirty = True

    @staticmethod
    def axis(s, which):
        along = "x" if s["facing"] in ("north", "south") else "z"
        return along if which == "a" else "z" if along == "x" else "x"

    @staticmethod
    def poles(s):
        return [(s["x"], s["y"] + i, s["z"]) for i in range(s["high"])]

    def _save(self, table, i, body):
        text = json.dumps(body)
        if i is None:
            i = self.db.execute(f"INSERT INTO {table} (body) VALUES (?)", (text,)).lastrowid
        else:
            self.db.execute(f"UPDATE {table} SET body = ? WHERE id = ?", (text, i))
        self.db.commit()
        return i

    def text(self, aid, unit=True):
        """'123 Galaxy Ave, Apt 2'"""
        a = self.adr[aid]
        st = self.streets.get(a["key"])
        return f"{a['n']} {full_name(st['name'], st['sfx']) if st else a['key'].title()}" + (f", Apt {a['unit']}" if unit and a.get("unit") else "")

    def of_plot(self, plot):
        """A plot's address as text, or None."""
        aid = self.by_plot.get(plot["id"]) if plot else None
        return self.text(aid) if aid is not None and self.adr[aid]["key"] in self.streets else None

    def near_streets(self, dim, x, z, reach=PICK):
        """[(distance, street)] closest first."""
        rows = [(nearest_on(path_of(s), x, z)[0], s) for s in self.streets.values() if s["dim"] == dim]
        return sorted([r for r in rows if r[0] <= reach], key=lambda r: r[0])

    # ---------- house numbers ----------
    def free(self, n, key, skip=None):
        return all(i == skip for i in self.known.get(f"{n} {key}", []))

    def next_free(self, n, key, skip=None):
        while not self.free(n, key, skip):
            n += 2
        return n

    def number_plots(self):
        """Every plot next to a street that has no address yet gets one. (Protected areas are cities and parks: they don't.)"""
        plots = self.plugin.plots.plots
        gone = [i for i, a in self.adr.items() if a.get("plot") is not None and a["plot"] not in plots]
        for i in gone:
            del self.adr[i]
            self.db.execute("DELETE FROM addresses WHERE id = ?", (i,))
        if gone:
            self.db.commit()
            self.index()
        if not self.streets:
            return 0
        lines = [(s, path_of(s)) for s in self.streets.values()]
        done = 0
        for pid, p in sorted(plots.items(), key=lambda t: (t[1].get("bottom") or 0, t[0])):
            if p.get("kind") == "area" or p.get("status") not in (None, "ready"):
                continue
            aid = self.by_plot.get(pid)
            if aid is not None and (self.adr[aid]["key"] in self.streets or not self.adr[aid].get("auto")):
                continue
            mx, mz = (p["x1"] + p["x2"] + 1) / 2, (p["z1"] + p["z2"] + 1) / 2
            best = None
            for s, path in lines:
                if s["dim"] == p["dim"]:
                    _, x, z, _ = nearest_on(path, mx, mz)
                    d = gap(p, x, z)
                    if d <= REACH and (best is None or d < best[0]):
                        best = (d, s)
            if best is None:
                continue
            s = best[1]
            n, unit = (self.building(p, s["key"]) if p.get("apt") else None) or (self.next_free(house_number(s, mx, mz), s["key"]), "1" if p.get("apt") else "")
            body = self.plot_body(p, s["key"], n, unit, auto=True)
            self.adr[self._save("addresses", aid, body)] = body
            self.index()
            done += 1
        return done

    @staticmethod
    def plot_body(p, key, n, unit="", auto=False, unlisted=False):
        return {"key": key, "n": n, "unit": unit, "plot": p["id"], "auto": auto, "unlisted": unlisted}

    def building(self, p, key):
        """(number, next Apt) of the building an apartment is in: another numbered apartment above, below or beside it."""
        plots = self.plugin.plots.plots
        for a in self.adr.values():
            q = plots.get(a.get("plot"))
            if q and q.get("apt") and q is not p and a["key"] == key and q["dim"] == p["dim"] and not (
                    q["x2"] + 2 < p["x1"] or q["x1"] - 2 > p["x2"] or q["z2"] + 2 < p["z1"] or q["z1"] - 2 > p["z2"]):
                taken = {self.adr[i].get("unit") for i in self.known.get(f"{a['n']} {key}", [])}
                return a["n"], next(str(u) for u in range(1, 10000) if str(u) not in taken)
        return None

    def spot(self, aid):
        """Where an address is: {"dim", "x", "y", "z", "box"} (box: the plot, or None), or None when it's gone."""
        a = self.adr.get(aid)
        if a is None:
            return None
        if a.get("plot") is None:
            return {"dim": a["dim"], "x": a["x"], "y": a["y"], "z": a["z"], "box": None}
        p = self.plugin.plots.plots.get(a["plot"])
        if p is None:
            return None
        return {"dim": p["dim"], "x": (p["x1"] + p["x2"] + 1) / 2, "y": p["bottom"] if p.get("apt") else p.get("y0", 64), "z": (p["z1"] + p["z2"] + 1) / 2, "box": p}

    def label(self, aid):
        """What is there, for lists: the shop's or place's name ('' for a private home)."""
        a = self.adr[aid]
        if a.get("plot") is None:
            return a.get("label") or ""
        p = self.plugin.plots.plots.get(a["plot"]) or {}
        return self.plugin.plots.label(p) if p and (p.get("shop") or p.get("public")) else ""

    def listed(self, aid):
        """May GPS lists and the website show where it is? A private home is found by typing its address, never listed."""
        a = self.adr[aid]
        p = self.plugin.plots.plots.get(a["plot"]) if a.get("plot") is not None else None
        return not a.get("unlisted") and (a.get("plot") is None or bool(p and (p.get("shop") or p.get("public"))))

    def mine(self, player, aid):
        a = self.adr[aid]
        if a.get("plot") is None:
            return a.get("owner") == str(player.xuid)
        p = self.plugin.plots.plots.get(a["plot"])
        return bool(p) and (p.get("owner") == str(player.xuid) or str(player.xuid) in (p.get("roommates") or {}))

    def lookup(self, player, text):
        """The address ids a typed text means (a building with apartments has several). Unlisted ones only for their owner."""
        hits = find_addresses(text, self.known)
        if not hits:
            return []
        _, _, key, unit = hits[0]
        ids = [i for i in self.known[key] if not self.adr[i].get("unlisted") or self.mine(player, i) or player.is_op]
        return [i for i in ids if self.adr[i].get("unit", "").upper() == unit] or ids if unit else ids

    # ---------- the blades ----------
    @staticmethod
    def letters(name, sfx):
        """The events that make a blade spell a name."""
        out = [f"galaxysmp:c{i}_{GLYPHS.index(c) + 1}" for i, c in enumerate(name.upper()[:SLOTS]) if c in GLYPHS]
        return out + ([f"galaxysmp:sfx_{SFX.index(sfx.upper()) + 1}"] if sfx else [])

    @staticmethod
    def tag(sid, which):
        return f"gsmp_street_{sid}_{which}"

    def cmd(self, line):
        try:
            return run_cmd(self.plugin, line, quiet=True)
        except Exception as e:
            self.plugin.logger.warning(f"Street signs: {e}")

    def show(self, sid):
        """Puts a sign's blades up (the old ones go first, so there are never two)."""
        s = self.signs.get(sid)
        if s is None:
            return
        self.hide(sid, s)
        self.mended[sid] = time.time()
        where = f"execute in {dim_cmd(s['dim'])} run"
        for which in ("a", "b"):
            if not s.get(which):
                continue
            yaw = 0 if self.axis(s, which) == "x" else 90
            y = s["y"] + s["high"] + (UPPER if which == "b" else 0)
            name = self.tag(sid, which)
            self.cmd(f"{where} summon {BLADE} {s['x'] + 0.5} {y:.3f} {s['z'] + 0.5} {yaw} 0 minecraft:entity_spawned {name}")
            for ev in self.letters(*s[which]):
                self.cmd(f"{where} event entity @e[type={BLADE},name={name}] {ev}")

    def hide(self, sid, s):
        for which in ("a", "b"):
            self.cmd(f"execute in {dim_cmd(s['dim'])} run kill @e[type={BLADE},name={self.tag(sid, which)}]")

    def _dim(self, name):
        return next((d for d in self.plugin.server.level.dimensions if d.name == name), None)

    def _set(self, dim, cell, block):
        dim.get_block_at(*cell).set_data(self.plugin.server.create_block_data(block), False)

    def soon(self, fn, delay=1):
        self.plugin.server.scheduler.run_task(self.plugin, fn, delay=delay)

    # ---------- placing one ----------
    def _debounce(self, p, wait=0.5):
        now, k = time.time(), str(p.unique_id)
        if now - self.last.get(k, 0) < wait:
            return False
        self.last[k] = now
        return True

    def on_placed(self, event):
        """After a place that the plot rules allowed: a Street Sign asks for its name."""
        b = getattr(event, "block_replaced", None)
        if b is None:
            return
        where, uid = (b.dimension.name, b.x, b.y, b.z), event.player.unique_id

        def look():
            p, dim = alive(self.plugin, uid), self._dim(where[0])
            if p is not None and dim is not None and area_loaded(dim, where[1], where[3], where[1], where[3]) and str(dim.get_block_at(*where[1:]).type) == ITEM:
                self.start(p, where)
        self.soon(look, 4)

    def on_interact(self, event):
        """Taps on a sign's pole, or on one that isn't set up yet. True when handled."""
        from endstone.event import PlayerInteractEvent
        if not getattr(event, "has_block", False):
            return False
        b, p = event.block, event.player
        k = (b.dimension.name, b.x, b.y, b.z)
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or (event.has_item and p.is_sneaking):
            return False
        sid = self.cells.get(k)
        if sid is not None:
            event.is_cancelled = True
            if self._debounce(p):
                self.tap(p, sid)
            return True
        if str(b.type) == ITEM:
            event.is_cancelled = True
            if self._debounce(p):
                if self.plugin.plots.may_build(p, self.plugin.plots.at(*k)):
                    self.start(p, k)
                else:
                    ui.say(p, "info", "This street sign isn't set up yet.")
            return True
        return False

    def on_break(self, event):
        """A sign's pole stays until the sign is taken down through its menu. True when stopped."""
        b, p = event.block, event.player
        sid = self.cells.get((b.dimension.name, b.x, b.y, b.z))
        if sid is None:
            if str(b.type) != ITEM or p.is_op:
                return False
            event.is_cancelled = True   # a sign without a name yet would drop the item, and only admins may have it
            ui.say(p, "bad", "Only admins can pick up a street sign.")
            return True
        event.is_cancelled = True
        if self.may_manage(p, self.signs[sid]):
            ui.say(p, "info", "Tap the pole to change this street sign or take it down.")
        else:
            ui.say(p, "bad", "This street sign isn't yours.")
        return True

    def on_explode(self, event):
        """An explosion that would break a pole is cancelled as a whole (never change event.block_list, see plots.on_explode)."""
        if self.cells and not event.is_cancelled and any((b.dimension.name, b.x, b.y, b.z) in self.cells for b in event.block_list):
            event.is_cancelled = True

    def may_manage(self, p, s):
        if p.is_op or s["owner"] == str(p.xuid):
            return True
        plot = self.plugin.plots.at(s["dim"], s["x"], s["y"], s["z"])
        return plot is not None and self.plugin.plots.may_build(p, plot)

    def problem(self, player, s, own=()):
        dim = self._dim(s["dim"])
        if dim is None or not area_loaded(dim, s["x"], s["z"], s["x"], s["z"]):
            return "That spot is too far away. Stand closer and try again."
        plots = self.plugin.plots
        home = plots.at(s["dim"], s["x"], s["y"], s["z"])
        if not plots.may_build(player, home):
            return "You can't build here."
        for c in self.poles(s) + [(s["x"], s["y"] + s["high"], s["z"])]:
            if c[1] > 319:
                return "That doesn't fit in the world."
            if not plots.may_build(player, plots.at(s["dim"], *c)):
                return "The pole would reach into a plot that isn't yours. Make it shorter."
            if c not in own and str(dim.get_block_at(*c).type) not in EMPTY:
                return "There's something in the way above. Make the pole shorter, or move the sign."
        return None

    def bad_name(self, player, s, skip=None):
        """Why these street names can't be used here, or None."""
        cf = getattr(self.plugin, "chatfilter", None)
        for which in ("a", "b"):
            if not s.get(which):
                continue
            name, sfx = s[which]
            if cf is not None and cf.bad_spans(name):
                return "That name isn't allowed. Pick another one."
            key = street_key(name, sfx)
            spots = [(o["dim"], o["x"], o["z"]) for i, o in self.signs.items() if i != skip for w in ("a", "b") if o.get(w) and street_key(*o[w]) == key]
            if spots and not any(d == s["dim"] and math.dist((x, z), (s["x"], s["z"])) <= JOIN for d, x, z in spots):
                return f"There's already a {full_name(name, sfx)} somewhere else. Pick another name."
        if s.get("b") and street_key(*s["a"]) == street_key(*s["b"]):
            return "The two streets on a corner need different names."
        return None

    def start(self, player, where):
        dim_name, x, y, z = where
        block = self._dim(dim_name).get_block_at(x, y, z)
        if str(block.type) != ITEM:
            return
        if not player.is_op and sum(1 for s in self.signs.values() if s["owner"] == str(player.xuid)) >= MAX_SIGNS:
            return ui.say(player, "bad", f"You have {MAX_SIGNS} street signs up already. Take one down first.")
        facing = str(dict(block.data.block_states).get(FACING) or "south")
        s = {"dim": dim_name, "x": x, "y": y, "z": z, "facing": facing, "high": 3, "a": None, "b": None, "owner": str(player.xuid), "owner_name": player.name}
        self.form(player, s, "Put it up", lambda p, new: self.put_up(p, new), own=[(x, y, z)])

    def form(self, player, s, button, then, own, sid=None):
        a, b = s.get("a") or ["", ORDER[0]], s.get("b") or ["", ORDER[0]]
        controls = [TextInput("Street name. This street runs left to right, the same way as the sign in front of you.", "e.g. Galaxy", a[0]),
                    Dropdown("Ending", LABELS, ORDER.index(a[1])),
                    TextInput("Cross street, if this is a corner (leave empty for just one)", "e.g. Main", b[0]),
                    Dropdown("Cross street ending", LABELS, ORDER.index(b[1])),
                    Slider("Pole height in blocks", 1, MAX_POLE, 1, s["high"])]

        def submit(p, data):
            try:
                v = json.loads(data)
                new = {**s, "high": max(1, min(MAX_POLE, int(float(v[4])))), "a": list(clean_name(v[0], ORDER[int(v[1])])),
                       "b": list(clean_name(v[2], ORDER[int(v[3])])) if str(v[2] or "").strip() else None}
                why = self.bad_name(p, new, sid) or self.problem(p, new, own)
            except ValueError as e:
                why = str(e) if "street name" in str(e).lower() else "That didn't work. Try again."
            except (IndexError, TypeError):
                why = "That didn't work. Try again."
            if why:
                return ui.say(p, "bad", why + (" Tap the sign to try again." if sid is None else ""))
            then(p, new)
        player.send_form(ModalForm(title=ui.title("Street sign", "build"), controls=controls, submit_button=button, on_submit=submit))

    def put_up(self, player, s):
        dim = self._dim(s["dim"])
        if str(dim.get_block_at(s["x"], s["y"], s["z"]).type) != ITEM:
            return ui.say(player, "bad", "The street sign isn't there any more.")
        for c in self.poles(s):
            self._set(dim, c, POLE)
        sid = self._save("street_signs", None, s)
        self.signs[sid] = s
        self.changed()
        self.soon(lambda: self.show(sid))
        names = " and ".join(full_name(*s[w]) for w in ("a", "b") if s.get(w))
        ui.say(player, "good", f"{names} {'are' if s.get('b') else 'is'} on the map! Plots next to it get an address by themselves.")

    def changed(self):
        self.rebuild()
        self.number_plots()

    # ---------- a finished sign ----------
    def tap(self, player, sid):
        s = self.signs.get(sid)
        if s is None:
            return
        names = [full_name(*s[w]) for w in ("a", "b") if s.get(w)]
        if not self.may_manage(player, s):
            return ui.say(player, "info", f"{' and '.join(names)}. Put up by {s['owner_name']}.")
        form = ActionForm(title=ui.title("Street sign", "build"), content=ui.page([ui.intro(" and ".join(names)), ui.kv("Put up by", s["owner_name"])]))
        form.add_button(ui.button("Change the sign", "Names, endings and pole height"), icon=ICON["edit"],
                        on_click=lambda p: self.form(p, s, "Change", lambda p2, new: self.change(p2, sid, new), self.poles(s), sid))
        form.add_button(ui.button("Take it down", "You get the sign back" if player.is_op else "Remove this sign"), icon=ICON["down"], on_click=lambda p: self.take_down(p, sid))
        ui.close(form)
        player.send_form(form)

    def change(self, player, sid, new):
        old = self.signs.get(sid)
        if old is None or not self.may_manage(player, old):
            return ui.say(player, "bad", "That sign isn't there any more.")
        dim = self._dim(old["dim"])
        for c in set(self.poles(old)) - set(self.poles(new)):
            if str(dim.get_block_at(*c).type) == POLE:
                self._set(dim, c, "minecraft:air")
        for c in self.poles(new):
            self._set(dim, c, POLE)
        self.signs[sid] = new
        self._save("street_signs", sid, new)
        # a street that was renamed on its last sign takes its addresses along
        left = {street_key(*o[w]) for o in self.signs.values() for w in ("a", "b") if o.get(w)}
        for w in ("a", "b"):
            if old.get(w) and new.get(w):
                a, b = street_key(*old[w]), street_key(*new[w])
                if a != b and a not in left:
                    first = not any(x["key"] == b for x in self.adr.values())
                    if first:
                        row = self.db.execute("SELECT axis, origin FROM street_lines WHERE key = ?", (a,)).fetchone()
                        if row:
                            self.db.execute("INSERT OR REPLACE INTO street_lines (key, axis, origin) VALUES (?, ?, ?)", (b, *row))
                        for i, x in self.adr.items():
                            if x["key"] == a:
                                x["key"] = b
                                self._save("addresses", i, x)
        self.changed()
        self.soon(lambda: self.show(sid))
        ui.say(player, "good", "The street sign is changed.")

    def take_down(self, player, sid):
        s = self.signs.get(sid)
        if s is None or not self.may_manage(player, s):
            return
        dim = self._dim(s["dim"])
        if not area_loaded(dim, s["x"], s["z"], s["x"], s["z"]):
            return ui.say(player, "bad", "Stand closer to the sign and try again.")
        for c in self.poles(s):
            if str(dim.get_block_at(*c).type) == POLE:
                self._set(dim, c, "minecraft:air")
        self.forget(sid)
        if player.is_op:   # only admins may have the item
            money.give(player, self.make_item())
        ui.say(player, "good", "The street sign is down." + (" It's back in your inventory." if player.is_op else ""))

    def swap(self, add, remove=(), settle=True):
        """Puts up finished signs and takes others down in one go (roads.py), so no street is without a sign in between.
        Their area must be loaded. Returns the new signs' ids."""
        for sid in remove:
            s = self.signs.pop(sid)
            dim = self._dim(s["dim"])
            for c in self.poles(s):
                if str(dim.get_block_at(*c).type) == POLE:
                    self._set(dim, c, "minecraft:air")
            self.hide(sid, s)
            self.db.execute("DELETE FROM street_signs WHERE id = ?", (sid,))
        ids = []
        for s in add:
            for c in self.poles(s):
                self._set(self._dim(s["dim"]), c, POLE)
            ids.append(self._save("street_signs", None, s))
            self.signs[ids[-1]] = s
        self.db.commit()
        if settle:
            self.changed()
        for sid in ids:
            self.soon(lambda i=sid: self.show(i))
        return ids

    def forget(self, sid):
        s = self.signs.pop(sid)
        self.soon(lambda: self.hide(sid, s))
        self.db.execute("DELETE FROM street_signs WHERE id = ?", (sid,))
        self.db.commit()
        self.changed()

    # ---------- getting one ----------
    def make_item(self):
        from endstone.inventory import ItemStack
        return ItemStack(ITEM, 1)

    def command(self, sender, args=None):
        if not hasattr(sender, "send_form"):
            return sender.send_message("Players only.")
        if not sender.is_op:   # the command is for operators already; signs are never sold or crafted
            return ui.say(sender, "bad", "Only admins can get street signs.")
        self.plugin.roads.menu(sender)

    def give_sign(self, player):
        if not player.is_op:
            return
        money.give(player, self.make_item())
        ui.say(player, "good", "Here's a street sign. Place it at the side of the street, facing the way you want to read it.")

    # ---------- changing an address ----------
    def plot_form(self, player, pid):
        """Plot Manager > Address."""
        p = self.plugin.plots.plots.get(pid)
        if p is None or not (player.is_op or self.plugin.plots._owns(player, pid)):
            return
        aid = self.by_plot.get(pid)
        spot = {"dim": p["dim"], "x": (p["x1"] + p["x2"] + 1) / 2, "z": (p["z1"] + p["z2"] + 1) / 2}

        def done(pl, key, n, unit, unlisted, _):
            if self.plugin.plots.plots.get(pid) is not p or not (pl.is_op or self.plugin.plots._owns(pl, pid)):
                return None
            return self.plot_body(p, key, n, unit, unlisted=unlisted)
        self.address_form(player, aid, spot, done, apt=bool(p.get("apt")), reach=PICK + max(p["x2"] - p["x1"], p["z2"] - p["z1"]) / 2)

    def here_form(self, player):
        """GPS app > Add an address here: the plot you stand in, or a spot that isn't a plot."""
        plots = self.plugin.plots
        plot = plots.at_player(player)
        if plot is not None and plot.get("kind") != "area":
            if player.is_op or plots._owns(player, plot["id"]):
                return self.plot_form(player, plot["id"])
            return ui.say(player, "bad", "Only the plot's owner can change its address.")
        if not plots.may_build(player, plot):
            return ui.say(player, "bad", "Only staff can add an address here.")
        l = player.location
        near = next((i for i, a in self.adr.items() if a.get("plot") is None and a["dim"] == player.dimension.name and math.dist((a["x"], a["y"], a["z"]), (l.x, l.y, l.z)) < 6), None)
        if near is not None and not (player.is_op or self.mine(player, near)):
            return ui.say(player, "bad", f"This is {self.text(near)} already.")
        if near is None and not player.is_op and sum(1 for a in self.adr.values() if a.get("plot") is None and a.get("owner") == str(player.xuid)) >= MAX_SPOTS:
            return ui.say(player, "bad", f"You can add up to {MAX_SPOTS} addresses outside of plots.")
        spot = {"dim": player.dimension.name, "x": round(l.x, 1), "y": round(l.y, 1), "z": round(l.z, 1)}

        def done(pl, key, n, unit, unlisted, label):
            old = self.adr.get(near) if near is not None else None
            return {**(old or {**spot, "owner": str(pl.xuid)}), "key": key, "n": n, "unit": "", "plot": None, "unlisted": unlisted, "label": label}
        self.address_form(player, near, spot, done, reach=SPOT_REACH, label=True)

    def address_form(self, player, aid, spot, body, apt=False, reach=PICK, label=False):
        near = [s for _, s in self.near_streets(spot["dim"], spot["x"], spot["z"], reach)][:12]
        old = self.adr.get(aid) or {}
        if old and old["key"] in self.streets and all(s["key"] != old["key"] for s in near):
            near.insert(0, self.streets[old["key"]])
        if not near:
            return ui.say(player, "info", "There's no street close by. Put up a street sign first (phone > GPS > Street signs, or /street).")
        at = next((i for i, s in enumerate(near) if s["key"] == old.get("key")), 0)
        n = old["n"] if old else self.next_free(house_number(near[0], spot["x"], spot["z"]), near[0]["key"])
        controls = [Dropdown("Street", [full_name(s["name"], s["sfx"]) for s in near], at), TextInput("House number", "e.g. 123", str(n)),
                    Toggle("Unlisted (GPS can't find it, only you can)", bool(old.get("unlisted")))]
        if apt:
            controls.append(TextInput("Apartment", "e.g. 2B", str(old.get("unit") or "")))
        if label:
            controls.append(TextInput("Name of this place", "e.g. City Library", old.get("label") or ""))

        def submit(p, data):
            try:
                v = json.loads(data)
                s, num = near[int(v[0])], str(v[1]).strip()
            except (ValueError, IndexError, TypeError):
                return ui.say(p, "bad", "That didn't work. Try again.")
            if not re.fullmatch(r"\d{1,5}", num) or int(num) < 1:
                return ui.say(p, "bad", "A house number is a number from 1 to 99999.")
            unit = re.sub(r"[^A-Za-z0-9]", "", str(v[3]))[:4].upper() if apt else ""
            name = re.sub("§.?", "", str(v[3])).strip()[:40] if label else ""
            cf = getattr(self.plugin, "chatfilter", None)
            if cf is not None and (cf.bad_spans(name) or cf.bad_spans(unit)):
                return ui.say(p, "bad", "That name isn't allowed. Pick another one.")
            num = int(num)
            others = [i for i in self.known.get(f"{num} {s['key']}", []) if i != aid]
            # apartments may share a number with other apartments, each with its own Apt
            if any(not apt or not self.adr[i].get("unit") or self.adr[i]["unit"].upper() == unit or not unit for i in others):
                return ui.say(p, "bad", f"{num} {full_name(s['name'], s['sfx'])}{f', Apt {unit}' if unit else ''} is taken. Try {self.next_free(num, s['key'], aid)}.")
            if aid is not None and aid not in self.adr:
                return ui.say(p, "bad", "That address isn't there any more.")
            new = body(p, s["key"], num, unit, bool(v[2]), name)
            if new is None:
                return ui.say(p, "bad", "You can't change this address.")
            i = self._save("addresses", aid, new)
            self.adr[i] = new
            self.index()
            ui.say(p, "good", f"The address is now {self.text(i)}.")
        player.send_form(ModalForm(title=ui.title("Address", "build"), controls=controls, submit_button="Save", on_submit=submit))

    def remove_spot(self, player, aid):
        a = self.adr.get(aid)
        if a is None or a.get("plot") is not None or not (player.is_op or self.mine(player, aid)):
            return
        name = self.text(aid)
        del self.adr[aid]
        self.db.execute("DELETE FROM addresses WHERE id = ?", (aid,))
        self.db.commit()
        self.index()
        ui.say(player, "info", f"{name} is removed.")

    # ---------- chat ----------
    def mark(self, text, who):
        """A chat message with its addresses in green; the last one can be picked right away with /gps."""
        spans = find_addresses(text, self.known) if self.known and re.search(r"\d", text) else []
        for start, end, key, unit in reversed(spans):
            text = f"{text[:start]}§a{text[start:end]}§r§f{text[end:]}"
        if spans:
            _, _, key, unit = spans[-1]
            ids = [i for i in self.known[key] if not self.adr[i].get("unlisted")]
            ids = [i for i in ids if self.adr[i].get("unit", "").upper() == unit] or ids
            if ids:
                self.shared = (ids[0], who, time.time())
        return text, bool(spans)

    def hint(self):
        """After a message with an address: how to go there (each player at most every 10 minutes)."""
        now = time.time()
        if self.shared is None or now - self.shared[2] > 5 or self.shared[0] not in self.adr:
            return
        name = self.text(self.shared[0])
        for p in self.plugin.server.online_players:
            if now - self.hinted.get(str(p.unique_id), 0) > 600:
                self.hinted[str(p.unique_id)] = now
                ui.say(p, "info", f"To go to §a{name}§7, open §fGPS§7 on your phone or type §f/gps")

    def on_chat(self, event):
        if event.is_cancelled:
            return
        new, found = self.mark(event.message, event.player.name)
        if found:
            event.message = new
            self.soon(self.hint, 2)

    # ---------- the website ----------
    def payload(self):
        rows = []
        for aid, a in self.adr.items():
            if a["key"] not in self.streets:
                continue
            row = {"a": self.text(aid, unit=False), "u": a.get("unit") or ""}
            at = self.spot(aid)
            if at is not None and at["dim"].lower() == "overworld" and not a.get("unlisted"):
                row.update(x=round(at["x"]), z=round(at["z"]), l=self.label(aid)[:40], p=self.listed(aid))
            rows.append(row)
        streets = [{"name": full_name(s["name"], s["sfx"]), "pts": [[round(x), round(z)] for x, z in sorted(set(s["pts"]), key=lambda q: q[0] if s["axis"] == "x" else q[1])]}
                   for s in self.streets.values() if s["dim"].lower() == "overworld"]
        return {"type": "streets", "streets": streets[:500], "addresses": rows[:5000]}

    def tick(self):
        """Every 10 seconds: number new plots, put missing blades back, and tell the website what changed."""
        self.turn += 1
        if self.turn % 6 == 1:
            self.number_plots()
        self.mend()
        voice = getattr(self.plugin, "_voice", None)
        ws = getattr(voice, "ws", None) if voice is not None else None
        if ws is not None and (self.dirty or self.sent_to is not ws or self.turn % 60 == 0):
            self.dirty, self.sent_to = False, ws
            voice.send_json(self.payload())
        here = {str(p.unique_id) for p in self.plugin.server.online_players}
        for d in (self.last, self.hinted):
            for u in [u for u in d if u not in here]:
                del d[u]

    def mend(self):
        """Near players: blades that went missing come back (at most every 5 minutes per sign, one look through the entities
        per dimension); a sign whose whole pole is gone (its plot was reset) is forgotten."""
        now, todo = time.time(), {}
        players = list(self.plugin.server.online_players)
        for sid, s in list(self.signs.items()):
            near = next((p for p in players if p.dimension.name == s["dim"] and math.dist((p.location.x, p.location.z), (s["x"], s["z"])) < 40), None)
            if near is None or not area_loaded(near.dimension, s["x"], s["z"], s["x"], s["z"]):
                continue
            missing = [c for c in self.poles(s) if str(near.dimension.get_block_at(*c).type) != POLE]
            if len(missing) == s["high"]:
                self.forget(sid)
                continue
            for c in missing:
                if str(near.dimension.get_block_at(*c).type) in EMPTY:
                    self._set(near.dimension, c, POLE)
            if now - self.mended.get(sid, 0) >= 300:
                todo.setdefault(s["dim"], (near.dimension, []))[1].append(sid)
        for dim, sids in todo.values():
            present = {str(a.name_tag) for a in dim.actors if str(a.type) == BLADE}
            for sid in sids:
                if not any(self.signs[sid].get(w) and self.tag(sid, w) not in present for w in ("a", "b")):
                    self.missed.discard(sid)
                elif sid in self.missed:       # still missing 10 seconds later (entities can load a moment after their chunk)
                    self.missed.discard(sid)
                    self.show(sid)
                else:
                    self.missed.add(sid)
