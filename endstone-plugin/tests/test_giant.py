"""Giant size (/giant). Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_giant.py"""
import sys
import types

import endstone.level as EL
from endstone_galaxylink import giant as G

class Location:  # stand-in: the real one needs a running server
    def __init__(s, dim, x, y, z, pitch=0.0, yaw=0.0):
        s.dimension, s.x, s.y, s.z, s.pitch, s.yaw = dim, x, y, z, pitch, yaw
EL.Location = Location

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

DIM = types.SimpleNamespace(name="Overworld")
class Player:
    def __init__(s, name, xuid, perms=()):
        s.name, s.xuid, s.unique_id = name, xuid, "u" + xuid
        s.perms, s.msgs, s.tps, s.titles = set(perms), [], [], []
        s.location = Location(DIM, 0.0, 64.0, 0.0, 0.0, 0.0)
        s.dimension, s.is_sneaking, s.is_dead, s.health = DIM, False, False, 20
    def has_permission(s, p): return p in s.perms
    def send_message(s, m): s.msgs.append(m)
    def send_title(s, *a): s.titles.append(a)
    def teleport(s, loc): s.tps.append(loc)
    def play_sound(s, *a): pass
class Eco:
    def __init__(s): s.cfg = {}
    def get_config(s, k): return s.cfg.get(k)
    def set_config(s, k, v): s.cfg[k] = v
class Server:
    def __init__(s): s.online_players, s.cmds, s.command_sender = [], [], "console"
    def dispatch_command(s, sender, cmd): s.cmds.append(cmd)
    def get_player(s, uid): return next((p for p in s.online_players if p.unique_id == uid), None)
class Busy:
    def __init__(s): s.who = set()
    def playing(s, p): return p.unique_id in s.who
class Plugin:
    def __init__(s):
        s.economy, s.server = Eco(), Server()
        s.servercontrol = types.SimpleNamespace(allowed=lambda p: p.xuid == "1")
        s.bedwars, s.pvp, s.dungeons = Busy(), Busy(), Busy()
        s.logger = types.SimpleNamespace(info=lambda m: None, warning=lambda m: None)
class Cancellable:
    def __init__(s): s.cancelled = False
    def cancel(s): s.cancelled = True
class Damage(Cancellable):
    def __init__(s, victim, attacker):
        super().__init__(); s.actor = victim; s.damage_source = types.SimpleNamespace(actor=attacker)
class Interact(Cancellable):
    def __init__(s, player, actor=None):
        super().__init__(); s.player, s.actor = player, actor
class Death:
    def __init__(s, p): s.player, s.death_message = p, "default"

plugin = Plugin()
owner, steve, alex, ranked = Player("Owner", "1"), Player("Steve", "2"), Player("Alex", "3"), Player("Ranked", "4", {G.PERMISSION})
plugin.server.online_players = [owner, steve, alex, ranked]
g = G.Giant(plugin)

# who may
g.command(steve, [])
ok(not g.is_giant(steve) and "can't use /giant" in steve.msgs[-1], "nobody gets /giant by default")
g.command(owner, [])
ok(g.is_giant(owner) and 'event entity "Owner" galaxy:giant' in plugin.server.cmds, "the owner grows")
g.command(ranked, [])
ok(g.is_giant(ranked), "a rank with the giant command can grow")
ok(sorted(plugin.economy.cfg[G.CONFIG]) == ["1", "4"], "giants are saved")

# pick up with RT (a hit), damage cancelled
e = Damage(steve, owner)
ok(g.on_damage(e) and e.cancelled, "a giant's hit on a player is cancelled")
ok(g.holder_of(steve) == owner.unique_id, "...and picks them up")
ok(steve.tps and abs(steve.tps[-1].y - (64 + G.HOLD_UP)) < 0.01 and abs(steve.tps[-1].z - G.HOLD_OUT) < 0.01, "held in front of the giant")
g.tick()
ok(len(steve.tps) == 2, "kept in the giant's hand every tick")

# held: safe from others, no commands
e = Damage(steve, alex)
ok(g.on_damage(e) and e.cancelled and g.holder_of(steve), "a held player can't be hurt by someone else")
ce = Interact(steve)
ok(g.on_command(ce) and ce.cancelled, "a held player can't use commands")
ok(not g.on_command(Interact(alex)), "others can")

# a giant can't pick up another giant
e = Damage(ranked, owner)
g.on_damage(e)
ok(g.holder_of(ranked) is None, "a giant can't pick up a giant")

# eat with LT (anywhere) after the grace time
g.held[owner.unique_id]["since"] -= 5
ie = Interact(owner)
ok(g.on_interact(ie) and ie.cancelled, "LT while holding is used")
ok(steve.health == 0 and g.holder_of(steve) is None, "...and eats them")
d = Death(steve)
g.on_death(d)
ok("eaten by" in d.death_message and "Owner" in d.death_message, "death message: eaten by the giant")

# LT on a player picks up; a second press too soon doesn't eat
steve.health = 20
ia = Interact(owner, alex)
ok(g.on_interact_actor(ia) and ia.cancelled and g.holder_of(alex) == owner.unique_id, "LT on a player picks them up")
g.on_interact(Interact(owner))
ok(alex.health == 20 and g.holder_of(alex), "the same press doesn't eat them right away")

# crouch puts them down gently
owner.is_sneaking = True
g.tick()
ok(g.holder_of(alex) is None and any("slow_falling" in c for c in plugin.server.cmds), "crouching puts them down (slow falling)")
owner.is_sneaking = False

# minigames
plugin.bedwars.who.add(alex.unique_id)
g.on_damage(Damage(alex, owner))
ok(g.holder_of(alex) is None, "players in a minigame can't be picked up")
plugin.bedwars.who.clear()

# normal players' hits aren't touched
e = Damage(alex, steve)
ok(not g.on_damage(e) and not e.cancelled, "ordinary hits are left alone")

# losing the rank shrinks
ranked.perms.clear()
g.check_permissions()
ok(not g.is_giant(ranked) and plugin.server.cmds[-3] == 'event entity "Ranked" galaxy:normal', "losing the rank shrinks you")

# join: non-giants are made normal, giants grow again
g.on_join(steve)
ok(plugin.server.cmds[-1] == 'event entity "Steve" galaxy:normal', "join: normal size for non-giants")
g.on_join(owner)
ok(plugin.server.cmds[-3] == 'event entity "Owner" galaxy:giant', "join: giants grow again")

# the camera: giant view on grow / join, cleared on shrink
ok(any(c.startswith('camera "Owner" set galaxy:giant_view entity_offset 0 3.90 0') for c in plugin.server.cmds), "giants see from the top (camera)")
ok('controlscheme "Owner" set locked_player_relative_strafe' in plugin.server.cmds, "...and still face where they look")
ok('camera "Ranked" clear' in plugin.server.cmds and 'controlscheme "Ranked" clear' in plugin.server.cmds, "shrinking puts the normal camera back")
g.command(steve, ["eye", "4"])
ok(g.eye_up == 3.9, "only the owner can change the camera height")
g.command(owner, ["eye", "4"])
ok(g.eye_up == 4.0 and plugin.server.cmds[-2].startswith('camera "Owner" set galaxy:giant_view entity_offset 0 4.00 0'), "/giant eye moves the camera of giants online")

# views
g.command(owner, ["view", "third"])
ok(plugin.server.cmds[-2] == 'camera "Owner" set galaxy:giant_third entity_offset 0 3.24 0' and plugin.server.cmds[-1] == 'controlscheme "Owner" set camera_relative', "/giant view third: third person around the head")
g.command(owner, ["view"])
ok(g.view_of(owner) == "normal" and plugin.server.cmds[-1] == 'controlscheme "Owner" clear', "/giant view cycles to the game's own camera")
g.on_join(owner)
ok('camera "Owner" clear' == plugin.server.cmds[-2], "the chosen view is kept on join")
g.command(owner, ["view", "top"])
ok(plugin.economy.cfg[G.VIEW_CONFIG]["1"] == "top", "views are saved")

# /giant again shrinks
g.command(owner, [])
ok(not g.is_giant(owner), "/giant again shrinks")

# quitting while held
g.command(owner, [])
g.on_damage(Damage(steve, owner))
g.on_quit(steve)
ok(not g.held, "a held player who leaves is let go")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
