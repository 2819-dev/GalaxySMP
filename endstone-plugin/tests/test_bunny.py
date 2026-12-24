"""The Bunny, the fourth kind of pet: its habitat (Clover burrow), taming with a carrot, play, scares, the add-on file, wild bunnies in the
Sift, and a check that the three older kinds did not change. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_bunny.py"""
import json
import math
import os
import random
import re
import sqlite3
import time
import types

import endstone.form
import endstone.level

from endstone_galaxylink import pets as P
from endstone_galaxylink import petlife as L
from endstone_galaxylink import habitat as H
from endstone_galaxylink import sift as S
from endstone_galaxylink import penguins as PG
from endstone_galaxylink.penguins import Penguins, OWNER_TAG, NAME_TAG, PENGUIN, DUMPLING, BLUB, BUNNY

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

class Modal:                         # the real one only accepts real players
    def __init__(s, title="", controls=None, submit_button="", on_submit=None, **k):
        s.title, s.controls, s.on_submit = title, controls or [], on_submit
endstone.level.Location = Loc
endstone.form.ActionForm = Form
endstone.form.ModalForm = Modal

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
    def __init__(s, name, xuid, dim, x=5.0, z=5.0, op=False, holding=None):
        s.name, s.xuid, s.unique_id, s.dimension, s.is_valid, s.is_op = name, str(xuid), f"u{xuid}", dim, True, op
        s.location, s.sent, s.forms = Loc(dim, x, 64.0, z), [], []
        stack = types.SimpleNamespace(type=types.SimpleNamespace(id=holding)) if holding else None
        s.inventory = types.SimpleNamespace(item_in_main_hand=stack)
    def send_message(s, m): s.sent.append(plain(m))
    def send_form(s, f): s.forms.append(f)
    def said(s, text): return any(text in m for m in s.sent)
class Server:
    def __init__(s, dims):
        s.level = types.SimpleNamespace(dimensions=dims, get_dimension=lambda n: next((d for d in dims if d.name == n), None))
        s.command_sender, s.lines, s.tasks, s.online_players, s.accept = object(), [], [], [], True
        s.get_player = lambda uid: next((p for p in s.online_players if p.unique_id == uid), None)
        s.scheduler = types.SimpleNamespace(run_task=lambda plugin, fn, delay=0, period=0: s.tasks.append((delay, fn)))
    def run_tasks(s):
        todo, s.tasks = s.tasks, []
        for _, fn in todo:
            fn()
    def dispatch_command(s, sender, line):
        s.lines.append(line)
        m = re.match(r"tag @e\[tag=gsmp_pc,has_property=\{galaxysmp:sitting=false\}\] add gsmp_pa", line)
        if m:                                           # the game's own answer: pets that are not sitting get the second tag
            for dim in s.level.dimensions:
                for a in dim.actors:
                    if L.ASK_TAG in a.tags and not a.sitting:
                        a.tags.add(L.OK_TAG)
        return s.accept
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
        economy=types.SimpleNamespace(db=sqlite3.connect(":memory:"), get_config=lambda k: True), server=server, _voice=None,
        logger=types.SimpleNamespace(warning=lambda m: print("WARN", m)),
        penguins=types.SimpleNamespace(spawns=lambda: areas, inside=Penguins.inside, hearts=lambda a: hearts.append(a)),
        teleports=types.SimpleNamespace(in_minigame=lambda p: False))
    pets = P.Pets(plugin)
    plugin.pets = pets
    owner = Player("Alice", 1, dim)
    server.online_players = [owner]
    return pets, pets.life, plugin, dim, owner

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

def watch(life):
    life.refresh(time.time())
    return {e.actor.name_tag or e.actor.id: e for e in life.roster.values()}

def tap(form, text, who):
    for label, fn in form.buttons:
        if text.lower() in plain(label).lower():
            return fn(who)
    raise AssertionError(f"no button {text!r} in {[plain(b[0]) for b in form.buttons]}")
def has(form, text): return any(text.lower() in plain(b[0]).lower() for b in form.buttons)

def sense_of(dim, x=0, y=64, z=0):
    return H.sense(lambda a, b, c: str(dim.get_block_at(a, b, c).type), x, y, z)

# ---------- scenes ----------
def meadow():
    """Short grass and clover: a grass block floor with short grass on the even spots (the spots a pet looks at)."""
    w = World()
    w.fill(-12, 63, -12, 12, 63, 12, "minecraft:grass_block")
    for x in range(-8, 9, 2):
        for z in range(-8, 9, 2):
            w.blocks[(x, 64, z)] = "minecraft:short_grass"
    return w

def dandelions(w, spots=((2, 2), (-2, 4), (4, -4)), kind="minecraft:dandelion"):
    for x, z in spots:
        w.blocks[(x, 64, z)] = kind
    return w

def veggies(w, spots=((6, 2), (6, 4))):
    for x, z in spots:
        w.blocks[(x, 63, z)] = "minecraft:farmland"
        w.blocks[(x, 64, z)] = "minecraft:carrots"
    return w

def hay_nook(w):
    """A little lean-to: a wall of hay at x = 1 and a hay roof two blocks over the ground."""
    w.fill(1, 64, -8, 1, 65, -4, "minecraft:hay_block")
    w.fill(2, 66, -8, 6, 66, -4, "minecraft:hay_block")
    return w

def cozy():
    return hay_nook(veggies(dandelions(meadow())))

def stone():
    w = World()
    w.fill(-12, 63, -12, 12, 63, 12, "minecraft:stone")
    return w

def comfort(w, kind=BUNNY, fish=0, friends=0, hostile=False):
    return H.score(kind, sense_of(w), fish, friends, hostile)[0]

# =====================================================================================================================
# 1. Every place that lists the kinds knows the bunny
# =====================================================================================================================
ok(BUNNY == "galaxysmp:bunny" and PG.BUNNY == BUNNY, "the bunny is galaxysmp:bunny")
ok(P.OWNABLE[BUNNY] == ("Bunny", ("minecraft:carrot", "minecraft:golden_carrot")), "a bunny is tamed with a carrot or a golden carrot")
ok(BUNNY in PG.PETS and {PENGUIN, DUMPLING, BLUB} <= PG.PETS, "bunnies wait outside spawn like the other pets")
ok(P.KIND_TYPE["bunny"] == BUNNY and "bunny" in P.KIND_ICON, "the pet list knows the bunny and its icon")
ok(set(P.KIND_TYPE) == {"penguin", "dumpling", "blub", "bunny"}, "exactly four kinds of pets")
for kind, (what, food) in P.OWNABLE.items():
    key = what.lower()
    ok(P.KIND_TYPE.get(key) == kind and key in P.KIND_ICON, f"{what}: the pet list has its kind and icon")
    ok(H.habitat_of(kind) is not None and kind in H.BUILD, f"{what}: it has a habitat and a building tip")
    ok(kind in L.LIKES and kind in L.FLOURISH, f"{what}: it has things it likes to play with and a hop-flourish")
    wanted = set(H.HABITATS[kind]["wants"]) | {"room"} | set(H.HABITATS[kind].get("dislikes", {}))
    ok(all(f in H.LABELS and f in H.ADVICE for f in wanted if f in H.HABITATS[kind]["wants"] or f == "room"),
       f"{what}: every feature it wants has a label and a piece of advice")
    ok(P.Pets.example(what) != "Buddy", f"{what}: the name popup suggests a name")
    ok(os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "behavior-pack", "src", "entities", key + ".json")),
       f"{what}: the add-on has its entity file")
ok(P.Pets.example("Bunny") == "Clover", "the naming popup suggests Clover")
ok(P.plural("Bunny") == "bunnies" and P.plural("Dumpling") == "dumplings" and P.plural("Blub") == "blubs" and P.plural("Penguin") == "penguins",
   "plurals read right (bunnies, not bunnys)")
ok(any(k == BUNNY and name == "Clover burrow" for k, name, likes in H.guide()), "the habitat guide lists the Clover burrow")
guide = dict((k, likes) for k, _, likes in H.guide())[BUNNY]
ok({"grass", "flowers", "veggie patch", "cozy hideaway", "friends"} <= set(guide), f"...and what bunnies love ({', '.join(guide)})")
ok(S.BUNNY == BUNNY and BUNNY in S.PASSIVE["ground"], "wild bunnies are in the Sift's spawn table")

pets, life, plugin, dim, owner = make()
pets.command(owner, [])
ok(any("Penguin, Dumpling, Blub or Bunny" in t for t in getattr(owner.forms[-1], "labels", [])), "/pet with no pets names all four kinds")
owner.forms.clear()
a = pet(pets, dim, BUNNY, "Clover", 5.0, 5.0)
pets.command(owner, [])
menu = owner.forms[-1]
ok(has(menu, "Clover") and "Bunny" in plain(menu.buttons[0][0]), "/pet lists a bunny with its kind")
tap(menu, "Clover", owner)
pg = owner.forms[-1]
ok("Bunny" in plain(pg.content) and "Clover burrow" in plain(pg.content), "its page names its natural habitat")
life.fun[pets.named("1")[0]["id"]] = 5.0
pets.page(owner, pets.named("1")[0]["id"])
ok("Bunnies love short grass" in plain(owner.forms[-1].content) and "water, ice, trees, fish" not in plain(owner.forms[-1].content),
   "a bored bunny is told what bunnies like (not what penguins like)")
tap(owner.forms[-1], "Habitat", owner)
hp = owner.forms[-1]
ok("Clover burrow" in plain(hp.content) and "veggie patch" in plain(hp.content) and "cozy hideaway" in plain(hp.content), "the habitat page lists what it likes")
ok("doesn't like: lots of water" in plain(hp.content), "...and that it does not like lots of water")
ok("wolf or a fox" in plain(hp.content), "...and the building tip mentions wolves and foxes")
pets.command(owner, ["guide"])
ok("Bunny" in plain(owner.forms[-1].content) and "Clover burrow" in plain(owner.forms[-1].content), "/pet guide explains the bunny's habitat")
# (a penguin's habitat page does not mention dislikes)
pets2, life2, plugin2, dim2, owner2 = make()
pen = pet(pets2, dim2, PENGUIN, "Pebble", 5.0, 5.0)
pets2.habitat_page(owner2, pets2.named("1")[0]["id"])
ok("doesn't like" not in plain(owner2.forms[-1].content), "the other kinds' habitat pages are as before (no 'doesn't like' line)")

# =====================================================================================================================
# 2. The add-on file
# =====================================================================================================================
bp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "behavior-pack", "src", "entities")
bunny = json.load(open(os.path.join(bp, "bunny.json")))["minecraft:entity"]
dump = json.load(open(os.path.join(bp, "dumpling.json")))["minecraft:entity"]
g, ev, comp = bunny["component_groups"], bunny["events"], bunny["components"]
ok(bunny["description"]["identifier"] == "galaxysmp:bunny" and bunny["description"]["is_spawnable"] and bunny["description"]["is_summonable"],
   "bunny.json is galaxysmp:bunny, with a spawn egg")
ok(bunny["description"]["properties"] == dump["description"]["properties"], "it has the same sitting property as the dumpling")
ok(set(ev) == set(dump["events"]), "it has exactly the dumpling's events (sit, stand, stay_home, follow_me, stay_young, grow_now...)")
coats = sorted(k for k in g if re.fullmatch(r"galaxysmp:v\d+", k))
ok(coats == [f"galaxysmp:v{i}" for i in range(6)], "six coats: v0 to v5 (white, brown, grey, caramel, black, spotted)")
spawn_coats = [r["add"]["component_groups"][0] for r in ev["minecraft:entity_spawned"]["sequence"][0]["randomize"]]
ok(spawn_coats == coats and all(r["weight"] == 1 for r in ev["minecraft:entity_spawned"]["sequence"][0]["randomize"]), "a new bunny gets one of the six coats, evenly")
ok(set(g) - set(coats) == set(dump["component_groups"]) - {f"galaxysmp:v{i}" for i in range(8)},
   "the other groups are the dumpling's (wild, tame, tame_home, baby, adult, baby_forever)")
ok("minecraft:behavior.follow_owner" in g["galaxysmp:tame"] and "minecraft:behavior.follow_owner" not in g["galaxysmp:tame_home"],
   "following the owner is in the tame group and not in the stay-at-home group")
ok({k: v for k, v in g["galaxysmp:tame"].items() if k != "minecraft:behavior.follow_owner"} == g["galaxysmp:tame_home"],
   "a bunny that stays at home is otherwise exactly like a tame bunny (sit, heal, breed...)")
ok(ev["galaxysmp:stay_home"] == dump["events"]["galaxysmp:stay_home"] and ev["galaxysmp:follow_me"] == dump["events"]["galaxysmp:follow_me"],
   "stay_home and follow_me swap the two groups")
CARROTS = ["minecraft:carrot", "minecraft:golden_carrot"]
ok(g["galaxysmp:wild"]["minecraft:tameable"]["tame_items"] == CARROTS and g["galaxysmp:wild"]["minecraft:behavior.tempt"]["items"] == CARROTS,
   "a wild bunny is tamed and tempted with carrots")
ok(all(g[x]["minecraft:breedable"]["breed_items"] == CARROTS and g[x]["minecraft:breedable"]["breeds_with"]["mate_type"] == "galaxysmp:bunny"
       and g[x]["minecraft:breedable"]["breeds_with"]["baby_type"] == "galaxysmp:bunny" for x in ("galaxysmp:tame", "galaxysmp:tame_home")),
   "tame bunnies breed with carrots, and the baby is a bunny")
ok(g["galaxysmp:baby"]["minecraft:ageable"]["feed_items"] == CARROTS, "carrots speed up a baby's growing")
ok([i["item"] for i in g["galaxysmp:tame"]["minecraft:healable"]["items"]] == CARROTS, "carrots heal a hurt bunny")
ok(json.dumps(g).count("dumpling") == 0 and json.dumps(comp).count("dumpling") == 0, "nothing in it still says dumpling")
fams = [x["minecraft:type_family"]["family"] for x in (g["galaxysmp:wild"], g["galaxysmp:tame"], g["galaxysmp:tame_home"], comp)]
ok(all("bunny" in f and "galaxysmp_pet" in f for f in fams) and "galaxysmp_tamed" in fams[1] and "galaxysmp_tamed" in fams[2], "its families say bunny")
ok(comp["minecraft:collision_box"] == {"width": 0.81666666, "height": 1.0} and g["galaxysmp:adult"]["minecraft:scale"]["value"] == 0.6
   and abs(0.81666666 * 0.6 - 0.49) < 0.001, "the same size as Minecraft's own rabbit: 0.49 wide, 0.6 high after the 0.6 scale")
ok(comp["minecraft:movement"]["value"] > dump["components"]["minecraft:movement"]["value"], "it is quicker than a dumpling")
power = comp["minecraft:jump.static"]["jump_power"]
def hop_height(v):
    y = top = 0.0
    for _ in range(40):
        y += v; top = max(top, y); v = (v - 0.08) * 0.98
    return top
ok(hop_height(power) > hop_height(0.42) and hop_height(power) < 1.5, f"it hops higher than a dumpling but still not over a fence ({hop_height(power):.2f} blocks)")
ok("minecraft:movement.skip" in comp and "minecraft:jump.dynamic" in comp, "it hops with the same movement settings as the dumpling")
ok("can_path_over_water" not in comp["minecraft:navigation.walk"] and comp["minecraft:navigation.walk"]["avoid_water"], "it keeps out of the water")
ok(comp["minecraft:health"]["max"] < dump["components"]["minecraft:health"]["max"] and comp["minecraft:damage_sensor"] == dump["components"]["minecraft:damage_sensor"],
   "less health than a dumpling, and still no fall damage")
ok(comp["minecraft:behavior.panic"]["speed_multiplier"] >= dump["components"]["minecraft:behavior.panic"]["speed_multiplier"], "it bolts when it is hurt")
ok(g["galaxysmp:baby"]["minecraft:scale"]["value"] == 0.4 and g["galaxysmp:baby_forever"]["minecraft:scale"]["value"] == 0.4
   and g["galaxysmp:baby_forever"]["minecraft:is_baby"] == {}, "baby and little-forever work like the dumpling's, at the size of a baby rabbit")

# the bunny looks like Minecraft's own rabbit: it points at the game's rabbit model, coats and animations, and carries no art of its own
rp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "resource-pack", "src")
client = json.load(open(os.path.join(rp, "entity", "bunny.entity.json")))["minecraft:client_entity"]["description"]
ok(client["identifier"] == "galaxysmp:bunny" and client["materials"]["default"] == "rabbit", "the client file is the bunny and uses the rabbit material")
ok(client["geometry"] == {"default": "geometry.rabbit.v2", "baby": "geometry.rabbit.baby"}, "it uses the game's own rabbit model (adult and baby)")
ok(all(t.startswith("textures/entity/rabbit/rabbit_") for t in client["textures"].values()) and len(client["textures"]) == 14,
   "its coats are the game's own rabbit textures (7 adult, 7 baby), none of ours")
ok(client["render_controllers"] == ["controller.render.rabbit.v2"] and client["animation_controllers"] == [{"general": "controller.animation.rabbit.general.v2"}]
   and client["scripts"]["scale"] == "query.is_baby ? (1 / 0.4) : (1 / 0.6)", "it moves and is drawn the way the game's rabbit is")
mine = [os.path.join(d, f) for d, _, fs in os.walk(rp) for f in fs if "bunny" in f.lower() and f != "bunny.entity.json"]
ok(not mine, f"no art of our own is left for the bunny ({mine})")

# =====================================================================================================================
# 3. What the bunny likes around it
# =====================================================================================================================
hab = H.HABITATS[BUNNY]
ok(hab["name"] == "Clover burrow" and hab["wants"] == {"grass": (30, 8), "flowers": (16, 3), "crops": (14, 2), "cover": (14, 2), "friend": (18, 1)},
   "Clover burrow: grass 30/8, flowers 16/3, veggie patch 14/2, cozy hideaway 14/2, a friend 18/1 (and the shared room 10/30)")
ok(H.ROOM == (10, 30) and hab["dislikes"] == {"water": (15, 10)} and hab["scared_by"] == ("minecraft:wolf", "minecraft:fox"), "dislikes lots of water, scared by wolves and foxes")

# crops and hay
w = veggies(meadow())
ok(sense_of(w)["crops"] == 2, "carrots on farmland are a veggie patch")
for crop in ("potatoes", "beetroot", "wheat"):
    w = meadow(); w.blocks[(2, 64, 2)] = "minecraft:" + crop
    ok(sense_of(w)["crops"] == 1, f"{crop} count")
w = meadow(); w.blocks[(2, 63, 2)] = "minecraft:farmland"
ok(sense_of(w)["crops"] == 0, "bare farmland is not a veggie patch yet")
w = meadow(); w.blocks[(2, 64, 2)] = "minecraft:hay_block"
ok(sense_of(w)["crops"] == 1, "a hay bale counts")
ok(sense_of(meadow())["crops"] == 0 and sense_of(stone())["crops"] == 0, "a plain meadow has none")

# cover: a nook with a roof
ok(sense_of(hay_nook(meadow()))["cover"] >= 2, f"a hay lean-to is a cozy hideaway ({sense_of(hay_nook(meadow()))['cover']} spots)")
w = meadow(); w.fill(2, 66, -8, 6, 66, -4, "minecraft:hay_block")
ok(sense_of(w)["cover"] == 0, "a roof with no wall near it is not a nook")
w = meadow(); w.fill(1, 64, -8, 1, 65, -4, "minecraft:hay_block")
ok(sense_of(w)["cover"] == 0, "a wall with no roof is not a nook")
w = meadow(); w.fill(2, 64, 2, 2, 67, 2, "minecraft:oak_log"); w.fill(0, 66, 0, 4, 67, 4, "minecraft:oak_leaves")
ok(sense_of(w)["cover"] >= 2, "under the leaves of a tree, by its trunk, is cozy")
w = meadow(); w.fill(2, 64, -6, 8, 66, -2, "minecraft:dirt"); w.fill(3, 64, -5, 7, 65, -3, "minecraft:air")
ok(sense_of(w)["cover"] >= 2, "a hollow dirt hut is cozy")
w = meadow(); w.fill(1, 64, -8, 1, 65, -4, "minecraft:hay_block"); w.fill(2, 66, -8, 6, 66, -4, "minecraft:hay_block"); w.fill(2, 63, -8, 6, 63, -4, "minecraft:water")
ok(sense_of(w)["cover"] == 0, "a roof over water is not cozy (no ground to sit on)")
w = hay_nook(meadow()); w.fill(2, 64, -8, 6, 65, -4, "minecraft:stone")
ok(sense_of(w)["cover"] == 0, "and a spot that is filled with stone is not a place to stand")
ok(sense_of(meadow())["cover"] == 0 and sense_of(stone())["cover"] == 0, "an open meadow has no cover")

# dandelions are the favourite flower
two_dandelions = dandelions(meadow(), ((2, 2), (-2, 4)))
two_poppies = dandelions(meadow(), ((2, 2), (-2, 4)), "minecraft:poppy")
c1, c2 = sense_of(two_dandelions), sense_of(two_poppies)
ok(c1["flowers"] == 2 and c2["flowers"] == 2 and c1["dandelions"] == 2 and c2["dandelions"] == 0, "dandelions are counted on their own as well as flowers")
rows_d = {r[0]: r[2] for r in H.score(BUNNY, c1)[1]}
rows_p = {r[0]: r[2] for r in H.score(BUNNY, c2)[1]}
ok(rows_d["flowers"] == "plenty" and rows_p["flowers"] == "some", "two dandelions are plenty for a bunny, two poppies only a little")
ok(H.score(BUNNY, c1)[0] > H.score(BUNNY, c2)[0], "dandelions make it cozier")
ok({r[0]: r[2] for r in H.score(DUMPLING, c1)[1]}["flowers"] == "plenty" and H.score(DUMPLING, c1) == H.score(DUMPLING, dict(c1, dandelions=0)),
   "for a dumpling a dandelion is a flower like any other")

# moss carpet is grass (the owner's Dappled Forest ground cover)
w_stone = stone()
w_carpet = stone(); w_carpet.fill(-8, 64, -8, 8, 64, 8, "minecraft:moss_carpet")
w_moss = World(); w_moss.fill(-12, 63, -12, 12, 63, 12, "minecraft:moss_block"); w_moss.fill(-8, 64, -8, 8, 64, 8, "minecraft:moss_carpet")
cs, cc, cm = sense_of(w_stone), sense_of(w_carpet), sense_of(w_moss)
ok(cs["grass"] == 0 and cc["grass"] == 81, "moss carpet at a pet's feet counts as grass (81 look-spots of it)")
ok(all(cs[k] == cc[k] for k in ("water", "ice", "snow", "trees", "flowers", "hazard", "crops", "cover", "dandelions")), "...and changes nothing else it sees")
ok(cm["grass"] == 162, "a moss block floor with moss carpet on it counts twice per spot")
rows_m = {r[0]: r[2] for r in H.score(BUNNY, cm)[1]}
ok(rows_m["grass"] == "plenty" and rows_m["flowers"] == "none", "a moss carpet and moss block floor is plenty of grass for a bunny")
ok(H.score(BUNNY, cm)[0] >= H.score(BUNNY, cs)[0] + 18, f"...and much better than bare stone ({H.score(BUNNY, cs)[0]} -> {H.score(BUNNY, cm)[0]})")
ok(H.score(DUMPLING, cc)[0] > H.score(DUMPLING, cs)[0] and H.score(BLUB, cc)[0] > H.score(BLUB, cs)[0],
   "dumplings and blubs on moss carpet ground now see grass too (intended)")
ok(H.score(PENGUIN, dict(cc, room=cs["room"]))[0] == H.score(PENGUIN, cs)[0], "penguins do not care about grass")

# the scenes from the owner's description
cozy_w = cozy()
friend_less = comfort(cozy_w)
with_friend = comfort(cozy_w, friends=1)
ok(friend_less >= 75 and H.level_of(friend_less)[0] == "Perfect", f"short grass, dandelions, a veggie patch and a hay nook are Perfect even alone ({friend_less})")
ok(with_friend > friend_less, f"a bunny friend raises it even more ({friend_less} -> {with_friend})")
alone, together = comfort(meadow()), comfort(meadow(), friends=1)
ok(abs((together - alone) - 18 / 102 * 100) < 1.5, f"...by a friend's share of the habitat: 18 of 102 ({alone} -> {together})")
ok(comfort(meadow(), friends=1) >= 55 and H.level_of(comfort(meadow(), friends=1))[0] == "Cozy", "a plain grassy meadow with a friend is cozy")
ok(comfort(stone()) < 15, f"a bare stone floor is rough ({comfort(stone())})")
def pond_edge():
    """The meadow with a big pond filling its western half: grass only on the dry side."""
    w = meadow()
    w.fill(-12, 62, -12, 3, 63, 12, "minecraft:water")
    for x in range(-8, 4, 2):
        for z in range(-8, 9, 2):
            w.blocks.pop((x, 64, z), None)
    return w
pond = pond_edge()
ok(comfort(pond) < 35 and H.level_of(comfort(pond))[0] in ("Bare", "Rough") and comfort(pond, friends=1) < 55, f"a pond edge is not cozy for a bunny ({comfort(pond)})")
ok(comfort(pond, DUMPLING) > comfort(pond), "...though it is a better place for a dumpling")
lava = cozy(); lava.blocks[(2, 64, 2)] = "minecraft:lava"
ok(comfort(lava) <= friend_less - 12 and "hurt" in H.score(BUNNY, sense_of(lava))[2], "lava nearby spoils it, and the tip warns about it")
fire = cozy(); fire.blocks[(2, 64, 2)] = "minecraft:fire"; cactus = cozy(); cactus.blocks[(2, 64, 2)] = "minecraft:cactus"
ok(comfort(fire) < friend_less and comfort(cactus) < friend_less, "fire and cactus do too")
ok(comfort(cozy_w, hostile=True) == friend_less - 20, "a monster (or a wolf or fox) close by takes 20 points off")

# the water dislike: up to 15 points, bunnies only
dry, wet = sense_of(meadow()), sense_of(meadow())
for n, expect in ((0, 0), (5, 7.5), (10, 15), (60, 15)):
    c = dict(dry, water=n)
    got = H.score(BUNNY, dry)[0] - H.score(BUNNY, c)[0]
    ok(abs(got - expect) <= 1, f"{n} look-spots of water take {expect:g} points off a bunny (it took {got})")
ok("don't like getting wet" in H.score(BUNNY, dict(dry, water=40))[2] and "wet" not in H.score(BUNNY, dict(dry, water=1))[2], "lots of water: the tip says why; a puddle: no fuss")
ok(all(H.score(k, dict(dry, water=0), 1, 1)[0:2] == H.score(k, dict(dry, water=60), 1, 1)[0:2] for k in (DUMPLING, BLUB)),
   "dumplings and blubs do not mind how much water there is")
ok(H.score(PENGUIN, dict(dry, water=60))[0] > H.score(PENGUIN, dict(dry, water=0))[0], "and penguins love it")
ok(all("dislikes" not in H.HABITATS[k] and "scared_by" not in H.HABITATS[k] and "bonus" not in H.HABITATS[k] for k in (PENGUIN, DUMPLING, BLUB)),
   "only the bunny dislikes, is scared, or has a favourite flower")

# the numbers of the other three kinds have not moved (taken before the bunny was added)
GOLD = [
    ("PENGUIN", {'flowers': 8, 'grass': 1, 'hazard': 90, 'ice': 8, 'moss': 0, 'room': 3, 'snow': 90, 'trees': 8, 'water': 90}, 3, 1, False, 56),
    ("PENGUIN", {'flowers': 40, 'grass': 2, 'hazard': 8, 'ice': 40, 'moss': 40, 'room': 90, 'snow': 0, 'trees': 15, 'water': 3}, 3, 0, True, 15),
    ("PENGUIN", {'flowers': 1, 'grass': 5, 'hazard': 1, 'ice': 40, 'moss': 0, 'room': 0, 'snow': 0, 'trees': 0, 'water': 1}, 0, 0, False, 15),
    ("PENGUIN", {'flowers': 40, 'grass': 5, 'hazard': 0, 'ice': 2, 'moss': 1, 'room': 8, 'snow': 15, 'trees': 8, 'water': 5}, 3, 2, True, 65),
    ("PENGUIN", {'flowers': 0, 'grass': 0, 'hazard': 40, 'ice': 90, 'moss': 1, 'room': 40, 'snow': 0, 'trees': 0, 'water': 3}, 3, 1, False, 45),
    ("PENGUIN", {'flowers': 0, 'grass': 2, 'hazard': 2, 'ice': 0, 'moss': 8, 'room': 3, 'snow': 0, 'trees': 90, 'water': 8}, 1, 0, False, 25),
    ("DUMPLING", {'flowers': 2, 'grass': 0, 'hazard': 2, 'ice': 0, 'moss': 15, 'room': 8, 'snow': 0, 'trees': 8, 'water': 8}, 3, 1, False, 41),
    ("DUMPLING", {'flowers': 90, 'grass': 0, 'hazard': 8, 'ice': 1, 'moss': 3, 'room': 2, 'snow': 0, 'trees': 0, 'water': 15}, 1, 2, False, 4),
    ("DUMPLING", {'flowers': 1, 'grass': 0, 'hazard': 0, 'ice': 0, 'moss': 1, 'room': 0, 'snow': 90, 'trees': 8, 'water': 8}, 3, 0, False, 33),
    ("DUMPLING", {'flowers': 2, 'grass': 1, 'hazard': 0, 'ice': 8, 'moss': 2, 'room': 90, 'snow': 90, 'trees': 5, 'water': 0}, 0, 2, False, 77),
    ("DUMPLING", {'flowers': 5, 'grass': 40, 'hazard': 15, 'ice': 90, 'moss': 0, 'room': 0, 'snow': 0, 'trees': 0, 'water': 90}, 1, 2, True, 9),
    ("DUMPLING", {'flowers': 5, 'grass': 90, 'hazard': 15, 'ice': 0, 'moss': 90, 'room': 90, 'snow': 8, 'trees': 40, 'water': 0}, 1, 1, False, 65),
    ("BLUB", {'flowers': 15, 'grass': 3, 'hazard': 8, 'ice': 0, 'moss': 8, 'room': 3, 'snow': 90, 'trees': 5, 'water': 0}, 0, 1, True, 28),
    ("BLUB", {'flowers': 1, 'grass': 0, 'hazard': 1, 'ice': 0, 'moss': 2, 'room': 5, 'snow': 0, 'trees': 5, 'water': 90}, 3, 1, True, 45),
    ("BLUB", {'flowers': 3, 'grass': 0, 'hazard': 15, 'ice': 0, 'moss': 40, 'room': 15, 'snow': 40, 'trees': 2, 'water': 5}, 3, 2, False, 26),
    ("BLUB", {'flowers': 2, 'grass': 1, 'hazard': 0, 'ice': 40, 'moss': 8, 'room': 0, 'snow': 2, 'trees': 3, 'water': 2}, 3, 2, True, 48),
    ("BLUB", {'flowers': 2, 'grass': 1, 'hazard': 0, 'ice': 8, 'moss': 2, 'room': 90, 'snow': 90, 'trees': 5, 'water': 0}, 0, 2, False, 89),
    ("BLUB", {'flowers': 90, 'grass': 1, 'hazard': 90, 'ice': 0, 'moss': 0, 'room': 5, 'snow': 0, 'trees': 15, 'water': 8}, 0, 0, False, 9),
]
KINDS = {"PENGUIN": PENGUIN, "DUMPLING": DUMPLING, "BLUB": BLUB}
bad = [(k, c, e) for k, counts, fish, friends, hostile, e in GOLD for c in [H.score(KINDS[k], counts, fish, friends, hostile)[0]] if c != e]
ok(not bad, f"penguin, dumpling and blub comfort numbers are exactly what they were ({len(GOLD)} cases){' ' + str(bad[:2]) if bad else ''}")
ok(H.HABITATS[PENGUIN]["wants"] == {"water": (24, 5), "ice": (22, 3), "snow": (10, 4), "fish": (24, 1), "friend": (10, 1)}
   and H.HABITATS[DUMPLING]["wants"] == {"grass": (24, 8), "flowers": (16, 2), "trees": (22, 3), "friend": (18, 1)}
   and H.HABITATS[BLUB]["wants"] == {"trees": (36, 4), "moss": (14, 2), "grass": (12, 6), "friend": (18, 1)}, "...and so are their wants")
ok(L.LIKES[PENGUIN] == {"water": 3, "ice": 3, "snow": 2, "fish": 4, "trees": 1, "friend": 2} and L.LIKES[DUMPLING] == {"water": 0, "ice": 1, "fish": 0, "trees": 2, "friend": 4}
   and L.LIKES[BLUB] == {"water": 0, "ice": 1, "fish": 0, "trees": 3, "friend": 4}, "...and what they like to play with")
# what a settled penguin / dumpling notices does not mention veggie patches or cozy nooks
cn = sense_of(cozy())
ok("a veggie patch" in H.noticed(cn, 0, 0, kind=BUNNY) and "a cozy nook" in H.noticed(cn, 0, 0, kind=BUNNY), "a bunny notices a veggie patch and a cozy nook")
ok(H.noticed(cn, 0, 0) == H.noticed(cn, 0, 0, kind=DUMPLING) == H.noticed(cn, 0, 0, kind=PENGUIN) and "a veggie patch" not in H.noticed(cn, 0, 0, kind=BLUB),
   "...but the other kinds' words are as before")

# =====================================================================================================================
# 4. Taming with a carrot
# =====================================================================================================================
def tap_event(player, actor):
    return types.SimpleNamespace(actor=actor, player=player, is_cancelled=False)

pets, life, plugin, dim, owner = make()
server = plugin.server
pg = Penguins(plugin)
alice = Player("Alice", 1, dim, holding="minecraft:carrot")
bob = Player("Bob", 2, dim, holding="minecraft:carrot")
server.online_players = [alice, bob]
wild = Actor(BUNNY, dim, 6.0, 64.0, 6.0)
ev = tap_event(alice, wild)
ok(pg.on_interact_actor(ev) is False and not ev.is_cancelled, "a carrot on a wild bunny: nothing is stopped (the add-on tames it on the same tap)")
server.run_all()
ok(OWNER_TAG + "1" in wild.tags and NAME_TAG + "Alice" in wild.tags, "a tick later it is Alice's")
ok(any(p["kind"] == "bunny" for p in pets.of("1")), "and it is in her pet list as a bunny")
ok(any(isinstance(f, Modal) and plain(f.title) == "Name your Bunny" for f in alice.forms), "she is asked to name it ('Name your Bunny')")
ok(server.said("heart_particle"), "with hearts")
# somebody else's bunny: the carrot is not used up (the tap is cancelled)
ev = tap_event(bob, wild)
ok(pg.on_interact_actor(ev) is True and ev.is_cancelled and bob.said("This bunny belongs to Alice"), "a carrot on Alice's bunny from Bob is cancelled (so it is not used up), and he is told")
ok(OWNER_TAG + "2" not in wild.tags and not pets.of("2"), "Bob did not get it")
bob.holding = None
ev = tap_event(bob, wild); bob.sent.clear()
ok(pg.on_interact_actor(ev) is True and ev.is_cancelled, "nor can he use it with an empty hand")
ev = tap_event(alice, wild)
ok(pg.on_interact_actor(ev) is False and not ev.is_cancelled, "Alice can feed her own bunny a carrot (the add-on heals it or breeds it)")
ev = tap_event(Player("Staff", 3, dim, op=True, holding="minecraft:carrot"), wild)
ok(pg.on_interact_actor(ev) is False and not ev.is_cancelled, "staff can too")
# a golden carrot tames as well; other food does not
for held, tamed in (("minecraft:golden_carrot", True), ("minecraft:wheat", False), ("galaxysmp:dumpling_treat", False), ("minecraft:cod", False), ("minecraft:glow_berries", False)):
    pets2, life2, plugin2, dim2, owner2 = make()
    pg2 = Penguins(plugin2)
    p = Player("Cara", 4, dim2, holding=held)
    plugin2.server.online_players = [p]
    b2 = Actor(BUNNY, dim2, 6.0, 64.0, 6.0)
    pg2.on_interact_actor(tap_event(p, b2)); plugin2.server.run_all()
    ok((OWNER_TAG + "4" in b2.tags) == tamed, f"a bunny {'is' if tamed else 'is not'} tamed with {held.split(':')[1]}")
# and a carrot does not tame the other kinds
for kind in (PENGUIN, DUMPLING, BLUB):
    pets2, life2, plugin2, dim2, owner2 = make()
    pg2 = Penguins(plugin2)
    p = Player("Cara", 4, dim2, holding="minecraft:carrot")
    plugin2.server.online_players = [p]
    a2 = Actor(kind, dim2, 6.0, 64.0, 6.0)
    pg2.on_interact_actor(tap_event(p, a2)); plugin2.server.run_all()
    ok(OWNER_TAG + "4" not in a2.tags, f"a carrot does not tame a {P.OWNABLE[kind][0].lower()}")
# nobody but the owner can hurt it
dmg = types.SimpleNamespace(actor=wild, damage_source=types.SimpleNamespace(actor=bob, type="entity_attack"), is_cancelled=False, damage=2.0)
ok(pg.on_damage(dmg) is True and dmg.is_cancelled, "nobody but its owner can hurt a tamed bunny")
# a bunny's baby belongs to its parents' owner
pets, life, plugin, dim, owner = make()
pet(pets, dim, BUNNY, "Mum", 5.0, 5.0)
pet(pets, dim, BUNNY, "Dad", 6.0, 5.0)
baby = Actor(BUNNY, dim, 5.5, 64.0, 5.5)
pets.on_spawn(types.SimpleNamespace(actor=baby))
pets.waiting = [(time.time() - 5, a, d) for _, a, d in pets.waiting]
pets.check_babies()
plugin.server.run_all()
ok(OWNER_TAG + "1" in baby.tags and owner.said("Your bunnies had a baby!"), "a baby bunny next to two bunnies of the same owner is theirs ('bunnies', not 'bunnys')")
ok(any(isinstance(f, Modal) and "baby Bunny" in f.title for f in owner.forms), "and she is asked to name it")
pets, life, plugin, dim, owner = make()
pet(pets, dim, DUMPLING, "Mum", 5.0, 5.0); pet(pets, dim, DUMPLING, "Dad", 6.0, 5.0)
baby = Actor(DUMPLING, dim, 5.5, 64.0, 5.5)
pets.on_spawn(types.SimpleNamespace(actor=baby)); pets.waiting = [(time.time() - 5, a, d) for _, a, d in pets.waiting]
pets.check_babies()
ok(owner.said("Your dumplings had a baby!"), "(dumplings still say 'dumplings')")
# a bunny and a dumpling next to each other are not a couple
pets, life, plugin, dim, owner = make()
pet(pets, dim, BUNNY, "Mum", 5.0, 5.0); pet(pets, dim, DUMPLING, "Dad", 6.0, 5.0)
baby = Actor(BUNNY, dim, 5.5, 64.0, 5.5)
pets.on_spawn(types.SimpleNamespace(actor=baby)); pets.waiting = [(time.time() - 5, a, d) for _, a, d in pets.waiting]
pets.check_babies()
ok(OWNER_TAG + "1" not in baby.tags, "one bunny and one dumpling do not make a baby bunny")

# =====================================================================================================================
# 5. Wolves and foxes scare a bunny (and only a bunny)
# =====================================================================================================================
def meadow_pets():
    pets, life, plugin, dim, owner = make()
    dim.blocks.clear()
    dim.blocks.update(cozy().blocks)
    dim.fill(-12, 63, -12, 12, 63, 12, "minecraft:grass_block")
    return pets, life, plugin, dim, owner

pets, life, plugin, dim, owner = meadow_pets()
bun = pet(pets, dim, BUNNY, "Clover", 0.5, 0.5)
dum = pet(pets, dim, DUMPLING, "Bao", 0.5, 0.5)
e_b, e_d = watch(life)["Clover"], watch(life)["Bao"]
base_b, base_d, base_u = life.survey(dim, bun.location, BUNNY)[0], life.survey(dim, dum.location, DUMPLING)[0], life.survey(dim, bun.location, BLUB)[0]
wolf = Actor("minecraft:wolf", dim, 5.0, 64.0, 5.0)
watch(life)
ok(dim.name in life.scary and life.scary[dim.name][0][3] == "minecraft:wolf" and dim.name not in life.hostile, "a wolf is noted as scary, not as a monster")
ok(life.survey(dim, bun.location, BUNNY)[0] == base_b - 20, f"a wolf close by takes 20 points off a bunny's comfort ({base_b} -> {life.survey(dim, bun.location, BUNNY)[0]})")
ok(life.survey(dim, dum.location, DUMPLING)[0] == base_d, "...and does nothing to a dumpling in the same spot")
ok(life.survey(dim, bun.location, BLUB)[0] == base_u, "(or a blub)")
wolf.location = Loc(dim, 30.0, 64.0, 30.0); watch(life)
ok(life.survey(dim, bun.location, BUNNY)[0] == base_b, "a wolf far away does not")
wolf.location = Loc(dim, 5.0, 64.0, 5.0); wolf.is_valid = True
Actor("minecraft:cow", dim, 3.0, 64.0, 3.0)
dim.actors.remove(wolf)
fox = Actor("minecraft:fox", dim, 4.0, 64.0, 4.0); watch(life)
ok(life.survey(dim, bun.location, BUNNY)[0] == base_b - 20, "a fox does the same")
dim.actors.remove(fox); watch(life)
ok(life.survey(dim, bun.location, BUNNY)[0] == base_b, "a cow does not (and the fear goes when the fox does)")
zom = Actor("minecraft:zombie", dim, 5.0, 64.0, 5.0); watch(life)
ok(life.survey(dim, bun.location, BUNNY)[0] == base_b - 20 and life.survey(dim, dum.location, DUMPLING)[0] == base_d - 20, "a monster still scares every kind")
dim.actors.remove(zom)
# play: no playing near a wolf, but dumplings do not mind a wolf
Actor("minecraft:wolf", dim, 6.0, 64.0, 6.0)
watch(life)
e_b.next_play = 0
ok(not life.consider(e_b, time.time()), "a bunny with a wolf close by does not play")
e_d.next_play = 0
with force("friend"):
    ok(life.consider(e_d, time.time()), "a dumpling does not mind it")
plugin.server.run_all()

# =====================================================================================================================
# 6. Play: flowers, grass and friends
# =====================================================================================================================
pets, life, plugin, dim, owner = meadow_pets()
bun = pet(pets, dim, BUNNY, "Clover", 0.5, 0.5)
dum = pet(pets, dim, DUMPLING, "Bao", 0.5, -1.5)
roster = watch(life)
tb, td = life.toys(roster["Clover"]), life.toys(roster["Bao"])
ok({"flowers", "grass"} <= set(tb) and "water" not in tb and "ice" not in tb and "fish" not in tb, f"a bunny sees grass and flowers to play with ({sorted(tb)})")
ok(tb["flowers"] is not None and "friend" in tb, "...and the dumpling next to it as a friend")
ok(set(td) <= {"trees", "ice", "friend"} and "flowers" not in td and "grass" not in td, "a dumpling in the same meadow sees none of that (its toys are as before)")
pond = World(); pond.fill(-12, 63, -12, 12, 63, 12, "minecraft:stone"); pond.fill(2, 63, -2, 6, 63, 2, "minecraft:water")
pets3, life3, plugin3, dim3, owner3 = make()
dim3.blocks.clear(); dim3.blocks.update(pond.blocks)
bun3 = pet(pets3, dim3, BUNNY, "Clover", 0.5, 0.5)
ok(life3.toys(watch(life3)["Clover"]) == {}, "a bunny does not splash about in a pond")
# flowers
e = roster["Clover"]; e.next_play = 0
f0 = life.fun_of(e.fun_key)
with force("flowers"): started = life.consider(e, time.time())
ok(started and e.busy, "a bunny sets off to a flower")
plugin.server.run_all()
near = min(math.hypot(bun.location.x - x, bun.location.z - z) for x, z in ((2, 2), (-2, 4), (4, -4)))
ok(not e.busy and near < 2.5, f"it trotted over to a dandelion ({near:.1f} blocks away)")
ok(plugin.server.said("cherry_leaves_particle"), "with a little shower of petals")
ok(life.fun_of(e.fun_key) >= f0 + L.GAIN["flowers"] - 1, "and had fun")
ok(plugin.server.said("levitation") and plugin.server.said("slow_falling 3 0 true") and plugin.server.said("regeneration 3 0 true"), "it hopped, with a soft landing, and healed a little")
# grass
e.next_play = 0
f1 = life.fun_of(e.fun_key)
with force("grass"): started = life.consider(e, time.time())
plugin.server.run_all()
ok(started and not e.busy and life.fun_of(e.fun_key) >= f1 + L.GAIN["grass"] - 1, "a bunny nibbles on the grass and has fun")
ok(L.FX_TAG not in bun.tags and L.ASK_TAG not in bun.tags and L.OK_TAG not in bun.tags, "no helper tags are left on the bunny")
# friends: a bunny hops with a friend to a rabbit sound, a dumpling to a slime sound
pets4, life4, plugin4, dim4, owner4 = make()
a = pet(pets4, dim4, BUNNY, "Fluff", 3.0, 5.0); b = pet(pets4, dim4, BUNNY, "Puff", 8.0, 5.0)
r4 = watch(life4); ea = r4["Fluff"]; r4["Puff"].next_play = 10 ** 10; ea.next_play = 0
with force("friend"): life4.consider(ea, time.time())
plugin4.server.run_all()
ok(abs(a.location.x - b.location.x) < 2.2 and plugin4.server.said("mob.rabbit.hop") and not plugin4.server.said("mob.slime.jump"), "two bunnies play together to a rabbit hop sound")
pets4, life4, plugin4, dim4, owner4 = make()
a = pet(pets4, dim4, DUMPLING, "Bao", 3.0, 5.0); b = pet(pets4, dim4, DUMPLING, "Mochi", 8.0, 5.0)
r4 = watch(life4); ea = r4["Bao"]; r4["Mochi"].next_play = 10 ** 10; ea.next_play = 0
with force("friend"): life4.consider(ea, time.time())
plugin4.server.run_all()
ok(plugin4.server.said("mob.slime.jump") and not plugin4.server.said("mob.rabbit.hop"), "two dumplings still play to a slime sound")
# a trick
pets5, life5, plugin5, dim5, owner5 = meadow_pets()
b5 = pet(pets5, dim5, BUNNY, "Clover", 5.0, 5.0)
owner5.location = Loc(dim5, 10.0, 64.0, 5.0)
watch(life5)
ok(life5.play_with(owner5, pets5.named("1")[0]["id"]) == ("ok", 0), "play with a bunny: it says yes")
plugin5.server.run_all()
ok(plugin5.server.said("cherry_leaves_particle") and owner5.said("Clover did a trick for you"), "its trick throws petals")
# a bunny does not flutter down (it never takes fall damage)
b5.is_on_ground = False
e5 = watch(life5)["Clover"]; b5.location.y = 90.0; life5.watch(e5, time.time()); b5.location.y = 80.0; life5.watch(e5, time.time())
ok(not plugin5.server.said("slow_falling 8 0 true"), "a bunny does not need the penguin's wing flutter")
# a bunny that lives at home looks for flowers across the whole room
pets6, life6, plugin6, dim6, owner6 = make()
dim6.fill(-5, 63, -5, 60, 63, 30, "minecraft:grass_block")
b6 = pet(pets6, dim6, BUNNY, "Clover", 5.0, 5.0)
pid6 = pets6.named("1")[0]["id"]
life6.set_home(pid6, "Overworld", 5, 64, 5, manual=True)
for x, z in ((22, 7), (19, 7), (22, 10)):
    dim6.blocks[(x, 64, z)] = "minecraft:dandelion"
e6 = watch(life6)["Clover"]; e6.next_play = 0
ok("flowers" not in life6.toys(e6), "(control) no flowers next to it")
far = life6.far_toys(e6, time.time())
ok("flowers" in far and far["flowers"][0] > 19, "a bunny that lives at home sees the dandelions across its room")
with force("flowers"): started = life6.consider(e6, time.time())
plugin6.server.run_all()
ok(started and b6.location.x > 18, "...and goes there")

# =====================================================================================================================
# 7. Knowing its place (2.108) with a bunny
# =====================================================================================================================
def layout():
    """penguins' icy shore on the left, water in the middle, a clover burrow on the right"""
    pets, life, plugin, dim, owner = make()
    dim.fill(-5, 63, -5, 60, 63, 30, "minecraft:stone")
    dim.fill(2, 63, 2, 8, 63, 8, "minecraft:water"); dim.fill(0, 63, 0, 1, 63, 9, "minecraft:ice"); dim.fill(-1, 64, 2, 1, 64, 4, "minecraft:snow")
    Actor("minecraft:cod", dim, 4.5, 63.5, 4.5)
    dim.fill(13, 63, 0, 19, 63, 10, "minecraft:water")                              # the water in the middle
    dim.fill(21, 63, 0, 36, 63, 12, "minecraft:grass_block")                        # the burrow: grass, flowers, a veggie patch, a hay nook
    for x in range(21, 37, 2):
        for z in range(0, 13, 2):
            dim.blocks[(x, 64, z)] = "minecraft:short_grass"
    for x, z in ((24, 2), (26, 4), (28, 6), (30, 8), (22, 10)):
        dim.blocks[(x, 64, z)] = "minecraft:dandelion"
    for x, z in ((33, 2), (33, 4), (35, 2)):
        dim.blocks[(x, 63, z)] = "minecraft:farmland"; dim.blocks[(x, 64, z)] = "minecraft:carrots"
    dim.fill(27, 64, 9, 27, 65, 12, "minecraft:hay_block"); dim.fill(28, 66, 9, 32, 66, 12, "minecraft:hay_block")
    return pets, life, plugin, dim, owner

def lives(pets, life, dim, kind, name, x, home_x, z=5.0):
    a = pet(pets, dim, kind, name, float(home_x), z)
    pid = next(p["id"] for p in pets.named("1") if p["name"] == name)
    life.set_home(pid, "Overworld", home_x, 64, z, manual=True)
    e = watch(life)[name]
    life.look(e, time.time())                                                        # it looks around where it lives
    a.location = Loc(dim, float(x), 64.0, z)
    return a, pid, e

pets, life, plugin, dim, owner = layout()
bunny, pid, e = lives(pets, life, dim, BUNNY, "Clover", 5, 28)
ok(len(e.places) >= 1 and e.place >= L.COZY_AT, f"in its burrow a bunny remembers it as its kind of place ({e.place})")
life.look(e, time.time())
ok(e.lost and e.place < L.MISPLACED_AT, f"on the penguins' icy shore it is clearly not a bunny's place (it suits it {e.place})")
e.next_play = 0
ok(life.consider(e, time.time()), "it decides to walk back")
plugin.server.run_all()
ok(bunny.location.x > 21, f"...and ends up in its burrow (x = {bunny.location.x:.1f})")
ok(owner.said("went back to its clover burrow"), "...and says where it went back to")
# in its own burrow it stays
pets, life, plugin, dim, owner = layout()
bunny, pid, e = lives(pets, life, dim, BUNNY, "Clover", 28, 28)
life.look(e, time.time())
ok(not e.lost and e.place >= L.COZY_AT, f"a bunny in the burrow is where it belongs ({e.place})")
# a penguin in the burrow walks back to its shore
pets, life, plugin, dim, owner = layout()
peng, pid, e = lives(pets, life, dim, PENGUIN, "Pebble", 28, 5)
life.look(e, time.time())
ok(e.lost and e.place < L.MISPLACED_AT, f"a penguin in the clover burrow is in the wrong sort of place ({e.place})")
e.next_play = 0
ok(life.consider(e, time.time()), "it decides to walk back")
plugin.server.run_all()
ok(peng.location.x < 14 and owner.said("went back to its icy shore"), f"...to the icy shore (x = {peng.location.x:.1f})")
# a dumpling and a blub are not turned out of a meadow they like
pets, life, plugin, dim, owner = layout()
dumpl, pid, e = lives(pets, life, dim, DUMPLING, "Bao", 28, 28)
life.look(e, time.time())
ok(not e.lost, f"a dumpling in the clover burrow is not told it is in the wrong place ({e.place})")
# a bunny does not set out for flowers in the wrong sort of place, but it does for the burrow's
only = lambda life, name: setattr(life, "far_toys", (lambda orig: lambda e, now: {k: v for k, v in orig(e, now).items() if k == name})(life.far_toys))
pets, life, plugin, dim, owner = layout()
bunny, pid, e = lives(pets, life, dim, BUNNY, "Clover", 28, 28, z=24.0)          # at home on a bare stretch south of the burrow
only(life, "flowers"); life.toys = lambda e: {}
ok("flowers" in L.PetLife.far_toys(life, e, time.time()), "(control) a bunny at home on a bare stretch sees the burrow's dandelions across its room")
e.next_play = 0
with force("flowers"): started = life.consider(e, time.time())
plugin.server.run_all()
ok(started and bunny.location.z < 20, f"...and walks to them (z = {bunny.location.z:.1f})")
pets, life, plugin, dim, owner = layout()
for x, z in ((24, 2), (26, 4), (28, 6), (30, 8), (22, 10)):
    dim.blocks[(x, 64, z)] = "minecraft:short_grass"                    # no flowers in the burrow now...
dim.blocks[(-2, 64, 8)] = "minecraft:dandelion"                           # ...only one on the penguins' icy shore
bunny, pid, e = lives(pets, life, dim, BUNNY, "Clover", 5, 5, z=24.0)
only(life, "flowers"); life.toys = lambda e: {}
ok("flowers" in L.PetLife.far_toys(life, e, time.time()), "(control) it does see the dandelion on the icy shore")
e.next_play = 0
with force("flowers"): started = life.consider(e, time.time())
ok(not started and not bunny.moves, "a bunny does not walk across to a flower on the penguins' icy shore")

# =====================================================================================================================
# 8. Settling a bunny in
# =====================================================================================================================
pets, life, plugin, dim, owner = meadow_pets()
owner.location = Loc(dim, 0.0, 64.0, 0.0)
pet(pets, dim, BUNNY, "Clover", 1.0, 1.0)
pet(pets, dim, DUMPLING, "Bao", 2.0, 1.0)
watch(life)
pets.command(owner, ["settle", "Clover"])
ok(owner.said("Clover looks around") and owner.said("a veggie patch") and owner.said("a cozy nook") and owner.said("flowers"), "a bunny notices the veggie patch and the cozy nook")
ok(owner.said("loves it here") and owner.said("for a bunny"), "and loves it here")
owner.sent.clear()
pets.command(owner, ["settle", "Bao"])
ok(owner.said("Bao looks around") and not owner.said("veggie patch") and not owner.said("cozy nook"), "a dumpling settled in the same place hears nothing about them")
pets, life, plugin, dim, owner = make()
dim.blocks.update(stone().blocks)
owner.location = Loc(dim, 0.0, 64.0, 0.0)
pet(pets, dim, BUNNY, "Clover", 1.0, 1.0)
watch(life)
pets.command(owner, ["settle", "Clover"])
ok(owner.said("only") and owner.said("Add a patch of grass"), "a bare floor: honest, and the tip says what to add (grass first)")
pets, life, plugin, dim, owner = make()
dim.blocks.update(pond.blocks)
owner.location = Loc(dim, 0.0, 64.0, 0.0)
pet(pets, dim, BUNNY, "Clover", 1.0, 1.0)
watch(life)
pets.command(owner, ["settle", "Clover"])
pets.habitat_page(owner, pets.named("1")[0]["id"], here=True)
ok("Where you stand" in plain(owner.forms[-1].content), "checking a spot for a bunny works")

# =====================================================================================================================
# 9. Wild bunnies in the Sift
# =====================================================================================================================
sift = S.Sift.__new__(S.Sift)
lines = []
sift.cmd = lambda c: lines.append(c)
random.seed(11)
spot = types.SimpleNamespace(x=S.CX + 40.0, z=S.CZ + 30.0)
calls = 3000
for _ in range(calls):
    sift.spawn_near(spot, S.PASSIVE)
mobs = [l.split()[1] for l in lines]
nb = mobs.count(BUNNY)
ok(len(mobs) > calls * 0.95, "the Sift keeps spawning wild animals")
ok(0 < nb < len(mobs) * 0.15, f"a few are bunnies, not many ({nb} of {len(mobs)})")
ok(mobs.count("galaxysmp:dumpling") > 0 and mobs.count("galaxysmp:blub") > 0, "dumplings and blubs still spawn")
on_meadow = True
for l in lines:
    parts = l.split()
    if parts[1] == BUNNY:
        dx, dz = int(float(parts[2]) - 0.5) - S.CX, int(float(parts[4]) - 0.5) - S.CZ
        on_meadow = on_meadow and S.column(dx, dz)[2] == S.MEADOW
ok(on_meadow, "every bunny is put on mossy meadow ground")
ok(S.PASSIVE["ground"].count(BUNNY) < len(S.PASSIVE["ground"]) / 3, "a small weight")

print(f"\n{fails} failed" if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
