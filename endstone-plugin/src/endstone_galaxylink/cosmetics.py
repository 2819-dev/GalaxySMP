"""Cosmetics and Store effects.

/cosmetics  pick a particle trail and switch join effects on or off.
Owned cosmetics come from the website (bought in the Store or given by admins) plus the ones a
plan includes (plans.json "cosmetics"). Night Vision bought in the Store is kept on until it ends.
"""

import json
import time

from endstone_galaxylink import ui
from endstone_galaxylink.safety import later
from endstone.form import ActionForm, ModalForm, TextInput, Toggle

TRAILS = {
    "trail_hearts": ("Hearts", "minecraft:heart_particle", "textures/ui/gsmp_mi_heart"),
    "trail_flames": ("Flames", "minecraft:basic_flame_particle", "textures/ui/gsmp_mi_flame"),
    "trail_notes": ("Music Notes", "minecraft:note_particle", "textures/ui/gsmp_mi_music"),
    "trail_stars": ("Starlight", "minecraft:endrod", "textures/ui/gsmp_mi_star"),
    "trail_soul": ("Soul Fire", "minecraft:soul_particle", "textures/ui/gsmp_mi_soul"),
    "trail_cherry": ("Cherry Blossom", "minecraft:cherry_leaves_particle", "textures/ui/gsmp_mi_flower"),
    "trail_sparkle": ("Sparkle", "minecraft:villager_happy", "textures/ui/gsmp_mi_party"),
    "trail_galaxy": ("Galaxy", "minecraft:obsidian_glow_dust_particle", "textures/ui/gsmp_mi_orbit"),
}
JOIN = {
    "join_firework": "Firework when you join",
    "join_sound": "Chime for everyone when you join",
    "join_message": "Your own join message",
}
# Bedwars effects: (name, how to get it). Unlocked in the Store, the Season Pass or by winning games.
BW_WIN = {
    "bw_win_fireworks": "Firework Show",
    "bw_win_lightning": "Thunder Strike",
    "bw_win_rainbow": "Rainbow Burst",
    "bw_win_dragon": "Dragon Roar",
    "bw_win_confetti": "Confetti",
}
BW_KILL = {
    "bw_kill_hearts": "Hearts",
    "bw_kill_lightning": "Lightning",
    "bw_kill_smoke": "Puff of Smoke",
    "bw_kill_notes": "Music Notes",
    "bw_kill_galaxy": "Galaxy Burst",
}
WIN_EARNED = {"bw_win_fireworks": 10, "bw_kill_hearts": 25, "bw_win_lightning": 50, "bw_kill_galaxy": 100}  # unlocked by wins (Bedwars + PvP)
TRAIL_TICKS = 4
VIEW = 48  # blocks: how far away others see your trail


class Cosmetics:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.owned = self.eco.get_config("cosmetics_owned") or {}       # xuid -> [ids] (from the website)
        self.night = self.eco.get_config("night_vision") or {}          # xuid -> epoch seconds it ends
        self.choice = self.eco.get_config("cosmetics_choice") or {}     # xuid -> {"trail", "firework", "sound", "message"}
        self.last = {}  # xuid -> (x, y, z) last trail position
        self._nv_ticks = 0

    # ---------- from the website ----------
    def update(self, cosmetics, night):
        if isinstance(cosmetics, dict):
            self.owned = {str(k): [str(x) for x in v][:50] for k, v in cosmetics.items() if isinstance(v, list)}
            self.eco.set_config("cosmetics_owned", self.owned)
        if isinstance(night, dict):
            self.night = {str(k): float(v) for k, v in night.items() if v}
            self.eco.set_config("night_vision", self.night)
            self.apply_night_vision()

    # ---------- what a player has ----------
    # ---------- Bedwars effects ----------
    def bw_owned(self, player):
        owned = set(self.owned.get(str(player.xuid), []))
        prog = getattr(self.plugin, "progress", None)
        wins = 0
        if prog is not None:
            try:
                st = prog.stats(player)
                wins = st.get("bw_wins", 0) + st.get("pvp_wins", 0)
            except Exception:
                wins = 0
        owned |= {cid for cid, need in WIN_EARNED.items() if wins >= need}
        if player.is_op:
            owned |= set(BW_WIN) | set(BW_KILL)
        return owned

    def bw_effect(self, player, kind, loc):
        """Plays this player's chosen Bedwars effect (kind "win" or "kill") at loc."""
        cfg = self.settings(player)
        cid = cfg.get("bw_win" if kind == "win" else "bw_kill")
        if not cid or cid not in self.bw_owned(player):
            return
        dim = player.dimension.name.lower()
        where = "nether" if "nether" in dim else "the_end" if "end" in dim else "overworld"
        x, y, z = f"{loc.x:.1f}", f"{loc.y:.1f}", f"{loc.z:.1f}"
        run = lambda c: self.plugin.server.dispatch_command(self.plugin.server.command_sender, f"execute in {where} run {c}")
        if cid == "bw_win_fireworks":
            for dx, dz in ((2, 0), (-2, 0), (0, 2), (0, -2)):
                run(f"summon fireworks_rocket {loc.x + dx:.1f} {y} {loc.z + dz:.1f}")
        elif cid in ("bw_win_lightning", "bw_kill_lightning"):
            run(f"particle minecraft:electric_spark_particle {x} {float(y) + 1:.1f} {z}")
            run(f"playsound ambient.weather.thunder @a[x={x},y={y},z={z},r=24] {x} {y} {z} 0.6 1.2")
            for i in range(6):
                run(f"particle minecraft:electric_spark_particle {x} {float(y) + i * 0.5:.1f} {z}")
        elif cid == "bw_win_rainbow":
            for p in ("minecraft:totem_particle", "minecraft:villager_happy", "minecraft:endrod"):
                run(f"particle {p} {x} {float(y) + 1:.1f} {z}")
            run(f"playsound random.totem @a[x={x},y={y},z={z},r=24] {x} {y} {z} 0.5 1.0")
        elif cid == "bw_win_dragon":
            run(f"particle minecraft:dragon_breath_trail {x} {float(y) + 1:.1f} {z}")
            run(f"playsound mob.enderdragon.growl @a[x={x},y={y},z={z},r=32] {x} {y} {z} 0.5 1.0")
        elif cid == "bw_kill_hearts":
            for i in range(3):
                run(f"particle minecraft:heart_particle {x} {float(y) + 1 + i * 0.4:.1f} {z}")
        elif cid == "bw_kill_smoke":
            run(f"particle minecraft:large_explosion {x} {float(y) + 1:.1f} {z}")
        elif cid == "bw_kill_galaxy":
            for p in ("minecraft:obsidian_glow_dust_particle", "minecraft:endrod", "minecraft:dragon_breath_trail"):
                run(f"particle {p} {x} {float(y) + 1:.1f} {z}")
            run(f"playsound random.orb @a[x={x},y={y},z={z},r=16] {x} {y} {z} 0.6 0.6")
        elif cid == "bw_win_confetti":
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                run(f"particle minecraft:totem_particle {loc.x + dx:.1f} {float(y) + 2:.1f} {loc.z + dz:.1f}")
            run(f"playsound random.toast @a[x={x},y={y},z={z},r=24] {x} {y} {z} 0.7 1.3")
        elif cid == "bw_kill_notes":
            for i in range(3):
                run(f"particle minecraft:note_particle {x} {float(y) + 1.5 + i * 0.3:.1f} {z}")

    def bw_menu(self, player):
        owned = self.bw_owned(player)
        cfg = self.settings(player)
        form = ActionForm(title=ui.title("Kill & victory effects", "play"), content=ui.page([
            ui.intro("They play in Bedwars and PvP: victory effects when you win, kill effects when you knock someone out."),
            "§7Get more in the Store, the Season Pass, or by winning games (Bedwars and PvP wins: 10, 25, 50 and 100)."]))
        for kind, table, key in (("Victory", BW_WIN, "bw_win"), ("Kill", BW_KILL, "bw_kill")):
            for cid, name in table.items():
                if cid in owned:
                    on = cfg.get(key) == cid
                    form.add_button(ui.button(f"{kind}: {name}", "Selected" if on else "Tap to use", "§a" if on else ""), icon="textures/ui/gsmp_mi_check" if on else None,
                                    on_click=lambda p, k=key, c=cid: self.bw_pick(p, k, c))
                else:
                    need = WIN_EARNED.get(cid)
                    form.add_button(ui.button(f"{kind}: {name}", f"Win {need} games" if need else "Store or Season Pass", "§7"), on_click=self.bw_menu)
        form.add_button(ui.button("No effects", "Turn them all off"), icon="textures/ui/gsmp_mi_close", on_click=lambda p: self.bw_pick(p, None, None))
        ui.back(form, self.menu)
        player.send_form(form)

    def bw_pick(self, player, key, cid):
        cfg = self.settings(player)
        if key is None:
            cfg.pop("bw_win", None)
            cfg.pop("bw_kill", None)
        else:
            cfg[key] = cid
        self.save()
        player.send_message("§aEffects saved.")
        self.bw_menu(player)

    def has(self, player):
        items = set(self.owned.get(str(player.xuid), []))
        plans = getattr(self.plugin, "plans", None)
        if plans:
            items.update(plans.plan_for(player).get("cosmetics", []))
        if player.is_op:
            items.update(TRAILS)
            items.update(JOIN)
        return items

    def join_text(self, player):
        """The player's own join message (the Store cosmetic), if they have it and wrote one. Also shown in #Chat on the website."""
        try:
            if "join_message" in self.has(player):
                return " ".join(str(self.settings(player).get("message") or "").split())[:60]
        except Exception:
            pass
        return ""

    def settings(self, player):
        return self.choice.setdefault(str(player.xuid), {"trail": None, "firework": True, "sound": True, "message": ""})

    def save(self):
        self.eco.set_config("cosmetics_choice", self.choice)

    # ---------- /cosmetics ----------
    def menu(self, player):
        if not hasattr(player, "xuid"):
            return player.send_message("Only players can use /cosmetics.")
        mine = self.has(player)
        s = self.settings(player)
        trail = TRAILS.get(s.get("trail") or "", (None,))[0]
        nv = self.night.get(str(player.xuid), 0)
        lines = [ui.kv("Trail", trail or "off", 12)]
        if nv > time.time():
            left = int(nv - time.time())
            lines.append(ui.kv("Night Vision", f"{left // 86400}d {left % 86400 // 3600}h left", 12))
        if not mine:
            lines.append("§7You don't have any cosmetics yet. Get trails and join effects at galaxymc.us/store "
                         "(Galaxy+ and Pro+ include some).")
        form = ActionForm(title=ui.title("Cosmetics", "pets"), content=ui.intro("Trails, join effects and more.") + "\n" + "\n".join(lines))
        for cid, (name, _, icon) in TRAILS.items():
            if cid in mine:
                on = s.get("trail") == cid
                form.add_button(ui.button(f"{name} trail", "On · tap to turn off" if on else "Tap to use", "§a" if on else ""), icon=icon,
                                on_click=lambda p, c=cid: self.pick_trail(p, c))
        if any(j in mine for j in JOIN):
            form.add_button(ui.button("Join effects", "Firework, chime, message"), icon="textures/ui/gsmp_mi_fireworks", on_click=self.join_form)
        form.add_button(ui.button("Kill & victory effects", "Bedwars and PvP"), icon="textures/ui/gsmp_mi_bed", on_click=self.bw_menu)
        ui.close(form)
        player.send_form(form)

    def pick_trail(self, player, cid):
        if cid not in self.has(player):
            return player.send_message("§cYou don't have that trail. Get it at galaxymc.us/store.")
        s = self.settings(player)
        s["trail"] = None if s.get("trail") == cid else cid
        self.save()
        player.send_message(f"§dTrail: §f{TRAILS[s['trail']][0] if s['trail'] else 'off'}")

    def join_form(self, player):
        mine = self.has(player)
        s = self.settings(player)
        controls = []
        keys = []
        if "join_firework" in mine:
            controls.append(Toggle(JOIN["join_firework"], bool(s.get("firework", True))))
            keys.append("firework")
        if "join_sound" in mine:
            controls.append(Toggle(JOIN["join_sound"], bool(s.get("sound", True))))
            keys.append("sound")
        if "join_message" in mine:
            controls.append(TextInput("Join message (shown after your name, e.g. 'has entered the galaxy!')",
                                      "has entered the galaxy!", s.get("message") or ""))
            keys.append("message")

        def submit(p, data):
            values = json.loads(data) if isinstance(data, str) else data
            for k, v in zip(keys, values):
                if k == "message":
                    text = " ".join(str(v or "").split())[:60]
                    cf = getattr(self.plugin, "chatfilter", None)
                    if text and cf and cf.bad_spans(text):
                        p.send_message("§cThat message isn't allowed.")
                        continue
                    s["message"] = text.replace("§", "")
                else:
                    s[k] = bool(v)
            self.save()
            p.send_message("§aJoin effects saved.")

        player.send_form(ModalForm(title=ui.title("Join effects", "progress"), controls=controls, on_submit=submit))

    # ---------- joining ----------
    def on_join(self, player):
        mine = self.has(player)
        s = self.settings(player)
        if s.get("trail") and s["trail"] not in mine:  # e.g. their plan ended
            s["trail"] = None
        # The message and the sound go out a second after the join event (not inside it: the joining player is not in
        # the world yet, and a sound at a location that isn't there yet is not safe), to everyone online then.
        if "join_message" in mine and s.get("message"):
            text = f"§d✦ §f{player.name}§d {s['message']}"
            later(self.plugin, player, lambda _p: self.tell_all(text), 20)
        if "join_sound" in mine and s.get("sound", True):
            later(self.plugin, player, lambda _p: self.sound_all(), 20)
        if "join_firework" in mine and s.get("firework", True):
            later(self.plugin, player, self.firework, 40)
        if self.night.get(str(player.xuid), 0) > time.time():
            later(self.plugin, player, self.night_vision_for, 40)

    def tell_all(self, text):
        for p in list(self.plugin.server.online_players):
            try:
                p.send_message(text)
            except Exception:
                pass

    def sound_all(self):
        for p in list(self.plugin.server.online_players):
            try:
                p.play_sound(p.location, "random.levelup", 0.6, 1.4)
            except Exception:
                pass

    def firework(self, player):
        try:
            if not player.is_valid:
                return
        except Exception:
            pass
        name = player.name.replace('"', "")
        server = self.plugin.server
        server.dispatch_command(server.command_sender, f'execute as "{name}" at @s run summon fireworks_rocket ~ ~1 ~')
        l = player.location
        for p in server.online_players:
            try:
                if p.dimension.name == player.dimension.name:
                    for dy in (1.0, 1.6, 2.2):
                        p.spawn_particle("minecraft:totem_particle", l.x, l.y + dy, l.z)
                    p.play_sound(l, "firework.launch", 1.0, 1.0)
            except Exception:
                pass

    # ---------- Night Vision ----------
    def night_vision_for(self, player):
        until = self.night.get(str(player.xuid), 0)
        left = int(until - time.time())
        if left <= 0:
            return
        name = player.name.replace('"', "")
        secs = min(left, 60)
        self.plugin.server.dispatch_command(self.plugin.server.command_sender, f'effect "{name}" night_vision {secs} 0 true')

    def apply_night_vision(self):
        now = time.time()
        for p in self.plugin.server.online_players:
            until = self.night.get(str(p.xuid), 0)
            if until > now:
                self.night_vision_for(p)
            elif until and now - until < 120:  # just ended
                # only Night Vision ends (a "clear" would also remove the player's own potions)
                self.plugin.server.dispatch_command(self.plugin.server.command_sender, f'effect "{p.name.replace(chr(34), "")}" night_vision 0')
                p.send_message("§7Your Night Vision has ended. Get more at galaxymc.us/store.")
                self.night.pop(str(p.xuid), None)
                self.eco.set_config("night_vision", self.night)

    # ---------- every 4 ticks: trails; every 30 s: Night Vision ----------
    def tick(self):
        self._nv_ticks += TRAIL_TICKS
        if self._nv_ticks >= 600:
            self._nv_ticks = 0
            self.apply_night_vision()
            # forget the trail spot of everyone who left (the dict would only ever grow)
            if self.last:
                here = {str(p.xuid) for p in self.plugin.server.online_players}
                for k in [k for k in self.last if k not in here]:
                    self.last.pop(k, None)
        players = list(self.plugin.server.online_players)
        if not players or not self.choice:
            return
        for p in players:
            s = self.choice.get(str(p.xuid))
            if not s or not s.get("trail"):
                continue
            trail = TRAILS.get(s["trail"])
            if not trail:
                continue
            l = p.location
            pos = (round(l.x, 1), round(l.y, 1), round(l.z, 1))
            if self.last.get(str(p.xuid)) == pos:  # only while moving
                continue
            self.last[str(p.xuid)] = pos
            if s["trail"] not in self.has(p):
                s["trail"] = None
                continue
            dim = p.dimension.name
            for viewer in players:
                try:
                    if viewer.dimension.name != dim:
                        continue
                    v = viewer.location
                    if (v.x - l.x) ** 2 + (v.z - l.z) ** 2 > VIEW * VIEW:
                        continue
                    viewer.spawn_particle(trail[1], l.x, l.y + 0.2, l.z)
                except Exception:
                    pass
