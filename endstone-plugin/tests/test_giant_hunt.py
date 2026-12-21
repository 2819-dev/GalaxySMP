"""Giant Hunt minigame. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_giant_hunt.py"""
import sys
import types

import endstone.level as EL
from endstone_galaxylink import giant as G
from endstone_galaxylink import giant_hunt as H

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

class Location:
    def __init__(s, dim, x, y, z, pitch=0.0, yaw=0.0):
        s.dimension, s.x, s.y, s.z, s.pitch, s.yaw = dim, x, y, z, pitch, yaw
EL.Location = Location

DIM = types.SimpleNamespace(name="Overworld")
class Player:
    def __init__(s, name, xuid, x=0.0):
        s.name, s.xuid, s.unique_id = name, xuid, "u" + xuid
        s.msgs, s.titles, s.perms = [], [], set()
        s.location = Location(DIM, x, 64.0, 0.0)
        s.dimension, s.is_sneaking, s.is_dead, s.health, s.is_op = DIM, False, False, 20, False
    def has_permission(s, p): return p in s.perms
    def send_message(s, m): s.msgs.append(m)
    def send_title(s, *a): s.titles.append(a)
    def send_toast(s, *a): pass
    def teleport(s, loc): s.location = Location(DIM, loc.x, loc.y, loc.z, loc.pitch, loc.yaw)
    def play_sound(s, *a): pass
class Eco:
    def __init__(s): s.cfg, s.money = {}, {}
    def get_config(s, k): return s.cfg.get(k)
    def set_config(s, k, v): s.cfg[k] = v
    def add(s, xuid, name, cents): s.money[xuid] = s.money.get(xuid, 0) + cents
class Server:
    def __init__(s):
        s.online_players, s.cmds, s.command_sender = [], [], "console"
        s.level = types.SimpleNamespace(get_dimension=lambda n: DIM)
    def dispatch_command(s, sender, cmd): s.cmds.append(cmd); return True
    def get_player(s, uid): return next((p for p in s.online_players if p.unique_id == uid), None)
class Busy:
    def playing(s, p): return False
class Plugin:
    def __init__(s):
        s.economy, s.server = Eco(), Server()
        s.servercontrol = types.SimpleNamespace(allowed=lambda p: p.xuid == "1")
        s.bedwars = s.pvp = s.dungeons = Busy()
        s.logger = types.SimpleNamespace(info=lambda m: None, warning=lambda m: None)
class Ev:
    def __init__(s, **kw): s.cancelled = False; s.__dict__.update(kw)
    def cancel(s): s.cancelled = True
def damage(victim, attacker): return Ev(actor=victim, damage_source=types.SimpleNamespace(actor=attacker))

plugin = Plugin()
staff, a, b, c = Player("Staff", "1", 100.0), Player("Ann", "2", 500.0), Player("Bob", "3", 600.0), Player("Cat", "4", 700.0)
plugin.server.online_players = [staff, a, b, c]
g = G.Giant(plugin)
h = g.hunt

# sign-ups: Ann is picked as the giant, Bob and Cat join
h.start_signups(staff, a, 60, 5, 250)
ok(h.game["phase"] == "signup" and a.unique_id in h.game["players"], "staff open sign-ups; the chosen giant is in")
h.join(b); h.join(c)
ok(len(h.game["players"]) == 3, "players join")
ok(not h.in_game(b), "nobody is 'in game' during sign-ups")
h.game["signup_ends"] = 0
h.tick()
ok(h.game["phase"] == "headstart" and h.game["giant"] == a.unique_id and h.game["alive"] == {b.unique_id, c.unique_id}, "the hunt begins with the chosen giant")
ok(abs(b.location.x - 100) < 4 and abs(c.location.x - 100) < 4, "survivors are sent to the arena")
ok(not g.is_giant(a), "the giant waits during the head start")

# commands are limited, /leave and chat work
e = Ev(player=b, command="/spawn")
ok(g.on_command(e) and e.cancelled, "no /spawn during the hunt")
ok(not g.on_command(Ev(player=b, command="/msg Ann hi")), "chat commands still work")

h.game["release"] = 0
h.tick()
ok(h.game["phase"] == "hunt" and g.is_giant(a) and abs(a.location.x - 100) < 0.01, "the giant arrives, giant-sized, in the arena")
ok(g.may(a), "the hunt's giant may be a giant without the rank")

# survivors can't hurt each other or the giant
e = damage(c, b)
ok(g.on_damage(e) and e.cancelled, "survivors can't hurt each other")
e = damage(a, b)
ok(g.on_damage(e) and e.cancelled, "survivors can't hurt the giant")

# the giant can't pick up an outsider, but can pick up a survivor
g.on_damage(damage(staff, a))
ok(g.holder_of(staff) is None, "the hunt's giant can't pick up players outside the hunt")
g.on_damage(damage(b, a))
ok(g.holder_of(b) == a.unique_id, "the giant picks up a survivor")
g.held[a.unique_id]["since"] -= 5
g.on_interact(Ev(player=a))
ok(b.unique_id not in h.game["alive"] and b.health == 20 and abs(b.location.x - 600) < 0.01, "eaten: out of the hunt, not dead, sent back")

# leaving the arena pulls you back
c.location = Location(DIM, 300.0, 64.0, 0.0)
h.tick()
ok(abs(c.location.x - (100 + H.ARENA_RADIUS - 3)) < 0.01, "leaving the arena pulls you back in")

# the last survivor eaten: the giant wins and gets the prize
g.on_damage(damage(c, a))
g.held[a.unique_id]["since"] -= 5
g.on_damage(damage(c, a))
ok(h.game is None, "the hunt ends when everyone is eaten")
ok(plugin.economy.money.get("2") == 25000 and not plugin.economy.money.get("4"), "the giant wins the prize")
ok(not g.is_giant(a) and abs(a.location.x - 500) < 0.01, "the giant shrinks and goes back")

# time runs out: survivors win
h.start_signups(staff, None, 30, 3, 100)
for p in (a, b, c):
    h.join(p)
h.game["signup_ends"] = 0
h.tick()
h.game["release"] = 0
h.tick()
giant = h.game["giant"]
survivors = set(h.game["alive"])
h.game["ends"] = 0
h.tick()
ok(h.game is None and all(plugin.economy.money.get(u[1:], 0) >= 10000 for u in survivors), "time's up: survivors win the prize")
ok(not any(g.is_giant(p) for p in (a, b, c)), "nobody stays a giant after the hunt")

# a survivor who leaves is out; the giant leaving ends it
h.start_signups(staff, b, 30, 3, 0)
h.join(a); h.join(c)
h.game["signup_ends"] = 0; h.tick(); h.game["release"] = 0; h.tick()
ok(h.leave(a) and a.unique_id not in h.game["alive"], "/leave takes a survivor out")
h.on_quit(b)
ok(h.game is None, "the hunt ends if the giant leaves")

# too few players
h.start_signups(staff, None, 30, 3, 0)
h.join(a)
h.game["signup_ends"] = 0; h.tick()
ok(h.game is None, "a hunt with fewer than 2 players is called off")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
