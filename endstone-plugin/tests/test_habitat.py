"""Pet habitats: comfort, homes, getting used to a place, and the pet manager. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_habitat.py"""
import re
import sqlite3
import time
import types

import endstone.form
import endstone.level

from endstone_galaxylink import pets as P
from endstone_galaxylink import petlife as L
from endstone_galaxylink import habitat as H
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
class Modal:                         # the real one only accepts real players
    def __init__(s, title="", controls=None, submit_button="", on_submit=None, **k):
        s.title, s.controls, s.on_submit = title, controls or [], on_submit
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


def tap(form, text, who):
    for label, fn in form.buttons:
        if text.lower() in plain(label).lower():
            return fn(who)
    raise AssertionError(f"no button {text!r} in {[plain(b[0]) for b in form.buttons]}")
def has(form, text): return any(text.lower() in plain(b[0]).lower() for b in form.buttons)

def blocks_fn(dim):
    return lambda x, y, z: str(dim.get_block_at(x, y, z).type)

# ---------- reading a spot ----------
dim = World()
dim.fill(-20, 63, -20, 20, 63, 20, "minecraft:stone")
bare_spot = H.sense(blocks_fn(dim), 0, 64, 0)
ok(bare_spot["room"] > 60 and bare_spot["water"] == 0 and bare_spot["trees"] == 0, "a bare floor has room and nothing else")
c0, rows0, tip0 = H.score(PENGUIN, bare_spot)
ok(c0 < 20 and tip0.startswith("Add "), "a bare floor is a poor home for a penguin, and the tip says what to add")
dim.fill(-4, 62, -4, 4, 63, 4, "minecraft:water")
dim.fill(3, 63, -8, 6, 63, 8, "minecraft:packed_ice")
dim.fill(-8, 64, -8, -6, 64, 8, "minecraft:snow_layer")
rich = H.sense(blocks_fn(dim), 0, 64, 0)
ok(rich["water"] >= 5 and rich["ice"] >= 3 and rich["snow"] >= 4, "water, ice and snow are noticed")
c1, rows1, _ = H.score(PENGUIN, rich, fish=2, friends=1)
ok(c1 >= 85, "a pond with ice, snow, fish and a friend is perfect for a penguin")
c2, _, _ = H.score(DUMPLING, rich, fish=2, friends=1)
ok(c2 < c1 and c2 < 50, "...but a dumpling wants grass and trees, not a frozen pond")
ok(H.level_of(c1)[0] == "Perfect" and H.level_of(c0)[0] in ("Bare", "Rough"), "comfort turns into a word")
dim.blocks[(2, 64, 2)] = "minecraft:lava"
hz = H.sense(blocks_fn(dim), 0, 64, 0)
c3, _, tip3 = H.score(PENGUIN, hz, fish=2, friends=1)
ok(hz["hazard"] >= 1 and c3 < c1 and "hurt" in tip3, "lava nearby spoils it and the tip warns about it")
ok(H.score(PENGUIN, rich, 2, 1, hostile=True)[0] < c1, "a monster close by spoils it too")
ok([H.tier_of(n)[0] for n in (0, 25, 60, 95)] == ["New here", "Settling in", "At home", "Totally settled"], "settled-in tiers")
ok([H.tier_index(n) for n in (0, 19.9, 20, 49.9, 50, 79.9, 80, 100)] == [0, 0, 1, 1, 2, 2, 3, 3], "tier numbers")
ok(all(H.habitat_of(k) for k in (PENGUIN, DUMPLING, BLUB)) and H.habitat_of("minecraft:cow") is None, "every pet kind has a natural habitat")
ok(H.bar(50, 10).count("|") == 10 and len(H.describe(rows1)) == len(rows1), "bars and rows draw")

# ---------- a pet gets used to its home ----------
pets, life, plugin, w, owner = make()
w.fill(-4, 62, -4, 4, 63, 4, "minecraft:water")
w.fill(3, 63, -8, 6, 63, 8, "minecraft:packed_ice")
w.fill(-8, 64, -8, -6, 64, 8, "minecraft:snow_layer")
pen = pet(pets, w, PENGUIN, "Pebble", 0, 0)
e = watch(life)["Pebble"]
ok(e.fam["home"] is None and e.fam["settled"] == 0, "a new pet has no home and is new here")
now = time.time()
life.look(e, now)
ok(e.fam["comfort"] is not None and e.fam["comfort"] >= 50, "a first look finds the pond comfortable")
ok(e.fam["home"] is not None and e.fam["home"][4] is False, "so the pet picks the spot as its own home")
ok(owner.said("making it its home"), "and tells its owner")
before = e.fam["settled"]
for i in range(45):
    now += 21
    life.look(e, now)
ok(e.fam["settled"] > before + 20, "each look near a comfortable home makes it feel more settled")
ok(e.fam["tier"] >= 1 and owner.said("getting used to its home"), "it tells its owner when it is getting used to it")
e.fam["settled"] = 60
ok(life.pace(e) < 0.85 and life.loss_factor(e) < 0.7, "a settled pet plays more often and gets bored more slowly")
e.fam["settled"] = 0
ok(life.pace(e) == 1.0, "a new pet plays at the normal pace")
# away from home: it fades slowly
e.fam["settled"] = 60
pen.location = Loc(w, 200.0, 64.0, 200.0)
life.settle(e, 20, 600, pen.location, "Overworld", now)
ok(e.fam["home"][1] != 200.0 and 60 - 3 < e.fam["settled"] < 60, "away from home it fades only a little")
# a barren home does not keep growing
pen.location = Loc(w, e.fam["home"][1], e.fam["home"][2], e.fam["home"][3])
e.fam["settled"] = 40
life.settle(e, 20, 600, pen.location, "Overworld", now)
ok(e.fam["settled"] < 40, "a bare home slowly stops feeling like home")
# a self-picked home moves after a good while somewhere else; a home chosen by the owner never does
e.fam["home"] = ("Overworld", 0.0, 64.0, 0.0, False)
pen.location = Loc(w, 300.0, 64.0, 300.0)
for i in range(31):
    now += 21
    life.settle(e, 80, 21, pen.location, "Overworld", now)
ok(abs(e.fam["home"][1] - 300) < 1, "a pet that is happy somewhere new for ten minutes moves its home there")
e.fam["home"] = ("Overworld", 0.0, 64.0, 0.0, True)
e.away = 0
for i in range(40):
    now += 21
    life.settle(e, 80, 21, pen.location, "Overworld", now)
ok(e.fam["home"][1] == 0.0, "a home the owner chose never moves by itself")
# saved and loaded again
life.flush()
life2 = L.PetLife(pets)
f2 = life2.fam_of(e.pid)
ok(f2["home"] and f2["home"][4] is True and abs(f2["settled"] - round(e.fam["settled"], 1)) < 0.2, "home and settled-in are saved and come back")

# ---------- the pet manager ----------
pets, life, plugin, w, owner = make()
w.fill(-4, 62, -4, 4, 63, 4, "minecraft:water")
pen = pet(pets, w, PENGUIN, "Pebble", 0, 0)
bao = pet(pets, w, DUMPLING, "Bao", 30, 0)
pets.command(owner, [])
menu = owner.forms[-1]
ok(menu.title == "§l§bMy Pets" and has(menu, "Pebble") and has(menu, "Bao") and has(menu, "Bring everyone"), "/pet lists the pets")
ok("Penguin" in plain(menu.buttons[1][0]) and "New here" in plain(menu.buttons[1][0]), "each pet shows its kind, mood and how settled in it is")
tap(menu, "Pebble", owner)
pg = owner.forms[-1]
ok(has(pg, "Bring Pebble") and has(pg, "Set its home") and has(pg, "Habitat") and has(pg, "Rename") and has(pg, "little forever") and not has(pg, "Send Pebble home"),
   "a pet's page has bring, home, habitat, rename and little-forever (and no send-home until it has a home)")
ok("Fun" in plain(pg.content) and "Settled" in plain(pg.content) and "Icy shore" in plain(pg.content), "its card shows Fun, Settled in and its natural habitat")
owner.location = Loc(w, 1.0, 64.0, 1.0)
tap(pg, "Set its home", owner)
ok(owner.said("home is here") and pets.life.fam_of(pets.named("1")[0]["id"])["home"][4], "'Set its home here' makes it the owner's choice")
pets.page(owner, pets.named("1")[0]["id"])
pg = owner.forms[-1]
ok(has(pg, "Send Pebble home") and "Home" in plain(pg.content) and "you chose it" in plain(pg.content), "once it has a home the page shows it and can send it there")
owner.location = Loc(w, 40.0, 64.0, 5.0)
pen.location = Loc(w, 40.0, 64.0, 8.0)
owner.sent.clear()
tap(pg, "Send Pebble home", owner)
ok(abs(pen.location.x - 1.0) < 0.1 and owner.said("is home"), "'Send home' puts the pet at its home")
owner.sent.clear()
pets.command(owner, ["home", "Bao"])
ok(owner.said("Bao's home is here"), "/pet home <name> works from the keyboard")
pets.command(owner, ["home"])
ok(owner.said("with one pet's name"), "/pet home with two pets asks which")
pets.page(owner, pets.named("1")[0]["id"])
tap(owner.forms[-1], "Habitat", owner)
hp = owner.forms[-1]
ok("Icy shore" in plain(hp.title + hp.content) or "Icy shore" in plain(hp.content), "the habitat page names the natural habitat")
ok(has(hp, "Check the spot"), "...and can check the spot you stand on")
tap(hp, "Check the spot", owner)
ok("Where you stand" in plain(owner.forms[-1].content), "checking a spot shows how it suits the pet")
pets.command(owner, ["guide"])
gd = owner.forms[-1]
ok("Penguin" in plain(gd.content) and "Dumpling" in plain(gd.content) and "Blub" in plain(gd.content), "/pet guide explains every habitat")

# renaming
pets.page(owner, pets.named("1")[0]["id"])
sent_forms = []
orig = Player.send_form
tap(owner.forms[-1], "Rename", owner)
rf = owner.forms[-1]
ok(type(rf).__name__ == "Modal" and "Rename" in rf.title, "Rename opens a popup")
pen.location = Loc(w, 1.0, 64.0, 1.0)
rf.on_submit(owner, '["Snowy"]')
ok(pen.name_tag == "Pebble", "the new name is not set inside the popup reply")
plugin.server.run_all()
ok(pen.name_tag == "Snowy" and pets.named("1")[0]["name"] == "Snowy", "...it is set a moment later and saved")

# ---------- naming after taming is applied later, on a fresh look ----------
pets, life, plugin, w, owner = make()
server = plugin.server
w2 = pet(pets, w, DUMPLING, "Existing", 20, 20)
baby = Actor(BLUB, w, 5, 64, 5, owner="1")
pets.remember(baby, "1", "Blub")
pets.ask_name(owner, baby, "Blub")
server.run_all()                       # the popup shows
form = owner.forms[-1]
ok(type(form).__name__ == "Modal", "taming opens the naming popup")
baby.is_valid = False                  # the pet goes away while the player is typing
form.on_submit(owner, '["Dot"]')
server.run_all()
ok(baby.name_tag == "" and owner.said("wandered off"), "a pet that is gone is never touched: the player is told instead")
# a pet that is still there is named a moment later, not inside the form reply
baby2 = Actor(BLUB, w, 6, 64, 6, owner="1")
pets.remember(baby2, "1", "Blub")
pets.ask_name(owner, baby2, "Blub")
server.run_all()
form = owner.forms[-1]
form.on_submit(owner, '["Dot"]')
ok(baby2.name_tag == "", "the name is not set inside the form reply itself")
server.run_all()
ok(baby2.name_tag == "Dot" and any(p["name"] == "Dot" for p in pets.named("1")), "...it is set a moment later, on a fresh look at the pet")

print("\nall passed" if not fails else f"\n{fails} failed")
raise SystemExit(1 if fails else 0)
