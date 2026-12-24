"""The Editor (/editor, admins): change a lot of blocks at once, with taps and menus instead of typed commands.

Tap two corners with the Editor Wand and a menu opens: fill, replace, clear, copy, move, repeat, make the land flat, or build a
road from one corner to the other (roads.py does that). A copy is put down by tapping where it should go; an outline shows the
spot first, and it can be turned and moved a little. Copies can be kept by name (saved builds) and put down anywhere later.

What it never changes: other players' plots, chests and everything else that keeps something inside (the same list as the Road
Builder), our own blocks and machines (elevators, crates, wall signs, minigame arenas). Those spots are left alone and counted,
and a big change, or one that has to leave something alone, asks first.

Every change is saved (table `editor_history`) before the first block changes, so it can be undone and redone, also after a
restart. Blocks someone changed since then are left alone. One change runs at a time, a little every tick.
"""

import json
import time
import zlib
from array import array

from endstone.form import ActionForm, Dropdown, ModalForm, Slider, TextInput

from endstone_galaxylink import ui
from endstone_galaxylink.floating import dim_cmd
from endstone_galaxylink.roads import AIR, LOOSE, MADE, MIN_LEN, NATURE, is_a, keeps, short
from endstone_galaxylink.safety import alive, area_loaded, run_cmd

PERMISSION = "galaxylink.command.editor"
MAX_SIDE = 128             # blocks (one ticking area holds up to 100 chunks)
MAX_BLOCKS = 150_000       # in one change
ASK = 5000                 # a change this big asks first
HISTORY = 30               # changes kept per person
MAX_BUILDS = 60
BUDGET = 0.012             # seconds of one tick
UP, DOWN = 24, 8           # "Make it flat": hills this high go, holes this deep are filled
LOW = {"Overworld": -64, "Nether": 0, "TheEnd": 0}
HIGH = {"Overworld": 319, "Nether": 127, "TheEnd": 255}
MORE_KEEPS = ("cauldron", "piston", "statue", "suspicious", "lodestone", "moving_block", "sculk_catalyst", "sculk_shrieker", "sculk_sensor")
# blocks that can't be picked for filling: half of something, or not a real block
NO_FILL = ("door", "element_", "info_update", "reserved", "client_request", "unknown", "structure", "border_block", "barrier", "light_block", "piston",
           "fire", "invisible", "double_plant", "tall_", "sunflower", "bubble_column", "jigsaw", "deny", "allow", "chemi", "camera", "glowingobsidian", "netherreactor")
GROUPS = [("Roads and paths", ["gray_concrete", "black_concrete", "smooth_stone", "yellow_concrete", "white_concrete", "cobblestone", "gravel", "grass_path", "stone_bricks", "brick_block"]),
          ("Stone", ["stone", "cobblestone", "stone_bricks", "smooth_stone", "andesite", "polished_andesite", "diorite", "polished_diorite", "granite", "polished_granite", "deepslate",
                     "deepslate_bricks", "brick_block", "sandstone", "smooth_sandstone", "quartz_block", "smooth_quartz"]),
          ("Wood", ["oak_planks", "spruce_planks", "birch_planks", "jungle_planks", "acacia_planks", "dark_oak_planks", "mangrove_planks", "cherry_planks", "oak_log", "spruce_log", "birch_log",
                    "dark_oak_log"]),
          ("Concrete", [f"{c}_concrete" for c in ("white", "light_gray", "gray", "black", "brown", "red", "orange", "yellow", "lime", "green", "cyan", "light_blue", "blue", "purple", "magenta", "pink")]),
          ("Glass and lights", ["glass", "white_stained_glass", "light_blue_stained_glass", "gray_stained_glass", "tinted_glass", "glowstone", "sea_lantern", "shroomlight", "ochre_froglight"]),
          ("Land and water", ["grass_block", "dirt", "sand", "gravel", "oak_leaves", "spruce_leaves", "snow", "ice", "moss_block", "water"])]
WAYS = {"north": (0, -1), "east": (1, 0), "south": (0, 1), "west": (-1, 0)}
COMPASS = ["north", "east", "south", "west"]
JOINS = ("_wall", "fence", "glass_pane", "_bars", "stairs")          # these reach out to their neighbours: the game works that out when they're new
I = lambda n: f"textures/ui/gsmp_mi_{n}"


# ---------------------------------------------------------------- turning blocks (no world needed)
def _turn_name(n):
    return COMPASS[(COMPASS.index(n) + 1) % 4] if n in COMPASS else n


FACING = {2: 5, 5: 3, 3: 4, 4: 2}                                  # north east south west
STAIRS = {3: 0, 0: 2, 2: 1, 1: 3}
TRAPDOOR = {3: 0, 0: 2, 2: 1, 1: 3}
RAIL = {0: 1, 1: 0, 4: 2, 2: 5, 5: 3, 3: 4, 6: 7, 7: 8, 8: 9, 9: 6}
CORAL = {0: 2, 2: 1, 1: 3, 3: 0}
LEVER = {"up_north_south": "up_east_west", "up_east_west": "up_north_south", "down_north_south": "down_east_west", "down_east_west": "down_north_south"}


def turn_states(block, states):
    """The states of a block after a quarter turn to the right."""
    out = dict(states)
    for k, v in states.items():
        name = k.split(":")[-1]
        if name in ("cardinal_direction", "facing_direction", "block_face", "torch_facing_direction", "lever_direction") and isinstance(v, str):
            out[k] = LEVER.get(v) or _turn_name(v)
        elif name == "facing_direction":
            out[k] = FACING.get(v, v)
        elif name == "weirdo_direction":
            out[k] = STAIRS.get(v, v)
        elif name == "direction" and isinstance(v, int):
            out[k] = TRAPDOOR.get(v, v) if "trapdoor" in block else (v + 1) % 4
        elif name in ("pillar_axis", "portal_axis"):
            out[k] = {"x": "z", "z": "x"}.get(v, v)
        elif name == "rail_direction":
            out[k] = RAIL.get(v, v) if v < 6 or short(block) == "rail" else v
        elif name == "ground_sign_direction":
            out[k] = (v + 4) % 16
        elif name == "vine_direction_bits":                         # south 1, west 2, north 4, east 8
            out[k] = (v << 1 | v >> 3) & 15
        elif name == "coral_direction":
            out[k] = CORAL.get(v, v)
        elif name == "multi_face_direction_bits":                   # down 1, up 2, then the four sides
            out[k] = v & 3 | (v << 1 & 0b111000) | (v >> 3 & 0b100)
        elif name == "orientation" and isinstance(v, str):
            out[k] = "_".join(_turn_name(q) for q in v.split("_"))
        else:
            head, _, last = k.rpartition("_")
            if last in COMPASS and head:                            # walls, fences and panes: what they hold on to
                out[f"{head}_{_turn_name(last)}"] = v
    return out


class Piece:
    """Copied blocks: size (w, h, l), a list of [type, states] and one number per spot (-1: left out), by x, then z, then y."""
    def __init__(self, size, pal, cells):
        self.size, self.pal, self.cells = tuple(size), pal, cells

    def turned(self, times):
        out = self
        for _ in range(times % 4):
            w, h, l = out.size
            old, new = out.cells, array("i", bytes(4 * len(out.cells)))
            for x in range(w):
                for z in range(l):
                    a, b = (x * l + z) * h, ((l - 1 - z) * w + x) * h
                    new[b:b + h] = old[a:a + h]
            out = Piece((l, h, w), [[t, turn_states(t, s)] for t, s in out.pal], new)
        return out

    def count(self):
        air = {i for i, (t, _) in enumerate(self.pal) if t == AIR} | {-1}
        return sum(1 for c in self.cells if c not in air)

    def pack(self):
        return zlib.compress(json.dumps([self.size, self.pal]).encode() + b"\n" + self.cells.tobytes(), 3)

    @staticmethod
    def unpack(blob):
        head, _, rest = zlib.decompress(blob).partition(b"\n")
        cells = array("i")
        cells.frombytes(rest)
        size, pal = json.loads(head)
        return Piece(size, pal, cells)


def pack_change(pal, rows):
    return zlib.compress(json.dumps(pal).encode() + b"\n" + rows.tobytes(), 3)


def unpack_change(blob):
    """(list of [type, states], numbers: x, y, z, before, after for every block)"""
    head, _, rest = zlib.decompress(blob).partition(b"\n")
    rows = array("i")
    rows.frombytes(rest)
    return json.loads(head), rows


def box_of(a, b):
    return (min(a[0], b[0]), min(a[1], b[1]), min(a[2], b[2]), max(a[0], b[0]), max(a[1], b[1]), max(a[2], b[2]))


def size_of(box):
    return box[3] - box[0] + 1, box[4] - box[1] + 1, box[5] - box[2] + 1


def volume(box):
    w, h, l = size_of(box)
    return w * h * l


def shift(box, dx, dy, dz):
    return box[0] + dx, box[1] + dy, box[2] + dz, box[3] + dx, box[4] + dy, box[5] + dz


def spots(box):
    for x in range(box[0], box[3] + 1):
        for z in range(box[2], box[5] + 1):
            for y in range(box[1], box[4] + 1):
                yield x, y, z


def in_shape(box, x, y, z, shape):
    if shape == "floor":
        return y == box[1]
    side = x in (box[0], box[3]) or z in (box[2], box[5])
    return side if shape == "walls" else side or y in (box[1], box[4]) if shape == "room" else True


def outline(box, px, py, pz, reach=40, most=90):
    """Points along the 12 edges of a box that are near the player, never more than `most`."""
    x1, y1, z1, x2, y2, z2 = box[0], box[1], box[2], box[3] + 1, box[4] + 1, box[5] + 1
    out = []

    def line(lo, hi, at, make):
        a, b = max(lo, int(at) - reach), min(hi, int(at) + reach)
        out.extend(make(v) for v in range(a, b + 1))
    for y in (y1, y2):
        for z in (z1, z2):
            line(x1, x2, px, lambda v: (v, y, z))
        for x in (x1, x2):
            line(z1, z2, pz, lambda v: (x, y, v))
    for x in (x1, x2):
        for z in (z1, z2):
            line(y1, y2, py, lambda v: (x, v, z))
    out = [p for p in dict.fromkeys(out) if abs(p[0] - px) <= reach and abs(p[1] - py) <= reach and abs(p[2] - pz) <= reach]
    step = -(-len(out) // most) or 1
    return out[::step]


def facing(yaw):
    return ("south", "west", "north", "east")[int(((yaw % 360) + 45) // 90) % 4]


def nice(block):
    return short(block).replace("_", " ")


def total(n):
    return f"{n:,} block{'' if n == 1 else 's'}"


class Editor:
    def __init__(self, plugin):
        self.plugin = plugin
        self.db = plugin.economy.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS editor_history (id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT NOT NULL, name TEXT, at INTEGER, label TEXT, dim TEXT, boxes TEXT, undone INTEGER DEFAULT 0, body BLOB);
            CREATE INDEX IF NOT EXISTS editor_history_who ON editor_history (xuid, id);
            CREATE TABLE IF NOT EXISTS editor_builds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, by_name TEXT, at INTEGER, blocks INTEGER, size TEXT, body BLOB);
        """)
        self.db.commit()
        self.sel = {}              # player -> {"dim", "a", "b"}: the two corners
        self.clip = {}             # player -> the copied Piece
        self.spot = {}             # player -> {"dim", "at", "turn", "air"}: where the copy goes ("at" is None until they tap)
        self.recent = {}
        self.tapped = {}
        self.busy = None
        self._names = None

    # ---------- who and what ----------
    @staticmethod
    def allowed(p):
        try:
            return bool(p.is_op or p.has_permission(PERMISSION))
        except Exception:
            return False

    def command(self, sender, args=None):
        if not hasattr(sender, "send_form"):
            return sender.send_message("Players only.")
        if not self.allowed(sender):
            return ui.say(sender, "bad", "Only admins can use the Editor.")
        word = " ".join(args or []).strip().lower()
        if word in ("undo", "redo"):
            return self.undo(sender, word == "redo")
        if not self.plugin.plots.has_tool(sender, "editor"):
            self.wand(sender)
        self.menu(sender)

    def wand(self, player):
        self.plugin.plots.give_tool(player, "editor")
        ui.say(player, "good", "Hold the §fEditor Wand§a and tap two corners. The menu opens by itself.")

    def on_quit(self, player):
        for d in (self.sel, self.clip, self.spot, self.recent, self.tapped):
            d.pop(str(player.unique_id), None)

    def _dim(self, name):
        return next((d for d in self.plugin.server.level.dimensions if d.name == name), None)

    # ---------- taps ----------
    def holding(self, stack):
        return self.plugin.plots.tool_kind(stack) == "editor"

    def on_break(self, event):
        """The wand never breaks anything. True when stopped."""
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
        p, act = event.player, PlayerInteractEvent.Action
        if event.action not in (act.RIGHT_CLICK_BLOCK, act.RIGHT_CLICK_AIR):
            return True
        uid, now = str(p.unique_id), time.time()
        if now - self.tapped.get(uid, 0) < 0.6:
            return True
        self.tapped[uid] = now
        if not self.allowed(p):
            ui.say(p, "bad", "Only admins can use the Editor.")
        elif event.action == act.RIGHT_CLICK_AIR or not event.has_block or p.is_sneaking:
            self.menu(p)
        else:
            b = event.block
            self.tap(p, b.dimension.name, b.x, b.y, b.z, is_a(b.type, LOOSE))
        return True

    def tap(self, p, dim, x, y, z, plant=False):
        uid = str(p.unique_id)
        if uid in self.spot and uid in self.clip:                    # putting down a copy: it stands on the block that was tapped
            self.spot[uid].update(dim=dim, at=(x, y if plant else y + 1, z))
            return self.place_menu(p)
        s = self.sel.get(uid)
        if s is None or s["b"] or s["dim"] != dim:
            self.sel[uid] = {"dim": dim, "a": (x, y, z), "b": None}
            return ui.say(p, "good", f"First corner: §f{x}, {y}, {z}§a. Now tap the opposite corner.")
        if s["a"] == (x, y, z):                                     # tapped twice by accident
            return ui.say(p, "info", "That's the first corner. Now tap the opposite one.")
        s["b"] = (x, y, z)
        self.menu(p)

    def corner_here(self, p):
        l = p.location
        self.tap(p, p.dimension.name, int(l.x // 1), int(l.y // 1), int(l.z // 1), True)

    def draw(self):
        """Every half second: the outline of the selection, or of the spot where the copy goes."""
        for p in self.plugin.server.online_players:
            uid = str(p.unique_id)
            if uid not in self.sel and uid not in self.spot:
                continue
            box, dim = self.target(uid) or (None, None)
            kind = "minecraft:villager_happy" if box else "minecraft:blue_flame_particle"
            if box is None and uid in self.sel:
                s = self.sel[uid]
                box, dim = box_of(s["a"], s["b"] or s["a"]), s["dim"]
            if box and dim == p.dimension.name:
                l = p.location
                for x, y, z in outline(box, l.x, l.y, l.z):
                    p.spawn_particle(kind, x, y, z)

    # ---------- the menu ----------
    def box(self, p):
        """(dim, box) of what's selected, or None."""
        s = self.sel.get(str(p.unique_id))
        return (s["dim"], box_of(s["a"], s["b"])) if s and s["b"] else None

    def menu(self, p):
        uid, got = str(p.unique_id), self.box(p)
        if uid in self.spot and uid in self.clip and self.spot[uid]["at"]:
            return self.place_menu(p)
        if got:
            w, h, l = size_of(got[1])
            text = ui.intro(f"Selected: {w} x {l}, {h} high ({total(w * h * l)}). What do you want to do?")
        else:
            text = ui.intro("Hold the Editor Wand and tap two corners to pick an area. Then this menu shows what you can do with it.")
        form = ActionForm(title=ui.app_title("editor", "Editor", "build"), content=text)
        add = lambda name, sub, icon, go: form.add_button(ui.button(name, sub), icon=I(icon), on_click=go)
        if got:
            add("Fill", "Solid, walls, floor or a hollow room", "blocks", self.fill_menu)
            add("Replace", "Swap one block for another", "refresh", self.replace_menu)
            add("Clear", "Take everything away", "trash", lambda q: self.clear(q))
            add("Copy", "Then tap where it should go", "library", self.copy)
            add("Move or repeat", "Shift it, or make a row of copies", "move", self.move_form)
            add("Make it flat", "Level the land at your first corner's height", "shovel", lambda q: self.flat(q))
            s = self.sel[uid]
            if p.is_op and max(abs(s["a"][0] - s["b"][0]), abs(s["a"][2] - s["b"][2])) >= MIN_LEN - 1:
                add("Build a road here", "From your first corner to your second", "car", self.road)
            add("Change the selection", "Taller, deeper, wider, or start over", "settings", self.adjust)
        if uid in self.clip:
            add("Put down the copy", f"{total(self.clip[uid].count())}: tap where it goes", "add", self.start_place)
        undo, redo = self.last(p, 0), self.last(p, 1)
        if undo:
            add("Undo", undo[1], "back", lambda q: self.undo(q))
        if redo:
            add("Redo", redo[1], "next", lambda q: self.undo(q, True))
        add("Saved builds", "Copies you kept, ready to put down", "star", self.builds)
        if p.is_op:
            add("Roads and streets", "Road Builder, street signs", "car", self.plugin.roads.menu)
        if not got:
            add("Put a corner where I stand", "Handy when you're flying", "target", self.corner_here)
            if not self.plugin.plots.has_tool(p, "editor"):
                add("Get the Editor Wand", "To tap the corners with", "wrench", self.wand)
        ui.close(form)
        p.send_form(form)

    def need(self, p):
        got = self.box(p)
        if got is None:
            ui.say(p, "info", "Tap two corners with the Editor Wand first.")
        return got

    def adjust(self, p):
        if not self.need(p):
            return

        def submit(q, data):
            got = self.need(q)
            if not got:
                return
            try:
                up, down, wide, again = (int(float(v)) for v in json.loads(data))
            except (ValueError, TypeError):
                return
            uid = str(q.unique_id)
            if again:
                self.sel.pop(uid, None)
                return ui.say(q, "info", "Start over: tap the first corner.")
            dim, b = got
            n = [b[0] - wide, max(LOW.get(dim, -64), b[1] - down), b[2] - wide, b[3] + wide, min(HIGH.get(dim, 319), b[4] + up), b[5] + wide]
            if any(n[i] > n[i + 3] for i in range(3)):
                return ui.say(q, "bad", "That leaves nothing selected, so it stayed the same.")
            # the first corner stays at its own height ("Make it flat" uses it)
            a, first = self.sel[uid]["a"], self.sel[uid]
            ca = tuple(n[i] if a[i] == b[i] else n[i + 3] for i in range(3))
            cb = tuple(n[i + 3] if a[i] == b[i] else n[i] for i in range(3))
            first["a"], first["b"] = (ca[0], ca[1], ca[2]), cb
            self.menu(q)
        p.send_form(ModalForm(title=ui.app_title("editor", "Change the selection", "build"), controls=[
            Slider("Taller by (blocks)", -32, 64, 1, 0), Slider("Deeper by (blocks)", -32, 64, 1, 0), Slider("Wider on every side by (blocks)", -16, 16, 1, 0),
            Dropdown("Or", ["Keep this selection", "Start over with new corners"], 0)], submit_button="Done", on_submit=submit, on_close=self.menu))

    def road(self, p):
        got = self.need(p)
        if not got or not p.is_op:
            return
        s, dim = self.sel[str(p.unique_id)], self._dim(got[0])
        ends = []
        for x, y, z in (s["a"], s["b"]):
            if not area_loaded(dim, x, z, x, z, max_age=0):
                return ui.say(p, "bad", "Stand closer to the corners and try again.")
            ends.append((got[0], x, y - (1 if is_a(dim.get_block_at(x, y, z).type, LOOSE) else 0), z))
        self.plugin.roads.form(p, *ends)

    # ---------- picking a block ----------
    def names(self):
        """Every block that can be picked."""
        if self._names is None:
            try:
                from endstone.block import BlockType
                self._names = sorted(str(b.id) for b in self.plugin.server.get_registry(BlockType))
            except Exception as e:
                self.plugin.logger.warning(f"Editor: no block list: {e}")
                self._names = ["minecraft:" + n for n in dict.fromkeys(n for _, g in GROUPS for n in g)]
            self._names = [n for n in self._names if self.can_fill(n)]
        return self._names

    @staticmethod
    def can_fill(block):
        n = short(block)
        return n == "air" or not (Editor.keeps(block) or any(w in n for w in NO_FILL) and not n.endswith("trapdoor"))

    @staticmethod
    def keeps(block):
        return keeps(block) or any(w in short(block) for w in MORE_KEEPS)

    def find(self, text):
        want = str(text or "").lower().replace("minecraft:", "").replace("_", " ").split()
        hits = [n for n in self.names() if want and all(w in short(n) for w in want)]
        joined = "_".join(want)
        return sorted(hits, key=lambda n: (short(n) != joined, not short(n).startswith(joined), len(n), n))[:30]

    def pick(self, p, title, text, done, back, air=False):
        """Asks for a block, then done(player, block)."""
        uid = str(p.unique_id)

        def chosen(q, block):
            mine = self.recent.setdefault(uid, [])
            if block in mine:
                mine.remove(block)
            mine.insert(0, block)
            del mine[6:]
            done(q, block)

        def rows(q, head, blocks, again):
            form = ActionForm(title=ui.app_title("editor", head, "build"), content="" if blocks else ui.intro("No block has that name. Try another word, like brick or oak."))
            for b in blocks:
                form.add_button(ui.button(nice(b).capitalize()), icon=I("blocks"), on_click=lambda r, b=b: chosen(r, b))
            ui.back(form, again)
            q.send_form(form)

        def ask(q):
            def submit(r, data):
                try:
                    word = json.loads(data)[0]
                except (ValueError, IndexError, TypeError):
                    return
                rows(r, "Pick a block", self.find(word), ask)
            q.send_form(ModalForm(title=ui.app_title("editor", "Find a block", "build"), controls=[TextInput("Part of its name", "e.g. brick, oak, blue concrete", "")], submit_button="Search",
                                  on_submit=submit, on_close=main))

        def main(q):
            form = ActionForm(title=ui.app_title("editor", title, "build"), content=ui.intro(text))
            form.add_button(ui.button("Find a block", "Type part of its name"), icon=I("search"), on_click=ask)
            if air:
                form.add_button(ui.button("Nothing", "Leaves the spot empty"), icon=I("trash"), on_click=lambda r: done(r, AIR))
            seen, known = list(self.recent.get(uid, [])), set(self.names())
            try:
                inv = q.inventory
                carried = [str(s.type) for s in (inv.get_item(i) for i in range(inv.size)) if s is not None]
            except Exception:
                carried = []
            for b in dict.fromkeys(carried):
                if b in known and b not in seen and len(seen) < 14:
                    seen.append(b)
            for b in seen:
                form.add_button(ui.button(nice(b).capitalize(), "Used a moment ago" if b in self.recent.get(uid, []) else "You're carrying it"), icon=I("blocks"), on_click=lambda r, b=b: chosen(r, b))
            for name, blocks in GROUPS:
                form.add_button(ui.button(name), icon=I("menu"), on_click=lambda r, name=name, blocks=blocks: rows(r, name, [b for b in ("minecraft:" + n for n in blocks) if b in known], main))
            ui.back(form, back)
            q.send_form(form)
        main(p)

    # ---------- what stays as it is ----------
    def guard(self, p, dim, box):
        """A test for the spots in a box: guard(x, y, z) says what's there that must stay, or None."""
        pl, zones, cells = self.plugin, [], {}

        def zone(why, d, x1, y1, z1, x2, y2, z2):
            if d == dim and x1 <= box[3] and x2 >= box[0] and y1 <= box[4] and y2 >= box[1] and z1 <= box[5] and z2 >= box[2]:
                zones.append((x1, y1, z1, x2, y2, z2, why))

        def plots():
            for q in pl.plots.plots.values():
                area = q.get("kind") == "area"
                if p.is_op and area or not area and q.get("status") in (None, "ready") and (q.get("owner") == str(p.xuid) or p.is_op and not q.get("owner")):
                    continue
                if area and pl.plots.bypasses(p, q):
                    continue
                zone(pl.plots.label(q), q["dim"], q["x1"], q.get("bottom", -999), q["z1"], q["x2"], q.get("top", 999), q["z2"])

        def elevators():
            for e in pl.elevators.list.values():
                ys = [f["y"] for f in e["floors"]] + [e["row"]]
                zone("an elevator", e["dim"], e["x1"], min(ys), e["z1"], e["x2"], max(ys) + 3, e["z2"])

        def bedwars():
            b = pl.bedwars.cfg.get("bounds")
            if b:
                zone("the Bedwars arena", pl.bedwars.dim().name, b[0], b[1] - 64, b[2], b[3] + 1, b[4] + 33, b[5] + 1)

        def ends():
            from endstone_galaxylink import dungeons, pvp_arenas
            for m, why in ((dungeons, "the dungeons"), (pvp_arenas, "the PvP arenas")):
                zone(why, m.DIM, m.ZONE[0], -999, m.ZONE[1], m.ZONE[2], 999, m.ZONE[3])

        def contest():
            from endstone_galaxylink.buildcontest import HEIGHT, WIDTH
            if pl.buildcontest.cfg.get("arena"):
                d, x, y, z = pl.buildcontest.arena()
                zone("the Build Contest arena", d, x, y - 1, z, x + WIDTH, y + HEIGHT + 2, z + WIDTH)

        def spleef():
            from endstone_galaxylink.arcade import SPLEEF_H, SPLEEF_W
            if pl.arcade.cfg["spleef"].get("arena"):
                d, x, y, z = pl.arcade.arena()
                zone("the Spleef arena", d, x, y, z, x + SPLEEF_W + 1, y + SPLEEF_H + 1, z + SPLEEF_W + 1)

        def single():
            for c in pl.crates.blocks:
                if c["dim"] == dim:
                    cells[(c["x"], c["y"], c["z"])] = "a crate"
            for table in (pl.logosigns.tiles, pl.logosigns.held):
                for k in table:
                    if k[0] == dim:
                        cells[tuple(k[1:])] = "a wall sign"
            for table, why in ((pl.plates.plates, "a command plate"), (pl.parkour.index, "a parkour plate")):
                for k in table:
                    d, *c = str(k).rsplit(":", 3)
                    if d == dim:
                        cells[tuple(int(float(v)) for v in c)] = why
        for part in (plots, elevators, bedwars, ends, contest, spleef, single):
            try:
                part()
            except Exception as e:
                # never guess that a place is free: say so and stop
                self.plugin.logger.warning(f"Editor: couldn't check {part.__name__}: {type(e).__name__}: {e}")
                raise ValueError("The Editor couldn't check what's protected here, so nothing changed. Please tell Claude.") from e

        def test(x, y, z):
            why = cells.get((x, y, z))
            if why:
                return why
            for x1, y1, z1, x2, y2, z2, w in zones:
                if x1 <= x <= x2 and z1 <= z <= z2 and y1 <= y <= y2:
                    return w
            return None
        return test

    # ---------- doing it ----------
    def keep(self, dim, boxes, on):
        for i, b in enumerate(boxes):
            line = f"tickingarea add {b[0]} 0 {b[2]} {b[3]} 0 {b[5]} gsmp_editor{i} true" if on else f"tickingarea remove gsmp_editor{i}"
            try:
                run_cmd(self.plugin, f"execute in {dim_cmd(dim)} run {line}", quiet=True)
            except Exception as e:
                self.plugin.logger.warning(f"Editor: {e}")

    def loaded(self, dim, boxes):
        d = self._dim(dim)
        return d is not None and all(area_loaded(d, b[0], b[2], b[3], b[5], max_age=0) for b in boxes)

    def wrong(self, dim, boxes):
        for b in boxes:
            w, h, l = size_of(b)
            if max(w, l) > MAX_SIDE:
                return f"That's {w} x {l} blocks. One change can be up to {MAX_SIDE} long and wide."
            if b[1] < LOW.get(dim, -64) or b[4] > HIGH.get(dim, 319):
                return "That would go past the top or bottom of the world."
        return None

    def work(self, player, dim, boxes, job):
        """Runs job(tell, pace) a little per tick, with the boxes loaded."""
        if self.busy and time.time() - self.busy < 300:
            return ui.say(player, "info", "The Editor is still busy. Try again in a moment.")
        why = self.wrong(dim, boxes)
        if why:
            return ui.say(player, "bad", why)
        self.busy = time.time()
        uid, clock = player.unique_id, [time.perf_counter() + BUDGET]

        def tell(kind, text):
            p = alive(self.plugin, uid)
            if p is not None:
                ui.say(p, kind, text)

        def pace():
            """Call for every block: waits for the next tick when this one's time is up."""
            if time.perf_counter() > clock[0]:
                yield 1
                waited = 0
                while not self.loaded(dim, boxes):
                    waited += 1
                    if waited > 60:
                        raise ValueError("That area unloaded. Stand closer and try again.")
                    yield 20
                self.busy = time.time()
                clock[0] = time.perf_counter() + BUDGET

        def whole():
            self.keep(dim, boxes, False)           # one that a crash left behind
            self.keep(dim, boxes, True)
            try:
                yield 5
                clock[0] = 0
                yield from job(tell, pace)
            except ValueError as e:
                tell("bad", str(e))
            except Exception as e:
                self.plugin.logger.warning(f"Editor: {type(e).__name__}: {e}")
                tell("bad", "Something went wrong. If part of it changed, undo it in the Editor.")
            finally:
                self.busy = None
                self.keep(dim, boxes, False)
        self.plugin.plots.run(whole())

    def read(self, dim, box, pace, guard=None):
        """(job helper) A Piece of what's in a box, and how many spots were left out (they keep something, or are guarded)."""
        d, w, h, l = self._dim(dim), *size_of(box)
        pal, known, cells, out = [], {}, array("i"), 0
        for x, y, z in spots(box):
            yield from pace()
            data = d.get_block_at(x, y, z).data
            i = known.get(data.runtime_id)
            if i is None:
                t = str(data.type)
                if self.keeps(t):
                    i = -1
                else:
                    i = len(pal)
                    pal.append([t, dict(data.block_states)])
                known[data.runtime_id] = i
            if i >= 0 and guard is not None and guard(x, y, z):
                i = -1
            out += i < 0
            cells.append(i)
        return Piece((w, h, l), pal, cells), out

    def change(self, player, label, dim, boxes, make, then=None, sure=False):
        """One change: make(pace, guard) (a job helper) returns (list of [type, states], {(x, y, z): number in it}). Looks at every
        spot first, asks when it's big or has to leave something alone, saves what was there, and only then changes blocks."""
        if sum(volume(b) for b in boxes) > MAX_BLOCKS * 4:
            return ui.say(player, "bad", f"That's too big. One change can be up to {MAX_BLOCKS:,} blocks.")
        uid, xuid, name = player.unique_id, str(player.xuid), player.name
        around = (*(min(b[i] for b in boxes) for i in range(3)), *(max(b[i] for b in boxes) for i in range(3, 6)))
        try:
            guard = self.guard(player, dim, around)
        except ValueError as e:
            return ui.say(player, "bad", str(e))

        def job(tell, pace):
            if not sure and sum(volume(b) for b in boxes) > ASK * 8:
                tell("info", "Looking at the area first...")
            pal, want = yield from make(pace, guard)
            if len(want) > MAX_BLOCKS:
                return tell("bad", f"That's {total(len(want))}. One change can be up to {MAX_BLOCKS:,}: do it in parts.")
            d, pal = self._dim(dim), [list(v) for v in pal]
            index = {(t, json.dumps(s, sort_keys=True)): i for i, (t, s) in enumerate(pal)}
            fresh = self.blocks(pal)                # (also finds out now if a block doesn't exist)
            now, new_id = {}, [b.runtime_id for b in fresh]
            rows, left = array("i"), {}
            for (x, y, z), n in want.items():
                yield from pace()
                data = d.get_block_at(x, y, z).data
                rid = data.runtime_id
                if rid == new_id[n]:
                    continue
                o = now.get(rid)
                if o is None:
                    t = str(data.type)
                    if self.keeps(t):
                        o = now[rid] = nice(t)
                    else:
                        s = dict(data.block_states)
                        k = (t, json.dumps(s, sort_keys=True))
                        o = index.get(k)
                        if o is None:
                            o = index[k] = len(pal)
                            pal.append([t, s])
                        now[rid] = o
                why = o if isinstance(o, str) else guard(x, y, z)
                if why:
                    left[why] = left.get(why, 0) + 1
                    continue
                rows.extend((x, y, z, o, n))
            n = len(rows) // 5
            if not n:
                return tell("info", "Nothing to change there." + self.stays(left))
            p = alive(self.plugin, uid)
            if not sure and (n > ASK or left):
                if p is not None:
                    self.ask(p, label, n, left, lambda q: self.change(q, label, dim, boxes, make, then, True))
                return
            if p is None or not self.allowed(p):
                return
            if n > ASK:
                tell("info", f"Working on {total(n)}...")
            self.db.execute("DELETE FROM editor_history WHERE xuid = ? AND undone = 1", (xuid,))
            self.db.execute("INSERT INTO editor_history (xuid, name, at, label, dim, boxes, body) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (xuid, name, int(time.time()), label, dim, json.dumps(boxes), pack_change(pal, rows)))
            self.db.execute("DELETE FROM editor_history WHERE xuid = ? AND id NOT IN (SELECT id FROM editor_history WHERE xuid = ? ORDER BY id DESC LIMIT ?)", (xuid, xuid, HISTORY))
            self.db.commit()
            yield from self.put(dim, pal, rows, pace)
            if then:
                then()
            tell("good", f"{label}: {total(n)} changed.{self.stays(left)} §7Undo is in the Editor menu.")
        self.work(player, dim, boxes, job)

    @staticmethod
    def stays(left):
        if not left:
            return ""
        most = sorted(left.items(), key=lambda q: -q[1])
        return f" {total(sum(left.values()))} left alone ({', '.join(w for w, _ in most[:3])}{'...' if len(most) > 3 else ''})."

    def ask(self, p, label, n, left, go):
        form = ActionForm(title=ui.app_title("editor", f"{label}?", "build"), content=ui.page([
            ui.intro("Nothing has changed yet."), ui.kv("Changes", total(n)),
            "§e" + self.stays(left).strip() if left else "", "§7You can undo it in the Editor menu."]))
        form.add_button(ui.button("Do it", label), icon=I("check"), on_click=go)
        ui.close(form, "Cancel")
        p.send_form(form)

    def blocks(self, pal):
        out = []
        for t, s in pal:
            try:
                out.append(self.plugin.server.create_block_data(t, s) if s else self.plugin.server.create_block_data(t))
            except Exception as e:
                raise ValueError(f"The game doesn't know the block {nice(t)} any more, so nothing changed.") from e
        return out

    def put(self, dim, pal, rows, pace, back=False):
        """(job helper) Changes the saved blocks, or puts them back. Leaves spots alone that someone changed since; returns how many."""
        d, make, skipped = self._dim(dim), self.blocks(pal), 0
        was, now = (4, 3) if back else (3, 4)
        joins = [not back and not s and any(w in t for w in JOINS) and "gate" not in t for t, s in pal]
        for i in range(0, len(rows), 5):
            yield from pace()
            b = d.get_block_at(rows[i], rows[i + 1], rows[i + 2])
            if str(b.type) != pal[rows[i + was]][0]:
                skipped += 1
                continue
            b.set_data(make[rows[i + now]], joins[rows[i + now]])
        return skipped

    # ---------- undo and redo ----------
    def last(self, p, undone):
        """(id, label) of the change that Undo (or Redo) is about."""
        order = "ASC" if undone else "DESC"
        return self.db.execute(f"SELECT id, label FROM editor_history WHERE xuid = ? AND undone = ? ORDER BY id {order} LIMIT 1", (str(p.xuid), undone)).fetchone()

    def undo(self, p, redo=False):
        if not self.allowed(p):
            return
        hit = self.last(p, 1 if redo else 0)
        if hit is None:
            return ui.say(p, "info", f"There's nothing to {'redo' if redo else 'undo'}.")
        rid, label = hit
        dim, boxes, body = self.db.execute("SELECT dim, boxes, body FROM editor_history WHERE id = ?", (rid,)).fetchone()

        def job(tell, pace):
            pal, rows = unpack_change(body)
            skipped = yield from self.put(dim, pal, rows, pace, back=not redo)
            self.db.execute("UPDATE editor_history SET undone = ? WHERE id = ?", (0 if redo else 1, rid))
            self.db.commit()
            tell("good", f"{'Done again' if redo else 'Undone'}: {label}." + (f" {total(skipped)} had been changed since, so they stayed." if skipped else ""))
        self.work(p, dim, [tuple(b) for b in json.loads(boxes)], job)

    # ---------- fill, replace, clear, flat ----------
    def fill_menu(self, p):
        form = ActionForm(title=ui.app_title("editor", "Fill", "build"), content=ui.intro("Which part of the selection?"))
        for shape, name, sub, icon in (("all", "Everything", "One solid block of it", "blocks"), ("empty", "Only the empty spots", "What's there stays", "add"), ("floor", "Floor", "The lowest layer", "menu"),
                                       ("walls", "Walls", "The four sides", "bricks"), ("room", "Hollow room", "Walls, floor and ceiling", "home")):
            form.add_button(ui.button(name, sub), icon=I(icon), on_click=lambda q, s=shape, n=name: self.pick(q, "Fill with", "Pick a block.", lambda r, b: self.fill(r, s, b), self.fill_menu))
        ui.back(form, self.menu)
        p.send_form(form)

    def fill(self, p, shape, block, label=None):
        got = self.need(p)
        if not got:
            return
        dim, box = got

        def make(pace, guard):
            want, d, loose = {}, self._dim(dim), {}
            for c in spots(box):
                yield from pace()
                if shape == "empty":
                    t = str(d.get_block_at(*c).type)
                    if t not in loose:
                        loose[t] = is_a(t, LOOSE) and not is_a(t, ("leaves",))
                    if not loose[t]:
                        continue
                elif not in_shape(box, *c, shape):
                    continue
                want[c] = 0
            return [[block, {}]], want
        if volume(box) > MAX_BLOCKS and shape in ("all", "empty"):
            return ui.say(p, "bad", f"That's {total(volume(box))}. One change can be up to {MAX_BLOCKS:,}: do it in parts.")
        self.change(p, label or f"Fill with {nice(block)}", dim, [box], make)

    def clear(self, p):
        self.fill(p, "all", AIR, "Clear")

    def replace_menu(self, p):
        """Looks at what's in the selection, then asks which block to swap."""
        got = self.need(p)
        if not got:
            return
        dim, box = got
        if volume(box) > MAX_BLOCKS:
            return ui.say(p, "bad", f"That's {total(volume(box))}. Pick up to {MAX_BLOCKS:,}.")
        uid = p.unique_id

        def job(tell, pace):
            piece, _ = yield from self.read(dim, box, pace)
            n = {}
            for c in piece.cells:
                if c >= 0:
                    n[c] = n.get(c, 0) + 1
            kinds = {}
            for i, k in n.items():
                kinds[piece.pal[i][0]] = kinds.get(piece.pal[i][0], 0) + k
            q = alive(self.plugin, uid)
            if q is None:
                return
            form = ActionForm(title=ui.app_title("editor", "Replace", "build"), content=ui.intro("Which block should go?"))
            for t, k in sorted(kinds.items(), key=lambda v: (v[0] == AIR, -v[1]))[:40]:
                form.add_button(ui.button("Empty spots" if t == AIR else nice(t).capitalize(), total(k)), icon=I("blocks"),
                                on_click=lambda r, t=t: self.pick(r, "Replace with", f"What should take the place of {'the empty spots' if t == AIR else nice(t)}?", lambda s, b: self.replace(s, t, b), self.replace_menu, air=True))
            ui.back(form, self.menu)
            q.send_form(form)
        self.work(p, dim, [box], job)

    def replace(self, p, old, new):
        got = self.need(p)
        if not got:
            return
        dim, box = got

        def make(pace, guard):
            d, want, pal, known = self._dim(dim), {}, [], {}
            for c in spots(box):
                yield from pace()
                data = d.get_block_at(*c).data
                if str(data.type) != old:
                    continue
                i = known.get(data.runtime_id)
                if i is None:                       # stairs for stairs keep the way they face
                    i = known[data.runtime_id] = len(pal)
                    pal.append([new, self.same_way(new, dict(data.block_states))])
                want[c] = i
            return pal, want
        self.change(p, f"Replace {nice(old)} with {nice(new)}", dim, [box], make)

    def same_way(self, block, states):
        """The states of the old block that the new one has too."""
        try:
            has = dict(self.plugin.server.create_block_data(block).block_states)
            both = {k: v for k, v in states.items() if k in has}
            if both:
                self.plugin.server.create_block_data(block, both)
            return both
        except Exception:
            return {}

    def flat(self, p):
        got = self.need(p)
        if not got:
            return
        dim, b = got
        y0 = self.sel[str(p.unique_id)]["a"][1]
        if (b[3] - b[0] + 1) * (b[5] - b[2] + 1) > 10_000:
            return ui.say(p, "bad", "That's too much land for one go. Pick up to 100 x 100 blocks.")
        box = (b[0], max(LOW.get(dim, -64), y0 - DOWN), b[2], b[3], min(HIGH.get(dim, 319), y0 + UP), b[5])

        def make(pace, guard):
            d, want, kinds = self._dim(dim), {}, {}

            def kind(x, y, z):
                t = str(d.get_block_at(x, y, z).type)
                if t not in kinds:
                    kinds[t] = "keep" if self.keeps(t) else "air" if t == AIR else "loose" if is_a(t, LOOSE) else "top" if short(t) in ("grass_block", "podzol", "mycelium", "sand", "red_sand", "snow") \
                        else "land" if is_a(t, NATURE) and not is_a(t, MADE) else "built"
                return kinds[t]
            for x in range(box[0], box[3] + 1):
                for z in range(box[2], box[5] + 1):
                    yield from pace()
                    k = kind(x, y0, z)
                    if k in ("built", "keep"):
                        continue                    # a building stands here: leave the whole column
                    above = [(y, kind(x, y, z)) for y in range(y0 + 1, box[4] + 1)]
                    if any(q in ("built", "keep") for _, q in above):
                        continue
                    for y, q in above:
                        if q != "air":
                            want[(x, y, z)] = 0
                    if k != "top":
                        want[(x, y0, z)] = 1
                    hole = []
                    for y in range(y0 - 1, box[1] - 1, -1):
                        if kind(x, y, z) not in ("air", "loose"):
                            break
                        hole.append(y)
                    for y in hole:
                        want[(x, y, z)] = 2
            return [[AIR, {}], ["minecraft:grass_block", {}], ["minecraft:dirt", {}]], want
        self.change(p, "Make it flat", dim, [box], make)

    # ---------- copy and put down ----------
    def copy(self, p):
        got = self.need(p)
        if not got:
            return
        dim, box = got
        if volume(box) > MAX_BLOCKS:
            return ui.say(p, "bad", f"That's {total(volume(box))}. A copy can be up to {MAX_BLOCKS:,}.")
        uid = str(p.unique_id)

        def job(tell, pace):
            piece, out = yield from self.read(dim, box, pace)
            if not piece.count():
                return tell("info", "There's nothing in there to copy.")
            if alive(self.plugin, p_uid) is None:
                return
            self.clip[uid] = piece
            self.spot[uid] = {"dim": dim, "at": None, "turn": 0, "air": False}
            tell("good", f"Copied {total(piece.count())}. Now tap the ground where the middle of it should go."
                 + (f" §e{total(out)} can't be copied (chests, signs, furniture)." if out else ""))
        p_uid = p.unique_id
        self.work(p, dim, [box], job)

    def start_place(self, p):
        uid = str(p.unique_id)
        if uid not in self.clip:
            return
        self.spot[uid] = {"dim": p.dimension.name, "at": None, "turn": 0, "air": False}
        if not self.plugin.plots.has_tool(p, "editor"):
            self.plugin.plots.give_tool(p, "editor")
        ui.say(p, "good", "Tap the ground with the Editor Wand where the middle of it should go.")

    def target(self, uid):
        """(box, dim) where the copy would go, or None."""
        s, c = self.spot.get(uid), self.clip.get(uid)
        if not s or not c or not s["at"]:
            return None
        w, h, l = c.size if s["turn"] % 2 == 0 else c.size[::-1]
        x, y, z = s["at"]
        x, z = x - w // 2, z - l // 2
        return (x, y, z, x + w - 1, y + h - 1, z + l - 1), s["dim"]

    def place_menu(self, p):
        uid = str(p.unique_id)
        got = self.target(uid)
        if not got:
            return self.menu(p)
        s, (w, h, l) = self.spot[uid], size_of(got[0])

        def turn(q):
            if uid in self.spot:
                s["turn"] = (s["turn"] + 1) % 4
                self.place_menu(q)

        def air(q):
            s["air"] = not s["air"]
            self.place_menu(q)
        form = ActionForm(title=ui.app_title("editor", "Put it here?", "build"), content=ui.intro(f"{w} x {l}, {h} high. The green outline shows the spot. Close this to look around, then tap another spot or tap the air to come back."))
        add = lambda name, sub, icon, go: form.add_button(ui.button(name, sub), icon=I(icon), on_click=go)
        add("Put it here", total(self.clip[uid].count()), "check", self.place)
        add("Turn it", f"Now turned {s['turn'] * 90} degrees" if s["turn"] else "A quarter turn to the right", "refresh", turn)
        add("Nudge it", "A few blocks up, down or to a side", "move", self.nudge)
        add("Empty spots: " + ("cleared too" if s["air"] else "left as they are"), "Tap to change", "blocks", air)
        add("Save it for later", "Keep it under Saved builds", "star", self.save_form)
        add("Cancel", "Stop putting it down", "close", self.stop_place)
        p.send_form(form)

    def stop_place(self, p):
        self.spot.pop(str(p.unique_id), None)
        self.menu(p)

    def nudge(self, p):
        ways, names = self.ways(p)

        def submit(q, data):
            s = self.spot.get(str(q.unique_id))
            try:
                way, n = json.loads(data)
                dx, dy, dz = ways[int(way)]
                n = int(float(n))
            except (ValueError, TypeError, IndexError):
                return
            if s and s["at"]:
                s["at"] = (s["at"][0] + dx * n, s["at"][1] + dy * n, s["at"][2] + dz * n)
                self.place_menu(q)
        p.send_form(ModalForm(title=ui.app_title("editor", "Nudge it", "build"), controls=[Dropdown("Which way?", names, 0), Slider("Blocks", 1, 20, 1, 1)], submit_button="Nudge", on_submit=submit,
                              on_close=self.place_menu))

    def ways(self, p):
        """The six ways to go, seen from where the player looks."""
        i = COMPASS.index(facing(p.location.yaw))
        side = [COMPASS[(i + k) % 4] for k in (0, 1, 2, 3)]
        ways = [(WAYS[s][0], 0, WAYS[s][1]) for s in side] + [(0, 1, 0), (0, -1, 0)]
        return ways, [f"{n} ({s})" for n, s in zip(("Away from me", "To my right", "Towards me", "To my left"), side)] + ["Up", "Down"]

    def place(self, p):
        uid = str(p.unique_id)
        got = self.target(uid)
        if not got:
            return
        (box, dim), s, piece = got, dict(self.spot[uid]), self.clip[uid]

        def make(pace, guard):
            return (yield from self.lay(piece.turned(s["turn"]), [box], pace, s["air"]))

        def then():
            if self.spot.get(uid, {}).get("at") == s["at"]:
                self.spot.pop(uid, None)            # (the copy itself stays, to put down again)
        self.change(p, "Put down a copy", dim, [box], make, then)

    @staticmethod
    def lay(piece, boxes, pace, air):
        """(job helper) What a change needs to put a piece into every box."""
        want, skip = {}, set() if air else {i for i, (t, _) in enumerate(piece.pal) if t == AIR}
        for box in boxes:
            for c, i in zip(spots(box), piece.cells):
                yield from pace()
                if i >= 0 and i not in skip:
                    want[c] = i
        return piece.pal, want

    # ---------- move and repeat ----------
    def move_form(self, p):
        if not self.need(p):
            return
        ways, names = self.ways(p)

        def submit(q, data):
            got = self.need(q)
            try:
                what, way, n, copies, gap = (int(float(v)) for v in json.loads(data))
                w = ways[way]
            except (ValueError, TypeError, IndexError):
                return
            if got:
                self.repeat(q, w, max(1, copies), max(0, gap)) if what else self.move(q, w, max(1, n))
        p.send_form(ModalForm(title=ui.app_title("editor", "Move or repeat", "build"), controls=[
            Dropdown("What?", ["Move it", "Repeat it (a row of copies)"], 0), Dropdown("Which way?", names, 0), Slider("Move: how many blocks", 1, 100, 1, 1),
            Slider("Repeat: how many copies", 1, 20, 1, 1), Slider("Repeat: empty blocks between copies", 0, 30, 1, 0)], submit_button="Go", on_submit=submit, on_close=self.menu))

    def move(self, p, way, n):
        dim, box = self.need(p)
        if volume(box) > MAX_BLOCKS // 2:
            return ui.say(p, "bad", f"That's {total(volume(box))}. Move up to {MAX_BLOCKS // 2:,} at a time.")
        step = tuple(v * n for v in way)
        to, uid = shift(box, *step), str(p.unique_id)

        def make(pace, guard):
            piece, _ = yield from self.read(dim, box, pace, guard)      # what must stay is not moved either
            d, pal = self._dim(dim), piece.pal + [[AIR, {}]]
            air, want = {i for i, (t, _) in enumerate(piece.pal) if t == AIR}, {}
            for c, i in zip(spots(box), piece.cells):
                yield from pace()
                if i < 0 or i in air:
                    continue
                there = (c[0] + step[0], c[1] + step[1], c[2] + step[2])
                if guard(*there) or self.keeps(d.get_block_at(*there).type):
                    raise ValueError(f"There's something in the way at {there[0]}, {there[1]}, {there[2]} that has to stay ({guard(*there) or nice(d.get_block_at(*there).type)}). Nothing was moved.")
                want.setdefault(c, len(pal) - 1)
                want[there] = i
            return pal, want

        def then():
            s = self.sel.get(uid)
            if s and s["b"] and box_of(s["a"], s["b"]) == box:
                s["a"], s["b"] = (tuple(v + q for v, q in zip(s[k], step)) for k in ("a", "b"))
        self.change(p, f"Move {total(n)}", dim, [box, to], make, then)

    def repeat(self, p, way, copies, gap):
        dim, box = self.need(p)
        if volume(box) * copies > MAX_BLOCKS:
            return ui.say(p, "bad", f"That's {total(volume(box) * copies)}. One change can be up to {MAX_BLOCKS:,}.")
        far = [(size_of(box)[i] + gap) * way[i] for i in range(3)]
        goals = [shift(box, *(v * k for v in far)) for k in range(1, copies + 1)]
        # one area per 128 blocks, not one per copy (the game allows about 10 in all)
        areas = [box]
        for g in goals:
            both = (*(min(areas[-1][i], g[i]) for i in range(3)), *(max(areas[-1][i], g[i]) for i in range(3, 6)))
            if max(size_of(both)[0], size_of(both)[2]) <= MAX_SIDE:
                areas[-1] = both
            else:
                areas.append(g)
        if len(areas) > 4:
            return ui.say(p, "bad", "That row gets too long. Make fewer copies, or put them closer together.")

        def make(pace, guard):
            piece, _ = yield from self.read(dim, box, pace)
            return (yield from self.lay(piece, goals, pace, False))
        self.change(p, f"Repeat {copies} time{'' if copies == 1 else 's'}", dim, areas, make)

    # ---------- saved builds ----------
    def save_form(self, p):
        uid = str(p.unique_id)
        if uid not in self.clip:
            return

        def submit(q, data):
            piece = self.clip.get(uid)
            try:
                name = " ".join(str(json.loads(data)[0] or "").replace("§", "").split())[:30]
            except (ValueError, IndexError, TypeError):
                return
            if not name or piece is None:
                return ui.say(q, "bad", "Type a name to save it.")
            if self.db.execute("SELECT COUNT(*) FROM editor_builds").fetchone()[0] >= MAX_BUILDS:
                return ui.say(q, "bad", f"There are already {MAX_BUILDS} saved builds. Delete one first.")
            turned = piece.turned(self.spot.get(uid, {}).get("turn", 0))
            self.db.execute("INSERT INTO editor_builds (name, by_name, at, blocks, size, body) VALUES (?, ?, ?, ?, ?, ?)",
                            (name, q.name, int(time.time()), turned.count(), json.dumps(turned.size), turned.pack()))
            self.db.commit()
            ui.say(q, "good", f"Saved as §f{name}§a. You'll find it in the Editor under Saved builds.")
            self.menu(q)
        p.send_form(ModalForm(title=ui.app_title("editor", "Save it for later", "build"), controls=[TextInput("Name", "e.g. Bus stop", "")], submit_button="Save", on_submit=submit, on_close=self.menu))

    def builds(self, p):
        rows = self.db.execute("SELECT id, name, blocks, size FROM editor_builds ORDER BY name COLLATE NOCASE").fetchall()
        form = ActionForm(title=ui.app_title("editor", "Saved builds", "build"), content=ui.intro("Pick one to put it down." if rows else "Nothing here yet. Copy something, tap a spot, and choose Save it for later."))
        for i, name, n, size in rows:
            w, h, l = json.loads(size)
            form.add_button(ui.button(name, f"{w} x {l}, {h} high, {total(n)}"), icon=I("star"), on_click=lambda q, i=i: self.build(q, i))
        ui.back(form, self.menu)
        p.send_form(form)

    def build(self, p, i):
        row = self.db.execute("SELECT name, by_name, body FROM editor_builds WHERE id = ?", (i,)).fetchone()
        if row is None:
            return self.builds(p)

        def use(q):
            self.clip[str(q.unique_id)] = Piece.unpack(row[2])
            self.start_place(q)

        def delete(q):
            self.db.execute("DELETE FROM editor_builds WHERE id = ?", (i,))
            self.db.commit()
            ui.say(q, "good", f"{row[0]} is deleted.")
            self.builds(q)

        def sure(q):
            form = ActionForm(title=ui.app_title("editor", f"Delete {row[0]}?", "build"), content=ui.intro("This can't be undone. Places where you put it down stay as they are."))
            form.add_button(ui.button("Delete it", row[0]), icon=I("trash"), on_click=delete)
            ui.back(form, lambda r: self.build(r, i))
            q.send_form(form)
        form = ActionForm(title=ui.app_title("editor", row[0], "build"), content=ui.intro(f"Saved by {row[1]}."))
        form.add_button(ui.button("Put it down", "Then tap where it should go"), icon=I("add"), on_click=use)
        form.add_button(ui.button("Delete", "Take it off this list"), icon=I("trash"), on_click=sure)
        ui.back(form, self.builds)
        p.send_form(form)
