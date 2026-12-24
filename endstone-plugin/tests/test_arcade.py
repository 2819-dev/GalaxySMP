"""Spleef, Boat Races and Elytra Races (arcade.py), with stand-ins for Endstone.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_arcade.py"""
import enum
import os
import sqlite3
import sys
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

# ---------- stand-ins ----------
src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
es = types.ModuleType("endstone")
class GameMode(enum.Enum):
    SURVIVAL, CREATIVE, ADVENTURE, SPECTATOR = 0, 1, 2, 3
es.GameMode = GameMode
sys.modules["endstone"] = es
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click))
class Control:
    def __init__(self, *a, **k):
        self.a = a
for n in ("ActionForm", "ModalForm"):
    setattr(form_mod, n, Form)
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, Control)
sys.modules["endstone.form"] = form_mod
lvl = types.ModuleType("endstone.level")
class Location:
    def __init__(s, dim, x, y, z, pitch=0.0, yaw=0.0):
        s.dimension, s.x, s.y, s.z, s.pitch, s.yaw = dim, x, y, z, pitch, yaw
lvl.Location = Location
sys.modules["endstone.level"] = lvl
inv_mod = types.ModuleType("endstone.inventory")
class ItemStack:
    def __init__(s, id, amount=1, data=0):
        s.type, s.amount, s.data = types.SimpleNamespace(id=id), amount, data
inv_mod.ItemStack = ItemStack
sys.modules["endstone.inventory"] = inv_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import arcade as A

DIM = types.SimpleNamespace(name="Overworld")
class Inv:
    size = 36
    def __init__(s):
        s.slots, s.helmet, s.chestplate, s.leggings, s.boots, s.item_in_off_hand = {}, None, None, None, None, None
    def get_item(s, i): return s.slots.get(i)
    def set_item(s, i, it): s.slots[i] = it
    def clear(s): s.slots = {}
class Player:
    def __init__(s, name, xuid, x=0.0, y=64.0, z=0.0):
        s.name, s.xuid, s.unique_id = name, xuid, "u" + xuid
        s.msgs, s.titles, s.is_op = [], [], False
        s.location, s.dimension = Location(DIM, x, y, z), DIM
        s.inventory, s.game_mode, s.is_dead = Inv(), GameMode.SURVIVAL, False
        s.is_on_ground, s.scoreboard_tags = True, set()
        s.inventory.set_item(3, ItemStack("minecraft:diamond", 5))
    def send_message(s, m): s.msgs.append(m)
    def send_title(s, *a): s.titles.append(a)
    def send_tip(s, *a): pass
    def send_toast(s, *a): pass
    def teleport(s, loc): s.location = Location(DIM, loc.x, loc.y, loc.z, loc.pitch, loc.yaw)
    def play_sound(s, *a): pass
    def move(s, x, y, z): s.location = Location(DIM, x, y, z)
class Eco:
    def __init__(s):
        s.cfg, s.money, s.db = {}, {}, sqlite3.connect(":memory:")
    def get_config(s, k): return s.cfg.get(k)
    def set_config(s, k, v): s.cfg[k] = v
    def add(s, xuid, name, cents): s.money[xuid] = s.money.get(xuid, 0) + cents
class Server:
    def __init__(s):
        s.online_players, s.cmds, s.command_sender = [], [], "console"
        s.level = types.SimpleNamespace(get_dimension=lambda n: DIM)
        s.scheduler = types.SimpleNamespace(run_task=lambda plugin, fn, delay=0, period=0: fn())
    def dispatch_command(s, sender, cmd):
        s.cmds.append(cmd)
        return True
class Busy:
    def __init__(s): s.who = set()
    def playing(s, p): return p.unique_id in s.who
class Plugin:
    def __init__(s):
        s.economy, s.server = Eco(), Server()
        s.bedwars, s.pvp, s.dungeons = Busy(), Busy(), Busy()
        s.logger = types.SimpleNamespace(info=lambda m: None, warning=lambda m: print("WARN", m))
class Ev:
    def __init__(s, **kw): s.is_cancelled = False; s.__dict__.update(kw)

plugin = Plugin()
arc = A.Arcade(plugin)
admin = Player("Admin", "1", 100.0, 64.0, 100.0)
admin.is_op = True
a, b, c = Player("Ann", "2", 500.0), Player("Bob Two", "3", 600.0), Player("Cat", "4", 700.0)
plugin.server.online_players = [admin, a, b, c]

# ---------- Spleef ----------
arc.build_spleef(admin)
ok(arc.spleef_ready(), "admins build the Spleef arena where they stand")
ok(any("snow" in x and "fill" in x for x in plugin.server.cmds), "the snow floors are filled")
arc.cfg["spleef"]["prize"] = 100
arc.join(a, "spleef")
ok(arc.games["spleef"]["starts"] is None, "one player waits for a second")
arc.join(b, "spleef"); arc.join(c, "spleef")
g = arc.games["spleef"]
ok(g["starts"] is not None and len(g["players"]) == 3, "two players start the timer; more can join")
ok(not arc.playing(a), "waiting players aren't 'playing'")
plugin.bedwars.who.add(c.unique_id)            # Cat went to Bedwars meanwhile
g["starts"] = 0
arc.tick()
ok(g["phase"] == "countdown" and c.unique_id not in g["players"], "the game starts; someone now in Bedwars is left out")
ok(a.inventory.get_item(3) is None and arc.has_saved(a) and a.game_mode == GameMode.ADVENTURE, "items put away, Adventure during the countdown")
ok(a.location.y == arc.arena()[2] + A.LAYERS[0] + 1, "players stand on the top floor")
plugin.bedwars.who.clear()
g["go"] = 0
arc.tick()
ok(g["phase"] == "live" and a.game_mode == GameMode.SURVIVAL and "shovel" in a.inventory.get_item(0).type.id, "Go: Survival and a shovel")
ok(arc.playing(a), "now playing")
# digging: only the snow floors
_, ox, oy, oz = arc.arena()
snow = types.SimpleNamespace(dimension=DIM, x=ox + 5, y=oy + A.LAYERS[1], z=oz + 5, type="minecraft:snow")
e = Ev(player=a, block=snow)
ok(arc.on_block(e, False) and not e.is_cancelled, "players dig the snow floor")
wall = types.SimpleNamespace(dimension=DIM, x=ox, y=oy + 5, z=oz + 5, type="minecraft:glass")
e = Ev(player=a, block=wall)
ok(arc.on_block(e, False) and e.is_cancelled, "...but not the walls")
e = Ev(player=a, block=snow)
ok(arc.on_block(e, True) and e.is_cancelled, "no placing blocks")
e = Ev(player=admin, block=wall)
ok(arc.on_block(e, False) and e.is_cancelled, "admins can't change the arena during a game")
# nobody gets hurt; commands limited
e = Ev(actor=a, damage_source=types.SimpleNamespace(actor=None))
ok(arc.on_damage(e) and e.is_cancelled, "no fall damage")
e = Ev(player=a, command="/spawn")
ok(arc.on_command(e) and e.is_cancelled, "no /spawn during a game")
ok(not arc.on_command(Ev(player=a, command="/msg Bob hi")), "chat commands work")
# Bob falls in the water: out, things back, Ann wins
b.move(ox + 5, oy + 2, oz + 5)
arc.tick()
ok("spleef" not in arc.games, "last one standing: the game ends")
ok(b.inventory.get_item(3) is not None and not arc.has_saved(b) and b.location.x == 600.0, "the loser gets their things back, where they were")
ok(a.inventory.get_item(3) is not None and a.inventory.get_item(0) is None and a.location.x == 500.0, "the winner too (no shovel kept)")
ok(plugin.economy.money.get("2") == 10000, "the winner gets the prize")
e = Ev(player=admin, block=wall)
ok(not arc.on_block(e, False), "admins can fix the arena between games")

# /leave while waiting and during a game
arc.join(a, "spleef"); arc.join(b, "spleef")
ok(arc.leave(b) and arc.games["spleef"]["starts"] is None, "leaving the waiting list stops the timer if too few are left")
arc.leave(a)
ok("spleef" not in arc.games, "an empty waiting list goes away")

# ---------- Boat race ----------
admin.move(0.0, 64.0, 0.0)
cid = "c1"
arc.cfg["courses"][cid] = {"name": "Ice Loop", "kind": "boat", "start": A.spot_of(admin), "checkpoints": [], "laps": 2, "radius": 6,
                           "rockets": 0, "prize": 50, "minutes": 10}
ok(cid not in arc.ready_courses(), "a course needs a checkpoint")
for x in (50.0, 100.0):
    admin.move(x, 64.0, 0.0)
    arc.cfg["courses"][cid]["checkpoints"].append(A.spot_of(admin))
ok(cid in arc.ready_courses(), "with checkpoints it's ready")
key = "race:" + cid
arc.join(a, key)
ok(arc.games[key]["starts"] is not None, "one racer is enough (racing the clock)")
arc.join(b, key)
g = arc.games[key]
g["starts"] = 0
arc.tick()
ok(abs(a.location.x - 0) < 4 and abs(b.location.x - 0) < 4 and a.location.z != b.location.z, "racers line up side by side at the start")
ok(abs(a.location.yaw - (-90)) < 1, "facing the first checkpoint")
g["go"] = 0
plugin.server.cmds.clear()
a.scoreboard_tags = {A.INBOAT_TAG}; b.scoreboard_tags = {A.INBOAT_TAG}
arc.tick()
ok(any("summon boat" in x and "Bob Two's Boat" in x for x in plugin.server.cmds), "Go: everyone gets their own boat")
ok(any("start_riding" in x for x in plugin.server.cmds), "...and is put in it")
# Ann drives through checkpoint 1 (passing it between two checks counts)
a.move(45.0, 64.0, 0.0); arc.tick()
a.move(56.0, 64.0, 0.0); arc.tick()
ok(g["players"][a.unique_id]["next"] == 1, "passing through a checkpoint counts")
a.move(100.0, 64.0, 3.0); arc.tick()
ok(g["players"][a.unique_id]["lap"] == 1 and g["players"][a.unique_id]["next"] == 0, "the last checkpoint starts lap 2")
# Bob gets out of his boat: back to the start after OFF_SECONDS
b.scoreboard_tags = set()
b.move(10.0, 64.0, 20.0)
for _ in range(int(A.OFF_SECONDS / A.TICK) + 1):
    arc.tick()
    b.scoreboard_tags = set()
ok(abs(b.location.z - 20) > 5, "out of the boat too long: back to the last checkpoint")
# Ann finishes lap 2
g["t0"] -= 30
a.move(40.0, 64.0, 0.0); arc.tick()
a.move(60.0, 64.0, 0.0); arc.tick()
a.move(100.0, 64.0, 0.0); arc.tick()
st = g["players"][a.unique_id]
ok(st["time"] is not None and g["finished"] == [a.unique_id], "Ann finishes first")
ok(g["ends"] <= A.time.time() + A.AFTER_FIRST + 1, "the race ends a minute after the winner")
row = arc.mine(cid, "2")
ok(row and row[0] and row[2] == 1, "best time and a win are kept")
g["ends"] = 0
arc.tick()
ok(key not in arc.games and plugin.economy.money.get("2") == 15000, "race over: the winner gets the prize")
ok(a.location.x == 500.0 and b.location.x == 600.0 and a.inventory.get_item(3) is not None, "everyone goes back with their things")
ok(any("kill @e[type=boat" in x for x in plugin.server.cmds), "the boats are removed")

# ---------- Elytra race: solo, landing sends you back, rockets ----------
arc.cfg["courses"]["c2"] = {"name": "Sky Rings", "kind": "elytra", "start": {"dim": "Overworld", "x": 0, "y": 150, "z": 0, "yaw": 0},
                            "checkpoints": [{"dim": "Overworld", "x": 0, "y": 140, "z": 80}, {"dim": "Overworld", "x": 0, "y": 120, "z": 200}],
                            "laps": 1, "radius": 8, "rockets": 5, "prize": 500, "minutes": 5}
arc.join(c, "race:c2")
g = arc.games["race:c2"]
g["starts"] = 0; arc.tick(); g["go"] = 0; arc.tick()
ok(c.inventory.chestplate is not None and "elytra" in c.inventory.chestplate.type.id, "elytra on")
ok(c.inventory.get_item(0).amount == 5, "rockets given")
c.is_on_ground = False
c.move(0, 141, 70); arc.tick()
c.move(0, 139, 90); arc.tick()
ok(g["players"][c.unique_id]["next"] == 1, "flying through a ring counts")
c.is_on_ground = True
c.move(30, 64, 120)
for _ in range(int(A.OFF_SECONDS / A.TICK) + 1):
    arc.tick()
ok(abs(c.location.z - 80) < 1 and abs(c.location.y - 140) < 1, "landing: back to the last ring")
c.is_on_ground = False
c.move(0, 125, 190); arc.tick()
c.move(0, 119, 205); arc.tick()
ok("race:c2" not in arc.games and c.location.x == 700.0, "a solo racer finishing ends the race")
ok(not plugin.economy.money.get("4"), "no prize when racing alone")
ok(c.inventory.chestplate is None and c.inventory.get_item(3) is not None, "elytra taken back, own things back")

# ---------- disconnects and restarts ----------
arc.join(a, "race:c2")
g = arc.games["race:c2"]
g["starts"] = 0; arc.tick(); g["go"] = 0; arc.tick()
arc.on_quit(a)
ok("race:c2" not in arc.games and arc.has_saved(a), "quitting mid-race: the race ends, things kept for later")
arc.on_join(a)
ok(not arc.has_saved(a) and a.inventory.get_item(3) is not None, "...and given back on rejoin")
# Busy elsewhere can't join
plugin.pvp.who.add(b.unique_id)
arc.join(b, "spleef")
ok("spleef" not in arc.games, "players in PvP can't join")
plugin.pvp.who.clear()

# ---------- the Minigame Center buttons ----------
f = Form()
arc.menu_buttons(f, a)
ok([t.split("§r")[0].replace("§l", "").replace("§b", "").replace("§e", "") for t, _ in f.buttons] == ["Spleef", "Races"], "Spleef and Races buttons")

print(f"\n{'ALL PASSED' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
