"""Boss raids. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_raids.py"""
import re
import types
from pathlib import Path

from endstone_galaxylink import raids as R

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)
plain = lambda s: re.sub("§.", "", s or "")

# ---------- stand-ins for Endstone ----------
class Loc:
    def __init__(s, x=0.0, y=0.0, z=0.0, dim=None):
        s.x, s.y, s.z, s.dimension = x, y, z, dim
    def distance(s, o):
        return ((s.x - o.x) ** 2 + (s.y - o.y) ** 2 + (s.z - o.z) ** 2) ** 0.5
class Actor:
    _n = 100
    def __init__(s, kind, loc):
        Actor._n += 1
        s.runtime_id, s.type, s.location, s.is_valid, s.is_dead = Actor._n, kind, loc, True, False
        s.health = s.max_health = 100.0
        s.name_tag, s.is_name_tag_always_visible, s.tags, s.dimension = "", False, set(), loc.dimension
    def add_scoreboard_tag(s, t): s.tags.add(t)
    scoreboard_tags = property(lambda s: set(s.tags))
    def remove(s): s.is_valid = False
    def teleport(s, loc): s.location = loc
class Dim:
    name = "Overworld"
    def __init__(s): s.made, s.actors = [], []
    def spawn_actor(s, loc, kind):
        a = Actor(kind, loc); a.dimension = s; s.made.append(a); s.actors.append(a); return a
class Player:
    def __init__(s, name, xuid, dim, op=False):
        s.name, s.xuid, s.unique_id, s.is_op, s.dimension = name, str(xuid), f"u{xuid}", op, dim
        s.location, s.sent, s.titles = Loc(0, 0, 0, dim), [], []
    def send_message(s, m): s.sent.append(plain(m))
    def send_title(s, *a): s.titles.append(a)
    def play_sound(s, *a): pass
    def teleport(s, loc): s.location = loc
class Bar:
    def __init__(s, title): s.title, s.progress, s.players = title, 1.0, []
    def add_player(s, p): s.players.append(p)
    def remove_player(s, p): s.players.remove(p)
    def remove_all(s): s.players.clear()
class Server:
    def __init__(s, dim):
        s.dim, s.online_players, s.bars = dim, [], []
        s.level = types.SimpleNamespace(get_dimension=lambda n: dim, dimensions=[dim])
        s.scheduler = types.SimpleNamespace(run_task=lambda plugin, fn, delay=0, period=0: fn())   # runs at once
    def create_boss_bar(s, title, color, style):
        b = Bar(title); s.bars.append(b); return b
class Eco:
    def __init__(s): s.cfg, s.money = {}, {}
    def get_config(s, k): return s.cfg.get(k)
    def set_config(s, k, v): s.cfg[k] = v
    def add(s, xuid, name, cents): s.money[xuid] = s.money.get(xuid, 0) + cents
class Prog:
    def __init__(s): s.stats, s.keys, s.checked = {}, {}, []
    def bump(s, xuid, key, n=1, most=False, name=None): s.stats.setdefault(xuid, {}); s.stats[xuid][key] = s.stats[xuid].get(key, 0) + n
    def add_keys(s, xuid, name, kind, n): s.keys.setdefault(xuid, {}); s.keys[xuid][kind] = s.keys[xuid].get(kind, 0) + n
    def check_achievements(s, p): s.checked.append(p.name)
class Voice:
    def __init__(s): s.ws, s.out = True, []
    def send_json(s, o): s.out.append(o)

def make():
    dim = Dim()
    plugin = types.SimpleNamespace(economy=Eco(), progress=Prog(), server=Server(dim), _voice=Voice(),
                                   logger=types.SimpleNamespace(warning=lambda m: print("WARN", m)))
    r = R.Raids(plugin)
    r.loc = lambda x, y, z, d=None: Loc(x, y, z, d or dim)
    r.cmd = lambda t: None
    plugin.raids = r
    return r, plugin, dim

class Event:
    def __init__(s, actor, attacker, damage):
        s.actor, s.damage, s.is_cancelled = actor, damage, False
        s.damage_source = types.SimpleNamespace(actor=attacker)

# ---------- loot ----------
fighters = {"1": {"name": "A", "damage": 600, "hits": 40}, "2": {"name": "B", "damage": 300, "hits": 20},
            "3": {"name": "C", "damage": 90, "hits": 9}, "4": {"name": "D", "damage": 20, "hits": 2}, "5": {"name": "E", "damage": 1, "hits": 1}}
loot = R.compute_loot(fighters, 1000, True, last_hit="3")
ok(loot["1"]["keys"].get("galaxy") == 1 and loot["1"]["cents"] > loot["2"]["cents"] > loot["4"]["cents"], "first place gets the most; a galaxy key")
ok(loot["1"]["keys"].get("rare") == 1 and loot["2"]["keys"].get("rare", 0) >= 1, "15%+ of the damage earns a rare key")
ok(loot["3"]["keys"].get("rare") == 1 and "final blow" in loot["3"]["why"], "the last hit earns a rare key")
ok("5" not in loot, "a single scratch (under 1%) earns no loot")
ok(all(l["keys"].get("common") == 1 for l in loot.values()), "everyone eligible gets a common key")
lost = R.compute_loot(fighters, 1000, False)
ok(set(lost) == {"1", "2", "3", "4"} and all(l["cents"] == R.LOOT["thanks_cents"] and not l["keys"] for l in lost.values()), "if the boss escapes there is only a small thank-you")
ok(R.hp_for("ravager", 1) < R.hp_for("ravager", 10) < R.hp_for("ravager", 100) == R.hp_for("ravager", 20), "boss health grows with players and caps at 20")

# ---------- a whole raid ----------
r, plugin, dim = make()
a, b = Player("Alice", 1, dim), Player("Bob", 2, dim)
plugin.server.online_players = [a, b]
r.from_website({"type": "raid_start", "raidId": 7, "boss": "ravager"})
ok(r.raid is None and plugin._voice.out and plugin._voice.out[-1]["type"] == "raid_end" and "raid spot" in plugin._voice.out[-1]["note"], "no spot set: the website is told why")
plugin._voice.out.clear()
r.eco.set_config(R.SPOT_KEY, {"x": 10, "y": 64, "z": 10, "dim": "Overworld"})
r.from_website({"type": "raid_start", "raidId": 7, "boss": "ravager"})
ok(r.raid is not None and r.raid["hp_max"] == R.hp_for("ravager", 2), "raid starts with health for 2 players")
boss = r.raid["boss"]
ok("gx_raid_boss" in boss.tags and boss.max_health == R.REAL_HEALTH, "the boss is tagged and has its own big health")
ok(any("BOSS RAID" in plain(t[0]) for t in a.titles), "players see the title")
ok(plugin._voice.out[-1]["type"] == "raid_state" and plugin._voice.out[-1]["hpLeft"] == r.raid["hp_max"], "the website gets the first state")
r.from_website({"type": "raid_start", "raidId": 8, "boss": "golem"})
ok(plugin._voice.out[-1]["raidId"] == 8 and "already" in plugin._voice.out[-1]["note"], "a second raid is refused")

# hits
ev = Event(boss, a, 12.0)
ok(r.on_damage(ev) is True and ev.damage == 12.0 and r.raid["fighters"]["1"]["damage"] == 12, "a hit counts as raid damage and lands normally")
r2, plugin2, dim2 = make()
plugin2.server.online_players = [Player("Zed", 77, dim2)]
r2.eco.set_config(R.SPOT_KEY, {"x": 0, "y": 64, "z": 0, "dim": "Overworld"}); r2.start("ravager", raid_id=0)
huge = Event(r2.raid["boss"], plugin2.server.online_players[0], 5000.0)
r2.on_damage(huge)
ok(huge.damage <= r2.raid["boss"].health - 50 if r2.raid else True, "a huge hit can't kill the boss's own health (it is topped up every second)")
ev = Event(boss, None, 50.0)
ok(r.on_damage(ev) and ev.is_cancelled and r.raid["hp_left"] == r.raid["hp_max"] - 12, "only players can hurt the boss")
ok(r.on_damage(Event(Actor("minecraft:cow", Loc(0, 0, 0, dim)), a, 5.0)) is False, "other mobs are not the boss's business")
ok(len(plugin.server.bars) == 1 and a in plugin.server.bars[0].players, "fighters see the boss bar")

# phases
hp_max = r.raid["hp_max"]
r.hit("2", "Bob", hp_max * 0.3)   # now ~70% left
r.tick()
ok(r.raid["phase"] == 1 and any(x.type == "minecraft:zombie" for x in dim.made), "reinforcements arrive at 75%")
ok(abs(plugin.server.bars[0].progress - r.raid["hp_left"] / hp_max) < 1e-6, "the bar follows the health")

# boss wanders too far: it walks back
boss.location = Loc(200, 64, 200, dim)
r.tick()
ok(abs(boss.location.x - 10) < 1, "the boss is brought back to the spot")

# the win
r.hit("1", "Alice", hp_max)
ok(r.raid is None, "the raid ends when its health is gone")
end = [o for o in plugin._voice.out if o["type"] == "raid_end"][-1]
ok(end["raidId"] == 7 and end["result"] == "won" and {p["xuid"] for p in end["players"]} == {"1", "2"} and [p for p in end["players"] if p["last"]][0]["xuid"] == "1", "the website gets the result, with the last hit")
ok(plugin.economy.money.get("1", 0) > plugin.economy.money.get("2", 0) > 0 and plugin.progress.keys["1"].get("galaxy") == 1, "loot paid: money and keys")
ok(plugin.progress.stats["1"]["raid_wins"] == 1 and plugin.progress.stats["1"]["raid_last_hits"] == 1 and "raid_last_hits" not in plugin.progress.stats["2"], "stats counted for achievements")
ok(not boss.is_valid and all(not m.is_valid for m in dim.made), "the boss and minions are removed")
ok(plugin.server.bars[0].players == [], "the boss bar is cleared")
ok(any("VICTORY" in m for m in a.sent) and any("Raid loot" in m for m in a.sent), "players are told")

# timeout: the boss escapes
r, plugin, dim = make()
c = Player("Cara", 3, dim); plugin.server.online_players = [c]
r.eco.set_config(R.SPOT_KEY, {"x": 0, "y": 64, "z": 0, "dim": "Overworld"})
r.start("golem", raid_id=9)
r.hit("3", "Cara", 100)
r.raid["started"] -= R.MAX_SECONDS + 5
r.tick()
end = [o for o in plugin._voice.out if o["type"] == "raid_end"][-1]
ok(r.raid is None and end["result"] == "failed" and plugin.economy.money["3"] == R.LOOT["thanks_cents"], "time ran out: the boss escapes, fighters get a thank-you")

# the boss's own health running out
r, plugin, dim = make()
r.eco.set_config(R.SPOT_KEY, {"x": 0, "y": 64, "z": 0, "dim": "Overworld"})
plugin.server.online_players = []
r.start("ravager", raid_id=10)
first = r.raid["boss"]
first.is_dead = True
ok(r.on_death(types.SimpleNamespace(actor=first)) is True and r.raid["boss"] is not first and r.raid["respawns"] == 1, "a boss that dies by accident comes back with the same raid health")

# staff commands and joining
r, plugin, dim = make()
op, p = Player("Owner", 9, dim, op=True), Player("Pat", 10, dim)
plugin.server.online_players = [op, p]
r.command(p, ["setspot"]); ok("Only staff" in p.sent[-1], "players can't set the spot")
op.location = Loc(33, 70, 44, dim); r.command(op, ["setspot"]); ok(r.spot()["x"] == 33.0, "staff can set the spot")
r.command(p, []); ok("no boss raid" in p.sent[-1].lower(), "/raid with nothing running says so")
r.command(op, ["start", "ravager"]); ok(r.raid is not None and r.raid["id"] == 0, "staff can start a practice raid")
r.command(p, []); ok(r.raid is not None and str(p.unique_id) in r.raid["bar_uids"] and p.location.distance(Loc(33, 71, 44, dim)) < 20, "/raid takes a player to the fight and shows the bar")
r.command(p, ["leave"]); ok(str(p.unique_id) not in r.raid["bar_uids"] and any("left the raid" in m for m in p.sent), "/raid leave")
n = len(plugin._voice.out)
r.send_state(force=True); ok(len(plugin._voice.out) == n, "practice raids (id 0) are not sent to the website")
r.command(op, ["stop"]); ok(r.raid is None, "staff can stop it")

# wiring
src = (Path(__file__).resolve().parents[1] / "src/endstone_galaxylink/plugin.py").read_text(encoding="utf-8")
voice = (Path(__file__).resolve().parents[1] / "src/endstone_galaxylink/voice.py").read_text(encoding="utf-8")
ok('"raid": lambda: self.raids.command(sender, args)' in src and '"galaxylink.command.raid"' in src and "raids.tick" in src and '"raids.on_quit"' in src and "self.raids.stopping()" in src, "command, permission, timer, quit and shutdown hooks are in")
ok("self.raids.on_damage(event)" in src and "self.raids.on_death(event)" in src, "damage and death hooks are in")
ok('("raid_start", "raid_stop")' in voice and "plugin.raids.from_website" in voice, "the website's start and stop messages reach the raid")
print("FAILS:", fails)
raise SystemExit(1 if fails else 0)
