"""Boss raids. Staff schedule one on the website (Events calendar) or start one with /raid start. A huge boss appears at the
raid spot, everyone fights it together, a boss bar shows its health, and everyone who helped gets loot: money and crate keys.

How it works (simple on purpose):
* The boss is a normal Minecraft mob. We never let it die the normal way. Every hit is counted as raid damage and the boss
  keeps its real health topped up; the raid's own health (a bigger number) is what the boss bar shows.
* Everyone who hits the boss is a fighter. When the raid's health is gone the boss falls and loot goes out by damage share.
* If nobody finishes it in 20 minutes the boss leaves (a small thank-you for the fighters).
* Staff set the spot once: stand where the boss should appear and type /raid setspot.
"""

import math
import random
import time

from endstone_galaxylink import money

BOSSES = {
    "ravager": {"name": "Void Ravager", "mob": "minecraft:ravager", "color": "PURPLE", "base_hp": 700, "per_player": 160,
                "minion": "minecraft:zombie", "intro": "A huge horned beast from the edge of the End!"},
    "golem": {"name": "Cosmic Colossus", "mob": "minecraft:iron_golem", "color": "BLUE", "base_hp": 900, "per_player": 200,
              "minion": "minecraft:skeleton", "intro": "A giant made of star-metal stomps into view!"},
}
SPOT_KEY = "raid_spot"
MAX_SECONDS = 20 * 60        # the boss leaves after this long
LEASH = 40.0                 # the boss walks back if it gets this far from the spot
BAR_RADIUS = 70.0            # players this close to the boss see its health bar
PHASES = (0.75, 0.5, 0.25)   # health shares where reinforcements arrive
MIN_SHARE = 0.01             # fighters need this share of the damage for loot
STATE_EVERY = 10             # seconds between updates to the website
REAL_HEALTH = 1000           # the boss's own health, kept topped up

# Loot (cents). Everyone with at least MIN_SHARE of the damage gets the base; the rest is for the best fighters.
LOOT = {"base_cents": 4000, "base_keys": {"common": 1}, "big_share": 0.15, "big_keys": {"rare": 1},
        "top": [(15000, {"galaxy": 1}), (7500, {"rare": 1}), (7500, {})],   # 1st, 2nd, 3rd place
        "last_hit": (5000, {"rare": 1}), "thanks_cents": 500}


def hp_for(boss_key, online):
    b = BOSSES[boss_key]
    return int(b["base_hp"] + b["per_player"] * max(1, min(20, online)))


def compute_loot(fighters, hp_max, won, last_hit=None, loot=None):
    """fighters: {xuid: {"name", "damage", "hits"}} -> {xuid: {"cents", "keys", "why"}}. Pure, so it can be tested."""
    loot = loot or LOOT
    out = {}
    total = max(1, sum(f["damage"] for f in fighters.values()))
    order = sorted(fighters.items(), key=lambda kv: -kv[1]["damage"])
    for rank, (xuid, f) in enumerate(order):
        share = f["damage"] / max(1, hp_max if won else total)
        eligible = f["damage"] / total >= MIN_SHARE and f["damage"] > 0
        if not eligible:
            continue
        if not won:
            out[xuid] = {"cents": loot["thanks_cents"], "keys": {}, "why": "fighting the boss"}
            continue
        cents, keys, why = loot["base_cents"], dict(loot["base_keys"]), ["helping"]
        if share >= loot["big_share"]:
            for k, n in loot["big_keys"].items():
                keys[k] = keys.get(k, 0) + n
        if rank < len(loot["top"]):
            c, k = loot["top"][rank]
            cents += c
            for kk, n in k.items():
                keys[kk] = keys.get(kk, 0) + n
            why.append(["the most damage", "2nd place", "3rd place"][rank])
        if xuid == last_hit:
            cents += loot["last_hit"][0]
            for kk, n in loot["last_hit"][1].items():
                keys[kk] = keys.get(kk, 0) + n
            why.append("the final blow")
        out[xuid] = {"cents": cents, "keys": keys, "why": ", ".join(why)}
    return out


def fmt_keys(keys):
    names = {"common": "Common", "rare": "Rare", "galaxy": "Galaxy"}
    return ", ".join(f"{n} {names[k]} key{'s' if n != 1 else ''}" for k, n in keys.items() if n)


class Raids:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.raid = None          # the raid running now
        self.back = {}            # uuid -> where they were before /raid
        self._n = 0
        self._sweep_at = 0.0

    # ---------- helpers ----------
    def cmd(self, text):
        try:
            from endstone_galaxylink.safety import run_cmd
            run_cmd(self.plugin, text)
        except Exception:
            pass

    def voice(self):
        v = getattr(self.plugin, "_voice", None)
        return v if v is not None and getattr(v, "ws", None) else None

    def send(self, obj):
        v = self.voice()
        if v is not None:
            try:
                v.send_json(obj)
            except Exception:
                pass

    def players(self):
        return list(self.plugin.server.online_players)

    def spot(self):
        s = self.eco.get_config(SPOT_KEY)
        return s if isinstance(s, dict) and {"x", "y", "z"} <= set(s) else None

    def dim(self, name=None):
        return self.plugin.server.level.get_dimension(name or (self.spot() or {}).get("dim") or "Overworld")

    def loc(self, x, y, z, dim=None):
        from endstone.level import Location
        return Location(dim or self.dim(), float(x), float(y), float(z), 0.0, 0.0)

    @staticmethod
    def alive(actor):
        try:
            return actor is not None and actor.is_valid and not actor.is_dead
        except Exception:
            return False

    def fresh(self, r, ids):
        """{runtime id: actor} for the raid's own mobs that exist right now, in the raid's dimension.

        An actor object must never be kept from one tick to the next: once the mob dies or despawns, the native object is
        gone and touching the old one can crash the whole server. So the raid only remembers ids and asks again here.
        Use the result inside the same tick only."""
        out = {}
        if not ids:
            return out
        try:
            dim = self.dim((r.get("spot") or {}).get("dim"))
            for a in dim.actors:
                try:
                    rid = a.runtime_id
                except Exception:
                    continue
                if rid in ids:
                    out[rid] = a
        except Exception:
            pass
        return out

    def find_boss(self, r):
        """The boss as a fresh object, or None when it is gone."""
        b = self.fresh(r, {r["boss_id"]}).get(r["boss_id"]) if r.get("boss_id") is not None else None
        return b if self.alive(b) else None

    @staticmethod
    def title(p, big, small="", stay=60):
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

    def say_all(self, text):
        for p in self.players():
            p.send_message(text)

    def busy(self):
        return self.raid is not None

    def fighting(self, player):
        r = self.raid
        return r is not None and str(player.unique_id) in r["bar_uids"]

    # ---------- website ----------
    def from_website(self, msg):
        kind = msg.get("type")
        if kind == "raid_start":
            self.start(str(msg.get("boss") or "ravager"), raid_id=int(msg.get("raidId") or 0), title=str(msg.get("title") or ""))
        elif kind == "raid_stop":
            if self.raid is not None and (int(msg.get("raidId") or 0) == self.raid["id"] or not self.raid["id"]):
                self.finish(False, note="Cancelled by staff.", result="cancelled")

    def refuse(self, raid_id, note):
        if raid_id:
            self.send({"type": "raid_end", "raidId": raid_id, "result": "failed", "note": note, "seconds": 0, "hpLeft": 0, "players": []})

    # ---------- starting ----------
    def start(self, boss_key, raid_id=0, title="", by=None):
        b = BOSSES.get(boss_key)
        if b is None:
            return self.refuse(raid_id, "Unknown boss.")
        if self.raid is not None:
            return self.refuse(raid_id, "A raid is already running.")
        spot = self.spot()
        if spot is None:
            return self.refuse(raid_id, "No raid spot is set. A staff member must stand where the boss should appear and type /raid setspot.")
        online = len(self.players())
        dim = self.dim()
        try:
            boss = dim.spawn_actor(self.loc(spot["x"], spot["y"], spot["z"], dim), b["mob"])
        except Exception as e:
            self.plugin.logger.warning(f"Raid: couldn't spawn the boss: {e}")
            return self.refuse(raid_id, "The boss couldn't appear (is the raid spot loaded?).")
        hp_max = hp_for(boss_key, online)
        try:
            boss.max_health = REAL_HEALTH
            boss.health = REAL_HEALTH
        except Exception:
            pass
        try:
            boss.name_tag = f"§c§l{b['name']}"
            boss.is_name_tag_always_visible = True
            boss.add_scoreboard_tag("gx_raid_boss")
        except Exception:
            pass
        try:
            from endstone.boss import BarColor, BarStyle
            bar = self.plugin.server.create_boss_bar(f"§c§l{b['name']}", getattr(BarColor, b["color"]), BarStyle.SEGMENTED_10)
        except Exception as e:
            self.plugin.logger.warning(f"Raid: no boss bar: {e}")
            bar = None
        self.raid = {"id": raid_id, "boss_key": boss_key, "name": b["name"], "title": title or f"Boss raid: {b['name']}", "boss": boss,
                     "boss_id": getattr(boss, "runtime_id", None), "bar": bar, "bar_uids": set(), "hp_max": hp_max, "hp_left": hp_max,
                     "fighters": {}, "last_hit": None, "phase": 0, "minion_ids": [], "started": time.time(), "state_at": 0.0,
                     "ending": False, "respawns": 0, "spot": spot, "by": by}
        for p in self.players():
            self.title(p, "§c§lBOSS RAID", f"§f{b['name']} has appeared! §7Type §e/raid", 100)
            self.sound(p, "mob.enderdragon.growl", 0.7, 0.8)
        self.say_all(f"§c§lBOSS RAID §r§f{b['name']} has appeared! §7{b['intro']} Type §e/raid§7 to join the fight. Everyone who helps earns loot.")
        self.send_state(force=True)

    # ---------- the fight ----------
    def is_boss(self, actor):
        r = self.raid
        if r is None or actor is None:
            return False
        try:
            return actor.runtime_id == r["boss_id"]
        except Exception:
            return False

    def on_damage(self, event):
        """Counts hits on the boss. Returns True when the hit was about the boss."""
        r = self.raid
        if r is None or r["ending"]:
            return False
        victim = event.actor
        if not self.is_boss(victim):
            return False
        attacker = None
        try:
            attacker = event.damage_source.actor
        except Exception:
            pass
        if attacker is None or not hasattr(attacker, "xuid"):
            event.is_cancelled = True    # only players can hurt the boss (no lava, no traps)
            return True
        try:
            dmg = max(0.0, float(event.damage))
        except Exception:
            dmg = 1.0
        try:   # the boss's own health never runs out: the hit lands (knockback, flash) but barely scratches
            event.damage = max(0.01, min(dmg, float(victim.health) - 50.0))
        except Exception:
            pass
        self.hit(str(attacker.xuid), attacker.name, dmg, attacker)
        return True

    def hit(self, xuid, name, dmg, player=None):
        r = self.raid
        if r is None or r["ending"] or dmg <= 0:
            return
        f = r["fighters"].setdefault(xuid, {"name": name, "damage": 0, "hits": 0})
        f["name"] = name
        f["damage"] += int(round(dmg))
        f["hits"] += 1
        r["hp_left"] = max(0, r["hp_left"] - int(round(dmg)))
        if player is not None:
            self.show_bar(player)
        if r["hp_left"] <= 0:
            r["last_hit"] = xuid
            r["ending"] = True
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.finish(True), delay=2)

    def show_bar(self, player):
        r = self.raid
        if r is None or r["bar"] is None:
            return
        uid = str(player.unique_id)
        if uid not in r["bar_uids"]:
            r["bar_uids"].add(uid)
            try:
                r["bar"].add_player(player)
            except Exception:
                pass

    def on_death(self, event):
        """The boss's own health ran out anyway (it shouldn't): put it back where it was with the same raid health."""
        r = self.raid
        if r is None or r["ending"] or not self.is_boss(event.actor):
            return False
        if r["respawns"] >= 3:
            self.finish(False, note="The boss could not be kept in the arena.")
            return True
        r["respawns"] += 1
        self.plugin.server.scheduler.run_task(self.plugin, self.respawn_boss, delay=20)
        return True

    def respawn_boss(self):
        r = self.raid
        if r is None or r["ending"]:
            return
        b = BOSSES[r["boss_key"]]
        try:
            dim = self.dim(r["spot"].get("dim"))
            boss = dim.spawn_actor(self.loc(r["spot"]["x"], r["spot"]["y"], r["spot"]["z"], dim), b["mob"])
            boss.max_health = REAL_HEALTH
            boss.health = REAL_HEALTH
            boss.name_tag = f"§c§l{b['name']}"
            boss.is_name_tag_always_visible = True
            boss.add_scoreboard_tag("gx_raid_boss")
            r["boss"], r["boss_id"] = boss, getattr(boss, "runtime_id", None)   # (object only valid this tick; tick() looks it up again)
        except Exception:
            self.finish(False, note="The boss could not be kept in the arena.")

    def reinforcements(self):
        r = self.raid
        b = BOSSES[r["boss_key"]]
        boss = r["boss"]   # (looked up fresh by tick() just before this)
        if boss is None:
            return
        n = 2 + min(6, len(r["bar_uids"]) // 2)
        for _ in range(n):
            ang = random.uniform(0, math.tau)
            try:
                m = boss.dimension.spawn_actor(self.loc(boss.location.x + math.cos(ang) * 5, boss.location.y, boss.location.z + math.sin(ang) * 5, boss.dimension), b["minion"])
                m.name_tag = "§7Raid minion"
                m.add_scoreboard_tag("gx_raid_minion")
                r["minion_ids"].append(m.runtime_id)   # the id, never the object (it is gone once the minion dies)
            except Exception:
                break
        self.say_all(f"§c{r['name']} §7calls for help! Watch out for the minions.")

    def tick(self):
        """Once a second."""
        self._n += 1
        r = self.raid
        t = time.time()
        if r is None:
            if t - self._sweep_at > 600:   # leftovers from a crash or restart (it looks at every mob in a dimension: not often)
                self._sweep_at = t
                self.sweep()
            return
        if r["ending"]:
            return
        boss = r["boss"] = self.find_boss(r)   # a fresh object every second (never one kept from before)
        if boss is None:
            if r["respawns"] >= 3 or t - r["started"] > MAX_SECONDS:
                return self.finish(False, note="The boss could not be kept in the arena.")
            return
        # time is up
        if t - r["started"] > MAX_SECONDS:
            return self.finish(False, note="Time ran out.")
        try:
            if boss.health < REAL_HEALTH * 0.9:
                boss.health = REAL_HEALTH
            # keep the boss near the spot
            d = math.hypot(boss.location.x - r["spot"]["x"], boss.location.z - r["spot"]["z"])
            if d > LEASH:
                boss.teleport(self.loc(r["spot"]["x"], r["spot"]["y"], r["spot"]["z"], boss.dimension))
        except Exception:
            pass
        # reinforcements at 75/50/25 percent
        share = r["hp_left"] / max(1, r["hp_max"])
        while r["phase"] < len(PHASES) and share <= PHASES[r["phase"]]:
            r["phase"] += 1
            self.reinforcements()
        # boss bar: progress and who sees it (whoever is near, plus everyone who has fought)
        if r["bar"] is not None:
            try:
                r["bar"].progress = max(0.0, min(1.0, share))
                r["bar"].title = f"§c§l{r['name']} §r§f{int(share * 100)}%"
                for p in self.players():
                    uid = str(p.unique_id)
                    near = False
                    try:
                        near = p.dimension.name == boss.dimension.name and p.location.distance(boss.location) < BAR_RADIUS
                    except Exception:
                        pass
                    if near and uid not in r["bar_uids"]:
                        self.show_bar(p)
                    elif not near and uid in r["bar_uids"] and uid not in {x for x in r["fighters"]} and str(p.xuid) not in r["fighters"]:
                        r["bar_uids"].discard(uid)
                        r["bar"].remove_player(p)
            except Exception:
                pass
        self.send_state()

    def sweep(self):
        """Removes bosses and minions left behind (after a crash or a restart in the middle of a raid)."""
        if self.spot() is None:   # no raid spot, so there has never been a boss
            return
        try:
            for a in list(self.dim().actors):   # only the raid's own dimension
                try:
                    tags = a.scoreboard_tags
                except Exception:
                    continue
                if "gx_raid_boss" in tags or "gx_raid_minion" in tags:
                    a.remove()
        except Exception:
            pass

    # ---------- website updates ----------
    def top(self, n=10):
        r = self.raid
        order = sorted(r["fighters"].items(), key=lambda kv: -kv[1]["damage"])[:n]
        return [{"xuid": x, "name": f["name"], "damage": f["damage"]} for x, f in order]

    def send_state(self, force=False):
        r = self.raid
        if r is None or not r["id"]:
            return
        t = time.time()
        if not force and t - r["state_at"] < STATE_EVERY:
            return
        r["state_at"] = t
        self.send({"type": "raid_state", "raidId": r["id"], "hpMax": r["hp_max"], "hpLeft": r["hp_left"],
                   "players": len(r["fighters"]), "top": self.top()})

    # ---------- the end ----------
    def finish(self, won, note="", result=None):
        r = self.raid
        if r is None:
            return
        self.raid = None
        result = result or ("won" if won else "failed")
        # the boss and minions are looked up again by id now (they may have died or despawned since): never the old objects
        ids = set(r["minion_ids"]) | ({r["boss_id"]} if r.get("boss_id") is not None else set())
        mobs = self.fresh(r, ids)
        boss = mobs.get(r.get("boss_id"))
        try:
            if won and self.alive(boss):
                loc = boss.location
                self.cmd(f"particle minecraft:huge_explosion_emitter {loc.x:.1f} {loc.y + 1:.1f} {loc.z:.1f}")
        except Exception:
            pass
        for m in mobs.values():
            try:
                if self.alive(m):
                    m.remove()
            except Exception:
                pass
        if r["bar"] is not None:
            try:
                r["bar"].remove_all()
            except Exception:
                pass
        seconds = int(time.time() - r["started"])
        fighters = r["fighters"]
        loot = compute_loot(fighters, r["hp_max"], won, r["last_hit"]) if result != "cancelled" else {}
        for xuid, l in loot.items():
            name = fighters[xuid]["name"]
            try:
                if l["cents"]:
                    self.eco.add(xuid, name, l["cents"])
                for kind, n in l["keys"].items():
                    if n:
                        self.plugin.progress.add_keys(xuid, name, kind, n)
            except Exception as e:
                self.plugin.logger.warning(f"Raid loot for {name}: {e}")
        self.record_stats(fighters, won, r["last_hit"])
        # tell everyone
        top = sorted(fighters.items(), key=lambda kv: -kv[1]["damage"])[:3]
        medals = ["§6#1", "§7#2", "§c#3"]
        if won:
            self.say_all(f"§a§lVICTORY! §r§f{r['name']} has been defeated in {seconds // 60}:{seconds % 60:02d}!")
            for i, (x, f) in enumerate(top):
                self.say_all(f"  {medals[i]} §f{f['name']} §7({f['damage']:,} damage)")
        elif result == "cancelled":
            self.say_all(f"§e{r['name']} §7left. The raid was ended by staff.")
        else:
            self.say_all(f"§e{r['name']} §7got away this time. {note}".strip())
        for p in self.players():
            l = loot.get(str(p.xuid))
            if l:
                parts = ([f"§e{money.fmt(l['cents'])}"] if l["cents"] else []) + ([f"§d{fmt_keys(l['keys'])}"] if fmt_keys(l["keys"]) else [])
                p.send_message(f"§aRaid loot: {'§7, '.join(parts)}§7 for {l['why']}.")
                self.sound(p, "random.levelup", 0.8, 1.0)
        self.send({"type": "raid_end", "raidId": r["id"], "result": result, "note": note, "seconds": seconds, "hpMax": r["hp_max"],
                   "hpLeft": r["hp_left"], "players": [{"xuid": x, "name": f["name"], "damage": f["damage"], "hits": f["hits"], "last": x == r["last_hit"]}
                                                       for x, f in fighters.items()]})

    def record_stats(self, fighters, won, last_hit):
        """Counts raids for achievements (works for players who already left, too)."""
        prog = getattr(self.plugin, "progress", None)
        if prog is None:
            return
        for xuid, f in fighters.items():
            try:
                prog.bump(xuid, "raids", 1, name=f["name"])
                prog.bump(xuid, "raid_damage", f["damage"], name=f["name"])
                if won:
                    prog.bump(xuid, "raid_wins", 1, name=f["name"])
                    if xuid == last_hit:
                        prog.bump(xuid, "raid_last_hits", 1, name=f["name"])
                p = next((x for x in self.players() if str(x.xuid) == xuid), None)
                if p is not None:
                    prog.check_achievements(p)
            except Exception as e:
                self.plugin.logger.warning(f"Raid stats: {e}")

    def stopping(self):
        r = self.raid
        if r is not None:
            self.finish(False, note="The server is restarting.", result="failed")

    # ---------- players ----------
    def on_quit(self, player):
        r = self.raid
        uid = str(player.unique_id)
        self.back.pop(uid, None)
        if r is not None and uid in r["bar_uids"]:
            r["bar_uids"].discard(uid)
            try:
                r["bar"].remove_player(player)
            except Exception:
                pass

    def join(self, player):
        r = self.raid
        if r is None:
            return player.send_message("§7There's no boss raid right now. Watch §egalaxymc.us§7 (Events) for the next one!")
        for name in ("bedwars", "pvp"):
            mg = getattr(self.plugin, name, None)
            try:
                if mg is not None and (str(player.unique_id) in mg.players or (name == "bedwars" and str(player.unique_id) in mg.queue)):
                    return player.send_message("§cFinish your other game first.")
            except Exception:
                pass
        uid = str(player.unique_id)
        try:
            if uid not in self.back:   # plain numbers, not the Location object (it can be long gone when they leave)
                l = player.location
                self.back[uid] = (player.dimension.name, l.x, l.y, l.z)
            s = r["spot"]
            d = self.dim(s.get("dim"))
            # a few steps away from the boss, never on top of it
            ang = random.uniform(0, math.tau)
            player.teleport(self.loc(s["x"] + math.cos(ang) * 14, s["y"] + 1, s["z"] + math.sin(ang) * 14, d))
        except Exception as e:
            return player.send_message(f"§cCouldn't take you to the raid: {e}")
        self.show_bar(player)
        self.title(player, f"§c{r['name']}", "§7Fight together!", 50)
        player.send_message("§aYou joined the raid. §7Stay close, hit it with everything. Type §e/raid leave§7 to go back.")

    def leave(self, player):
        uid = str(player.unique_id)
        loc = self.back.pop(uid, None)
        try:
            if loc is not None:
                player.teleport(self.loc(loc[1], loc[2], loc[3], self.dim(loc[0])))
            else:
                self.cmd(f'tp "{player.name.replace(chr(34), "")}" ~ ~ ~')
                self.plugin.teleports.spawn(player)
        except Exception:
            pass
        self.on_quit(player)
        player.send_message("§7You left the raid.")

    def status(self, sender):
        r = self.raid
        if r is None:
            return sender.send_message("§7No boss raid right now. Raids are announced in the Events calendar on §egalaxymc.us§7.")
        pct = int(100 * r["hp_left"] / max(1, r["hp_max"]))
        left = max(0, MAX_SECONDS - int(time.time() - r["started"]))
        top = " §7· ".join(f"§f{t['name']} §7{t['damage']:,}" for t in self.top(3)) or "§7nobody yet"
        sender.send_message(f"§c§l{r['name']}§r §7{pct}% health · {len(r['fighters'])} fighting · {left // 60}:{left % 60:02d} left. Top: {top}")

    # ---------- /raid ----------
    def command(self, sender, args):
        args = " ".join(args or []).split()
        sub = args[0].lower() if args else ""
        is_player = hasattr(sender, "xuid")
        if sub in ("setspot", "start", "stop", "spot") and not sender.is_op:
            return sender.send_message("§cOnly staff can do that.")
        if sub == "setspot":
            if not is_player:
                return sender.send_message("Players only.")
            l = sender.location
            spot = {"x": round(l.x, 1), "y": round(l.y, 1), "z": round(l.z, 1), "dim": sender.dimension.name}
            self.eco.set_config(SPOT_KEY, spot)
            self.cmd("tickingarea remove gx_raid_spot")
            self.cmd(f"tickingarea add circle {int(l.x)} {int(l.y)} {int(l.z)} 3 gx_raid_spot true")
            return sender.send_message(f"§aRaid spot set here ({int(l.x)}, {int(l.y)}, {int(l.z)}). §7Bosses will appear here. The area stays loaded.")
        if sub == "spot":
            s = self.spot()
            return sender.send_message(f"§bRaid spot: §f{s['x']:.0f}, {s['y']:.0f}, {s['z']:.0f} ({s.get('dim')})" if s else "§eNo raid spot yet. Stand where the boss should appear and type /raid setspot.")
        if sub == "start":
            key = (args[1].lower() if len(args) > 1 else "ravager")
            if key not in BOSSES:
                return sender.send_message(f"§eBosses: {', '.join(BOSSES)}. Example: /raid start ravager")
            if self.raid is not None:
                return sender.send_message("§eA raid is already running.")
            if self.spot() is None:
                return sender.send_message("§eSet the raid spot first: stand where the boss should appear and type /raid setspot.")
            sender.send_message("§bStarting a practice raid (it isn't saved on the website).")
            return self.start(key, raid_id=0, by=getattr(sender, "name", "staff"))
        if sub == "stop":
            if self.raid is None:
                return sender.send_message("§eNo raid is running.")
            self.finish(False, note="Ended by staff.", result="cancelled")
            return sender.send_message("§aRaid ended.")
        if not is_player:
            return sender.send_message("Players only.")
        if sub == "status":
            return self.status(sender)
        if sub == "leave":
            return self.leave(sender)
        return self.join(sender)
