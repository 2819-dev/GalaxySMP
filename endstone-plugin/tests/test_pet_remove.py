"""Removing a pet from My Pets (the Remove button) and pets that die: they leave the list for good, in game and on the website, and never come back.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_pet_remove.py"""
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
    def remove(s):
        s.is_valid = False
        if s in s.dimension.actors:
            s.dimension.actors.remove(s)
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


# ---------- the website link, so we can see what it is told ----------
class Voice:
    def __init__(s): s.ws, s.sent = True, []
    def send_json(s, m): s.sent.append(m)

def sync_names(voice, xuid="1"):
    last = [m for m in voice.sent if m.get("xuid") == xuid]
    return [p["name"] for p in last[-1]["pets"]] if last else None

# =====================================================================================================================
# 1. A pet that dies leaves the list for good
# =====================================================================================================================
pets, life, plugin, dim, owner = make()
plugin._voice = Voice()
pip = pet(pets, dim, P.BUNNY if hasattr(P, "BUNNY") else BUNNY, "Pip", 6.0, 6.0)
rex = pet(pets, dim, DUMPLING, "Rex", 8.0, 8.0)
ok([p["name"] for p in pets.of("1")] == ["Pip", "Rex"], "two pets are in the list")
pets.on_death(pip)
dim.actors.remove(pip)
ok([p["name"] for p in pets.of("1")] == ["Rex"], "a pet that dies leaves the list")
ok(sync_names(plugin._voice) == ["Rex"], "and the website is told (it shows only Rex)")
ok(owner.said("Pip died and has left your pet list"), "the owner is told in game")
ok(pets.db.execute("SELECT COUNT(*) FROM pet_gone").fetchone()[0] == 1, "its id is kept, so it can never be added again")
# the dying body lingers in the world for a moment: the next look at the pets must not put it back
pip2 = pet(pets, dim, BUNNY, "Zed", 10.0, 10.0)
zid = pets.pid_of(pip2)
pets.on_death(pip2)
pip2.is_dead = True
pets.scan()
ok(all(p["name"] != "Zed" for p in pets.of("1")), "a dying pet that is still in the world is not put back in the list")
pip2.is_dead = False
pip2.is_valid = True
pets.scan()
ok(all(p["name"] != "Zed" for p in pets.of("1")), "not even after it looks alive again: its id is gone for good")
plugin.server.run_tasks()
ok(not pip2.is_valid, "and when it turns up again it is taken out of the world")

# a pet whose tags can't be read when it dies is still found by the id it was seen with
pets, life, plugin, dim, owner = make()
plugin._voice = Voice()
a = pet(pets, dim, DUMPLING, "Moss", 6.0, 6.0)
pets.note(a)
class Unreadable:
    id = a.id
    @property
    def scoreboard_tags(self): raise RuntimeError("gone")
pets.on_death(Unreadable())
ok(pets.of("1") == [], "a pet whose tags can't be read when it dies still leaves the list")

# a pet that died without the game saying so: gone twice in a row while a player stands next to where it was
pets, life, plugin, dim, owner = make()
plugin._voice = Voice()
a = pet(pets, dim, DUMPLING, "Sky", 6.0, 6.0)
b = pet(pets, dim, BLUB, "Fin", 9.0, 9.0)
pets.scan()
dim.actors.remove(a)                     # it vanished with no death event
pets.scan()
ok([p["name"] for p in pets.of("1")] == ["Sky", "Fin"] or [p["name"] for p in pets.of("1")] == ["Fin", "Sky"], "missing once is not enough: it may just be a hiccup")
pets.scan()
ok([p["name"] for p in pets.of("1")] == ["Fin"], "missing twice with a player right there: it has left the list")
ok(owner.said("Sky is gone and has left your pet list") and sync_names(plugin._voice) == ["Fin"], "the owner and the website are told")
# ...but a pet in land nobody is near (unloaded) is NOT judged
pets, life, plugin, dim, owner = make()
a = pet(pets, dim, DUMPLING, "Far", 6.0, 6.0)
pets.scan()
owner.location = Loc(dim, 900.0, 64.0, 900.0)
dim.actors.remove(a)                     # its land unloaded
for _ in range(4):
    pets.scan()
ok([p["name"] for p in pets.of("1")] == ["Far"], "a pet in land nobody is near stays in the list (its land is just unloaded)")
# ...and a pet that was only hidden for one look comes back to normal
pets, life, plugin, dim, owner = make()
a = pet(pets, dim, DUMPLING, "Blip", 6.0, 6.0)
pets.scan(); dim.actors.remove(a); pets.scan(); dim.actors.append(a); pets.scan(); dim.actors.remove(a); pets.scan()
ok([p["name"] for p in pets.of("1")] == ["Blip"], "one missed look, then seen again, then one missed look: still not gone")
# a look that could not finish never judges anyone
pets, life, plugin, dim, owner = make()
a = pet(pets, dim, DUMPLING, "Edge", 6.0, 6.0)
pets.scan()
dim.actors.remove(a)
class Broken:
    name = "Overworld"
    @property
    def actors(self): raise RuntimeError("no")
plugin.server.level.dimensions.append(Broken())
for _ in range(4):
    pets.scan()
ok([p["name"] for p in pets.of("1")] == ["Edge"], "when the world could not be looked at in full, nobody is judged missing")

# the website is told again when the link was down
pets, life, plugin, dim, owner = make()
v = Voice(); v.ws = False; plugin._voice = v
a = pet(pets, dim, DUMPLING, "Tess", 6.0, 6.0)
pets.on_death(a)
ok(v.sent == [] and "1" in pets.unsynced, "with the website link down nothing is sent, but it is remembered")
v.ws = True
pets.scanned = 0.0
pets.tick()
ok(sync_names(v) == [] and not pets.unsynced, "when the link is back the website is told the pet is gone")

# =====================================================================================================================
# 2. The Remove button
# =====================================================================================================================
pets, life, plugin, dim, owner = make()
plugin._voice = Voice()
pip = pet(pets, dim, BUNNY, "Pip", 6.0, 6.0)
rex = pet(pets, dim, DUMPLING, "Rex", 8.0, 8.0)
pets.page(owner, pets.pid_of(pip))
page = owner.forms[-1]
ok(has(page, "Remove Pip"), "a pet's page has a Remove button")
labels = [plain(b[0]) for b in page.buttons]
ok(labels.index(next(l for l in labels if "Remove Pip" in l)) > labels.index(next(l for l in labels if l.startswith("Rename"))) and labels[-1].startswith("Back"),
   "it is near the bottom, above Back, away from the buttons you tap often")
tap(page, "Remove Pip", owner)
ask = owner.forms[-1]
ok("never comes back" in plain(ask.content) and "can't be undone" in plain(ask.content), "it asks first, and says it can't be undone")
ok(plain(ask.buttons[0][0]).startswith("No, keep Pip") and plain(ask.buttons[1][0]).startswith("Yes, remove Pip"), "the safe answer is the first button")
ok(len(pets.of("1")) == 2, "nothing is removed yet")
tap(ask, "No, keep", owner)
ok(len(pets.of("1")) == 2 and has(owner.forms[-1], "Remove Pip"), "'No' goes back to the page and keeps the pet")
tap(owner.forms[-1], "Remove Pip", owner)
tap(owner.forms[-1], "Yes, remove", owner)
ok([p["name"] for p in pets.of("1")] == ["Rex"], "'Yes' takes it out of the list")
ok(sync_names(plugin._voice) == ["Rex"], "and off the website")
ok(owner.said("Pip is gone for good"), "the owner is told")
plugin.server.run_tasks()
ok(pip not in dim.actors, "and the pet is taken out of the world")
ok(all(p["name"] != "Pip" for p in pets.named("1")), "it is not in the /pet list or its menu any more")
pets.menu(owner, pets.named("1"))
ok(not has(owner.forms[-1], "Pip") and has(owner.forms[-1], "Rex"), "the My Pets menu shows only Rex")
# it can't be removed twice, and somebody else's pet can't be removed through a stale button
owner.sent.clear()
pets.remove_pet(owner, pets.pid_of(pip))
ok(owner.said("isn't in your list any more"), "a pet that is already gone says so")
bob = Player("Bob", 2, dim)
pets.remove_pet(bob, pets.pid_of(rex))
ok(len(pets.of("1")) == 1, "nobody can remove another player's pet")

# a removed pet that was far away disappears from the world as soon as its land loads
pets, life, plugin, dim, owner = make()
plugin._voice = Voice()
far = pet(pets, dim, DUMPLING, "Faraway", 6.0, 6.0)
dim.actors.remove(far)                   # its land is unloaded
pets.page(owner, pets.pid_of(far))
tap(owner.forms[-1], "Remove Faraway", owner)
tap(owner.forms[-1], "Yes, remove", owner)
ok(pets.of("1") == [] and owner.said("far away") and owner.said("as soon as that land loads"), "a far-away pet leaves the list, and the owner is told it will vanish when its land loads")
dim.actors.append(far)                   # somebody walks there: it loads
pets.scan()
plugin.server.run_tasks()
ok(far not in dim.actors, "the moment it is loaded it is taken out of the world")
ok(pets.of("1") == [], "and it is not put back in the list")
# it is never added again, whatever happens to it
pets.remember(far, "1", "Dumpling", "Faraway")
ok(pets.of("1") == [], "even a new name tag does not bring a removed pet back")

# nothing about the pet is kept
pets, life, plugin, dim, owner = make()
a = pet(pets, dim, DUMPLING, "Dot", 6.0, 6.0)
pid = pets.pid_of(a)
life.fun_of(pid); life.fam_of(pid)
pets.remove_pet(owner, pid)
ok(pid not in life.fun and pid not in life.famdata and pid not in pets.seen, "its feelings and home are forgotten too")
ok(pets.db.execute("SELECT COUNT(*) FROM pet_book").fetchone()[0] == 0, "no row is left in the pet book")

print("\nfailures:", fails)
print("all passed" if not fails else "SOME FAILED")
raise SystemExit(1 if fails else 0)
