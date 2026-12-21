"""Arcade minigames in the Minigame Center: Spleef, Boat Races and Elytra Races.

Nobody has to host these: players join from the Minigame Center (or /minigames) and a game starts by itself.

  Waiting   Joining puts you on the list. Once enough players are on it (Spleef 2, a race 1), the game starts
            LOBBY_SECONDS later; more players can join until then. One player alone in a race races the clock.
  Start     Your items, armour and game mode are put away (given back afterwards, also after a disconnect or a
            restart) and you're sent to the start. COUNTDOWN seconds later: Go!
  Spleef    Everyone gets a diamond shovel on the top snow floor. Dig the snow under the others; fall through both
            floors (into the water) and you're out. The last one standing wins. Nobody can be hurt.
  Races     Fly (Elytra Race: elytra and rockets) or drive (Boat Race: your own boat) through every checkpoint in order,
            for the course's number of laps. Your next checkpoint sparkles and the distance to it is above the hotbar.
            Out of your boat, or landed, for OFF_SECONDS: back to your last checkpoint. The race ends AFTER_FIRST
            seconds after the winner finishes (or at the course's time limit). Best times are kept per course.
  Prizes    Admins can set a prize (paid by the server) for the winner. It's only paid when 2 or more players took part.
Only a few commands work during a game; /leave leaves it (back to where you were, with your things).

Admins set up the Spleef arena (built by the plugin where they stand) and the race courses (a start and checkpoints
where they stand; they build the track, rings or arches themselves) in Minigame Center > Minigame Staff >
Set up minigames.
"""

import json
import math
import random
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money
from endstone_galaxylink import ui

# ---------- Spleef ----------
SPLEEF_W = 25              # inside of the arena (25 x 25)
SPLEEF_H = 18              # wall height above the base
LAYERS = (12, 6)           # the two snow floors, blocks above the base
OUT_Y = 4                  # below base + 4 (in the water): out
SPLEEF_MIN, SPLEEF_MAX = 2, 16
SPLEEF_MINUTES = 5
FLOOR = "snow"             # snow block ("minecraft:snow"); thin snow is "snow_layer"

# ---------- races ----------
RACE_MAX = 12
KINDS = {"boat": "Boat Race", "elytra": "Elytra Race"}
RADII = [4, 6, 8, 12, 16]
ROCKETS = [0, 3, 5, 10, 16, 32]
LAPS = [1, 2, 3, 5]
RACE_MINUTES = [5, 10, 15, 20]
AFTER_FIRST = 60
OFF_SECONDS = 3

# ---------- everything ----------
LOBBY_SECONDS = 30
COUNTDOWN = 5
PRIZES = [0, 50, 100, 250, 500, 1000]   # dollars, for the winner
TICK = 0.25                             # tick() runs every 5 game ticks
ALLOWED_COMMANDS = {"leave", "msg", "tell", "w", "r", "dm", "me", "guide", "help", "report", "support", "helpme", "minigames"}
BOAT_TAG = "gsmp_raceboat"
INBOAT_TAG = "gsmp_inboat"


def spot_of(p):
    l = p.location
    return {"dim": p.dimension.name, "x": l.x, "y": l.y, "z": l.z, "yaw": l.yaw, "pitch": l.pitch}


def clock(sec):
    m, s = divmod(max(0.0, sec), 60)
    return f"{int(m)}:{s:04.1f}"


def yaw_towards(a, b):
    """Minecraft yaw for looking from spot a to spot b."""
    return math.degrees(math.atan2(-(b["x"] - a["x"]), b["z"] - a["z"]))


def seg_dist(p0, p1, c):
    """Distance from point c to the segment p0 -> p1 (all (x, y, z))."""
    d = [p1[i] - p0[i] for i in range(3)]
    w = [c[i] - p0[i] for i in range(3)]
    dd = sum(v * v for v in d)
    t = 0.0 if dd == 0 else max(0.0, min(1.0, sum(d[i] * w[i] for i in range(3)) / dd))
    return math.dist([p0[i] + d[i] * t for i in range(3)], c)


def quoted(name):
    return '"' + str(name).replace('"', "") + '"'


class Arcade:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = self.eco.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS arcade_saved (xuid TEXT PRIMARY KEY, data TEXT);
            CREATE TABLE IF NOT EXISTS race_times (course TEXT, xuid TEXT, name TEXT, best REAL, races INTEGER DEFAULT 0,
                                                   wins INTEGER DEFAULT 0, at REAL, PRIMARY KEY (course, xuid));
        """)
        self.db.commit()
        self.cfg = self.eco.get_config("arcade") or {}
        self.cfg.setdefault("spleef", {})
        self.cfg.setdefault("courses", {})
        self.games = {}    # "spleef" / "race:<course id>" -> game
        if self.keep_for_later not in money.GIVE_HOOKS:
            money.GIVE_HOOKS.append(self.keep_for_later)

    def save_cfg(self):
        self.eco.set_config("arcade", self.cfg)

    def recover(self):
        """At start: boats left from a race that was on when the server stopped go away (players get their things back
        when they join)."""
        self.cmd(f"kill @e[type=boat,tag={BOAT_TAG}]")

    # ---------- helpers ----------
    def online(self, uid):
        return next((p for p in self.plugin.server.online_players if str(p.unique_id) == str(uid)), None)

    def online_xuid(self, xuid):
        return next((p for p in self.plugin.server.online_players if str(p.xuid) == str(xuid)), None)

    def broadcast(self, text):
        for p in list(self.plugin.server.online_players):
            p.send_message(text)

    def cmd(self, line, dim=None):
        from endstone_galaxylink.safety import run_cmd
        if dim is not None:
            from endstone_galaxylink.plots import dim_cmd
            line = f"execute in {dim_cmd(dim)} run {line}"
        try:
            run_cmd(self.plugin, line, quiet=True)
        except Exception:
            pass

    def teleport(self, player, s):
        from endstone.level import Location
        try:
            dim = self.plugin.server.level.get_dimension(s["dim"])
        except Exception:
            dim = player.dimension
        player.teleport(Location(dim, float(s["x"]), float(s["y"]), float(s["z"]), float(s.get("pitch", 0.0)), float(s.get("yaw", 0.0))))

    @staticmethod
    def sound(p, name="note.pling", pitch=1.0):
        try:
            p.play_sound(p.location, name, 1.0, pitch)
        except Exception:
            pass

    def game_of(self, player):
        uid = str(player.unique_id)
        return next((g for g in self.games.values() if uid in g["players"]), None)

    def playing(self, player):
        """In a Spleef game or a race right now (not just waiting for one, and not out)."""
        g = self.game_of(player)
        return g is not None and g["phase"] != "lobby" and not g["players"][str(player.unique_id)].get("out")

    def busy_elsewhere(self, player):
        """In Bedwars, PvP, a dungeon, the Giant Hunt or a Build Contest."""
        for name in ("bedwars", "pvp", "dungeons"):
            part = getattr(self.plugin, name, None)
            try:
                if part is not None and part.playing(player):
                    return True
            except Exception:
                pass
        giant = getattr(self.plugin, "giant", None)
        try:
            if giant is not None and str(player.unique_id) in ((giant.hunt.game or {}).get("players") or {}):
                return True
        except Exception:
            pass
        bc = getattr(self.plugin, "buildcontest", None)
        try:
            if bc is not None and (bc.building(player) or bc.has_saved(player)):
                return True
        except Exception:
            pass
        return False

    def label(self, key):
        if key == "spleef":
            return "Spleef"
        c = self.course(key)
        return f"{c['name']} ({KINDS[c['kind']]})" if c else "Race"

    def course(self, key):
        return self.cfg["courses"].get(key.split(":", 1)[1]) if key.startswith("race:") else None

    # ---------- Spleef arena ----------
    def spleef_ready(self):
        s = self.cfg["spleef"]
        return bool(s.get("arena") and s.get("built"))

    def arena(self):
        a = self.cfg["spleef"]["arena"]
        return a["dim"], a["x"], a["y"], a["z"]

    def in_spleef(self, dim, x, y, z):
        if not self.cfg["spleef"].get("arena"):
            return False
        d, ox, oy, oz = self.arena()
        return str(dim).lower() == str(d).lower() and ox <= x <= ox + SPLEEF_W + 1 and oz <= z <= oz + SPLEEF_W + 1 and oy <= y <= oy + SPLEEF_H + 1

    def build_spleef(self, player):
        l = player.location
        self.cfg["spleef"].update({"arena": {"dim": player.dimension.name, "x": int(l.x // 1), "y": int(l.y // 1) - 1, "z": int(l.z // 1)},
                                   "built": False})
        self.save_cfg()
        d, ox, oy, oz = self.arena()
        e = SPLEEF_W + 1
        self.cmd(f"fill {ox} {oy} {oz} {ox + e} {oy + SPLEEF_H} {oz + e} glass", d)
        self.cmd(f"fill {ox + 1} {oy + 1} {oz + 1} {ox + SPLEEF_W} {oy + SPLEEF_H} {oz + SPLEEF_W} air", d)
        self.cmd(f"fill {ox + 1} {oy + 1} {oz + 1} {ox + SPLEEF_W} {oy + 1} {oz + SPLEEF_W} water", d)
        self.refill()
        self.cfg["spleef"]["built"] = True
        self.save_cfg()
        player.send_message("§a§lThe Spleef arena is built! §r§7Players can now play Spleef from the Minigame Center.")

    def refill(self):
        if not self.cfg["spleef"].get("arena"):
            return
        d, ox, oy, oz = self.arena()
        for h in LAYERS:
            self.cmd(f"fill {ox + 1} {oy + h} {oz + 1} {ox + SPLEEF_W} {oy + h} {oz + SPLEEF_W} {FLOOR}", d)
        self.cmd(f"kill @e[type=item,x={ox},y={oy},z={oz},dx={SPLEEF_W + 1},dy={SPLEEF_H},dz={SPLEEF_W + 1}]", d)

    def spleef_spots(self, n):
        d, ox, oy, oz = self.arena()
        cx, cz = ox + 1 + SPLEEF_W / 2, oz + 1 + SPLEEF_W / 2
        out = []
        for i in range(n):
            ang = math.tau * i / max(1, n)
            x, z = cx + math.cos(ang) * 8, cz + math.sin(ang) * 8
            out.append({"dim": d, "x": x, "y": oy + LAYERS[0] + 1, "z": z, "yaw": yaw_towards({"x": x, "z": z}, {"x": cx, "z": cz}), "pitch": 0.0})
        return out

    def spleef_watch_spot(self):
        d, ox, oy, oz = self.arena()
        return {"dim": d, "x": ox + 1 + SPLEEF_W / 2, "y": oy + SPLEEF_H + 1, "z": oz - 0.5, "yaw": 0.0, "pitch": 45.0}

    # ---------- the menus ----------
    def menu_buttons(self, form, player):
        """The Spleef and Races buttons in the Minigame Center."""
        form.add_button(ui.button("Spleef", self.status("spleef") if self.spleef_ready() else "coming soon", "§b"),
                        icon="textures/ui/gsmp_mi_shovel", on_click=self.spleef_menu)
        n = len(self.ready_courses())
        live = [g for k, g in self.games.items() if k.startswith("race:")]
        sub = (f"{len(live)} race{'s' if len(live) != 1 else ''} on" if live else f"{n} course{'s' if n != 1 else ''}") if n else "coming soon"
        form.add_button(ui.button("Races", f"Boat and elytra · {sub}", "§e"), icon="textures/ui/gsmp_mi_timer", on_click=self.races_menu)

    def status(self, key):
        g = self.games.get(key)
        if g is None:
            return "Join to start a game"
        if g["phase"] == "lobby":
            n = len(g["players"])
            if g.get("starts"):
                return f"{n} waiting · starts in {max(0, int(g['starts'] - time.time()))}s"
            return f"{n} waiting · needs {self.min_players(key) - n} more"
        return "game running"

    def min_players(self, key):
        return SPLEEF_MIN if key == "spleef" else 1

    def max_players(self, key):
        return SPLEEF_MAX if key == "spleef" else RACE_MAX

    def back_to_center(self, p):
        mg = getattr(self.plugin, "minigames", None)
        if mg is not None:
            mg.open(p)

    def spleef_menu(self, player):
        if not self.spleef_ready():
            return player.send_message("§7Spleef is coming soon: the arena isn't built yet.")
        s = self.cfg["spleef"]
        prize = f"\nPrize for the winner: §a${s['prize']}§r §7(2+ players)" if s.get("prize") else ""
        form = ActionForm(title=ui.title("Spleef", "play"), content=ui.intro(
            "Everyone gets a shovel on a snow floor. Dig the snow under the others: fall through both floors and you're out. "
            f"The last one standing wins.{prize}\n§7{self.status('spleef')}"))
        self._join_buttons(form, player, "spleef")
        g = self.games.get("spleef")
        if g is not None and g["phase"] != "lobby":
            form.add_button(ui.button("Watch", "Go to the stands"), icon="textures/ui/gsmp_mi_watch",
                            on_click=lambda p: self.watch(p, "spleef"))
        ui.back(form, self.back_to_center)
        player.send_form(form)

    def _join_buttons(self, form, player, key):
        g = self.games.get(key)
        uid = str(player.unique_id)
        if g is not None and uid in g["players"]:
            form.add_button(ui.button("Leave", "Drop out of this game"), icon="textures/ui/gsmp_mi_door", on_click=self.leave)
        elif g is None or g["phase"] == "lobby":
            form.add_button(ui.button("Join", "Your items are put away and given back after"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p: self.join(p, key))
        else:
            form.add_button(ui.button("Game running", "Join the next one when it's over"), icon="textures/ui/gsmp_mi_timer",
                            on_click=lambda p: self.join(p, key))

    def ready_courses(self):
        return {cid: c for cid, c in self.cfg["courses"].items() if c.get("start") and c.get("checkpoints")}

    def races_menu(self, player):
        courses = sorted(self.ready_courses().items(), key=lambda kv: kv[1]["name"].lower())
        form = ActionForm(title=ui.title("Races", "play"), content=ui.intro(
            "Drive a boat or fly with an elytra through every checkpoint. Race others, or race the clock on your own."
            if courses else "No race courses yet. They're coming soon!"))
        for cid, c in courses:
            form.add_button(ui.button(c["name"], f"{KINDS[c['kind']]} · {self.status('race:' + cid)}"),
                            icon="textures/ui/gsmp_mi_timer" if c["kind"] == "boat" else "textures/ui/gsmp_mi_up",
                            on_click=lambda p, cid=cid: self.course_menu(p, cid))
        ui.back(form, self.back_to_center)
        player.send_form(form)

    def top(self, cid, n=5):
        return self.db.execute("SELECT name, best FROM race_times WHERE course = ? AND best IS NOT NULL ORDER BY best LIMIT ?", (cid, n)).fetchall()

    def mine(self, cid, xuid):
        r = self.db.execute("SELECT best, races, wins FROM race_times WHERE course = ? AND xuid = ?", (cid, str(xuid))).fetchone()
        return r

    def course_menu(self, player, cid):
        c = self.cfg["courses"].get(cid)
        if not c:
            return self.races_menu(player)
        key = "race:" + cid
        laps = c.get("laps", 1)
        lines = [f"§l{c['name']}§r · {KINDS[c['kind']]}",
                 f"§7{len(c['checkpoints'])} checkpoint{'s' if len(c['checkpoints']) != 1 else ''}" + (f", {laps} laps" if laps > 1 else "")
                 + (f", {c.get('rockets', 0)} rockets" if c["kind"] == "elytra" else "")
                 + (f" · Prize §a${c['prize']}§7 for the winner (2+ players)" if c.get("prize") else ""), ""]
        rows = self.top(cid)
        lines += [f"§e#{i + 1} §f{n} §7{clock(t)}" for i, (n, t) in enumerate(rows)] or ["§7No best times yet. Be the first!"]
        me = self.mine(cid, player.xuid)
        if me and me[0]:
            lines += ["", f"Your best: §b{clock(me[0])}§r · {me[1]} race{'s' if me[1] != 1 else ''}, {me[2]} win{'s' if me[2] != 1 else ''}"]
        lines += ["", f"§7{self.status(key)}"]
        form = ActionForm(title=ui.title(c["name"], "play"), content="\n".join(lines))
        self._join_buttons(form, player, key)
        g = self.games.get(key)
        if g is not None and g["phase"] != "lobby":
            form.add_button(ui.button("Watch", "Go to the start"), icon="textures/ui/gsmp_mi_watch", on_click=lambda p: self.watch(p, key))
        ui.back(form, self.races_menu)
        player.send_form(form)

    def watch(self, player, key):
        if self.game_of(player) is not None or self.busy_elsewhere(player):
            return player.send_message("§cYou're in a game right now.")
        tp = getattr(self.plugin, "teleports", None)
        if tp is not None:
            tp.back[str(player.unique_id)] = spot_of(player)
        if key == "spleef":
            if self.spleef_ready():
                self.teleport(player, self.spleef_watch_spot())
        else:
            c = self.course(key)
            if c:
                self.teleport(player, c["start"])
        player.send_message("§7Watching. §8(/back takes you back)")

    # ---------- joining ----------
    def join(self, player, key):
        uid = str(player.unique_id)
        if key == "spleef" and not self.spleef_ready():
            return player.send_message("§cSpleef isn't set up yet.")
        if key != "spleef" and not (self.course(key) and self.course(key).get("checkpoints")):
            return player.send_message("§cThat race course isn't ready.")
        if self.busy_elsewhere(player):
            return player.send_message("§cFinish your other game first.")
        cur = self.game_of(player)
        if cur is not None:
            if cur["key"] == key:
                return player.send_message("§7You're already in. §f/leave§7 to drop out.")
            if cur["phase"] != "lobby":
                return player.send_message("§cYou're in another game. §f/leave§7 it first.")
            self._drop_from_lobby(player, cur)
        g = self.games.get(key)
        if g is not None and g["phase"] != "lobby":
            return player.send_message(f"§e{self.label(key)} is already running. §7Join the next one when it's over.")
        if g is None:
            g = self.games[key] = {"key": key, "kind": "spleef" if key == "spleef" else self.course(key)["kind"], "phase": "lobby",
                                   "players": {}, "starts": None}
        if len(g["players"]) >= self.max_players(key):
            return player.send_message("§cThis game is full. Try the next one!")
        g["players"][uid] = {"name": player.name, "xuid": str(player.xuid)}
        n = len(g["players"])
        if g["starts"] is None and n >= self.min_players(key):
            g["starts"] = time.time() + LOBBY_SECONDS
            self.broadcast(f"§b§l{self.label(key)}§r§b starts in {LOBBY_SECONDS} seconds! §7Join from the Minigame Center (/minigames).")
        left = int(g["starts"] - time.time()) if g["starts"] else None
        player.send_message(f"§aYou're in {self.label(key)}! §7" + (f"It starts in {left}s." if left is not None else
                            f"It starts once {self.min_players(key) - n} more player{'s' if self.min_players(key) - n != 1 else ''} join.")
                            + " Stay where you are. §f/leave§7 to drop out.")
        for o in self.everyone(g):
            if o is not player:
                o.send_message(f"§7{player.name} joined {self.label(key)} ({n} players).")
        if key == "spleef" and n == 1:
            self.broadcast(f"§b{player.name} wants to play §lSpleef§r§b! §7Join from the Minigame Center (/minigames).")

    def _drop_from_lobby(self, player, g):
        g["players"].pop(str(player.unique_id), None)
        if not g["players"]:
            self.games.pop(g["key"], None)
        elif len(g["players"]) < self.min_players(g["key"]):
            g["starts"] = None

    def leave(self, player):
        """/leave (and the Leave button). True if they were in a game."""
        g = self.game_of(player)
        if g is None:
            return False
        if g["phase"] == "lobby":
            self._drop_from_lobby(player, g)
            player.send_message(f"§7You left {self.label(g['key'])}.")
            return True
        st = g["players"][str(player.unique_id)]
        if st.get("out"):
            g["players"].pop(str(player.unique_id), None)
            return True
        self.out(g, player, "left")
        return True

    def everyone(self, g):
        out = []
        for uid in list(g["players"]):
            p = self.online(uid)
            if p is not None:
                out.append(p)
        return out

    # ---------- starting ----------
    def begin(self, g):
        key = g["key"]
        here = {}
        for uid in list(g["players"]):
            p = self.online(uid)
            if p is not None and not self.busy_elsewhere(p) and not getattr(p, "is_dead", False):
                here[uid] = p
            else:
                g["players"].pop(uid, None)
        if len(here) < self.min_players(key) or (key != "spleef" and not self.course(key)):
            for p in here.values():
                p.send_message(f"§7{self.label(key)} needs at least {self.min_players(key)} players. Maybe next time!")
            self.games.pop(key, None)
            return
        if key == "spleef":
            self.refill()
            spots = self.spleef_spots(len(here))
        else:
            spots = self.grid(self.course(key), len(here))
        for i, (uid, p) in enumerate(here.items()):
            st = g["players"][uid]
            st.update({"spot": spots[i], "out": False, "next": 0, "lap": 0, "off": 0.0, "time": None})
            self.save_player(p)
            from endstone import GameMode
            p.game_mode = GameMode.ADVENTURE
            self.teleport(p, spots[i])
            st["pos"] = (spots[i]["x"], spots[i]["y"], spots[i]["z"])
            p.send_title(f"§b{self.label(key)}", f"§7Starting in {COUNTDOWN}...")
        g.update({"phase": "countdown", "go": time.time() + COUNTDOWN, "started_with": len(here), "finished": []})

    def grid(self, c, n):
        """Start places: rows of 4 side by side behind the start, facing the first checkpoint."""
        s = c["start"]
        yaw = yaw_towards(s, c["checkpoints"][0]) if c.get("checkpoints") else s.get("yaw", 0.0)
        fx, fz = -math.sin(math.radians(yaw)), math.cos(math.radians(yaw))   # forwards
        rx, rz = -fz, fx                                                     # sideways
        gap = 3.0 if c["kind"] == "boat" else 2.0
        out = []
        for i in range(n):
            row, col = divmod(i, 4)
            side = (col - 1.5) * gap
            out.append({"dim": s["dim"], "x": s["x"] + rx * side - fx * row * gap, "y": s["y"], "z": s["z"] + rz * side - fz * row * gap,
                        "yaw": yaw, "pitch": 0.0})
        return out

    def go(self, g):
        from endstone import GameMode
        key = g["key"]
        now = time.time()
        g.update({"phase": "live", "t0": now})
        if key == "spleef":
            g["ends"] = now + SPLEEF_MINUTES * 60
        else:
            c = self.course(key)
            g["ends"] = now + c.get("minutes", 10) * 60
        for uid, st in g["players"].items():
            p = self.online(uid)
            if p is None or st.get("out"):
                continue
            self.teleport(p, st["spot"])
            st["pos"] = (st["spot"]["x"], st["spot"]["y"], st["spot"]["z"])
            if key == "spleef":
                p.game_mode = GameMode.SURVIVAL
                self.give_kit(p, "spleef")
                p.send_title("§a§lGo!", "§7Dig the snow under the others")
            else:
                c = self.course(key)
                self.give_kit(p, c["kind"], c.get("rockets", 0))
                if c["kind"] == "boat":
                    self.new_boat(p, st["spot"])
                p.send_title("§a§lGo!", "§7Through every checkpoint in order")
            self.sound(p, "note.pling", 2.0)
        if key != "spleef":
            c = self.course(key)
            tip = "Get out of your boat to go back to your last checkpoint." if c["kind"] == "boat" else \
                  "Land, and you go back to your last checkpoint."
            for p in self.everyone(g):
                p.send_message(f"§e§l{c['name']}§r§e: Go! §7Your next checkpoint sparkles. {tip} §f/leave§7 to drop out.")

    def give_kit(self, p, kind, rockets=0):
        from endstone.inventory import ItemStack
        inv = p.inventory
        try:
            if kind == "spleef":
                inv.set_item(0, ItemStack("minecraft:diamond_shovel", 1))
            elif kind == "elytra":
                inv.chestplate = ItemStack("minecraft:elytra", 1)
                if rockets:
                    inv.set_item(0, ItemStack("minecraft:firework_rocket", rockets))
        except Exception as ex:
            self.plugin.logger.warning(f"Arcade: couldn't give {p.name} their {kind} kit: {ex}")

    def boat_name(self, p):
        return f"{p.name.replace(chr(34), '')}'s Boat"

    def new_boat(self, p, s):
        name = self.boat_name(p)
        self.cmd(f'kill @e[type=boat,name="{name}"]')
        self.cmd(f'summon boat {s["x"]:.2f} {s["y"]:.2f} {s["z"]:.2f} {s.get("yaw", 0.0):.0f} 0 minecraft:entity_spawned "{name}"', s["dim"])
        self.cmd(f'tag @e[type=boat,name="{name}"] add {BOAT_TAG}')
        self.ride(p)

    def ride(self, p):
        self.cmd(f'execute as {quoted(p.name)} at @s run ride @s start_riding @e[type=boat,name="{self.boat_name(p)}",r=6,c=1]')

    def in_boat(self, p):
        self.cmd(f"tag {quoted(p.name)} remove {INBOAT_TAG}")
        self.cmd(f'execute as {quoted(p.name)} at @s if entity @e[type=boat,name="{self.boat_name(p)}",r=2] run tag @s add {INBOAT_TAG}')
        try:
            return INBOAT_TAG in {str(t) for t in p.scoreboard_tags}
        except Exception:
            return True

    # ---------- the game ----------
    def tick(self):
        """Every 5 game ticks."""
        if not self.games:
            return
        now = time.time()
        for key, g in list(self.games.items()):
            try:
                if g["phase"] == "lobby":
                    if g.get("starts") is not None and now >= g["starts"]:
                        self.begin(g)
                    elif g.get("starts") is not None:
                        left = int(g["starts"] - now)
                        if left in (20, 10, 5) and g.get("said") != left:
                            g["said"] = left
                            for p in self.everyone(g):
                                p.send_message(f"§b{self.label(key)}§7 starts in §f{left}s§7.")
                elif g["phase"] == "countdown":
                    left = math.ceil(g["go"] - now)
                    if left <= 0:
                        self.go(g)
                    elif g.get("said") != -left:
                        g["said"] = -left
                        for p in self.everyone(g):
                            p.send_title(f"§e{left}", "")
                            self.sound(p, "note.hat", 1.0)
                elif key == "spleef":
                    self.tick_spleef(g, now)
                else:
                    self.tick_race(g, now)
            except Exception as ex:
                self.plugin.logger.warning(f"Arcade: {key} tick failed: {ex}")

    def alive(self, g):
        return [uid for uid, st in g["players"].items() if not st.get("out") and st.get("time") is None]

    def tick_spleef(self, g, now):
        d, ox, oy, oz = self.arena()
        for uid in self.alive(g):
            p = self.online(uid)
            if p is None:
                continue
            l = p.location
            inside = p.dimension.name.lower() == str(d).lower() and ox <= l.x <= ox + SPLEEF_W + 2 and oz <= l.z <= oz + SPLEEF_W + 2
            if not inside or l.y < oy + OUT_Y:
                self.out(g, p, "fell")
                if key_gone(self.games, g):
                    return
        if now >= g["ends"]:
            names = [g["players"][u]["name"] for u in self.alive(g)]
            return self.end(g, None, f"time's up: {', '.join(names)} still standing" if names else "time's up")
        left = int(g["ends"] - now)
        for p in self.everyone(g):
            try:
                p.send_tip(f"§bSpleef §f{len(self.alive(g))}§7 left · {left // 60}:{left % 60:02d}")
            except Exception:
                pass

    def tick_race(self, g, now):
        c = self.course(g["key"])
        if c is None:
            return self.end(g, None, "the course was removed")
        cps = c["checkpoints"]
        laps = c.get("laps", 1)
        radius = c.get("radius", 6 if c["kind"] == "boat" else 8)
        low = min([s["y"] for s in cps] + [c["start"]["y"]]) - 40
        for uid in self.alive(g):
            p = self.online(uid)
            if p is None:
                continue
            st = g["players"][uid]
            l = p.location
            cur = (l.x, l.y, l.z)
            prev = st.get("pos") or cur
            st["pos"] = cur
            if math.dist(prev, cur) > 60:    # a teleport (not ours): ignore this step
                continue
            target = cps[st["next"]]
            if p.dimension.name.lower() == str(target["dim"]).lower() and seg_dist(prev, cur, (target["x"], target["y"], target["z"])) <= radius:
                st["next"] += 1
                st["off"] = 0.0
                if st["next"] >= len(cps):
                    st["lap"] += 1
                    if st["lap"] >= laps:
                        self.finish(g, p, now)
                        if key_gone(self.games, g):
                            return
                        continue
                    st["next"] = 0
                    p.send_title("", f"§eLap {st['lap'] + 1}/{laps}")
                else:
                    p.send_message(f"§aCheckpoint {st['next']}/{len(cps)} §7{clock(now - g['t0'])}")
                self.sound(p, "note.pling", 1.4)
                if c["kind"] == "elytra" and c.get("rockets"):
                    self.top_up_rockets(p, c["rockets"])
                target = cps[st["next"]]
            # out of the boat / landed for a while: back to the last checkpoint
            if c["kind"] == "boat":
                off = not self.in_boat(p)
                if off:
                    self.ride(p)
            else:
                started = st["next"] > 0 or st["lap"] > 0 or now - g["t0"] > 10
                off = started and (bool(getattr(p, "is_on_ground", False)) or bool(getattr(p, "is_in_water", False)))
            st["off"] = st["off"] + TICK if off else 0.0
            if st["off"] >= OFF_SECONDS or l.y < low:
                self.back(g, p, c)
                continue
            # the next checkpoint sparkles; the distance to it above the hotbar
            self.cmd(f"particle minecraft:villager_happy {target['x']:.1f} {target['y'] + 1:.1f} {target['z']:.1f}", target["dim"])
            try:
                lap = f" · Lap {st['lap'] + 1}/{laps}" if laps > 1 else ""
                p.send_tip(f"§e{c['name']} §f{clock(now - g['t0'])}§7 · Checkpoint {st['next'] + 1}/{len(cps)}{lap} · "
                           f"{int(math.dist(cur, (target['x'], target['y'], target['z'])))}m")
            except Exception:
                pass
        if not self.alive(g) or now >= g["ends"]:
            self.end(g, None, "time's up" if self.alive(g) else "")

    def top_up_rockets(self, p, n):
        from endstone.inventory import ItemStack
        try:
            have = p.inventory.get_item(0)
            if have is None or getattr(have, "amount", 0) < n:
                p.inventory.set_item(0, ItemStack("minecraft:firework_rocket", n))
        except Exception:
            pass

    def back(self, g, p, c):
        st = g["players"][str(p.unique_id)]
        cps = c["checkpoints"]
        i = st["next"] - 1
        if i >= 0:
            here = cps[i]
        elif st["lap"] > 0:
            here = cps[-1]
        else:
            here = st["spot"]
        s = dict(here, yaw=yaw_towards(here, cps[st["next"]]), pitch=0.0)
        st["off"] = 0.0
        self.teleport(p, s)
        st["pos"] = (s["x"], s["y"], s["z"])
        if c["kind"] == "boat":
            self.new_boat(p, s)
        elif c.get("rockets"):
            self.top_up_rockets(p, c["rockets"])
        p.send_message("§7Back to your last checkpoint." + (" §8Jump to start gliding." if c["kind"] == "elytra" else ""))

    def finish(self, g, p, now):
        st = g["players"][str(p.unique_id)]
        secs = round(now - g["t0"], 2)
        st["time"] = secs
        g["finished"].append(str(p.unique_id))
        place = len(g["finished"])
        c = self.course(g["key"])
        cid = g["key"].split(":", 1)[1]
        self.cmd(f'kill @e[type=boat,name="{self.boat_name(p)}"]')
        prev = self.mine(cid, p.xuid)
        record = self.top(cid, 1)
        best = secs if not prev or not prev[0] else min(prev[0], secs)
        win = 1 if place == 1 and g["started_with"] >= 2 else 0
        self.db.execute("INSERT INTO race_times (course, xuid, name, best, races, wins, at) VALUES (?, ?, ?, ?, 1, ?, ?) "
                        "ON CONFLICT(course, xuid) DO UPDATE SET best = ?, races = races + 1, wins = wins + ?, name = ?, at = ?",
                        (cid, str(p.xuid), p.name, best, win, now, best, win, p.name, now))
        self.db.commit()
        ordinal = {1: "1st", 2: "2nd", 3: "3rd"}.get(place, f"{place}th")
        p.send_title(f"§a§l{ordinal}!" if g["started_with"] >= 2 else "§a§lFinished!", f"§f{clock(secs)}")
        self.sound(p, "random.levelup", 1.0)
        extra = ""
        if prev and prev[0] and secs < prev[0]:
            extra = f" §bNew personal best (was {clock(prev[0])})."
        for o in self.everyone(g):
            o.send_message(f"§e{c['name']}: §f{p.name}§a finished {ordinal if g['started_with'] >= 2 else ''} in §f{clock(secs)}§a.".replace("  ", " ")
                           + (extra if o is p else ""))
        if not record or secs < record[0][1]:
            self.broadcast(f"§6§l[Races]§r §f{p.name}§e set a new record on §f{c['name']}§e: §f{clock(secs)}")
        if place == 1:
            g["ends"] = min(g["ends"], now + AFTER_FIRST)
            if g["started_with"] >= 2:
                for o in self.everyone(g):
                    if o is not p and str(o.unique_id) in self.alive(g):
                        o.send_message(f"§7The race ends in {AFTER_FIRST} seconds.")

    def out(self, g, p, how):
        """Out of the game (fell in Spleef, left, died, disconnected): back to where they were, with their things."""
        uid = str(p.unique_id)
        st = g["players"].get(uid)
        if st is None:
            return
        st["out"] = True
        if g["kind"] == "boat":
            self.cmd(f'kill @e[type=boat,name="{self.boat_name(p)}"]')
        if how not in ("quit", "died"):
            self.restore_player(p)   # (after a death: when they respawn; after quitting: when they rejoin)
        verb = {"fell": "fell out", "left": "left", "died": "is out", "quit": "left the server"}.get(how, how)
        if g["key"] == "spleef":
            left = self.alive(g)
            for o in self.everyone(g):
                o.send_message(f"§bSpleef: §f{p.name}§7 {verb}. §f{len(left)}§7 left.")
            if how == "fell":
                p.send_title("§cOut!", f"§7{len(left)} left")
            if len(left) <= 1:
                winner = left[0] if left and g["started_with"] >= 2 else None
                self.end(g, winner, "")
        else:
            if how == "left":
                p.send_message(f"§7You left {self.label(g['key'])}.")
            if not self.alive(g):
                self.end(g, None, "")

    def end(self, g, winner, why):
        key = g["key"]
        if self.games.get(key) is not g:
            return
        self.games.pop(key, None)
        prize = (self.cfg["spleef"].get("prize", 0) if key == "spleef" else (self.course(key) or {}).get("prize", 0)) or 0
        if key != "spleef" and g.get("finished"):
            winner = g["finished"][0] if g.get("started_with", 0) >= 2 else None
        if winner and prize and g.get("started_with", 0) >= 2:
            info = g["players"][winner]
            self.eco.add(info["xuid"], info["name"], prize * 100)
        for uid, st in g["players"].items():
            p = self.online(uid)
            if p is None or st.get("out"):
                continue
            if g["kind"] == "boat":
                self.cmd(f'kill @e[type=boat,name="{self.boat_name(p)}"]')
            self.restore_player(p)
            if uid == winner:
                p.send_title("§a§lYou win!", f"§7+${prize}" if prize else "")
        if key == "spleef":
            self.refill()
            if winner:
                text = f"§b§lSpleef:§r§a {g['players'][winner]['name']} wins!" + (f" §7(+${prize})" if prize else "")
            else:
                text = "§b§lSpleef is over." + (f" §7({why})" if why else "")
            self.broadcast(text)
        else:
            c = self.course(key) or {"name": "Race"}
            fin = [(g["players"][u]["name"], g["players"][u]["time"]) for u in g.get("finished", [])]
            if g.get("started_with", 0) >= 2 and fin:
                podium = ", ".join(f"{i + 1}. {n} ({clock(t)})" for i, (n, t) in enumerate(fin[:3]))
                self.broadcast(f"§e§l{c['name']}:§r§f {podium}" + (f" §7· {fin[0][0]} wins ${prize}" if prize else ""))
            elif why:
                for p in self.everyone(g):
                    p.send_message(f"§7{c['name']} is over ({why}).")

    # ---------- saving and giving back a player's own things ----------
    def save_player(self, player):
        inv = player.inventory
        data = {
            "items": {str(i): money.snapshot(inv.get_item(i)) for i in range(inv.size) if inv.get_item(i) is not None},
            "armor": {k: money.snapshot(getattr(inv, k)) for k in ("helmet", "chestplate", "leggings", "boots") if getattr(inv, k) is not None},
            "offhand": money.snapshot(inv.item_in_off_hand) if inv.item_in_off_hand is not None else None,
            "loc": spot_of(player),
            "mode": int(player.game_mode.value),
        }
        self.db.execute("INSERT OR REPLACE INTO arcade_saved (xuid, data) VALUES (?, ?)", (str(player.xuid), json.dumps(data)))
        self.db.commit()
        self.clear(player)

    def keep_for_later(self, player, stacks):
        """Items given to someone in a game (a trade, the Auction House...) are added to their saved items instead."""
        try:
            row = self.db.execute("SELECT data FROM arcade_saved WHERE xuid = ?", (str(player.xuid),)).fetchone()
            if not row:
                return False
            data = json.loads(row[0])
            data.setdefault("extra", []).extend(money.snapshot(s) for s in stacks if s is not None)
            self.db.execute("UPDATE arcade_saved SET data = ? WHERE xuid = ?", (json.dumps(data), str(player.xuid)))
            self.db.commit()
            player.send_message("§7You got items during a minigame. They're kept safe and you get them after it.")
            return True
        except Exception:
            return False

    @staticmethod
    def clear(player):
        inv = player.inventory
        inv.clear()
        for k in ("helmet", "chestplate", "leggings", "boots"):
            try:
                setattr(inv, k, None)
            except Exception:
                pass
        try:
            inv.item_in_off_hand = None
        except Exception:
            pass

    def has_saved(self, player):
        return self.db.execute("SELECT 1 FROM arcade_saved WHERE xuid = ?", (str(player.xuid),)).fetchone() is not None

    def restore_player(self, player, teleport=True):
        from endstone import GameMode
        row = self.db.execute("SELECT data FROM arcade_saved WHERE xuid = ?", (str(player.xuid),)).fetchone()
        if not row:
            return
        self.clear(player)   # the shovel, elytra and rockets stay behind
        data = json.loads(row[0])
        inv = player.inventory
        for slot, snap in data.get("items", {}).items():
            try:
                inv.set_item(int(slot), money.rebuild(snap))
            except Exception as ex:
                self.plugin.logger.warning(f"Arcade: couldn't give back an item to {player.name}: {ex}")
        for k, snap in data.get("armor", {}).items():
            try:
                setattr(inv, k, money.rebuild(snap))
            except Exception:
                pass
        if data.get("offhand"):
            try:
                inv.item_in_off_hand = money.rebuild(data["offhand"])
            except Exception:
                pass
        self.db.execute("DELETE FROM arcade_saved WHERE xuid = ?", (str(player.xuid),))
        self.db.commit()
        extra = [money.rebuild(x) for x in data.get("extra", [])]
        if extra:
            money.give(player, extra)
        try:
            mode = GameMode(int(data.get("mode", 0)))
            player.game_mode = GameMode.SURVIVAL if mode == GameMode.CREATIVE and not player.is_op else mode
        except Exception:
            player.game_mode = GameMode.SURVIVAL
        if teleport and data.get("loc"):
            try:
                self.teleport(player, data["loc"])
            except Exception:
                pass
        plots = getattr(self.plugin, "plots", None)
        if plots is not None:
            try:
                plots.ensure_tool(player)
            except Exception:
                pass

    # ---------- events ----------
    def on_join(self, player):
        """Back after a disconnect or a restart: your things come back."""
        xuid = str(player.xuid)

        def later():
            p = self.online_xuid(xuid)
            if p is not None and self.has_saved(p) and not self.playing(p):
                self.restore_player(p)
                p.send_message("§aYour minigame ended while you were away. Your items are back.")
        self.plugin.server.scheduler.run_task(self.plugin, later, delay=40)

    def on_respawn(self, player):
        if self.has_saved(player) and not self.playing(player):
            self.restore_player(player)

    def on_quit(self, player):
        g = self.game_of(player)
        if g is None:
            return
        if g["phase"] == "lobby":
            self._drop_from_lobby(player, g)
        elif not g["players"][str(player.unique_id)].get("out"):
            self.out(g, player, "quit")    # their things come back when they rejoin

    def on_death(self, player):
        g = self.game_of(player)
        if g is not None and g["phase"] != "lobby" and not g["players"][str(player.unique_id)].get("out"):
            self.out(g, player, "died")

    def on_damage(self, event):
        """Nobody gets hurt in Spleef or a race, and racers can't hit anything (or anyone's boat)."""
        actor = event.actor
        if hasattr(actor, "xuid") and self.playing(actor):
            event.is_cancelled = True
            return True
        try:
            src = event.damage_source.actor
        except Exception:
            src = None
        if src is not None and hasattr(src, "xuid") and self.playing(src):
            event.is_cancelled = True
            return True
        try:
            if str(actor.name_tag).endswith("'s Boat") and "boat" in str(actor.type):
                event.is_cancelled = True
                return True
        except Exception:
            pass
        return False

    def on_block(self, event, placing):
        """Returns True when the arcade handled it (allowed or refused)."""
        p = event.player
        b = event.block
        if self.playing(p):
            g = self.game_of(p)
            if (not placing and g["key"] == "spleef" and g["phase"] == "live" and self.in_spleef(b.dimension.name, b.x, b.y, b.z)
                    and FLOOR in str(b.type).lower() and (b.y - self.arena()[2]) in LAYERS):
                return True   # digging the snow floor
            event.is_cancelled = True
            return True
        if not self.in_spleef(b.dimension.name, b.x, b.y, b.z):
            return False
        if p.is_op and "spleef" not in self.games:
            return False   # admins can fix the arena between games
        event.is_cancelled = True
        p.send_message("§cThis is the Spleef arena.")
        return True

    def on_drop(self, event):
        if self.playing(event.player):
            event.is_cancelled = True
            return True
        return False

    def on_command(self, event):
        if not self.playing(event.player):
            return False
        name = event.command.lstrip("/").split(" ")[0].lower().split(":")[-1]
        if name in ALLOWED_COMMANDS:
            return False
        event.is_cancelled = True
        event.player.send_message("§cYou can't use that during a minigame. §7/leave to leave it.")
        return True

    # ---------- admins ----------
    def setup_buttons(self, form):
        form.add_button(f"§b§lSpleef arena§r\n§7{'ready' if self.spleef_ready() else 'not built yet'}", on_click=self.spleef_setup)
        form.add_button(f"§e§lRace courses§r\n§7{len(self.ready_courses())} ready", on_click=self.courses_setup)

    def spleef_setup(self, player):
        if not player.is_op:
            return
        s = self.cfg["spleef"]
        if s.get("arena"):
            d, ox, oy, oz = self.arena()
            where = f"{d} {ox}, {oy}, {oz}"
        else:
            where = "§cnot built yet"
        form = ActionForm(title=ui.title("Spleef arena", "play"), content=f"Arena: {where}§r\nPrize for the winner: "
                          f"{'$' + str(s['prize']) if s.get('prize') else 'none'}\n\nThe arena is {SPLEEF_W + 2} x {SPLEEF_W + 2} blocks "
                          f"and {SPLEEF_H + 1} high: glass walls, two snow floors and water at the bottom.")
        form.add_button("§2§lBuild the arena here§r\n§7Starts at your feet, goes south-east", on_click=self.confirm_spleef)
        if s.get("arena"):
            form.add_button("Refill the snow floors now", on_click=lambda p: (self.refill(), p.send_message("§aSnow floors refilled.")))
        form.add_button("Prize for the winner", on_click=self.spleef_prize)
        ui.back(form, lambda p: self.plugin.minigames.setup_menu(p))
        player.send_form(form)

    def confirm_spleef(self, player):
        if "spleef" in self.games:
            return player.send_message("§cA Spleef game is on. Build the arena when it's over.")
        w = SPLEEF_W + 2
        form = ActionForm(title=ui.title("Build the arena here?", "play"), content=f"Everything in a {w} x {w} area from your feet towards the "
                          f"south-east (+X, +Z), up to {SPLEEF_H} blocks high, is replaced by the arena. This can't be undone.")
        form.add_button("§2§lYes, build it", on_click=self.build_spleef)
        form.add_button("Cancel", on_click=self.spleef_setup)
        player.send_form(form)

    def spleef_prize(self, player):
        def submit(p, data):
            try:
                self.cfg["spleef"]["prize"] = PRIZES[int(json.loads(data)[0])]
            except (ValueError, IndexError):
                return
            self.save_cfg()
            self.spleef_setup(p)
        cur = self.cfg["spleef"].get("prize", 0)
        player.send_form(ModalForm(title=ui.title("Spleef prize", "play"), controls=[
            Dropdown("Prize for the winner (paid by the server, only with 2+ players)", ["No prize"] + [f"${x}" for x in PRIZES[1:]],
                     PRIZES.index(cur) if cur in PRIZES else 0)], submit_button="Save", on_submit=submit))

    def courses_setup(self, player):
        if not player.is_op:
            return
        form = ActionForm(title=ui.title("Race courses", "play"), content="Build the track (ice and water for boats, rings or arches in "
                          "the sky for elytra), then add the course here: stand at the start, then add each checkpoint in order. "
                          "The last checkpoint is the finish.")
        form.add_button("§2§lAdd a course§r\n§7The start is where you stand", on_click=self.add_course)
        for cid, c in sorted(self.cfg["courses"].items(), key=lambda kv: kv[1]["name"].lower()):
            ready = f"{len(c['checkpoints'])} checkpoints" if c.get("checkpoints") else "§cno checkpoints yet"
            form.add_button(f"§l{c['name']}§r\n§7{KINDS[c['kind']]} · {ready}", on_click=lambda p, cid=cid: self.course_setup(p, cid))
        ui.back(form, lambda p: self.plugin.minigames.setup_menu(p))
        player.send_form(form)

    def add_course(self, player):
        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            name = " ".join(str(v[0]).split())[:24]
            if not name:
                return p.send_message("§cType a name for the course.")
            kind = list(KINDS)[int(v[1])]
            cid = str(int(time.time() * 1000))
            self.cfg["courses"][cid] = {"name": name, "kind": kind, "start": spot_of(p), "checkpoints": [], "laps": 1,
                                        "radius": 6 if kind == "boat" else 8, "rockets": 5 if kind == "elytra" else 0, "prize": 0,
                                        "minutes": 10, "by": p.name}
            self.save_cfg()
            p.send_message(f"§aCourse §f{name}§a added, starting here. §7Now go to each checkpoint in order and tap "
                           "§fAdd a checkpoint here§7. The last one is the finish.")
            self.course_setup(p, cid)
        player.send_form(ModalForm(title=ui.title("Add a course", "play"), controls=[
            TextInput("Name", "e.g. Ice Canyon", ""), Dropdown("Kind", list(KINDS.values()), 0)], submit_button="Add", on_submit=submit))

    def course_setup(self, player, cid):
        c = self.cfg["courses"].get(cid)
        if not c or not player.is_op:
            return
        def fmt(s):
            return f"{round(s['x'])}, {round(s['y'])}, {round(s['z'])}"
        cps = c["checkpoints"]
        lines = [f"§l{c['name']}§r · {KINDS[c['kind']]}", f"Start: {fmt(c['start'])}",
                 f"Checkpoints: {len(cps)}" + (f" (finish at {fmt(cps[-1])})" if cps else " §c(add at least one)"),
                 f"Laps: {c.get('laps', 1)} · Checkpoint size: {c.get('radius', 6)} blocks · Time limit: {c.get('minutes', 10)} min",
                 f"Prize: {'$' + str(c['prize']) if c.get('prize') else 'none'}" + (f" · Rockets: {c.get('rockets', 0)}" if c["kind"] == "elytra" else "")]
        form = ActionForm(title=ui.title(c["name"], "play"), content="\n".join(lines))

        def add_cp(p):
            c["checkpoints"].append(spot_of(p))
            self.save_cfg()
            p.send_message(f"§aCheckpoint {len(c['checkpoints'])} added. §7It's the finish until you add another.")
            self.course_setup(p, cid)

        def pop_cp(p):
            if c["checkpoints"]:
                c["checkpoints"].pop()
                self.save_cfg()
            self.course_setup(p, cid)

        def move_start(p):
            c["start"] = spot_of(p)
            self.save_cfg()
            p.send_message("§aStart moved here.")
            self.course_setup(p, cid)

        def show(p):
            for i, s in enumerate(c["checkpoints"]):
                self.cmd(f"particle minecraft:totem_particle {s['x']:.1f} {s['y'] + 1:.1f} {s['z']:.1f}", s["dim"])
            p.send_message("§7Checkpoints: " + " · ".join(f"§f{i + 1}§7 {fmt(s)}" for i, s in enumerate(c["checkpoints"])) if c["checkpoints"] else "§7No checkpoints yet.")

        form.add_button("§2§lAdd a checkpoint here", on_click=add_cp)
        if cps:
            form.add_button("Remove the last checkpoint", on_click=pop_cp)
            form.add_button("Show the checkpoints", on_click=show)
        form.add_button("Move the start here", on_click=move_start)
        form.add_button("Settings\n§7Laps, size, rockets, prize, time limit", on_click=lambda p: self.course_settings(p, cid))
        form.add_button("§cDelete this course", on_click=lambda p: self.delete_course(p, cid))
        ui.back(form, self.courses_setup)
        player.send_form(form)

    def course_settings(self, player, cid):
        c = self.cfg["courses"].get(cid)
        if not c:
            return
        def idx(lst, v, d=0):
            return lst.index(v) if v in lst else d
        controls = [
            TextInput("Name", "", c["name"]),
            Dropdown("Laps", [str(x) for x in LAPS], idx(LAPS, c.get("laps", 1))),
            Dropdown("Checkpoint size (how close you must pass)", [f"{r} blocks" for r in RADII], idx(RADII, c.get("radius", 6), 1)),
            Dropdown("Rockets (Elytra Race; topped up at each checkpoint)", [str(x) for x in ROCKETS], idx(ROCKETS, c.get("rockets", 0))),
            Dropdown("Prize for the winner (paid by the server, only with 2+ players)", ["No prize"] + [f"${x}" for x in PRIZES[1:]], idx(PRIZES, c.get("prize", 0))),
            Dropdown("Time limit", [f"{m} minutes" for m in RACE_MINUTES], idx(RACE_MINUTES, c.get("minutes", 10), 1)),
        ]

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            name = " ".join(str(v[0]).split())[:24]
            c.update({"name": name or c["name"], "laps": LAPS[int(v[1])], "radius": RADII[int(v[2])], "rockets": ROCKETS[int(v[3])],
                      "prize": PRIZES[int(v[4])], "minutes": RACE_MINUTES[int(v[5])]})
            self.save_cfg()
            p.send_message("§aSaved.")
            self.course_setup(p, cid)
        player.send_form(ModalForm(title=ui.title("Course settings", "play"), controls=controls, submit_button="Save", on_submit=submit))

    def delete_course(self, player, cid):
        c = self.cfg["courses"].get(cid)
        if not c:
            return
        if ("race:" + cid) in self.games:
            return player.send_message("§cA race is on this course. Delete it when it's over.")
        form = ActionForm(title=ui.title("Delete course?", "play"), content=f"Delete §f{c['name']}§r and its best times? This can't be undone.")

        def yes(p):
            self.cfg["courses"].pop(cid, None)
            self.save_cfg()
            self.db.execute("DELETE FROM race_times WHERE course = ?", (cid,))
            self.db.commit()
            p.send_message(f"§7Deleted {c['name']}.")
            self.courses_setup(p)
        form.add_button("§c§lYes, delete it", on_click=yes)
        form.add_button("Cancel", on_click=lambda p: self.course_setup(p, cid))
        player.send_form(form)


def key_gone(games, g):
    """True once game g has ended (it's no longer in the list)."""
    return games.get(g["key"]) is not g
