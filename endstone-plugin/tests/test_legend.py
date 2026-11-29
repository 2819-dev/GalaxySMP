"""Legendary gear (owner only). Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_legend.py"""
import re
import types

import endstone.inventory as EI
from endstone_galaxylink import legend as L

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)
plain = lambda s: re.sub("§.", "", s or "")

# ---------- stand-ins for Endstone ----------
class Meta:
    def __init__(s):
        s.display_name, s.lore, s.is_unbreakable, s.enchants_ = None, [], False, {}
    has_display_name = property(lambda s: bool(s.display_name)); has_lore = property(lambda s: bool(s.lore))
    has_damage = False; has_enchants = property(lambda s: bool(s.enchants_)); enchants = property(lambda s: s.enchants_)
    def add_enchant(s, name, level, force=False):
        if name in NO_ENCHANT: return False
        s.enchants_[name] = level; return True
NO_ENCHANT = set()
class Type:
    def __init__(s, i): s.id = i
class Stack:
    def __init__(s, t, amount=1, data=0):
        if t in NO_ITEM: raise ValueError("no such item " + t)
        s.type, s.amount, s.data, s._meta = Type(t), amount, data, Meta()
    @property
    def item_meta(s): return s._meta
    def set_item_meta(s, m): s._meta = m
    def __repr__(s): return f"{s.type.id}x{s.amount}"
NO_ITEM = set()
EI.ItemStack = Stack

class Inv:
    def __init__(s):
        s.slots = [None] * 36; s.helmet = s.chestplate = s.leggings = s.boots = None; s.item_in_off_hand = None; s.held = 0
    size = 36
    def get_item(s, i): return s.slots[i]
    def set_item(s, i, st): s.slots[i] = st
    def add_item(s, st):
        for i, x in enumerate(s.slots):
            if x is None: s.slots[i] = st; return {}
        return {0: st}
    @property
    def item_in_main_hand(s): return s.slots[s.held]
    @item_in_main_hand.setter
    def item_in_main_hand(s, v): s.slots[s.held] = v
class Loc:
    def __init__(s, y=64.0): s.x, s.y, s.z = 0.0, y, 0.0
class Player:
    def __init__(s, name, xuid, op=False):
        s.name, s.xuid, s.unique_id, s.is_op = name, xuid, "u" + xuid, op
        s.inventory, s.msgs, s.titles, s.tps = Inv(), [], [], []
        s.health, s.max_health, s.location, s.is_valid, s.is_dead = 20.0, 20.0, Loc(), True, False
        s.is_on_ground, s.is_in_lava = True, False
        s.dimension = types.SimpleNamespace(drop_item=lambda loc, st: None)
    def send_message(s, m): s.msgs.append(m)
    def send_title(s, *a): s.titles.append(a)
    def teleport(s, loc): s.tps.append(loc); s.location = loc
class Mob:  # an animal: no account, no armor
    def __init__(s): s.unique_id = "mob1"
class Console:
    def __init__(s): s.msgs = []
    def send_message(s, m): s.msgs.append(m)
Console.__name__ = "ConsoleCommandSender"
class CommandBlock:
    def __init__(s): s.msgs = []
    def send_message(s, m): s.msgs.append(m)

class Sched:
    def __init__(s): s.tasks, s.now = [], 0
    def run_task(s, plugin, fn, delay=0, period=0): s.tasks.append([s.now + delay, fn])
    def advance(s, ticks):
        end = s.now + ticks
        while True:
            due = sorted([t for t in s.tasks if t[0] <= end], key=lambda t: t[0])
            if not due: break
            t = due[0]; s.tasks.remove(t); s.now = max(s.now, t[0]); t[1]()
        s.now = end

owner, friend, rando, george_user = Player("Boss", "1", op=True), Player("Bob", "2"), Player("Rando", "3", op=True), Player("Vic", "4")
online = [owner, friend, rando, george_user]
sched, cmds, logs = Sched(), [], []
spawned = []
plugin = types.SimpleNamespace(
    servercontrol=types.SimpleNamespace(allowed=lambda p: str(p.xuid) == "1"),
    server=types.SimpleNamespace(online_players=online, scheduler=sched, command_sender=object(), dispatch_command=lambda s, c: cmds.append(c) or True),
    logger=types.SimpleNamespace(info=lambda m: logs.append(m), warning=lambda m: logs.append("W " + m)),
    teleports=types.SimpleNamespace(spawn=lambda p: spawned.append(p.name)))
g = L.Legend(plugin)

# ---------- the items ----------
sword = g.make("sword")
m = sword.item_meta
ok(sword.type.id == "minecraft:netherite_sword" and plain(m.display_name) == "George the Sword" and m.is_unbreakable, "George the Sword: a netherite sword, unbreakable")
ok(m.enchants_.get("fire_aspect") == 2 and m.enchants_.get("sharpness") == 5, "...with Fire Aspect (it lights them up) and Sharpness V")
ok(m.lore[-1] == "§8legend:sword" and g.kind_of(sword) == "sword", "...tagged with a hidden last line of lore")
bow = g.make("bow"); ok(plain(bow.item_meta.display_name) == "Bow of Beluga" and bow.item_meta.enchants_["infinity"] == 1 and g.kind_of(bow) == "bow", "Bow of Beluga: Infinity")
mace = g.make("mace"); ok(mace.type.id == "minecraft:mace" and plain(mace.item_meta.display_name) == "Mace of the Master" and g.kind_of(mace) == "mace", "Mace of the Master: a mace")
spear = g.make("spear"); ok(spear.type.id == "minecraft:netherite_spear" and plain(spear.item_meta.display_name) == "Spear of Potatos", "Spear of Potatos: a netherite spear")
NO_ITEM.add("minecraft:netherite_spear"); ok(g.make("spear").type.id == "minecraft:diamond_spear", "(if a game version lacks the netherite spear, the next best one is used)")
NO_ITEM.update({"minecraft:diamond_spear"}); ok(g.make("spear").type.id == "minecraft:trident", "(...and failing that a trident, never an error)")
NO_ITEM.clear()
pieces = {p: g.make("armor", p) for p in L.PIECES}
ok(all("George's Armor" in plain(s.item_meta.display_name) and s.item_meta.is_unbreakable and g.kind_of(s) == f"armor:{p}" for p, s in pieces.items()) and pieces["helmet"].type.id == "minecraft:netherite_helmet", "George's Armor: four unbreakable netherite pieces")
NO_ENCHANT.add("lunge"); g.failed.clear(); logs.clear(); g.make("spear"); g.make("spear")
ok(sum("lunge" in x for x in logs) == 1, "an enchantment this game version doesn't know is logged once, and the item is still made"); NO_ENCHANT.clear()
fake = Stack("minecraft:netherite_sword"); fake.item_meta.display_name = "§6§lGeorge the Sword"
ok(g.kind_of(fake) is None and not g.is_legend(fake) and g.kind_of(None) is None, "an ordinary sword renamed 'George the Sword' on an anvil is just a renamed sword")

# ---------- who may use /legend ----------
ok(g.can_use(owner) and not g.can_use(rando) and not g.can_use(friend), "only the owner's account (not other operators)")
ok(g.can_use(Console()) and not g.can_use(CommandBlock()), "the server console may; a command block may not")
rando.msgs.clear(); g.command(rando, ["sword"])
ok("Only the owner" in plain(rando.msgs[-1]) and not any(g.is_legend(s) for s in rando.inventory.slots), "an operator who isn't the owner gets nothing")

# ---------- giving ----------
g.command(owner, ["sword"])
ok(any(g.kind_of(s) == "sword" for s in owner.inventory.slots) and "George the Sword" in owner.msgs[-1], "the owner gets George the Sword")
g.command(owner, ["bow", "Bob"])
ok(any(g.kind_of(s) == "bow" for s in friend.inventory.slots) and "Boss gave you" in friend.msgs[-1] and "Gave" in plain(owner.msgs[-1]), "...and can give a player the Bow of Beluga (both are told)")
g.command(owner, ["spear", "Nobody"]); ok("isn't online" in owner.msgs[-1], "an offline player is refused politely")
g.command(owner, ["potato"]); ok("/legend" in plain(owner.msgs[-1]) and "revoke" in owner.msgs[-1], "an unknown item shows the help")
friend.inventory.helmet = Stack("minecraft:iron_helmet"); friend.inventory.chestplate = Stack("minecraft:elytra")
g.command(owner, ["armor", "Bob"])
inv = friend.inventory
ok(all(g.kind_of(getattr(inv, p)) == f"armor:{p}" for p in L.PIECES), "armor puts itself on all four slots")
ok(sum(1 for s in inv.slots if s is not None and s.type.id in ("minecraft:iron_helmet", "minecraft:elytra")) == 2, "...and what was worn goes back into the inventory (elytra too)")
g.command(owner, ["mace", "Bob"]); g.command(owner, ["all", "Vic"])
ok({g.kind_of(s) for s in george_user.inventory.slots if s} == {"sword", "bow", "mace", "spear"} and g.armor_count(george_user) == 4, "/legend all: the four weapons and the armor on")
c = Console(); g.command(c, ["sword"]); ok("Name a player" in c.msgs[-1], "the console must name a player")
g.command(c, ["mace", "Rando"]); ok(any(g.kind_of(s) == "mace" for s in rando.inventory.slots), "...and can give to one")
g.command(owner, ["revoke", "Rando"]); ok(not any(g.is_legend(s) for s in rando.inventory.slots) and "Took 1" in plain(owner.msgs[-1]), "revoke takes it back")
g.command(owner, ["revoke", "Vic"])
ok(not any(g.is_legend(s) for s in george_user.inventory.slots) and g.armor_count(george_user) == 0 and george_user.inventory.helmet is None, "revoke also takes the worn armor")
g.command(owner, ["revoke"]); ok("Name the player" in plain(owner.msgs[-1]), "revoke needs a name (never takes the owner's own by accident)")
ok(any("[Legend] Boss gave" in x for x in logs), "gifts are written to the console log")

# ---------- George's Armor: nothing can kill the wearer ----------
class Ev:
    def __init__(s, actor, attacker=None, damage=5.0): s.actor, s.damage_source, s.damage, s.is_cancelled = actor, types.SimpleNamespace(actor=attacker), damage, False
e = Ev(friend, george_user); ok(g.on_damage(e) is True and e.is_cancelled, "wearing George's Armor: the hit is cancelled")
inv.chestplate = Stack("minecraft:elytra")   # elytra instead of the chestplate: still 3 pieces on
e = Ev(friend); ok(g.on_damage(e) and e.is_cancelled and g.armor_count(friend) == 3, "even with an elytra instead of the chestplate")
inv.helmet = inv.leggings = inv.boots = None
e = Ev(friend); ok(not g.on_damage(e) and not e.is_cancelled and g.armor_count(friend) == 0, "with every piece off, damage is normal again")
inv.boots = g.make("armor", "boots"); e = Ev(friend); ok(g.on_damage(e) and e.is_cancelled, "a single piece is enough")
e = Ev(Mob(), friend); ok(not g.on_damage(e) and not e.is_cancelled, "mobs are unaffected")
friend.health = 3.0; g.watch(friend); ok(friend.health == 20.0, "a wearer's health is topped up")
friend.location, friend.is_on_ground = Loc(70.0), True; g.watch(friend)
friend.location = Loc(-70.0); g.watch(friend)
ok(friend.tps and friend.tps[-1].y == 70.0, "falling into the void puts them back where they last stood")
g.safe.clear(); friend.tps.clear(); friend.location = Loc(-70.0); g.watch(friend)
ok(spawned == ["Bob"], "...or at spawn when there's no safe spot yet")
inv.boots = None; g.watch(friend); ok(str(friend.xuid) not in g.safe, "nothing is remembered for someone who isn't wearing it")

# ---------- George the Sword ----------
vic, boss = george_user, owner
boss.inventory.slots = [None] * 36; boss.inventory.slots[0] = g.make("sword"); boss.inventory.held = 0
vic.health = 20.0; cmds.clear(); sched.tasks.clear(); sched.now = 0
e = Ev(vic, boss, damage=14.0); ok(not g.on_damage(e) and not e.is_cancelled, "the hit itself still lands (Fire Aspect sets them alight)")
ok(e.damage < vic.health and e.damage > 0, "...but can't finish them off: the show does that")
ok(str(vic.unique_id) in g.show, "the show starts")
e2 = Ev(vic, friend, damage=99.0); ok(g.on_damage(e2) and e2.is_cancelled, "while it runs nothing else can hurt them (no early death by fire)")
sched.advance(L.SHOW_LAUNCH)
ok(any(c.startswith('effect "Vic" levitation') and c.endswith("true") for c in cmds), "they shoot up into the sky (levitation)")
ok(vic.titles, "...and they see who did it")
vic.location = Loc(64.0 + 60)      # they went up
sched.advance(L.SHOW_FINALE)
ok(any("summon lightning_bolt" in c and 'execute as "Vic"' in c for c in cmds), "lightning strikes them (in their own dimension)")
ok(any("particle minecraft:huge_explosion_emitter" in c for c in cmds) and any("playsound random.explode" in c for c in cmds), "...with an explosion flash and bang (no terrain damage)")
ok(not any(c.startswith("kill") for c in cmds), "(they are still alive until the flash is over)")
sched.advance(2)
ok(any(c == 'kill "Vic"' for c in cmds), "then they're gone")
ev = types.SimpleNamespace(player=vic, death_message="x"); g.on_death(ev)
ok("struck down by" in plain(ev.death_message) and "Boss" in ev.death_message and "George the Sword" in plain(ev.death_message), "the death message names the sword")
sched.advance(60); ok(not g.show, "everything is forgotten afterwards")
other = types.SimpleNamespace(player=friend, death_message="keep"); g.on_death(other); ok(other.death_message == "keep", "other deaths keep their normal message")

# a roof stopped them: no lightning near the ground
cmds.clear(); vic.location = Loc(64.0)
g.on_damage(Ev(vic, boss)); sched.advance(L.SHOW_LAUNCH); sched.advance(L.SHOW_FINALE + 2)
ok(not any("lightning_bolt" in c for c in cmds) and any("ambient.weather.thunder" in c for c in cmds) and any(c == 'kill "Vic"' for c in cmds), "stuck under a roof: thunder, no bolt (it could set a build on fire), same ending")
sched.advance(60)
# armor on mid-show: the show is off
cmds.clear(); g.on_damage(Ev(vic, boss)); vic.inventory.helmet = g.make("armor", "helmet"); sched.advance(L.SHOW_LAUNCH + L.SHOW_FINALE + 5)
ok(not any(c.startswith("kill") or "levitation" in c for c in cmds) and not g.show, "put George's Armor on in time and the show is cancelled")
vic.inventory.helmet = None
# not eligible
cmds.clear(); sched.advance(100)
e = Ev(vic, friend, damage=3.0); g.on_damage(e); ok(not g.show, "a hit without George the Sword does nothing special")
boss.inventory.slots[0] = Stack("minecraft:netherite_sword"); g.on_damage(Ev(vic, boss)); ok(not g.show, "...nor does an ordinary sword")
boss.inventory.slots[0] = g.make("sword"); g.on_damage(Ev(Mob(), boss)); ok(not g.show, "...nor a hit on a mob")
g.on_damage(Ev(boss, boss)); ok(not g.show, "...nor hitting yourself")
# they leave mid-show
g.on_damage(Ev(vic, boss)); sched.advance(L.SHOW_LAUNCH - 1); vic.is_valid = False; cmds.clear(); sched.advance(200)
ok(not cmds and not g.show, "if they leave mid-show nothing more happens"); vic.is_valid = True
g.on_damage(Ev(vic, boss)); g.on_quit(vic); ok(not g.show, "leaving also forgets the show")

# ---------- the Bow of Beluga ----------
p = Player("Archer", "9"); online.append(p)
p.inventory.slots[3] = g.make("bow"); g.tick()
arrows = [s for s in p.inventory.slots if s is not None and g.kind_of(s) == "arrow"]
ok(len(arrows) == 1 and arrows[0].type.id == "minecraft:arrow" and plain(arrows[0].item_meta.display_name) == "Beluga Arrow", "holding the bow in the hotbar: a Beluga Arrow appears (the game won't draw without one)")
g.tick(); ok(len([s for s in p.inventory.slots if s is not None and g.kind_of(s) == "arrow"]) == 1, "...just one, never a pile")
p.inventory.slots[3] = None; g.tick()
ok(not any(s is not None and g.kind_of(s) == "arrow" for s in p.inventory.slots), "bow gone: the arrow goes with it")
q = Player("Archer2", "10"); online.append(q)
q.inventory.slots[0] = g.make("bow"); q.inventory.slots[10] = Stack("minecraft:arrow", 12); g.tick()
ok(not any(s is not None and g.kind_of(s) == "arrow" for s in q.inventory.slots), "someone with their own arrows doesn't get another")
r = Player("Archer3", "11"); online.append(r); r.inventory.item_in_off_hand = g.make("bow"); g.tick()
ok(any(s is not None and g.kind_of(s) == "arrow" for s in r.inventory.slots), "the bow in the off hand counts too")
r.inventory.slots[30] = g.make("bow"); r.inventory.item_in_off_hand = None; g.tick()
ok(any(s is not None and g.kind_of(s) == "arrow" for s in r.inventory.slots) is False, "a bow tucked deep in the inventory (not in the hotbar) doesn't count")
s2 = Player("Stray", "12"); online.append(s2); s2.inventory.slots[5] = g.make("arrow"); g.on_join(s2)
ok(not any(x is not None for x in s2.inventory.slots), "on joining, a stray Beluga Arrow without its bow is removed")
full = Player("Full", "13"); online.append(full); full.inventory.slots = [Stack("minecraft:dirt", 64) for _ in range(36)]; full.inventory.slots[2] = g.make("bow"); g.tick()
ok(True, "a full inventory doesn't break anything")
for x in (p, q, r, s2, full): online.remove(x)

# ---------- not for sale ----------
from endstone_galaxylink import trades, auction
ns = types.SimpleNamespace(plugin=plugin)
plugin.plots = types.SimpleNamespace(tool_kind=lambda s: None)
plugin.legend = g
ok(trades.Trades.tradable(ns, g.make("sword")) is False and trades.Trades.tradable(ns, Stack("minecraft:diamond", 3)) is True, "player trades refuse legendary gear (and still allow ordinary items)")
called = []
res = auction.AuctionHouse.list_stack(types.SimpleNamespace(plugin=plugin), owner, g.make("mace"), 100000, lambda: called.append(1))
ok(res[0] is False and not called and "can't be sold" in plain(owner.msgs[-1]), "the Auction House refuses it, and the item stays with the player")

# ---------- wiring ----------
from pathlib import Path
src = (Path(__file__).resolve().parents[1] / "src/endstone_galaxylink/plugin.py").read_text(encoding="utf-8")
dmg = src[src.index("def on_actor_damage"):src.index("# ---------- plot protection")]
ok(dmg.index("self.legend.on_damage") < dmg.index("self.sift.piles.on_damage") < dmg.index("self.bedwars.on_damage") < dmg.index("self.pvp.on_damage"), "George's Armor is checked before Bedwars, PvP and everything else")
ok('"legend": lambda: self.legend.command(sender, args)' in src and '"galaxylink.command.legend"' in src and "legend.tick" in src and '"legend.on_quit"' in src and "self.legend.on_death(event)" in src, "command, permission, timer, quit and death hooks are in")
pl = src[src.index("player_only = {"):src.index("}", src.index("player_only = {"))]
ok('"legend"' not in pl, "/legend isn't player-only: the console can use it")
print("FAILS:", fails)
