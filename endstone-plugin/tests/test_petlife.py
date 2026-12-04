"""Pets that play, look before they leap and stay little. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_petlife.py"""
import re
import sqlite3
import time
import types

import endstone.form
import endstone.level

from endstone_galaxylink import pets as P
from endstone_galaxylink import petlife as L
from endstone_galaxylink.penguins import Penguins, OWNER_TAG, NAME_TAG, PENGUIN, DUMPLING, BLUB

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)
plain = lambda s: re.sub("§.", "", s or "")

# ---------- stand-ins for Endstone ----------
class Loc:
    def __init__(s, dim, x=0.0, y=0.0, z=0.0, pitch=0.0, yaw=0.0):
        s.dimension, s.x, s.y, s.z, s.pitch, s.yaw = dim, x, y, z, pitch, yaw
class Form:
    def __init__(s, title="", content=""):
        s.title, s.content, s.buttons = title, content, []
    def add_button(s, text, icon=None, on_click=None):
        s.buttons.append((text, on_click)); return s
endstone.level.Location = Loc
endstone.form.ActionForm = Form

class Actor:
    _n = 0
    def __init__(s, kind, dim, x, y, z, owner=None, pid=None, name=""):
        Actor._n += 1
        s.id, s.type, s.dimension, s.location = Actor._n, kind, dim, Loc(dim, x, y, z)
        s.is_valid, s.is_on_ground, s.is_in_water, s.sitting = True, True, False, False
        s.name_tag, s.tags, s.moves = name, set(), []
        if owner:
            s.tags.add(OWNER_TAG + str(owner)); s.tags.add(NAME_TAG + "Owner")
        if pid:
            s.tags.add(P.PID_TAG + pid)
        dim.actors.append(s)
    scoreboard_tags = property(lambda s: set(s.tags))
    def add_scoreboard_tag(s, t): s.tags.add(t)
    def remove_scoreboard_tag(s, t): s.tags.discard(t)
    def teleport(s, loc):
        s.location = loc; s.moves.append((loc.x, loc.y, loc.z))
class World:
    def __init__(s, name="Overworld"):
        s.name, s.actors, s.blocks = name, [], {}
    def get_block_at(s, x, y, z):
        return types.SimpleNamespace(type=s.blocks.get((x, y, z), "minecraft:air"))
    def fill(s, x1, y1, z1, x2, y2, z2, t):
        for x in range(x1, x2 + 1):
            for y in range(y1, y2 + 1):
                for z in range(z1, z2 + 1):
                    s.blocks[(x, y, z)] = t
class Player:
    def __init__(s, name, xuid, dim, x=5.0, z=5.0):
        s.name, s.xuid, s.unique_id, s.dimension, s.is_valid = name, str(xuid), f"u{xuid}", dim, True
        s.location, s.sent, s.forms = Loc(dim, x, 64.0, z), [], []
    def send_message(s, m): s.sent.append(plain(m))
    def send_form(s, f): s.forms.append(f)
    def said(s, text): return any(text in m for m in s.sent)
class Server:
    def __init__(s, dims):
        s.level = types.SimpleNamespace(dimensions=dims)
        s.command_sender, s.lines, s.tasks, s.online_players, s.accept = object(), [], [], [], True
        s.scheduler = types.SimpleNamespace(run_task=lambda plugin, fn, delay=0, period=0: s.tasks.append((delay, fn)))
    def dispatch_command(s, sender, line):
        s.lines.append(line)
        m = re.match(r"tag @e\[tag=gsmp_pc,has_property=\{galaxysmp:sitting=false\}\] add gsmp_pa", line)
        if m:                                           # the game's own answer: pets that are not sitting get the second tag
            for dim in s.level.dimensions:
                for a in dim.actors:
                    if L.ASK_TAG in a.tags and not a.sitting:
                        a.tags.add(L.OK_TAG)
        return s.accept
    def run_tasks(s):
        todo, s.tasks = s.tasks, []
        for _, fn in todo:
            fn()
    def run_all(s, cap=400):
        for _ in range(cap):
            if not s.tasks:
                return
            todo, s.tasks = s.tasks, []
            for _, fn in todo:
                fn()
    def said(s, text): return any(text in l for l in s.lines)

def make(spawn=None):
    dim = World()
    dim.fill(-5, 63, -5, 40, 63, 20, "minecraft:stone")         # a flat floor
    server = Server([dim])
    hearts = []
    areas = [spawn] if spawn else []
    plugin = types.SimpleNamespace(
        economy=types.SimpleNamespace(db=sqlite3.connect(":memory:")), server=server, _voice=None,
        logger=types.SimpleNamespace(warning=lambda m: print("WARN", m)),
        penguins=types.SimpleNamespace(spawns=lambda: areas, inside=Penguins.inside, hearts=lambda a: hearts.append(a)),
        teleports=types.SimpleNamespace(in_minigame=lambda p: False))
    pets = P.Pets(plugin)
    owner = Player("Alice", 1, dim)
    server.online_players = [owner]
    return pets, pets.life, plugin, dim, owner

def cliff(dim):
    """The floor ends at x = 10: beyond it there is nothing (a long way down)."""
    dim.fill(10, 63, -5, 40, 63, 20, "minecraft:air")

def pet(pets, dim, kind, name, x, z, y=64.0, xuid="1"):
    a = Actor(kind, dim, x, y, z, owner=xuid, name=name)
    pets.remember(a, xuid, P.OWNABLE[kind][0], name)
    pets.plugin.server.run_tasks()      # a tick later the pet's id tag is written
    return a

class force:
    """Makes a pet pick one particular toy (the real choice is random)."""
    def __init__(self, toy): self.toy = toy
    def __enter__(self):
        self.old = L.random.choices
        L.random.choices = lambda names, weights=None, **k: [self.toy]
    def __exit__(self, *a): L.random.choices = self.old

def watch(life, now=None):
    life.refresh(time.time())
    return {e.actor.name_tag or e.actor.id: e for e in life.roster.values()}

# ---------- reading blocks ----------
C = L.classify
ok(C("minecraft:air") == "A" and C("minecraft:short_grass") == "A" and C("minecraft:red_flower") == "A", "air and little plants are free to walk through")
ok(C("minecraft:grass_block") == "S" and C("minecraft:stone") == "S" and C("minecraft:oak_leaves") == "S", "grass blocks, stone and leaves are solid")
ok(C("minecraft:water") == "W" and C("minecraft:flowing_water") == "W" and C("minecraft:waterlily") == "S", "water is water (a lily pad is a surface)")
ok(all(C(t) == "X" for t in ("minecraft:lava", "minecraft:fire", "minecraft:cactus", "minecraft:magma", "minecraft:sweet_berry_bush")), "lava, fire, cactus, magma and berry bushes hurt")
ok(L.is_ice("minecraft:ice") and L.is_ice("minecraft:blue_ice") and not L.is_ice("minecraft:spruce_log") and not L.is_ice("minecraft:police_box"), "ice is only ice")
ok(L.is_tree("minecraft:oak_log") and L.is_tree("minecraft:cherry_leaves") and not L.is_tree("minecraft:oak_planks"), "logs and leaves are trees")
ok([L.mood_of(n)[0] for n in (95, 60, 40, 15, 2)] == ["Overjoyed", "Happy", "Okay", "Bored", "Lonely"], "the Fun meter turns into a mood")

# ---------- who is looked after ----------
pets, life, plugin, dim, owner = make()
bub = pet(pets, dim, BLUB, "Bubbles", 5, 5)
far = pet(pets, dim, BLUB, "Faraway", 400, 400)
wild = Actor(BLUB, dim, 6, 64, 6)
cod = Actor("minecraft:cod", dim, 3, 63.5, 3)
zom = Actor("minecraft:zombie", dim, 20, 64, 20)
roster = watch(life)
ok(set(roster) == {"Bubbles"}, "only tamed pets near a player are looked after (not far ones, not wild ones)")
ok(life.fish[dim.name] == [(cod.id, 3, 63.5, 3)] and len(life.hostile[dim.name]) == 1, "fish and monsters nearby are noted (as ids and spots, never the fish object itself)")
pets.on_shoulder["u1"] = bub.id
life.refresh(time.time())
ok(not life.roster, "a Blub riding on a shoulder is left alone")
pets.on_shoulder.clear()
plugin.server.online_players = []
life.refresh(time.time())
ok(not life.roster, "nobody online: nobody to look after")

# ---------- smart: ledges ----------
pets, life, plugin, dim, owner = make()
cliff(dim)
peng = pet(pets, dim, PENGUIN, "Pebble", 9.2, 5.0)
e = watch(life)["Pebble"]
now = time.time()
e.last = (8.0, 5.0, now - 0.3)                    # it has been walking toward the edge at x = 10
life.watch(e, now)
ok(peng.moves and peng.location.x < 9.0, "a pet walking toward a high drop is stepped back")
ok(plugin.server.said("water_splash_particle"), "...with a little puff")
ok(owner.said("Pebble stops at the edge"), "...and the owner is told")
n = len(peng.moves)
e.last = (8.0, 5.0, now); peng.location = Loc(dim, 9.2, 64.0, 5.0)
life.watch(e, now + 0.3)
ok(len(peng.moves) == n, "it isn't pushed around again straight away")

pets, life, plugin, dim, owner = make()
cliff(dim)
dim.fill(10, 60, -5, 40, 60, 20, "minecraft:stone")   # the ground beyond the edge is only 3 blocks down
peng = pet(pets, dim, PENGUIN, "Pebble", 9.2, 5.0)
e = watch(life)["Pebble"]; e.last = (8.0, 5.0, time.time() - 0.3)
life.watch(e, time.time())
ok(not peng.moves, "a step down of 3 blocks is fine")

pets, life, plugin, dim, owner = make()
cliff(dim)
dim.fill(10, 50, -5, 40, 63, 20, "minecraft:water")  # a deep pool below the edge
peng = pet(pets, dim, PENGUIN, "Pebble", 9.2, 5.0)
e = watch(life)["Pebble"]; e.last = (8.0, 5.0, time.time() - 0.3)
life.watch(e, time.time())
ok(not peng.moves, "a drop into deep water is fine")

pets, life, plugin, dim, owner = make()
cliff(dim)
dim.fill(10, 20, -5, 40, 20, 20, "minecraft:lava")   # lava a long way down
peng = pet(pets, dim, PENGUIN, "Pebble", 9.2, 5.0)
e = watch(life)["Pebble"]; e.last = (8.0, 5.0, time.time() - 0.3)
life.watch(e, time.time())
ok(peng.moves, "a drop into lava is not fine")

pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
e = watch(life)["Pebble"]; e.last = (4.0, 5.0, time.time() - 0.3)
life.watch(e, time.time())
ok(not peng.moves, "walking across a platform is left alone")

# ---------- smart: a long fall ----------
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0, y=90.0)
dump = pet(pets, dim, DUMPLING, "Bao", 6.0, 6.0, y=90.0)
roster = watch(life)
for a in (peng, dump):
    a.is_on_ground = False
    life.watch(roster[a.name_tag], time.time())
peng.location.y = dump.location.y = 84.0
for a in (peng, dump):
    life.watch(roster[a.name_tag], time.time())
ok(plugin.server.said("effect @e[tag=gsmp_fx] slow_falling 8 0 true"), "a penguin that fell 6 blocks gets slow falling")
ok(sum("slow_falling" in l for l in plugin.server.lines) == 1, "only the penguin (dumplings never take fall damage) and only once")
ok(owner.said("flapped its little wings"), "the owner is told")
ok(L.FX_TAG not in peng.tags, "the helper tag is gone again")
peng.location.y = 80.0
life.watch(roster["Pebble"], time.time())
ok(sum("slow_falling" in l for l in plugin.server.lines) == 1, "no second rescue in the same fall")

# ---------- toys ----------
pets, life, plugin, dim, owner = make()
dim.fill(8, 63, 3, 11, 63, 7, "minecraft:water")                # a pool
dim.fill(12, 63, 3, 20, 63, 7, "minecraft:ice")
dim.fill(2, 64, 9, 2, 67, 9, "minecraft:oak_log"); dim.fill(1, 66, 8, 3, 68, 10, "minecraft:oak_leaves")
peng = pet(pets, dim, PENGUIN, "Pebble", 6.0, 5.0)
bao = pet(pets, dim, DUMPLING, "Bao", 8.0, 9.0)
cod = Actor("minecraft:cod", dim, 9.5, 63.3, 5.5)
roster = watch(life)
toys = life.toys(roster["Pebble"])
ok(set(toys) == {"water", "ice", "trees", "fish", "friend"}, "a penguin sees water, ice, trees, fish and a friend")
ok(toys["fish"][0] == cod.id and toys["friend"] is roster["Bao"], "...and knows which fish and which friend")
dtoys = life.toys(roster["Bao"])
ok("water" not in dtoys and "fish" not in dtoys and {"trees", "friend", "ice"} <= set(dtoys), "a dumpling keeps out of the water and ignores fish")
bare = make()
b_pets, b_life = bare[0], bare[1]
lone = pet(b_pets, bare[3], BLUB, "Lonely", 5.0, 5.0)
ok(b_life.toys(watch(b_life)["Lonely"]) == {}, "an empty pen has nothing to play with")

# ---------- play: water ----------
pets, life, plugin, dim, owner = make()
dim.fill(8, 63, 3, 11, 63, 7, "minecraft:water")
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
e = watch(life)["Pebble"]
fun0 = life.fun_of(e.fun_key)
e.next_play = 0
started = life.consider(e, time.time())
ok(started and e.busy, "a pet with a pool nearby starts to play")
plugin.server.run_all()
ok(not e.busy, "the play session finishes")
ok(8.0 <= peng.location.x <= 11.5 and peng.location.y < 64, "it walked into the pool")
ok(plugin.server.said("water_splash_particle") and plugin.server.said("random.splash"), "it splashed")
ok(plugin.server.said("levitation") and plugin.server.said("slow_falling 3 0 true"), "it hopped, with a soft landing")
ok(plugin.server.said("regeneration 3 0 true"), "playing heals a little")
ok(life.fun_of(e.fun_key) > fun0, "the Fun meter went up")
ok(e.next_play > time.time() + 5, "then it rests for a while")
ok(L.FX_TAG not in peng.tags and L.ASK_TAG not in peng.tags and L.OK_TAG not in peng.tags, "no helper tags are left on the pet")

# ---------- play: ice ----------
pets, life, plugin, dim, owner = make()
dim.fill(12, 63, 3, 24, 63, 7, "minecraft:ice")
peng = pet(pets, dim, PENGUIN, "Pebble", 7.0, 5.0)
e = watch(life)["Pebble"]; e.next_play = 0
x_start = peng.location.x
with force("ice"): life.consider(e, time.time())
plugin.server.run_all()
ok(any(m[0] >= 13 for m in peng.moves) and peng.location.x != x_start, "a penguin walks onto the ice and slides along it")
ok(plugin.server.said("snowball_poof_particle"), "with a snowy trail")
ok(not e.busy and life.fun_of(e.fun_key) > L.FUN_START, "and has fun")

# ---------- play: fish ----------
pets, life, plugin, dim, owner = make()
dim.fill(8, 63, 3, 14, 63, 9, "minecraft:water")
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 6.0)
cod = Actor("minecraft:cod", dim, 12.5, 63.2, 6.5)
e = watch(life)["Pebble"]; e.next_play = 0
with force("fish"): life.consider(e, time.time())
plugin.server.run_all()
ok(abs(peng.location.x - 12.5) < 2.0 and cod.is_valid, "a penguin swims over to the fish (and leaves it alone)")
ok(plugin.server.said("basic_bubble_particle") and life.fun_of(e.fun_key) >= L.FUN_START + 10, "fish are the best fun")

# ---------- a fish that is gone is never touched (reading a gone one crashes the whole server) ----------
class Fish(Actor):
    touched_after_death = 0
    @property
    def location(s):
        if not s.is_valid:
            Fish.touched_after_death += 1          # the real game would segfault here
        return s._loc
    @location.setter
    def location(s, v): s._loc = v
pets, life, plugin, dim, owner = make()
dim.fill(8, 63, 3, 14, 63, 9, "minecraft:water")
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 6.0)
cod = Fish("minecraft:cod", dim, 12.5, 63.2, 6.5)
e = watch(life)["Pebble"]; e.next_play = 0
cod.is_valid = False                                # the fish is eaten / despawns after the look, before the pet reacts
seen = life.toys(e)
life.survey(dim, e.actor.location, PENGUIN)
with force("fish"): life.consider(e, time.time())
plugin.server.run_all()
ok(Fish.touched_after_death == 0, "a fish that is gone by the time the pet reacts is never touched")
ok(not e.busy, "and the pet just carries on")
# a fish that disappears in the middle of the chase
pets, life, plugin, dim, owner = make()
dim.fill(8, 63, 3, 14, 63, 9, "minecraft:water")
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 6.0)
cod = Fish("minecraft:cod", dim, 12.5, 63.2, 6.5)
e = watch(life)["Pebble"]; e.next_play = 0
with force("fish"): life.consider(e, time.time())
plugin.server.run_tasks(); plugin.server.run_tasks()
cod.is_valid = False
plugin.server.run_all()
ok(Fish.touched_after_death == 0 and not e.busy, "a fish that vanishes mid-chase is never touched either")

# ---------- play: friends ----------
pets, life, plugin, dim, owner = make()
a = pet(pets, dim, DUMPLING, "Bao", 3.0, 5.0)
b = pet(pets, dim, DUMPLING, "Mochi", 8.0, 5.0)
roster = watch(life)
ea, eb = roster["Bao"], roster["Mochi"]
ea.next_play = 0; eb.next_play = 10 ** 10
fa, fb = life.fun_of(ea.fun_key), life.fun_of(eb.fun_key)
with force("friend"): life.consider(ea, time.time())
plugin.server.run_all()
ok(abs(a.location.x - b.location.x) < 2.2, "a dumpling goes to play with another pet")
ok(life.fun_of(ea.fun_key) > fa and life.fun_of(eb.fun_key) > fb, "both of them have fun")

# ---------- play: trees ----------
pets, life, plugin, dim, owner = make()
dim.fill(7, 64, 5, 7, 67, 5, "minecraft:oak_log"); dim.fill(6, 66, 4, 8, 68, 6, "minecraft:oak_leaves")
bub = pet(pets, dim, BLUB, "Bubbles", 3.0, 5.0)
e = watch(life)["Bubbles"]; e.next_play = 0
ok(life.toys(e)["trees"][0] == 7.5 and life.toys(e)["trees"][2] == 5.5, "it runs for the trunk, not the leaves")
with force("trees"): life.consider(e, time.time())
plugin.server.run_all()
ok(5.0 <= bub.location.x <= 6.0 and life.fun_of(e.fun_key) > L.FUN_START, "a blub hops around a tree")

# ---------- play never starts when it shouldn't ----------
def try_play(setup):
    pets, life, plugin, dim, owner = make()
    dim.fill(8, 63, 3, 11, 63, 7, "minecraft:water")
    peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
    setup(pets, life, plugin, dim, peng)
    e = watch(life).get("Pebble")
    if e is None:
        return False, None
    e.next_play = 0
    return life.consider(e, time.time()), e
ok(try_play(lambda pets, life, plugin, dim, peng: None)[0], "(control) it plays")
ok(not try_play(lambda pets, life, plugin, dim, peng: setattr(peng, "sitting", True))[0], "a pet that was told to sit never plays")
ok(not try_play(lambda pets, life, plugin, dim, peng: setattr(plugin.server, "accept", False))[0], "if the game can't say whether it's sitting (old add-on), it doesn't play")
ok(not try_play(lambda pets, life, plugin, dim, peng: Actor("minecraft:zombie", dim, 9, 64, 9))[0], "no playing with a monster nearby")
ok(not try_play(lambda pets, life, plugin, dim, peng: setattr(peng, "is_on_ground", False))[0], "no playing in mid-air")
ok(not try_play(lambda pets, life, plugin, dim, peng: peng.tags.add("gsmp_pile"))[0], "a pet in a blub pile is left alone")
spawn_plugin = make(spawn={"dim": "Overworld", "x1": 0, "x2": 12, "z1": 0, "z2": 12})
sp_pets, sp_life, sp_plugin, sp_dim = spawn_plugin[:4]
sp_dim.fill(8, 63, 3, 11, 63, 7, "minecraft:water")
sp_peng = pet(sp_pets, sp_dim, PENGUIN, "Pebble", 5.0, 5.0)
e = watch(sp_life)["Pebble"]; e.next_play = 0
ok(not sp_life.consider(e, time.time()), "pets don't play inside spawn")
pets, life, plugin, dim, owner = make()
dim.fill(8, 63, 3, 11, 63, 7, "minecraft:water")
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
e = watch(life)["Pebble"]; e.next_play = 0; e.speed = 4.0
ok(not life.consider(e, time.time()), "a pet that is running after its owner doesn't wander off to play")

# ---------- play that can't get anywhere ----------
pets, life, plugin, dim, owner = make()
dim.fill(8, 63, 3, 11, 63, 7, "minecraft:water")
dim.fill(7, 64, -5, 7, 70, 20, "minecraft:glass")                # a glass wall between the pet and the pool
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
e = watch(life)["Pebble"]; e.next_play = 0
f0 = life.fun_of(e.fun_key)
with force("water"): life.consider(e, time.time())
plugin.server.run_all()
ok(not e.busy and peng.location.x < 7 and f0 < life.fun_of(e.fun_key) <= f0 + 3, "a wall in the way: it gives up gently, with a little fun for trying")

# ---------- the Fun meter ----------
pets, life, plugin, dim, owner = make()
bub = pet(pets, dim, BLUB, "Bubbles", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
e = watch(life)["Bubbles"]
e.aged = time.time() - 60
life.refresh(time.time())
ok(abs(life.fun_of(pid) - (L.FUN_START - L.FUN_LOSS * 5 / 60)) < 0.05, "with nothing to do, a pet slowly gets bored")
life.fun[pid] = 15.0
ok(life.mood(pid)[0] == "Bored" and "water, ice, trees, fish" in life.mood(pid)[2], "a bored pet's page says what it would like")
life.dirty.add(pid)
life.flush()
life2 = L.PetLife(pets)
ok(abs(life2.fun_of(pid) - 15.0) < 0.1, "the Fun meter is saved and comes back")
life.add_fun(e, 500)
ok(life.fun_of(pid) == 100.0, "Fun tops out at 100")

# ---------- the pacing from Pets.tick never raises ----------
pets, life, plugin, dim, owner = make()
pet(pets, dim, BLUB, "Bubbles", 5.0, 5.0)
pets.tick(); pets.tick()
ok(True, "Pets.tick runs the pet life without trouble")

print(f"\n{fails} failed" if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
