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

- Lives at home (2.105): a pet whose home the owner chose stays there instead of following its owner around (and teleporting to
  them while they build): the add-on's "follow the owner" behaviour is switched off for it (event galaxysmp:stay_home, and
  galaxysmp:follow_me turns it back on). A pet that lives at home explores the whole room: it looks far (FAR_R blocks) for water,
  ice, snow, trees and fish, walks around whatever is in the way, and walks back if it drifts away. /pet stay and /pet follow
  (or the button on its page) change it; /pet <name> (bring) makes it follow you until you send it home.

- Hello, play and moods (2.107): a pet that lives at home runs over to say hello (and hops for joy) when its owner comes back after a
  few minutes away. The Play button in /pet (or /pet play <name>) makes a pet trot over, spin, hop and show off a trick, which fills its
  Fun meter. A happy pet now shows it: hearts now and then when it is overjoyed, little sparkles when it is happy.

- Knowing its place (2.108): a pet knows which kind of place suits it (its habitat). It remembers the spots where it felt really
  at home, and a pet that lives at home and wanders into a place that is wrong for its kind (a penguin in the blubs' grove, a blub on
  the ice) notices within seconds and walks back to its own part of the room instead of just complaining. It also does not set out for
  toys (trees, water, ice, snow, fish) in a place that is wrong for it. Friends do not count: a place is judged by what it is made of.

- Bunnies: a bunny enjoys short grass, flowers (it trots to a patch of them, dandelions are its favourite) and a friend, and shows a
  little shower of petals when it hops for joy. It keeps out of the water, and a wolf or a fox close by counts like a monster for
  it (it will not play, and the place is worse for it): that is the only kind with something besides monsters that scares it.

Everything here runs from Pets.tick (every few ticks) and is paced by the clock, so it costs very little: only tamed pets
that are close to a player are looked at, and a play session is a short script that moves the pet in small steps.
"""
import math
import random
import time
import types

from endstone_galaxylink.penguins import OWNABLE, PENGUIN, DUMPLING, BLUB, BUNNY, EDGE, owner_of, type_of
from endstone_galaxylink.floating import dim_cmd
from endstone_galaxylink import habitat as H
from endstone_galaxylink import petlevels as LV
from endstone_galaxylink import petcare as PC
from endstone_galaxylink.safety import find_actor

ROSTER_EVERY = 2.0      # seconds between looks at which tamed pets are near players
WATCH_EVERY = 0.3       # seconds between ledge and fall checks
NEAR_PLAYER = 48        # only pets this close to a player are looked after
PLAY_EVERY = (9.0, 18.0)  # seconds a pet rests between play sessions
FLUSH_EVERY = 60.0      # seconds between saving the Fun meters
SENSE_R = 6             # how far around itself a pet looks for toys (blocks)
FISH_R = 9              # a fish this close is worth chasing
FAR_R = 22              # a pet that lives at its home looks this far (blocks) for something to play with
FAR_EVERY = 45.0        # seconds a far look at the room is remembered
FAR_STEP = 3            # ...looking at every third block
DRIFT = 6               # blocks past HOME_R before a pet that lives at home walks back
PATH_NODES = 600        # the most cells a search for a way around a wall looks at
FRIEND_R = 9            # another pet this close is worth playing with
LOOK = 1.1              # blocks ahead a walking pet looks for a drop (more when it runs)
DANGER = 8              # a drop of this many blocks is too high to jump
SAFE_FALL = 5.5         # a fall this long gets cushioned (dumplings, blubs and bunnies never take fall damage)
STEP = 0.4              # blocks per step while playing
STEP_DELAY = 2          # ticks between steps
FX_TAG = "gsmp_fx"      # a pet carries this for an instant so a command can find exactly it
ASK_TAG = "gsmp_pc"     # ...and these two when we ask the game whether it is sitting
OK_TAG = "gsmp_pa"
PILE_TAG = "gsmp_pile"  # blub piles are left alone
YOUNG_TAG = "gsmp_young"  # this pet stays little forever
STAY_TAG = "gsmp_stay"  # this pet lives at its home: the add-on no longer makes it follow its owner
GREET_R = 16            # the owner this close to a pet that lives at home counts as being with it
GREET_MIN = 6           # ...but an owner already standing right next to it needs no run over
GREET_AFTER = 240.0     # seconds the owner has to have been away before the pet runs over to say hello
GREET_COOLDOWN = 420.0  # ...and a pet says hello at most this often
TRICK_R = 24            # a pet this close to the player can be played with
TRICK_COOLDOWN = 60.0   # seconds of rest between two tricks
MOOD_EVERY = (25.0, 55.0)  # seconds between a happy pet's hearts or sparkles
FUN_START = 55.0
FUN_LOSS = 1.2          # Fun points lost per minute of being looked after with nothing to do
MOODS = [(80, "Overjoyed", "§d"), (55, "Happy", "§a"), (30, "Okay", "§e"), (10, "Bored", "§6"), (0, "Lonely", "§c")]
TIP = "Pets love water, ice, trees, fish and friends nearby. Give them a little room to play in."
TIPS = {BUNNY: "Bunnies love short grass, flowers, a veggie patch and a friend nearby. Give them a little room to hop in."}   # kinds that want something else
HOME_R = 24             # a pet this close to its home is "at home"
LOOK_EVERY = 20.0       # seconds between a pet's looks at its surroundings
RADIUS_LOOK = H.RADIUS + 1   # blocks around a pet that must be loaded before it looks around
AUTO_HOME_AT = 50       # a spot this comfortable becomes a pet's home if it has none
SETTLE_MIN = 40         # comfort needed to get used to a place
AWAY_LOSS = 0.15        # settled points lost per minute away from home
NEW_PLACE_AFTER = 600.0 # seconds comfortable somewhere else before a self-picked home moves there

MISPLACED_AT = 25       # a place (friends left out) that suits a kind less than this can be the wrong part of the room for it
COZY_AT = 45            # ...and this much means "this is my kind of place": it remembers the spot
COZY_KEEP = 6           # how many such spots a pet remembers
COZY_MERGE = 7          # spots this close are one place
COZY_FOR = 3600.0       # seconds a remembered spot is trusted (it is checked again before the pet walks back to it)
BACK_EVERY = 90.0       # a pet walks back to its own place at most this often
BACK_WITHIN = 80        # ...from at most this far away
LOST_FRESH = 45.0       # it only walks back if its last look found it in the wrong place this recently
RELOOK_LOST = 8.0       # a pet in the wrong place looks around again this soon
WRONG_GAP = 15          # a place is the WRONG sort for a pet when it suits it less than MISPLACED_AT and another kind this much better
SUIT_CACHE = 150.0      # seconds a judgement of a place is remembered
SUIT_CELL = 4           # ...for every 4 x 4 blocks

FISH = {"minecraft:cod", "minecraft:salmon", "minecraft:tropical_fish", "minecraft:pufferfish"}
HOSTILE = {"minecraft:zombie", "minecraft:skeleton", "minecraft:creeper", "minecraft:spider", "minecraft:cave_spider",
           "minecraft:enderman", "minecraft:witch", "minecraft:husk", "minecraft:drowned", "minecraft:stray",
           "minecraft:pillager", "minecraft:vindicator", "minecraft:evoker", "minecraft:ravager", "minecraft:phantom",
           "minecraft:blaze", "minecraft:ghast", "minecraft:slime", "minecraft:magma_cube", "minecraft:wither_skeleton",
           "minecraft:zombie_villager", "minecraft:piglin_brute", "minecraft:hoglin", "minecraft:zoglin", "minecraft:warden",
           "minecraft:silverfish", "minecraft:endermite", "minecraft:guardian", "minecraft:elder_guardian",
           "minecraft:shulker", "minecraft:vex", "minecraft:breeze", "minecraft:bogged"}
# what each kind enjoys, as weights (0 = not at all). Dumplings, Blubs and Bunnies keep out of water.
LIKES = {
    PENGUIN: {"water": 3, "ice": 3, "snow": 2, "fish": 4, "trees": 1, "friend": 2},
    DUMPLING: {"water": 0, "ice": 1, "fish": 0, "trees": 2, "friend": 4},
    BLUB: {"water": 0, "ice": 1, "fish": 0, "trees": 3, "friend": 4},
    BUNNY: {"water": 0, "ice": 0, "fish": 0, "trees": 0, "grass": 2, "flowers": 3, "friend": 4},
}
GAIN = {"water": 8, "ice": 9, "snow": 6, "fish": 12, "trees": 6, "friend": 10, "owner": 10, "trick": 16, "grass": 5, "flowers": 7}
FLOURISH = {PENGUIN: "minecraft:snowball_poof_particle", DUMPLING: "minecraft:villager_happy", BLUB: "minecraft:heart_particle",
            BUNNY: "minecraft:cherry_leaves_particle"}
HOP_SOUND = {BUNNY: "mob.rabbit.hop"}     # the sound of a happy hop with a friend (everyone else: a squishy boing)
GRASS_FLOOR = ("grass_block", "podzol", "moss_block")                 # a bunny nibbles on top of these...
GRASS_PLANT = ("short_grass", "tall_grass", "grass", "moss_carpet")   # ...or right where these grow
# what scares a kind besides monsters, found from the habitats (a bunny: a wolf or a fox)
SCARY = {mob for hab in H.HABITATS.values() for mob in hab.get("scared_by", ())}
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


def is_flower(name):
    t = bare(name)
    return not is_tree(t) and "pot" not in t and any(f in t for f in H.FLOWERS)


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
        self.stay_tag = False   # the pet carries STAY_TAG: the add-on has been told it lives at home
        self.mode_at = 0.0      # when the add-on may be asked again to change that
        self.far = None         # (time, dimension name, what the last far look found)
        self.homing_at = 0.0    # when it last walked back home
        self.bad = {}           # far spots it found no way to: (toy, area) -> when to try again
        self.places = []        # spots where it felt at home: (dimension name, x, y, z, comfort, time), newest last (kept by PetLife.cozy_places)
        self.place = None       # how well the place it stood in at its last look suits its kind (0-100, friends left out)
        self.lost = 0.0         # when a look last found it in the wrong part of the room (0: it is where it belongs)
        self.back_at = 0.0      # when it last walked back to its own place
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
        self.napping = False    # asleep in a Pet Bed (petcare.py): no Fun or Fed is lost
        self.next_play = time.time() + random.uniform(3, 8)
        self.owner_near = 0.0   # when the owner was last close to it (0: not since it was last looked at)
        self.greet_due = False  # the owner just came back: it runs over to say hello
        self.trick_at = 0.0     # when it may do its next trick
        self.next_mood = time.time() + random.uniform(10, 30)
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
        self.scary = {}         # dimension name -> [(x, y, z, mob type)] of the wolves and foxes that scare a bunny
        self.fun = {}           # fun key -> Fun points
        self.xp = {}            # fun key -> level XP (petlevels.py)
        self.fed = {}           # fun key -> Fed meter (petcare.py)
        self.clean = {}         # fun key -> Clean meter
        self.trick_xp = {}      # fun key -> when a trick last gave XP
        self.perked = 0.0       # when the level perks were last given out
        self.dirty = set()
        self.cozy_places = {}   # fun key -> the spots a pet remembers as its kind of place
        self.suit_cache = {}    # (dimension, kind, cell) -> (time, suits)
        self.famdata = {}       # pet key -> {"settled", "comfort", "home": (dim, x, y, z, set by the owner) or None, "tier"}
        self.dirty_fam = set()
        self.glanced = 0.0
        self.greeted = {}       # fun key -> when it last said hello
        self.moods_at = 0.0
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

    # ---------- care: Fed and Clean (petcare.py) ----------
    def _meter(self, store, col, pid, start):
        if pid in store:
            return store[pid]
        row = None
        if not str(pid).startswith("~"):
            try:
                row = self.pets.db.execute(f"SELECT {col} FROM pet_book WHERE pet_id = ?", (pid,)).fetchone()
            except Exception:
                row = None
        store[pid] = float(row[0]) if row and row[0] is not None else start
        return store[pid]

    def fed_of(self, pid):
        return self._meter(self.fed, "fed", pid, PC.FED_START)

    def clean_of(self, pid):
        return self._meter(self.clean, "clean", pid, PC.CLEAN_START)

    def add_fed(self, e, n):
        self.fed[e.fun_key] = max(0.0, min(100.0, self.fed_of(e.fun_key) + n))
        self.dirty.add(e.fun_key)

    def add_clean(self, e, n):
        self.clean[e.fun_key] = max(0.0, min(100.0, self.clean_of(e.fun_key) + n))
        self.dirty.add(e.fun_key)

    def entry_of(self, actor):
        try:
            return self.roster.get(actor.id)
        except Exception:
            return None

    # ---------- levels (petlevels.py) ----------
    def xp_of(self, pid):
        if pid in self.xp:
            return self.xp[pid]
        row = None
        if not str(pid).startswith("~"):
            try:
                row = self.pets.db.execute("SELECT xp FROM pet_book WHERE pet_id = ?", (pid,)).fetchone()
            except Exception:
                row = None
        self.xp[pid] = float(row[0]) if row and row[0] is not None else 0.0
        return self.xp[pid]

    def level(self, pid):
        return LV.level_of(self.xp_of(pid))[0]

    def add_xp(self, e, n):
        """More XP for a pet; tells the owner when it reaches a new level."""
        if n <= 0:
            return
        before = self.level(e.fun_key)
        self.xp[e.fun_key] = self.xp_of(e.fun_key) + n
        self.dirty.add(e.fun_key)
        after = self.level(e.fun_key)
        if after > before:
            self.level_up(e, after)

    def level_up(self, e, level):
        name = self.name(e)
        perk = next((p for p in LV.PERKS if p[0] == level), None)
        col = LV.colour(level)
        if e.valid():
            self.at(e.actor, "particle minecraft:totem_particle {x} {y} {z}", dy=0.8)
            self.on_pet(e.actor, *LV.effects(level))
        p = self.owner_player(e)
        if p is not None:
            try:
                p.send_message(f"§a§lLevel up! §r§b{name} §7is now {col}§lLevel {level}§r§7."
                               + (f" §6New perk: §f{perk[1]}§7 ({perk[2].lower()})." if perk else ""))
                p.send_toast(f"§a{name} levelled up!", f"Level {level}" + (f": {perk[1]}" if perk else ""))
                p.play_sound(p.location, "random.levelup", 0.7, 1.2)
            except Exception:
                pass
        try:
            if e.pid:
                self.flush()
                self.pets.sync(e.xuid)      # the level on galaxymc.us profiles
        except Exception:
            pass

    def give_perks(self):
        """Every PERK_EVERY seconds: pets of Lv 5 and up near a player get their perks (they last a little longer than that)."""
        for e in list(self.roster.values()):
            lines = LV.effects(self.level(e.fun_key))
            if lines and e.valid():
                self.on_pet(e.actor, *lines)
            if self.level(e.fun_key) >= LV.MAX_LEVEL and e.valid() and random.random() < 0.5:
                self.at(e.actor, "particle minecraft:totem_particle {x} {y} {z}", dy=0.9)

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
                    self.pets.db.execute("UPDATE pet_book SET fun = ?, xp = ?, fed = ?, clean = ? WHERE pet_id = ?",
                                         (round(self.fun_of(key), 1), round(self.xp_of(key), 2), round(self.fed_of(key), 1), round(self.clean_of(key), 1), key))
            for key in list(self.dirty_fam):
                f = self.famdata.get(key)
                if f is None or key.startswith("~"):
                    continue
                home = f["home"] or (None, None, None, None, False)
                self.pets.db.execute("UPDATE pet_book SET settled = ?, comfort = ?, home_dim = ?, home_x = ?, home_y = ?, home_z = ?, home_manual = ?, stays = ? WHERE pet_id = ?",
                                     (round(f["settled"], 1), f["comfort"], home[0], home[1], home[2], home[3], 1 if home[4] else 0,
                                      None if f.get("stays") is None else (1 if f["stays"] else 0), key))
            self.pets.db.commit()
        except Exception:
            pass
        self.dirty.clear()
        self.dirty_fam.clear()

    def forget(self, pid):
        """A pet that died or was removed: nothing about it is kept (its feelings, its home, its favourite spots)."""
        for d in (self.fun, self.xp, self.fed, self.clean, self.trick_xp, self.famdata, self.cozy_places, self.greeted):
            d.pop(pid, None)
        self.dirty.discard(pid)
        self.dirty_fam.discard(pid)

    # ---------- habitat: comfort, home and getting used to a place ----------
    def fam_of(self, key):
        f = self.famdata.get(key)
        if f is not None:
            return f
        f = {"settled": 0.0, "comfort": None, "home": None, "tier": 0, "stays": None}   # stays: True lives at home, False follows its owner, None = by its home
        if not key.startswith("~"):
            try:
                r = self.pets.db.execute("SELECT settled, comfort, home_dim, home_x, home_y, home_z, home_manual, stays FROM pet_book WHERE pet_id = ?", (key,)).fetchone()
            except Exception:
                r = None
            if r:
                f["settled"] = float(r[0] or 0.0)
                f["comfort"] = None if r[1] is None else float(r[1])
                if r[2] is not None and r[3] is not None:
                    f["home"] = (str(r[2]), float(r[3]), float(r[4] or 0.0), float(r[5] or 0.0), bool(r[6]))
                f["stays"] = None if r[7] is None else bool(r[7])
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
        if manual:
            f["stays"] = None            # the owner chose this place: the pet lives here (unless it is told to follow again)
        self.dirty_fam.add(key)

    def stays_home(self, fam):
        """True when this pet lives at its home instead of following its owner. The owner's choice wins; otherwise a pet follows
        unless its home is one the owner chose (a spot the pet picked for itself never keeps it from following)."""
        if not fam:
            return False
        if fam.get("stays") is not None:
            return bool(fam["stays"])
        home = fam.get("home")
        return bool(home and home[4])

    def set_stays(self, key, stays):
        """The owner says: lives at home (True), follows me (False), or by its home again (None)."""
        f = self.fam_of(key)
        f["stays"] = stays
        self.dirty_fam.add(key)
        for e in self.roster.values():
            if e.pid == key:
                e.mode_at = 0.0               # tell the add-on at the next look

    def apply_mode(self, e, now):
        """Keeps the add-on's follow behaviour in step with what the owner wants: a pet that lives at home no longer follows its
        owner (or teleports to them); one that follows does. Asked at most once a minute (the add-on may be an old one)."""
        if now < e.mode_at or not e.fam or not e.valid():
            return
        want = self.stays_home(e.fam)
        if want == e.stay_tag:
            return
        if not self.on_pet(e.actor, "event entity {pet} " + ("galaxysmp:stay_home" if want else "galaxysmp:follow_me")):
            e.mode_at = now + 60.0
            if not getattr(self, "mode_warned", False):
                self.mode_warned = True
                self.plugin.logger.warning("Pets can't be told to stay at home or follow: the GalaxySMP add-on on the server is too old (needs behavior pack 1.0.36).")
            return
        try:
            if want:
                e.actor.add_scoreboard_tag(STAY_TAG)
            else:
                e.actor.remove_scoreboard_tag(STAY_TAG)
        except Exception:
            pass
        e.stay_tag = want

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
        lvl, into, needed = LV.level_of(self.xp_of(pid))
        return {"fed": self.fed_of(pid), "clean": self.clean_of(pid), "pet_level": lvl, "xp_into": into, "xp_need": needed, "fun": self.fun_of(pid), "mood": label, "mood_colour": colour, "settled": fam["settled"], "tier": tier, "tier_colour": tcol,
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
        f = LV.bored_factor(self.level(e.fun_key))
        if self.fed_of(e.fun_key) < PC.HUNGRY:
            f *= 1.4
        if self.clean_of(e.fun_key) < PC.DIRTY:
            f *= 1.2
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

    def threatened(self, kind, dim_name, l):
        """True when something that frightens this kind is close: a monster (every kind), or what its habitat is scared of
        (a wolf or a fox for a bunny, and only for a bunny)."""
        if any(math.hypot(x - l.x, z - l.z) < 12 and abs(y - l.y) < 6 for x, y, z in self.hostile.get(dim_name, [])):
            return True
        scared = (H.habitat_of(kind) or {}).get("scared_by")
        return bool(scared) and any(mob in scared and math.hypot(x - l.x, z - l.z) < 12 and abs(y - l.y) < 6
                                    for x, y, z, mob in self.scary.get(dim_name, []))

    def survey(self, dim, l, kind, skip=None, remember=True):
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
        hostile = self.threatened(kind, dim.name, l)
        if remember:
            self.seen = (counts, fish, friends)   # what was around, for /pet settle to read right after
        self.last_place = H.score(kind, counts, fish, 0, False)[0]     # what the place itself is worth to this kind
        rival = max((H.score(k, counts, fish, 0, False)[0] for k in H.HABITATS if k != kind), default=0)
        self.last_wrong = self.last_place < MISPLACED_AT and rival - self.last_place >= WRONG_GAP   # clearly another kind's place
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
        e.place = self.last_place
        self.know_place(e, dim.name, l, now, self.last_place, self.last_wrong)
        home = e.fam["home"] if e.fam else None
        if home and home[0] == dim.name and math.hypot(l.x - home[1], l.z - home[3]) > 4 and self.at_home(e, l) \
                and self.loaded_around(dim, home[1], home[3], RADIUS_LOOK):
            # standing at the far end of its room does not make the room any worse: what its home offers counts too
            there = types.SimpleNamespace(x=home[1], y=home[2], z=home[3])
            c2, rows2, tip2 = self.survey(dim, there, e.kind, skip=e, remember=False)
            if c2 > comfort:
                comfort, e.rows, e.tip = c2, rows2, tip2
        self.settle(e, comfort, dt, l, dim.name, now)

    # ---------- knowing its place (2.108) ----------
    def know_place(self, e, dim_name, l, now, place, wrong):
        """A look at where the pet stands: remember it when it is this kind's sort of place, and note when it is clearly another kind's."""
        if place >= COZY_AT:
            e.lost = 0.0
            keep = [p for p in e.places if not (p[0] == dim_name and math.hypot(p[1] - l.x, p[3] - l.z) <= COZY_MERGE) and now - p[5] < COZY_FOR]
            keep.append((dim_name, l.x, l.y, l.z, place, now))
            e.places[:] = keep[-COZY_KEEP:]
        elif wrong:
            e.lost = now
            e.next_look = now + RELOOK_LOST             # keep an eye on where it is
            e.next_play = min(e.next_play, now + 2.0)   # and decide soon whether to walk back
        else:
            e.lost = 0.0

    def suits(self, e, spot, now):
        """False when the place around spot is clearly another kind's (a penguin and the blubs' grove): not worth going to. Judged for
        every 4 x 4 blocks and remembered for a while."""
        dim = e.actor.dimension
        x, y, z = spot[0], spot[1], spot[2]
        key = (dim.name, e.kind, int(x // SUIT_CELL), int(y // 3), int(z // SUIT_CELL))
        hit = self.suit_cache.get(key)
        if hit and now - hit[0] < SUIT_CACHE:
            return hit[1]
        if not self.loaded_around(dim, x, z, RADIUS_LOOK):
            return True                                 # it cannot be told from here: do not hold the pet back
        self.survey(dim, types.SimpleNamespace(x=x, y=y, z=z), e.kind, skip=e, remember=False)
        good = not self.last_wrong
        if len(self.suit_cache) > 600:
            self.suit_cache.clear()
        self.suit_cache[key] = (now, good)
        return good

    def has_a_place(self, e):
        """True when the pet knows somewhere that suits it to walk back to."""
        return bool(e.places) or bool(e.fam and e.fam["home"])

    def way_back(self, e, now):
        """(x, y, z) of the nearest place that suits this pet and that it knows (one it felt at home in, or its home), or None."""
        a = e.actor
        l = a.location
        dim_name = a.dimension.name
        cands = [(math.hypot(p[1] - l.x, p[3] - l.z), (p[1], p[2], p[3]), p) for p in e.places
                 if p[0] == dim_name and abs(p[2] - l.y) <= 14 and now - p[5] < COZY_FOR]
        home = e.fam["home"] if e.fam else None
        if home and home[0] == dim_name and abs(home[2] - l.y) <= 14:
            cands.append((math.hypot(home[1] - l.x, home[3] - l.z), (home[1], home[2], home[3]), None))
        for d, spot, place in sorted(cands, key=lambda c: c[0]):
            if d < 6 or d > BACK_WITHIN:
                continue
            if self.suits(e, spot, now):
                return spot
            if place is not None and place in e.places:
                e.places.remove(place)                   # that spot is not what it was any more
        return None

    def back_to_habitat(self, e, spot):
        """The pet is in the wrong part of its room: it walks back to a place that suits it (and goes there if the way is shut)."""
        e.back_at = time.time()
        got = yield from self.walk(e, lambda: spot, 3.0)
        if e.valid():
            a = e.actor
            l = a.location
            if not got and math.hypot(l.x - spot[0], l.z - spot[2]) > 6 and self.loaded_around(a.dimension, spot[0], spot[2], 3):
                try:
                    a.teleport(self.loc(a.dimension, spot[0], spot[1], spot[2]))
                    e.last = (spot[0], spot[2], time.time())
                    got = True
                except Exception:
                    pass
            if got:
                e.lost = 0.0
                hab = (H.habitat_of(e.kind) or {}).get("name", "own place").lower()
                self.say(e, "backhab", f"§b{self.name(e)} §7was somewhere that isn't right for it and went back to its {hab}.", every=300)
        self.finish(e, "home", False)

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
        if comfort < 35 and e.tip and not (e.lost and self.stays_home(fam) and self.has_a_place(e)):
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
                if e.busy or (now < e.next_play and not e.greet_due):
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
        if now - self.moods_at >= 5.0:
            self.moods_at = now
            try:
                self.show_moods(now)
            except Exception as ex:
                self.plugin.logger.warning(f"Pet moods failed: {ex}")
        if now - self.glanced >= 1.0:
            self.glanced = now
            try:
                self.glance(now)
            except Exception as ex:
                self.plugin.logger.warning(f"Pet habitat look failed: {ex}")
        if now - self.perked >= LV.PERK_EVERY:
            self.perked = now
            try:
                self.give_perks()
            except Exception as ex:
                self.plugin.logger.warning(f"Pet perks failed: {ex}")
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
        by_xuid = {str(p.xuid): p for p in players}
        seen, fish, hostile, scary = set(), {}, {}, {}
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
                        tags = {str(t) for t in a.scoreboard_tags}
                        if any(t.startswith(PILE_TAG) for t in tags):
                            continue
                        e = self.roster.get(a.id)
                        if e is None:
                            e = self.roster[a.id] = Entry(a, kind, self.pets.pid_of(a), xuid)
                            e.fam = self.fam_of(e.fun_key)
                            e.places = self.cozy_places.setdefault(e.fun_key, [])
                        e.actor = a
                        e.stay_tag = STAY_TAG in tags
                        seen.add(a.id)
                        dt = min(5.0, now - e.aged)
                        e.aged = now
                        if dt > 0:
                            if not e.napping:          # asleep in its bed: nothing is lost
                                self.add_fun(e, -FUN_LOSS * dt / 60.0 * self.loss_factor(e))
                                self.add_fed(e, -PC.FED_LOSS * dt / 60.0)
                                self.add_clean(e, -PC.CLEAN_LOSS * dt / 60.0)
                        self.apply_mode(e, now)
                        owner = by_xuid.get(str(xuid))
                        self.meet(e, owner, dim.name, l, now)
                        if dt > 0 and self.together(owner, dim.name, l):
                            self.add_xp(e, LV.XP_PER_MINUTE * dt / 60.0 * (0.5 if self.fed_of(e.fun_key) < PC.HUNGRY else 1.0))
                    elif kind in FISH:
                        fl = a.location          # read now, while this object is fresh; it is not kept
                        fish.setdefault(dim.name, []).append((a.id, fl.x, fl.y, fl.z))
                    elif kind in HOSTILE:
                        l = a.location
                        hostile.setdefault(dim.name, []).append((l.x, l.y, l.z))
                    elif kind in SCARY:
                        l = a.location
                        scary.setdefault(dim.name, []).append((l.x, l.y, l.z, kind))
                except Exception:
                    continue
        for key in [k for k in self.roster if k not in seen]:
            self.roster.pop(key).gone = True       # no script keeps using a pet that left the list
        self.fish, self.hostile, self.scary = fish, hostile, scary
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

    def scan(self, dim, bx, by, bz, radius, step, levels, want):
        """Spots around (bx, by, bz) with something to play on: {water, ice, snow, trees, trunks: [(x, y, z)]} (only the wanted kinds)."""
        found = {"water": [], "ice": [], "snow": [], "trees": [], "trunks": [], "flowers": [], "grass": []}
        for dx in range(-radius, radius + 1, step):
            for dz in range(-radius, radius + 1, step):
                for dy in levels:
                    t = self.block(dim, bx + dx, by + dy, bz + dz)
                    if "water" in t and "lily" not in t and "water" in want:
                        found["water"].append((bx + dx + 0.5, by + dy, bz + dz + 0.5))
                    elif is_ice(t) and "ice" in want:
                        found["ice"].append((bx + dx + 0.5, by + dy + 1, bz + dz + 0.5))
                    elif bare(t) in ("snow", "snow_layer", "snow_block") and "snow" in want:
                        found["snow"].append((bx + dx + 0.5, by + dy + (0 if bare(t) == "snow_layer" else 1), bz + dz + 0.5))
                    elif is_tree(t) and "trees" in want:
                        trunk = bare(t).endswith(("_log", "_wood", "_stem")) or bare(t) in ("log", "log2")
                        found["trunks" if trunk else "trees"].append((bx + dx + 0.5, by + dy, bz + dz + 0.5))
                    elif "flowers" in want and is_flower(t):
                        found["flowers"].append((bx + dx + 0.5, by + dy, bz + dz + 0.5))
                    elif "grass" in want and bare(t) in GRASS_FLOOR:
                        found["grass"].append((bx + dx + 0.5, by + dy + 1, bz + dz + 0.5))      # on top of it
                    elif "grass" in want and bare(t) in GRASS_PLANT:
                        found["grass"].append((bx + dx + 0.5, by + dy, bz + dz + 0.5))
        return found

    @staticmethod
    def pick_spots(found, l, pick=None):
        """{toy: spot} from what a scan found: the closest spot of each kind (or pick(spots) when given)."""
        pick = pick or (lambda spots: min(spots, key=lambda s: (s[0] - l.x) ** 2 + (s[2] - l.z) ** 2))
        out = {}
        if len(found["water"]) >= 2:
            out["water"] = pick(found["water"])
        if found["ice"]:
            out["ice"] = pick(found["ice"])
        if found["snow"]:
            out["snow"] = pick(found["snow"])
        if len(found["trees"]) + len(found["trunks"]) >= 2:
            out["trees"] = pick(found["trunks"] or found["trees"])      # a trunk to run to, or else the leaves
        if found["flowers"]:
            out["flowers"] = pick(found["flowers"])
        if len(found["grass"]) >= 3:
            out["grass"] = pick(found["grass"])
        return out

    def toys(self, e):
        """What this pet could play with right now: {toy: target} for the toys it likes and can see."""
        a = e.actor
        dim = a.dimension
        l = a.location
        likes = LIKES.get(e.kind, {})
        out = {}
        if not self.loaded_around(dim, l.x, l.z, SENSE_R + 1):
            return out
        bx, by, bz = int(math.floor(l.x)), int(math.floor(l.y)), int(math.floor(l.z))
        want = [k for k in ("water", "ice", "snow", "trees", "flowers", "grass") if likes.get(k)]
        if want:
            out.update(self.pick_spots(self.scan(dim, bx, by, bz, SENSE_R, 2, (-1, 0, 1, 3, 5), want), l))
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

    def far_toys(self, e, now):
        """What a pet that lives at its home can walk to across its whole room: {toy: spot}, a different spot each time.
        The room is looked at once in a while (FAR_EVERY) and remembered; the fish are the ones seen at the last roster look."""
        a = e.actor
        dim = a.dimension
        l = a.location
        likes = LIKES.get(e.kind, {})
        home = e.fam["home"] if e.fam else None
        if home and home[0] == dim.name and self.at_home(e, l):
            cx, cy, cz = home[1], home[2], home[3]         # the room is looked at from its heart
        else:
            cx, cy, cz = l.x, l.y, l.z
        want = [k for k in ("water", "ice", "snow", "trees", "flowers", "grass") if likes.get(k)]
        if want and (e.far is None or e.far[1] != dim.name or now - e.far[0] >= FAR_EVERY):
            found = None
            if self.loaded_around(dim, cx, cz, FAR_R + 1):
                found = self.scan(dim, int(math.floor(cx)), int(math.floor(cy)), int(math.floor(cz)), FAR_R, FAR_STEP, (-2, -1, 0, 2), want)
            e.far = (now, dim.name, found)
        found = e.far[2] if e.far and want else None
        out = {}
        if found:
            far = {k: [s for s in v if math.hypot(s[0] - l.x, s[2] - l.z) > 2.5 and abs(s[1] - l.y) <= 8] for k, v in found.items()}
            out.update(self.pick_spots(far, l, pick=random.choice))
        if likes.get("fish"):
            fish = [f for f in self.fish.get(dim.name, []) if math.hypot(f[1] - l.x, f[3] - l.z) <= FAR_R + 4 and abs(f[2] - l.y) <= 8]
            if fish:
                out["fish"] = random.choice(fish)
        return {k: v for k, v in out.items() if likes.get(k)}

    def consider(self, e, now):
        """Maybe start a play session. True when one started."""
        if not e.valid():
            return False
        a = e.actor
        l = a.location
        e.next_play = now + random.uniform(*PLAY_EVERY) * self.pace(e)
        due, e.greet_due = e.greet_due, False
        if e.speed > 2.5 or (not bool(getattr(a, "is_on_ground", True)) and not self.in_water(a)):
            e.next_play = now + 4         # busy walking, swimming or jumping: ask again soon
            return False
        if self.threatened(e.kind, a.dimension.name, l):
            return False
        if self.in_spawn(a.dimension.name, l.x, l.z) or not self.awake(a):
            return False
        lives_here = self.stays_home(e.fam)
        if lives_here and self.drifted(e, l, a.dimension.name):
            self.start(e, self.go_home(e))
            return True
        if lives_here and e.lost and now - e.lost <= LOST_FRESH and now - e.back_at >= BACK_EVERY:
            spot = self.way_back(e, now)                 # it knows it is in the wrong sort of place: back to where it belongs
            if spot:
                self.start(e, self.back_to_habitat(e, spot))
                return True
        care = getattr(self.pets, "care", None)
        script = care.plan(e, now, lives_here) if care is not None else None
        if script is not None:                # a hungry pet goes to its bowl; at night it sleeps in its bed
            self.start(e, script, secs=PC.NAP_SECONDS + 30)
            return True
        if due and lives_here and now - self.greeted.get(e.fun_key, 0.0) >= GREET_COOLDOWN and self.owner_spot(e) is not None:
            self.greeted[e.fun_key] = now
            self.start(e, self.greet(e))
            return True
        toys = self.toys(e)
        near = set(toys)
        if lives_here:                       # a pet that lives at home explores its whole room, not only what is next to it
            for k, v in self.far_toys(e, now).items():
                toys.setdefault(k, v)
        likes = LIKES[e.kind]
        while toys:
            names = list(toys)
            pick = random.choices(names, weights=[likes[n] for n in names])[0]
            target = toys.pop(pick)
            if pick not in near:
                g = target[1:] if pick == "fish" else target
                key = (pick, int(g[0] // 10), int(g[2] // 10))
                if now < e.bad.get(key, 0.0):
                    continue                  # it found no way there a little while ago: not worth another search
                if not self.suits(e, g, now):
                    if len(e.bad) > 40:
                        e.bad.clear()
                    e.bad[key] = now + 240.0
                    continue                  # that is the wrong sort of place for it: it stays where it belongs
                if not self.can_reach(a.dimension, l, g, 1.8):
                    if len(e.bad) > 40:
                        e.bad.clear()
                    e.bad[key] = now + 180.0
                    continue                  # something is in the way: try something else
            play = {"water": self.play_water, "ice": self.play_ice, "snow": self.play_snow, "fish": self.play_fish,
                    "friend": self.play_friend, "trees": self.play_trees, "flowers": self.play_flowers, "grass": self.play_grass}[pick]
            self.start(e, play(e, target))
            return True
        return False

    # ---------- hello, tricks and moods (2.107) ----------
    def meet(self, e, owner, dim_name, l, now):
        """Notices the owner coming back to a pet that lives at home after a few minutes away: it will run over to say hello."""
        try:
            ol = owner.location
            dist = math.hypot(ol.x - l.x, ol.z - l.z)
            near = owner.dimension.name == dim_name and dist <= GREET_R and abs(ol.y - l.y) <= 10
        except Exception:
            near, dist = False, 0.0
        if not near:
            e.greet_due = False
            return
        if (dist >= GREET_MIN and now - e.owner_near >= GREET_AFTER and now - self.greeted.get(e.fun_key, 0.0) >= GREET_COOLDOWN
                and self.stays_home(e.fam) and not self.in_spawn(dim_name, l.x, l.z)):
            e.greet_due = True
        e.owner_near = now

    def together(self, owner, dim_name, l):
        """True when the owner is close to their pet and not AFK (that time counts towards its level)."""
        if owner is None:
            return False
        try:
            afk = getattr(self.plugin, "afk", None)
            if afk is not None and afk.is_afk(owner):
                return False
            ol = owner.location
            return (owner.dimension.name == dim_name and math.hypot(ol.x - l.x, ol.z - l.z) <= LV.TOGETHER_R
                    and abs(ol.y - l.y) <= 16)
        except Exception:
            return False

    def owner_player(self, e):
        for p in self.plugin.server.online_players:
            if str(p.xuid) == str(e.xuid):
                return p
        return None

    def owner_spot(self, e):
        """(x, y, z) where the owner stands now, or None when they are gone or in another dimension."""
        try:
            p = self.owner_player(e)
            if p is None or not e.valid() or p.dimension.name != e.actor.dimension.name:
                return None
            l = p.location
            return (l.x, l.y, l.z)
        except Exception:
            return None

    def greet(self, e):
        """The owner is back: run over, hop for joy and show some hearts."""
        got = yield from self.walk(e, lambda: self.owner_spot(e), 2.4, steps=70)
        if got and e.valid():
            for _ in range(2):
                if not e.valid():
                    return
                self.hop(e, 4)
                self.at(e.actor, "particle minecraft:heart_particle {x} {y} {z}", dy=1.0)
                yield 6
            self.say(e, "greet", f"§b{self.name(e)} §7ran over to say hello!", every=60)
        self.finish(e, "owner", got)

    def play_with(self, player, pid):
        """The owner plays with a pet (the Play button in /pet, /pet play <name>): it trots over and does a trick.
        Returns (what happened, seconds): "ok", "far", "busy", "sitting", "spawn" or "rest"."""
        e = next((x for x in self.roster.values() if x.pid == pid and x.valid()), None)
        if e is None:
            return "far", 0
        now = time.time()
        try:
            a, pl = e.actor, player.location
            l = a.location
            if a.dimension.name != player.dimension.name or math.hypot(pl.x - l.x, pl.z - l.z) > TRICK_R or abs(pl.y - l.y) > 12:
                return "far", 0
            if self.in_spawn(a.dimension.name, l.x, l.z):
                return "spawn", 0
        except Exception:
            return "far", 0
        if e.napping:
            e.napping = False                      # it wakes up (the nap ends at its next look)
            return "waking", 0
        if e.busy:
            return "busy", 0
        if now < e.trick_at:
            return "rest", int(e.trick_at - now) + 1
        if not self.awake(e.actor):
            return "sitting", 0
        e.trick_at = now + TRICK_COOLDOWN
        e.next_play = max(e.next_play, now + 10)
        self.start(e, self.trick(e))
        return "ok", 0

    def trick(self, e):
        """Trot over to the owner, spin all the way round, hop and show off."""
        got = yield from self.walk(e, lambda: self.owner_spot(e), 2.2, steps=70)
        if got and e.valid():
            a = e.actor
            flourish = FLOURISH.get(e.kind, "minecraft:villager_happy")
            for i in range(8):
                if not e.valid():
                    return
                l = a.location
                try:
                    a.teleport(self.loc(a.dimension, l.x, l.y, l.z, i * 45.0 - 180.0))
                except Exception:
                    break
                if i % 3 == 0:
                    self.at(a, f"particle {flourish} " + "{x} {y} {z}", dy=0.7)
                yield 2
            self.hop(e, 6)
            yield 5
            self.at(a, "particle minecraft:heart_particle {x} {y} {z}", dy=1.0)
            self.say(e, "trick", f"§b{self.name(e)} §7did a trick for you!", every=5)
        self.finish(e, "trick", got)

    def show_moods(self, now):
        """A pet that is doing well shows it: hearts when it is overjoyed, little sparkles when it is happy."""
        for e in list(self.roster.values()):
            if e.busy or now < e.next_mood or not e.valid():
                continue
            e.next_mood = now + random.uniform(*MOOD_EVERY)
            fun = self.fun_of(e.fun_key)
            if self.clean_of(e.fun_key) < PC.DIRTY:          # a dirty pet has a little dust on it
                self.at(e.actor, "particle minecraft:basic_smoke_particle {x} {y} {z}", dy=0.5)
            elif self.fed_of(e.fun_key) < PC.HUNGRY and random.random() < 0.5:
                self.say(e, "hungry", f"§6{self.name(e)} §7looks hungry. §8Feed it Pet Food, or fill a Food Bowl near it.", every=900)
            elif fun >= 80:
                self.at(e.actor, "particle minecraft:heart_particle {x} {y} {z}", dy=1.0)
            elif fun >= 55 and random.random() < 0.5:
                self.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.8)

    def drifted(self, e, l, dim_name):
        """True when a pet that lives at its home has wandered too far from it (and should walk back)."""
        home = e.fam["home"] if e.fam else None
        if not home or home[0] != dim_name or time.time() - e.homing_at < 120.0:
            return False
        d = math.hypot(l.x - home[1], l.z - home[3])
        return HOME_R + DRIFT < d <= 80 and not self.in_spawn(dim_name, home[1], home[3])

    def go_home(self, e):
        """Walks back to the home it drifted away from (and, if something blocks the way, goes there)."""
        e.homing_at = time.time()
        home = e.fam["home"]
        got = yield from self.walk(e, lambda: (home[1], home[2], home[3]), 3.0)
        if not got and e.valid():
            a = e.actor
            l = a.location
            if math.hypot(l.x - home[1], l.z - home[3]) > 6:        # it could not walk there: it goes
                dim = a.dimension
                if self.loaded_around(dim, home[1], home[3], 3):
                    try:
                        a.teleport(self.loc(dim, home[1], home[2], home[3]))
                        e.last = (home[1], home[3], time.time())
                    except Exception:
                        pass
                    self.say(e, "homing", f"§b{self.name(e)} §7wandered off and went back home.", every=600)
        self.finish(e, "home", False)

    def start(self, e, script, secs=25):
        """Runs a play script: a generator that yields the ticks to wait before its next move."""
        e.busy, e.busy_until = True, time.time() + secs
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

    def route(self, dim, l, g, reach):
        """A way to walk from l to within reach of g around walls and fences: cell centres [(x, y, z)] (the start left out), or
        None when there is none (or it is too far to be worth working out). A plain search over the blocks, cell by cell."""
        import heapq
        sx, sy, sz = int(math.floor(l.x)), int(math.floor(l.y + 0.01)), int(math.floor(l.z))
        cache = {}

        def cell(x, y, z):
            k = (x, y, z)
            v = cache.get(k)
            if v is None:
                v = cache[k] = classify(self.block(dim, x, y, z))
            return v

        def level(x, z, y):
            """The height a pet can stand at in column (x, z) when it comes from height y (level, a step up or a step or two down)."""
            for dy in (0, 1, -1, -2):
                yy = y + dy
                here, above = cell(x, yy, z), cell(x, yy + 1, z)
                if (here == "A" and above == "A" and cell(x, yy - 1, z) == "S") or (here == "W" and above in ("W", "A")):
                    return yy
            return None

        def done(x, z):
            return math.hypot(x + 0.5 - g[0], z + 0.5 - g[2]) <= reach

        def h(x, z):
            return math.hypot(x + 0.5 - g[0], z + 0.5 - g[2])
        start = (sx, sy, sz)
        best, parent = {start: 0.0}, {start: None}
        heap = [(h(sx, sz), 0.0, start)]
        seen = 0
        while heap:
            _, cost, cur = heapq.heappop(heap)
            if cost > best.get(cur, 1e9):
                continue
            x, y, z = cur
            if done(x, z) and abs(y - g[1]) <= 4:
                out = []
                while cur is not None and cur != start:
                    cx, cy, cz = cur
                    out.append((cx + 0.5, cy + (0.1 if cell(cx, cy, cz) == "W" else 0.0), cz + 0.5))
                    cur = parent[cur]
                return out[::-1]
            seen += 1
            if seen > PATH_NODES:
                return None
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                nx, nz = x + dx, z + dz
                if self.in_spawn(dim.name, nx + 0.5, nz + 0.5):
                    continue
                ny = level(nx, nz, y)
                if ny is None:
                    continue
                if dx and dz and (level(x + dx, z, y) is None or level(x, z + dz, y) is None):
                    continue                              # no cutting the corner of a wall
                step = (1.414 if dx and dz else 1.0) + (0.5 if ny != y else 0.0)
                node = (nx, ny, nz)
                if cost + step < best.get(node, 1e9):
                    best[node] = cost + step
                    parent[node] = cur
                    heapq.heappush(heap, (cost + step + h(nx, nz), cost + step, node))
        return None

    def can_reach(self, dim, l, g, reach):
        """True when a pet standing at l can walk to within reach of g (it only looks, nothing moves)."""
        if math.hypot(g[0] - l.x, g[2] - l.z) <= reach:
            return True
        return self.route(dim, l, g, reach) is not None

    def walk(self, e, goal, reach, steps=None):
        """Walks (or swims) toward goal() in small steps, straight on while that works and around walls and fences when it
        doesn't. Yields tick delays; the result is True when it got there. A long way gets more steps (steps=None: the
        distance decides)."""
        route, ri, replans = None, 0, 0
        n, i = steps, 0
        while n is None or i < n:
            i += 1
            if not e.valid():
                return False
            g = goal()
            if g is None:
                return False
            a = e.actor
            l = a.location
            dx, dz = g[0] - l.x, g[2] - l.z
            dist = math.hypot(dx, dz)
            if n is None:
                n = min(130, int(dist / STEP * 1.6) + 18)
            if dist <= reach:
                return True
            pos = None
            if route is None:
                pos = self.next_pos(a.dimension, l.x + dx / dist * STEP, l.y, l.z + dz / dist * STEP, want_y=g[1])
                if pos is not None and self.in_spawn(a.dimension.name, pos[0], pos[2]):
                    return False
                if pos is None:                              # something is in the way: find a way around it
                    replans += 1
                    if replans > 3:
                        return False
                    route, ri = self.route(a.dimension, l, g, reach), 0
                    if route is None:
                        return False
            if pos is None:
                while ri < len(route) and math.hypot(route[ri][0] - l.x, route[ri][2] - l.z) < 0.45:
                    ri += 1
                if ri >= len(route):
                    route = None                             # it has followed the whole way: straight on from here
                    continue
                wx, wy, wz = route[ri]
                d = math.hypot(wx - l.x, wz - l.z)
                pos = self.next_pos(a.dimension, l.x + (wx - l.x) / d * min(STEP, d), l.y, l.z + (wz - l.z) / d * min(STEP, d), want_y=wy)
                if pos is None or self.in_spawn(a.dimension.name, pos[0], pos[2]):
                    route = None                             # the way has changed: look again
                    continue
            try:
                a.teleport(self.loc(a.dimension, pos[0], pos[1], pos[2], math.degrees(math.atan2(-(pos[0] - l.x), pos[2] - l.z))))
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
        if reached and toy == "water":
            self.add_clean(e, PC.SPLASH_CLEAN)     # a dip in the water
        if reached:
            now = time.time()
            if toy == "trick":
                if now - self.trick_xp.get(e.fun_key, 0.0) >= LV.TRICK_XP_EVERY:
                    self.trick_xp[e.fun_key] = now
                    self.add_xp(e, LV.XP_TRICK)
            else:
                self.add_xp(e, LV.XP_GREET if toy == "owner" else LV.XP_PLAY)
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
        got = yield from self.walk(e, goal, 1.3)
        if got and e.valid():
            for _ in range(2):
                self.at(e.actor, "particle minecraft:water_splash_particle {x} {y} {z}", dy=0.5)
                self.at(e.actor, "particle minecraft:basic_bubble_particle {x} {y} {z}", dy=0.6)
                self.hop(e, 4)
                yield 7
        self.finish(e, "fish", got)

    def play_friend(self, e, other):
        got = yield from self.walk(e, lambda: (other.actor.location.x, other.actor.location.y, other.actor.location.z) if other.valid() else None,
                                   1.8)
        if got and e.valid():
            for _ in range(2):
                self.hop(e)
                if other.valid():
                    self.hop(other)
                self.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.8)
                self.at(e.actor, "playsound " + HOP_SOUND.get(e.kind, "mob.slime.jump") + " @a[x={x},y={y},z={z},r=16] {x} {y} {z} 0.5 1.4", dy=0.3)
                yield 9
            if other.valid():
                self.add_fun(other, GAIN["friend"])
                other.next_play = max(other.next_play, time.time() + random.uniform(*PLAY_EVERY))
        self.finish(e, "friend", got)

    def play_snow(self, e, spot):
        got = yield from self.walk(e, lambda: spot, 1.5)
        if got:
            for _ in range(2):
                if not e.valid():
                    return
                self.hop(e)
                self.at(e.actor, "particle minecraft:snowball_poof_particle {x} {y} {z}", dy=0.4)
                yield 8
        self.finish(e, "snow", got)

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

    def play_flowers(self, e, spot):
        """A bunny trots to a flower, hops around it and sniffs it (a little shower of petals)."""
        got = yield from self.walk(e, lambda: spot, 1.2)
        if got:
            flourish = FLOURISH.get(e.kind, "minecraft:villager_happy")
            for _ in range(2):
                if not e.valid():
                    return
                self.hop(e, 4)
                self.at(e.actor, f"particle {flourish} " + "{x} {y} {z}", dy=0.6)
                yield 8
        self.finish(e, "flowers", got)

    def play_grass(self, e, spot):
        """A bunny nibbles on a patch of short grass: a couple of little hops."""
        got = yield from self.walk(e, lambda: spot, 1.5)
        if got:
            for _ in range(2):
                if not e.valid():
                    return
                self.hop(e, 3)
                self.at(e.actor, "particle minecraft:villager_happy {x} {y} {z}", dy=0.5)
                yield 8
        self.finish(e, "grass", got)
