"""Pet names, babies, Blub shoulder rides and Dumpling bounces.

- Taming a Penguin, Dumpling, Blub or Bunny asks "What would you like to name your Dumpling?" (no anvil or name tag needed).
  A Bunny is tamed with a carrot (or a golden carrot).
- Two tamed pets of the same kind make a baby (feed them their food). The baby belongs to the same owner, who is
  asked to name it. Babies grow up in 20 minutes; baby Dumplings and Bunnies mix their parents' colors (done by the add-on).
- Crouch + tap your own Blub: it hops onto your shoulder (tap again to put it down).
- Jump on a Dumpling: boing! It bounces you up high, with no fall damage when you land.
- /pet is the pet manager: every pet with its mood and how settled in it is. /pet <name> brings one, /pet all brings them
  all (even ones left far away: the plugin remembers where each was last seen and loads that spot for a moment). Tap a pet
  for its page: Fun, Settled in, Habitat, Home; bring it, set its home where you stand, send it home, see what it likes
  around it, rename it, keep it little forever. /pet home <name> sets a home, /pet guide explains habitats.
- Pets play by themselves, look before they leap, have a Fun meter and get used to a home they like (petlife.py, habitat.py).
- Pet care (petcare.py): tap your pet with Pet Food, Pet Shampoo or a Toy Ball; Pet Beds and Food Bowls look after pets by themselves.
- Pets level up (1 to 20) from time spent with their owner, playing and tricks, and get perks at 5, 10, 15 and 20 (petlevels.py).
"""

import math
import re
import time
import uuid

from endstone_galaxylink.penguins import OWNABLE, OWNER_TAG, NAME_TAG, EDGE, PENGUIN, DUMPLING, BLUB, BUNNY, owner_of, type_of
from endstone_galaxylink import ui
from endstone_galaxylink.floating import dim_cmd
from endstone_galaxylink.petlife import PetLife, YOUNG_TAG, TIP, TIPS
from endstone_galaxylink import habitat as H
from endstone_galaxylink import petlevels as LV
from endstone_galaxylink import petcare as PC
from endstone_galaxylink.safety import alive, find_actor

NAME_MAX = 20
BOUNCE_COOLDOWN = 1.2   # seconds between bounces for one player
SAFE_LANDING = 4.0      # seconds without fall damage after a bounce
LIFT_TAG = "gsmp_lift"
PID_TAG = "gsmp_pid_"   # + a short id, so the same pet keeps its entry in My Pets
CALL_COOLDOWN = 8.0     # seconds between /pet calls for one player
SETTLE_R = 40           # /pet settle: pets this close to you learn the spot
SCAN_EVERY = 30.0       # seconds between looks at where every tamed pet is
WATCH_R = 32            # a pet that vanished with a player this close (so its land is loaded) is gone: it left the pet list
FETCH_AREAS = 4         # most spots loaded at once to find far-away pets
FETCH_TRIES = (30, 70)  # ticks after loading a spot when we look for the pets (about 1.5 s, then 3.5 s)
AREA = "gx_pet_"        # temporary ticking areas used to reach pets in unloaded land
KIND_TYPE = {"penguin": PENGUIN, "dumpling": DUMPLING, "blub": BLUB, "bunny": BUNNY}
KIND_ICON = {"penguin": "textures/ui/gsmp_mi_bird", "dumpling": "textures/ui/gsmp_mi_cookie", "blub": "textures/ui/gsmp_mi_fish",
             "bunny": "textures/ui/gsmp_mi_rabbit"}


def clean_name(text):
    """Letters, numbers, spaces and a little punctuation; no color codes."""
    text = re.sub(r"§.", "", str(text or ""))
    text = re.sub(r"[^\w '\-!.?&]", "", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()[:NAME_MAX]


def plural(what):
    """'Dumpling' -> 'dumplings', 'Bunny' -> 'bunnies'."""
    what = what.lower()
    return what[:-1] + "ies" if what.endswith("y") else what + "s"


def quote(name):
    return '"' + str(name).replace("\\", "").replace('"', "") + '"'


class Pets:
    def __init__(self, plugin):
        self.plugin = plugin
        self.bounced = {}    # player uuid -> last bounce time
        self.no_dumplings_until = 0   # no dumplings anywhere: skip the bounce check until then
        self.landing = {}    # player uuid -> no fall damage until
        self.on_shoulder = {}  # player uuid -> blub actor id
        self.waiting = []    # pets that just spawned: (time, actor id, dimension name) checked for babies
        self.db = plugin.economy.db
        self.called = {}     # player uuid -> last /pet time
        self.fetching = set()   # player uuids whose pets are being fetched from unloaded land
        self.scanned = 0.0
        self.cleaned = False
        self.db.execute("CREATE TABLE IF NOT EXISTS pet_book (pet_id TEXT PRIMARY KEY, xuid TEXT, kind TEXT, name TEXT, tamed REAL)")
        # pets that died or were removed by their owner: they never come back into the list (and a removed pet found alive is removed from the world)
        self.db.execute("CREATE TABLE IF NOT EXISTS pet_gone (pet_id TEXT PRIMARY KEY, at REAL)")
        have = {r[1] for r in self.db.execute("PRAGMA table_info(pet_book)").fetchall()}
        for col, kind in (("dim", "TEXT"), ("x", "REAL"), ("y", "REAL"), ("z", "REAL"), ("seen", "REAL"),   # where it was last seen
                          ("fun", "REAL"), ("young", "INTEGER"),                                        # its Fun meter, and "little forever"
                          ("settled", "REAL"), ("comfort", "REAL"), ("home_dim", "TEXT"), ("home_x", "REAL"),   # habitat: how settled in it is,
                          ("home_y", "REAL"), ("home_z", "REAL"), ("home_manual", "INTEGER"),                  # how comfortable, and its home
                          ("stays", "INTEGER"), ("xp", "REAL"), ("fed", "REAL"), ("clean", "REAL")):                                                       # lives at its home (1), follows its owner (0), by its home (NULL)
            if col not in have:
                self.db.execute(f"ALTER TABLE pet_book ADD COLUMN {col} {kind}")
        self.db.commit()
        self.gone = {r[0] for r in self.db.execute("SELECT pet_id FROM pet_gone").fetchall()}
        self.aid_pid = {}           # actor id -> pet id, so a pet that dies can be found even when its tags can't be read any more
        self.seen = {}              # pet id -> [dimension, x, z, owner xuid, scans missed]: pets seen alive since the server started
        self.unsynced = set()       # owners whose pet list the website has not heard about yet (the voice link was down)
        self.pending_pid = {}       # actor id -> pet id whose tag is about to be written (see pet_id)
        self.life = PetLife(self)   # play, ledges, falls and the Fun meter
        self.care = PC.PetCare(self)  # feeding, washing, fetch, beds and bowls

    # ---------- My Pets (in game on the Profile page, and on galaxymc.us profiles) ----------
    def pet_id(self, actor):
        """The pet's id in My Pets. A pet that has none yet gets one now, but its tag is written a tick later (on a fresh look
        at the pet): this is often called from inside a game event, and changing an actor in the middle of one can crash the server."""
        try:
            for t in actor.scoreboard_tags:
                if str(t).startswith(PID_TAG):
                    self.aid_pid[actor.id] = str(t)[len(PID_TAG):]
                    return str(t)[len(PID_TAG):]
            aid, dim_name = actor.id, actor.dimension.name
            if aid in self.pending_pid:          # asked again before the tag was written: the same id
                return self.pending_pid[aid]
            pid = uuid.uuid4().hex[:12]
            self.pending_pid[aid] = pid

            def tag():
                self.pending_pid.pop(aid, None)
                a = find_actor(self.plugin, aid, dim_name)
                if a is not None and self.pid_of(a) is None:
                    try:
                        a.add_scoreboard_tag(PID_TAG + pid)
                    except Exception:
                        pass
            self.plugin.server.scheduler.run_task(self.plugin, tag, delay=1)
            return pid
        except Exception:
            return None

    def remember(self, actor, xuid, what, name=None):
        """A pet was tamed, born or named: keep it in the owner's pet list."""
        pid = self.pet_id(actor)
        if not pid or not xuid or pid in self.gone:
            return
        kind = str(what).lower()
        row = self.db.execute("SELECT name, tamed FROM pet_book WHERE pet_id = ?", (pid,)).fetchone()
        self.db.execute("INSERT INTO pet_book (pet_id, xuid, kind, name, tamed) VALUES (?,?,?,?,?) "
                        "ON CONFLICT(pet_id) DO UPDATE SET xuid = excluded.xuid, kind = excluded.kind, name = excluded.name, tamed = excluded.tamed",
                        (pid, str(xuid), kind, name if name is not None else (row[0] if row else None), row[1] if row else time.time()))
        self.db.commit()
        self.note(actor, pid)
        self.sync(xuid)

    def on_death(self, actor):
        """A remembered pet died: it leaves its owner's pet list for good (in game and on the website), and the owner is told."""
        try:
            aid = actor.id
        except Exception:
            aid = None
        pid = None
        try:
            pid = next((str(t)[len(PID_TAG):] for t in actor.scoreboard_tags if str(t).startswith(PID_TAG)), None)
        except Exception:
            pass
        if not pid and aid is not None:
            pid = self.aid_pid.get(aid)          # its tags could not be read: go by the id we saw it with
        if not pid:
            return
        row = self.drop(pid)
        if row:
            self.tell(row[0], f"§c{row[1] or 'Your pet'} §7died and has left your pet list.")

    def drop(self, pid, tombstone=True):
        """Takes a pet out of its owner's pet list for good: its row, its feelings, its place on the website. With tombstone it can
        never be added again (a pet that died or was removed). Returns (owner xuid, name, kind), or None when it was not in the list."""
        row = self.db.execute("SELECT xuid, name, kind FROM pet_book WHERE pet_id = ?", (pid,)).fetchone()
        if tombstone:
            self.gone.add(pid)
            self.db.execute("INSERT OR IGNORE INTO pet_gone (pet_id, at) VALUES (?, ?)", (pid, time.time()))
        self.db.execute("DELETE FROM pet_book WHERE pet_id = ?", (pid,))
        self.db.commit()
        self.seen.pop(pid, None)
        for aid in [a for a, q in self.aid_pid.items() if q == pid]:
            self.aid_pid.pop(aid, None)
            for uid, shoulder in list(self.on_shoulder.items()):
                if shoulder == aid:
                    self.on_shoulder.pop(uid, None)
        try:
            self.life.forget(pid)
        except Exception:
            pass
        if row:
            self.sync(row[0])
        return row

    def tell(self, xuid, text):
        try:
            for p in list(self.plugin.server.online_players):
                if str(getattr(p, "xuid", "")) == str(xuid):
                    p.send_message(text)
        except Exception:
            pass

    def remove_later(self, aid, dim_name):
        """Takes a pet out of the world a moment from now (on a fresh look at it: an actor isn't changed in the middle of an event)."""
        def go():
            a = find_actor(self.plugin, aid, dim_name)
            if a is not None:
                try:
                    a.remove()
                except Exception:
                    pass
        self.plugin.server.scheduler.run_task(self.plugin, go, delay=1)

    def of(self, xuid):
        rows = self.db.execute("SELECT pet_id, kind, name, tamed FROM pet_book WHERE xuid = ? ORDER BY tamed", (str(xuid),)).fetchall()
        return [{"id": r[0], "kind": r[1], "name": r[2] or "", "tamed": r[3], "level": self.life.level(r[0])} for r in rows]

    def sync(self, xuid):
        """Tells the website this owner's pet list. When the link to the website is down it is told again a little later."""
        voice = getattr(self.plugin, "_voice", None)
        sent = False
        try:
            if voice is not None and getattr(voice, "ws", None):
                voice.send_json({"type": "pets", "xuid": str(xuid), "pets": self.of(xuid)[:60]})
                sent = True
        except Exception:
            pass
        if sent:
            self.unsynced.discard(str(xuid))
        else:
            self.unsynced.add(str(xuid))

    # ---------- where each pet was last seen ----------
    def note(self, actor, pid=None):
        """Remember where a pet is right now, so /pet can still find it after the area unloads."""
        try:
            pid = pid or self.pet_id(actor)
            if pid:
                self.aid_pid[actor.id] = pid
            l = actor.location
            self.db.execute("UPDATE pet_book SET dim = ?, x = ?, y = ?, z = ?, seen = ? WHERE pet_id = ?",
                            (actor.dimension.name, float(l.x), float(l.y), float(l.z), time.time(), pid))
            self.db.commit()
        except Exception:
            pass

    @staticmethod
    def pid_of(actor):
        try:
            for t in actor.scoreboard_tags:
                if str(t).startswith(PID_TAG):
                    return str(t)[len(PID_TAG):]
        except Exception:
            pass
        return None

    def scan(self, only=None):
        """A look at every loaded tamed pet: keeps its last-seen spot (and a name given with a name tag) up to date. A pet its owner
        removed is taken out of the world when it is found, and a pet that vanished in plain sight leaves the pet list."""
        changed = False
        everywhere = only is None       # a look at the whole world (not just one owner's pets) can tell which pets are gone
        alive_now = {}
        for dim in self.plugin.server.level.dimensions:
            try:
                actors = dim.actors
            except Exception:
                everywhere = False
                continue
            for a in actors:
                try:
                    kind = type_of(a)
                    if kind not in OWNABLE:
                        continue
                    pid = self.pid_of(a)
                    if pid and pid in self.gone:
                        if getattr(a, "is_valid", True) and not getattr(a, "is_dead", False):
                            self.remove_later(a.id, dim.name)       # a pet its owner removed (or that died) turned up: gone for good
                        continue
                    if not getattr(a, "is_valid", True) or getattr(a, "is_dead", False):
                        continue                                    # dying right now: its death takes it out of the list
                    xuid, _ = owner_of(a)
                    if not xuid or (only and xuid != only):
                        continue
                    if pid:
                        self.aid_pid[a.id] = pid
                        l0 = a.location
                        alive_now[pid] = [dim.name, float(l0.x), float(l0.z), str(xuid), 0]
                    tag = clean_name(getattr(a, "name_tag", "") or "")
                    if not pid:
                        if not tag:
                            continue            # an unnamed pet from before: not in the pet list
                        self.remember(a, xuid, OWNABLE[kind][0], tag)   # named with a name tag: add it
                        continue
                    row = self.db.execute("SELECT name, dim, x, y, z, young FROM pet_book WHERE pet_id = ?", (pid,)).fetchone()
                    if row is None:
                        self.remember(a, xuid, OWNABLE[kind][0], tag or None)
                        continue
                    young = 1 if YOUNG_TAG in set(a.scoreboard_tags) else 0
                    if bool(row[5]) != bool(young):
                        self.db.execute("UPDATE pet_book SET young = ? WHERE pet_id = ?", (young, pid))
                        changed = True
                    if tag and tag != (row[0] or ""):
                        self.remember(a, xuid, OWNABLE[kind][0], tag)   # renamed with a name tag
                        continue
                    l = a.location
                    if row[2] is None or row[1] != dim.name or abs(row[2] - l.x) > 6 or abs(row[3] - l.y) > 6 or abs(row[4] - l.z) > 6:
                        self.db.execute("UPDATE pet_book SET dim = ?, x = ?, y = ?, z = ?, seen = ? WHERE pet_id = ?",
                                        (dim.name, float(l.x), float(l.y), float(l.z), time.time(), pid))
                        changed = True
                except Exception:
                    everywhere = False          # a pet could not be looked at: do not judge which ones are missing this time
                    continue
        if changed:
            self.db.commit()
        if everywhere:
            self.check_gone(alive_now)

    def check_gone(self, alive_now):
        """A pet seen alive earlier that is missing twice in a row while a player stands near where it was (so the land is loaded)
        has died without the game telling us: it leaves the pet list. (If it turns up again it is simply added back.)"""
        players = []
        for p in list(self.plugin.server.online_players):
            try:
                players.append((p.dimension.name, float(p.location.x), float(p.location.z)))
            except Exception:
                continue
        for pid, entry in alive_now.items():
            self.seen[pid] = entry
        for pid in list(self.seen):
            if pid in alive_now:
                continue
            dim_name, x, z, xuid, missed = self.seen[pid]
            if not any(d == dim_name and abs(px - x) <= WATCH_R and abs(pz - z) <= WATCH_R for d, px, pz in players):
                self.seen[pid][4] = 0           # nobody was there to see: its land may just be unloaded
                continue
            self.seen[pid][4] = missed + 1
            if missed + 1 < 2:
                continue
            row = self.drop(pid, tombstone=False)
            if row:
                self.tell(row[0], f"§c{row[1] or 'Your pet'} §7is gone and has left your pet list.")

    # ---------- /pet: bring your named pets to you ----------
    def named(self, xuid):
        rows = self.db.execute("SELECT pet_id, kind, name, dim, x, y, z, young FROM pet_book WHERE xuid = ? AND COALESCE(name, '') != '' ORDER BY tamed",
                               (str(xuid),)).fetchall()
        return [{"id": r[0], "kind": r[1], "name": r[2], "dim": r[3], "x": r[4], "y": r[5], "z": r[6], "young": bool(r[7])} for r in rows]

    @staticmethod
    def pick(pets, text):
        """The pets that /pet <text> means: an exact name first, otherwise names that start with it."""
        t = clean_name(text).casefold()
        if not t:
            return []
        exact = [p for p in pets if p["name"].casefold() == t]
        return exact or [p for p in pets if p["name"].casefold().startswith(t)]

    def command(self, player, args):
        if not hasattr(player, "xuid"):
            return
        text = " ".join(args).strip()
        if text.split(" ", 1)[0].lower() in ("tp", "bring", "call", "come") and len(text.split(" ", 1)) > 1:
            text = text.split(" ", 1)[1].strip()
        elif text.lower() in ("tp", "bring", "call", "come"):
            text = ""
        pets = self.named(player.xuid)
        if not pets:
            return ui.empty_page(self.plugin, player, "pets", "Pets", "Your pets, their homes and care",
                                 ["§fYou don't have a named pet yet.", "§7Tame a Penguin, Dumpling, Blub or Bunny and give it a name "
                                  "with a name tag. Then it shows up here."])
        if not text:
            return self.menu(player, pets)
        if text.lower() in ("list", "ls"):
            return player.send_message("§bYour pets: §f" + ", ".join(f"{p['name']} §7({p['kind'].title()})§f" for p in pets))
        t = text.casefold()
        word, _, rest = text.partition(" ")
        named_exactly = any(p["name"].casefold() == t for p in pets)
        if t in ("guide", "habitat", "habitats") and not named_exactly:
            return self.guide(player)
        if word.lower() in ("settle", "here", "room") and not named_exactly:
            return self.settle_here(player, pets, rest.strip())
        if word.lower() in ("stay", "follow") and not named_exactly:
            chosen = pets if rest.strip().lower() == "all" else self.pick(pets, rest) if rest.strip() else (pets if len(pets) == 1 else [])
            if not chosen:
                return player.send_message(f"§7Type §f/pet {word.lower()} <name>§7 (or §f/pet {word.lower()} all§7). §8(or tap a pet in /pet)")
            return self.set_stay(player, chosen, word.lower() == "stay")
        if word.lower() in ("play", "trick") and not named_exactly:
            chosen = self.pick(pets, rest) if rest.strip() else (pets if len(pets) == 1 else [])
            if len(chosen) != 1:
                return player.send_message("§7Type §f/pet play <name>§7 with one pet's name. §8(or tap a pet in /pet)")
            return self.play_with(player, chosen[0])
        if word.lower() in ("home", "sethome") and not named_exactly:
            chosen = self.pick(pets, rest) if rest.strip() else (pets if len(pets) == 1 else [])
            if len(chosen) != 1:
                return player.send_message("§7Stand where you want its home and type §f/pet home <name>§7 with one pet's name. §8(or tap a pet in /pet)")
            return self.set_home_here(player, chosen[0])
        if word.lower() in ("young", "little", "baby", "grow") and not any(p["name"].casefold() == t for p in pets):
            chosen = self.pick(pets, rest) if rest.strip() else []
            if len(chosen) != 1:
                return player.send_message(f"§7Type §f/pet {word.lower()} <name>§7 with one pet's name. §8(or tap a pet in /pet)")
            return self.set_young(player, chosen[0], word.lower() in ("young", "little", "baby"))
        chosen = [p for p in pets if p["name"].casefold() == t]      # a pet's exact name wins, even "All"
        if not chosen and t == "all":
            chosen = pets
        if not chosen:
            chosen = self.pick(pets, text)
        if not chosen:
            return player.send_message(f"§cYou don't have a pet called {clean_name(text) or text}. §7Type §f/pet§7 to see them.")
        self.bring(player, chosen)

    # ---------- the pet manager ----------
    def menu(self, player, pets):
        """My Pets: every pet with its mood and how settled in it is, and one tap to its page."""
        from endstone.form import ActionForm
        rows = [(pet, self.life.status(pet["id"])) for pet in pets[:40]]
        happy = sum(1 for _, st in rows if st["fun"] >= 55)
        bored = [pet["name"] for pet, st in rows if st["fun"] < 30]
        lines = [f"§7{len(rows)} pet{'s' if len(rows) != 1 else ''}  §8·  §a{happy} happy"
                 + (f"  §8·  §e{len(bored)} could use some fun" if bored else ""),
                 "§8Tap a pet to see how it is doing, bring it to you or choose its home. Pets can't come into spawn or another dimension."]
        form = ActionForm(title=ui.app_title("pets", "My Pets", "pets"), content="\n".join(lines))
        if len(rows) > 1:
            form.add_button("§l§bBring everyone§r\n§7" + f"{len(rows)} pets", icon="textures/ui/gsmp_mi_users",
                            on_click=lambda p: self.bring(p, self.named(p.xuid)))
        for pet, st in rows:
            form.add_button(f"§l{pet['name']} {LV.colour(st['pet_level'])}Lv {st['pet_level']}§r\n§7{pet['kind'].title()} §8· {st['mood_colour']}{st['mood']} §8· {st['tier_colour']}{st['tier']}",
                            icon=KIND_ICON.get(pet["kind"]), on_click=lambda p, pid=pet["id"]: self.page(p, pid))
        form.add_button("§lSettle in here§r\n§7Pets nearby learn this spot", icon="textures/ui/gsmp_mi_home",
                        on_click=lambda p: self.settle_here(p, self.named(p.xuid), ""))
        form.add_button("§lHabitat guide§r\n§7What each pet loves", icon="textures/ui/gsmp_mi_leaf", on_click=self.guide)
        ui.close(form)
        player.send_form(form)

    @staticmethod
    def spot(home):
        """'the Overworld, 120 64 -30' for a home spot."""
        return f"{Pets.dim_label(home[0])}, {int(home[1])} {int(home[2])} {int(home[3])}"

    def page(self, player, pid):
        """One pet's page: its feelings, where it lives, and everything you can do for it."""
        from endstone.form import ActionForm
        pet = next((x for x in self.named(player.xuid) if x["id"] == pid), None)
        if pet is None:
            return player.send_message("§cThat pet isn't in your list any more.")
        st = self.life.status(pid)
        hab = H.habitat_of(KIND_TYPE.get(pet["kind"]))
        fun_col = st["mood_colour"]
        lvl, lcol = st["pet_level"], LV.colour(st["pet_level"])
        if st["xp_need"]:
            lvl_line = f"§fLevel §8   {H.bar(st['xp_into'] * 100 / st['xp_need'], 14, lcol)} {lcol}§l{lvl}§r §8{int(st['xp_into'])}/{st['xp_need']} XP"
        else:
            lvl_line = f"§fLevel §8   {H.bar(100, 14, lcol)} {lcol}§l{lvl}§r §6max level"
        perks = LV.perks_at(lvl)
        nxt = LV.next_perk(lvl)
        perk_line = "§fPerks §8   " + ("§7" + ", ".join(p[1] for p in perks) if perks else "§8none yet")
        if nxt:
            perk_line += f" §8· next at Lv {nxt[0]}: §7{nxt[1]}"
        lines = [f"§7{pet['kind'].title()}" + (" §b· stays little forever" if pet["young"] else "") + (f" §8· {hab['name']}" if hab else ""), "",
                 lvl_line, perk_line,
                 f"§fFun §8     {H.bar(st['fun'], 14, fun_col)} {fun_col}{st['mood']}",
                 "§fFed §8     {} {}{}".format(H.bar(st['fed'], 14, PC.label(st['fed'], PC.FED_LABELS)[1]), *reversed(PC.label(st['fed'], PC.FED_LABELS))),
                 "§fClean §8   {} {}{}".format(H.bar(st['clean'], 14, PC.label(st['clean'], PC.CLEAN_LABELS)[1]), *reversed(PC.label(st['clean'], PC.CLEAN_LABELS))),
                 f"§fSettled §8 {H.bar(st['settled'], 14, st['tier_colour'])} {st['tier_colour']}{st['tier']}"]
        if st["comfort"] is not None:
            lines.append(f"§fHabitat §8 {H.bar(st['comfort'], 14, st['level_colour'])} {st['level_colour']}{st['level']}")
        home = st["home"]
        if home:
            away = ""
            try:
                if home[0] == player.dimension.name:
                    d = int(((player.location.x - home[1]) ** 2 + (player.location.z - home[3]) ** 2) ** 0.5)
                    away = f" §8· {d} blocks from you"
            except Exception:
                pass
            lines.append(f"§fHome §8     §7{self.spot(home)} §8({'you chose it' if home[4] else 'it picked it'}){away}")
            lines.append("§fLives §8    §7" + ("at its home §8(it stays there when you walk away)" if self.life.stays_home(self.life.fam_of(pid)) else "with you §8(it follows you around)"))
        else:
            lines.append("§fHome §8     §7not chosen yet. §8It picks a comfortable spot itself, or you can set it below.")
        if st["fed"] < PC.HUNGRY:
            lines += ["", f"§6{pet['name']} is hungry. §7Tap it with Pet Food, or fill a Food Bowl near it."]
        elif st["clean"] < PC.DIRTY:
            lines += ["", f"§6{pet['name']} needs a bath. §7Tap it with Pet Shampoo."]
        if st["tip"]:
            lines += ["", f"§e{st['tip']}"]
        elif st["mood"] in ("Bored", "Lonely"):
            lines += ["", f"§e{TIPS.get(KIND_TYPE.get(pet['kind']), TIP)}"]
        form = ActionForm(title=ui.app_title("pets", f"{pet['name']}", "pets"), content="\n".join(lines))
        form.add_button(f"§lBring {pet['name']} to me", icon=KIND_ICON.get(pet["kind"]), on_click=lambda p: self.bring(p, [pet]))
        form.add_button(f"§lPlay with {pet['name']}§r\n§7It does a trick and has fun", icon="textures/ui/gsmp_mi_fireworks", on_click=lambda p: self.play_with(p, pet))
        form.add_button("§lSet its home here§r\n§7Where I'm standing now", icon="textures/ui/gsmp_mi_home", on_click=lambda p: self.set_home_here(p, pet))
        if home:
            if self.life.stays_home(self.life.fam_of(pid)):
                form.add_button(f"§lLet {pet['name']} follow me§r\n§7Now it stays at its home", icon="textures/ui/gsmp_mi_follow", on_click=lambda p: self.set_stay(p, [pet], False))
            else:
                form.add_button(f"§lLet {pet['name']} live at home§r\n§7Now it follows you around", icon="textures/ui/gsmp_mi_home", on_click=lambda p: self.set_stay(p, [pet], True))
            form.add_button(f"§lSend {pet['name']} home§r\n§7It walks back to its home", icon="textures/ui/gsmp_mi_home", on_click=lambda p: self.send_home(p, pet))
        form.add_button("§lHabitat§r\n§7What it likes around it", icon="textures/ui/gsmp_mi_leaf", on_click=lambda p: self.habitat_page(p, pid))
        form.add_button("§lRename§r\n§7Pick a new name", icon="textures/ui/gsmp_mi_tag", on_click=lambda p: self.rename_form(p, pet))
        if pet["young"]:
            form.add_button(f"§lLet {pet['name']} grow up§r\n§7Back to normal growing", icon="textures/ui/gsmp_mi_sprout", on_click=lambda p: self.set_young(p, pet, False))
        else:
            form.add_button(f"§lKeep {pet['name']} little forever§r\n§7Stays a baby, never grows up", icon="textures/ui/gsmp_mi_baby", on_click=lambda p: self.set_young(p, pet, True))
        form.add_button(f"§l§cRemove {pet['name']}§r\n§7Gone for good, can't be undone", icon="textures/ui/gsmp_mi_close", on_click=lambda p: self.remove_confirm(p, pet))
        ui.back(form, lambda p: self.command(p, []))
        player.send_form(form)

    def remove_confirm(self, player, pet):
        """Asks before a pet is removed: it is taken out of the world and the pet list for good."""
        from endstone.form import ActionForm
        name = pet["name"]
        form = ActionForm(title=f"§l§cRemove {name}?",
                          content=f"§f{name} §7will be taken out of the world and leave your pet list.\n\n§cThis can't be undone. {name} never comes back.")
        form.add_button(f"§lNo, keep {name}", on_click=lambda p: self.page(p, pet["id"]))
        form.add_button(f"§l§cYes, remove {name}", icon="textures/ui/gsmp_mi_close", on_click=lambda p: self.remove_pet(p, pet["id"]))
        player.send_form(form)

    def remove_pet(self, player, pid):
        """The owner removes a pet: it is taken out of the list for good, and out of the world (right away when it is loaded,
        otherwise as soon as its land loads: a removed pet is never seen again)."""
        pet = next((x for x in self.named(player.xuid) if x["id"] == pid), None)
        if pet is None:
            return player.send_message("§cThat pet isn't in your list any more.")
        actor = self.locate({pid}, player.xuid).get(pid)
        aid, dim_name = (actor.id, actor.dimension.name) if actor is not None else (None, None)
        self.drop(pid)
        if aid is not None:
            self.remove_later(aid, dim_name)
            player.send_message(f"§c{pet['name']} §7is gone for good and has left your pet list.")
        else:
            player.send_message(f"§c{pet['name']} §7has left your pet list. §8It was far away: it disappears from the world as soon as that land loads.")

    def habitat_page(self, player, pid, here=False):
        """What a pet likes, and how its surroundings (or the spot you stand on) measure up."""
        from endstone.form import ActionForm
        pet = next((x for x in self.named(player.xuid) if x["id"] == pid), None)
        if pet is None:
            return player.send_message("§cThat pet isn't in your list any more.")
        kind = KIND_TYPE.get(pet["kind"])
        hab = H.habitat_of(kind)
        if hab is None:
            return self.page(player, pid)
        st = self.life.status(pid)
        likes = ", ".join(H.LABELS[k].lower() for k in sorted(hab["wants"], key=lambda k: -hab["wants"][k][0]))
        lines = [f"§f{hab['name']}", f"§7{pet['name']} likes: {likes}, and room to roam."]
        dislikes = [H.DISLIKES[k][0] for k in hab.get("dislikes", {}) if k in H.DISLIKES]
        if dislikes:
            lines.append(f"§7It doesn't like: {', '.join(dislikes)}.")
        lines.append("")
        if here:
            try:
                comfort, rows, tip = self.life.survey(player.dimension, player.location, kind)
            except Exception:
                comfort, rows, tip = 0, [], "I couldn't look at this spot."
            level, col = H.level_of(comfort)
            lines += [f"§fWhere you stand: {H.bar(comfort, 14, col)} {col}{level}", ""]
        else:
            rows, tip, comfort = st["rows"], st["tip"], st["comfort"]
            if comfort is None:
                lines += ["§8It hasn't looked around yet. Stay near it for a little while,", "§8or tap Check this spot to see how a place suits it.", ""]
            else:
                level, col = H.level_of(comfort)
                lines += [f"§fWhere it is: {H.bar(comfort, 14, col)} {col}{level}" + ("" if st["loaded"] else " §8(last time)"), ""]
        lines += H.describe(rows)
        if tip:
            lines += ["", f"§e{tip}"]
        lines += ["", f"§8{H.BUILD.get(kind, '')}"]
        form = ActionForm(title=ui.app_title("pets", f"{pet['name']}'s habitat", "pets"), content="\n".join(lines))
        form.add_button("§lCheck the spot I'm on§r\n§7See how it would suit " + pet["name"], icon="textures/ui/gsmp_mi_search", on_click=lambda p: self.habitat_page(p, pid, True))
        form.add_button("§lSet its home here", icon="textures/ui/gsmp_mi_home", on_click=lambda p: self.set_home_here(p, pet))
        ui.back(form, lambda p: self.page(p, pid))
        player.send_form(form)

    def guide(self, player):
        """The habitat guide: what each kind of pet loves and how to build it a home."""
        from endstone.form import ActionForm
        lines = ["§7Every pet has a natural habitat. A pet that has a comfortable home gets used to it: it plays more, "
                 "heals a little while it rests there and gets bored more slowly.", ""]
        for kind, name, likes in H.guide():
            lines += [f"§l{OWNABLE[kind][0]} §r§8· §f{name}", f"§7Loves: {', '.join(likes)}.", f"§8{H.BUILD.get(kind, '')}", ""]
        lines.append("§7Stand in its room and type §f/pet settle§7: the pets near you look around, learn the place and make it their home. "
                     "A pet that lives at a home you chose stays there when you walk away and explores the whole room.")
        lines += ["", "§l§fLevels§r", "§7Pets level up (1 to 20) from time spent near you, playing, tricks and saying hello. "
                  "AFK time doesn't count. Every few levels brings a perk:"]
        lines += [f"{LV.colour(lv)}Lv {lv} §f{name}§7: {what}" for lv, name, what in LV.PERKS]
        lines += ["", "§l§fCare§r", "§7Pets get hungry and grubby while they're with you. Buy Pet Supplies in a store or the Shop:",
                  "§fPet Food§7: tap your pet with it, or fill a §fFood Bowl§7 and hungry pets nearby eat by themselves.",
                  "§fPet Shampoo§7: tap your pet with it for a bath.",
                  "§fToy Ball§7: tap your pet with it and it fetches the ball.",
                  "§fPet Bed§7: at night your pets sleep in a bed near them and heal. A hungry or dirty pet gets bored faster."]
        form = ActionForm(title=ui.app_title("pets", "Pets & habitats", "pets"), content="\n".join(lines))
        ui.back(form, lambda p: self.command(p, []))
        player.send_form(form)

    # ---------- homes ----------
    def settle_here(self, player, pets, rest=""):
        """/pet settle [name|all]: stand in a pet's room and the pets near you look around, learn the place and make it their home."""
        if rest and rest.lower() != "all":
            chosen = self.pick(pets, rest)
            if not chosen:
                return player.send_message(f"§cYou don't have a pet called {clean_name(rest) or rest}. §7Type §f/pet§7 to see them.")
        elif rest.lower() == "all":
            chosen = pets
        else:
            near = self.locate({p["id"] for p in pets}, player.xuid)
            here = player.location
            chosen = []
            for p in pets:
                a = near.get(p["id"])
                try:
                    if a is not None and a.dimension.name == player.dimension.name and math.hypot(a.location.x - here.x, a.location.z - here.z) <= SETTLE_R:
                        chosen.append(p)
                except Exception:
                    continue
            if not chosen and len(pets) == 1:
                chosen = pets
        if not chosen:
            return player.send_message("§eNone of your pets are close. §7Bring them with §f/pet all§7 first, or name one: §f/pet settle <name>§7.")
        self.settle_pets(player, chosen)

    def set_home_here(self, player, pet):
        """The spot you stand on becomes the pet's home (the pet's page and /pet home <name> use this)."""
        self.settle_pets(player, [pet])

    def settle_pets(self, player, chosen):
        """The spot you stand on becomes each pet's home. Each pet looks around and says what it recognises; a pet that likes
        the place starts out already a little used to it, and then settles in properly the longer it lives there."""
        tp = getattr(self.plugin, "teleports", None)
        if tp is not None and tp.in_minigame(player):
            return player.send_message("§cYou can't set a home during a minigame.")
        if self.in_spawn(player):
            return player.send_message("§cPets can't live at spawn. Walk a few steps out and try again.")
        l, dim = player.location, player.dimension
        chosen = list(chosen)[:6]
        actors = self.locate({p["id"] for p in chosen}, player.xuid)
        for pet in chosen:
            kind = KIND_TYPE.get(pet["kind"])
            skip = next((o for o in self.life.roster.values() if o.pid == pet["id"]), None)   # a pet is not its own friend
            try:
                comfort, rows, tip = self.life.survey(dim, l, kind, skip=skip)
            except Exception:
                comfort, rows, tip = None, [], ""
            self.life.set_home(pet["id"], dim.name, l.x, l.y, l.z, manual=True)
            if comfort is not None:
                self.life.recognise(pet["id"], comfort)
            name = pet["name"]
            what = H.words(H.noticed(*getattr(self.life, "seen", ({}, 0, 0)), kind=kind)) if comfort is not None else ""
            if comfort is None:
                player.send_message(f"§a{name}'s home is here. §7It will get used to it the more time it spends here.")
                continue
            level, col = H.level_of(comfort)
            seen = f" It spots {what}." if what else ""
            if comfort >= 55:
                player.send_message(f"§b{name} §7looks around...{seen} §a{name} loves it here! §7This is its habitat now. §8({col}{level}§8 for a {pet['kind']})")
                a = actors.get(pet["id"])
                try:
                    if a is not None and a.dimension.name == dim.name:
                        self.hearts_later(a.id, a.dimension.name)
                except Exception:
                    pass
            else:
                player.send_message(f"§b{name} §7looks around...{seen} §7It will live here, but it is only {col}{level.lower()}§7 for a {pet['kind']}.")
                if tip:
                    player.send_message(f"§e{tip}")
            if actors.get(pet["id"]) is None:
                player.send_message(f"§8{name} isn't close right now. Bring it with /pet {name} and it will settle in.")
        player.send_message("§8Pets with a home you chose stay there when you walk away. §8/pet follow <name> lets one follow you again.")
        self.life.flush()

    def play_with(self, player, pet):
        """/pet play <name> and the Play button on a pet's page: the pet trots over, does a trick and has fun."""
        code, secs = self.life.play_with(player, pet["id"])
        name = pet["name"]
        player.send_message({
            "ok": f"§a{name} §7trots over to play!",
            "far": f"§e{name} §7is too far away to play. §8Bring it to you first with /pet {name}.",
            "busy": f"§e{name} §7is busy right now. Try again in a moment.",
            "waking": f"§e{name} §7was asleep and is waking up. Try again in a moment.",
            "sitting": f"§e{name} §7is sitting. Let it up first, then play.",
            "spawn": f"§e{name} §7can't play inside spawn.",
            "rest": f"§7{name} needs a short rest: try again in {secs} s.",
        }.get(code, f"§e{name} §7can't play right now."))

    def set_stay(self, player, chosen, stay):
        """/pet stay and /pet follow (and the button on a pet's page): a pet that lives at its home stays there when you walk away
        (it no longer follows you or teleports to you); one that follows you goes where you go."""
        done = []
        for pet in list(chosen)[:12]:
            if stay and not self.life.fam_of(pet["id"])["home"]:
                player.send_message(f"§e{pet['name']} has no home yet. §7Stand in its room and type §f/pet settle {pet['name']}§7 first.")
                continue
            self.life.set_stays(pet["id"], stay)
            done.append(pet["name"])
        if done:
            names = ", ".join(done[:6]) + (f" and {len(done) - 6} more" if len(done) > 6 else "")
            player.send_message(f"§a{names} §7" + (("live" if len(done) > 1 else "lives") + " at home now and stay there when you walk away." if stay
                                                  else ("follow" if len(done) > 1 else "follows") + " you now."))
        self.life.flush()

    def send_home(self, player, pet):
        """A pet that is close enough walks (jumps) back to its home. Home has to be loaded."""
        from endstone.level import Location
        pid = pet["id"]
        home = self.life.fam_of(pid)["home"]
        if not home:
            return player.send_message(f"§e{pet['name']} has no home yet. §7Stand where you want it and tap Set its home here.")
        uid, now = str(player.unique_id), time.time()
        wait = CALL_COOLDOWN - (now - self.called.get(uid, 0))
        if wait > 0:
            return player.send_message(f"§7Give it a moment: try again in {int(wait) + 1} s.")
        tp = getattr(self.plugin, "teleports", None)
        if tp is not None and tp.in_minigame(player):
            return player.send_message("§cYou can't send pets home during a minigame.")
        a = self.locate({pid}, player.xuid).get(pid)
        if a is None:
            return player.send_message(f"§e{pet['name']} §7is too far away to send. Bring it to you first, then send it home.")
        dim = self.plugin.server.level.get_dimension(home[0])
        if dim is None or a.dimension.name != home[0]:
            return player.send_message(f"§e{pet['name']}'s home is in {self.dim_label(home[0])}. §7Pets can't cross dimensions on their own.")
        if self.life.in_spawn(home[0], home[1], home[3]):
            return player.send_message("§cThat home is inside spawn, where pets can't go. Pick a new home.")
        from endstone_galaxylink.safety import area_loaded
        if not area_loaded(dim, home[1] - 2, home[3] - 2, home[1] + 2, home[3] + 2):
            return player.send_message(f"§e{pet['name']}'s home isn't loaded right now. §7Walk closer to it first.")
        self.called[uid] = now
        try:
            a.teleport(Location(dim, home[1], home[2], home[3]))
        except Exception:
            return player.send_message("§cIt couldn't get home just now. Try again in a moment.")
        self.note(a, pid)
        self.life.set_stays(pid, True)
        player.send_message(f"§a{pet['name']} §7is home. §8It stays there now.")

    # ---------- rename ----------
    def rename_form(self, player, pet):
        from endstone.form import ModalForm, TextInput
        pid, what = pet["id"], pet["kind"].title()

        def submit(p, data):
            try:
                import json
                raw = json.loads(data)[0] if isinstance(data, str) else data[0]
            except Exception:
                raw = ""
            uid = p.unique_id
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.rename_later(uid, pid, what, raw), delay=2)
        try:
            player.send_form(ModalForm(title=ui.app_title("pets", f"Rename {pet['name']}", "pets"), controls=[TextInput("New name", f"e.g. {self.example(what)}", pet["name"])],
                                       submit_button="Done", on_submit=submit))
        except Exception as e:
            self.plugin.logger.warning(f"Pet rename popup failed: {e}")

    def rename_later(self, uid, pid, what, raw):
        player = alive(self.plugin, uid)
        if player is None:
            return
        if not clean_name(raw):
            return
        actor = self.locate({pid}, player.xuid).get(pid)
        if actor is None:
            return player.send_message("§eYour pet has to be close by to be renamed. §7Bring it to you first, then rename it.")
        self.set_name(player, actor, what, raw)

    def set_young(self, player, pet, on):
        """Keeps a pet a baby forever (or lets it grow up). The pet has to be close enough to be found."""
        a = self.locate({pet["id"]}, player.xuid).get(pet["id"])
        if a is None:
            return player.send_message(f"§e{pet['name']} §7is too far away for that. Bring it to you first, then try again.")
        if not self.life.on_pet(a, "event entity {pet} " + ("galaxysmp:stay_young" if on else "galaxysmp:grow_now")):
            return player.send_message("§cThat needs the newest GalaxySMP add-on on the server. Ask the owner to install it.")
        try:
            if on:
                a.add_scoreboard_tag(YOUNG_TAG)
            else:
                a.remove_scoreboard_tag(YOUNG_TAG)
        except Exception:
            pass
        self.db.execute("UPDATE pet_book SET young = ? WHERE pet_id = ?", (1 if on else 0, pet["id"]))
        self.db.commit()
        try:
            self.plugin.penguins.hearts(a)
        except Exception:
            pass
        if on:
            player.send_message(f"§b{pet['name']} §7will stay little forever. §8(Type /pet to let it grow up again.)")
        else:
            player.send_message(f"§a{pet['name']} §7is growing up!")

    def locate(self, pids, xuid):
        """{pet id: actor} for the wanted pets that are loaded right now (and really belong to this owner)."""
        found = {}
        for dim in self.plugin.server.level.dimensions:
            try:
                actors = dim.actors
            except Exception:
                continue
            for a in actors:
                try:
                    if type_of(a) not in OWNABLE or not getattr(a, "is_valid", True) or getattr(a, "is_dead", False):
                        continue
                    pid = self.pid_of(a)
                    if pid in pids and owner_of(a)[0] == str(xuid):
                        found[pid] = a
                except Exception:
                    continue
        return found

    def in_spawn(self, player):
        try:
            pg = self.plugin.penguins
            l = player.location
            return any(pg.inside(area, player.dimension.name, l.x, l.z, EDGE + 2) for area in pg.spawns())
        except Exception:
            return False

    def bring(self, player, pets):
        uid, now = str(player.unique_id), time.time()
        if uid in self.fetching:
            return player.send_message("§7Your pets are still on their way…")
        wait = CALL_COOLDOWN - (now - self.called.get(uid, 0))
        if wait > 0:
            return player.send_message(f"§7Give them a moment: you can call your pets again in {int(wait) + 1} s.")
        tp = getattr(self.plugin, "teleports", None)
        if tp is not None and tp.in_minigame(player):
            return player.send_message("§cYou can't call pets during a minigame.")
        if self.in_spawn(player):
            return player.send_message("§cPets wait outside spawn (it's not safe for them there). Walk a few steps out and try again.")
        self.called[uid] = now
        wanted = {p["id"]: p for p in pets}
        found = self.locate(set(wanted), player.xuid)
        self.arrive(player, [wanted[pid] for pid in wanted if pid in found], found)
        missing = [p for pid, p in wanted.items() if pid not in found]
        if not missing:
            return
        far = [p for p in missing if p.get("dim") and p.get("x") is not None]
        for p in missing:
            if p not in far:
                player.send_message(f"§e{p['name']} §7isn't remembered yet. Go near §f{p['name']}§7 once, then §f/pet§7 will always find it.")
        if not far:
            return
        spots = {}
        for p in far:
            spots.setdefault((p["dim"], int(p["x"] // 16), int(p["z"] // 16)), []).append(p)
        from endstone_galaxylink.safety import run_cmd
        names, left = [], {}
        for i, ((dim, cx, cz), group) in enumerate(spots.items()):
            name = f"{AREA}{i}"
            ok = False
            if i < FETCH_AREAS:
                try:
                    run_cmd(self.plugin, f"tickingarea remove {name}", quiet=True)    # a leftover with the same name
                except Exception:
                    pass
                line = f"execute in {dim_cmd(dim)} run tickingarea add {(cx - 1) * 16} 0 {(cz - 1) * 16} {(cx + 2) * 16 - 1} 0 {(cz + 2) * 16 - 1} {name} true"
                try:
                    ok = run_cmd(self.plugin, line, quiet=True)
                except Exception:
                    ok = False
            if ok:
                names.append(name)
                left.update({p["id"]: p for p in group})
            else:
                for p in group:
                    player.send_message(f"§c{p['name']} is too far away to reach right now. §7Try again in a moment, or walk closer.")
        if not left:
            return self.clean_areas(names)
        self.fetching.add(uid)
        player.send_message("§7Calling " + ", ".join(f"§f{p['name']}§7" for p in left.values()) + " from far away…")
        self.fetch_step(player, left, names, 0)

    def fetch_step(self, player, left, names, step):
        """Looks for pets whose area was just loaded. Tries a couple of times, then gives up and unloads the area."""
        def run():
            try:
                if not player.is_valid:
                    return self.finish_fetch(player, names)
                found = self.locate(set(left), player.xuid)
                if found:
                    self.arrive(player, [left[pid] for pid in found], found)
                    for pid in found:
                        left.pop(pid, None)
                if left and step + 1 < len(FETCH_TRIES):
                    return self.fetch_step(player, left, names, step + 1)
                for p in left.values():
                    player.send_message(f"§c{p['name']} wasn't where it was last seen. §7It may have wandered off. Walk around the area to find it.")
            except Exception as e:
                self.plugin.logger.warning(f"/pet fetch failed: {e}")
            self.finish_fetch(player, names)
        delay = FETCH_TRIES[step] - (FETCH_TRIES[step - 1] if step else 0)
        self.plugin.server.scheduler.run_task(self.plugin, run, delay=delay)

    def finish_fetch(self, player, names):
        self.fetching.discard(str(player.unique_id))
        self.clean_areas(names)

    def clean_areas(self, names=None):
        from endstone_galaxylink.safety import run_cmd
        for name in (names if names is not None else [f"{AREA}{i}" for i in range(FETCH_AREAS)]):
            try:
                run_cmd(self.plugin, f"tickingarea remove {name}", quiet=True)
            except Exception:
                pass

    def arrive(self, player, pets, found):
        """Moves the found pets next to the player, in a little fan in front of them."""
        import math
        from endstone.level import Location
        if not pets:
            return 0
        uid = str(player.unique_id)
        l = player.location
        n, count, followed = len(pets), 0, []
        for i, pet in enumerate(pets):
            a = found.get(pet["id"])
            try:
                if a is None or not a.is_valid:
                    continue
                if a.dimension.name != player.dimension.name:
                    player.send_message(f"§e{pet['name']} §7is in {self.dim_label(a.dimension.name)}. Go there to bring it to you.")
                    continue
                if self.on_shoulder.get(uid) == a.id:
                    player.send_message(f"§b{pet['name']} §7is already on your shoulder.")
                    continue
                yaw = math.radians(getattr(l, "yaw", 0.0) + (i - (n - 1) / 2) * 40)
                x, z = l.x - math.sin(yaw) * 1.8, l.z + math.cos(yaw) * 1.8
                a.teleport(Location(player.dimension, x, l.y, z))
                self.note(a, pet["id"])
                count += 1
                if self.life.stays_home(self.life.fam_of(pet["id"])):
                    self.life.set_stays(pet["id"], False)          # you called it: it follows you until it is sent home
                    followed.append(pet["name"])
                self.hearts_later(a.id, a.dimension.name)
            except Exception as e:
                self.plugin.logger.warning(f"/pet couldn't move {pet['name']}: {e}")
        if count:
            names = [p["name"] for p in pets if found.get(p["id"]) is not None]
            player.send_message("§aHere " + ("they come" if count > 1 else "it comes") + f": §f{', '.join(names[:6])}" + (f" and {len(names) - 6} more" if len(names) > 6 else "") + "§a!")
        if followed:
            player.send_message(f"§8{', '.join(followed[:4])} {'follow' if len(followed) > 1 else 'follows'} you now. Open /pet and tap Send home to let {'them' if len(followed) > 1 else 'it'} live at home again.")
        return count

    def hearts_later(self, aid, dim_name):
        """A few hearts over a pet a moment from now (a fresh look at it, in case it has gone)."""
        def show():
            a = find_actor(self.plugin, aid, dim_name)
            if a is not None:
                self.plugin.penguins.hearts(a)
        self.plugin.server.scheduler.run_task(self.plugin, show, delay=3)

    @staticmethod
    def dim_label(name):
        n = str(name).lower()
        return "the Nether" if "nether" in n else "the End" if "end" in n else "the Overworld"

    # ---------- names ----------
    def ask_name(self, player, actor, what, baby=False):
        """A popup to name the pet. Closing it keeps the pet nameless (you can name it later with a name tag).
        Only the pet's id is kept while the popup is open: the pet may wander off, die or unload before the player
        finishes typing, and touching a pet that is gone can crash the whole server."""
        try:
            aid, dim_name, pid = actor.id, actor.dimension.name, self.pid_of(actor)
        except Exception:
            return
        uid = player.unique_id

        def show():
            p = alive(self.plugin, uid)
            if p is None or find_actor(self.plugin, aid, dim_name) is None:
                return
            from endstone.form import ModalForm, TextInput
            label = f"What would you like to name your {'baby ' if baby else ''}{what}?"

            def submit(pl, data):
                try:
                    import json
                    raw = json.loads(data)[0] if isinstance(data, str) else data[0]
                except Exception:
                    raw = ""
                # not inside the form reply itself: the change is made a moment later, on a fresh look at the pet
                self.plugin.server.scheduler.run_task(
                    self.plugin, lambda: self.set_name_later(uid, aid, dim_name, pid, what, raw, baby), delay=2)
            try:
                p.send_form(ModalForm(title=ui.app_title("pets", f"Name your {'baby ' if baby else ''}{what}", "pets"),
                                      controls=[TextInput(label, f"e.g. {self.example(what)}", "")],
                                      submit_button="Done", on_submit=submit))
            except Exception as e:
                self.plugin.logger.warning(f"Pet name popup failed: {e}")
        # a moment later, so the taming hearts show first
        self.plugin.server.scheduler.run_task(self.plugin, show, delay=12)

    def set_name_later(self, uid, aid, dim_name, pid, what, raw, baby=False):
        """The naming popup was answered: find the pet again (by its game id, or else by its pet-list id) and name it."""
        player = alive(self.plugin, uid)
        if player is None:
            return
        actor = find_actor(self.plugin, aid, dim_name)
        if actor is None and pid:
            actor = self.locate({pid}, player.xuid).get(pid)       # it was replaced by a new body (growing up, a new area)
        try:
            if actor is not None and owner_of(actor)[0] != str(player.xuid):
                actor = None
        except Exception:
            actor = None
        if actor is None:
            player.send_message(f"§7Your {what.lower()} wandered off before it got its name. §fRename it from §b/pet§f when it is back with you.")
            return
        self.set_name(player, actor, what, raw, baby)

    @staticmethod
    def example(what):
        return {"Dumpling": "Bao", "Blub": "Bubbles", "Penguin": "Pebble", "Bunny": "Clover"}.get(what, "Buddy")

    def set_name(self, player, actor, what, raw, baby=False):
        name = clean_name(raw)
        if not name:
            return
        filt = getattr(self.plugin, "chatfilter", None)
        try:
            if filt is not None and filt.bad_spans(name):
                player.send_message("§cPlease pick a different name.")
                return self.ask_name(player, actor, what, baby)
        except Exception:
            pass
        try:
            if not actor.is_valid:
                return
            actor.name_tag = name
        except Exception:
            return
        self.remember(actor, player.xuid, what, name)
        player.send_message(f"§aSay hi to §f{name}§a, your {what.lower()}!")
        player.send_message(f"§7Tip: type §f/pet§7 and tap §f{name}§7 to set its home. Pets get used to a place they like." + (" You can also keep it little forever there." if baby else ""))

    # ---------- babies ----------
    def on_spawn(self, event):
        """A pet just appeared: if it's next to two pets with the same owner, it's their baby."""
        try:
            if type_of(event.actor) in OWNABLE:
                self.waiting.append((time.time(), event.actor.id, event.actor.dimension.name))   # its id, not the object: it is looked up fresh later
        except Exception:
            pass

    def check_babies(self):
        if not self.waiting:
            return
        now = time.time()
        ready, self.waiting = [w for w in self.waiting if now - w[0] >= 0.4], [w for w in self.waiting if now - w[0] < 0.4]
        ready, self.waiting = ready[:4], ready[4:] + self.waiting      # a few per look (each one looks through a world's mobs)
        for _, aid, dim_name in ready:
            try:
                baby = find_actor(self.plugin, aid, dim_name)
                if baby is None or owner_of(baby)[0]:
                    continue
                kind = type_of(baby)
                b = baby.location
                owners = {}
                for a in baby.dimension.actors:
                    if a is baby or type_of(a) != kind:
                        continue
                    l = a.location
                    if (l.x - b.x) ** 2 + (l.y - b.y) ** 2 + (l.z - b.z) ** 2 > 36:
                        continue
                    xuid, name = owner_of(a)
                    if xuid:
                        owners.setdefault(xuid, []).append(name)
                for xuid, names in owners.items():
                    if len(names) >= 2:
                        baby.add_scoreboard_tag(OWNER_TAG + xuid)
                        baby.add_scoreboard_tag(NAME_TAG + (names[0] or "").replace(" ", "_"))
                        self.plugin.penguins.hearts(baby)
                        self.remember(baby, xuid, OWNABLE[kind][0])
                        owner = next((p for p in self.plugin.server.online_players if str(p.xuid) == xuid), None)
                        if owner is not None:
                            what = OWNABLE[kind][0]
                            owner.send_message(f"§dYour {plural(what)} had a baby!")
                            self.ask_name(owner, baby, what, baby=True)
                        break
            except Exception:
                continue

    # ---------- your own pet: crouch + tap ----------
    def on_owner_tap(self, player, actor, kind):
        """Pet Food, Shampoo or a Toy Ball (petcare.py); crouch + tap your Blub: on or off your shoulder. True when it handled the tap."""
        try:
            from endstone_galaxylink.money import item_id
            hand = player.inventory.item_in_main_hand
            held = item_id(hand) if hand is not None else None
        except Exception:
            held = None
        if held in (PC.FOOD, PC.SHAMPOO, PC.BALL):
            return self.care.on_pet_tap(player, actor, held)
        if kind != "galaxysmp:blub" or not player.is_sneaking:
            return False
        uid = str(player.unique_id)
        server = self.plugin.server
        sender = server.command_sender
        try:
            actor.add_scoreboard_tag(LIFT_TAG)
            if self.on_shoulder.get(uid) == actor.id:
                server.dispatch_command(sender, f"ride @e[tag={LIFT_TAG}] stop_riding")
                self.on_shoulder.pop(uid, None)
                player.send_message("§bYour blub hops down.")
            else:
                server.dispatch_command(sender, f"ride @e[tag={LIFT_TAG}] start_riding {quote(player.name)} teleport_rider")
                self.on_shoulder[uid] = actor.id
                player.send_message("§bYour blub hops onto your shoulder! Crouch + tap it again to put it down.")
        except Exception:
            pass
        finally:
            try:
                actor.remove_scoreboard_tag(LIFT_TAG)
            except Exception:
                pass
        return True

    def on_quit(self, player):
        uid = str(player.unique_id)
        for d in (self.bounced, self.landing, self.on_shoulder, self.called):
            d.pop(uid, None)
        self.fetching.discard(uid)
        try:
            self.scan(only=str(player.xuid))     # their pets stay where they are: remember the spot
            self.life.flush()
        except Exception:
            pass

    # ---------- dumpling bounce ----------
    def tick(self):
        """Every few ticks: players standing on a dumpling get bounced up (boing!)."""
        self.check_babies()
        try:
            self.life.tick()        # play, ledges, falls
        except Exception as e:
            self.plugin.logger.warning(f"Pet life failed: {e}")
        now = time.time()
        if not self.cleaned:        # a crash may have left a pet-finding area behind
            self.cleaned = True
            self.clean_areas()
        if now - self.scanned >= SCAN_EVERY:
            self.scanned = now
            self.scan()
            for xuid in list(self.unsynced):        # the website missed a change to someone's pet list: tell it again
                self.sync(xuid)
        if now < self.no_dumplings_until:   # none anywhere last time: look again in a couple of seconds
            return
        server = self.plugin.server
        players = [p for p in list(server.online_players) if now - self.bounced.get(str(p.unique_id), 0) >= BOUNCE_COOLDOWN]
        if not players:
            return
        # each world's dumplings are found once per check (not once per player): looking through every entity is slow
        spots = {}
        for p in players:
            try:
                dim = p.dimension
                if dim.name not in spots:
                    spots[dim.name] = [a.location for a in dim.actors if type_of(a) == "galaxysmp:dumpling"]
                l = p.location
                for d in spots[dim.name]:
                    dy = l.y - d.y
                    if abs(l.x - d.x) < 0.55 and abs(l.z - d.z) < 0.55 and 0.25 < dy < 0.9:
                        self.bounce(p, d)
                        break
            except Exception:
                continue
        if not any(spots.values()):
            self.no_dumplings_until = now + 2

    def bounce(self, p, where):
        uid = str(p.unique_id)
        now = time.time()
        self.bounced[uid] = now
        self.landing[uid] = now + SAFE_LANDING
        server = self.plugin.server
        sender = server.command_sender
        name = quote(p.name)
        try:
            server.dispatch_command(sender, f"effect {name} levitation 1 28 true")
            server.dispatch_command(sender, f"execute as {name} at @s run playsound mob.slime.jump @s ~ ~ ~ 1 0.7")
            server.dispatch_command(sender, f"execute in {dim_cmd(p.dimension.name)} run particle minecraft:villager_happy {where.x:.2f} {where.y + 0.6:.2f} {where.z:.2f}")
        except Exception:
            return
        # a short hop of levitation is the "boing"; then it's switched off so you fall back down
        server.scheduler.run_task(self.plugin, lambda: server.dispatch_command(sender, f"effect {name} levitation 0") if p.is_valid else None, delay=5)

    def on_damage(self, event):
        """No fall damage after a dumpling bounce. Returns True when it cancelled the damage."""
        try:
            victim = event.actor
            if not hasattr(victim, "xuid"):
                return False
            if "fall" in str(event.damage_source.type).lower() and self.landing.get(str(victim.unique_id), 0) > time.time():
                event.is_cancelled = True
                return True
        except Exception:
            pass
        return False
