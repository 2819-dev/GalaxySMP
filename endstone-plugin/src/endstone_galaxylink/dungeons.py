"""Co-op dungeons. Up to 4 friends (a party from the Main Menu > Social, or just you) fight through a private dungeon:
a hall, three rooms of monsters (the third has a mini-boss), a boss room and a treasure room. Every room's gate opens
when the monsters are beaten. Three difficulties. The fastest clears go on the website (Leaderboards).

* Each run gets its own dungeon in the End's empty void, built from a few fill commands (about 50, a few per tick) and
  taken down again when it ends, so nothing stays behind. There are 3 dungeon slots at once; the PvP arenas live elsewhere.
* Everybody has 3 lives. When a hit would knock you out you come back at the start of the current room. Out of lives
  means out of the run. If everyone is out (or 25 minutes pass) the run is lost; nothing is lost but time.
* Players keep their own gear. Players can't hurt each other inside, and the dungeon's blocks can't be broken or placed.
"""
import datetime
import math
import random
import time

from endstone.form import ActionForm

from endstone_galaxylink import money
from endstone_galaxylink import ui
from endstone_galaxylink.pvp_arenas import fill

DIM = "TheEnd"
WHERE = "the_end"
Y = 100                              # the dungeon floor
ZONE = (210, -612, 350, -372)        # x1, z1, x2, z2: all the dungeon slots (the PvP zone starts at z = -40)
SLOT_X, SLOT_Z0, SLOT_STEP, SLOTS = 214, -608, 26, 3   # 3 at a time (Bedrock allows about 10 ticking areas in all)
L, W, H = 128, 23, 10                # length (x), width (z), height of one dungeon
GATES = [14, 37, 60, 83, 116]        # x of the walls: hall|A, A|B, B|C(mini-boss), C|boss, boss|treasure
ROOMS = [(15, 36), (38, 59), (61, 82), (84, 115)]
HALL = (1, 13)
GATE_Z = (9, 13)                     # the 5 blocks wide opening
GATE_Y = (1, 4)
MAX_SECONDS = 25 * 60
COUNTDOWN = 10
START_LIVES = 3
CLEANUP_AFTER_WIN = 45
PARTY_SCALE = [1.0, 1.4, 1.8, 2.2]   # more fighters, more monsters
HP_MULT = {"easy": 1.0, "normal": 1.3, "hard": 1.8}
BOSS_HP = {"easy": 160, "normal": 260, "hard": 420}
DIFFS = {
    "easy": {"name": "Easy", "color": "§a", "blurb": "Friendly practice. Good for a first visit."},
    "normal": {"name": "Normal", "color": "§e", "blurb": "A real fight. Bring armor and a good weapon."},
    "hard": {"name": "Hard", "color": "§c", "blurb": "For veterans. Tough monsters and a tougher boss."},
}
# Loot per clear (cents, keys). After DAILY_FULL rewarded clears in a day the rest of the day pays half money and no keys.
REWARD = {"easy": (3000, {"common": 1}), "normal": (7500, {"common": 1, "rare": 1}), "hard": (15000, {"rare": 1, "galaxy": 1})}
DAILY_FULL = 3

MOBS = {"zombie": "minecraft:zombie", "skeleton": "minecraft:skeleton", "spider": "minecraft:spider", "husk": "minecraft:husk",
        "stray": "minecraft:stray", "vindicator": "minecraft:vindicator", "witch": "minecraft:witch"}
WAVES = {   # room index -> difficulty -> waves (mob: count)
    0: {"easy": [{"zombie": 3, "skeleton": 2}],
        "normal": [{"zombie": 4, "skeleton": 3}, {"spider": 3, "zombie": 3}],
        "hard": [{"zombie": 5, "skeleton": 4}, {"spider": 4, "husk": 3}, {"skeleton": 5, "zombie": 4}]},
    1: {"easy": [{"skeleton": 3, "spider": 2}],
        "normal": [{"husk": 4, "skeleton": 3}, {"stray": 4, "spider": 3}],
        "hard": [{"husk": 5, "stray": 4}, {"skeleton": 5, "spider": 4, "zombie": 3}, {"stray": 5, "husk": 5}]},
    2: {"easy": [{"vindicator": 1, "zombie": 3}],
        "normal": [{"husk": 3, "skeleton": 3}, {"vindicator": 1, "stray": 3}],
        "hard": [{"husk": 4, "skeleton": 4}, {"vindicator": 2, "witch": 1, "stray": 3}]},
}
BOSS_NAME = "§c§lThe Hollow King"
STONE = "minecraft:deepslate_bricks"
TILES = "minecraft:deepslate_tiles"
PATH = "minecraft:polished_deepslate"
PILLAR = "minecraft:polished_blackstone_bricks"
LIGHT = "minecraft:sea_lantern"
BARS = "minecraft:iron_bars"


def today():
    return datetime.date.today().isoformat()


# ---------- the building (pure: just commands) ----------
def slot_origin(slot):
    return SLOT_X, SLOT_Z0 + slot * SLOT_STEP


def in_zone(x, z):
    return ZONE[0] <= x <= ZONE[2] and ZONE[1] <= z <= ZONE[3]


def gate_commands(ox, oz, i, block):
    gx = GATES[i]
    return fill(ox + gx, Y + GATE_Y[0], oz + GATE_Z[0], ox + gx, Y + GATE_Y[1], oz + GATE_Z[1], block)


def open_gate(ox, oz, i):
    return gate_commands(ox, oz, i, "minecraft:air")


def build_commands(ox, oz):
    """Everything for one dungeon: shell, rooms, gates, lights, pillars."""
    F = lambda x1, y1, z1, x2, y2, z2, b: fill(ox + x1, Y + y1, oz + z1, ox + x2, Y + y2, oz + z2, b)
    out = []
    out += F(0, 0, 0, L - 1, H - 1, W - 1, STONE)                 # solid shell
    out += F(1, 1, 1, L - 2, H - 2, W - 2, "minecraft:air")      # hollow it
    out += F(1, 0, 1, L - 2, 0, W - 2, TILES)                     # floor
    out += F(1, 0, 9, L - 2, 0, 13, PATH)                         # a path down the middle
    for x in range(6, L - 2, 10):                                 # light bars in the ceiling
        out += F(x, H - 2, 2, x, H - 2, W - 3, LIGHT)
    for gx in GATES:                                              # the walls between rooms, then the iron gates
        out += F(gx, 1, 1, gx, H - 2, W - 2, STONE)
    for i in range(len(GATES)):
        out += gate_commands(ox, oz, i, BARS)
    for x1, x2 in ROOMS + [(117, 126)]:                           # pillars in the corners of every room
        for x in (x1 + 3, x2 - 3):
            for z in (4, W - 5):
                out += F(x, 1, z, x, H - 2, z, PILLAR)
    # boss room: a darker floor with a ring of lights, treasure room: a golden floor and a glowing altar
    out += F(86, 0, 4, 113, 0, W - 5, "minecraft:polished_blackstone")
    out += F(120, 0, 8, 124, 0, 14, "minecraft:gold_block")
    out += F(122, 1, 11, 122, 1, 11, "minecraft:sea_lantern")
    return out


def clear_commands(ox, oz):
    """Takes the dungeon down again (two halves, so no command is too big)."""
    return (fill(ox, Y, oz, ox + 63, Y + H - 1, oz + W - 1, "minecraft:air")
            + fill(ox + 64, Y, oz, ox + L - 1, Y + H - 1, oz + W - 1, "minecraft:air"))


def monster_commands(ox, oz):
    """Every dungeon monster still in this dungeon (a safety net: the plugin also removes the ones it knows about)."""
    return [f"kill @e[tag=gx_dungeon_mob,x={ox},y={Y},z={oz},dx={L},dy={H},dz={W}]"]


def sweep_commands(ox, oz):
    box = f"x={ox},y={Y},z={oz},dx={L},dy={H},dz={W}"
    return [f"kill @e[type=item,{box}]", f"kill @e[type=xp_orb,{box}]"]


def reward_for(diff, runs_today):
    cents, keys = REWARD[diff]
    if runs_today >= DAILY_FULL:
        return cents // 2, {}
    return cents, dict(keys)


def wave_counts(room, diff, wave, party):
    scale = PARTY_SCALE[max(0, min(3, party - 1))]
    return {m: max(1, int(round(n * scale))) for m, n in WAVES[room][diff][wave].items()}


class Dungeons:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.runs = {}            # run id -> run
        self.by_uid = {}          # uuid -> run id
        self.slots = {}           # slot -> run id
        self._next = 1
        self._n = 0
        self._swept = False
        self._live = None         # {actor id: actor} for the End, made fresh at the start of a tick and dropped at its end

    # ---------- small helpers ----------
    def cmd(self, text):
        try:
            from endstone_galaxylink.safety import run_cmd
            run_cmd(self.plugin, f"execute in {WHERE} run {text}", quiet=True)
        except Exception:
            pass

    def dim(self):
        return self.plugin.server.level.get_dimension(DIM)

    def loc(self, x, y, z, yaw=0.0):
        from endstone.level import Location
        return Location(self.dim(), float(x), float(y), float(z), 0.0, float(yaw))

    def voice(self):
        v = getattr(self.plugin, "_voice", None)
        return v if v is not None and getattr(v, "ws", None) else None

    def online(self, uid):
        return next((p for p in self.plugin.server.online_players if str(p.unique_id) == uid), None)

    @staticmethod
    def tip(p, text):
        try:
            p.send_tip(text)
        except Exception:
            pass

    @staticmethod
    def title(p, big, small="", stay=40):
        try:
            p.send_title(big, small, 5, stay, 10)
        except Exception:
            pass

    @staticmethod
    def sound(p, name, vol=0.8, pitch=1.0):
        try:
            p.play_sound(p.location, name, vol, pitch)
        except Exception:
            pass

    @staticmethod
    def alive(actor):
        try:
            return actor is not None and actor.is_valid and not actor.is_dead
        except Exception:
            return False

    @staticmethod
    def actor_id(actor):
        return getattr(actor, "id", None) if getattr(actor, "id", None) is not None else getattr(actor, "runtime_id", None)

    def scan(self):
        """{id: actor} for everything in the End right now, or None if it couldn't be read. Only good until the end of
        this tick: a mob that dies or despawns takes its native object with it, and using the old one can crash the server.
        So a run remembers its monsters by id only and asks again every half second."""
        try:
            return {self.actor_id(a): a for a in self.dim().actors}
        except Exception:
            return None

    def live(self):
        return self._live if self._live is not None else self.scan()

    def track(self, run, mob):
        """Remembers a monster that was just spawned (by id; the object itself is only used in this tick)."""
        run["mobs"].append(mob)
        run["mob_ids"].append(self.actor_id(mob))
        run.setdefault("born", {})[self.actor_id(mob)] = time.time()

    def refresh(self, run, live):
        """run["mobs"] and run["boss"] are rebuilt from the ids every half second: the monsters that are still there."""
        if run["boss_id"] is None and run["boss"] is not None:   # a boss that was put in by hand
            run["boss_id"] = self.actor_id(run["boss"])
        mobs, keep = [], []
        for i in run["mob_ids"]:
            m = live.get(i)
            if self.alive(m):
                mobs.append(m)
                keep.append(i)
            elif m is None and time.time() - run.get("born", {}).get(i, 0) < 3:
                keep.append(i)   # only just spawned and not in the list yet: still counts as there
        run["mobs"], run["mob_ids"] = mobs, keep
        boss = live.get(run["boss_id"]) if run["boss_id"] is not None else None
        run["boss"] = boss if self.alive(boss) else None
        if boss is not None:
            run["boss_seen"] = True

    def run_of(self, player):
        rid = self.by_uid.get(str(player.unique_id))
        return self.runs.get(rid) if rid is not None else None

    def playing(self, player):
        r = self.run_of(player)
        return r is not None and not r["players"][str(player.unique_id)]["out"]

    def say(self, run, text):
        for uid, st in run["players"].items():
            p = self.online(uid)
            if p is not None and not st["out"]:
                p.send_message(text)

    def each(self, run):
        for uid, st in run["players"].items():
            p = self.online(uid)
            if p is not None and not st["out"]:
                yield uid, st, p

    # ---------- starting ----------
    def menu(self, player):
        if self.playing(player):
            return self.leave_menu(player)
        uid = str(player.unique_id)
        party = self.plugin.social.party_of(uid) if getattr(self.plugin, "social", None) else []
        who = f"Your party of {len(party)}" if len(party) > 1 else "Just you"
        form = ActionForm(title=ui.title("Co-op Dungeons", "play"),
                          content=f"§7Fight through a private dungeon: three rooms, a mini-boss and a boss. {who} will go together "
                                  "(make a party in §e/menu §7> Social to bring friends, up to 4).\n\n§7Everyone gets 3 lives. Loot for every clear!")
        for key, d in DIFFS.items():
            form.add_button(f"{d['color']}§l{d['name']}§r\n§7{d['blurb']}", on_click=lambda p, k=key: self.start(p, k))
        ui.close(form)
        player.send_form(form)

    def leave_menu(self, player):
        form = ActionForm(title=ui.title("Dungeon", "play"), content="§7You're in a dungeon. Leave it?")
        form.add_button("§c§lLeave the dungeon", on_click=self.leave)
        ui.close(form, "Stay")
        player.send_form(form)

    def refuse(self, player, text):
        player.send_message(f"§c{text}")

    def start(self, leader, diff):
        if diff not in DIFFS:
            return
        uid = str(leader.unique_id)
        if self.run_of(leader) is not None:
            return self.refuse(leader, "You're already in a dungeon. /dungeon leave goes back.")
        party = (self.plugin.social.party_of(uid) if getattr(self.plugin, "social", None) else []) or [uid]
        if party[0] != uid:
            return self.refuse(leader, "Only the party leader can start a dungeon.")
        members = []
        for m in party[:4]:
            p = self.online(m)
            if p is None:
                continue
            if m in self.by_uid:
                return self.refuse(leader, f"{p.name} is already in a dungeon.")
            if self.busy_elsewhere(p):
                return self.refuse(leader, f"{p.name} is in another game. Finish it first.")
            members.append(p)
        slot = next((s for s in range(SLOTS) if s not in self.slots), None)
        if slot is None:
            return self.refuse(leader, "All the dungeons are busy right now. Try again in a few minutes.")
        rid = self._next
        self._next += 1
        ox, oz = slot_origin(slot)
        run = {"id": rid, "slot": slot, "diff": diff, "ox": ox, "oz": oz, "state": "building", "created": time.time(), "started": None,
               "queue": list(reversed(build_commands(ox, oz))), "wait": 0, "room": 0, "triggered": False, "wave": 0, "mobs": [],
               "boss": None, "bar": None, "phase": 0, "countdown_end": 0.0, "ends": 0.0, "party": len(members), "next_wave_at": 0.0,
               "checkpoint": (ox + 4, Y + 1, oz + 11), "players": {}, "loaded_wait": 0, "sweep_at": 0.0, "won": False,
               "mob_ids": [], "boss_id": None}
        for p in members:
            l = p.location   # where to send them back: plain numbers, not the Location object (it can be long gone by then)
            back = {"dim": p.dimension.name, "x": l.x, "y": l.y, "z": l.z, "yaw": getattr(l, "yaw", 0.0), "pitch": getattr(l, "pitch", 0.0)}
            run["players"][str(p.unique_id)] = {"xuid": str(p.xuid), "name": p.name, "lives": START_LIVES, "deaths": 0, "out": False, "back": back}
            self.by_uid[str(p.unique_id)] = rid
        self.runs[rid] = run
        self.slots[slot] = rid
        self.eco.set_config("dungeon_dirty", True)
        self.cmd(f"tickingarea add {ox} {Y} {oz} {ox + L - 1} {Y} {oz + W - 1} gx_dungeon_{slot} true")
        for p in members:
            p.send_message(f"§5§lDungeon §r§7({DIFFS[diff]['color']}{DIFFS[diff]['name']}§7): building your dungeon... one moment.")
        self.say_party_hint(run)

    def say_party_hint(self, run):
        if run["party"] < 4 and run["party"] == 1:
            self.say(run, "§8Tip: friends in your party make it easier. Monsters get tougher with more players, but loot is shared out fairly.")

    def busy_elsewhere(self, p):
        """True while the player is in Bedwars, PvP, the Build Contest, a raid fight or the Main Menu."""
        pl = self.plugin
        for name, fn in (("bedwars", "playing"), ("buildcontest", "building"), ("welcome", "waiting"), ("raids", "fighting")):
            obj = getattr(pl, name, None)
            try:
                if obj is not None and getattr(obj, fn)(p):
                    return True
            except Exception:
                pass
        return False

    # ---------- every half second ----------
    def tick(self):
        self._n += 1
        if not self._swept and self._n > 20:
            self._swept = True
            self.boot_cleanup()
        # one look at the End per tick (only while a dungeon is being fought), shared by every run, dropped afterwards
        self._live = self.scan() if any(r["state"] == "fighting" for r in self.runs.values()) else None
        try:
            for run in list(self.runs.values()):
                try:
                    self.step(run)
                except Exception as e:
                    self.plugin.logger.warning(f"Dungeon {run['id']}: {e}")
                    self.end(run, "lost", "Something went wrong with the dungeon.")
        finally:
            self._live = None

    def step(self, run):
        state = run["state"]
        t = time.time()
        if state in ("building", "countdown", "fighting"):
            self.check_players(run)
            if not any(True for _ in self.each(run)):
                return self.end(run, "lost", "", quiet=True)
        if state == "building":
            return self.build_step(run)
        if state == "countdown":
            left = int(math.ceil(run["countdown_end"] - t))
            if left <= 0:
                return self.begin(run)
            for _, _, p in self.each(run):
                self.tip(p, f"§5Dungeon starts in §f{left}")
            return
        if state == "fighting":
            return self.fight_step(run, t)
        if state in ("won", "lost") and t >= run["ends"] and not run.get("cleaning"):
            return self.cleanup(run)

    def build_step(self, run):
        if run["wait"] > 0:
            run["wait"] -= 1
            return
        # wait for the chunks (up to ~30 s), then build 20 commands a tick
        if not self.chunks_ready(run):
            run["loaded_wait"] += 1
            if run["loaded_wait"] < 60:
                return
        stop_at = time.perf_counter() + 0.012   # a fill can be 30,000 blocks: only a few of them per tick
        for _ in range(25):
            if not run["queue"]:
                break
            self.cmd(run["queue"].pop())
            if time.perf_counter() > stop_at:
                break
        if run["queue"]:
            run["wait"] = 0
            return
        ox, oz = run["ox"], run["oz"]
        for n, (uid, st, p) in enumerate(self.each(run)):
            try:
                p.teleport(self.loc(ox + 3, Y + 1, oz + 9 + n * 1.2, -90))
            except Exception as e:
                self.plugin.logger.warning(f"Dungeon teleport: {e}")
            self.title(p, "§5§lDUNGEON", f"{DIFFS[run['diff']]['color']}{DIFFS[run['diff']]['name']}", 60)
        run["state"] = "countdown"
        run["countdown_end"] = time.time() + COUNTDOWN
        self.say(run, "§7Get ready. Everyone has §c3 lives§7. Beat the monsters in each room to open the next gate.")

    def chunks_ready(self, run):
        try:
            from endstone_galaxylink.safety import loaded_chunks
            have = loaded_chunks(self.dim(), max_age=0)
            ox, oz = run["ox"], run["oz"]
            need = {(cx, cz) for cx in range(ox >> 4, ((ox + L - 1) >> 4) + 1) for cz in range(oz >> 4, ((oz + W - 1) >> 4) + 1)}
            return need <= have
        except Exception:
            return True

    def begin(self, run):
        run["state"] = "fighting"
        run["started"] = time.time()
        run["ends"] = run["started"] + MAX_SECONDS
        for cmd in open_gate(run["ox"], run["oz"], 0):
            self.cmd(cmd)
        for _, _, p in self.each(run):
            self.title(p, "§aGO!", "§7The first gate is open", 30)
            self.sound(p, "random.anvil_land", 0.5, 1.2)

    # ---------- the fight ----------
    def check_players(self, run):
        """Anyone who logged off or walked out (a command, a teleport) is out of the run."""
        for uid, st in run["players"].items():
            if st["out"]:
                continue
            p = self.online(uid)
            gone = p is None
            if not gone and run["state"] != "building":   # (while it's being built they're still on their way)
                try:
                    gone = p.dimension.name != DIM or not in_zone(p.location.x, p.location.z)
                except Exception:
                    gone = False
            if gone:
                st["out"] = True
                self.by_uid.pop(uid, None)
                if p is not None:
                    self.drop_bar(run, p)

    def room_bounds(self, run, room):
        x1, x2 = ROOMS[room]
        return run["ox"] + x1, run["ox"] + x2

    def entered(self, run, room):
        x1, x2 = self.room_bounds(run, room)
        for _, _, p in self.each(run):
            try:
                if x1 + 1 <= p.location.x <= x2 + 1:
                    return True
            except Exception:
                pass
        return False

    def fight_step(self, run, t):
        if t > run["ends"]:
            return self.end(run, "lost", "Time ran out.")
        live = self.live()
        if live is None:   # couldn't read the End this time: do nothing rather than guess
            return
        self.refresh(run, live)
        if t >= run["sweep_at"]:
            run["sweep_at"] = t + 6
            for c in sweep_commands(run["ox"], run["oz"]):
                self.cmd(c)
        room = run["room"]
        if not run["triggered"]:
            if self.entered(run, room):
                run["triggered"] = True
                run["wave"] = 0
                self.spawn_wave(run)
            return
        self.update_bar(run)
        if room == 3:   # the boss
            # gone: beaten (a boss that has not shown up in the list yet gets 3 seconds before it counts as gone)
            if run["boss_id"] is not None and run["boss"] is None and (run.get("boss_seen") or time.time() >= run.get("boss_grace", 0)):
                return self.win(run)
            self.boss_phases(run)
            return
        if run["mob_ids"]:
            return
        if run["next_wave_at"] and t < run["next_wave_at"]:
            return
        waves = WAVES[room][run["diff"]]
        if run["wave"] + 1 < len(waves):
            run["wave"] += 1
            run["next_wave_at"] = 0.0
            self.spawn_wave(run)
            return
        self.room_cleared(run)

    def spawn_wave(self, run):
        room = run["room"]
        rng = random.Random(f"{run['id']}-{room}-{run['wave']}")
        x1, x2 = self.room_bounds(run, room)
        oz = run["oz"]
        if room == 3:
            return self.spawn_boss(run, rng)
        counts = wave_counts(room, run["diff"], run["wave"], run["party"])
        total = 0
        for mob, n in counts.items():
            for _ in range(n):
                x = rng.uniform(x1 + 6, x2 - 3)
                z = rng.uniform(oz + 3, oz + W - 4)
                m = self.spawn_mob(MOBS[mob], x, z, HP_MULT[run["diff"]] * (3.0 if mob == "vindicator" and room == 2 else 1.0))
                if m is not None:
                    self.track(run, m)
                    total += 1
        wave_text = f"Wave {run['wave'] + 1}" if len(WAVES[room][run["diff"]]) > 1 else ""
        title = "Mini-boss room!" if room == 2 else ("Monsters!" if run["wave"] == 0 else wave_text)
        for _, _, p in self.each(run):
            self.title(p, f"§c{title}", f"§7{total} to beat", 30)
            self.sound(p, "mob.zombie.say", 0.6, 0.8)

    def spawn_mob(self, kind, x, z, hp_mult=1.0, name=None, hp=None):
        try:
            m = self.dim().spawn_actor(self.loc(x, Y + 1, z), kind)
        except Exception as e:
            self.plugin.logger.warning(f"Dungeon mob {kind}: {e}")
            return None
        try:
            base = float(m.max_health)
            want = float(hp) if hp is not None else base * hp_mult
            if want != base:
                m.max_health = want
                m.health = want
        except Exception:
            pass
        try:
            if name:
                m.name_tag = name
                m.is_name_tag_always_visible = True
            m.add_scoreboard_tag("gx_dungeon_mob")
        except Exception:
            pass
        return m

    def spawn_boss(self, run, rng):
        x1, x2 = self.room_bounds(run, 3)
        hp = BOSS_HP[run["diff"]] * PARTY_SCALE[max(0, min(3, run["party"] - 1))]
        boss = self.spawn_mob(MOBS["vindicator"], x2 - 6, run["oz"] + 11.5, name=BOSS_NAME, hp=hp)
        if boss is None:
            return self.end(run, "lost", "The boss couldn't appear. Please try again.")
        run["boss"] = boss
        run["boss_id"] = self.actor_id(boss)
        run["boss_grace"] = time.time() + 3
        run["mobs"] = [boss]
        run["mob_ids"] = [run["boss_id"]]
        run.setdefault("born", {})[run["boss_id"]] = time.time()
        run["phase"] = 0
        try:
            from endstone.boss import BarColor, BarStyle
            run["bar"] = self.plugin.server.create_boss_bar(BOSS_NAME, BarColor.PURPLE, BarStyle.SEGMENTED_6)
            for _, _, p in self.each(run):
                run["bar"].add_player(p)
        except Exception:
            run["bar"] = None
        for _, _, p in self.each(run):
            self.title(p, BOSS_NAME, "§7Defeat the boss!", 50)
            self.sound(p, "mob.enderdragon.growl", 0.6, 1.1)

    def boss_phases(self, run):
        boss = run["boss"]   # (fresh: looked up by refresh() at the start of this tick)
        if boss is None:
            return
        try:
            share = float(boss.health) / max(1.0, float(boss.max_health))
        except Exception:
            return
        for threshold in (0.66, 0.33):
            if share <= threshold and run["phase"] < (1 if threshold == 0.66 else 2):
                run["phase"] += 1
                n = max(2, run["party"] + 1)
                rng = random.Random(f"{run['id']}-adds-{run['phase']}")
                for _ in range(n):
                    m = self.spawn_mob(MOBS["skeleton"], boss.location.x + rng.uniform(-6, 6), boss.location.z + rng.uniform(-6, 6), HP_MULT[run["diff"]])
                    if m is not None:
                        self.track(run, m)
                self.say(run, f"{BOSS_NAME} §7calls skeletons to help!")

    def update_bar(self, run):
        bar, boss = run["bar"], run["boss"]
        if bar is None or boss is None:
            return
        try:
            bar.progress = max(0.0, min(1.0, float(boss.health) / max(1.0, float(boss.max_health))))
        except Exception:
            pass

    def drop_bar(self, run, player):
        try:
            if run["bar"] is not None:
                run["bar"].remove_player(player)
        except Exception:
            pass

    def room_cleared(self, run):
        room = run["room"]
        for cmd in open_gate(run["ox"], run["oz"], room + 1):
            self.cmd(cmd)
        run["room"] += 1
        run["triggered"] = False
        run["wave"] = 0
        gx = GATES[room + 1]
        run["checkpoint"] = (run["ox"] + gx + 2, Y + 1, run["oz"] + 11)
        for _, _, p in self.each(run):
            self.title(p, "§aRoom cleared!", "§7The next gate is open", 30)
            self.sound(p, "random.levelup", 0.8, 1.0)
        self.say(run, f"§aRoom cleared! §7The gate is open. {'The boss is next. Good luck!' if run['room'] == 3 else ''}".strip())

    # ---------- the end ----------
    def win(self, run):
        run["won"] = True
        seconds = int(time.time() - run["started"])
        for cmd in open_gate(run["ox"], run["oz"], 4):
            self.cmd(cmd)
        if run["bar"] is not None:
            try:
                run["bar"].remove_all()
            except Exception:
                pass
        day = self.eco.get_config("dungeon_daily")
        if not isinstance(day, dict) or day.get("day") != today():
            day = {"day": today(), "n": {}}
        prog = getattr(self.plugin, "progress", None)
        deaths_total = 0
        players_out = []
        for uid, st in run["players"].items():
            deaths_total += st["deaths"]
            players_out.append({"xuid": st["xuid"], "name": st["name"], "deaths": st["deaths"]})
            if st["out"]:
                continue        # left or ran out of lives: no loot
            n = int(day["n"].get(st["xuid"], 0))
            cents, keys = reward_for(run["diff"], n)
            day["n"][st["xuid"]] = n + 1
            try:
                if cents:
                    self.eco.add(st["xuid"], st["name"], cents)
                for kind, k in keys.items():
                    if prog is not None:
                        prog.add_keys(st["xuid"], st["name"], kind, k)
                if prog is not None:
                    prog.bump(st["xuid"], "dungeon_clears", 1, name=st["name"])
                    prog.did(st["xuid"], "dungeon")
                    if run["diff"] == "hard":
                        prog.bump(st["xuid"], "dungeon_hard", 1, name=st["name"])
                    if run["party"] == 4:
                        prog.bump(st["xuid"], "dungeon_full_party", 1, name=st["name"])
            except Exception as e:
                self.plugin.logger.warning(f"Dungeon loot for {st['name']}: {e}")
            p = self.online(uid)
            if p is not None:
                parts = ([f"§e{money.fmt(cents)}"] if cents else []) + [f"§d{k} {kind.title()} key{'s' if k != 1 else ''}" for kind, k in keys.items() if k]
                note = "" if keys or n < DAILY_FULL else " §8(daily limit reached: half pay, no keys)"
                p.send_message(f"§aDungeon loot: {'§7, '.join(parts)}§7.{note}")
                if prog is not None:
                    try:
                        prog.check_achievements(p)
                    except Exception:
                        pass
        self.eco.set_config("dungeon_daily", day)
        mins, secs = divmod(seconds, 60)
        for _, st, p in self.each(run):
            self.title(p, "§6§lDUNGEON CLEARED!", f"§f{mins}:{secs:02d}", 80)
            self.sound(p, "random.totem", 0.8, 1.0)
        self.say(run, f"§6§lCleared! §r§f{DIFFS[run['diff']]['name']} in {mins}:{secs:02d}§7. Take a breath: you'll go back in {CLEANUP_AFTER_WIN} seconds, or type §e/dungeon leave§7.")
        v = self.voice()
        if v is not None:
            try:
                v.send_json({"type": "dungeon_run", "difficulty": run["diff"], "seconds": seconds, "party": run["party"],
                             "deaths": deaths_total, "players": [x for x in players_out]})
            except Exception:
                pass
        run["state"] = "won"
        run["ends"] = time.time() + CLEANUP_AFTER_WIN

    def end(self, run, result, text, quiet=False):
        if run["state"] in ("won", "lost") or run.get("cleaning"):
            return
        run["state"] = "lost"
        run["ends"] = time.time() + (0 if quiet else 6)
        if not quiet:
            self.say(run, f"§c§lDungeon over. §r§7{text} You'll go back in a moment. You can try again any time!")

    def knocked_out(self, player):
        """A hit that would have knocked the player out: back to the checkpoint, one life less."""
        run = self.run_of(player)
        if run is None:
            return
        uid = str(player.unique_id)
        st = run["players"][uid]
        st["lives"] -= 1
        st["deaths"] += 1
        try:
            player.health = player.max_health
        except Exception:
            pass
        if st["lives"] <= 0:
            st["out"] = True
            self.by_uid.pop(uid, None)
            self.drop_bar(run, player)
            last = not any(True for _ in self.each(run))
            if last:
                player.send_message("§c§lDungeon over. §r§7You and your team are out of lives. You can try again any time!")
            else:
                player.send_message("§cYou're out of lives. §7Your team can still win it.")
            self.send_back(player, st)
            if last:
                self.end(run, "lost", "Everyone is out of lives.", quiet=True)
                run["ends"] = time.time() + 2
            return
        x, y, z = run["checkpoint"]
        try:
            player.teleport(self.loc(x, y, z, -90))
        except Exception:
            pass
        self.title(player, "§cKnocked out!", f"§7{st['lives']} {'life' if st['lives'] == 1 else 'lives'} left", 40)
        self.say(run, f"§7{player.name} was knocked out. §f{st['lives']} {'life' if st['lives'] == 1 else 'lives'} left.")

    def send_back(self, player, st):
        """Back to where they were, or to the spawn. A direct teleport (the normal /spawn waits 3 seconds)."""
        try:
            back = st.get("back")
            if back is not None:
                return player.teleport(self.plugin.teleports.location(back))
        except Exception:
            pass
        self.to_spawn(player)

    def to_spawn(self, player):
        try:
            spot = self.eco.get_config("spawn")
            if spot:
                return player.teleport(self.plugin.teleports.location(spot))
        except Exception as e:
            self.plugin.logger.warning(f"Dungeon: couldn't send {player.name} to spawn: {e}")

    def on_join(self, player):
        """Logged off in the middle of a run (the dungeon is gone now): out of the empty End and back to spawn."""
        from endstone_galaxylink.safety import later

        def check(p):
            try:
                if self.run_of(p) is None and p.dimension.name == DIM and in_zone(p.location.x, p.location.z):
                    self.to_spawn(p)
                    p.send_message("§7Your dungeon run ended while you were away.")
            except Exception:
                pass
        later(self.plugin, player, check, 40)

    def cleanup(self, run, now=False):
        """Takes the run down. The two big clear-the-dungeon fills run a tick apart (all at once when the server is
        stopping, now=True), so no single tick has to clear 30,000 blocks."""
        run["cleaning"] = True
        live = self.live() or {}
        # the monsters are looked up again by id: the objects from earlier ticks may be long gone
        for i in set(run["mob_ids"]) | ({run["boss_id"]} if run["boss_id"] is not None else set()):
            m = live.get(i)
            try:
                if self.alive(m):
                    m.remove()
            except Exception:
                pass
        run["mobs"], run["boss"], run["mob_ids"] = [], None, []
        if run["bar"] is not None:
            try:
                run["bar"].remove_all()
            except Exception:
                pass
        for uid, st in run["players"].items():
            p = self.online(uid)
            if p is not None:
                try:
                    inside = p.dimension.name == DIM and in_zone(p.location.x, p.location.z)
                except Exception:
                    inside = False
                if inside:
                    self.send_back(p, st)
            self.by_uid.pop(uid, None)
        for c in monster_commands(run["ox"], run["oz"]) + sweep_commands(run["ox"], run["oz"]):
            self.cmd(c)
        halves = clear_commands(run["ox"], run["oz"])

        def finish():
            for c in halves[len(halves) // 2:]:
                self.cmd(c)
            self.cmd(f"tickingarea remove gx_dungeon_{run['slot']}")
            self.slots.pop(run["slot"], None)
            self.runs.pop(run["id"], None)
            if not self.runs:
                self.eco.set_config("dungeon_dirty", False)
        for c in halves[:len(halves) // 2]:
            self.cmd(c)
        if now:
            return finish()
        self.plugin.server.scheduler.run_task(self.plugin, finish, delay=2)

    def boot_cleanup(self):
        """After a crash or restart in the middle of a run: take every dungeon down and remove stray monsters."""
        if not self.eco.get_config("dungeon_dirty"):
            return
        try:
            for a in list(self.dim().actors):
                try:
                    if "gx_dungeon_mob" in a.scoreboard_tags:
                        a.remove()
                except Exception:
                    continue
        except Exception:
            pass
        for s in range(SLOTS):
            ox, oz = slot_origin(s)
            self.cmd(f"tickingarea add {ox} {Y} {oz} {ox + L - 1} {Y} {oz + W - 1} gx_dungeon_{s} true")
            for c in clear_commands(ox, oz):
                self.cmd(c)
            self.cmd(f"tickingarea remove gx_dungeon_{s}")
        self.eco.set_config("dungeon_dirty", False)

    def stopping(self):
        for run in list(self.runs.values()):
            try:
                self.cleanup(run, now=True)   # (no waiting for a later tick while the server stops)
            except Exception:
                pass

    # ---------- events ----------
    def on_damage(self, event):
        """Players can't hurt each other here, and a hit that would knock someone out costs a life instead."""
        victim = event.actor
        if not hasattr(victim, "xuid"):
            return False
        run = self.run_of(victim)
        if run is None:
            return False
        attacker = None
        try:
            attacker = event.damage_source.actor
        except Exception:
            pass
        if attacker is not None and hasattr(attacker, "xuid"):
            event.is_cancelled = True
            return True
        if run["state"] != "fighting":
            event.is_cancelled = True    # building, counting down, or celebrating: nothing hurts
            return True
        st = run["players"][str(victim.unique_id)]
        if st.get("ko"):
            event.is_cancelled = True    # already being sent back to the checkpoint
            return True
        try:
            if float(victim.health) - float(event.damage) <= 0.5:
                event.is_cancelled = True
                # Not inside the damage event: healing, moving and sending the player away happens a tick later
                st["ko"] = True
                uid = str(victim.unique_id)
                self.plugin.server.scheduler.run_task(self.plugin, lambda: self._knocked_out_later(uid), delay=1)
                return True
        except Exception:
            pass
        return False

    def _knocked_out_later(self, uid):
        run = self.runs.get(self.by_uid.get(uid))
        if run is not None and uid in run["players"]:
            run["players"][uid].pop("ko", None)
        p = self.online(uid)
        if p is not None and self.run_of(p) is not None:
            self.knocked_out(p)

    def on_block(self, event):
        """The dungeon's blocks stay as they are (and nobody builds in the dungeon zone)."""
        try:
            b = event.block
            if b.dimension.name == DIM and in_zone(b.x, b.z):
                event.is_cancelled = True
                return True
        except Exception:
            pass
        return False

    def on_quit(self, player):
        run = self.run_of(player)
        if run is not None:
            uid = str(player.unique_id)
            run["players"][uid]["out"] = True
            self.by_uid.pop(uid, None)
            self.drop_bar(run, player)   # a boss bar must not keep a player who is leaving the server

    def leave(self, player):
        run = self.run_of(player)
        if run is None:
            return player.send_message("§7You're not in a dungeon.")
        uid = str(player.unique_id)
        st = run["players"][uid]
        st["out"] = True
        self.by_uid.pop(uid, None)
        self.drop_bar(run, player)
        self.send_back(player, st)
        player.send_message("§7You left the dungeon.")
        if not any(True for _ in self.each(run)):
            self.end(run, "lost", "", quiet=True)

    def leave_command(self, player):
        """/leave: True when it left a dungeon (so the other /leave handlers don't also run)."""
        if self.run_of(player) is None:
            return False
        self.leave(player)
        return True

    # ---------- /dungeon ----------
    def command(self, sender, args):
        args = " ".join(args or []).split()
        sub = args[0].lower() if args else ""
        if sub in ("status", "stop", "clear") and sender.is_op:
            if sub == "status":
                return sender.send_message(f"§5Dungeons: §f{len(self.runs)} running of {SLOTS} slots" + "".join(
                    f"\n§7  slot {r['slot']}: {r['diff']}, {r['state']}, {len([1 for _ in self.each(r)])} players, room {r['room'] + 1}" for r in self.runs.values()))
            if sub == "stop":
                for r in list(self.runs.values()):
                    self.end(r, "lost", "Ended by staff.")
                return sender.send_message("§aAll dungeons are ending.")
            self.eco.set_config("dungeon_dirty", True)
            self.boot_cleanup()
            return sender.send_message("§aTook every dungeon slot down.")
        if not hasattr(sender, "xuid"):
            return sender.send_message("Players only.")
        if sub == "leave":
            return self.leave(sender)
        if sub in DIFFS:
            return self.start(sender, sub)
        return self.menu(sender)
