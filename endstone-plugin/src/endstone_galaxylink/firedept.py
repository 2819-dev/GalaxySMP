"""The fire department (2.187): small, safe building fires, and the players who put them out.

Fires      A fire can only start in a building with a Fire Alarm block in it, and only while a firefighter is on duty. It is
           8 to 18 "Flames" blocks (galaxysmp:flames, resource-pack/draw_fire.py) that this file puts in EMPTY AIR on the
           floor of the alarm's room. They aren't Minecraft's fire: they never spread, burn nothing, hurt nobody and drop
           nothing. A room with no space gets no fire. When a fire is out (or after BURN_OUT, or when the last firefighter
           goes off duty) every flame is taken away, and the room is exactly as it was. The spots are written down before
           a flame is placed, so flames left over by a crash are cleaned up the next time someone comes near.
           The alarm's owner names the building, and can switch its fires off, by tapping it.
Work       Pass the Fire Academy (school.py), then tap a Gear Locker at a station to start a shift: you get a Fire Hose.
           Each fire sends everyone on duty an alert and starts their GPS. Press use with the hose to spray; keep pressing
           to keep going. Crouch and use it for the shift menu. The hose needs water: a Fire Hydrant or a Fire Truck close by.
           Pay: FLAME_PAY a flame plus CALL_PAY a fire for everyone who helped, up to DAY_CAP a day. Practice fires don't pay.
Truck      The Fire Truck is car model 6 (cars.py): the department's, never sold. Anyone on duty with a driver's license can
           drive it. It comes out at the truck bay staff set, or in front of you near the station. It sounds its siren while
           a fire is burning. A crashed one is back at the station after a few minutes, at no cost.
Extinguisher   For everyone, sold at the Fire Desk: one puts out the flames right in front of you.
People     Staff appoint a Fire Chief (practice fires, taking someone off the team). Setup is on the station page (staff).
           No typed command: tap a Fire Desk or Gear Locker, or search "fire" in the GalaxySMP Menu.
"""
import json
import math
import random
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput, Toggle

from endstone_galaxylink import money, ui
from endstone_galaxylink.safety import alive, area_loaded

I = "textures/ui/gsmp_mi_"
ICON = I + "flame"
FLAMES, HOSE, EXTINGUISHER = "galaxysmp:flames", "galaxysmp:fire_hose", "galaxysmp:fire_extinguisher"
DESK, LOCKER, HYDRANT, ALARM = "galaxysmp:fire_desk", "galaxysmp:gear_locker", "galaxysmp:fire_hydrant", "galaxysmp:fire_alarm"
KINDS = {DESK: "desk", LOCKER: "locker", HYDRANT: "hydrant", ALARM: "alarm"}
FURNITURE = [(DESK, "Fire Desk", "The station's front desk"), (LOCKER, "Gear Locker", "Tap it to start or end a shift"),
             (HYDRANT, "Fire Hydrant", "Water for hoses and trucks"), (ALARM, "Fire Alarm", "Buildings with one can have fires")]
TRUCK_MODEL, TRUCK_COLOR, MAX_TRUCKS = 6, 1, 2

FLAME_PAY = 200            # $2 a flame
CALL_PAY = 2000            # $20 a fire, for everyone who put out at least one flame
DAY_CAP = 30000            # $300 a day, like every other job
EXTINGUISHER_PRICE = 2500  # $25
DEFAULTS = {"on": True, "every": 10}   # fires on, about this many minutes apart
REST = 20 * 60             # the same building has no new fire for this long
BURN_OUT = 12 * 60         # a fire nobody comes for goes out by itself
ROOM = 6                   # flames stay this close to the alarm...
ROOM_Y = 4                 # ...and this many blocks below it (2 above)
MIN_CELLS, MAX_CELLS = 4, 18
FLAME_HP = 5               # a flame needs this many hits of water (five a second)
REACH = 14                 # how far a hose sprays
SPRAY = 2.0                # seconds of water for one press
WATER_RANGE = 40           # a hydrant or a truck this close feeds the hose
SPRAY_COST = 1.0           # percent of a truck's tank a second (one hose)
STATION_RANGE = 40         # near the station, for calling the truck without a truck bay
TRUCK_REST = 180           # seconds before a crashed truck is back
NEAR = 48                  # flames are placed (and cleaned up) when someone is this close

AIR = ("air", "minecraft:air")
# nothing burns on top of these: they aren't a floor
NOT_FLOOR = ("water", "lava", "flames", "carpet", "torch", "button", "lever", "sign", "flower", "rail", "door", "fence", "wall_", "_wall", "pane", "ladder",
             "vine", "sapling", "pressure_plate", "candle", "lantern", "chain", "skull", "head", "banner", "tallgrass", "short_grass", "bush", "crop", "wire",
             "powder_snow", "web", "bars", "bed")


def key_of(dim, x, y, z):
    return f"{dim}:{int(x)}:{int(y)}:{int(z)}"


def split(key):
    dim, x, y, z = key.rsplit(":", 3)
    return dim, int(x), int(y), int(z)


def is_air(t):
    return t in AIR


def is_floor(t):
    s = t.split(":")[-1]
    return not is_air(t) and not any(w in s for w in NOT_FLOOR)


def room_cells(kind_at, alarm):
    """Every empty spot on the floor of the alarm's room: a flood fill through air from the alarm, so it never goes through
    a wall, a window or a closed door. kind_at(x, y, z) is the type of a block."""
    ax, ay, az = alarm
    todo, seen, out = [alarm], {alarm}, []
    while todo:
        x, y, z = todo.pop()
        for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, -1, 0), (0, 1, 0)):
            c = (x + dx, y + dy, z + dz)
            if c in seen or abs(c[0] - ax) > ROOM or abs(c[2] - az) > ROOM or not -ROOM_Y <= c[1] - ay <= 2:
                continue
            seen.add(c)
            if not is_air(kind_at(*c)):
                continue
            todo.append(c)
            if is_floor(kind_at(c[0], c[1] - 1, c[2])):
                out.append(c)
    return sorted(out)


def pick_cells(cells, crew, rng=random):
    """The spots that burn: a cluster around a random spot. More firefighters, a bigger fire. Never more than half the room."""
    n = min(MAX_CELLS, 8 + 3 * max(0, crew - 1), len(cells) // 2)
    if n < MIN_CELLS:
        return []
    c = rng.choice(cells)
    return sorted(cells, key=lambda p: math.dist(p, c) + rng.random() * 1.5)[:n]


def spray_line(x, y, z, yaw, pitch, reach=REACH, step=0.5):
    """Points along the water, from the eyes, bending down a little with distance."""
    ya, pi = math.radians(yaw), math.radians(pitch)
    dx, dy, dz = -math.sin(ya) * math.cos(pi), -math.sin(pi), math.cos(ya) * math.cos(pi)
    return [(x + dx * d, y + dy * d - 0.006 * d * d, z + dz * d) for d in (step * i for i in range(1, int(reach / step) + 1))]


def item_type(item):
    from endstone_galaxylink.borders import item_id
    try:
        return item_id(item) if item is not None else ""
    except Exception:
        return ""


class FireDept:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        cfg = self.eco.get_config
        self.places = dict(cfg("fire_places") or {})     # "dim:x:y:z" -> desk | locker | hydrant
        self.alarms = dict(cfg("fire_alarms") or {})     # "dim:x:y:z" -> {by, by_name, name, off, last}
        self.people = dict(cfg("fire_people") or {})     # xuid -> {name, role: chief | removed}
        self.rules = {**DEFAULTS, **(cfg("fire_rules") or {})}
        self.pay = dict(cfg("fire_pay") or {})           # xuid -> {day, today, total, fires}
        self.bay = cfg("fire_bay") or None               # where trucks come out: {dim, x, y, z, yaw}
        self.left = set(cfg("fire_left") or [])          # spots that may still hold a flame: cleaned up when someone is near
        self.duty = {}           # str(unique id) -> {xuid, name, since, uid}
        self.fires = {}          # alarm key -> fire
        self.spraying = {}       # str(unique id) -> [until, uid]
        self.water = {}          # car id -> percent left in a truck's tank
        self.rest = {}           # car id -> when a crashed truck is back
        self.last_tap = {}
        self.next_fire = None    # when the next fire starts (set while someone is on duty)
        self.count = 0

    # ---------- small helpers ----------
    def save(self, what):
        self.eco.set_config("fire_" + what, sorted(self.left) if what == "left" else getattr(self, what))

    def is_staff(self, p):
        return self.plugin.police.is_staff(p)

    def is_chief(self, p):
        return (self.people.get(str(p.xuid)) or {}).get("role") == "chief" or self.is_staff(p)

    def trained(self, p):
        return self.is_staff(p) or self.plugin.school.has(p.xuid, "fire")

    def removed(self, p):
        return (self.people.get(str(p.xuid)) or {}).get("role") == "removed"

    def is_firefighter(self, p):
        """For the uniform (uniforms.py): trained, and not taken off the team."""
        return self.plugin.school.has(p.xuid, "fire") and not self.removed(p) or self.on_duty(p)

    def on_duty(self, p):
        return str(p.unique_id) in self.duty

    def crew(self):
        """[(player, shift)] of everyone on duty right now (fresh player objects)."""
        out = []
        for u, d in list(self.duty.items()):
            p = alive(self.plugin, d["uid"])
            if p is None:
                self.duty.pop(u, None)
            else:
                out.append((p, d))
        return out

    def dim(self, name):
        return next((d for d in self.plugin.server.level.dimensions if d.name == name), None)

    @staticmethod
    def spot(p):
        l = p.location
        return p.dimension.name, l.x, l.y, l.z

    def close_to(self, p, kinds, reach):
        """The closest place of these kinds within reach, or None."""
        dim, x, y, z = self.spot(p)
        best = None
        for k, kind in self.places.items():
            if kind not in kinds:
                continue
            d, a, b, c = split(k)
            far = math.dist((x, y, z), (a + 0.5, b, c + 0.5)) if d == dim else 1e9
            if far <= reach and (best is None or far < best[0]):
                best = (far, k)
        return best[1] if best else None

    def someone_near(self, dim, x, z, reach=NEAR):
        for p in self.plugin.server.online_players:
            try:
                d, a, _, c = self.spot(p)
            except Exception:
                continue
            if d == dim and abs(a - x) <= reach and abs(c - z) <= reach:
                return True
        return False

    def sound_at(self, dim, x, y, z, name, volume=1.0, pitch=1.0, reach=32):
        for p in self.plugin.server.online_players:
            d, a, b, c = self.spot(p)
            if d == dim and math.dist((a, b, c), (x, y, z)) <= reach:
                try:
                    p.play_sound(p.location, name, volume, pitch)
                except Exception:
                    pass

    def particle(self, dim, points, name, reach=40):
        for p in self.plugin.server.online_players:
            d, a, _, c = self.spot(p)
            if d != dim or not points or math.dist((a, c), (points[0][0], points[0][2])) > reach:
                continue
            for x, y, z in points:
                try:
                    p.spawn_particle(name, x, y, z)
                except Exception:
                    return

    def label(self, key):
        """What the building is called: its own name, else its address (if that is public), else where it is."""
        a = self.alarms.get(key) or {}
        if a.get("name"):
            return a["name"]
        dim, x, y, z = split(key)
        try:
            st = self.plugin.streets
            plot = self.plugin.plots.at(dim, x, y, z)
            aid = st.by_plot.get(plot["id"]) if plot else None
            if aid is not None and not st.adr[aid].get("unlisted") and st.of_plot(plot):
                return st.of_plot(plot)
        except Exception:
            pass
        return f"a building near {x}, {z}"

    # ---------- the world ----------
    def on_place(self, event):
        try:
            b = event.block_placed_state
            t = str(b.type)
        except Exception:
            return
        if t in KINDS:
            self.register(t, key_of(b.dimension.name, b.x, b.y, b.z), event.player)

    def register(self, t, key, player):
        if t == ALARM:
            if key not in self.alarms:
                self.alarms[key] = {"by": str(player.xuid), "by_name": player.name, "name": "", "off": False, "last": 0}
                self.save("alarms")
                ui.say(player, "info", "Fire Alarm set up. Small fires that never spread can start in this room while firefighters are on duty. "
                                       "Tap it to name the building or switch its fires off.")
        elif self.places.get(key) != KINDS[t]:
            self.places[key] = KINDS[t]
            self.save("places")

    def on_break(self, event):
        try:
            b = event.block
            t, key = str(b.type), key_of(b.dimension.name, b.x, b.y, b.z)
        except Exception:
            return
        if t == ALARM:
            if key in self.fires:
                self.finish(self.fires[key], "gone")
            if self.alarms.pop(key, None) is not None:
                self.save("alarms")
        elif t in KINDS and self.places.pop(key, None) is not None:
            self.save("places")

    def on_interact(self, event):
        """Fire department blocks. True when handled (runs before the plot rules: a station is open to everyone)."""
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        b = event.block
        t = str(b.type)
        if t not in KINDS:
            return False
        p = event.player
        event.is_cancelled = True
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.6:
            return True
        self.last_tap[str(p.unique_id)] = now
        key = key_of(b.dimension.name, b.x, b.y, b.z)
        self.register(t, key, p)
        if t == ALARM:
            self.alarm_page(p, key)
        elif t == HYDRANT:
            ui.say(p, "info", "Water for fire hoses and Fire Trucks. Hoses near it never run dry.")
        elif t == LOCKER and self.trained(p) and not self.removed(p):
            self.end_shift(p) if self.on_duty(p) else self.start_shift(p)
        else:
            self.station(p)
        return True

    # ---------- shifts ----------
    def at_station(self, p):
        """By a Fire Desk or Gear Locker. Until staff have placed one, anywhere counts (like the school)."""
        kinds = ("desk", "locker")
        return not any(k in kinds for k in self.places.values()) or self.close_to(p, kinds, 12) is not None

    def start_shift(self, p):
        if self.on_duty(p):
            return self.shift_page(p)
        if self.removed(p):
            return ui.say(p, "bad", "You're off the team. Talk to the Fire Chief or staff.")
        if not self.trained(p):
            return ui.say(p, "bad", "Pass the Fire Academy first.")
        if not self.at_station(p):
            return ui.say(p, "info", "Shifts start at a fire station: tap a Gear Locker there.")
        if self.plugin.police.busy(p):
            return ui.say(p, "bad", "You can't start a shift during a minigame.")
        if not self.has_item(p, HOSE):
            if p.inventory.first_empty < 0:
                return ui.say(p, "bad", "Make room in your inventory for the Fire Hose first.")
            money.give(p, money.make_stacks(HOSE, 1))
        self.duty[str(p.unique_id)] = {"xuid": str(p.xuid), "name": p.name, "since": time.time(), "uid": p.unique_id}
        ui.say(p, "good", "You're on duty. You'll get an alert and directions when there's a fire. §7Crouch and use the hose for the truck and your shift.")
        self.sound(p, "random.levelup", 1.2)
        uni = getattr(self.plugin, "uniforms", None)
        if uni is not None and not uni.on_shift(p):
            uni.start(p, "firefighter")
        for f in self.fires.values():
            self.alert(p, f)

    def end_shift(self, p, quiet=False, leaving=False):
        if self.duty.pop(str(p.unique_id), None) is None:
            return
        self.spraying.pop(str(p.unique_id), None)
        self.take_hose(p)
        self.stop_gps(p)
        uni = getattr(self.plugin, "uniforms", None)
        if uni is not None and not leaving and (uni.on_shift(p) or {}).get("job") == "firefighter":
            uni.end(p)      # (when they leave the game, uniforms.py gives their clothes back at the next join)
        if not quiet:
            ui.say(p, "good", "Your shift is over. Thanks for keeping everyone safe.")
        if not self.crew():
            self.nobody_left()

    def nobody_left(self):
        for f in list(self.fires.values()):
            if not f["drill"]:
                self.finish(f, "quiet")
        for cid in self.trucks():
            if cid in self.plugin.cars.out:
                self.plugin.cars.put_away(cid, quiet=True)
        self.next_fire = None

    @staticmethod
    def sound(p, name, pitch=1.0):
        try:
            p.play_sound(p.location, name, 1.0, pitch)
        except Exception:
            pass

    @staticmethod
    def has_item(p, ident):
        inv = p.inventory
        return any(item_type(inv.get_item(i)) == ident for i in range(36))

    @staticmethod
    def take_hose(p):
        try:
            inv = p.inventory
            for i in range(36):
                if item_type(inv.get_item(i)) == HOSE:
                    inv.set_item(i, None)
        except Exception:
            pass

    def on_join(self, p):
        self.take_hose(p)     # left over from a shift that ended with a crash or a lost connection

    def on_quit(self, p):
        self.end_shift(p, quiet=True, leaving=True)
        self.last_tap.pop(str(p.unique_id), None)

    # ---------- fires ----------
    def ready(self):
        """Alarms a new fire can start at, longest quiet first."""
        now = time.time()
        crew = [self.spot(p) for p, _ in self.crew()]
        out = []
        for k, a in self.alarms.items():
            dim, x, y, z = split(k)
            if a.get("off") or k in self.fires or now - a.get("last", 0) < REST:
                continue
            if any(d == dim and math.dist((cx, cz), (x, z)) <= 1500 for d, cx, _, cz in crew):
                out.append(k)
        return sorted(out, key=lambda k: self.alarms[k].get("last", 0))

    def start_fire(self, key, drill=False):
        dim, x, y, z = split(key)
        f = {"key": key, "dim": dim, "x": x, "y": y, "z": z, "label": self.label(key), "cells": None, "all": 0, "at": time.time(),
             "helpers": {}, "drill": drill}
        self.fires[key] = f
        self.alarms[key]["last"] = time.time()
        self.save("alarms")
        for p, _ in self.crew():
            self.alert(p, f)
        owner = self.plugin.police.online(self.alarms[key].get("by"))
        if owner is not None and not self.on_duty(owner):
            ui.say(owner, "warn", f"{'Practice fire' if drill else 'Small fire'} at {f['label']}. Firefighters are on the way. Nothing will be damaged.")
        return f

    def alert(self, p, f):
        from endstone_galaxylink.announcements import show_title
        show_title(self.plugin, p, "§cPractice fire" if f["drill"] else "§cFire!", f"§f{f['label']}", 5, 50, 15)
        self.sound(p, "note.bell", 1.6)
        try:
            self.plugin.gps.go(p, {"label": f"Fire: {f['label']}", "dim": f["dim"], "x": f["x"] + 0.5, "y": f["y"], "z": f["z"] + 0.5, "box": None,
                                   "hint": "Hold the Fire Hose, aim at the bottom of the flames and press use."})
        except Exception as e:
            self.plugin.logger.warning(f"Fire GPS: {e}")

    def stop_gps(self, p):
        trips = getattr(self.plugin.gps, "trips", {})
        t = trips.get(str(p.unique_id))
        if t and str(t.get("label", "")).startswith("Fire: "):
            trips.pop(str(p.unique_id), None)

    def light(self, f):
        """Puts the flames in the room, once someone is close enough for it to be loaded. False when there's no fire to have."""
        d = self.dim(f["dim"])
        x, y, z = f["x"], f["y"], f["z"]
        if d is None:
            return False
        if not self.someone_near(f["dim"], x, z) or not area_loaded(d, x - ROOM - 1, z - ROOM - 1, x + ROOM + 1, z + ROOM + 1):
            return True
        if str(d.get_block_at(x, y, z).type) != ALARM:
            self.alarms.pop(f["key"], None)
            self.save("alarms")
            return False
        cells = pick_cells(room_cells(lambda a, b, c: str(d.get_block_at(a, b, c).type), (x, y, z)), len(self.duty))
        if not cells:
            return False
        self.left |= {key_of(f["dim"], *c) for c in cells}
        self.save("left")          # written down first: a crash can't leave a flame we don't know about
        f["cells"], f["all"] = {}, len(cells)
        for c in cells:
            d.get_block_at(*c).set_type(FLAMES, False)
            f["cells"][c] = FLAME_HP
        return True

    def douse(self, f, c, by=None):
        """One flame out."""
        if f["cells"].pop(c, None) is None:
            return
        k = key_of(f["dim"], *c)
        if self.clear_cell(k) is not False:
            self.left.discard(k)
        self.particle(f["dim"], [(c[0] + 0.5, c[1] + 0.5, c[2] + 0.5)], "minecraft:basic_smoke_particle")
        self.sound_at(f["dim"], *c, "random.fizz", 0.4, 1.4, 20)
        if by is not None:
            h = f["helpers"].setdefault(str(by.xuid), {"name": by.name, "n": 0})
            h["n"] += 1

    def clear_cell(self, k):
        """Takes a flame away. False when its chunk isn't loaded (try again later). Never touches any other block."""
        dim, x, y, z = split(k)
        d = self.dim(dim)
        if d is None or not area_loaded(d, x, z, x, z):
            return False
        b = d.get_block_at(x, y, z)
        if str(b.type) == FLAMES:
            b.set_type("minecraft:air", False)
        return True

    def finish(self, f, why):
        """The end of a fire: out (everyone who helped is paid), late (burned out), quiet or gone."""
        self.fires.pop(f["key"], None)
        for c in list(f["cells"] or {}):
            self.douse(f, c)
        self.save("left")
        for p, _ in self.crew():
            self.stop_gps(p)
        if why == "late":
            for p, _ in self.crew():
                ui.say(p, "info", f"The fire at {f['label']} went out by itself.")
        if why != "out":
            return
        self.sound_at(f["dim"], f["x"], f["y"], f["z"], "random.levelup", 0.8, 1.2)
        for x, h in f["helpers"].items():
            self.reward(x, h, f)
        owner = self.plugin.police.online((self.alarms.get(f["key"]) or {}).get("by"))
        if owner is not None and str(owner.xuid) not in f["helpers"]:
            names = ", ".join(h["name"] for h in f["helpers"].values())
            ui.say(owner, "good", f"The fire at {f['label']} is out" + (f", thanks to {names}." if names else ".") + " Nothing was damaged.")

    def today(self):
        return self.plugin.jobs.today()

    def earned_today(self, xuid):
        r = self.pay.get(str(xuid)) or {}
        return r.get("today", 0) if r.get("day") == self.today() else 0

    def reward(self, xuid, h, f):
        r = self.pay.setdefault(xuid, {"total": 0, "fires": 0})
        if r.get("day") != self.today():
            r["day"], r["today"] = self.today(), 0
        cents = 0 if f["drill"] or not h.get("paid", True) else min(FLAME_PAY * h["n"] + CALL_PAY, DAY_CAP - r["today"])
        if cents > 0:
            self.eco.add(xuid, h["name"], cents)
            r["today"] += cents
            r["total"] = r.get("total", 0) + cents
        if not f["drill"]:
            r["fires"] = r.get("fires", 0) + 1
        self.save("pay")
        p = self.plugin.police.online(xuid)
        if p is None:
            return
        flames = f"{h['n']} flame{'s' if h['n'] != 1 else ''}"
        if f["drill"]:
            ui.say(p, "good", f"Practice fire out! You put out {flames}.")
        elif cents > 0:
            ui.say(p, "good", f"Fire out! You put out {flames} and earned {money.fmt(cents)}.")
        else:
            ui.say(p, "good", f"Fire out! You put out {flames}." + (" You've reached today's pay limit." if h.get("paid", True) else ""))

    # ---------- the clock ----------
    def tick(self):
        """Every second."""
        self.count += 1
        now = time.time()
        if self.duty:
            if not self.crew():
                self.nobody_left()
            elif self.next_fire is None:
                self.next_fire = now + self.rules["every"] * 60 * random.uniform(0.3, 0.6)   # a new shift doesn't wait long
            elif now >= self.next_fire:
                self.next_fire = now + self.rules["every"] * 60 * random.uniform(0.7, 1.3)
                spots = self.ready() if self.rules["on"] else []
                if spots and len(self.fires) < 1 + len(self.duty) // 3:
                    self.start_fire(random.choice(spots[:max(1, (len(spots) + 1) // 2)]))
        for f in list(self.fires.values()):
            self.fire_tick(f, now)
        if self.left and self.count % 3 == 0:
            burning = {key_of(f["dim"], *c) for f in self.fires.values() for c in (f["cells"] or {})}
            done = set()
            for k in self.left - burning:
                dim, x, _, z = split(k)
                if self.someone_near(dim, x, z) and self.clear_cell(k):
                    done.add(k)
            if done:
                self.left -= done
                self.save("left")
        self.truck_tick()

    def fire_tick(self, f, now):
        if now - f["at"] > BURN_OUT:
            return self.finish(f, "late")
        if f["cells"] is None:
            if not self.light(f):
                self.finish(f, "quiet")
                for p, _ in self.crew():
                    ui.say(p, "info", f"False alarm at {f['label']}.")
            return
        d = self.dim(f["dim"])
        for c in list(f["cells"]):      # a bucket of water, or a block placed over it, puts a flame out too
            if d is not None and area_loaded(d, c[0], c[2], c[0], c[2]) and str(d.get_block_at(*c).type) != FLAMES:
                f["cells"].pop(c)
                self.left.discard(key_of(f["dim"], *c))
        if not f["cells"]:
            return self.finish(f, "out")
        if self.count % 2 == 0:
            self.sound_at(f["dim"], f["x"], f["y"], f["z"], "note.bell", 0.5, 1.8, 24)
            self.sound_at(f["dim"], *next(iter(f["cells"])), "fire.fire", 1.0, 1.0, 16)
        some = random.sample(list(f["cells"]), min(3, len(f["cells"])))
        self.particle(f["dim"], [(c[0] + 0.5, c[1] + 1.1, c[2] + 0.5) for c in some], "minecraft:campfire_smoke_particle")

    # ---------- the hose and the extinguisher ----------
    def on_use(self, event):
        """PlayerInteractEvent with a Fire Hose or an extinguisher in hand. True when handled."""
        what = item_type(event.item)
        if what not in (HOSE, EXTINGUISHER):
            return False
        if getattr(event, "has_block", False) and str(event.block.type) in KINDS:
            return False      # tapping a locker, desk or alarm with the hose in hand opens that instead
        p = event.player
        event.is_cancelled = True
        if what == EXTINGUISHER:
            self.extinguish(p)
            return True
        uid = str(p.unique_id)
        now = time.time()
        if not self.on_duty(p):
            if now - self.last_tap.get(uid, 0) > 1:
                self.last_tap[uid] = now
                ui.say(p, "info", "The hose only works on a shift. Start one at a fire station.")
            return True
        if p.is_sneaking:
            if now - self.last_tap.get(uid, 0) > 0.8:
                self.last_tap[uid] = now
                self.shift_page(p)
            return True
        self.spraying[uid] = [now + SPRAY, p.unique_id]
        return True

    def water_source(self, p):
        """("hydrant", None), ("truck", car id) or None."""
        if self.close_to(p, ("hydrant",), WATER_RANGE):
            return "hydrant", None
        dim, x, _, z = self.spot(p)
        if "overworld" not in dim.lower():
            return None
        near = [(math.dist((o["x"], o["z"]), (x, z)), c) for c, o in self.plugin.cars.out.items()
                if self.is_truck(c) and o.get("x") is not None and self.water.get(c, 100.0) > 0]
        near = [n for n in near if n[0] <= WATER_RANGE]
        return ("truck", min(near)[1]) if near else None

    def flames_at(self, dim):
        return [(f, c) for f in self.fires.values() if f["dim"] == dim for c in (f["cells"] or {})]

    def spray_tick(self):
        """Five times a second, while someone sprays."""
        if not self.spraying:
            return
        now = time.time()
        for uid, (until, u) in list(self.spraying.items()):
            p = alive(self.plugin, u)
            if p is None or now >= until or uid not in self.duty or item_type(p.inventory.item_in_main_hand) != HOSE:
                self.spraying.pop(uid, None)
                continue
            src = self.water_source(p)
            if src is None:
                self.spraying.pop(uid, None)
                p.send_tip("§cNo water. §7Get closer to a Fire Hydrant or a Fire Truck.")
                continue
            if src[0] == "truck":
                self.water[src[1]] = max(0.0, self.water.get(src[1], 100.0) - SPRAY_COST * 0.2)
            self.spray(p, src)

    def spray(self, p, src):
        dim, x, y, z = self.spot(p)
        l, d = p.location, p.dimension
        line = spray_line(x, y + 1.5, z, l.yaw, l.pitch)
        targets = self.flames_at(dim)
        wet, hit = [], set()
        for pt in line:
            cell = tuple(math.floor(v) for v in pt)
            if not area_loaded(d, cell[0], cell[2], cell[0], cell[2]):
                break
            t = str(d.get_block_at(*cell).type)
            if not is_air(t) and t != FLAMES and is_floor(t):
                hit |= {i for i, (_, c) in enumerate(targets) if math.dist(pt, (c[0] + 0.5, c[1] + 0.4, c[2] + 0.5)) <= 1.3}   # it splashes
                break
            wet.append(pt)
            hit |= {i for i, (_, c) in enumerate(targets) if math.dist(pt, (c[0] + 0.5, c[1] + 0.4, c[2] + 0.5)) <= 1.1}
        self.particle(dim, wet[1::3], "galaxysmp:hose_water", 32)
        self.sound_at(dim, x, y, z, "liquid.water", 0.6, 1.3, 16)
        done = set()
        for i in hit:
            f, c = targets[i]
            f["cells"][c] -= 1
            if f["cells"][c] <= 0:
                self.douse(f, c, p)
                done.add(f["key"])
        out = [self.fires[k] for k in done if k in self.fires and not self.fires[k]["cells"]]
        near = [f for f, _ in targets if math.dist((f["x"], f["z"]), (x, z)) <= NEAR]
        water = "Hydrant water" if src[0] == "hydrant" else f"Truck water {self.water.get(src[1], 100.0):.0f}%"
        if near and near[0]["cells"]:
            p.send_tip(f"§b{water} §7· §f{len(near[0]['cells'])} of {near[0]['all']} flames left")
        else:
            p.send_tip(f"§b{water}")
        for f in out:
            self.finish(f, "out")

    def extinguish(self, p):
        uid, now = str(p.unique_id), time.time()
        if now - self.last_tap.get(uid, 0) < 0.6:
            return
        self.last_tap[uid] = now
        dim, x, y, z = self.spot(p)
        l = p.location
        front = spray_line(x, y + 1.2, z, l.yaw, l.pitch, 5)
        hit = [(f, c) for f, c in self.flames_at(dim)
               if min(math.dist(pt, (c[0] + 0.5, c[1] + 0.5, c[2] + 0.5)) for pt in front) <= 2.0]
        if not hit:
            return ui.say(p, "info", "Stand closer and aim at the flames.")
        inv = p.inventory
        slot = next((i for i in range(36) if item_type(inv.get_item(i)) == EXTINGUISHER), None)
        if slot is None:
            return
        it = inv.get_item(slot)
        inv.set_item(slot, money.make_stacks(EXTINGUISHER, it.amount - 1)[0] if it.amount > 1 else None)
        self.particle(dim, front[1::2], "galaxysmp:hose_foam", 32)
        self.sound_at(dim, x, y, z, "random.fizz", 0.8, 0.8, 16)
        for f, c in hit:
            self.douse(f, c, p)
            h = f["helpers"][str(p.xuid)]
            if not self.on_duty(p):
                h["paid"] = False      # thanked, but only firefighters on duty are paid
        for f in {f["key"]: f for f, _ in hit}.values():
            if not f["cells"]:
                self.finish(f, "out")

    # ---------- trucks ----------
    def trucks(self):
        return sorted(c for c in self.plugin.cars.cars if self.is_truck(c))

    def is_truck(self, cid):
        return (self.plugin.cars.cars.get(cid) or {}).get("dept") == "fire"

    def can_use_truck(self, p):
        return self.on_duty(p) or p.is_op

    def call_truck(self, p):
        cars = self.plugin.cars
        if not self.on_duty(p):
            return ui.say(p, "bad", "Start a shift first.")
        out = [c for c in self.trucks() if c in cars.out]
        near = [c for c in out if not cars.cars[c].get("broken") and cars.out[c].get("x") is not None and math.dist((cars.out[c]["x"], cars.out[c]["z"]), (p.location.x, p.location.z)) < 30]
        if near:
            return ui.say(p, "info", "A Fire Truck is already here.")
        now = time.time()
        free = [c for c in self.trucks() if c not in out and self.rest.get(c, 0) <= now]
        if not free and len(self.trucks()) < MAX_TRUCKS:
            free = [self.new_truck()]
        if not free:
            idle = [c for c in out if c not in cars.driving and self.rest.get(c, 0) <= now]
            if idle:
                cars.put_away(idle[0], quiet=True)
                free = [idle[0]]
        if not free:
            waits = [self.rest[c] - now for c in self.trucks() if self.rest.get(c, 0) > now]
            return ui.say(p, "info", "Every Fire Truck is in use." + (f" One is back in {ui.countdown(min(waits))}." if waits else ""))
        bay = self.bay
        if bay and bay["dim"] == p.dimension.name and math.dist((bay["x"], bay["z"]), (p.location.x, p.location.z)) <= 64:
            at = (bay["x"], bay["y"], bay["z"], bay["yaw"])
        elif self.close_to(p, ("desk", "locker"), STATION_RANGE) or not any(k in ("desk", "locker") for k in self.places.values()):
            at = None
        else:
            return ui.say(p, "info", "Fire Trucks come out at the station. Call one from there.")
        cid = free[0]
        car = cars.cars[cid]
        car.pop("broken", None)
        car.pop("at_dmv", None)
        car["fuel"] = 100.0
        cars.save_car(cid)
        self.water[cid] = 100.0
        cars.bring(p, cid, force=True, at=at)

    def new_truck(self):
        cars = self.plugin.cars
        n = len(self.trucks()) + 1
        plate = f"FIRE {n}" if not cars.plate_taken(f"FIRE {n}") else cars.new_plate()
        return cars.register(f"fire:{n}", "the fire department", TRUCK_MODEL, TRUCK_COLOR, extra={"dept": "fire", "plate": plate})

    def truck_away(self, p):
        cars = self.plugin.cars
        out = [c for c in self.trucks() if c in cars.out and cars.out[c].get("x") is not None]
        here = sorted((math.dist((cars.out[c]["x"], cars.out[c]["z"]), (p.location.x, p.location.z)), c) for c in out)
        if not here or here[0][0] > 40:
            return ui.say(p, "info", "Stand near the Fire Truck to send it back.")
        if cars.driving.get(here[0][1]) not in (None, str(p.xuid)):
            return ui.say(p, "info", "Someone is driving it.")
        cars.put_away(here[0][1], quiet=True)
        ui.say(p, "good", "The Fire Truck is back at the station.")

    def on_truck_crash(self, cid):
        self.rest[cid] = time.time() + TRUCK_REST

    def truck_tick(self):
        cars = self.plugin.cars
        for cid, o in list(cars.out.items()):
            if not self.is_truck(cid) or o.get("x") is None:
                continue
            if cid in self.rest and self.rest[cid] - time.time() < TRUCK_REST - 20 and cars.cars[cid].get("broken"):
                cars.put_away(cid, quiet=True)      # the wreck is towed after 20 seconds
                continue
            if self.water.get(cid, 100.0) < 100:
                for k, kind in self.places.items():
                    d, x, y, z = split(k)
                    if kind != "alarm" and "overworld" in d.lower() and math.dist((o["x"], o["z"]), (x, z)) <= 10:
                        self.water[cid] = min(100.0, self.water[cid] + 5)      # filling up by a hydrant or at the station
                        break
            if cid in cars.driving and self.fires:
                pitch = 1.0 if self.count % 2 else 1.35
                self.sound_at(self.overworld_name(), o["x"], o["y"], o["z"], "note.bit", 1.0, pitch, 40)

    def overworld_name(self):
        d = self.plugin.cars.overworld()
        return d.name if d is not None else "Overworld"

    # ---------- pages ----------
    def station(self, p):
        """The fire station (Fire Desk, or "Fire department" in Search)."""
        lines = [ui.intro("Firefighters put out small building fires around the server. The fires never spread or damage anything.")]
        crew = [d["name"] for _, d in self.crew()]
        lines.append(ui.kv("On duty", ", ".join(crew[:8]) if crew else "Nobody") + "\n" + ui.kv("Fires now", len(self.fires))
                     + "\n" + ui.kv("Pay", f"{money.fmt(CALL_PAY)} a fire + {money.fmt(FLAME_PAY)} a flame"))
        r = self.pay.get(str(p.xuid))
        if r:
            lines.append(ui.kv("Your fires", r.get("fires", 0)) + "\n" + ui.kv("Earned today", f"{money.fmt(self.earned_today(p.xuid))} of {money.fmt(DAY_CAP)}"))
        form = ActionForm(title=ui.app_title("fire", "Fire department", "info"), content="")
        if self.on_duty(p):
            form.add_button(ui.button("My shift", "Fire Truck, fires, end shift", "§a"), icon=ICON, on_click=self.shift_page)
        elif self.removed(p):
            lines.append("§7You're off the team. Talk to the Fire Chief or staff.")
        elif not self.trained(p):
            form.add_button(ui.button("Become a firefighter", "Pass the Fire Academy at the school", "§a"), icon=I + "library",
                            on_click=lambda q: self.plugin.school.course_page(q, "fire"))
        elif self.at_station(p):
            form.add_button(ui.button("Start a shift", "Get your hose and wait for a call", "§a"), icon=ICON, on_click=self.start_shift)
        else:
            lines.append("§7Shifts start at a fire station.")
        if self.at_station(p):
            form.add_button(ui.button(f"Fire Extinguisher · {money.fmt(EXTINGUISHER_PRICE)}", "Puts out the flames in front of you, once"), icon=I + "shield",
                            on_click=self.buy_extinguisher)
        if self.is_chief(p):
            form.add_button(ui.button("Practice fire", "At the closest Fire Alarm, no pay"), icon=I + "target", on_click=self.practice)
            form.add_button(ui.button("Team", "Everyone who has been a firefighter"), icon=I + "users", on_click=self.team)
        if self.is_staff(p):
            form.add_button(ui.button("Setup (staff)", "Furniture, truck bay, fires"), icon=I + "settings", on_click=self.setup)
        form.content = ui.page(lines)
        ui.close(form)
        p.send_form(form)

    def buy_extinguisher(self, p):
        if p.inventory.first_empty < 0:
            return ui.say(p, "bad", "Make room in your inventory first.")
        if not self.eco.charge(p, EXTINGUISHER_PRICE):
            return ui.say(p, "bad", f"A Fire Extinguisher costs {money.fmt(EXTINGUISHER_PRICE)}.")
        money.give(p, money.make_stacks(EXTINGUISHER, 1))
        if not p.is_op:
            self.plugin.bank.government_income(EXTINGUISHER_PRICE, f"Fire Extinguisher ({p.name})", "fire", p)
        ui.say(p, "good", "Here's your Fire Extinguisher. Aim at the flames and press use.")

    def shift_page(self, p):
        if not self.on_duty(p):
            return self.station(p)
        lines = [ui.intro("Hold the hose and press use to spray. It needs a Fire Hydrant or a Fire Truck close by."),
                 ui.kv("Earned today", f"{money.fmt(self.earned_today(p.xuid))} of {money.fmt(DAY_CAP)}")]
        form = ActionForm(title=ui.app_title("fire", "My shift", "info"), content="")
        for f in self.fires.values():
            left = f"{len(f['cells'])} flames left" if f["cells"] else "Nobody there yet"
            form.add_button(ui.button(f"Go to: {f['label']}", left, "§c"), icon=ICON, on_click=lambda q, f=f: self.alert(q, f) if f["key"] in self.fires else None)
        if not self.fires:
            lines.append("§7No fires right now. You'll get an alert.")
        form.add_button(ui.button("Call the Fire Truck", "At the station · needs a license"), icon=I + "truck", on_click=self.call_truck)
        if any(c in self.plugin.cars.out for c in self.trucks()):
            form.add_button(ui.button("Send the truck back", "Stand near it"), icon=I + "back", on_click=self.truck_away)
        form.add_button(ui.button("End my shift", "Hand in the hose"), icon=I + "close", on_click=self.end_shift)
        form.content = ui.page(lines)
        ui.close(form)
        p.send_form(form)

    def alarm_page(self, p, key):
        a = self.alarms.get(key)
        if a is None:
            return
        f = self.fires.get(key)
        state = f"§cFire! {len(f['cells'] or {})} flames left" if f else "Fires are off" if a.get("off") else "§aAll clear"
        lines = [ui.intro("Small fires can start in a room with a Fire Alarm while firefighters are on duty. They never spread, damage or hurt anything."),
                 ui.kv("Building", self.label(key)) + "\n" + ui.kv("Now", state)]
        form = ActionForm(title=ui.app_title("fire", "Fire Alarm", "info"), content=ui.page(lines))
        if self.may_manage(p, key):
            form.add_button(ui.button("Name and fires", "What it's called, fires on or off"), icon=I + "edit", on_click=lambda q: self.alarm_form(q, key))
        if self.is_chief(p) and not f:
            form.add_button(ui.button("Practice fire here", "No pay"), icon=I + "target", on_click=lambda q: self.practice(q, key))
        if f and self.is_staff(p):
            form.add_button(ui.button("Put the fire out", "Staff"), icon=I + "check", on_click=lambda q: self.finish(f, "quiet") if self.fires.get(key) is f else None)
        ui.close(form)
        p.send_form(form)

    def may_manage(self, p, key):
        a = self.alarms.get(key) or {}
        if a.get("by") == str(p.xuid) or self.is_staff(p):
            return True
        try:
            plot = self.plugin.plots.at(*split(key))
            return bool(plot) and plot.get("owner") == str(p.xuid)
        except Exception:
            return False

    def alarm_form(self, p, key):
        a = self.alarms[key]

        def submit(q, data):
            v = self.values(data, 2)
            if v is None or key not in self.alarms or not self.may_manage(q, key):
                return
            name = " ".join(str(v[0] or "").replace("§", "").split())[:32]
            flt = getattr(self.plugin, "chatfilter", None)
            if name and flt is not None and flt.bad_spans(name):
                return ui.say(q, "bad", "Pick another name.")
            self.alarms[key].update(name=name, off=not v[1])
            self.save("alarms")
            if not v[1] and key in self.fires:
                self.finish(self.fires[key], "quiet")
            ui.say(q, "good", "Saved." if v[1] else "Saved. No fires will start here.")
        p.send_form(ModalForm(title=ui.app_title("fire", "Fire Alarm", "info"), controls=[
            TextInput("Building name (empty: its address)", "Galaxy Diner", a.get("name", "")), Toggle("Fires can start here", not a.get("off"))],
            submit_button="Save", on_submit=submit))

    @staticmethod
    def values(data, n):
        try:
            v = json.loads(data)
        except (TypeError, ValueError):
            return None
        return v if isinstance(v, list) and len(v) >= n else None

    def practice(self, p, key=None):
        if not self.is_chief(p):
            return
        if key is None:
            dim, x, _, z = self.spot(p)
            near = sorted((math.dist((x, z), (split(k)[1], split(k)[3])), k) for k in self.alarms if split(k)[0] == dim and k not in self.fires)
            if not near or near[0][0] > 200:
                return ui.say(p, "info", "There's no Fire Alarm within 200 blocks. Place one in a building first.")
            key = near[0][1]
        if key in self.fires or key not in self.alarms:
            return
        f = self.start_fire(key, drill=True)
        if not self.on_duty(p):
            self.alert(p, f)

    # ---------- the team ----------
    def team(self, p):
        if not self.is_chief(p):
            return
        rows = {x: {"name": r.get("name", "?"), "role": "Firefighter"} for (x, c), r in self.plugin.school.rows.items() if c == "fire" and r.get("status") == "passed"}
        for x, r in self.people.items():
            rows[x] = {"name": r["name"], "role": "Fire Chief" if r["role"] == "chief" else "Off the team"}
        form = ActionForm(title=ui.app_title("fire", "Team", "staff"), content=ui.intro("Anyone who passes the Fire Academy can work shifts." if rows else "Nobody has passed the Fire Academy yet."))
        if self.is_staff(p):
            form.add_button(ui.button("Appoint a Fire Chief", "Practice fires and the team"), icon=I + "invite", on_click=self.chief_form)
        for x, r in sorted(rows.items(), key=lambda kv: kv[1]["name"].lower())[:60]:
            n = (self.pay.get(x) or {}).get("fires", 0)
            form.add_button(ui.button(r["name"], f"{r['role']} · {n} fire{'s' if n != 1 else ''}"), icon=ICON, on_click=lambda q, x=x, r=r: self.member(q, x, r))
        ui.back(form, self.station)
        p.send_form(form)

    def member(self, p, x, r):
        form = ActionForm(title=ui.app_title("fire", r["name"], "staff"), content=ui.kv("Role", r["role"]))
        if r["role"] != "Firefighter":
            if r["role"] != "Fire Chief" or self.is_staff(p):
                form.add_button(ui.button("Make a firefighter", "They can work shifts"), icon=I + "check", on_click=lambda q: self.set_role(q, x, r["name"], None))
        if r["role"] == "Firefighter":
            form.add_button(ui.button("Take off the team", "No more shifts until put back", "§c"), icon=I + "close", on_click=lambda q: self.set_role(q, x, r["name"], "removed"))
        ui.back(form, self.team)
        p.send_form(form)

    def set_role(self, p, x, name, role):
        was = (self.people.get(x) or {}).get("role")
        if not self.is_chief(p) or ("chief" in (role, was) and not self.is_staff(p)):
            return
        if role is None:
            self.people.pop(x, None)
        else:
            self.people[x] = {"name": name, "role": role}
        self.save("people")
        q = self.plugin.police.online(x)
        if q is not None and role == "removed":
            self.end_shift(q, quiet=True)
        self.plugin.police.tell(x, name, {"chief": "§aYou're the Fire Chief now. §7Tap a Fire Desk for practice fires and your team.",
                                         "removed": "§eYou were taken off the fire department's team."}.get(role, "§aYou can work as a firefighter."),
                                subject="Fire department")
        self.team(p)

    def chief_form(self, p):
        names = [q.name for q in self.plugin.server.online_players]

        def submit(q, data):
            v = self.values(data, 2)
            if v is None or not self.is_staff(q):
                return
            name = str(v[1] or "").strip() or (names[int(v[0])] if 0 <= int(v[0]) < len(names) else "")
            found = self.plugin.police.known(name) if name else None
            if not found:
                return ui.say(q, "bad", "That player hasn't been on the server.")
            if not self.plugin.school.has(found[0], "fire"):
                self.plugin.school.give(found[0], found[1], "fire", by=q.name)
            self.set_role(q, str(found[0]), found[1], "chief")
        p.send_form(ModalForm(title=ui.app_title("fire", "Appoint a Fire Chief", "staff"), controls=[
            Dropdown("Player", names, 0), TextInput("Or type their name", "Gamertag", "")], submit_button="Appoint", on_submit=submit))

    # ---------- setup ----------
    def setup(self, p):
        if not self.is_staff(p):
            return
        n = {k: sum(1 for v in self.places.values() if v == k) for k in ("desk", "locker", "hydrant")}
        lines = [ui.intro("You build the fire station; this furnishes it."),
                 "§71. Place a Fire Desk and a Gear Locker. 2. Stand outside where trucks should come out and set the truck bay. "
                 "3. Put Fire Alarms in buildings and Fire Hydrants on streets.",
                 f"{ui.kv('Stations', n['desk'])}\n{ui.kv('Lockers', n['locker'])}\n{ui.kv('Hydrants', n['hydrant'])}\n{ui.kv('Fire Alarms', len(self.alarms))}\n"
                 f"{ui.kv('Truck bay', 'Set' if self.bay else 'Not set')}"]
        form = ActionForm(title=ui.app_title("fire", "Fire department setup", "staff"), content=ui.page(lines))
        for ident, name, about in FURNITURE:
            form.add_button(ui.button(f"Get: {name}", about), icon=I + "items", on_click=lambda q, i=ident: self.give(q, i))
        form.add_button(ui.button("Set the truck bay here", "Face the way the truck should drive out"), icon=I + "truck", on_click=self.set_bay)
        form.add_button(ui.button("Fires", f"{'On' if self.rules['on'] else 'Off'} · about every {self.rules['every']} minutes"), icon=I + "settings", on_click=self.rules_form)
        ui.back(form, self.station)
        p.send_form(form)

    def give(self, p, ident):
        if not self.is_staff(p):
            return
        try:
            money.give(p, money.make_stacks(ident, 1 if ident == DESK else 4))
            ui.say(p, "good", "In your inventory.")
        except Exception as e:
            ui.say(p, "bad", f"Couldn't give it ({e}). Is the GalaxySMP add-on up to date?")
        self.setup(p)

    def set_bay(self, p):
        if not self.is_staff(p):
            return
        if "overworld" not in p.dimension.name.lower():
            return ui.say(p, "bad", "Fire Trucks only run in the overworld.")
        l = p.location
        self.bay = {"dim": p.dimension.name, "x": round(l.x, 1), "y": round(l.y, 2), "z": round(l.z, 1), "yaw": round(l.yaw / 90) * 90}
        self.save("bay")
        ui.say(p, "good", "Fire Trucks come out here now.")

    def rules_form(self, p):
        def submit(q, data):
            v = self.values(data, 2)
            if v is None or not self.is_staff(q):
                return
            try:
                every = int(float(v[1]))
            except (TypeError, ValueError):
                every = 0
            if not 3 <= every <= 120:
                return ui.say(q, "bad", "Pick 3 to 120 minutes.")
            self.rules = {"on": bool(v[0]), "every": every}
            self.save("rules")
            self.next_fire = None
            ui.say(q, "good", "Saved.")
        p.send_form(ModalForm(title=ui.app_title("fire", "Fires", "staff"), controls=[
            Toggle("Fires can start", self.rules["on"]), TextInput("Minutes between fires, about", "10", str(self.rules["every"]))],
            submit_button="Save", on_submit=submit))
