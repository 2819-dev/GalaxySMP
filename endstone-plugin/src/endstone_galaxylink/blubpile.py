"""Blub piles (2.95): now and then, wild Blubs lazing about close together in the Sift climb on top of each other
into a little pile: usually 2 or 3, now and then 4, and a tower of 5 is a rare sight. Each one faces its own way
and leans a little (the add-on turns them; the ones underneath look squished).

About one pile every 15 minutes while someone is in the Sift (only grown-up, untamed, resting Blubs). Hit or bump
the pile and they squeak and tumble off in all directions; they also climb down by themselves after a few minutes.

Crash-safe: a pile only remembers numbers (its id, how many Blubs, where the bottom one stands, when it ends), never the
Blub objects themselves. A Blub object kept for minutes can turn stale (its chunk unloaded, it died) and touching it
can crash the whole server. Everything the pile does to its Blubs is done by commands that find them by tag; the Blub
objects are only used inside the call that handed them to us fresh (tick / on_damage).
"""
import math
import random
import time

EVERY = (600, 1200)       # a new pile 10 to 20 minutes after the last one (about every 15), while someone's in the Sift
RETRY = 30                # no Blubs to pile up right now: look again in 30 seconds
SIZES = [(2, 46), (3, 32), (4, 16), (5, 6)]   # how big a pile is (weights): 5 is rare
NEAR = 7                  # Blubs this close to each other can pile up
SEEN = 40                 # ...near a player in the Sift
LASTS = (150, 300)        # they climb down by themselves after 2.5 to 5 minutes
BUMP = 1.4                # a player this close bumps the pile over
TAG = "gsmp_pile"         # on every Blub in a pile (plus gsmp_pile_<pile>_<place>, 0 = the bottom)
OWNER_TAG = "gsmp_owner_" # tamed pets carry this (see penguins.py)


def weighted_size(most):
    sizes = [(n, w) for n, w in SIZES if n <= most]
    total = sum(w for _, w in sizes)
    r = random.uniform(0, total)
    for n, w in sizes:
        r -= w
        if r <= 0:
            return n
    return sizes[-1][0]


class BlubPiles:
    def __init__(self, plugin, cmd):
        self.plugin = plugin
        self.cmd = cmd            # runs a command quietly (the Sift's)
        self.piles = {}           # pile id -> {"n": Blubs, "until": time, "made": time, "x"/"y"/"z": the bottom Blub's spot}
        self.next_at = time.time() + random.uniform(*EVERY) / 2
        # pile ids never repeat, not even after a restart (a Blub left over from before a restart can't be mistaken
        # for a member of a new pile)
        self._id = int(time.time())

    @staticmethod
    def tags(actor):
        try:
            return list(actor.scoreboard_tags)
        except Exception:
            return []

    def wild(self, actor):
        t = self.tags(actor)
        return not any(x.startswith(OWNER_TAG) or x.startswith(TAG) for x in t)

    # ---------- every 5 seconds (from the Sift, while players are in it) ----------
    def tick(self, here, mobs):
        """mobs: the Sift's mobs, fresh from this very tick. Used right here and then forgotten."""
        now = time.time()
        self.check(mobs, now)
        if now < self.next_at or not here:
            return
        group = self.find(here, mobs)
        if not group:
            self.next_at = now + RETRY
            return
        self.make(group)
        self.next_at = now + random.uniform(*EVERY)

    def check(self, mobs, now):
        """Looks at the Blubs that are loaded right now (fresh objects): a Blub tagged for a pile that isn't running
        (left over from before a restart, or whose pile ended while its chunk was unloaded) climbs down; and a running
        pile that lost a member, or has a member somebody tamed, climbs down too."""
        seen = {}      # pile id -> how many of its Blubs are loaded and fine
        broken = set() # piles with a tamed (or dead) member
        stale = []     # (Blub, its pile tags) for Blubs of a pile that isn't running
        for a in mobs:
            try:
                if str(a.type) != "galaxysmp:blub":
                    continue
                tags = self.tags(a)
                mine = [t for t in tags if t.startswith(TAG)]
                if not mine:
                    continue
                pid = self.pile_of(a, tags)
                if pid is None or pid not in self.piles:
                    stale.append((a, mine))
                    continue
                if any(x.startswith(OWNER_TAG) for x in tags) or not self.valid(a):
                    broken.add(pid)
                else:
                    seen[pid] = seen.get(pid, 0) + 1
            except Exception:
                continue
        for a, mine in stale:
            for t in mine:
                if t.startswith(TAG + "_") and t.count("_") == 3:   # gsmp_pile_<pile>_<place>
                    self.cmd(f"ride @e[tag={t}] stop_riding")
                    self.cmd(f"event entity @e[tag={t}] galaxysmp:pile_off")
                    self.cmd(f"effect @e[tag={t}] slowness 0")
            try:
                for t in mine:
                    a.remove_scoreboard_tag(t)   # a is fresh (from this tick)
            except Exception:
                pass
        for pid, pile in list(self.piles.items()):
            if pid in broken or (now - pile["made"] > 3 and seen.get(pid, 0) < pile["n"]):
                self.release(pid, tumble=False)   # one left, was tamed or went away: the rest climb down

    def find(self, here, mobs):
        """Grown-up wild Blubs resting close together near a player: the group for a pile (or None)."""
        blubs = []
        for a in mobs:
            try:
                if str(a.type) != "galaxysmp:blub" or not a.is_valid or not self.wild(a):
                    continue
                l, v = a.location, a.velocity
                if math.hypot(v.x, v.z) > 0.06 or not a.is_on_ground:
                    continue   # resting Blubs only
                if not any((p.location.x - l.x) ** 2 + (p.location.z - l.z) ** 2 < SEEN * SEEN for p in here):
                    continue
                blubs.append(a)
            except Exception:
                continue
        if len(blubs) < 2:
            return None
        # babies don't pile up (the add-on marks them; the game's own selector checks it)
        for a in blubs:
            a.add_scoreboard_tag("gsmp_pile_c")
        checked = self.cmd("tag @e[tag=gsmp_pile_c,has_property={galaxysmp:small=false}] add gsmp_pile_a")
        grown = [a for a in blubs if "gsmp_pile_a" in self.tags(a)] if checked is not False else []
        for a in blubs:
            for t in ("gsmp_pile_c", "gsmp_pile_a"):
                try:
                    a.remove_scoreboard_tag(t)
                except Exception:
                    pass
        best = []
        for a in grown:
            near = [b for b in grown if (b.location.x - a.location.x) ** 2 + (b.location.z - a.location.z) ** 2 <= NEAR * NEAR
                    and abs(b.location.y - a.location.y) < 2.5]
            if len(near) > len(best):
                best = sorted(near, key=lambda b: (b.location.x - a.location.x) ** 2 + (b.location.z - a.location.z) ** 2)
        if len(best) < 2:
            return None
        return best[:weighted_size(min(5, len(best)))]

    def make(self, group):
        """They climb up one at a time: each one rides the one below it. group: fresh Blubs from this same tick."""
        self._id += 1
        pid = self._id
        for i, a in enumerate(group):
            a.add_scoreboard_tag(TAG)
            a.add_scoreboard_tag(f"{TAG}_{pid}_{i}")
            self.cmd(f"event entity @e[tag={TAG}_{pid}_{i}] galaxysmp:pile_on")
        self.cmd(f"effect @e[tag={TAG}_{pid}_0] slowness {LASTS[1] + 30} 255 true")   # the bottom one stays put
        for i in range(1, len(group)):
            self.cmd(f"ride @e[tag={TAG}_{pid}_{i}] start_riding @e[tag={TAG}_{pid}_{i - 1},c=1] teleport_rider")
        b = group[0].location
        self.cmd(f"playsound random.pop @a[x={b.x:.1f},y={b.y:.1f},z={b.z:.1f},r=16] {b.x:.1f} {b.y:.1f} {b.z:.1f} 0.5 1.6")
        now = time.time()
        self.piles[pid] = {"n": len(group), "made": now, "until": now + random.uniform(*LASTS), "x": b.x, "y": b.y, "z": b.z}
        self.plugin.logger.info(f"The Sift: {len(group)} Blubs piled up")

    # ---------- every half second while there's a pile ----------
    def fast_tick(self):
        if not self.piles:
            return
        now = time.time()
        players = list(self.plugin.server.online_players)
        for pid, pile in list(self.piles.items()):
            if now >= pile["until"]:
                self.release(pid, tumble=False)
                continue
            # the bottom Blub stays put (slowness 255), so the spot saved when the pile was made is still where it is
            for p in players:
                try:
                    l = p.location
                    if "over" in str(p.dimension.name).lower() and (l.x - pile["x"]) ** 2 + (l.z - pile["z"]) ** 2 < BUMP * BUMP and abs(l.y - pile["y"]) < 3:
                        self.release(pid, tumble=True)
                        break
                except Exception:
                    continue

    @staticmethod
    def valid(a):
        try:
            return bool(a.is_valid) and not a.is_dead
        except Exception:
            return False

    def pile_of(self, actor, tags=None):
        for t in (self.tags(actor) if tags is None else tags):
            if t.startswith(TAG + "_"):
                try:
                    return int(t.split("_")[2])
                except Exception:
                    return None
        return None

    def on_damage(self, event):
        """Hitting a Blub in a pile knocks the pile over (the hit itself is normal)."""
        try:
            if str(event.actor.type) != "galaxysmp:blub":
                return False
            pid = self.pile_of(event.actor)
        except Exception:
            return False
        if pid in self.piles:
            # not inside the hit itself: the Blubs are teleported and tagged by commands, so that happens a tick later
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.release(pid, tumble=True), delay=1)
        return False

    def release(self, pid, tumble=True):
        """Down they come: bumped, they tumble off in all directions with a squeak; otherwise they climb down.
        Only commands that find the Blubs by their tags (a Blub that's no longer loaded is simply not found; it climbs
        down when it's loaded again, see check())."""
        pile = self.piles.pop(pid, None)
        if pile is None:
            return
        n = pile["n"]
        for i in reversed(range(1, n)):
            self.cmd(f"ride @e[tag={TAG}_{pid}_{i}] stop_riding")
        for i in range(n):
            sel = f"@e[tag={TAG}_{pid}_{i}]"
            self.cmd(f"event entity {sel} galaxysmp:pile_off")
            if i:
                ang = random.uniform(0, math.tau)
                dist = random.uniform(1.0, 2.2) if tumble else 0.9
                self.cmd(f"execute as {sel} at @s run tp @s ~{math.cos(ang) * dist:.2f} ~{0.4 if tumble else 0.0} ~{math.sin(ang) * dist:.2f}")
        self.cmd(f"effect @e[tag={TAG}_{pid}_0] slowness 0")
        b = pile
        where = f"{b['x']:.1f} {b['y']:.1f} {b['z']:.1f}"
        if tumble:
            self.cmd(f"playsound mob.rabbit.hurt @a[x={b['x']:.1f},y={b['y']:.1f},z={b['z']:.1f},r=16] {where} 0.6 1.8")
            self.cmd(f"particle minecraft:villager_happy {b['x']:.1f} {b['y'] + 1.5:.1f} {b['z']:.1f}")
        for i in range(n):
            self.cmd(f"tag @e[tag={TAG}_{pid}_{i}] remove {TAG}")
            self.cmd(f"tag @e[tag={TAG}_{pid}_{i}] remove {TAG}_{pid}_{i}")

    def stopping(self):
        """The server is shutting down: every pile climbs down (so none is left stuck after a restart). Commands only."""
        for pid in list(self.piles):
            self.release(pid, tumble=False)
