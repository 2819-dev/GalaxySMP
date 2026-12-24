"""The /pet command (bring named pets to you). Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_pets.py"""
import re
import sqlite3
import types

import endstone.form
import endstone.level

from endstone_galaxylink import pets as P
from endstone_galaxylink.penguins import Penguins, OWNER_TAG, NAME_TAG

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)
plain = lambda s: re.sub("§.", "", s or "")
def tap(form, text):
    """Presses the button of a form whose label has this text. Returns the label."""
    for label, fn in form.buttons:
        if text.lower() in plain(label).lower():
            fn(p1_for_taps[0])
            return label
    raise AssertionError(f"no button {text!r} in {[plain(b[0]) for b in form.buttons]}")
def has(form, text): return any(text.lower() in plain(b[0]).lower() for b in form.buttons)
p1_for_taps = [None]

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

endstone.level.Location = Loc        # the real one only takes a real world
endstone.form.ActionForm = Form

class Actor:
    _n = 0
    def __init__(s, kind, dim, x, y, z, owner=None, pid=None, name=""):
        Actor._n += 1
        s.id, s.type, s.dimension, s.location = Actor._n, kind, dim, Loc(dim, x, y, z)
        s.is_valid, s.name_tag, s.tags = True, name, set()
        if owner:
            s.tags.add(OWNER_TAG + str(owner)); s.tags.add(NAME_TAG + "Owner")
        if pid:
            s.tags.add(P.PID_TAG + pid)
    scoreboard_tags = property(lambda s: set(s.tags))
    def add_scoreboard_tag(s, t): s.tags.add(t)
    def remove_scoreboard_tag(s, t): s.tags.discard(t)
    def teleport(s, loc): s.location, s.dimension = loc, loc.dimension
class Dim:
    def __init__(s, name="Overworld"):
        s.name, s.actors = name, []
class Player:
    def __init__(s, name, xuid, dim, x=500.0, z=500.0):
        s.name, s.xuid, s.unique_id, s.dimension, s.is_valid = name, str(xuid), f"u{xuid}", dim, True
        s.location, s.sent, s.forms = Loc(dim, x, 64.0, z, yaw=0.0), [], []
    def send_message(s, m): s.sent.append(plain(m))
    def send_form(s, f): s.forms.append(f)
    def said(s, text): return any(text in m for m in s.sent)
class Server:
    def __init__(s, dims):
        s.level = types.SimpleNamespace(dimensions=dims)
        s.command_sender, s.lines, s.tasks, s.online_players, s.accept = object(), [], [], [], True
        s.scheduler = types.SimpleNamespace(run_task=lambda plugin, fn, delay=0, period=0: s.tasks.append((delay, fn)))
    def dispatch_command(s, sender, line):
        s.lines.append(line); return s.accept
    def run_tasks(s):
        todo, s.tasks = s.tasks, []
        for _, fn in todo:
            fn()
def make():
    over, nether = Dim("Overworld"), Dim("Nether")
    server = Server([over, nether])
    hearts = []
    spawn = {"kind": "area", "name": "Spawn", "dim": "Overworld", "x1": -50, "x2": 50, "z1": -50, "z2": 50}
    plugin = types.SimpleNamespace(
        economy=types.SimpleNamespace(db=sqlite3.connect(":memory:")), server=server, _voice=None,
        logger=types.SimpleNamespace(warning=lambda m: print("WARN", m)),
        penguins=types.SimpleNamespace(spawns=lambda: [spawn], inside=Penguins.inside, hearts=lambda a: hearts.append(a)),
        teleports=types.SimpleNamespace(in_minigame=lambda p: getattr(p, "minigame", False)))
    pets = P.Pets(plugin)
    return pets, plugin, over, nether, hearts

def tame(pets, dim, kind, name, x, z, xuid="1", pid=None):
    a = Actor(kind, dim, x, 64.0, z, owner=xuid, pid=pid)
    dim.actors.append(a)
    pets.remember(a, xuid, P.OWNABLE[kind][0], name)
    pets.plugin.server.run_tasks()      # a tick later the pet's id tag is written
    return a

from endstone_galaxylink.penguins import PENGUIN, DUMPLING, BLUB

# ---------- names ----------
ok(P.clean_name("  Bub§cbles!! ") == "Bubbles!!", "name cleaning drops color codes")
pets, plugin, over, nether, hearts = make()
bub = tame(pets, over, BLUB, "Bubbles", 600, 600)
tame(pets, over, DUMPLING, "Bao", 610, 600)
tame(pets, over, PENGUIN, "Allie", 620, 600)
tame(pets, over, PENGUIN, "All", 630, 600)
book = pets.named("1")
ok([p["name"] for p in book] == ["Bubbles", "Bao", "Allie", "All"], "named pets come back in the order they were tamed")
ok([p["name"] for p in pets.pick(book, "bub")] == ["Bubbles"], "a name can be shortened (bub = Bubbles)")
ok([p["name"] for p in pets.pick(book, "ALL")] == ["All"], "an exact name wins over a longer one (All, not Allie)")
ok(pets.pick(book, "zzz") == [] and pets.pick(book, "  ") == [], "no match gives nothing")

# ---------- remembering where pets are ----------
row = pets.db.execute("SELECT dim, x, z FROM pet_book WHERE name = 'Bubbles'").fetchone()
ok(row == ("Overworld", 600.0, 600.0), "taming a pet remembers where it is")
bub.location = Loc(over, 640, 64, 600)
pets.remember(bub, "1", "Blub", "Bubbles Jr")
row = pets.db.execute("SELECT name, x FROM pet_book WHERE name LIKE 'Bubbles%'").fetchone()
ok(row == ("Bubbles Jr", 640.0), "renaming keeps the pet's entry and updates the spot")
before = pets.db.execute("SELECT tamed FROM pet_book WHERE name = 'Bubbles Jr'").fetchone()[0]
pets.remember(bub, "1", "Blub", "Bubbles")
ok(pets.db.execute("SELECT tamed FROM pet_book WHERE name = 'Bubbles'").fetchone()[0] == before, "renaming does not change when it was tamed")

bub.location = Loc(over, 641, 64, 601)
pets.scan()
ok(pets.db.execute("SELECT x FROM pet_book WHERE name = 'Bubbles'").fetchone()[0] == 640.0, "a small step (under 6 blocks) is not saved again")
bub.location = Loc(over, 700, 64, 600)
pets.scan()
ok(pets.db.execute("SELECT x FROM pet_book WHERE name = 'Bubbles'").fetchone()[0] == 700.0, "a scan saves where a pet walked to")
old = Actor(PENGUIN, over, 5, 64, 5, owner="1")
over.actors.append(old)
pets.scan()
ok(pets.db.execute("SELECT COUNT(*) FROM pet_book").fetchone()[0] == 4, "an unnamed pet from before stays out of the list")
tagged = Actor(PENGUIN, over, 700, 64, 700, owner="1", name="Pebble")
over.actors.append(tagged)
pets.scan()
ok(any(p["name"] == "Pebble" for p in pets.named("1")), "a pet named with a name tag is added to the list")
tagged.name_tag = "Stone"
pets.scan()
ok(any(p["name"] == "Stone" for p in pets.named("1")) and not any(p["name"] == "Pebble" for p in pets.named("1")), "renaming with a name tag updates the list")
stray = Actor(PENGUIN, over, 0, 64, 0, owner=None, name="Wild")
over.actors.append(stray)
pets.scan()
ok(not any(p["name"] == "Wild" for p in pets.named("1")), "a wild animal with a name is never added")

# ---------- /pet parsing ----------
pets, plugin, over, nether, hearts = make()
p1 = Player("Alice", 1, over)
pets.command(p1, [])
ok(any("don't have a named pet" in t for t in getattr(p1.forms[-1], "labels", [])), "no pets: a page with a friendly hint")
p1.forms.clear()
bub = tame(pets, over, BLUB, "Bubbles", 600, 600)
bao = tame(pets, over, DUMPLING, "Bao", 610, 600)
pets.command(p1, [])
p1_for_taps[0] = p1
ok(len(p1.forms) == 1 and plain(p1.forms[0].title) == "My Pets" and len(p1.forms[0].buttons) == 6 and has(p1.forms[0], "Bring everyone") and has(p1.forms[0], "Settle in here") and has(p1.forms[0], "Habitat guide"), "/pet opens a list with a Bring everyone button and the habitat guide")
p1.sent.clear()
pets.command(p1, ["list"])
ok(p1.said("Bubbles") and p1.said("Bao"), "/pet list names them")
pets.command(p1, ["nobody"])
ok(p1.said("don't have a pet called nobody"), "an unknown name says so")
p1.forms[0].buttons[1][1](p1)       # the Bubbles button opens its page
page = p1.forms[-1]
ok(plain(page.title) == "Bubbles" and "Fun" in plain(page.content) and "Settled" in plain(page.content) and "Home" in plain(page.content) and "little forever" not in plain(page.content), "tapping a pet in the list opens its page")
ok(bub.location.x == 600, "(it hasn't moved yet)")
page.buttons[0][1](p1)              # Bring Bubbles to me
ok(bub.location.x != 600 and abs(bub.location.x - 500) < 3 and abs(bub.location.z - 500) < 3, "the page's Bring button brings it")
ok("Happy" in p1.forms[0].buttons[1][0], "the list shows each pet's mood")

# ---------- stay little forever ----------
pets, plugin, over, nether, hearts = make()
p1 = Player("Alice", 1, over)
bub = tame(pets, over, BLUB, "Bubbles", 600, 600, pid="b1")
bao = tame(pets, over, DUMPLING, "Bao", 610, 600, pid="b2")
server = plugin.server
server.lines.clear(); server.accept = True
pets.command(p1, ["young", "bubbles"])
ok(any("event entity @e[tag=gsmp_fx] galaxysmp:stay_young" in l for l in server.lines), "'/pet young Bubbles' tells the add-on to keep it a baby")
ok("gsmp_young" in bub.tags and "gsmp_fx" not in bub.tags, "the pet is marked, and the helper tag is gone")
ok(pets.named("1")[0]["young"] is True and p1.said("will stay little forever"), "it is remembered, and the owner is told")
ok(hearts == [bub], "with hearts")
pets.command(p1, [])
p1_for_taps[0] = p1
pets.page(p1, pets.named("1")[0]["id"])
pg = p1.forms[-1]
ok("stays little forever" in plain(pg.content) and has(pg, "grow up"), "its page now says it stays little, and offers to let it grow up")
server.lines.clear(); p1.sent.clear()
tap(pg, "grow up")
ok(any("galaxysmp:grow_now" in l for l in server.lines) and "gsmp_young" not in bub.tags and pets.named("1")[0]["young"] is False, "tapping it lets the pet grow up again")
ok(p1.said("is growing up"), "...and says so")
p1.sent.clear(); server.lines.clear()
pets.command(p1, ["grow", "bao"])
ok(any("grow_now" in l for l in server.lines), "'/pet grow Bao' works from the keyboard too")
pets.command(p1, ["young"])
ok(p1.said("with one pet's name"), "/pet young on its own explains itself")
# a pet that is really called Young
tame(pets, over, PENGUIN, "Young", 620, 600, pid="b3")
p1.sent.clear(); server.lines.clear(); pets.called.clear()
pets.command(p1, ["young"])
ok(not any("stay_young" in l for l in server.lines) and p1.said("Here it comes: Young"), "a pet named Young is still brought by name")
# too far away
far = tame(pets, over, BLUB, "Faraway", 600, -900, pid="b4")
over.actors.remove(far)
p1.sent.clear(); server.lines.clear()
pets.command(p1, ["young", "faraway"])
ok(p1.said("too far away for that") and not server.lines, "a pet that isn't loaded can't be changed (bring it first)")
# an old add-on that doesn't know the event
server.accept = False
p1.sent.clear()
pets.command(p1, ["young", "bao"])
ok(p1.said("newest GalaxySMP add-on") and "gsmp_young" not in bao.tags, "if the server's add-on is too old, the owner is told and nothing is marked")
server.accept = True
# the pet's own tag wins when the list and the game disagree
bao.tags.add("gsmp_young")
pets.scan()
ok([p["young"] for p in pets.named("1") if p["name"] == "Bao"] == [True], "a scan notices a pet that is little forever")
bao.tags.discard("gsmp_young")
pets.scan()
ok([p["young"] for p in pets.named("1") if p["name"] == "Bao"] == [False], "...and one that grew up")
# the naming tip for a baby
bub2 = Actor(BLUB, over, 700, 64, 700, owner="1")
over.actors.append(bub2)
pets.set_name(p1, bub2, "Blub", "Drip", baby=True)
ok(p1.said("keep it little forever") and p1.said("set its home"), "naming a baby points to the home and little-forever buttons")

# ---------- bringing pets that are loaded ----------
pets, plugin, over, nether, hearts = make()
p1 = Player("Alice", 1, over)
bub = tame(pets, over, BLUB, "Bubbles", 600, 600)
bao = tame(pets, over, DUMPLING, "Bao", 610, 600)
tame(pets, over, PENGUIN, "Theirs", 620, 600, xuid="2")
pets.command(p1, ["bubbles"])
d = ((bub.location.x - 500) ** 2 + (bub.location.z - 500) ** 2) ** 0.5
ok(abs(d - 1.8) < 0.05 and bub.location.y == 64.0, "the pet appears 1.8 blocks in front of the player")
ok(p1.said("Here it comes: Bubbles"), "the player is told it's coming")
plugin.server.run_tasks()
ok(hearts == [bub], "hearts float up when it arrives")
ok(pets.db.execute("SELECT x FROM pet_book WHERE name = 'Bubbles'").fetchone()[0] != 600.0, "its new spot is remembered")
p1.sent.clear()
pets.command(p1, ["bao"])
ok(p1.said("Give them a moment") and bao.location.x == 610, "a second call within 8 seconds waits")
pets.called.clear()
pets.command(p1, ["tp", "all"])
ok(abs(bao.location.x - 500) < 3 and abs(bub.location.x - 500) < 3 and p1.said("Here they come"), "'/pet tp all' brings everyone")
fan = sorted([bao.location.x, bub.location.x])
ok(fan[0] != fan[1], "several pets are spread out, not stacked")

# someone else's pet with the same remembered id can't be taken
pets, plugin, over, nether, hearts = make()
p1, p2 = Player("Alice", 1, over), Player("Bob", 2, over, 300, 300)
mine = tame(pets, over, BLUB, "Mine", 600, 600, xuid="1", pid="aaa")
stolen = Actor(BLUB, over, 700, 64, 700, owner="2", pid="aaa")
over.actors.insert(0, stolen)
pets.command(p1, ["mine"])
ok(stolen.location.x == 700 and abs(mine.location.x - 500) < 3, "only the owner's own pet moves")

# ---------- guards ----------
pets, plugin, over, nether, hearts = make()
bub = tame(pets, over, BLUB, "Bubbles", 600, 600)
p1 = Player("Alice", 1, over)
p1.minigame = True
pets.command(p1, ["bubbles"])
ok(p1.said("during a minigame") and bub.location.x == 600, "no calling pets in a minigame")
p1.minigame, p1.sent = False, []
p1.location = Loc(over, 10, 64, 10)
pets.command(p1, ["bubbles"])
ok(p1.said("wait outside spawn") and bub.location.x == 600, "pets are not called into spawn")
ok(str(p1.unique_id) not in pets.called, "a refused call doesn't start the cooldown")
p1.location, p1.sent = Loc(over, 54, 64, 10), []
pets.command(p1, ["bubbles"])
ok(p1.said("wait outside spawn"), "right at spawn's edge is still too close")
p1.location, p1.sent = Loc(over, 60, 64, 10), []
pets.command(p1, ["bubbles"])
ok(abs(bub.location.x - 60) < 3, "a few steps out of spawn it works")

pets, plugin, over, nether, hearts = make()
bub = tame(pets, nether, BLUB, "Bubbles", 60, 60)
p1 = Player("Alice", 1, over)
pets.command(p1, ["bubbles"])
ok(p1.said("is in the Nether") and bub.location.x == 60 and bub.dimension is nether, "a pet in another dimension is not pulled across")

pets, plugin, over, nether, hearts = make()
bub = tame(pets, over, BLUB, "Bubbles", 600, 600)
p1 = Player("Alice", 1, over)
pets.on_shoulder["u1"] = bub.id
pets.command(p1, ["bubbles"])
ok(p1.said("already on your shoulder") and bub.location.x == 600, "a Blub on your shoulder stays put")

# ---------- pets far away (not loaded) ----------
pets, plugin, over, nether, hearts = make()
server = plugin.server
p1 = Player("Alice", 1, over)
bub = tame(pets, over, BLUB, "Bubbles", 600, -200, pid="far1")
over.actors.remove(bub)             # its land unloaded
pets.command(p1, ["bubbles"])
adds = [l for l in server.lines if "tickingarea add" in l]
ok(len(adds) == 1 and adds[0].startswith("execute in overworld run tickingarea add ") and adds[0].endswith(" gx_pet_0 true"), "the pet's land is loaded with a temporary area")
ok(f"{(37 - 1) * 16} 0 {(-13 - 1) * 16}" in adds[0], "the area covers the chunks around the last known spot")
ok(p1.said("Calling Bubbles from far away") and "u1" in pets.fetching, "the player is told it's being fetched")
p1.sent.clear()
pets.command(p1, ["bubbles"])
ok(p1.said("still on their way"), "calling again while waiting is refused")
over.actors.append(bub)             # the area loaded
server.run_tasks()
ok(abs(bub.location.x - 500) < 3 and abs(bub.location.z - 500) < 3 and p1.said("Here it comes: Bubbles"), "once loaded, the pet is brought over")
ok("tickingarea remove gx_pet_0" in server.lines[-1] and not pets.fetching, "the temporary area is removed afterwards")

# never shows up
pets, plugin, over, nether, hearts = make()
server = plugin.server
p1 = Player("Alice", 1, over)
lost = tame(pets, over, BLUB, "Lost", 600, -200, pid="far2")
over.actors.remove(lost)
pets.command(p1, ["lost"])
server.run_tasks()                  # first look: nothing
ok("u1" in pets.fetching and server.tasks, "it looks again a little later")
server.run_tasks()                  # second look: nothing
ok(p1.said("Lost wasn't where it was last seen") and not pets.fetching, "after two looks it gives up and says so")
ok(sum(1 for l in server.lines if "tickingarea remove gx_pet_0" in l) >= 2 and not server.tasks, "the area is removed and nothing keeps running")

# the server refuses the area
pets, plugin, over, nether, hearts = make()
server = plugin.server
p1 = Player("Alice", 1, over)
lost = tame(pets, over, BLUB, "Lost", 600, -200, pid="far3")
over.actors.remove(lost)
server.accept = False
pets.command(p1, ["lost"])
ok(p1.said("too far away to reach") and not pets.fetching and not server.tasks, "if the area can't be loaded, the player is told and nothing waits")

# a pet that was never seen
pets, plugin, over, nether, hearts = make()
p1 = Player("Alice", 1, over)
pets.db.execute("INSERT INTO pet_book (pet_id, xuid, kind, name, tamed) VALUES ('old', '1', 'blub', 'Oldie', 1)")
pets.db.commit()
pets.command(p1, ["oldie"])
ok(p1.said("isn't remembered yet") and not any("tickingarea add" in l for l in plugin.server.lines), "a pet with no known spot asks for one visit")

# two far pets in the same chunk share one area; different chunks use their own
pets, plugin, over, nether, hearts = make()
server = plugin.server
p1 = Player("Alice", 1, over)
for name, x in (("A1", 600), ("A2", 605), ("B1", 3000)):
    a = tame(pets, over, BLUB, name, x, -200, pid=name.lower())
    over.actors.remove(a)
pets.command(p1, ["all"])
ok(len([l for l in server.lines if "tickingarea add" in l]) == 2, "pets in the same chunk share one loaded area")

# ---------- housekeeping ----------
pets, plugin, over, nether, hearts = make()
server = plugin.server
p1 = Player("Alice", 1, over)
a = tame(pets, over, BLUB, "Bubbles", 600, 600)
a.location = Loc(over, 900, 64, 900)
pets.on_quit(p1)
ok(pets.db.execute("SELECT x FROM pet_book WHERE name = 'Bubbles'").fetchone()[0] == 900.0, "when its owner leaves, a pet's last spot is saved")
pets.called["u1"] = 1; pets.fetching.add("u1")
pets.on_quit(p1)
ok("u1" not in pets.called and "u1" not in pets.fetching, "leaving forgets the cooldown and any waiting")
server.lines.clear(); server.online_players = []
pets.tick()
ok(sum(1 for l in server.lines if l.startswith("tickingarea remove gx_pet_")) == P.FETCH_AREAS, "on the first tick, leftover loading areas from a crash are removed")
server.lines.clear()
pets.tick()
ok(not any("tickingarea" in l for l in server.lines), "and only once")

print(f"\n{fails} failed" if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
