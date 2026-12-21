"""Giant Hunt: a quick minigame. One player becomes a giant, everyone else tries not to get eaten.

Minigame Staff (or the owner) start it from Minigame Center > Minigame Staff > Giant Hunt. The arena is where the staff member
stands (a circle of ARENA_RADIUS blocks). Players join from the Minigame Center while sign-ups are open.

  Sign-ups   SIGNUP choices. The giant is a player staff picked, or a random player who joined.
  Head start survivors are sent to the arena first; the giant arrives HEAD_START seconds later, already giant.
  The hunt   the giant picks survivors up (RT/LT) and eats them (RT/LT again), the same controls as /giant. An eaten survivor
             is out: sent back to where they were before the hunt (no death, nothing lost). Leaving the circle pulls you
             back in. Nobody else can hurt a player in the hunt (survivors can't fight each other or the giant).
  The end    everyone eaten: the giant wins. Time runs out: everyone still alive wins. Prizes (set by staff, paid by the
             server) go to the winners; everyone goes back to where they were and the giant shrinks back.
Only a few commands work during the hunt; /leave leaves it.
"""
import math
import random
import time

from endstone.form import ActionForm, Dropdown, ModalForm

from endstone_galaxylink import ui

ARENA_RADIUS = 35
HEAD_START = 10
SIGNUP = [30, 60, 120, 300]            # seconds
LENGTHS = [3, 5, 10]                   # minutes
PRIZES = [0, 100, 250, 500, 1000]      # dollars, for each winner
ALLOWED_COMMANDS = {"leave", "msg", "tell", "w", "r", "dm", "me", "guide", "menu", "help", "afk", "report", "support", "helpme"}


def spot_of(p):
    l = p.location
    return {"dim": p.dimension.name, "x": l.x, "y": l.y, "z": l.z, "yaw": l.yaw, "pitch": l.pitch}


class GiantHunt:
    def __init__(self, plugin, giant):
        self.plugin = plugin
        self.giant = giant          # the Giant feature (giant.py)
        self.game = None

    # ---------- helpers ----------
    def online(self, uid):
        return next((p for p in self.plugin.server.online_players if str(p.unique_id) == str(uid)), None)

    def broadcast(self, text):
        for p in list(self.plugin.server.online_players):
            p.send_message(text)

    def teleport(self, player, s):
        from endstone.level import Location
        try:
            dim = self.plugin.server.level.get_dimension(s["dim"])
        except Exception:
            dim = player.dimension
        player.teleport(Location(dim, s["x"], s["y"], s["z"], s.get("pitch", 0.0), s.get("yaw", 0.0)))

    def running(self):
        return self.game is not None and self.game["phase"] in ("headstart", "hunt")

    def in_game(self, player):
        g = self.game
        if g is None:
            return False
        uid = str(player.unique_id)
        return uid in g["players"] and g["phase"] != "signup" and (uid == g.get("giant") or uid in g["alive"])

    def is_hunt_giant(self, player):
        g = self.game
        return g is not None and g["phase"] == "hunt" and str(player.unique_id) == g.get("giant")

    def is_survivor(self, player):
        g = self.game
        return g is not None and g["phase"] in ("headstart", "hunt") and str(player.unique_id) in g["alive"]

    # ---------- the menu ----------
    def menu_button(self, form, player):
        """The Giant Hunt button in the Minigame Center (only while one is on)."""
        g = self.game
        if g is None:
            return
        if g["phase"] == "signup":
            left = max(0, int(g["signup_ends"] - time.time()))
            joined = str(player.unique_id) in g["players"]
            form.add_button(ui.button("Giant Hunt", ("You're in! " if joined else "Join now: ") + f"starts in {left}s", "§6"),
                            icon="textures/ui/gsmp_mi_sword", on_click=self.join)
        else:
            form.add_button(ui.button("Giant Hunt", f"Running: {len(g['alive'])} survivor{'s' if len(g['alive']) != 1 else ''} left", "§6"),
                            icon="textures/ui/gsmp_mi_sword", on_click=lambda p: p.send_message("§7The Giant Hunt is already running. Watch out for the next one!"))

    def staff_button(self, form):
        form.add_button("§6§lGiant Hunt§r\n§7" + ("Stop the hunt" if self.game else "One giant, everyone else survives"),
                        icon="textures/ui/gsmp_mi_crown", on_click=self.staff_form)

    def staff_form(self, player):
        mg = getattr(self.plugin, "minigames", None)
        if not (self.giant.is_owner(player) or (mg is not None and mg.is_staff(player))):
            return
        if self.game is not None:
            form = ActionForm(title=ui.title("Giant Hunt", "play"), content=ui.intro("A Giant Hunt is on. Stop it? Nobody wins and everyone goes back."))
            form.add_button("§c§lStop the Giant Hunt", on_click=lambda p: self.end(None, f"stopped by {p.name}"))
            ui.close(form)
            player.send_form(form)
            return
        others = sorted((p for p in self.plugin.server.online_players), key=lambda p: p.name.lower())
        names = [p.name for p in others]
        controls = [
            Dropdown("The giant", ["Random (one of the players who join)"] + names, 0),
            Dropdown("Sign-up time", [f"{s} seconds" if s < 60 else f"{s // 60} minute{'s' if s > 60 else ''}" for s in SIGNUP], 1),
            Dropdown("Length of the hunt", [f"{m} minutes" for m in LENGTHS], 1),
            Dropdown("Prize for each winner (paid by the server)", ["No prize"] + [f"${x}" for x in PRIZES[1:]], 0),
        ]

        def submit(p, data):
            import json
            try:
                v = json.loads(data)
            except ValueError:
                return
            pick = int(v[0])
            giant = others[pick - 1] if 0 < pick <= len(others) else None
            self.start_signups(p, giant, SIGNUP[int(v[1])], LENGTHS[int(v[2])], PRIZES[int(v[3])])

        player.send_form(ModalForm(title=ui.title("Giant Hunt", "play"), controls=controls, submit_button="Open sign-ups", on_submit=submit))

    # ---------- sign-ups ----------
    def start_signups(self, staff, giant, signup, minutes, prize):
        if self.game is not None:
            staff.send_message("§cA Giant Hunt is already on.")
            return
        self.game = {"phase": "signup", "arena": spot_of(staff), "signup_ends": time.time() + signup, "minutes": minutes,
                     "prize": prize, "players": {}, "alive": set(), "giant": None, "chosen": None, "by": staff.name}
        if giant is not None:
            self.game["chosen"] = str(giant.unique_id)
            self.join(giant, quiet=True)
            giant.send_message("§6§lYou'll be the giant in the Giant Hunt!§r§7 It starts when sign-ups close.")
        prize_text = f" §7Prize: §a${prize}§7 for each winner." if prize else ""
        self.broadcast(f"§6§lGiant Hunt!§r§e One player becomes a giant, everyone else tries not to get eaten. "
                       f"§7Join from the Minigame Center (/minigames) in the next {signup}s.{prize_text}")
        for p in list(self.plugin.server.online_players):
            try:
                p.send_toast("Giant Hunt", "Join from the Minigame Center")
            except Exception:
                pass

    def join(self, player, quiet=False):
        g = self.game
        if g is None or g["phase"] != "signup":
            player.send_message("§cSign-ups for the Giant Hunt are closed.")
            return
        uid = str(player.unique_id)
        if uid in g["players"]:
            if not quiet:
                player.send_message("§7You're already in the Giant Hunt. §f/leave§7 to drop out.")
            return
        if self.giant.busy(player):
            player.send_message("§cFinish your other game first.")
            return
        g["players"][uid] = {"name": player.name, "xuid": str(player.xuid), "from": None}
        if not quiet:
            player.send_message(f"§aYou're in the Giant Hunt! §7It starts in {max(0, int(g['signup_ends'] - time.time()))}s. §f/leave§7 to drop out.")

    def leave(self, player):
        """/leave. True if they were in the hunt."""
        g = self.game
        if g is None:
            return False
        uid = str(player.unique_id)
        if uid not in g["players"]:
            return False
        if g["phase"] == "signup":
            g["players"].pop(uid, None)
            if g.get("chosen") == uid:
                g["chosen"] = None
            player.send_message("§7You left the Giant Hunt.")
            return True
        if uid == g.get("giant"):
            self.end("survivors", f"{player.name}, the giant, left")
            return True
        if uid in g["alive"]:
            self.out(player, "left")
        return True

    # ---------- the game ----------
    def begin(self):
        g = self.game
        here = {uid: self.online(uid) for uid in list(g["players"])}
        here = {uid: p for uid, p in here.items() if p is not None and not self.giant.busy(p)}
        if len(here) < 2:
            self.broadcast("§7The Giant Hunt needs at least 2 players. Maybe next time!")
            self.game = None
            return
        giant_uid = g["chosen"] if g.get("chosen") in here else random.choice(list(here))
        g["giant"] = giant_uid
        g["alive"] = {uid for uid in here if uid != giant_uid}
        for uid, p in here.items():
            g["players"][uid]["from"] = spot_of(p)
        for uid in list(g["players"]):
            if uid not in here:
                g["players"].pop(uid, None)
        g["phase"] = "headstart"
        g["release"] = time.time() + HEAD_START
        a = g["arena"]
        for uid in g["alive"]:
            p = here[uid]
            ang = random.random() * math.tau
            r = random.random() * 3
            self.teleport(p, dict(a, x=a["x"] + math.cos(ang) * r, z=a["z"] + math.sin(ang) * r))
            p.send_title("§aRun!", f"§7{here[giant_uid].name} is the giant. {HEAD_START}s head start!")
        here[giant_uid].send_title("§6You're the giant!", f"§7Released in {HEAD_START}s. Eat them all!")
        self.broadcast(f"§6§lThe Giant Hunt has started!§r§7 {here[giant_uid].name} is the giant, {len(g['alive'])} survivors. "
                       f"{g['minutes']} minutes.")

    def release(self):
        g = self.game
        giant = self.online(g["giant"])
        if giant is None:
            return self.end("survivors", "the giant left")
        g["phase"] = "hunt"
        g["ends"] = time.time() + g["minutes"] * 60
        self.teleport(giant, g["arena"])
        self.giant.grow(giant, hunt=True)
        for uid in g["alive"]:
            p = self.online(uid)
            if p is not None:
                p.send_title("§cThe giant is here!", "§7Don't get eaten")
                try:
                    p.play_sound(p.location, "mob.ravager.roar", 1.0, 0.7)
                except Exception:
                    pass

    def out(self, player, how):
        """A survivor is out (eaten, left, died): back to where they were."""
        g = self.game
        uid = str(player.unique_id)
        g["alive"].discard(uid)
        back = g["players"].get(uid, {}).get("from")
        if back and how != "died":
            self.teleport(player, back)
        if how == "eaten":
            player.send_title("§cEaten!", "§7You're out of the Giant Hunt")
        left = len(g["alive"])
        verb = {"eaten": "was eaten", "left": "left", "died": "died"}.get(how, how)
        for p in self._everyone():
            p.send_message(f"§6Giant Hunt: §f{player.name}§7 {verb}. §f{left}§7 survivor{'s' if left != 1 else ''} left.")
        if left == 0:
            self.end("giant", "everyone was eaten")

    def _everyone(self):
        g = self.game
        out = []
        for uid in list(g["players"]):
            p = self.online(uid)
            if p is not None:
                out.append(p)
        return out

    def end(self, winner, why):
        g = self.game
        if g is None:
            return
        self.game = None
        if g["phase"] == "signup":
            self.broadcast(f"§7The Giant Hunt was called off ({why}).")
            return
        giant = self.online(g.get("giant"))
        if giant is not None:
            self.giant.drop(giant)
            self.giant.shrink(giant, quiet=True)
        winners = []
        if winner == "giant" and g.get("giant"):
            winners = [g["giant"]]
        elif winner == "survivors":
            winners = list(g["alive"])
        names = [g["players"][u]["name"] for u in winners if u in g["players"]]
        if g["prize"] and winners:
            for u in winners:
                info = g["players"].get(u)
                if info:
                    self.plugin.economy.add(info["xuid"], info["name"], g["prize"] * 100)
        for uid, info in g["players"].items():
            p = self.online(uid)
            if p is None:
                continue
            if info.get("from") and (uid == g.get("giant") or uid in g["alive"]):
                self.teleport(p, info["from"])
            if uid in winners:
                p.send_title("§a§lYou win!", f"§7+${g['prize']}" if g["prize"] else "")
        if winner == "giant":
            text = f"§6§lGiant Hunt over:§r§e {names[0] if names else 'the giant'} the giant ate everyone!"
        elif winner == "survivors" and names:
            text = f"§6§lGiant Hunt over:§r§a {', '.join(names)} survived!"
        else:
            text = "§6§lGiant Hunt over.§r"
        prize = f" §7(${g['prize']} each)" if g["prize"] and names else ""
        self.broadcast(text + prize + (f" §7({why})" if why and winner is None else ""))
        self.plugin.logger.info(f"[Giant Hunt] ended: {winner or 'stopped'} ({why})")

    def tick(self):
        """Every second."""
        g = self.game
        if g is None:
            return
        now = time.time()
        if g["phase"] == "signup":
            if now >= g["signup_ends"]:
                self.begin()
            return
        if g["phase"] == "headstart":
            if now >= g["release"]:
                self.release()
            return
        if now >= g["ends"]:
            return self.end("survivors", "time's up")
        left = int(g["ends"] - now)
        a = g["arena"]
        for p in self._everyone():
            uid = str(p.unique_id)
            if uid != g["giant"] and uid not in g["alive"]:
                continue
            if left in (60, 30, 10):
                p.send_message(f"§6Giant Hunt: §f{left}s§7 left.")
            l = p.location
            dx, dz = l.x - a["x"], l.z - a["z"]
            d = math.hypot(dx, dz)
            if p.dimension.name != a["dim"] or d > ARENA_RADIUS:
                k = (ARENA_RADIUS - 3) / d if d > 0 and p.dimension.name == a["dim"] else 0
                self.teleport(p, dict(a, x=a["x"] + dx * k, y=l.y if k else a["y"], z=a["z"] + dz * k, yaw=l.yaw, pitch=l.pitch))
                p.send_message("§cStay inside the Giant Hunt arena!")

    # ---------- events ----------
    def on_damage(self, event):
        """Nobody hurts a player in the hunt (except the giant eating them, handled by giant.py)."""
        g = self.game
        if g is None or g["phase"] == "signup":
            return False
        actor = event.actor
        uid = str(getattr(actor, "unique_id", ""))
        if uid == g.get("giant") or uid in g["alive"]:
            try:
                src = event.damage_source.actor
            except Exception:
                src = None
            if src is not None and hasattr(src, "xuid"):
                event.cancel()      # no player hits inside the hunt (the giant's are picked up first by giant.py)
                return True
        return False

    def on_death(self, player):
        g = self.game
        if g is None or g["phase"] == "signup":
            return
        uid = str(player.unique_id)
        if uid == g.get("giant"):
            self.end("survivors", "the giant died")
        elif uid in g["alive"]:
            self.out(player, "died")

    def on_quit(self, player):
        g = self.game
        if g is None:
            return
        uid = str(player.unique_id)
        if g["phase"] == "signup":
            g["players"].pop(uid, None)
        elif uid == g.get("giant"):
            self.end("survivors", "the giant left")
        elif uid in g["alive"]:
            self.out(player, "left")

    def on_command(self, event):
        if not self.in_game(event.player):
            return False
        name = event.command.lstrip("/").split(" ")[0].lower().split(":")[-1]
        if name in ALLOWED_COMMANDS:
            return False
        event.cancel()
        event.player.send_message("§cYou can't use that during the Giant Hunt. §7/leave to leave it.")
        return True
