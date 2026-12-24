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

import math
math_hyp = math.hypot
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

    def add_label(s, text):
        s.__dict__.setdefault('labels', []).append(text)
        return s

    add_header = add_label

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
        s.loaded_chunks = [types.SimpleNamespace(x=cx, z=cz) for cx in range(-30, 30) for cz in range(-30, 30)]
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
        s.level = types.SimpleNamespace(dimensions=dims, get_dimension=lambda n: next((d for d in dims if d.name == n), None))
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

# ---------- lives at home (2.105): stays instead of following ----------
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
fam = life.fam_of(pid)
ok(not life.stays_home(fam), "a pet with no home follows its owner")
life.set_home(pid, "Overworld", 5, 64, 5, manual=False)
ok(not life.stays_home(fam), "a spot the pet picked itself never keeps it from following")
life.set_home(pid, "Overworld", 5, 64, 5, manual=True)
ok(life.stays_home(fam), "a home the owner chose is where it lives")
life.set_stays(pid, False)
ok(not life.stays_home(fam), "...unless the owner says it follows")
life.set_home(pid, "Overworld", 6, 64, 6, manual=True)
ok(life.stays_home(fam) and fam["stays"] is None, "choosing a home again means it lives there again")
life.set_stays(pid, False)
life.flush()
life2 = L.PetLife(pets)
ok(life2.fam_of(pid)["stays"] is False, "follow or stay is saved and comes back")
life.set_stays(pid, None); life.flush()
ok(L.PetLife(pets).fam_of(pid)["stays"] is None, "...and 'by its home' is saved too")

# the add-on is told: stay_home for a pet that lives at its home, follow_me when it follows again
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
watch(life)
ok(not plugin.server.said("galaxysmp:stay_home") and L.STAY_TAG not in peng.tags, "a pet with no home is left following its owner")
life.set_home(pid, "Overworld", 5, 64, 5, manual=True)
life.refresh(time.time() + 1)
ok(plugin.server.said("event entity @e[tag=gsmp_fx] galaxysmp:stay_home") and L.STAY_TAG in peng.tags,
   "a pet whose home the owner chose is told to stay (the add-on stops its following) and carries the tag")
n = len(plugin.server.lines)
life.refresh(time.time() + 5)
ok(not any("stay_home" in l for l in plugin.server.lines[n:]), "...only once, not on every look")
life.set_stays(pid, False)
life.refresh(time.time() + 6)
ok(plugin.server.said("galaxysmp:follow_me") and L.STAY_TAG not in peng.tags, "told to follow again: the add-on is asked and the tag goes")
# an old add-on that does not know the events
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
life.set_home(pid, "Overworld", 5, 64, 5, manual=True)
plugin.server.accept = False
warned = []
plugin.logger.warning = lambda m: warned.append(m)
watch(life)
ok(L.STAY_TAG not in peng.tags and len(warned) == 1 and "behavior pack 1.0.36" in warned[0], "an old add-on: nothing is tagged and the log says what is needed (once)")
n = len(plugin.server.lines)
life.refresh(time.time() + 2)
ok(len(plugin.server.lines) == n, "...and it does not ask again straight away")
life.refresh(time.time() + 70)
ok(len(plugin.server.lines) > n and len(warned) == 1, "...but tries again after a minute, without more warnings")

# the owner's commands and buttons
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
dum = pet(pets, dim, DUMPLING, "Fluff", 6.0, 6.0)
pids = {p["name"]: p["id"] for p in pets.named("1")}
pets.command(owner, ["stay", "Pebble"])
ok(owner.said("Pebble has no home yet"), "/pet stay needs a home first")
pets.command(owner, ["settle", "Pebble"])
ok(life.stays_home(life.fam_of(pids["Pebble"])), "/pet settle: a pet whose home you chose lives there")
ok(owner.said("stay there when you walk away"), "...and the owner is told")
pets.command(owner, ["follow", "Pebble"])
ok(not life.stays_home(life.fam_of(pids["Pebble"])) and owner.said("Pebble follows you now"), "/pet follow makes it follow again")
pets.command(owner, ["stay", "Pebble"])
ok(life.stays_home(life.fam_of(pids["Pebble"])) and owner.said("Pebble lives at home now"), "/pet stay makes it live at its home")
pets.command(owner, ["follow", "all"])
ok(not life.stays_home(life.fam_of(pids["Pebble"])), "/pet follow all")
form = None
owner.forms.clear()
pets.page(owner, pids["Pebble"])
labels = [plain(b[0]) for b in owner.forms[-1].buttons]
ok(any("Let Pebble live at home" in l for l in labels) and not any("follow me" in l.lower() for l in labels), "its page offers 'live at home' while it follows")
pets.set_stay(owner, [{"id": pids["Pebble"], "name": "Pebble"}], True)
owner.forms.clear(); pets.page(owner, pids["Pebble"])
labels = [plain(b[0]) for b in owner.forms[-1].buttons]
ok(any("Let Pebble follow me" in l for l in labels) and "it stays there when you walk away" in plain(owner.forms[-1].content), "...and 'follow me' once it lives at home")
# calling it makes it follow; sending it home makes it live there again
owner.sent.clear()
pets.called.clear()
pets.bring(owner, [p for p in pets.named("1") if p["name"] == "Pebble"])
ok(not life.stays_home(life.fam_of(pids["Pebble"])) and owner.said("Pebble follows you now"), "calling a pet to you makes it follow you until it is sent home")
pets.called.clear()
pets.send_home(owner, [p for p in pets.named("1") if p["name"] == "Pebble"][0])
ok(life.stays_home(life.fam_of(pids["Pebble"])) and owner.said("It stays there now"), "sending it home makes it live there again")

# ---------- the whole room: far water, around a wall, back home ----------
def room():
    pets, life, plugin, dim, owner = make()
    dim.fill(-5, 63, -5, 60, 63, 30, "minecraft:stone")
    peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
    pid = pets.named("1")[0]["id"]
    life.set_home(pid, "Overworld", 5, 64, 5, manual=True)
    return pets, life, plugin, dim, owner, peng, pid
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(22, 63, 3, 25, 63, 7, "minecraft:water")               # a pond 17+ blocks away: far beyond the 6-block look
e = watch(life)["Pebble"]; e.next_play = 0
ok(not life.toys(e), "(control) nothing to play with close by")
f0 = life.fun_of(e.fun_key)
with force("water"): started = life.consider(e, time.time())
ok(started, "a pet that lives at home finds the pond across its room")
plugin.server.run_all()
ok(peng.location.x > 19 and life.fun_of(e.fun_key) > f0 + 5, "...walks all the way to it and plays")
# the same pet, following its owner, doesn't wander off across the room
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(22, 63, 3, 25, 63, 7, "minecraft:water")
life.set_stays(pid, False)
e = watch(life)["Pebble"]; e.next_play = 0
with force("water"): started = life.consider(e, time.time())
ok(not started, "a pet that follows its owner only plays with what is close")
# snow and ice far away, fish in a far pond
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(20, 63, 3, 24, 63, 6, "minecraft:snow")
e = watch(life)["Pebble"]; e.next_play = 0
with force("snow"): started = life.consider(e, time.time())
plugin.server.run_all()
ok(started and peng.location.x > 17, "penguins walk across the room to play in the snow")
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(22, 63, 3, 25, 63, 7, "minecraft:water")
cod = Actor("minecraft:cod", dim, 23.5, 63.5, 5.5)
e = watch(life)["Pebble"]; e.next_play = 0
ok("fish" in life.far_toys(e, time.time()), "a fish in a far pond is seen across the room")
with force("fish"): started = life.consider(e, time.time())
plugin.server.run_all()
ok(started and peng.location.x > 18, "...and chased there")
# a wall with a gap: it walks around
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(22, 63, 3, 25, 63, 7, "minecraft:water")
dim.fill(12, 64, -5, 12, 66, 14, "minecraft:glass")              # a wall from the south edge to z = 14; the gap is beyond it
e = watch(life)["Pebble"]; e.next_play = 0
with force("water"): started = life.consider(e, time.time())
plugin.server.run_all()
ok(started and peng.location.x > 19, "a wall with a gap in the way: it walks around it")
# a wall with no gap: it does not even try
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(22, 63, 3, 25, 63, 7, "minecraft:water")
dim.fill(12, 64, -5, 12, 66, 30, "minecraft:glass")
e = watch(life)["Pebble"]; e.next_play = 0
with force("water"): started = life.consider(e, time.time())
ok(not started and not peng.moves, "a closed-off pond is not worth the walk")
reads = []
orig_get = dim.get_block_at
dim.get_block_at = lambda x, y, z: (reads.append(1), orig_get(x, y, z))[1]
e.next_play = 0
with force("water"): again = life.consider(e, time.time())
ok(not again and len(reads) < 1500, f"...and it does not search for a way again for a while ({len(reads)} block reads)")
dim.get_block_at = orig_get
# it drifted too far from its home: it walks back (or goes back when it is shut out)
pets, life, plugin, dim, owner, peng, pid = room()
peng.location = Loc(dim, 40.0, 64.0, 5.0)
e = watch(life)["Pebble"]; e.next_play = 0
ok(life.consider(e, time.time()), "a pet that lives at home and has drifted far away starts back")
plugin.server.run_all()
ok(math_hyp(peng.location.x - 5.0, peng.location.z - 5.0) < 6, "...and gets home")
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(20, 64, -5, 20, 66, 30, "minecraft:glass")
peng.location = Loc(dim, 40.0, 64.0, 5.0)
e = watch(life)["Pebble"]; e.next_play = 0
life.consider(e, time.time())
plugin.server.run_all()
ok(abs(peng.location.x - 5.0) < 1 and owner.said("went back home"), "shut out by a wall, it still goes home (and says so)")
pets, life, plugin, dim, owner, peng, pid = room()
life.set_stays(pid, False)
peng.location = Loc(dim, 40.0, 64.0, 5.0)
e = watch(life)["Pebble"]; e.next_play = 0
life.consider(e, time.time())
plugin.server.run_all()
ok(peng.location.x >= 40, "a pet that follows its owner is not sent home")
# the room counts: standing at the far end of a good room is still a good home
pets, life, plugin, dim, owner, peng, pid = room()
dim.fill(2, 63, 2, 8, 63, 8, "minecraft:water"); dim.fill(0, 63, 0, 1, 63, 9, "minecraft:ice"); dim.fill(-1, 64, 2, 1, 64, 4, "minecraft:snow")
cod = Actor("minecraft:cod", dim, 4.5, 63.5, 4.5)
peng.location = Loc(dim, 24.0, 64.0, 5.0)                       # at the bare far end of its room
e = watch(life)["Pebble"]
life.look(e, time.time())
ok(life.fam_of(pid)["comfort"] >= 55, f"a pet at the bare end of its room still counts the room it lives in ({life.fam_of(pid)['comfort']})")

# ---------- the add-on has what the plugin asks for ----------
import json, os
bp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "behavior-pack", "src")
for name in ("penguin", "dumpling", "blub"):
    ent = json.load(open(os.path.join(bp, "entities", name + ".json")))["minecraft:entity"]
    g, ev = ent["component_groups"], ent["events"]
    ok("minecraft:behavior.follow_owner" in g["galaxysmp:tame"] and "minecraft:behavior.follow_owner" not in g["galaxysmp:tame_home"],
       f"{name}: following the owner is in the tame group and not in the stay-at-home group")
    ok({k: v for k, v in g["galaxysmp:tame"].items() if k != "minecraft:behavior.follow_owner"} == g["galaxysmp:tame_home"],
       f"{name}: a pet that stays at home is otherwise exactly like a tame pet (sit, heal, breed...)")
    ok(ev["galaxysmp:stay_home"] == {"remove": {"component_groups": ["galaxysmp:tame"]}, "add": {"component_groups": ["galaxysmp:tame_home"]}}
       and ev["galaxysmp:follow_me"] == {"remove": {"component_groups": ["galaxysmp:tame_home"]}, "add": {"component_groups": ["galaxysmp:tame"]}},
       f"{name}: stay_home and follow_me swap the two groups")
manifest = json.load(open(os.path.join(bp, "manifest.json")))
ok(manifest["header"]["version"] >= [1, 0, 36] and manifest["header"]["version"] == manifest["modules"][0]["version"], "the behavior pack is at least 1.0.36 (the plugin's log message names it)")

# ---------- hello, tricks and moods (2.107) ----------
def near_owner(a, o, reach=3.0):
    return math_hyp(a.location.x - o.location.x, a.location.z - o.location.z) <= reach

# a pet that lives at home runs over when the owner comes back
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
life.set_home(pid, "Overworld", 5, 64, 5, manual=True)
owner.location = Loc(dim, 18.0, 64.0, 5.0)
e = watch(life)["Pebble"]
ok(e.greet_due, "the owner comes back to a pet that lives at home: it is going to say hello")
fun0 = life.fun_of(e.fun_key)
ok(life.consider(e, time.time()), "...and it starts at once, not after the next rest")
plugin.server.run_all()
ok(near_owner(peng, owner, 3.0), "it runs all the way over to its owner")
ok(owner.said("Pebble ran over to say hello") and plugin.server.said("heart_particle"), "the owner is told and hearts show")
ok(life.fun_of(e.fun_key) > fun0 + 8, "saying hello is fun")
t0 = time.time()
for k in range(1, 8):
    life.refresh(t0 + k * 100.0)              # the owner stays for ten minutes, looked at every hundred seconds
    ok(not e.greet_due, "it does not run over again while the owner stays") if k in (1, 7) else None
e.owner_near = time.time() - 300.0                         # the owner was away for five minutes
life.greeted[e.fun_key] = time.time() - 100.0
life.refresh(time.time())
ok(not e.greet_due, "a pet that said hello a moment ago waits (the cooldown)")
life.greeted[e.fun_key] = time.time() - 500.0
e.owner_near = time.time() - 300.0
peng.location = Loc(dim, 5.0, 64.0, 5.0)                    # back at home, the owner is still across the room
life.refresh(time.time())
ok(e.greet_due, "after a real absence it says hello again")

pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
life.set_home(pid, "Overworld", 5, 64, 5, manual=True)
e = watch(life)["Pebble"]
ok(not e.greet_due, "an owner already standing next to the pet needs no run over")

# a pet that follows its owner has nothing to greet, and the owner far away is no reason to run
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
owner.location = Loc(dim, 18.0, 64.0, 5.0)
e = watch(life)["Pebble"]
ok(not e.greet_due, "a pet that follows its owner does not make a fuss about it")
pid = pets.named("1")[0]["id"]
life.set_home(pid, "Overworld", 5, 64, 5, manual=True)
owner.location = Loc(dim, 40.0, 64.0, 5.0)
e = watch(life)["Pebble"]
ok(not e.greet_due, "an owner that is far away does not call it over")

# play with a pet
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
owner.location = Loc(dim, 14.0, 64.0, 5.0)
e = watch(life)["Pebble"]
fun0 = life.fun_of(e.fun_key)
ok(life.play_with(owner, pid) == ("ok", 0), "play with a pet: it says yes")
plugin.server.run_all()
ok(near_owner(peng, owner, 2.8), "it trots over to its owner")
spins = {round(m.yaw) for m in [peng.location] if hasattr(m, "yaw")}
ok(len(peng.moves) >= 8, "and spins on the spot")
ok(plugin.server.said("snowball_poof_particle") and plugin.server.said("heart_particle"), "penguins show off with snow and hearts")
ok(life.fun_of(e.fun_key) >= fun0 + 12, "the trick fills the Fun meter")
ok(owner.said("Pebble did a trick for you"), "the owner is told")
code, secs = life.play_with(owner, pid)
ok(code == "rest" and 0 < secs <= int(L.TRICK_COOLDOWN) + 1, "it needs a short rest before the next trick")
e.trick_at = 0.0
e.busy = True
ok(life.play_with(owner, pid)[0] == "busy", "a busy pet is left alone")
e.busy = False
peng.sitting = True
ok(life.play_with(owner, pid)[0] == "sitting", "a sitting pet has to be let up first")
peng.sitting = False
owner.location = Loc(dim, 38.0, 64.0, 5.0)
ok(life.play_with(owner, pid)[0] == "far", "a pet that is too far away is not asked")
ok(life.play_with(owner, "no-such-pet")[0] == "far", "a pet that is not around is too far too")

# the command and the button
pets, life, plugin, dim, owner = make()
peng = pet(pets, dim, PENGUIN, "Pebble", 5.0, 5.0)
owner.location = Loc(dim, 12.0, 64.0, 5.0)
watch(life)
pets.command(owner, ["play", "Pebble"])
ok(owner.said("Pebble trots over to play"), "/pet play Pebble starts the trick")
plugin.server.run_all()
owner.sent.clear()
pets.command(owner, ["play"])
ok(owner.said("Pebble needs a short rest"), "/pet play with one pet needs no name")
dump = pet(pets, dim, DUMPLING, "Momo", 7.0, 5.0)
owner.sent.clear()
pets.command(owner, ["play"])
ok(owner.said("/pet play <name>"), "with two pets /pet play asks which one")
pid = pets.named("1")[0]["id"]
pets.page(owner, pid)
ok(any("Play with" in plain(b[0]) for b in owner.forms[-1].buttons), "a pet's page has a Play button")

# moods you can see
pets, life, plugin, dim, owner = make()
bub = pet(pets, dim, BLUB, "Bubbles", 5.0, 5.0)
e = watch(life)["Bubbles"]
life.fun["Bubbles" and e.fun_key] = 90.0
e.next_mood = 0.0
n = len(plugin.server.lines)
life.show_moods(time.time())
ok(any("heart_particle" in l for l in plugin.server.lines[n:]) and e.next_mood > time.time() + 20, "an overjoyed pet shows hearts, then waits a while")
life.fun[e.fun_key] = 60.0
e.next_mood = 0.0
n = len(plugin.server.lines)
old = L.random.random
L.random.random = lambda: 0.1
life.show_moods(time.time())
L.random.random = old
ok(any("villager_happy" in l for l in plugin.server.lines[n:]), "a happy pet sparkles")
life.fun[e.fun_key] = 20.0
e.next_mood = 0.0
n = len(plugin.server.lines)
life.show_moods(time.time())
ok(not any("particle" in l for l in plugin.server.lines[n:]), "a bored pet shows nothing")
e.busy, e.next_mood = True, 0.0
life.fun[e.fun_key] = 95.0
n = len(plugin.server.lines)
life.show_moods(time.time())
ok(len(plugin.server.lines) == n, "a pet in the middle of a game is left alone")

# ---------- knowing its place (2.108) ----------
# the owner's layout: the penguins' icy side on the left, water in the middle, the blubs' grove on the right
def layout():
    pets, life, plugin, dim, owner = make()
    dim.fill(-5, 63, -5, 60, 63, 30, "minecraft:stone")
    dim.fill(2, 63, 2, 8, 63, 8, "minecraft:water"); dim.fill(0, 63, 0, 1, 63, 9, "minecraft:ice"); dim.fill(-1, 64, 2, 1, 64, 4, "minecraft:snow")
    Actor("minecraft:cod", dim, 4.5, 63.5, 4.5)
    dim.fill(13, 63, 0, 19, 63, 10, "minecraft:water")                              # the water in the middle
    dim.fill(21, 63, 0, 32, 63, 10, "minecraft:moss_block")                         # the grove: moss, trunks and leaves
    for tx in (24, 27, 30):
        for tz in (2, 5, 8):
            dim.fill(tx - 1, 66, tz - 1, tx + 1, 68, tz + 1, "minecraft:oak_leaves")
            dim.fill(tx, 64, tz, tx, 67, tz, "minecraft:oak_log")
    return pets, life, plugin, dim, owner

def lives(pets, life, dim, kind, name, x, home_x):
    a = pet(pets, dim, kind, name, float(home_x), 5.0)
    pid = pets.named("1")[0]["id"] if name == "Pebble" else next(p["id"] for p in pets.named("1") if p["name"] == name)
    life.set_home(pid, "Overworld", home_x, 64, 5, manual=True)
    e = watch(life)[name]
    life.look(e, time.time())                                                        # it looks around where it lives
    a.location = Loc(dim, float(x), 64.0, 5.0)
    return a, pid, e

# a penguin that wandered into the blubs' grove notices, and walks back to its own side
pets, life, plugin, dim, owner = layout()
peng, pid, e = lives(pets, life, dim, PENGUIN, "Pebble", 28, 5)
ok(len(e.places) >= 1 and e.place >= L.COZY_AT, f"at home on the icy side a penguin remembers it as its kind of place ({e.place})")
life.look(e, time.time())
ok(e.lost and e.place < L.MISPLACED_AT, f"in the blubs' grove the place is clearly not a penguin's (it suits it {e.place}, a blub much better)")
e.next_play = 0
ok(life.consider(e, time.time()), "it decides to walk back")
plugin.server.run_all()
ok(peng.location.x < 14, f"...and ends up on its own side (x = {peng.location.x:.1f})")
ok(owner.said("went back to its icy shore"), "...and says where it went back to")
ok(not owner.said("isn't very comfortable"), "(and does not just complain)")
e.next_play = 0
peng.location = Loc(dim, 28.0, 64.0, 5.0)
life.look(e, time.time())
scripts = []
real_start = life.start
life.start = lambda ee, script: (scripts.append(script.__name__), real_start(ee, script))[1]
life.consider(e, time.time())
plugin.server.run_all()
ok("back_to_habitat" not in scripts, f"it does not go back and forth: a short rest before it walks back again ({scripts})")

# a blub on the ice does the same, towards the grove
pets, life, plugin, dim, owner = layout()
blub, pid, e = lives(pets, life, dim, BLUB, "Bubbles", 6, 27)
life.look(e, time.time())
ok(e.lost and e.place < L.MISPLACED_AT, f"a blub on the icy side is in the wrong sort of place ({e.place})")
e.next_play = 0
ok(life.consider(e, time.time()), "a blub in the penguins' pond area starts back")
plugin.server.run_all()
ok(blub.location.x > 17, f"...to the grove (x = {blub.location.x:.1f})")
ok(owner.said("went back to its glowing grove"), "...and says so")

# downstairs, just trees: fine for a blub, wrong for a penguin
pets, life, plugin, dim, owner = layout()
blub, pid, e = lives(pets, life, dim, BLUB, "Bubbles", 27, 27)
life.look(e, time.time())
ok(not e.lost and e.place >= L.COZY_AT, f"a blub in a grove of trees is where it belongs ({e.place})")
e.next_play = 0
ok(not life.consider(e, time.time()) or not blub.moves, "...and it stays")

# a pet that follows its owner is not sent anywhere, but the old advice is still given
pets, life, plugin, dim, owner = layout()
peng, pid, e = lives(pets, life, dim, PENGUIN, "Pebble", 31, 5)
life.set_stays(pid, False)
life.look(e, time.time())
e.next_play = 0
life.consider(e, time.time())
plugin.server.run_all()
ok(peng.location.x >= 27, "a pet that follows its owner stays with its owner (it is not pulled back)")
ok(owner.said("isn't very comfortable here"), "...and the owner still hears the advice")

# it has nowhere to go back to: it just says so
pets, life, plugin, dim, owner = layout()
peng = pet(pets, dim, PENGUIN, "Pebble", 28.0, 5.0)
pid = pets.named("1")[0]["id"]
e = watch(life)["Pebble"]
life.look(e, time.time())
ok(not life.has_a_place(e) and e.lost, "(control) a brand new pet in the grove knows no place yet")
ok(owner.said("isn't very comfortable here"), "with no home and no cozy spot to go to, the pet only complains")

# it does not set out for trees in the wrong sort of place
pets, life, plugin, dim, owner = layout()
peng, pid, e = lives(pets, life, dim, PENGUIN, "Pebble", 5, 5)
only = lambda life, name: setattr(life, "far_toys", (lambda orig: lambda e, now: {k: v for k, v in orig(e, now).items() if k == name})(life.far_toys))
only(life, "trees"); life.toys = lambda e: {}
ok("trees" in L.PetLife.far_toys(life, e, time.time()), "(control) the penguin does see the trees across its room")
e.next_play = 0
with force("trees"): started = life.consider(e, time.time())
ok(not started and not peng.moves, "a penguin does not walk across to the blubs' trees")
# ...but a blub does
pets, life, plugin, dim, owner = layout()
blub, pid, e = lives(pets, life, dim, BLUB, "Bubbles", 12, 12)
only(life, "trees"); life.toys = lambda e: {}
e.next_play, e.greet_due = 0, False
with force("trees"): started = life.consider(e, time.time())
plugin.server.run_all()
ok(started and blub.location.x > 20, f"a blub walks to the trees (x = {blub.location.x:.1f})")
# ...and the penguin still goes for the water on its own side
pets, life, plugin, dim, owner = layout()
peng, pid, e = lives(pets, life, dim, PENGUIN, "Pebble", 10, 10)
only(life, "water"); life.toys = lambda e: {}
e.next_play = 0
with force("water"): started = life.consider(e, time.time())
plugin.server.run_all()
ok(started, "a penguin still plays in the water")

# it remembers only a few places, and a bare floor is not 'the wrong place'
pets, life, plugin, dim, owner = layout()
peng, pid, e = lives(pets, life, dim, PENGUIN, "Pebble", 5, 5)
for i in range(12):
    life.know_place(e, "Overworld", Loc(dim, 3.0 + i * 9, 64.0, 5.0), time.time(), 80, False)
ok(len(e.places) <= L.COZY_KEEP, f"a pet remembers at most {L.COZY_KEEP} places ({len(e.places)})")
peng.location = Loc(dim, 40.0, 64.0, 25.0)                                          # a bare floor far from anything
life.look(e, time.time())
ok(not e.lost, f"a bare stretch of floor is bare, not 'somebody else's place' ({e.place})")

# ---------- levels (petlevels.py) ----------
from endstone_galaxylink import petlevels as LV
ok(LV.level_of(0) == (1, 0.0, 20) and LV.level_of(20)[0] == 2 and LV.level_of(49)[:2] == (2, 29.0), "XP turns into levels")
ok(LV.level_of(10 ** 6) == (LV.MAX_LEVEL, 0.0, 0) and LV.level_of(LV.total_for(20))[0] == 20 and LV.level_of(LV.total_for(20) - 1)[0] == 19, "level 20 is the top")
ok(1500 <= LV.total_for(20) <= 2500, f"level 20 takes about 30 hours together ({LV.total_for(20)} XP)")
ok(LV.effects(1) == [] and len(LV.effects(5)) == 1 and any("health_boost" in x and " 0 " in x for x in LV.effects(10))
   and any("health_boost" in x and " 1 " in x for x in LV.effects(20)) and any("resistance" in x for x in LV.effects(15)), "perks grow with the level")
pets, life, plugin, dim, owner = make()
bub = pet(pets, dim, BLUB, "Bubbles", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
e = watch(life)["Bubbles"]
e.aged = time.time() - 60
life.refresh(time.time())
ok(abs(life.xp_of(pid) - 5 / 60) < 0.01, f"time near the owner gives XP ({life.xp_of(pid):.3f})")
plugin.afk = types.SimpleNamespace(is_afk=lambda p: True)
e.aged = time.time() - 60
life.refresh(time.time())
ok(abs(life.xp_of(pid) - 5 / 60) < 0.01, "AFK time doesn't count")
plugin.afk = types.SimpleNamespace(is_afk=lambda p: False)
life.add_xp(e, 25)
ok(life.level(pid) == 2 and owner.said("Level up!"), "a pet that levels up tells its owner")
life.finish(e, "trick"); life.finish(e, "trick")
ok(abs(life.xp_of(pid) - (5 / 60 + 25 + LV.XP_TRICK)) < 0.01, "tricks give XP only once every few minutes")
life.flush()
ok(abs(L.PetLife(pets).xp_of(pid) - life.xp_of(pid)) < 0.01, "XP is saved and comes back")
ok(pets.of("1")[0]["level"] == 2, "the level goes to the website with the pet list")
life.xp[pid] = LV.total_for(10)
ok(life.loss_factor(e) == 0.75 and life.status(pid)["pet_level"] == 10, "a Lv 10 pet gets bored more slowly")
life.perked = 0; life.tick()
ok(any("health_boost" in c for c in plugin.server.lines), "perks are given out")

# ---------- pet care (petcare.py) ----------
from endstone_galaxylink import petcare as PC
class Stack:
    def __init__(s, item, n): s.type, s.amount = types.SimpleNamespace(id=item), n
def holding(player, item, n=1):
    player.inventory = types.SimpleNamespace(item_in_main_hand=Stack(item, n) if item else None)
    player.is_sneaking, player.is_op = False, False
    player.send_popup = lambda m: player.sent.append(plain(m))
pets, life, plugin, dim, owner = make()
bub = pet(pets, dim, BLUB, "Bubbles", 5.0, 5.0)
pid = pets.named("1")[0]["id"]
e = watch(life)["Bubbles"]
ok(life.fed_of(pid) == PC.FED_START and life.clean_of(pid) == PC.CLEAN_START, "a new pet starts fairly fed and clean")
e.aged = time.time() - 60
life.refresh(time.time())
ok(abs(life.fed_of(pid) - (PC.FED_START - PC.FED_LOSS * 5 / 60)) < 0.01 and life.clean_of(pid) < PC.CLEAN_START, "pets slowly get hungry and grubby while you're with them")
life.fed[pid] = 20.0
f0 = life.loss_factor(e)
life.fed[pid] = 90.0
ok(f0 > life.loss_factor(e), "a hungry pet gets bored faster")
life.fed[pid] = 20.0
holding(owner, PC.FOOD, 3)
ok(pets.on_owner_tap(owner, bub, BLUB) and abs(life.fed_of(pid) - 65.0) < 0.01 and owner.inventory.item_in_main_hand.amount == 2,
   "tapping your pet with Pet Food feeds it and uses one up")
life.fed[pid] = 99.0; pets.care.last.clear()
pets.on_owner_tap(owner, bub, BLUB)
ok(owner.inventory.item_in_main_hand.amount == 2 and owner.said("is full"), "a full pet doesn't eat")
life.clean[pid] = 10.0; pets.care.last.clear()
holding(owner, PC.SHAMPOO, 1)
ok(pets.on_owner_tap(owner, bub, BLUB) and owner.inventory.item_in_main_hand is None, "Pet Shampoo is used up for a bath")
plugin.server.run_all()
ok(life.clean_of(pid) == 100.0 and plugin.server.said("bubble"), "after the bath the pet is clean (with bubbles)")
pets.care.last.clear()
holding(owner, PC.BALL, 1)
fun0 = life.fun_of(pid)
ok(pets.on_owner_tap(owner, bub, BLUB) and owner.inventory.item_in_main_hand is not None, "a Toy Ball is thrown (and never used up)")
plugin.server.run_all()
ok(life.fun_of(pid) > fun0 and owner.said("brought the ball back"), f"the pet fetches the ball and has fun ({fun0:.0f} -> {life.fun_of(pid):.0f})")
pets.care.last.clear()
pets.on_owner_tap(owner, bub, BLUB)
ok(owner.said("catching its breath"), "fetch has a short rest")
holding(owner, None)
ok(not pets.on_owner_tap(owner, bub, BLUB), "an empty hand still does what it did before")
# the Food Bowl: a hungry pet walks over and eats
serv = {}
pets.care.servings = lambda b: serv.get((b.x, b.y, b.z), 0) if b is not None else 0
pets.care.set_servings = lambda b, n: serv.__setitem__((b.x, b.y, b.z), n)
_gb = dim.get_block_at
dim.get_block_at = lambda x, y, z: types.SimpleNamespace(type=dim.blocks.get((x, y, z), "minecraft:air"), x=x, y=y, z=z, dimension=dim)
dim.blocks[(12, 64, 5)] = PC.BOWL
pets.care.remember("Overworld", 12, 64, 5, PC.BOWL)
serv[(12, 64, 5)] = 2
life.fed[pid] = 30.0
e.busy, e.next_play = False, 0
ok(life.consider(e, time.time()), "a hungry pet near a filled bowl goes to eat")
plugin.server.run_all()
ok(serv[(12, 64, 5)] == 1 and life.fed_of(pid) >= 74 and abs(bub.location.x - 12.5) < 2, f"it eats one serving (fed {life.fed_of(pid):.0f}, x {bub.location.x:.1f})")
life.fed[pid] = 90.0
e.busy, e.next_play = False, 0
plugin.server.level.time = 15000
dim.blocks[(5, 64, 9)] = PC.BED
pets.care.remember("Overworld", 5, 64, 9, PC.BED)
life.consider(e, time.time())
for _ in range(60):
    if e.napping: break
    plugin.server.run_tasks()
ok(e.napping, "at night a pet curls up in a Pet Bed near it")
f1 = life.fed_of(pid); e.aged = time.time() - 60; life.refresh(time.time())
ok(life.fed_of(pid) == f1, "a sleeping pet doesn't get hungry")
ok(life.play_with(owner, pid)[0] == "waking" and not e.napping, "playing with a sleeping pet wakes it up")
plugin.server.run_all()
plugin.server.level.time = 3000
e.busy, e.next_play = False, 0
with force("friend"): life.consider(e, time.time())
ok(not e.napping, "in the day it doesn't go to bed")
life.flush()
l2 = L.PetLife(pets)
ok(abs(l2.fed_of(pid) - life.fed_of(pid)) < 0.1 and abs(l2.clean_of(pid) - life.clean_of(pid)) < 0.1, "Fed and Clean are saved and come back")
ok(set(pets.care.spots.values()) == {PC.BOWL, PC.BED} and len(PC.PetCare(pets).spots) == 2, "beds and bowls are remembered")
dim.blocks.pop((12, 64, 5))
ok(pets.care.check(dim, (12, 64, 5), PC.BOWL) is None and len(pets.care.spots) == 1, "a bowl that is gone is forgotten")
st = life.status(pid)
pets.page(owner, pid)
ok("Fed" in plain(owner.forms[-1].content) and "Clean" in plain(owner.forms[-1].content), "a pet's page shows Fed and Clean")
dim.get_block_at = _gb

# ---------- the pacing from Pets.tick never raises ----------
pets, life, plugin, dim, owner = make()
pet(pets, dim, BLUB, "Bubbles", 5.0, 5.0)
pets.tick(); pets.tick()
ok(True, "Pets.tick runs the pet life without trouble")

print(f"\n{fails} failed" if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
