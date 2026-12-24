"""The Road Builder (operators, /street > Build a road): a straight road with lanes, sidewalks and street signs in one go.

Tap the ground where the road starts, then where it ends, and pick a size, a sidewalk and a street name. The road runs along
x or z (whichever way the two spots are further apart), level with the ground that was tapped; when one end is higher it climbs
one block at a time, which cars drive up by themselves.

Roads know each other (table `roads`). A road that crosses another one gets a real crossing: the lanes run through, the
sidewalks open, zebra crossings go over both roads and a corner sign carries both names (that is also what tells GPS the
streets meet). A road that ends at another one stops at its edge (a T), or makes a corner when it ends at the other one's end.

Nothing is changed before the whole strip was looked at: a road never goes through a plot, a chest or anything else that
keeps something inside, one of our own machines, or water. What it replaces is saved first, so any road can be taken away
again (newest first where they touch), also after a restart. Blocks someone changed since are left alone then.
"""

import json
import math
import time
import zlib

from endstone.form import ActionForm, Dropdown, ModalForm, Slider, TextInput, Toggle

from endstone_galaxylink import ui
from endstone_galaxylink.floating import dim_cmd
from endstone_galaxylink.safety import alive, area_loaded
from endstone_galaxylink import traffic as T
from endstone_galaxylink.streets import LABELS, ORDER, POLE, clean_name, full_name, street_key

# half: blocks from the middle line to the curb
SIZES = [{"name": "Side street", "half": 2, "about": "5 blocks, one car at a time"},
         {"name": "Street", "half": 4, "about": "9 blocks, one lane each way"},
         {"name": "Main road", "half": 9, "about": "19 blocks, two lanes each way"}]
SURFACES = [("Asphalt", "minecraft:gray_concrete"), ("Dark asphalt", "minecraft:black_concrete"), ("Cobblestone", "minecraft:cobblestone")]
WALK, YELLOW, WHITE, AIR, FILL = "minecraft:smooth_stone", "minecraft:yellow_concrete", "minecraft:white_concrete", "minecraft:air", "minecraft:stone"
MIN_LEN, MAX_LEN = 12, 300
CLEAR = 5                  # blocks of air above the road
DEEP = 3                   # a dip under the road is filled this deep
SNAP = 3                   # an end this close to another road joins it
CLIMB = 3                  # blocks forward for each block up
OVER = CLEAR + 2           # a road this much higher or lower crosses as a bridge, without a crossing
BUDGET = 0.012             # seconds of one tick
SIGN_GAP = 24              # no end sign when the same street has one this close
LIQUID = ("water", "lava")
LOOSE = ("air", "water", "lava", "short_grass", "tall_grass", "dry_grass", "fern", "large_fern", "deadbush", "vine", "snow_layer", "leaves", "flower", "sapling", "bush", "poppy",
         "dandelion", "tulip", "orchid", "allium", "bluet", "daisy", "lilac", "peony", "rose", "mushroom", "sugar_cane", "leaf_litter", "petals")
NATURE = LOOSE + ("dirt", "grass", "stone", "sand", "gravel", "clay", "mud", "log", "podzol", "mycelium", "ice", "snow", "terracotta", "ore", "granite", "diorite",
                  "andesite", "deepslate", "cactus", "bamboo", "kelp", "roots", "moss")
MADE = ("brick", "polished", "slab", "stairs", "wall", "smooth", "chiseled", "cut_", "stripped", "glazed", "_block_", "lamp")
# blocks that keep something a copy of the block can't bring back
KEEPS = ("chest", "barrel", "shulker", "furnace", "smoker", "hopper", "dropper", "dispenser", "brewing", "beacon", "lectern", "jukebox", "sign", "banner", "bed", "frame",
         "skull", "head", "campfire", "pot", "command_block", "structure_block", "chiseled_bookshelf", "portal", "spawner", "bedrock", "conduit", "enchanting", "bell", "beehive", "crafter",
         "vault", "shelf")
CROSS = [("auto", "Usual (lights on main roads, stop signs on the rest)"), ("lights", "Traffic lights"), ("stop", "Stop signs"), ("none", "Nothing")]
ICON = {"lights": "textures/ui/gsmp_mi_warning", "road": "textures/ui/gsmp_mi_car", "sign": "textures/ui/gsmp_mi_target", "undo": "textures/ui/gsmp_mi_trash", "go": "textures/ui/gsmp_mi_check"}


# ---------------------------------------------------------------- the shape of a road (no world needed)
def short(block):
    return str(block).split(":")[-1]


def is_a(block, words):
    n = short(block)
    if words is LOOSE:
        return any(n == w or n.endswith("_" + w) or n.endswith(w) for w in words) and not n.endswith(("grass_block", "stem"))
    return any(w in n for w in words)


def keeps(block):
    n = short(block)
    return str(block).startswith("galaxysmp:") or n != "bookshelf" and any(n == w or n.startswith(w + "_") or n.endswith("_" + w) or f"_{w}_" in n for w in KEEPS)


def band(r):
    return r["half"] + r["sw"]


def ends(r):
    """(first, last) along the road, with the sidewalk that closes a corner."""
    return r["t0"] - r.get("cap0", 0), r["t1"] + r.get("cap1", 0)


def height(r, t):
    a, b = r["t0"] + r.get("m0", 3), r["t1"] - r.get("m1", 3)
    if r["y0"] == r["y1"] or t <= a:
        return r["y0"]
    if t >= b:
        return r["y1"]
    return r["y0"] + round((r["y1"] - r["y0"]) * (t - a) / (b - a))


def cell(r, t, w):
    """(x, z) of a spot on a road: t along it, w across it."""
    return (t, r["c"] + w) if r["axis"] == "x" else (r["c"] + w, t)


def rect(r):
    a, b = ends(r)
    n = band(r)
    return (a, r["c"] - n, b, r["c"] + n) if r["axis"] == "x" else (r["c"] - n, a, r["c"] + n, b)


def touch(a, b, pad=0):
    p, q = rect(a), rect(b)
    return a["dim"] == b["dim"] and p[0] <= q[2] + pad and q[0] <= p[2] + pad and p[1] <= q[3] + pad and q[1] <= p[3] + pad


def road_name(r):
    return full_name(r["name"], r["sfx"]) if r.get("name") else SIZES[r["size"]]["name"]


def key_of(r):
    return street_key(r["name"], r["sfx"]) if r.get("name") else None


def fit(r, roads):
    """Makes the ends meet the roads they touch: a longer version of the same road, a T, or a corner."""
    for end in (0, 1):
        t = r[f"t{end}"]
        way = 1 if end else -1                      # which way is out of the road at this end
        for o in roads:
            if o["dim"] != r["dim"] or o["axis"] != r["axis"]:
                continue
            there = o["t1"] if way < 0 else o["t0"]           # the end of the other road that faces this one
            if abs(r["c"] - o["c"]) <= band(o) and abs(t - there) <= SNAP and abs(r[f"y{end}"] - height(o, there)) <= 1:
                r["c"], r[f"t{end}"], r[f"y{end}"] = o["c"], there - way, height(o, there)
                break
        else:
            for o in roads:
                if o["dim"] != r["dim"] or o["axis"] == r["axis"]:
                    continue
                n = band(o)
                if not (abs(t - o["c"]) <= n + SNAP and o["t0"] - band(r) - SNAP <= r["c"] <= o["t1"] + band(r) + SNAP):
                    continue
                y = height(o, min(max(r["c"], o["t0"]), o["t1"]))
                if abs(r[f"y{end}"] - y) > 1:
                    continue
                r[f"y{end}"] = y
                if o["t0"] <= r["c"] - band(r) and r["c"] + band(r) <= o["t1"]:
                    r[f"t{end}"], r[f"m{end}"] = o["c"] - way * (o["half"] + 1), o["sw"] + 2
                else:                               # at the other road's end: a corner, with the outer edges in line
                    r["c"] = o["t0"] + r["half"] if r["c"] - o["t0"] < o["t1"] - r["c"] else o["t1"] - r["half"]
                    r[f"t{end}"], r[f"cap{end}"], r[f"m{end}"] = o["c"] + way * o["half"], o["sw"], 2 * o["half"] + o["sw"] + 2
                break
    return r


def trouble(r, roads):
    """Why this road can't be built (from its shape alone), or None."""
    n = r["t1"] - r["t0"] + 1
    if n < MIN_LEN:
        return f"That's too short. A road is at least {MIN_LEN} blocks long."
    if n > MAX_LEN:
        return f"That's {n} blocks. Build up to {MAX_LEN} at a time, then start the next piece at this one's end."
    if abs(r["y1"] - r["y0"]) * CLIMB > n - r.get("m0", 3) - r.get("m1", 3):
        return f"That's too steep: {abs(r['y1'] - r['y0'])} blocks up in {n}. Make it longer, or start and end at closer heights."
    for o in roads:
        if not touch(r, o):
            continue
        if o["axis"] == r["axis"]:
            a, b = max(r["t0"], o["t0"]), min(r["t1"], o["t1"])
            if a > b and r["c"] == o["c"]:
                continue                            # one after the other
            if a <= b and all(abs(height(r, t) - height(o, t)) >= OVER for t in range(a, b + 1)):
                continue
            return f"That runs on top of {road_name(o)}."
        gaps = {height(r, t) - height(o, u) for t in range(max(ends(r)[0], o["c"] - band(o)), min(ends(r)[1], o["c"] + band(o)) + 1)
                for u in range(max(ends(o)[0], r["c"] - band(r)), min(ends(o)[1], r["c"] + band(r)) + 1)}
        if gaps and gaps != {0} and min(abs(g) for g in gaps) < OVER:
            return f"It isn't level with {road_name(o)} where they meet. Tap ground at the same height as that road (y {height(o, min(max(r['c'], o['t0']), o['t1']))})."
    return None


def crossings(r, roads):
    """The roads this one meets on the level."""
    out = []
    for o in roads:
        if o["axis"] != r["axis"] and touch(r, o):
            t, u = min(max(o["c"], r["t0"]), r["t1"]), min(max(r["c"], o["t0"]), o["t1"])
            if height(r, t) == height(o, u):
                out.append(o)
    return out


def paint(r, t, w):
    """The block of a road away from crossings."""
    a = abs(w)
    if a > r["half"] or t < r["t0"] or t > r["t1"]:
        return WALK
    if r["size"] == 1 and w == 0:
        return YELLOW if t % 6 < 3 else r["surface"]
    if r["size"] == 2 and (w == 0 or a == 5):
        return YELLOW if w == 0 else WHITE if t % 6 < 3 else r["surface"]
    return r["surface"]


def zebra(r, i):
    return WHITE if i % 2 == 0 else r["surface"]


def layout(r, met):
    """{(x, z): (y, block)}: the whole surface."""
    out = {}
    a, b = ends(r)
    for t in range(a, b + 1):
        y = height(r, t)
        for w in range(-band(r), band(r) + 1):
            block = paint(r, t, w)
            for o in met:
                across, along = t - o["c"], r["c"] + w
                if abs(across) <= o["half"]:
                    if abs(w) <= r["half"]:
                        block = r["surface"]
                    elif o["t0"] <= along <= o["t1"]:
                        block = zebra(o, across + o["half"])       # over the other road
                elif abs(across) <= band(o) and abs(w) <= r["half"] and r["t0"] <= t <= r["t1"]:
                    block = zebra(r, w + r["half"])                 # over this one
            out[cell(r, t, w)] = (y, block)
    return out


def pack(data):
    return zlib.compress(json.dumps(data, separators=(",", ":")).encode(), 6)


def unpack(blob):
    return json.loads(zlib.decompress(blob))


class Roads:
    def __init__(self, plugin):
        self.plugin = plugin
        self.db = plugin.economy.db
        self.db.execute("CREATE TABLE IF NOT EXISTS roads (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, old BLOB)")
        self.db.commit()
        self.roads = {i: json.loads(b) for i, b in self.db.execute("SELECT id, body FROM roads")}
        self.first = {}            # player -> (dim, x, y, z, when): where the road starts
        self.tapped = {}
        self.choice = {}           # player -> what they picked last time
        self.busy = None

    @property
    def streets(self):
        return self.plugin.streets

    def ready(self):
        return [r for r in self.roads.values() if r.get("status") == "ready"]

    # ---------- /street ----------
    def menu(self, player):
        form = ActionForm(title=ui.app_title("editor", "Streets", "build"), content=ui.intro("Tools for building the city. Only admins see this."))
        form.add_button(ui.button("Build a road", "Lanes, sidewalks and signs in one go"), icon=ICON["road"], on_click=self.give)
        form.add_button(ui.button("Get a street sign", "For a road you built yourself"), icon=ICON["sign"], on_click=self.streets.give_sign)
        form.add_button(ui.button("Signs and lights", "Traffic lights, stop signs, speed limits, street lights"), icon=ICON["lights"], on_click=self.plugin.traffic.menu)
        if self.roads:
            form.add_button(ui.button("Take away a road", "Puts back what was there before"), icon=ICON["undo"], on_click=self.list)
        ui.close(form)
        player.send_form(form)

    def give(self, player):
        if not player.is_op:
            return
        plots = self.plugin.plots
        if not plots.has_tool(player, "road"):
            plots.give_tool(player, "road")
        self.first.pop(str(player.unique_id), None)
        ui.say(player, "good", "Hold the §fRoad Builder§a and tap the ground where the middle of the road starts. Then tap where it ends.")

    # ---------- the two taps ----------
    def holding(self, stack):
        return self.plugin.plots.tool_kind(stack) == "road"

    def on_break(self, event):
        """The Road Builder never breaks anything. True when stopped."""
        try:
            if not self.holding(event.player.inventory.item_in_main_hand):
                return False
        except Exception:
            return False
        event.is_cancelled = True
        return True

    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if not event.has_item or not self.holding(event.item):
            return False
        event.is_cancelled = True
        p = event.player
        if not event.has_block or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
            return True
        uid, now = str(p.unique_id), time.time()
        if now - self.tapped.get(uid, 0) < 0.6:
            return True
        self.tapped[uid] = now
        if not p.is_op:
            ui.say(p, "bad", "Only admins can use the Road Builder.")
            return True
        b = event.block
        self.tap(p, b.dimension.name, b.x, b.y - (1 if is_a(b.type, LOOSE) else 0), b.z)
        return True

    def tap(self, p, dim, x, y, z):
        uid = str(p.unique_id)
        a = self.first.get(uid)
        if a is None or a[0] != dim or time.time() - a[4] > 600:
            self.first[uid] = (dim, x, y, z, time.time())
            return ui.say(p, "good", f"The road starts at §f{x}, {z}§a. Now tap where it ends (up to {MAX_LEN} blocks away).")
        if max(abs(x - a[1]), abs(z - a[3])) < MIN_LEN - 1:
            self.first[uid] = (dim, x, y, z, time.time())
            return ui.say(p, "info", f"That's too close, so the road now starts at §f{x}, {z}§7. Tap where it ends.")
        self.form(p, a[:4], (dim, x, y, z))

    def on_quit(self, player):
        for d in (self.first, self.tapped, self.choice):
            d.pop(str(player.unique_id), None)

    def shape(self, a, b, size, sw, surface, name="", sfx="", cross="none", limit=0, lamps=False):
        """A road between two tapped spots, fitted to the roads it meets. cross: what stands at crossings (CROSS); limit: km/h,
        0 = none, -1 = the usual one for its size (or what the rest of the street has); lamps: street lights."""
        axis = "x" if abs(b[1] - a[1]) >= abs(b[3] - a[3]) else "z"
        i, j = (1, 3) if axis == "x" else (3, 1)
        lo, hi = (a, b) if a[i] <= b[i] else (b, a)
        r = {"dim": a[0], "axis": axis, "c": a[j], "t0": lo[i], "t1": hi[i], "y0": lo[2], "y1": hi[2], "size": size, "half": SIZES[size]["half"],
             "sw": sw, "surface": SURFACES[surface][1], "name": name, "sfx": sfx, "cross": cross, "limit": limit, "lamps": lamps}
        return fit(r, self.ready())

    def form(self, p, a, b):
        old = self.choice.get(str(p.unique_id)) or {}
        old = {"size": 1, "sw": 2, "surface": 0, "cross": 0, "limit": 0, "lamps": True, **old}
        r = self.shape(a, b, old["size"], old["sw"], old["surface"])
        # a longer version of a road that is there: the same name and look
        same = next((o for o in self.ready() if o["dim"] == r["dim"] and o["axis"] == r["axis"] and o["c"] == r["c"] and (o["t1"] + 1 == r["t0"] or r["t1"] + 1 == o["t0"])), None)
        if same:
            old = {**old, "size": same["size"], "sw": same["sw"], "surface": next((i for i, s in enumerate(SURFACES) if s[1] == same["surface"]), 0)}
        way = "east to west" if r["axis"] == "x" else "north to south"

        limits = [-1, 0, *T.LIMITS]

        def submit(pl, data):
            try:
                v = json.loads(data)
                size, sw, surface = int(v[0]), max(1, min(4, int(float(v[1])))), int(v[4])
                cross, limit, lamps = int(v[5]), int(v[6]), bool(v[7])
                SIZES[size], SURFACES[surface], CROSS[cross], limits[limit]
                name, sfx = clean_name(v[2], ORDER[int(v[3])]) if str(v[2] or "").strip() else ("", "")
            except ValueError as e:
                return ui.say(pl, "bad", (str(e) if "street name" in str(e).lower() else "That didn't work.") + " Tap the end of the road again.")
            except (IndexError, TypeError):
                return ui.say(pl, "bad", "That didn't work. Tap the end of the road again.")
            self.choice[str(pl.unique_id)] = {"size": size, "sw": sw, "surface": surface, "cross": cross, "limit": limit, "lamps": lamps}
            self.check(pl, self.shape(a, b, size, sw, surface, name, sfx, CROSS[cross][0], limits[limit], lamps))
        p.send_form(ModalForm(title=ui.app_title("editor", "Build a road", "build"), controls=[
            Dropdown(f"{r['t1'] - r['t0'] + 1} blocks long, {way}. How wide?", [f"{s['name']} ({s['about']})" for s in SIZES], old["size"]),
            Slider("Sidewalk on each side, in blocks", 1, 4, 1, old["sw"]),
            TextInput("Street name (leave empty for no signs)", "e.g. Galaxy", same["name"] if same else ""),
            Dropdown("Ending", LABELS, ORDER.index(same["sfx"] if same and same["name"] else ORDER[0])),
            Dropdown("Road surface", [s[0] for s in SURFACES], old["surface"]),
            Dropdown("At crossings", [c[1] for c in CROSS], old["cross"]),
            Dropdown("Speed limit", ["Usual for its size (" + ", ".join(map(str, T.USUAL)) + " km/h)", "No limit"] + [f"{n} km/h" for n in T.LIMITS], old["limit"]),
            Toggle("Street lights", old["lamps"])], submit_button="Check the ground", on_submit=submit))

    # ---------- what's in the way ----------
    def names_wrong(self, p, r, met):
        st, k = self.streets, key_of(r)
        if not k:
            return None
        if any(key_of(o) == k for o in met):
            return f"{road_name(r)} can't cross itself. Give this road another name."
        line = st.streets.get(k)
        if line and line["dim"] == r["dim"]:
            if line["axis"] != r["axis"]:
                return f"{road_name(r)} already runs the other way. A street can't turn a corner: give this road another name."
            if any(abs((z if r["axis"] == "x" else x) - r["c"]) > 48 for x, z in line["pts"]):
                return f"There's already a {road_name(r)} on another line. Pick another name."
        x, z = cell(r, r["t0"], 0)
        return st.bad_name(p, {"dim": r["dim"], "x": x, "z": z, "a": [r["name"], r["sfx"]], "b": None})

    def in_plot(self, r):
        """The first plot this road would run through. (Protected areas like a city are fine: only admins build roads.)"""
        x1, z1, x2, z2 = rect(r)
        low, high = min(r["y0"], r["y1"]) - DEEP, max(r["y0"], r["y1"]) + CLEAR
        for p in self.plugin.plots.plots.values():
            if p.get("kind") != "area" and p["dim"] == r["dim"] and p["x1"] <= x2 and p["x2"] >= x1 and p["z1"] <= z2 and p["z2"] >= z1 \
                    and p.get("bottom", -999) <= high and p.get("top", 999) >= low:
                return p
        return None

    def plan_signs(self, p, r, met):
        """(new signs, ids of signs that make room for them), or raises ValueError with what's in the way."""
        st = self.streets
        x1, z1, x2, z2 = rect(r)
        here = {sid: s for sid, s in st.signs.items() if s["dim"] == r["dim"] and x1 <= s["x"] <= x2 and z1 <= s["z"] <= z2
                and -1 <= s["y"] - min(r["y0"], r["y1"]) and s["y"] <= max(r["y0"], r["y1"]) + CLEAR}
        new, facing, turned = [], ("south", "east") if r["axis"] == "x" else ("east", "south"), {}

        def add(t, w, cross=None):
            x, z = cell(r, t, w)
            new.append({"dim": r["dim"], "x": x, "y": height(r, t) + 1, "z": z, "facing": facing[0], "high": 3, "a": [r["name"], r["sfx"]],
                        "b": [cross["name"], cross["sfx"]] if cross else None, "owner": str(p.xuid), "owner_name": p.name})
        if r["name"]:
            for o in met:
                if o.get("name"):
                    spots = [(o["c"] + d * (o["half"] + 1), w) for w in (r["half"] + 1, -r["half"] - 1) for d in (-1, 1)]
                    good = [(t, w) for t, w in spots if r["t0"] <= t <= r["t1"] and o["t0"] <= r["c"] + w <= o["t1"]] or [(t, w) for t, w in spots if r["t0"] <= t <= r["t1"]]
                    if good:
                        add(*good[0], o)
            k = key_of(r)
            for t in (r["t0"] + 1, r["t1"] - 1):
                x, z = cell(r, t, r["half"] + 1)
                near = [s for s in [*st.signs.values(), *new] if s["dim"] == r["dim"] and any(s.get(q) and street_key(*s[q]) == k for q in ("a", "b"))]
                if not any(math.dist((x, z), (s["x"], s["z"])) <= SIGN_GAP for s in near):
                    add(t, r["half"] + 1)
        covered = {street_key(*s[q]) for s in new for q in ("a", "b") if s.get(q)}
        gone = []
        for sid, s in here.items():
            w = (s["z"] if r["axis"] == "x" else s["x"]) - r["c"]
            t = s["x"] if r["axis"] == "x" else s["z"]
            taken = any((n["x"], n["z"]) == (s["x"], s["z"]) for n in new)
            if not taken and (abs(w) > r["half"] or not r["t0"] <= t <= r["t1"]):
                continue                            # it stands on the sidewalk: fine
            if not {street_key(*s[q]) for q in ("a", "b") if s.get(q)} <= covered:
                raise ValueError(f"The street sign for {' and '.join(full_name(*s[q]) for q in ('a', 'b') if s.get(q))} is in the way at {s['x']}, {s['z']}. Tap it and take it down first.")
            gone.append(sid)
        return new, gone

    def plan_traffic(self, r, met, signs, gone):
        """(new lights and signs, ids of the ones that make room): everything of that kind on the new strip goes, and comes back
        when the road is taken away. traffic.py says what goes where."""
        tr = self.plugin.traffic
        x1, z1, x2, z2 = rect(r)
        low, high = min(r["y0"], r["y1"]) - 1, max(r["y0"], r["y1"]) + CLEAR
        off = [i for i, s in tr.items.items() if s["dim"] == r["dim"] and x1 <= s["x"] <= x2 and z1 <= s["z"] <= z2 and s["y"] <= high and s["y"] + s["high"] >= low]
        taken = {(s["x"], s["z"]) for i, s in self.streets.signs.items() if s["dim"] == r["dim"] and i not in gone} | {(s["x"], s["z"]) for s in signs} \
            | {(s["x"], s["z"]) for i, s in tr.items.items() if s["dim"] == r["dim"] and i not in off}
        moved = [(s, o) for s in (tr.items[i] for i in off) if s["kind"] == "speed" for o in met if o["axis"] == T.axis_of(s["facing"]) and T.on_road(o, s["x"], s["z"])]
        return T.plan(r, met, taken, r.get("cross", "none"), self.limit_of(r), r.get("lamps", False), moved), off

    def limit_of(self, r):
        n = r.get("limit") or 0
        return n if n >= 0 else self.plugin.traffic.limits().get(key_of(r)) or T.USUAL[r["size"]]

    def look(self, r, met, gone):
        """(job helper) Reads the strip. Returns (changes, problem, built): changes are [x, y, z, old type, old states, new type]."""
        st, dim = self.streets, self.streets._dim(r["dim"])
        poles = {(x, y, z): sid for (d, x, y, z), sid in st.cells.items() if d == r["dim"]}
        mine = {(x, y, z) for d, x, y, z in self.plugin.traffic.cells if d == r["dim"]}      # (they make room, see plan_traffic)
        up, down, top, built = [], [], [], {}
        ours = {s[1] for s in SURFACES} | {WALK, YELLOW, WHITE}
        x1, z1, x2, z2 = rect(r)
        stop = time.perf_counter() + BUDGET
        for (x, z), (y, block) in layout(r, met).items():
            if time.perf_counter() > stop:
                yield 1
                if not area_loaded(dim, x1, z1, x2, z2, max_age=0):
                    return None, "That area unloaded. Stand closer and try again.", {}
                stop = time.perf_counter() + BUDGET
            sign_here = any((x, y + h, z) in poles and poles[(x, y + h, z)] not in gone for h in (1, 2, 3))
            dip = []                                # filled only when there's ground below (a bridge stays open)
            for h in range(CLEAR, -DEEP - 2, -1):
                c = (x, y + h, z)
                if c in poles or c in mine or h > 0 and sign_here:
                    continue
                b = dim.get_block_at(*c)
                t = str(b.type)
                if h < 0 and not is_a(t, LOOSE):
                    down += dip                     # solid ground
                    break
                if h < -DEEP:
                    break
                new = AIR if h > 0 else block if h == 0 else FILL
                if t == new:
                    continue
                if keeps(t):
                    return None, f"There's a {short(t).replace('_', ' ')} in the way at {x}, {y + h}, {z}. Move it first.", {}
                if h > 0 and is_a(t, LIQUID):
                    return None, f"The road would be under {short(t).replace('flowing_', '')} at {x}, {z}. Build it higher.", {}
                if h >= 0 and t not in ours and (not is_a(t, NATURE) or is_a(t, MADE)):
                    built[t] = built.get(t, 0) + 1
                (up if h > 0 else top if h == 0 else dip).append([*c, t, dict(b.data.block_states), new])
        return down + top + up, None, built

    def keep(self, r, on):
        x1, z1, x2, z2 = rect(r)
        line = f"tickingarea add {x1} 0 {z1} {x2} 0 {z2} gsmp_road true" if on else "tickingarea remove gsmp_road"
        self.streets.cmd(f"execute in {dim_cmd(r['dim'])} run {line}")

    def loaded(self, r):
        """(job helper) Waits up to a minute for the strip to load. True when it did."""
        for _ in range(60):
            if area_loaded(self.streets._dim(r["dim"]), *rect(r), max_age=0):
                return True
            yield 20
        return False

    def start(self, player, r, job):
        if self.busy and time.time() - self.busy < 300:
            return ui.say(player, "info", "The Road Builder is still busy with another road. Try again in a moment.")
        self.busy = time.time()
        uid = player.unique_id

        def tell(kind, text):
            p = alive(self.plugin, uid)
            if p is not None:
                ui.say(p, kind, text)

        def whole():
            self.keep(r, False)                # one that a crash left behind
            self.keep(r, True)
            try:
                yield 5
                if not (yield from self.loaded(r)):
                    return tell("bad", "That area didn't load. Stand closer and try again.")
                yield from job(tell)
            except Exception as e:
                self.plugin.logger.warning(f"Road Builder: {type(e).__name__}: {e}")
                tell("bad", "Something went wrong with that road. If part of it was built, take it away with /street.")
            finally:
                self.busy = None
                self.keep(r, False)
        self.plugin.plots.run(whole())

    def problem(self, p, r):
        """(problem, roads it meets, new signs, signs that go)"""
        why = trouble(r, self.ready())
        met = crossings(r, self.ready())
        why = why or self.names_wrong(p, r, met)
        if not why:
            plot = self.in_plot(r)
            why = f"That would go through {self.plugin.plots.label(plot)}. Move the road, or make it narrower." if plot else None
        if why:
            return why, met, [], []
        try:
            return (None, met, *self.plan_signs(p, r, met))
        except ValueError as e:
            return str(e), met, [], []

    def check(self, player, r):
        """Looks at the ground, then asks before building."""
        why, met, new, gone = self.problem(player, r)
        if why:
            return ui.say(player, "bad", why + " Then tap the end of the road again.")
        uid = player.unique_id

        def job(tell):
            changes, why, built = yield from self.look(r, met, gone)
            if why:
                return tell("bad", why + " Then tap the end of the road again.")
            p = alive(self.plugin, uid)
            if p is None:
                return
            size = SIZES[r["size"]]
            climb = abs(r["y1"] - r["y0"])
            rows = [ui.intro("Nothing has changed yet."),
                    ui.kv("Road", f"{road_name(r)}, {r['t1'] - r['t0'] + 1} blocks long") + "\n" + ui.kv("Width", f"{2 * r['half'] + 1} + {r['sw']} sidewalk on each side")
                    + (f"\n{ui.kv('Climbs', f'{climb} blocks')}" if climb else "")]
            if met:
                rows.append(ui.kv("Meets", ", ".join(road_name(o) for o in met)))
            rows.append(ui.kv("Street signs", str(len(new)) if new else "none"))
            kinds = [s["kind"] for s in self.plan_traffic(r, met, new, gone)[0]]
            extra = [f"{kinds.count(k)} {T.NAMES[k].lower()}{'s' if kinds.count(k) != 1 else ''}" for k in T.NAMES if k in kinds]
            if extra:
                rows.append(ui.kv("Also", ", ".join(extra) + (f" ({self.limit_of(r)} km/h)" if "speed" in kinds else "")))
            if built:
                most = sorted(built.items(), key=lambda q: -q[1])[:3]
                rows.append(f"§eThis removes {sum(built.values()):,} blocks that look built, like {', '.join(short(b).replace('_', ' ') for b, _ in most)}.")
            rows.append("§7You can take it away again later with /street.")
            form = ActionForm(title=ui.app_title("editor", "Build it?", "build"), content=ui.page(rows))
            form.add_button(ui.button("Build the road", f"{size['name']}, {len(changes):,} blocks"), icon=ICON["go"], on_click=lambda q: self.build(q, r))
            ui.close(form, "Cancel")
            p.send_form(form)
        self.start(player, r, job)

    # ---------- building and taking away ----------
    def save(self, rid, r, old=None):
        if rid is None:
            rid = self.db.execute("INSERT INTO roads (body, old) VALUES (?, ?)", (json.dumps(r), old)).lastrowid
        else:
            self.db.execute("UPDATE roads SET body = ? WHERE id = ?", (json.dumps(r), rid))
        self.db.commit()
        self.roads[rid] = r
        return rid

    def put(self, r, rows):
        """(job helper) Sets [(x, y, z, only when it's this type, new type, new states)] a little per tick."""
        dim, make = self.streets._dim(r["dim"]), self.plugin.server.create_block_data
        plain, stop, skipped = {}, time.perf_counter() + BUDGET, 0
        for x, y, z, was, new, states in rows:
            if time.perf_counter() > stop:
                yield 1
                while not area_loaded(dim, *rect(r), max_age=0):
                    yield 20
                self.busy = time.time()
                stop = time.perf_counter() + BUDGET
            b = dim.get_block_at(x, y, z)
            if str(b.type) != was:
                skipped += 1
                continue
            if states:
                data = make(new, states)
            else:
                data = plain.get(new) or plain.setdefault(new, make(new))
            b.set_data(data, False)
        return skipped

    def build(self, player, r):
        if not player.is_op:
            return
        why, met, new, gone = self.problem(player, r)      # the form may have been open for a while
        if why:
            return ui.say(player, "bad", why)
        self.first.pop(str(player.unique_id), None)

        def job(tell):
            changes, why, _ = yield from self.look(r, met, gone)
            if why:
                return tell("bad", why)
            tell("info", f"Building {road_name(r)}...")
            tr = self.plugin.traffic
            pieces, off = self.plan_traffic(r, met, new, gone)
            r.update(status="building", signs=[], pieces=[], off=[{**tr.items[i], "id": i} for i in off], moved=[self.streets.signs[i] for i in gone if i in self.streets.signs], moved_ids=[i for i in gone if i in self.streets.signs], at=int(time.time()), by=player_name)
            rid = self.save(None, r, pack(changes))        # saved before the first block changes
            order = sorted(changes, key=lambda q: -q[1])   # from the top, so nothing is left hanging
            tr.swap([], off)
            yield from self.put(r, [(x, y, z, was, now, None) for x, y, z, was, _, now in order])
            r["signs"] = self.streets.swap(new, gone)
            r["pieces"] = tr.swap(pieces)
            r["status"] = "ready"
            self.save(rid, r)
            speed = next((s["limit"] for s in pieces if s["kind"] == "speed" and s["limit"] == self.limit_of(r)), None)
            if speed and key_of(r):
                tr.set_limit(key_of(r), speed)              # the rest of the street follows
            yield 20                                        # the blades go up while the area is still loaded
            tell("good", f"{road_name(r)} is ready!" + (" Plots next to it get an address by themselves." if new else "") + " §7To take it away, type §f/street")
        player_name = player.name
        self.start(player, r, job)

    def list(self, player):
        form = ActionForm(title=ui.app_title("editor", "Take away a road", "build"), content=ui.intro("Newest first. Pick one to put back what was there before."))
        for rid, r in sorted(self.roads.items(), reverse=True)[:40]:
            x, z = cell(r, (r["t0"] + r["t1"]) // 2, 0)
            form.add_button(ui.button(road_name(r), f"{r['t1'] - r['t0'] + 1} blocks at {x}, {z}" + ("" if r.get("status") == "ready" else " · not finished")), icon=ICON["road"],
                            on_click=lambda p, i=rid: self.ask(p, i))
        ui.back(form, self.menu)
        player.send_form(form)

    def ask(self, player, rid):
        r = self.roads.get(rid)
        if r is None:
            return
        later = [o for i, o in self.roads.items() if i > rid and touch(r, o)]
        if later:
            return ui.say(player, "bad", f"{road_name(later[-1])} was built onto {road_name(r)} later. Take that one away first.")
        form = ActionForm(title=ui.app_title("editor", f"Take away {road_name(r)}?", "build"), content=ui.page([
            ui.intro("The land goes back to how it was before the road."), "Its signs and lights go too. Anything that was built on the road since then stays."]))
        form.add_button(ui.button("Take it away", road_name(r)), icon=ICON["undo"], on_click=lambda p: self.undo(p, rid))
        ui.back(form, self.list)
        player.send_form(form)

    def undo(self, player, rid):
        r = self.roads.get(rid)
        if r is None or not player.is_op or any(i > rid and touch(r, o) for i, o in self.roads.items()):
            return

        def job(tell):
            changes = unpack(self.db.execute("SELECT old FROM roads WHERE id = ?", (rid,)).fetchone()[0])
            self.save(rid, {**r, "status": "leaving"})
            st = self.streets
            mine = [i for i in r.get("signs") or [] if i in st.signs]
            moved = r.get("moved") or [] if r.get("signs") or r.get("status") == "ready" else []
            st.swap([], mine, settle=not moved)            # signs that come back go up last, and only then streets are worked out again
            tr = self.plugin.traffic
            tr.swap([], r.get("pieces") or [])
            left = yield from self.put(r, [(x, y, z, now, was, states) for x, y, z, was, states, now in sorted(changes, key=lambda q: q[1])])
            if moved:
                back = dict(zip(r.get("moved_ids") or [], st.swap(moved)))
                for i, o in self.roads.items():         # the road they belong to knows them by their new numbers
                    if any(n in back for n in o.get("signs") or []):
                        self.save(i, {**o, "signs": [back.get(n, n) for n in o["signs"]]})
            tr.swap(r.get("off") or [])
            self.db.execute("DELETE FROM roads WHERE id = ?", (rid,))
            self.db.commit()
            self.roads.pop(rid, None)
            yield 20
            tell("good", f"{road_name(r)} is gone." + (f" {left:,} blocks had been changed since, so they stayed." if left else ""))
        self.start(player, r, job)
