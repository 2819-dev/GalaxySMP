"""Co-op dungeons. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_dungeons.py"""
import re
import time
import types
from pathlib import Path

from endstone_galaxylink import dungeons as D
from endstone_galaxylink import pvp_arenas

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)
plain = lambda s: re.sub("§.", "", s or "")

# ---------- the building itself (no server needed) ----------
def box_of(cmd):
    m = re.match(r"fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (\S+)", cmd)
    return tuple(int(x) for x in m.groups()[:6]) + (m.group(7),)

boxes = []
for slot in range(D.SLOTS):
    ox, oz = D.slot_origin(slot)
    boxes.append((ox, oz, ox + D.L - 1, oz + D.W - 1))
ok(all(D.in_zone(b[0], b[1]) and D.in_zone(b[2], b[3]) for b in boxes), "every dungeon slot is inside the dungeon zone")
ok(all(a[3] < b[1] for a, b in zip(boxes, boxes[1:])), "the dungeon slots don't touch each other")
pz = pvp_arenas.ZONE
ok(all(b[2] < pz[0] or b[0] > pz[2] or b[3] < pz[1] or b[1] > pz[3] for b in boxes), "the dungeon zone doesn't overlap the PvP zone")
ok(D.ZONE[3] < pz[1] or D.ZONE[2] < pz[0], "...and neither does the whole zone")

ox, oz = D.slot_origin(1)
cmds = D.build_commands(ox, oz)
fills = [box_of(c) for c in cmds]
ok(len(cmds) < 90, f"a dungeon is built with a small number of commands ({len(cmds)})")
ok(all((x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1) <= 32768 for x1, y1, z1, x2, y2, z2, _ in fills), "no fill is bigger than the game allows")
ok(all(ox <= min(f[0], f[3]) and max(f[0], f[3]) < ox + D.L and oz <= min(f[2], f[5]) and max(f[2], f[5]) < oz + D.W
       and D.Y <= min(f[1], f[4]) and max(f[1], f[4]) < D.Y + D.H for f in fills), "everything stays inside the dungeon's own box")
clear = [box_of(c) for c in D.clear_commands(ox, oz)]
ok(all(f[6] == "minecraft:air" for f in clear) and min(f[0] for f in clear) == ox and max(f[3] for f in clear) == ox + D.L - 1
   and min(f[2] for f in clear) == oz and max(f[5] for f in clear) == oz + D.W - 1, "taking it down covers the whole box with air")
ok(len(D.GATES) == 5 and all(D.GATES[i] < D.ROOMS[i][0] <= D.ROOMS[i][1] < D.GATES[i + 1] for i in range(3)) and D.ROOMS[3][1] < D.GATES[4],
   "rooms sit between their gates")
g = D.open_gate(ox, oz, 2)
ok(len(g) == 1 and box_of(g[0])[6] == "minecraft:air" and box_of(g[0])[0] == ox + D.GATES[2], "opening a gate is one air fill at that wall")
ok(all(room in D.WAVES and set(D.WAVES[room]) == set(D.DIFFS) for room in range(3)), "every room has waves for every difficulty")
ok(all(m in D.MOBS for room in D.WAVES.values() for diff in room.values() for wave in diff for m in wave), "every mob in the waves is known")
ok(D.wave_counts(0, "normal", 0, 1) == {"zombie": 4, "skeleton": 3} and D.wave_counts(0, "normal", 0, 4)["zombie"] > 4, "more players, more monsters")
ok(D.reward_for("hard", 0)[0] == D.REWARD["hard"][0] and D.reward_for("hard", 3) == (D.REWARD["hard"][0] // 2, {}), "the 4th clear of the day pays half and no keys")

# ---------- stand-ins for Endstone ----------
class Loc:
    def __init__(s, x=0.0, y=0.0, z=0.0, dim=None):
        s.x, s.y, s.z, s.dimension = x, y, z, dim
class Actor:
    _n = 100
    def __init__(s, kind, loc):
        Actor._n += 1
        s.runtime_id, s.type, s.location, s.is_valid, s.is_dead = Actor._n, kind, loc, True, False
        s.health = s.max_health = 100.0
        s.name_tag, s.is_name_tag_always_visible, s.tags = "", False, set()
    def add_scoreboard_tag(s, t): s.tags.add(t)
    scoreboard_tags = property(lambda s: set(s.tags))
    def remove(s): s.is_valid = False
class Dim:
    def __init__(s, name): s.name, s.made, s.actors = name, [], []
    def spawn_actor(s, loc, kind):
        a = Actor(kind, loc); s.made.append(a); s.actors.append(a); return a
class Player:
    def __init__(s, name, xuid, home, op=False):
        s.name, s.xuid, s.unique_id, s.is_op = name, str(xuid), f"u{xuid}", op
        s.dimension, s.location = home, Loc(5, 64, 5, home)
        s.health = s.max_health = 20.0
        s.sent, s.titles, s.forms, s.is_valid = [], [], [], True
    def send_message(s, m): s.sent.append(plain(m))
    def send_title(s, *a): s.titles.append(a)
    def send_tip(s, m): pass
    def send_form(s, f): s.forms.append(f)
    def play_sound(s, *a): pass
    def teleport(s, loc): s.location, s.dimension = loc, loc.dimension
class Bar:
    def __init__(s, title): s.title, s.progress, s.players = title, 1.0, []
    def add_player(s, p): s.players.append(p)
    def remove_player(s, p): s.players.remove(p) if p in s.players else None
    def remove_all(s): s.players.clear()
class Server:
    def __init__(s, end):
        s.online_players, s.bars = [], []
        s.level = types.SimpleNamespace(get_dimension=lambda n: end)
        s.scheduler = types.SimpleNamespace(run_task=lambda plugin, fn, delay=0, period=0: fn())
    def create_boss_bar(s, title, color, style):
        b = Bar(title); s.bars.append(b); return b
    def get_player(s, uid): return next((p for p in s.online_players if p.unique_id == uid), None)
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
class Social:
    def __init__(s): s.parties = {}
    def party_of(s, uid):
        for leader, members in s.parties.items():
            if uid == leader or uid in members:
                return [leader] + list(members)
        return []

def make():
    overworld, end = Dim("Overworld"), Dim("TheEnd")
    plugin = types.SimpleNamespace(economy=Eco(), progress=Prog(), server=Server(end), _voice=Voice(), social=Social(),
                                   teleports=types.SimpleNamespace(location=lambda spot: Loc(spot["x"], spot["y"], spot["z"], overworld)),
                                   logger=types.SimpleNamespace(warning=lambda m: print("WARN", m)))
    d = D.Dungeons(plugin)
    d.loc = lambda x, y, z, yaw=0.0: Loc(x, y, z, end)
    d.sent_cmds = []
    d.cmd = lambda t: d.sent_cmds.append(t)
    plugin.dungeons = d
    plugin.economy.set_config("spawn", {"x": 1, "y": 70, "z": 1, "dim": "Overworld"})
    return d, plugin, overworld, end

def people(plugin, ow, *names):
    out = [Player(n, i + 1, ow) for i, n in enumerate(names)]
    plugin.server.online_players = out
    return out

def build_it(d, run):
    for _ in range(80):
        if run["state"] != "building":
            break
        d.tick()

def get_going(d, run):
    build_it(d, run)
    run["countdown_end"] -= D.COUNTDOWN + 1
    d.tick()

def kill_all(run):
    for m in run["mobs"]:
        m.is_dead = True

def walk_into(d, run, room, players):
    x1, x2 = ROOMS = D.ROOMS[room]
    for p in players:
        p.location = Loc(run["ox"] + x1 + 5, D.Y + 1, run["oz"] + 11, p.location.dimension)

def clear_room(d, run, room, players):
    """Walks in and beats every wave of a room."""
    walk_into(d, run, room, players)
    d.tick()
    for _ in range(10):
        kill_all(run)
        d.tick()
        if run["room"] > room:
            return True
    return False

# ---------- starting ----------
d, plugin, ow, end = make()
a, b, c = people(plugin, ow, "Alice", "Bob", "Cara")
d.start(a, "bogus"); ok(not d.runs, "an unknown difficulty does nothing")
plugin.social.parties[a.unique_id] = [b.unique_id]
d.start(b, "easy"); ok(not d.runs and "party leader" in b.sent[-1], "only the party leader can start")
d.start(a, "normal")
run = next(iter(d.runs.values()))
ok(run["party"] == 2 and set(run["players"]) == {a.unique_id, b.unique_id} and c.unique_id not in d.by_uid, "the leader's party goes in, other people don't")
ok(run["state"] == "building" and any("tickingarea add" in x and "gx_dungeon_" in x for x in d.sent_cmds), "a ticking area keeps the dungeon loaded")
ok(plugin.economy.get_config("dungeon_dirty") is True, "the 'dungeon exists' marker is set (for clean-up after a crash)")
d.start(a, "easy"); ok("already in a dungeon" in a.sent[-1], "you can't start a second dungeon")
ok(a.location.dimension is ow, "players stay where they are while it builds")

# building takes a few ticks, then everyone is teleported
before = len(d.sent_cmds)
build_it(d, run)
ok(run["state"] == "countdown" and len(d.sent_cmds) - before >= len(cmds) - 2, "the dungeon is built, then the countdown starts")
ok(a.dimension is end and D.in_zone(a.location.x, a.location.z) and abs(a.location.x - (run["ox"] + 3)) < 1, "players are teleported to the hall")
ok(any("DUNGEON" in plain(t[0]) for t in a.titles), "they see the title")
d.tick(); ok(run["state"] == "countdown", "still counting")
run["countdown_end"] -= D.COUNTDOWN + 1
before = len(d.sent_cmds); d.tick()
ok(run["state"] == "fighting" and any(box_of(x)[0] == run["ox"] + D.GATES[0] for x in d.sent_cmds[before:] if x.startswith("fill")), "GO: the first gate opens")
ok(plugin.economy.get_config("dungeon_dirty") is True, "...")

# Busy elsewhere / full
d2, plugin2, ow2, end2 = make()
x, y = people(plugin2, ow2, "Xena", "Yan")
plugin2.bedwars = types.SimpleNamespace(playing=lambda p: p.name == "Yan")
plugin2.social.parties[x.unique_id] = [y.unique_id]
d2.start(x, "easy"); ok(not d2.runs and "Yan" in x.sent[-1] and "another game" in x.sent[-1], "someone in another game can't be brought along")
plugin2.bedwars = None
d2.start(x, "easy"); ok(len(d2.runs) == 1, "...and once they are free it starts")
for i in range(D.SLOTS):
    solo = Player(f"S{i}", 50 + i, ow2); plugin2.server.online_players.append(solo); d2.start(solo, "easy")
last = Player("Late", 99, ow2); plugin2.server.online_players.append(last); d2.start(last, "easy")
ok(len(d2.runs) == D.SLOTS and "busy" in last.sent[-1], "when every dungeon slot is used the next player is told to wait")

# ---------- fighting ----------
fresh = lambda: make()
d, plugin, ow, end = fresh()
a, b = people(plugin, ow, "Alice", "Bob")
plugin.social.parties[a.unique_id] = [b.unique_id]
d.start(a, "normal"); run = next(iter(d.runs.values())); get_going(d, run)
d.tick(); ok(not run["mobs"], "nothing spawns until someone enters the room")
walk_into(d, run, 0, [a, b]); d.tick()
n0 = len(run["mobs"])
ok(run["triggered"] and n0 > 0 and all("gx_dungeon_mob" in m.tags for m in run["mobs"]), "entering the room spawns a wave of tagged monsters")
ok(all(m.max_health > 100 for m in run["mobs"]), "monsters are tougher on a harder difficulty")
d.tick(); ok(run["room"] == 0 and run["wave"] == 0, "the room isn't cleared while monsters live")
kill_all(run); d.tick()
ok(run["wave"] == 1 and run["mobs"], "the next wave comes when the first is beaten")
before = len(d.sent_cmds)
kill_all(run); d.tick()
ok(run["room"] == 1 and not run["triggered"] and any(box_of(x)[0] == run["ox"] + D.GATES[1] and x.endswith("air") for x in d.sent_cmds[before:]), "the last wave opens the next gate")
ok(run["checkpoint"][0] == run["ox"] + D.GATES[1] + 2, "the checkpoint moves to the new room")
ok(clear_room(d, run, 1, [a, b]), "room 2 can be cleared")
ok(clear_room(d, run, 2, [a, b]), "the mini-boss room can be cleared")
ok(run["room"] == 3 and any(box_of(x)[0] == run["ox"] + D.GATES[3] and x.endswith("air") for x in d.sent_cmds if x.startswith("fill")), "the boss gate is open")
walk_into(d, run, 3, [a, b]); d.tick()
boss = run["boss"]
ok(boss is not None and boss.name_tag == D.BOSS_NAME and boss.max_health == D.BOSS_HP["normal"] * D.PARTY_SCALE[1], "the boss appears, with health for two players")
ok(plugin.server.bars and a in plugin.server.bars[0].players, "players see the boss bar")
boss.health = boss.max_health * 0.6; d.tick()
ok(run["phase"] == 1 and sum(1 for m in run["mobs"] if m.type == "minecraft:skeleton") >= 2, "at two thirds the boss calls skeletons")
boss.health = boss.max_health * 0.3; d.tick()
ok(run["phase"] == 2, "and again at a third")
ok(abs(plugin.server.bars[0].progress - 0.3) < 1e-6, "the boss bar follows the boss's health")
a.sent.clear()
boss.is_dead = True; d.tick()
ok(run["state"] == "won" and run["won"], "beating the boss wins the dungeon")
cents, keys = D.REWARD["normal"]
ok(plugin.economy.money["1"] == cents and plugin.economy.money["2"] == cents and plugin.progress.keys["1"] == keys, "everyone gets the loot")
ok(plugin.progress.stats["1"]["dungeon_clears"] == 1 and "dungeon_hard" not in plugin.progress.stats["1"] and "dungeon_full_party" not in plugin.progress.stats["1"], "stats counted (not hard, not a full party)")
ok(a.sent and any("loot" in m.lower() for m in a.sent) and "Alice" in plugin.progress.checked, "players are told and achievements are checked")
out = [o for o in plugin._voice.out if o["type"] == "dungeon_run"]
ok(len(out) == 1 and out[0]["difficulty"] == "normal" and out[0]["party"] == 2 and out[0]["deaths"] == 0 and {p["xuid"] for p in out[0]["players"]} == {"1", "2"} and out[0]["seconds"] >= 0, "the website hears about the run")
ok(any(box_of(x)[0] == run["ox"] + D.GATES[4] and x.endswith("air") for x in d.sent_cmds if x.startswith("fill")), "the treasure room opens")

# afterwards: cleaned up
ok(plugin.economy.get_config("dungeon_daily")["n"] == {"1": 1, "2": 1}, "the day's clears are counted")
run["ends"] = time.time() - 1; d.tick()
ok(not d.runs and not d.by_uid and not d.slots, "the run is cleaned up")
ok(a.dimension is ow and abs(a.location.x - 5) < 0.1, "players go back to where they were")
ok(all(not m.is_valid or m.is_dead for m in end.made) and any(x.startswith("kill @e[tag=gx_dungeon_mob") for x in d.sent_cmds), "every live monster is removed, and a leftover sweep runs")
ok(any("tickingarea remove" in x for x in d.sent_cmds) and any(x.startswith("fill") and x.endswith("air") and f" {run['ox']} " in x for x in d.sent_cmds[-12:]), "the dungeon is taken down and the ticking area removed")
ok(plugin.economy.get_config("dungeon_dirty") is False and plugin.server.bars[0].players == [], "marker cleared, boss bar emptied")

# daily limit
d3, plugin3, ow3, end3 = make()
(z,) = people(plugin3, ow3, "Zed")
plugin3.economy.set_config("dungeon_daily", {"day": D.today(), "n": {"1": 3}})
d3.start(z, "hard"); r3 = next(iter(d3.runs.values())); get_going(d3, r3)
r3["room"] = 3; r3["triggered"] = True; r3["boss"] = d3.spawn_mob("minecraft:vindicator", 0, 0, hp=10); r3["boss"].is_dead = True
d3.tick()
ok(plugin3.economy.money["1"] == D.REWARD["hard"][0] // 2 and not plugin3.progress.keys.get("1"), "after three clears in a day: half the money, no keys")
ok(plugin3.progress.stats["1"]["dungeon_hard"] == 1, "a hard clear is counted for the achievement")
ok(any("daily limit" in m for m in z.sent), "and the player is told why")

# a full party of four
d4, plugin4, ow4, end4 = make()
ps = people(plugin4, ow4, "P1", "P2", "P3", "P4", "P5")
plugin4.social.parties[ps[0].unique_id] = [p.unique_id for p in ps[1:]]
d4.start(ps[0], "easy"); r4 = next(iter(d4.runs.values()))
ok(r4["party"] == 4 and ps[4].unique_id not in d4.by_uid, "a dungeon takes at most four players")
get_going(d4, r4)
r4["room"] = 3; r4["triggered"] = True; r4["boss"] = d4.spawn_mob("minecraft:vindicator", 0, 0, hp=10); r4["boss"].is_dead = True
d4.tick()
ok(all(plugin4.progress.stats[str(i)].get("dungeon_full_party") == 1 for i in (1, 2, 3, 4)), "a full party counts for Better Together")

# ---------- lives ----------
d, plugin, ow, end = fresh()
a, b = people(plugin, ow, "Alice", "Bob")
plugin.social.parties[a.unique_id] = [b.unique_id]
d.start(a, "normal"); run = next(iter(d.runs.values()))
class Hit:
    def __init__(s, actor, attacker, damage):
        s.actor, s.damage, s.is_cancelled = actor, damage, False
        s.damage_source = types.SimpleNamespace(actor=attacker)
h = Hit(a, None, 3.0); ok(d.on_damage(h) is True and h.is_cancelled, "nothing hurts while the dungeon is being built")
get_going(d, run)
walk_into(d, run, 0, [a, b]); d.tick()
mob = run["mobs"][0]
ok(d.on_damage(Hit(a, mob, 3.0)) is False, "a monster's normal hit hurts normally")
h = Hit(a, b, 4.0); ok(d.on_damage(h) is True and h.is_cancelled, "players can't hurt each other inside")
walk_into(d, run, 0, [a]); a.health = 2.0
h = Hit(a, mob, 6.0)
d.on_damage(h)
ok(h.is_cancelled and run["players"][a.unique_id]["lives"] == 2 and a.health == a.max_health, "a deadly hit costs a life instead and heals")
ok(abs(a.location.x - run["checkpoint"][0]) < 0.1 and a.dimension is end, "...and you wake up at the checkpoint")
ok(any("Knocked out" in plain(t[0]) for t in a.titles) and any("2 lives left" in m for m in b.sent), "everyone hears about it")
for _ in range(2):
    a.health = 1.0
    d.on_damage(Hit(a, mob, 9.0))
st = run["players"][a.unique_id]
ok(st["out"] and st["lives"] == 0 and a.unique_id not in d.by_uid and a.dimension is ow, "out of lives: you're out and sent back")
ok(run["state"] == "fighting" and any(True for _ in d.each(run)), "the team goes on without them")
ok(d.on_damage(Hit(a, mob, 5.0)) is False, "after leaving, the normal rules apply again")
b.health = 1.0; d.on_damage(Hit(b, mob, 9.0)); b.health = 1.0; d.on_damage(Hit(b, mob, 9.0)); b.health = 1.0; d.on_damage(Hit(b, mob, 9.0))
ok(run["state"] == "lost" and any("Dungeon over" in m for m in b.sent), "when the last player is out of lives the run is lost, and they are told")
run["ends"] = time.time() - 1; d.tick()
ok(not d.runs and not plugin.economy.money, "a lost run is cleaned up and pays nothing")

# blocks
d, plugin, ow, end = fresh()
ev = types.SimpleNamespace(block=types.SimpleNamespace(dimension=end, x=run["ox"] + 40, z=run["oz"] + 5), is_cancelled=False)
ok(d.on_block(ev) is True and ev.is_cancelled, "dungeon blocks can't be broken or placed")
ev = types.SimpleNamespace(block=types.SimpleNamespace(dimension=end, x=900, z=900), is_cancelled=False)
ok(d.on_block(ev) is False and not ev.is_cancelled, "...but only in the dungeon zone")
ev = types.SimpleNamespace(block=types.SimpleNamespace(dimension=ow, x=run["ox"] + 40, z=run["oz"] + 5), is_cancelled=False)
ok(d.on_block(ev) is False, "...and only in the End")

# ---------- leaving, logging off, wandering, time ----------
d, plugin, ow, end = fresh()
a, b = people(plugin, ow, "Alice", "Bob")
plugin.social.parties[a.unique_id] = [b.unique_id]
d.start(a, "easy"); run = next(iter(d.runs.values())); get_going(d, run)
ok(d.playing(a) and d.leave_command(a) is True and not d.playing(a) and a.dimension is ow, "/leave takes you out")
ok(d.leave_command(a) is False, "...and does nothing if you aren't in one")
ok(any("left the dungeon" in m for m in a.sent), "told")
d.on_quit(b)
ok(run["players"][b.unique_id]["out"], "logging off counts as leaving")
d.tick()
ok(run["state"] == "lost", "a dungeon with nobody left ends")
run["ends"] = 0; d.tick(); ok(not d.runs, "...and is cleaned up")

d, plugin, ow, end = fresh()
(a,) = people(plugin, ow, "Alice")
d.start(a, "easy"); run = next(iter(d.runs.values())); get_going(d, run)
a.location = Loc(0, 70, 0, end)   # a pearl or a command put them far away
d.tick()
ok(run["players"][a.unique_id]["out"], "leaving the dungeon some other way counts as leaving")

d, plugin, ow, end = fresh()
(a,) = people(plugin, ow, "Alice")
d.start(a, "easy"); run = next(iter(d.runs.values())); get_going(d, run)
run["ends"] = time.time() - 1; d.tick()
ok(run["state"] == "lost" and any("Time ran out" in m for m in a.sent), "after 25 minutes the run is lost")
run["ends"] = time.time() - 1; d.tick()
ok(not d.runs and a.dimension is ow, "and everyone goes home")

# /dungeon and the menu
d, plugin, ow, end = fresh()
op, p = Player("Owner", 7, ow, op=True), Player("Pat", 8, ow)
plugin.server.online_players = [op, p]
d.command(p, []); ok(len(p.forms) == 1, "/dungeon opens the menu")
d.command(p, ["status"]); ok(len(p.forms) == 2 and not any("running" in m for m in p.sent), "status is for staff only (the player just gets the menu)")
d.command(p, ["hard"]); ok(len(d.runs) == 1 and next(iter(d.runs.values()))["diff"] == "hard", "/dungeon hard starts one")
d.command(op, ["status"]); ok("1 running" in op.sent[-1], "staff can see the status")
d.command(op, ["stop"]); ok(next(iter(d.runs.values()))["state"] == "lost", "staff can stop all dungeons")
d.stopping(); ok(not d.runs and not d.slots, "shutting down takes every dungeon down")

# crash clean-up and rejoin rescue
d, plugin, ow, end = fresh()
stray = end.spawn_actor(Loc(250, 101, -500, end), "minecraft:zombie"); stray.add_scoreboard_tag("gx_dungeon_mob")
other = end.spawn_actor(Loc(250, 101, 0, end), "minecraft:zombie")
d.boot_cleanup(); ok(stray.is_valid and other.is_valid and not d.sent_cmds, "nothing is done when no dungeon was running")
plugin.economy.set_config("dungeon_dirty", True)
d.boot_cleanup()
ok(not stray.is_valid and other.is_valid, "after a crash the stray dungeon monsters are removed (and nobody else's)")
ok(sum(1 for x in d.sent_cmds if "tickingarea add" in x) == D.SLOTS and plugin.economy.get_config("dungeon_dirty") is False, "every slot is taken down and the marker cleared")
(w,) = people(plugin, ow, "Wanda")
w.teleport(Loc(260, 101, -500, end)); w.sent.clear()
d.on_join(w)
ok(w.dimension is ow and any("ended while you were away" in m for m in w.sent), "someone who logged off inside a dungeon wakes up at the spawn")

# ---------- wiring ----------
root = Path(__file__).resolve().parents[1] / "src/endstone_galaxylink"
src = (root / "plugin.py").read_text(encoding="utf-8")
ok('"dungeon": lambda: self.dungeons.command(sender, args)' in src and '"galaxylink.command.dungeon"' in src and "dungeons.tick" in src, "command, permission and timer are in")
ok('"dungeons.on_quit"' in src and "self.dungeons.stopping()" in src and "self.dungeons.on_join(player)" in src, "quit, shutdown and join hooks are in")
ok("self.dungeons.on_damage(event)" in src and src.count("self.dungeons.on_block(event)") == 2, "damage and block hooks are in")
ok("self.dungeons.leave_command(sender)" in src, "/leave leaves a dungeon too")
ok("gx_dungeon_mob" in src, "dungeon monsters don't pay job money")
ok("dungeons" in (root / "teleport.py").read_text(encoding="utf-8") and "dungeons" in (root / "welcome.py").read_text(encoding="utf-8")
   and "In a dungeon" in (root / "social.py").read_text(encoding="utf-8"), "teleports, the Main Menu and the 'where' line know about dungeons")
print("FAILS:", fails)
raise SystemExit(1 if fails else 0)
