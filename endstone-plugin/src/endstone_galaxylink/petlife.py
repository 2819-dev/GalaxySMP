"""Pet life (2.102): pets with a mind of their own.

- Play: a tamed pet that has something to play with close by (water, ice, trees, fish, other pets) now and then goes and
  plays by itself instead of only following its owner: it splashes in the water, slides across the ice, chases fish,
  hops around a tree or frolics with a friend. Playing fills its Fun meter (shown in /pet) and heals it a little.
  A bare, empty pen leaves a pet bored. Pets only play when nobody has told them to sit and nothing hostile is near.
- Smart: a pet stops at the edge of a drop that is too high to jump (and says so), and a pet that still falls from high
  up (a push, a knock) flutters down safely instead of getting hurt.
- Stay little: the add-on has events that keep a pet a baby forever, or let it grow up (the buttons are in /pet).
- Habitat (2.103, habitat.py): every kind has a natural habitat. A pet looks at what is around it every 20 seconds and gets a
  COMFORT score; near its home in a comfortable spot it slowly gets used to the place ("settled in"): it plays more, heals a
  little at home and gets bored more slowly. The owner sets the home in /pet (or the pet picks a comfortable spot itself).

Everything here runs from Pets.tick (every few ticks) and is paced by the clock, so it costs very little: only tamed pets
that are close to a player are looked at, and a play session is a short script that moves the pet in small steps.
"""
import math
import random
import time

from endstone_galaxylink.penguins import OWNABLE, PENGUIN, DUMPLING, BLUB, EDGE, owner_of, type_of
from endstone_galaxylink.floating import dim_cmd
from endstone_galaxylink import habitat as H
from endstone_galaxylink.safety import find_actor

ROSTER_EVERY = 2.0      # seconds between looks at which tamed pets are near players
WATCH_EVERY = 0.3       # seconds between ledge and fall checks
NEAR_PLAYER = 48        # only pets this close to a player are looked after
PLAY_EVERY = (9.0, 18.0)  # seconds a pet rests between play sessions
FLUSH_EVERY = 60.0      # seconds between saving the Fun meters
SENSE_R = 6             # how far around itself a pet looks for toys (blocks)
FISH_R = 9              # a fish this close is worth chasing
FRIEND_R = 9            # another pet this close is worth playing with
LOOK = 1.1              # blocks ahead a walking pet looks for a drop (more when it runs)
DANGER = 8              # a drop of this many blocks is too high to jump
SAFE_FALL = 5.5         # a fall this long gets cushioned (dumplings and blubs never take fall damage)
STEP = 0.4              # blocks per step while playing
STEP_DELAY = 2          # ticks between steps
FX_TAG = "gsmp_fx"      # a pet carries this for an instant so a command can find exactly it
ASK_TAG = "gsmp_pc"     # ...and these two when we ask the game whether it is sitting
OK_TAG = "gsmp_pa"
PILE_TAG = "gsmp_pile"  # blub piles are left alone
YOUNG_TAG = "gsmp_young"  # this pet stays little forever
FUN_START = 55.0
FUN_LOSS = 1.2          # Fun points lost per minute of being looked after with nothing to do
MOODS = [(80, "Overjoyed", "§d"), (55, "Happy", "§a"), (30, "Okay", "§e"), (10, "Bored", "§6"), (0, "Lonely", "§c")]
TIP = "Pets love water, ice, trees, fish and friends nearby. Give them a little room to play in."
HOME_R = 24             # a pet this close to its home is "at home"
LOOK_EVERY = 20.0       # seconds between a pet's looks at its surroundings
RADIUS_LOOK = H.RADIUS + 1   # blocks around a pet that must be loaded before it looks around
AUTO_HOME_AT = 50       # a spot this comfortable becomes a pet's home if it has none
SETTLE_MIN = 40         # comfort needed to get used to a place
AWAY_LOSS = 0.15        # settled points lost per minute away from home
NEW_PLACE_AFTER = 600.0 # seconds comfortable somewhere else before a self-picked home moves there

FISH = {"minecraft:cod", "minecraft:salmon", "minecraft:tropical_fish", "minecraft:pufferfish"}
HOSTILE = {"minecraft:zombie", "minecraft:skeleton", "minecraft:creeper", "minecraft:spider", "minecraft:cave_spider",
           "minecraft:enderman", "minecraft:witch", "minecraft:husk", "minecraft:drowned", "minecraft:stray",
           "minecraft:pillager", "minecraft:vindicator", "minecraft:evoker", "minecraft:ravager", "minecraft:phantom",
           "minecraft:blaze", "minecraft:ghast", "minecraft:slime", "minecraft:magma_cube", "minecraft:wither_skeleton",
           "minecraft:zombie_villager", "minecraft:piglin_brute", "minecraft:hoglin", "minecraft:zoglin", "minecraft:warden",
           "minecraft:silverfish", "minecraft:endermite", "minecraft:guardian", "minecraft:elder_guardian",
           "minecraft:shulker", "minecraft:vex", "minecraft:breeze", "minecraft:bogged"}
# what each kind enjoys, as weights (0 = not at all). Dumplings and Blubs keep out of water.
LIKES = {
    PENGUIN: {"water": 3, "ice": 3, "fish": 4, "trees": 1, "friend": 2},
    DUMPLING: {"water": 0, "ice": 1, "fish": 0, "trees": 2, "friend": 4},
    BLUB: {"water": 0, "ice": 1, "fish": 0, "trees": 3, "friend": 4},
}
GAIN = {"water": 8, "ice": 9, "fish": 12, "trees": 6, "friend": 10}
DANGEROUS = ("lava", "fire", "cactus", "magma", "campfire", "berry_bush", "wither_rose", "powder_snow", "sculk_sensor", "bed")
PLANTS = ("grass", "fern", "flower", "tulip", "dandelion", "poppy", "orchid", "allium", "bluet", "cornflower", "sapling",
          "mushroom", "vine", "carpet", "torch", "button", "lever", "wheat", "carrots", "potatoes", "beetroot", "snow_layer")


def bare(block_type):
    return str(block_type).split(":")[-1]


def classify(name):
    """A (free to walk through), W (water), S (solid or a surface to stand on), X (hurts)."""
    t = bare(name)
    if any(w in t for w in DANGEROUS):
        return "X"
    if t in ("air", "cave_air", "void_air"):
        return "A"
    if "water" in t:
        return "S" if "lily" in t else "W"
    if t.endswith(("_block", "_path", "_stem", "_leaves", "_log", "_wood")):
        return "S"
    if any(p in t for p in PLANTS):
        return "A"
    return "S"


def is_ice(name):
    return bare(name) in ("ice", "packed_ice", "blue_ice", "frosted_ice")


def is_tree(name):
    t = bare(name)
    return t.endswith(("_log", "_leaves", "_wood", "_stem")) or t in ("log", "log2", "leaves", "leaves2")


def mood_of(fun):
    for need, label, colour in MOODS:
        if fun >= need:
            return label, colour
    return MOODS[-1][1], MOODS[-1][2]


class Entry:
    """One tamed pet that is being looked after right now."""

    def __init__(self, actor, kind, pid, xuid):
        self.actor, self.kind, self.pid, self.xuid = actor, kind, pid, xuid
        self.key = actor.id
        self.fun_key = pid or f"~{actor.id}"
        self.fam = None         # how settled in it is, its home and its comfort (PetLife.fam_of)
        self.rows, self.tip = [], ""   # what the last look found around it
        self.looked = 0.0
        self.next_look = time.time() + random.uniform(2, 8)
        self.away = 0.0         # seconds spent comfortable away from a self-picked home
        self.cozy = 0.0
        self.gone = False
        self.last = None        # (x, z, time) at the last look
        self.speed = 0.0        # blocks per second
        self.peak = None        # highest point of the current fall
        self.saved = False
        self.guard_until = 0.0
        self.busy = False
        self.busy_until = 0.0
        self.next_play = time.time() + random.uniform(3, 8)
        self.aged = time.time()
        self.said = {}

    def valid(self):
        if self.gone:
            return False
        try:
            return bool(self.actor.is_valid)
        except Exception:
            return False


class PetLife:
    def __init__(self, pets):
        self.pets = pets
        self.plugin = pets.plugin
        self.roster = {}        # actor id -> Entry
        self.fish = {}          # dimension name -> [(fish id, x, y, z)] as seen at the last look (never the fish object: it can be gone by now)
        self.hostile = {}       # dimension name -> [(x, y, z)]
        self.fun = {}           # fun key -> Fun points
        self.dirty = set()
        self.famdata = {}       # pet key -> {"settled", "comfort", "home": (dim, x, y, z, set by the owner) or None, "tier"}
        self.dirty_fam = set()
        self.glanced = 0.0
        self.every = ROSTER_EVERY   # stretched when looking through the world's mobs takes long
        self.refreshed = self.watched = self.decided = 0.0
        self.flushed = time.time()

    # ---------- the Fun meter ----------
    def fun_of(self, pid):
        if pid in self.fun:
            return self.fun[pid]
        try:
            row = self.pets.db.execute("SELECT fun FROM pet_book WHERE pet_id = ?", (pid,)).fetchone()
        except Exception:
            row = None
        self.fun[pid] = float(row[0]) if row and row[0] is not None else FUN_START
        return self.fun[pid]

    def add_fun(self, e, n):
        self.fun[e.fun_key] = max(0.0, min(100.0, self.fun_of(e.fun_key) + n))
        self.dirty.add(e.fun_key)

    def mood(self, pid):
        """(label, colour code, tip or "") for a pet's page in /pet."""
        fun = self.fun_of(pid)
        label, colour = mood_of(fun)
        return label, colour, (TIP if fun < 30 else "")

    def flush(self):
        self.flushed = time.time()
        if not self.dirty and not self.dirty_fam:
            return
        try:
            for key in list(self.dirty):
                if not key.startswith("~"):          # pets with no entry in the pet list have nothing to save into
                    self.pets.db.execute("UPDATE pet_book SET fun = ? WHERE pet_id = ?", (round(self.fun.get(key, FUN_START), 1), key))
            for key in list(self.dirty_fam):
                f = self.famdata.get(key)
                if f is None or key.startswith("~"):
                    continue
                home = f["home"] or (None, None, None, None, False)
                self.pets.db.execute("UPDATE pet_book SET settled = ?, comfort = ?, home_dim = ?, home_x = ?, home_y = ?, home_z = ?, home_manual = ? WHERE pet_id = ?",
                                     (round(f["settled"], 1), f["comfort"], home[0], home[1], home[2], home[3], 1 if home[4] else 0, key))
            self.pets.db.commit()
        except Exception:
            pass
        self.dirty.clear()
        self.dirty_fam.clear()

    # ---------- habitat: comfort, home and getting used to a place ----------
    def fam_of(self, key):
        f = self.famdata.get(key)
        if f is not None:
            return f
        f = {"settled": 0.0, "comfort": None, "home": None, "tier": 0}
        if not key.startswith("~"):
            try:
                r = self.pets.db.execute("SELECT settled, comfort, home_dim, home_x, home_y, home_z, home_manual FROM pet_book WHERE pet_id = ?", (key,)).fetchone()
            except Exception:
                r = None
            if r:
                f["settled"] = float(r[0] or 0.0)
                f["comfort"] = None if r[1] is None else float(r[1])
                if r[2] is not None and r[3] is not None:
                    f["home"] = (str(r[2]), float(r[3]), float(r[4] or 0.0), float(r[5] or 0.0), bool(r[6]))
        f["tier"] = H.tier_index(f["settled"])
        self.famdata[key] = f
        return f

    def set_home(self, key, dim_name, x, y, z, manual=True):
        """A pet's home is here. The owner chose it (manual) or the pet found a comfortable spot itself."""
        f = self.fam_of(key)
        old = f["home"]
        if old and old[0] == dim_name and math.hypot(old[1] - x, old[3] - z) <= HOME_R and manual == old[4]:
            f["home"] = (dim_name, float(x), float(y), float(z), manual)      # the same place, a little moved: it keeps what it learned
        else:
            if old:                                   # a new place: it has to get used to it (the owner's choice keeps more)
                f["settled"] *= 0.6 if manual else 0.5
            f["home"] = (dim_name, float(x), float(y), float(z), manual)
        f["tier"] = H.tier_index(f["settled"])
        self.dirty_fam.add(key)

    def recognise(self, key, comfort):
        """The owner showed a pet its home (/pet settle). A pet that likes the place starts out already a little used to it."""
        f = self.fam_of(key)
        f["comfort"] = float(comfort)
        floor = 30.0 if comfort >= 75 else 20.0 if comfort >= 55 else 0.0
        if floor > f["settled"]:
            f["settled"] = floor
        f["tier"] = H.tier_index(f["settled"])
        self.dirty_fam.add(key)

    def status(self, pid):
        """Everything /pet shows about one pet's feelings: Fun, mood, settled in, comfort, home."""
        fam = self.fam_of(pid)
        label, colour, _ = self.mood(pid)
        tier, tcol = H.tier_of(fam["settled"])
        comfort = fam["comfort"]
        level = H.level_of(comfort) if comfort is not None else None
        e = next((x for x in self.roster.values() if x.pid == pid), None)
        return {"fun": self.fun_of(pid), "mood": label, "mood_colour": colour, "settled": fam["settled"], "tier": tier, "tier_colour": tcol,
                "comfort": comfort, "level": level[0] if level else None, "level_colour": level[1] if level else "§7",
                "home": fam["home"], "rows": e.rows if e else [], "tip": e.tip if e else "", "loaded": e is not None}

    @staticmethod
    def loaded_around(dim, x, z, r):
        """True when the land around (x, z) is loaded (so reading its blocks is safe). Unknown counts as loaded."""
        try:
            from endstone_galaxylink.safety import area_loaded
            return area_loaded(dim, x - r, z - r, x + r, z + r)
        except Exception:
            return True

    def at_home(self, e, l=None):
        home = e.fam["home"] if e.fam else None
        if not home or not e.valid():
            return False
        try:
            a = e.actor
            l = l or a.location
            return home[0] == a.dimension.name and math.hypot(l.x - home[1], l.z - home[3]) <= HOME_R and abs(l.y - home[2]) <= 14
        except Exception:
            return False

    def loss_factor(self, e):
        """How fast a pet gets bored: slower at a settled home or in a cozy spot, faster somewhere bare."""
        f = 1.0
        if self.at_home(e):
            f *= 1.0 - 0.6 * e.fam["settled"] / 100.0
        c = e.fam["comfort"] if e.fam else None
        if c is not None:
            f *= 1.5 if c < 25 else 0.85 if c >= 55 else 1.0
        return f

    def pace(self, e):
        """Settled pets play a little more often."""
        return 1.0 - 0.35 * e.fam["settled"] / 100.0 if e.fam and self.at_home(e) else 1.0

    def glance(self, now):
        """One pet that is due looks around itself (one a second at most, so it costs next to nothing)."""
        due = [e for e in self.roster.values() if now >= e.next_look and not e.busy and e.valid()]
        if due:
            self.look(min(due, key=lambda x: x.next_look), now)

    def survey(self, dim, l, kind, skip=None):
        """How well the spot at l suits this kind of pet: (comfort 0-100, rows, tip). skip is a pet that is not its own friend."""
        counts = H.sense(lambda x, y, z: self.block(dim, x, y, z), l.x, l.y, l.z)
        fish = 0
        for _, fx, fy, fz in self.fish.get(dim.name, []):
            if math.hypot(fx - l.x, fz - l.z) <= FISH_R and abs(fy - l.y) <= 5:
                fish += 1
        friends = 0
        for o in self.roster.values():
            try:
                if o is not skip and o.valid() and o.actor.dimension.name == dim.name \
                        and math.hypot(o.actor.location.x - l.x, o.actor.location.z - l.z) <= FRIEND_R:
                    friends += 1
            except Exception:
                continue
        hostile = any(math.hypot(x - l.x, z - l.z) < 12 and abs(y - l.y) < 6 for x, y, z in self.hostile.get(dim.name, []))
        self.seen = (counts, fish, friends)       # what was around, for /pet settle to read right after
        return H.score(kind, counts, fish, friends, hostile)

    def look(self, e, now):
        a = e.actor
        l = a.location
        dim = a.dimension
        dt = min(90.0, now - e.looked) if e.looked else LOOK_EVERY
        e.looked = now
        e.next_look = now + LOOK_EVERY + random.uniform(0, 8)
        if not self.loaded_around(dim, l.x, l.z, RADIUS_LOOK):
            e.next_look = now + 6                    # a pet at the edge of the loaded land does not look at what isn't there
            return
        comfort, e.rows, e.tip = self.survey(dim, l, e.kind, skip=e)
        self.settle(e, comfort, dt, l, dim.name, now)

    def settle(self, e, comfort, dt, l, dim_name, now):
        """Getting used to a place: grows near home in a comfortable spot, fades slowly away from it."""
        fam = e.fam
        fam["comfort"] = float(comfort)
        rate = dt / 60.0
        if fam["home"] is None and comfort >= AUTO_HOME_AT:
            self.set_home(e.fun_key, dim_name, l.x, l.y, l.z, manual=False)
            self.say(e, "home", f"§b{self.name(e)} §7found a spot it likes and is making it its home. §8(Change it in /pet.)", every=600)
        if self.at_home(e, l):
            if comfort >= SETTLE_MIN:
                fam["settled"] = min(100.0, fam["settled"] + (1.0 + (comfort - SETTLE_MIN) / 60.0 * 1.5) * rate)
            else:
                fam["settled"] = max(0.0, fam["settled"] - 0.3 * rate)
            e.away = 0.0
            if H.tier_index(fam["settled"]) >= 2 and self.fun_of(e.fun_key) >= 55 and now - e.cozy >= 60:
                e.cozy = now
                self.on_pet(e.actor, "effect {pet} regeneration 3 0 true")        # resting at a home it loves
        else:
            fam["settled"] = max(0.0, fam["settled"] - AWAY_LOSS * rate)
            home = fam["home"]
            if home and not home[4] and comfort >= 55:
                e.away += dt
                if e.away >= NEW_PLACE_AFTER:                                      # it has been happy here a good while: this is home now
                    self.set_home(e.fun_key, dim_name, l.x, l.y, l.z, manual=False)
                    e.away = 0.0
                    self.say(e, "home", f"§b{self.name(e)} §7likes it here and has made this its new home.", every=300)
            else:
                e.away = 0.0
        new = H.tier_index(fam["settled"])
        if new > fam["tier"]:
            text = {1: f"§e{self.name(e)} §7is getting used to its home.",
                    2: f"§a{self.name(e)} §7feels at home now. It plays more and heals a little while it rests here.",
                    3: f"§d{self.name(e)} §7is totally settled in. It loves it here!"}.get(new)
            if text:
                self.say(e, f"tier{new}", text, every=0)
                if new >= 2:
                    try:
                        self.plugin.penguins.hearts(e.actor)
                    except Exception:
                        pass
        fam["tier"] = new
        if comfort < 35 and e.tip:
            self.say(e, "habitat", f"§e{self.name(e)} §7isn't very comfortable here. {e.tip}", every=1800)
        self.dirty_fam.add(e.fun_key)


    # ---------- every few ticks (from Pets.tick) ----------
    def tick(self):
        now = time.time()
        if now - self.refreshed >= self.every:
            self.refresh(now)
        if not self.roster:
            return
        if now - self.watched >= WATCH_EVERY:
            self.watched = now
            for e in list(self.roster.values()):
                try:
                    self.watch(e, now)
                except Exception:
                    continue
        if now - self.decided >= 0.5:
            self.decided = now
            tried = 0
            for e in sorted(self.roster.values(), key=lambda x: x.next_play):
                if e.busy or now < e.next_play:
                    continue
                tried += 1
                try:
                    if self.consider(e, now):
                        break
                except Exception as ex:
                    e.next_play = now + 20
                    self.plugin.logger.warning(f"Pet play failed: {ex}")
                if tried >= 3:
                    break
        if now - self.glanced >= 1.0:
            self.glanced = now
            try:
                self.glance(now)
            except Exception as ex:
                self.plugin.logger.warning(f"Pet habitat look failed: {ex}")
        if now - self.flushed >= FLUSH_EVERY:
            self.flush()

    def refresh(self, now):
        """Which tamed pets are near a player (the only ones looked after), plus the fish and monsters around them."""
        self.refreshed = now
        started = time.perf_counter()
        server = self.plugin.server
        players = list(server.online_players)
        if not players:
            for e in self.roster.values():
                e.gone = True
            self.roster.clear()
            return
        carried = set(getattr(self.pets, "on_shoulder", {}).values())
        seen, fish, hostile = set(), {}, {}
        for dim in server.level.dimensions:
            here = [p.location for p in players if p.dimension.name == dim.name]
            if not here:
                continue
            try:
                actors = list(dim.actors)
            except Exception:
                continue
            for a in actors:
                try:
                    kind = type_of(a)
                    if kind in OWNABLE:
                        xuid, _ = owner_of(a)
                        if not xuid or a.id in carried:
                            continue
                        l = a.location
                        if not any(abs(l.x - p.x) < NEAR_PLAYER and abs(l.z - p.z) < NEAR_PLAYER for p in here):
                            continue
                        if any(str(t).startswith(PILE_TAG) for t in a.scoreboard_tags):
                            continue
                        e = self.roster.get(a.id)
                        if e is None:
                            e = self.roster[a.id] = Entry(a, kind, self.pets.pid_of(a), xuid)
                            e.fam = self.fam_of(e.fun_key)
                        e.actor = a
                        seen.add(a.id)
                        dt = min(5.0, now - e.aged)
                        e.aged = now
                        if dt > 0:
                            self.add_fun(e, -FUN_LOSS * dt / 60.0 * self.loss_factor(e))
                    elif kind in FISH:
                        fl = a.location          # read now, while this object is fresh; it is not kept
                        fish.setdefault(dim.name, []).append((a.id, fl.x, fl.y, fl.z))
                    elif kind in HOSTILE:
                        l = a.location
                        hostile.setdefault(dim.name, []).append((l.x, l.y, l.z))
                except Exception:
                    continue
        for key in [k for k in self.roster if k not in seen]:
            self.roster.pop(key).gone = True       # no script keeps using a pet that left the list
        self.fish, self.hostile = fish, hostile
        took = time.perf_counter() - started
        self.every = ROSTER_EVERY if took < 0.015 else min(10.0, ROSTER_EVERY + took * 100)   # a crowded world is looked through less often

    # ---------- looking at blocks ----------
    @staticmethod
    def block(dim, x, y, z):
        return str(dim.get_block_at(int(math.floor(x)), int(math.floor(y)), int(math.floor(z))).type)

    def cell(self, dim, x, y, z):
        return classify(self.block(dim, x, y, z))

    def drop_below(self, dim, px, py, pz):
        """How many blocks of nothing lie under the spot (px, py, pz), 0 when something (or water) is right there."""
        n = 0
        for i in range(1, DANGER + 3):
            c = self.cell(dim, px, py - i, pz)
            if c != "A":
                return 0 if c == "W" else n
            n += 1
        return n

    def stand_at(self, dim, cx, cy, cz):
        """'land' or 'water' when a pet can be in this block, otherwise None."""
        here, above = self.cell(dim, cx, cy, cz), self.cell(dim, cx, cy + 1, cz)
        if here == "A" and above == "A" and self.cell(dim, cx, cy - 1, cz) == "S":
            return "land"
        if here == "W" and above in ("W", "A"):
            return "water"
        return None

    def next_pos(self, dim, nx, y, nz, want_y=None):
        """Where a pet at height y can step to at (nx, nz): (x, y, z) or None when something is in the way (or it hurts)."""
        cx, cz = int(math.floor(nx)), int(math.floor(nz))
        cy = int(math.floor(y + 0.01))
        order = (0, 1, -1)
        if want_y is not None and want_y < y - 0.8:
            order = (-1, 0, 1)
        elif want_y is not None and want_y > y + 0.8:
            order = (1, 0, -1)
        for dy in order:
            mode = self.stand_at(dim, cx, cy + dy, cz)
            if mode == "land":
                return nx, float(cy + dy), nz
            if mode == "water":
                return nx, cy + dy + 0.1, nz
        return None

    def in_spawn(self, dim_name, x, z):
        try:
            pg = self.plugin.penguins
            return any(pg.inside(area, dim_name, x, z, EDGE + 2) for area in pg.spawns())
        except Exception:
            return False

    # ---------- commands on one pet ----------
    def on_pet(self, actor, *lines):
        """Runs commands on exactly this pet (it carries a tag for an instant). True when every command worked."""
        from endstone_galaxylink.safety import run_cmd
        ok = True
        try:
            if not actor.is_valid:           # gone since it was looked up: touching it would be a native crash
                return False
            actor.add_scoreboard_tag(FX_TAG)
            for line in lines:
                if run_cmd(self.plugin, line.replace("{pet}", f"@e[tag={FX_TAG}]"), quiet=True) is False:
                    ok = False
        except Exception:
            ok = False
        finally:
            try:
                actor.remove_scoreboard_tag(FX_TAG)
            except Exception:
                pass
        return ok

    def at(self, actor, line, dy=0.0, dx=0.0, dz=0.0):
        """A particle or sound line with {x} {y} {z} filled in around the pet."""
        from endstone_galaxylink.safety import run_cmd
        try:
            if not actor.is_valid:
                return
            l = actor.location
            run_cmd(self.plugin, "execute in " + dim_cmd(actor.dimension.name) + " run " +
                    line.format(x=f"{l.x + dx:.2f}", y=f"{l.y + dy:.2f}", z=f"{l.z + dz:.2f}"), quiet=True)
        except Exception:
            pass

    def say(self, e, key, text, every=90.0):
        """Tells the owner something about their pet, not more than once in a while."""
        now = time.time()
        if now - e.said.get(key, 0) < every or not e.valid():
            return
        for p in self.plugin.server.online_players:
            if str(p.xuid) == str(e.xuid):
                try:
                    l = e.actor.location
                    if p.dimension.name == e.actor.dimension.name and abs(p.location.x - l.x) < 40 and abs(p.location.z - l.z) < 40:
                        e.said[key] = now
                        p.send_message(text)
                except Exception:
                    pass
                return

    def name(self, e):
        try:
            if not e.valid():
                return OWNABLE[e.kind][0]
            return str(e.actor.name_tag or "").strip() or OWNABLE[e.kind][0]
        except Exception:
            return "Your pet"

    def loc(self, dim, x, y, z, yaw=None):
        from endstone.level import Location
        if yaw is not None:
            try:
                return Location(dim, x, y, z, 0.0, yaw)
            except Exception:
                pass
        return Location(dim, x, y, z)

    # ---------- smart: ledges and falls ----------
    def watch(self, e, now):
        a = e.actor
        if not e.valid():
            return
        if e.busy and now > e.busy_until:       # a play session that never finished
            e.busy = False
        l = a.location
        x, y, z = l.x, l.y, l.z
        last, e.last = e.last, (x, z, now)
        ground = bool(getattr(a, "is_on_ground", True))
        if ground or self.in_water(a):
            e.peak, e.saved = y, False
        else:
            e.peak = y if e.peak is None else max(e.peak, y)
            if e.kind == PENGUIN and not e.saved and e.peak - y >= SAFE_FALL:
                e.saved = True
                self.flutter(e)
        if last is None or e.busy or not ground:
            return
        dt = max(0.05, now - last[2])
        dx, dz = x - last[0], z - last[1]
        dist = math.hypot(dx, dz)
        e.speed = dist / dt
        if dist < 0.04 or e.speed < 0.5 or now < e.guard_until:
            return
        ux, uz = dx / dist, dz / dist
        ahead = min(3.0, max(LOOK, e.speed * 0.45 + 0.6))
        for k in (0.5, 1.0):
            px, pz = x + ux * ahead * k, z + uz * ahead * k
            if self.cell(a.dimension, px, y - 1, pz) != "A":
                continue
            if self.drop_below(a.dimension, px, y - 1, pz) >= DANGER - 1:
                self.hold_back(e, ux, uz, now)
                return

    def in_water(self, a):
        try:
            return bool(a.is_in_water)
        except Exception:
            try:
                l = a.location
                return classify(self.block(a.dimension, l.x, l.y, l.z)) == "W"
            except Exception:
                return False

    def hold_back(self, e, ux, uz, now):
        """The pet was about to walk off a drop that is too high: it steps back and stays put for a moment."""
        a = e.actor
        e.guard_until = now + 1.5
        l = a.location
        for back in (0.8, 0.4):
            nx, nz = l.x - ux * back, l.z - uz * back
            pos = self.next_pos(a.dimension, nx, l.y, nz)
            if pos is not None and pos[1] == float(math.floor(l.y + 0.01)):
                try:
                    yaw = math.degrees(math.atan2(ux, -uz))
                    a.teleport(self.loc(a.dimension, pos[0], pos[1], pos[2], yaw))
                except Exception:
                    return
                break
        self.at(a, "particle minecraft:water_splash_particle {x} {y} {z}", dy=1.1)
        self.say(e, "ledge", f"§e{self.name(e)} §7stops at the edge: it's too high to jump down!")

    def flutter(self, e):
        """A penguin that fell a long way flaps its wings: slow falling, so it lands without a scratch."""
        if self.on_pet(e.actor, "effect {pet} slow_falling 8 0 true"):
            self.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.6)
            self.say(e, "fall", f"§b{self.name(e)} §7flapped its little wings and floated down safely!", every=30)

    # ---------- play ----------
    def awake(self, a):
        """True when the game says the pet is not sitting (the add-on's sitting property). False if sitting or unknown."""
        from endstone_galaxylink.safety import run_cmd
        try:
            a.add_scoreboard_tag(ASK_TAG)
            ok = run_cmd(self.plugin, f"tag @e[tag={ASK_TAG},has_property={{galaxysmp:sitting=false}}] add {OK_TAG}", quiet=True)
            return ok is not False and OK_TAG in set(a.scoreboard_tags)
        except Exception:
            return False
        finally:
            for t in (ASK_TAG, OK_TAG):
                try:
                    a.remove_scoreboard_tag(t)
                except Exception:
                    pass

    def toys(self, e):
        """What this pet could play with right now: {toy: target} for the toys it likes and can see."""
        a = e.actor
        dim = a.dimension
        l = a.location
        likes = LIKES.get(e.kind, {})
        out = {}
        if not self.loaded_around(dim, l.x, l.z, SENSE_R + 1):
            return out
        found = {"water": [], "ice": [], "trees": [], "trunks": []}
        bx, by, bz = int(math.floor(l.x)), int(math.floor(l.y)), int(math.floor(l.z))
        want = [k for k in ("water", "ice", "trees") if likes.get(k)]
        if want:
            for dx in range(-SENSE_R, SENSE_R + 1, 2):
                for dz in range(-SENSE_R, SENSE_R + 1, 2):
                    for dy in (-1, 0, 1, 3, 5):
                        t = self.block(dim, bx + dx, by + dy, bz + dz)
                        if "water" in t and "lily" not in t and "water" in want:
                            found["water"].append((bx + dx + 0.5, by + dy, bz + dz + 0.5))
                        elif is_ice(t) and "ice" in want:
                            found["ice"].append((bx + dx + 0.5, by + dy + 1, bz + dz + 0.5))
                        elif is_tree(t) and "trees" in want:
                            trunk = bare(t).endswith(("_log", "_wood", "_stem")) or bare(t) in ("log", "log2")
                            found["trunks" if trunk else "trees"].append((bx + dx + 0.5, by + dy, bz + dz + 0.5))
        near = lambda spots: min(spots, key=lambda s: (s[0] - l.x) ** 2 + (s[2] - l.z) ** 2)
        if len(found["water"]) >= 2:
            out["water"] = near(found["water"])
        if found["ice"]:
            out["ice"] = near(found["ice"])
        if len(found["trees"]) + len(found["trunks"]) >= 2:
            out["trees"] = near(found["trunks"] or found["trees"])      # a trunk to run to, or else the leaves
        if likes.get("fish"):
            for fish in self.fish.get(dim.name, []):          # (id, x, y, z) as of the last look
                if math.hypot(fish[1] - l.x, fish[3] - l.z) <= FISH_R and abs(fish[2] - l.y) <= 5:
                    out["fish"] = fish
                    break
        if likes.get("friend"):
            best = None
            for o in self.roster.values():
                if o is e or o.busy or not o.valid() or o.actor.dimension.name != dim.name:
                    continue
                d = math.hypot(o.actor.location.x - l.x, o.actor.location.z - l.z)
                if d <= FRIEND_R and abs(o.actor.location.y - l.y) <= 4 and (best is None or d < best[0]):
                    best = (d, o)
            if best:
                out["friend"] = best[1]
        return {k: v for k, v in out.items() if likes.get(k)}

    def consider(self, e, now):
        """Maybe start a play session. True when one started."""
        if not e.valid():
            return False
        a = e.actor
        l = a.location
        e.next_play = now + random.uniform(*PLAY_EVERY) * self.pace(e)
        if e.speed > 2.5 or (not bool(getattr(a, "is_on_ground", True)) and not self.in_water(a)):
            e.next_play = now + 4         # busy walking, swimming or jumping: ask again soon
            return False
        if any(math.hypot(x - l.x, z - l.z) < 12 and abs(y - l.y) < 6 for x, y, z in self.hostile.get(a.dimension.name, [])):
            return False
        if self.in_spawn(a.dimension.name, l.x, l.z) or not self.awake(a):
            return False
        toys = self.toys(e)
        if not toys:
            return False
        likes = LIKES[e.kind]
        names = list(toys)
        pick = random.choices(names, weights=[likes[n] for n in names])[0]
        play = {"water": self.play_water, "ice": self.play_ice, "fish": self.play_fish,
                "friend": self.play_friend, "trees": self.play_trees}[pick]
        self.start(e, play(e, toys[pick]))
        return True

    def start(self, e, script):
        """Runs a play script: a generator that yields the ticks to wait before its next move."""
        e.busy, e.busy_until = True, time.time() + 25
        scheduler = self.plugin.server.scheduler

        def step():
            try:
                if not e.valid():
                    raise StopIteration
                delay = next(script)
            except StopIteration:
                e.busy = False
                return
            except Exception as ex:
                e.busy = False
                self.plugin.logger.warning(f"Pet play failed: {ex}")
                return
            scheduler.run_task(self.plugin, step, delay=max(1, int(delay)))
        step()

    def walk(self, e, goal, reach, steps=20):
        """Walks (or swims) toward goal() in small steps. Yields tick delays; the result is True when it got there."""
        for _ in range(steps):
            if not e.valid():
                return False
            g = goal()
            if g is None:
                return False
            a = e.actor
            l = a.location
            dx, dz = g[0] - l.x, g[2] - l.z
            dist = math.hypot(dx, dz)
            if dist <= reach:
                return True
            nx, nz = l.x + dx / dist * STEP, l.z + dz / dist * STEP
            pos = self.next_pos(a.dimension, nx, l.y, nz, want_y=g[1])
            if pos is None or self.in_spawn(a.dimension.name, nx, nz):
                return False
            try:
                a.teleport(self.loc(a.dimension, pos[0], pos[1], pos[2], math.degrees(math.atan2(-dx, dz))))
            except Exception:
                return False
            e.last = (pos[0], pos[2], time.time())
            yield STEP_DELAY
        return False

    def hop(self, e, power=5):
        """A little jump for joy (a quick lift that is cancelled again, with a soft landing)."""
        if self.on_pet(e.actor, f"effect {{pet}} levitation 1 {power} true", "effect {pet} slow_falling 3 0 true"):
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.on_pet(e.actor, "effect {pet} levitation 0") if e.valid() else None, delay=3)

    def finish(self, e, toy, reached=True):
        """The fun part is over: fill the Fun meter, heal a little, maybe hearts. Rests a while before the next one."""
        gain = GAIN.get(toy, 6) if reached else 2
        self.add_fun(e, gain)
        a = e.actor
        if reached and e.valid():
            self.on_pet(a, "effect {pet} regeneration 3 0 true")
            if gain >= 9 or random.random() < 0.3:
                try:
                    self.plugin.penguins.hearts(a)
                except Exception:
                    pass
        e.next_play = time.time() + random.uniform(*PLAY_EVERY) * self.pace(e)

    def play_water(self, e, spot):
        got = yield from self.walk(e, lambda: spot, 0.9)
        if got:
            for _ in range(3):
                if not e.valid():
                    return
                self.at(e.actor, "particle minecraft:water_splash_particle {x} {y} {z}", dy=0.5)
                self.at(e.actor, "playsound random.splash @a[x={x},y={y},z={z},r=16] {x} {y} {z} 0.6 1.2", dy=0.3)
                self.hop(e)
                yield 8
        self.finish(e, "water", got)

    def play_ice(self, e, spot):
        got = yield from self.walk(e, lambda: spot, 0.8)
        if got and e.valid():
            a = e.actor
            dim = a.dimension
            l = a.location
            best, run = None, -1
            for ux, uz in ((1, 0), (-1, 0), (0, 1), (0, -1)):       # slide the way with the longest stretch of ice
                n = 0
                while n < 10 and is_ice(self.block(dim, l.x + ux * (n + 1), l.y - 1, l.z + uz * (n + 1))):
                    n += 1
                if n > run or (n == run and random.random() < 0.5):
                    best, run = (ux, uz), n
            ux, uz = best
            for i in range(run * 2 if run >= 1 else 3):
                if not e.valid():
                    return
                cur = a.location
                pos = self.next_pos(dim, cur.x + ux * 0.5, cur.y, cur.z + uz * 0.5)
                if pos is None or self.in_spawn(dim.name, pos[0], pos[2]):
                    break
                a.teleport(self.loc(dim, pos[0], pos[1], pos[2], math.degrees(math.atan2(-ux, uz))))
                e.last = (pos[0], pos[2], time.time())
                if i % 3 == 0:
                    self.at(a, "particle minecraft:snowball_poof_particle {x} {y} {z}", dy=0.3)
                yield 1
            self.hop(e)
            self.at(a, "playsound random.pop @a[x={x},y={y},z={z},r=16] {x} {y} {z} 0.6 1.5", dy=0.3)
            yield 6
        self.finish(e, "ice", got)

    def play_fish(self, e, fish):
        try:
            fid, dim_name = fish[0], e.actor.dimension.name
        except Exception:
            return
        state = {"at": 0.0, "pos": (fish[1], fish[2], fish[3])}

        def goal():
            # The fish is asked for again by id (at most once a second): an object kept from earlier can be a fish that is
            # gone, and reading a gone one is a crash that stops the whole server.
            now = time.time()
            if state["pos"] is not None and now - state["at"] >= 1.0:
                state["at"] = now
                f = find_actor(self.plugin, fid, dim_name)
                if f is None:
                    state["pos"] = None
                else:
                    fl = f.location
                    state["pos"] = (fl.x, fl.y, fl.z)
            return state["pos"]
        got = yield from self.walk(e, goal, 1.3, steps=22)
        if got and e.valid():
            for _ in range(2):
                self.at(e.actor, "particle minecraft:water_splash_particle {x} {y} {z}", dy=0.5)
                self.at(e.actor, "particle minecraft:basic_bubble_particle {x} {y} {z}", dy=0.6)
                self.hop(e, 4)
                yield 7
        self.finish(e, "fish", got)

    def play_friend(self, e, other):
        got = yield from self.walk(e, lambda: (other.actor.location.x, other.actor.location.y, other.actor.location.z) if other.valid() else None,
                                   1.8, steps=18)
        if got and e.valid():
            for _ in range(2):
                self.hop(e)
                if other.valid():
                    self.hop(other)
                self.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.8)
                self.at(e.actor, "playsound mob.slime.jump @a[x={x},y={y},z={z},r=16] {x} {y} {z} 0.5 1.4", dy=0.3)
                yield 9
            if other.valid():
                self.add_fun(other, GAIN["friend"])
                other.next_play = max(other.next_play, time.time() + random.uniform(*PLAY_EVERY))
        self.finish(e, "friend", got)

    def play_trees(self, e, spot):
        got = yield from self.walk(e, lambda: spot, 1.8)
        if got:
            for _ in range(2):
                if not e.valid():
                    return
                self.hop(e)
                self.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.7)
                yield 9
        self.finish(e, "trees", got)
