"""Traffic lights, stop signs, speed limit signs and street lights (draw_traffic.py), and speeding tickets.

A piece is one or more poles (galaxysmp:street_pole) with the block on top (table `traffic`). The Road Builder places them; admins
also get them from /street > Signs and lights and place them by hand. They are never sold or crafted, like street signs.

  Traffic lights  follow one clock (light_for): while one road has green, the road that crosses it has red.
  Street lights   turn on when it gets dark and off in the morning.
  Speed limits    count for the whole road the sign stands at (every road with that street name). Each sign of a road shows the
                  same number. A road without a sign has no limit.
  Speeding        a driver more than GRACE km/h over the limit is told to slow down first. Who keeps going gets a ticket
                  (police.ticket): the price is in /police setup > Rules, 0 turns tickets off.

Only pieces near a player are touched, and only in loaded chunks.
"""

import json
import math
import time

from endstone.form import ActionForm, Dropdown, ModalForm

from endstone_galaxylink import money, ui
from endstone_galaxylink import roads as R       # (roads.py uses this module too: only its functions, at run time)
from endstone_galaxylink.safety import alive, area_loaded
from endstone_galaxylink.streets import EMPTY, POLE, TAIL, nearest_on, path_of

LIGHT, STOP, SPEED, LAMP = "galaxysmp:traffic_light", "galaxysmp:stop_sign", "galaxysmp:speed_limit", "galaxysmp:street_light"
KINDS = {"light": LIGHT, "stop": STOP, "speed": SPEED, "lamp": LAMP}
KIND_OF = {b: k for k, b in KINDS.items()}
NAMES = {"light": "Traffic Light", "stop": "Stop Sign", "speed": "Speed Limit sign", "lamp": "Street Light"}
HIGH = {"light": 3, "stop": 2, "speed": 2, "lamp": 4}      # poles under each piece
LIMITS = [20, 30, 40, 50, 60]                               # km/h (the same as in draw_traffic.py)
USUAL = [30, 40, 50]                                        # what a side street, a street and a main road get by themselves
GREEN, YELLOW_FOR, ALL_RED = 14, 3, 1                       # seconds
CYCLE = 2 * (GREEN + YELLOW_FOR + ALL_RED)
DUSK, DAWN = 12600, 23400                                   # time of day the street lights are on between
NEAR = 96                                                   # pieces this close to a player are kept up to date
GRACE = 10                                                  # km/h over the limit before anything happens
WARN_AFTER, TICKET_AFTER = 1.5, 4.0                         # seconds of speeding
AGAIN = 180                                                 # seconds before the same driver can get another ticket
ROADSIDE = 10                                               # a street built by hand counts this far from its line
OPPOSITE = {"north": "south", "south": "north", "east": "west", "west": "east"}
ICON = {"light": "textures/ui/gsmp_mi_warning", "stop": "textures/ui/gsmp_mi_close", "speed": "textures/ui/gsmp_mi_car", "lamp": "textures/ui/gsmp_mi_star",
        "down": "textures/ui/gsmp_mi_trash", "edit": "textures/ui/gsmp_mi_write"}


# ---------------------------------------------------------------- no world needed
def axis_of(facing):
    """The road whose drivers read a sign that faces this way."""
    return "x" if facing in ("east", "west") else "z"


def light_for(axis, now):
    """'red', 'yellow' or 'green' for the drivers on an x or z road."""
    t = (now + (0 if axis == "x" else CYCLE / 2)) % CYCLE
    return "green" if t < GREEN else "yellow" if t < GREEN + YELLOW_FOR else "red"


def is_dark(world_time):
    return DUSK <= world_time % 24000 < DAWN


def toward(axis, d):
    """The compass side a step of d along an axis goes to."""
    return ("east" if d > 0 else "west") if axis == "x" else ("south" if d > 0 else "north")


def right_of(axis, d):
    """Which side of a road (the sign of w) is on the right when driving d along its axis."""
    return d if axis == "x" else -d


def price(base, over):
    """A ticket costs the base price, twice that from 20 km/h over the limit, three times from 30."""
    return base * min(3, max(1, int(over // 10)))


def arms(r, o):
    """[(road, d)] of the ways into the crossing of r and o: a driver comes in along `road`, going d."""
    out = []
    for p, q in ((r, o), (o, r)):
        if p["t0"] < q["c"] - R.band(q):
            out.append((p, 1))
        if p["t1"] > q["c"] + R.band(q):
            out.append((p, -1))
    return out


def on_road(r, x, z):
    """(t, w) of a spot on a road's lanes or sidewalk, or None."""
    t, w = (x, z - r["c"]) if r["axis"] == "x" else (z, x - r["c"])
    return (t, w) if r["t0"] <= t <= r["t1"] and abs(w) <= R.band(r) else None


def sidewalk(roads, x, z):
    """Is this block on a sidewalk of one of these roads, and not in the lanes of any?"""
    spots = [(r, on_road(r, x, z)) for r in roads]
    spots = [(r, s) for r, s in spots if s]
    return bool(spots) and all(abs(s[1]) > r["half"] for r, s in spots)


def cells_of(s):
    """The blocks of a piece: its poles, then the block on top."""
    return [(s["x"], s["y"] + i, s["z"]) for i in range(s["high"] + 1)]


def piece(kind, r, t, w, facing, **more):
    x, z = R.cell(r, t, w)
    return {"kind": kind, "dim": r["dim"], "x": x, "y": R.height(r, min(max(t, r["t0"]), r["t1"])) + 1, "z": z, "facing": facing, "high": HIGH[kind], **more}


def plan(r, met, taken, control="auto", limit=0, lamps=False, moved=()):
    """The pieces a new road gets. taken: {(x, z)} of the sidewalk blocks in use (more are added); moved: speed limit signs that
    stood where the new road goes (they get a place next to it)."""
    out = []

    def put(kind, spots, facing, of, **more):
        for p, t, w in spots:
            x, z = R.cell(p, t, w)
            if (x, z) not in taken and sidewalk(of, x, z):
                taken.add((x, z))
                out.append(piece(kind, p, t, w, facing, **more))
                return True
        return False

    for o in met:
        ways = arms(r, o)
        if len(ways) < 3 or control == "none":
            continue                                # a corner: nobody has to wait
        lights = control == "lights" or control == "auto" and max(r["size"], o["size"]) == 2
        for p, d in ways:
            q = o if p is r else r
            side = right_of(p["axis"], d) * (p["half"] + 1)
            if lights:                              # across the crossing, on the right, where the driver looks
                far = q["c"] + d * (q["half"] + 1)
                out_side = side + (1 if side > 0 else -1)
                put("light", [(p, far, side), (p, far + d, side), (p, far, out_side), (p, far + 2 * d, side), (p, far + d, out_side)], toward(p["axis"], -d), (r, o))
            else:                                   # the smaller road waits; roads of the same size all do, except at a T: there the road that ends waits
                through = len([1 for a, _ in ways if a is p]) == 2
                if p["size"] > q["size"] or p["size"] == q["size"] and len(ways) == 3 and through:
                    continue
                near = q["c"] - d * R.band(q)         # before the crossing, on the right
                put("stop", [(p, near, side), (p, near - d, side), (p, near - 2 * d, side)], toward(p["axis"], -d), (r, o))
    for s, o in moved:                              # just past the new road
        side = 1 if (s["x"] if o["axis"] == "x" else s["z"]) >= r["c"] else -1
        w = (s["z"] if o["axis"] == "x" else s["x"]) - o["c"]
        put("speed", [(o, r["c"] + side * (R.band(r) + n), w) for n in range(2, 8)], s["facing"], (r, o), limit=s["limit"])
    if limit:
        for d, start in ((1, r["t0"]), (-1, r["t1"])):     # one for each way in
            side = right_of(r["axis"], d) * (r["half"] + 1)
            clear = [t for t in range(start + 5 * d, start + d * (r["t1"] - r["t0"]) // 2, d) if not any(abs(t - o["c"]) <= R.band(o) + 1 for o in met)]
            put("speed", [(r, t, side) for t in clear], toward(r["axis"], -d), (r, *met), limit=limit)
    if lamps:
        for n, t in enumerate(range(r["t0"] + 3, r["t1"] - 1, 14)):
            side = (1 if n % 2 == 0 else -1) * (r["half"] + 1)
            if any(abs(t - o["c"]) <= R.band(o) for o in met):
                continue
            across = "z" if r["axis"] == "x" else "x"
            put("lamp", [(r, t, side), (r, t + 1, side), (r, t - 1, side)], toward(across, -side), (r, *met))
    return out


class Traffic:
    def __init__(self, plugin):
        self.plugin = plugin
        self.db = plugin.economy.db
        self.db.execute("CREATE TABLE IF NOT EXISTS traffic (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)")
        self.db.commit()
        self.items = {i: json.loads(b) for i, b in self.db.execute("SELECT id, body FROM traffic")}
        self.cells = {}            # (dim, x, y, z) -> piece id
        self.shown = {}            # piece id -> the state its block has now
        self.driven = {}           # driver xuid -> {"at": (x, z, when), "since": speeding since, "warned", "low": slowest km/h over the limit, "limit"}
        self.ticketed = {}         # driver xuid -> when they last got a ticket
        self.last = {}
        self.zones, self.zoned = {}, 0.0
        self.turn = 0
        self.index()

    def index(self):
        self.cells = {(s["dim"], *c): i for i, s in self.items.items() for c in cells_of(s)}
        self.zoned = 0.0

    # ---------- blocks ----------
    def _dim(self, name):
        return self.plugin.streets._dim(name)

    def wanted(self, s, now=None):
        """The block states of a piece's top block right now."""
        out = {"minecraft:cardinal_direction": s["facing"]}
        if s["kind"] == "light":
            out["galaxysmp:light"] = light_for(axis_of(s["facing"]), now or time.time())
        elif s["kind"] == "speed":
            out["galaxysmp:limit"] = int(s["limit"])
        elif s["kind"] == "lamp":
            out["galaxysmp:lit"] = is_dark(int(self.plugin.server.level.time))
        return out

    def draw(self, i, s, whole=False):
        """Sets a piece's blocks (its area must be loaded)."""
        dim, make = self._dim(s["dim"]), self.plugin.server.create_block_data
        *poles, top = cells_of(s)
        if whole:
            for c in poles:
                dim.get_block_at(*c).set_data(make(POLE), False)
        states = self.wanted(s)
        dim.get_block_at(*top).set_data(make(KINDS[s["kind"]], states), False)
        self.shown[i] = states

    def wipe(self, s):
        dim = self._dim(s["dim"])
        for c in cells_of(s):
            b = dim.get_block_at(*c)
            if str(b.type) in (POLE, KINDS[s["kind"]]):
                b.set_data(self.plugin.server.create_block_data("minecraft:air"), False)

    def loaded(self, s):
        dim = self._dim(s["dim"])
        return dim is not None and area_loaded(dim, s["x"], s["z"], s["x"], s["z"])

    def free(self, s, own=()):
        """Is there room for a piece? (its area must be loaded)"""
        dim = self._dim(s["dim"])
        return all(c in own or str(dim.get_block_at(*c).type) in EMPTY for c in cells_of(s))

    def swap(self, add, remove=()):
        """Takes pieces down and puts others up (roads.py). A new one that has no room is left out. Returns the new ids."""
        for i in remove:
            s = self.items.pop(i, None)
            if s is not None:
                if self.loaded(s):
                    self.wipe(s)
                self.shown.pop(i, None)
                self.db.execute("DELETE FROM traffic WHERE id = ?", (i,))
        ids = []
        for s in add:
            if not self.loaded(s) or not self.free(s):
                continue
            s = dict(s)                             # (one that comes back keeps its number: its road still lists it)
            i = self.db.execute("INSERT INTO traffic (id, body) VALUES (?, ?)", (s.pop("id", None), json.dumps({k: v for k, v in s.items() if k != "id"}))).lastrowid
            self.items[i] = s
            self.draw(i, s, whole=True)
            ids.append(i)
        self.db.commit()
        self.index()
        return ids

    def save(self, i):
        self.db.execute("UPDATE traffic SET body = ? WHERE id = ?", (json.dumps(self.items[i]), i))
        self.db.commit()

    # ---------- every second ----------
    def tick(self):
        now = time.time()
        self.turn += 1
        spots = {}
        for p in self.plugin.server.online_players:
            spots.setdefault(p.dimension.name, []).append((p.location.x, p.location.z))
        gone = []
        for i, s in list(self.items.items()):
            if not any(abs(x - s["x"]) <= NEAR and abs(z - s["z"]) <= NEAR for x, z in spots.get(s["dim"], ())):
                self.shown.pop(i, None)                 # looked at again when someone comes back
                continue
            look = i not in self.shown or (self.turn + i) % 30 == 0
            if not look and self.wanted(s, now) == self.shown[i] or not self.loaded(s):
                continue
            if look:
                dim = self._dim(s["dim"])
                there = [str(dim.get_block_at(*c).type) for c in cells_of(s)]
                if all(t not in (POLE, KINDS[s["kind"]]) for t in there):
                    gone.append(i)                      # its plot or the whole area was reset
                    continue
                if any(t not in (POLE, KINDS[s["kind"]]) and t not in EMPTY for t in there):
                    self.shown[i] = self.wanted(s, now)
                    continue                            # something else stands in it: leave that alone
                self.draw(i, s, whole=any(t in EMPTY for t in there))
            else:
                self.draw(i, s)
        if gone:
            for i in gone:
                self.items.pop(i)
                self.shown.pop(i, None)
                self.db.execute("DELETE FROM traffic WHERE id = ?", (i,))
            self.db.commit()
            self.index()

    # ---------- placing one by hand ----------
    def on_place(self, event):
        """Only admins put these up. True when stopped."""
        placed = getattr(event, "block_placed_state", None)
        t = str(getattr(placed, "type", "") or "")
        if t in KIND_OF and not event.player.is_op:
            event.is_cancelled = True
            ui.say(event.player, "bad", "Only admins can put up traffic signs and lights.")
            return True
        return False

    def on_placed(self, event):
        b = getattr(event, "block_replaced", None)
        if b is None:
            return
        where, uid = (b.dimension.name, b.x, b.y, b.z), event.player.unique_id

        def look():
            p, dim = alive(self.plugin, uid), self._dim(where[0])
            if p is None or dim is None or not area_loaded(dim, where[1], where[3], where[1], where[3]):
                return
            block = dim.get_block_at(*where[1:])
            kind = KIND_OF.get(str(block.type))
            if kind and where not in self.cells and p.is_op:
                facing = str(dict(block.data.block_states).get("minecraft:cardinal_direction", "south"))
                self.set_up(p, {"kind": kind, "dim": where[0], "x": where[1], "y": where[2], "z": where[3], "facing": facing, "high": HIGH[kind]})
        self.plugin.streets.soon(look, 4)

    def set_up(self, p, s):
        def back(why):
            self._dim(s["dim"]).get_block_at(s["x"], s["y"], s["z"]).set_data(self.plugin.server.create_block_data("minecraft:air"), False)
            self.give(p, s["kind"], quiet=True)
            ui.say(p, "bad", why)
        if not self.free(s, own=(cells_of(s)[0],)):
            return back(f"There's no room above. A {NAMES[s['kind']]} is {s['high'] + 1} blocks high.")
        if s["kind"] == "speed":
            zone = self.zone_of_sign(s)
            if zone is None:
                return back("A Speed Limit sign goes next to a street that has a street sign, or a road from the Road Builder. It faces the drivers.")
            s["limit"] = self.limits().get(zone, USUAL[1])
        i = self.db.execute("INSERT INTO traffic (body) VALUES (?)", (json.dumps(s),)).lastrowid
        self.db.commit()
        self.items[i] = s
        self.draw(i, s, whole=True)
        self.index()
        if s["kind"] == "speed":
            return self.limit_form(p, i)
        ui.say(p, "good", {"light": "The Traffic Light works by itself. Put one up for each way into the crossing, facing the drivers.",
                           "stop": "The Stop Sign is up.", "lamp": "The Street Light turns on when it gets dark."}[s["kind"]])

    def give(self, p, kind, quiet=False):
        from endstone.inventory import ItemStack
        if not p.is_op:
            return
        money.give(p, ItemStack(KINDS[kind], 1))
        if not quiet:
            ui.say(p, "good", f"Here's a {NAMES[kind]}. Stand on the road and place it at the side. " + ("Its lamp reaches out to you." if kind == "lamp" else "Its front faces you, so stand where the drivers come from."))

    def menu(self, player):
        if not player.is_op:
            return
        form = ActionForm(title=ui.title("Signs and lights", "build"), content=ui.intro("For roads you built yourself. The Road Builder adds them by itself. Its front faces you when you place it."))
        for kind, about in (("light", "Red, yellow and green, in turns"), ("stop", "For small crossings"), ("speed", "Sets the limit of the whole road"), ("lamp", "Turns on when it gets dark")):
            form.add_button(ui.button(NAMES[kind], about), icon=ICON[kind], on_click=lambda p, k=kind: self.give(p, k))
        ui.back(form, self.plugin.roads.menu)
        player.send_form(form)

    # ---------- tapping and breaking ----------
    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if not self.cells or not getattr(event, "has_block", False) or event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK:
            return False
        b, p = event.block, event.player
        i = self.cells.get((b.dimension.name, b.x, b.y, b.z))
        if i is None or event.has_item and p.is_sneaking:
            return False
        event.is_cancelled = True
        now, k = time.time(), str(p.unique_id)
        if now - self.last.get(k, 0) >= 0.5:
            self.last[k] = now
            self.page(p, i)
        return True

    def page(self, p, i):
        s = self.items.get(i)
        if s is None:
            return
        if not p.is_op:
            if s["kind"] == "speed":
                p.send_popup(f"§fSpeed limit: {s['limit']} km/h")
            return
        form = ActionForm(title=ui.title(NAMES[s["kind"]], "build"), content=ui.intro({"speed": f"The limit is {s.get('limit')} km/h on this whole road.", "light": "Works by itself.",
                          "stop": "Drivers stop here.", "lamp": "Turns on when it gets dark."}[s["kind"]]))
        if s["kind"] == "speed":
            form.add_button(ui.button("Change the limit", "All signs of this road change"), icon=ICON["edit"], on_click=lambda q: self.limit_form(q, i))
        form.add_button(ui.button("Take it down", "You get it back"), icon=ICON["down"], on_click=lambda q: self.take_down(q, i))
        ui.close(form)
        p.send_form(form)

    def take_down(self, p, i):
        s = self.items.get(i)
        if s is None or not p.is_op:
            return
        if not self.loaded(s):
            return ui.say(p, "bad", "Stand closer and try again.")
        self.swap([], [i])
        self.give(p, s["kind"], quiet=True)
        ui.say(p, "good", f"The {NAMES[s['kind']]} is down. It's back in your inventory.")

    def limit_form(self, p, i):
        def submit(q, data):
            s = self.items.get(i)
            try:
                n = LIMITS[int(json.loads(data)[0])]
            except (ValueError, IndexError, TypeError):
                return
            if s is None or not q.is_op:
                return
            zone = self.zone_of_sign(s)
            self.set_limit(zone, n, also=i)
            ui.say(q, "good", f"The speed limit is {n} km/h here now.")
        s = self.items[i]
        p.send_form(ModalForm(title=ui.title("Speed limit", "build"), controls=[Dropdown("Speed limit for this road", [f"{n} km/h" for n in LIMITS], LIMITS.index(s["limit"]))],
                              submit_button="Save", on_submit=submit))

    def set_limit(self, zone, n, also=None):
        """Every sign of a road shows its new limit."""
        for i, s in self.items.items():
            if s["kind"] == "speed" and s["limit"] != n and (i == also or zone is not None and self.zone_of_sign(s) == zone):
                s["limit"] = n
                self.save(i)                            # (drawn by the next tick)
        self.zoned = 0.0

    def on_break(self, event):
        """These come down through their menu. True when stopped."""
        b, p = event.block, event.player
        if (b.dimension.name, b.x, b.y, b.z) not in self.cells:
            return False
        event.is_cancelled = True
        ui.say(p, "info" if p.is_op else "bad", "Tap it to take it down." if p.is_op else "That belongs to the city.")
        return True

    def on_explode(self, event):
        if self.cells and not event.is_cancelled and any((b.dimension.name, b.x, b.y, b.z) in self.cells for b in event.block_list):
            event.is_cancelled = True

    # ---------- which road is this? ----------
    def zones_at(self, dim, x, y, z, side=0):
        """[(road, axis)] a spot is on: the street's name, or the road's number when it has none."""
        out = []
        for rid, r in self.plugin.roads.roads.items():
            if r.get("status") == "ready" and r["dim"] == dim:
                on = on_road(r, math.floor(x), math.floor(z))
                if on and abs(R.height(r, on[0]) + 1 - y) <= 4:
                    out.append((R.key_of(r) or f"#{rid}", r["axis"]))
        for s in self.plugin.streets.streets.values():
            if s["dim"] == dim and not any(k == s["key"] for k, _ in out):
                path = path_of(s)
                if nearest_on(path, x, z)[0] <= ROADSIDE and self.level_with(s, x, y, z):
                    out.append((s["key"], s["axis"]))
        return out

    def level_with(self, street, x, y, z):
        """Near the height of the street's closest sign (a street built by hand has no height of its own)."""
        ys = [(math.dist((x, z), (s["x"], s["z"])), s["y"]) for s in self.plugin.streets.signs.values()
              if s["dim"] == street["dim"] and any(s.get(w) and s[w][0] == street["name"] and s[w][1] == street["sfx"] for w in ("a", "b"))]
        return not ys or abs(min(ys)[1] - y) <= 6

    def zone_of_sign(self, s):
        found = self.zones_at(s["dim"], s["x"] + 0.5, s["y"], s["z"] + 0.5)
        return next((k for k, axis in found if axis == axis_of(s["facing"])), None)

    def limits(self):
        """{road: km/h} from the signs that stand there."""
        if time.time() - self.zoned > 10:
            self.zones = {}
            for s in self.items.values():
                if s["kind"] == "speed":
                    zone = self.zone_of_sign(s)
                    if zone is not None:
                        self.zones[zone] = s["limit"]
            self.zoned = time.time()
        return self.zones

    def limit_at(self, dim, x, y, z):
        """The limit at a spot, or None. Where roads cross, the higher one counts."""
        limits = self.limits()
        if not limits:
            return None
        here = [limits.get(k) for k, _ in self.zones_at(dim, x, y, z)]
        return max(here) if here and None not in here else None

    # ---------- speeding ----------
    def on_drive(self, driver, car, x, y, z, now=None):
        """Every half second for each car someone drives (cars.drive_step)."""
        if car and car.get("dept"):
            return      # a Fire Truck on its way to a call
        now, who = now or time.time(), str(driver.xuid)
        d = self.driven.get(who)
        if d is None or now - d["at"][2] > 5:
            self.driven[who] = {"at": (x, z, now)}
            return
        gone, passed = math.dist((x, z), d["at"][:2]), now - d["at"][2]
        if passed < 0.4:
            return
        d["at"] = (x, z, now)
        speed = gone / passed * 3.6
        limit = self.limit_at(driver.dimension.name, x, y, z) if gone < 20 and speed > LIMITS[0] else None
        if limit is None or speed < limit + GRACE:
            for k in ("since", "warned", "low"):
                d.pop(k, None)
            return
        over = speed - limit
        d["low"] = min(d.get("low", over), over)            # the slowest of the whole stretch counts: a hiccup never costs money
        since = d.setdefault("since", now)
        if now - since >= WARN_AFTER:
            driver.send_popup(f"§c§lSlow down! §r§f{round(speed)} km/h, the limit is {limit}")
        if not d.get("warned"):
            if now - since >= WARN_AFTER:
                d["warned"] = True
            return
        police = self.plugin.police
        base = int(police.rules.get("speeding") or 0)
        if now - since < TICKET_AFTER or base <= 0 or now - self.ticketed.get(who, 0) < AGAIN or police.role(who) in ("officer", "chief"):
            return
        self.ticketed[who] = now
        fast, cents = limit + round(d["low"]), price(base, d["low"])
        police.ticket(who, driver.name, "speeding", cents, f"Speeding: {fast} km/h in a {limit} zone", plate=(car or {}).get("plate"))

    def on_quit(self, player):
        self.driven.pop(str(player.xuid), None)
        self.last.pop(str(player.unique_id), None)
