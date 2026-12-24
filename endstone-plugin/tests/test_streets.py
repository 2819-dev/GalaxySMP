"""Street signs, addresses and GPS: names, house numbers, addresses in chat, the way there, and a sign from placing to taking
down, with stand-ins for Endstone.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_streets.py"""
import json
import os
import re
import sqlite3
import sys
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, "..", "src", "endstone_galaxylink")
mod = lambda n: sys.modules.setdefault(n, types.ModuleType(n))
mod("endstone")
form_mod, ev_mod, inv_mod = mod("endstone.form"), mod("endstone.event"), mod("endstone.inventory")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click, icon))
class Control:
    def __init__(self, *a, **k):
        self.a = a
form_mod.ActionForm = form_mod.ModalForm = Form
form_mod.Dropdown = form_mod.Slider = form_mod.Toggle = form_mod.TextInput = Control
class PlayerInteractEvent:
    Action = types.SimpleNamespace(RIGHT_CLICK_BLOCK=1, LEFT_CLICK_BLOCK=2)
ev_mod.PlayerInteractEvent = PlayerInteractEvent
class ItemStack:
    def __init__(self, id, n=1):
        self.type, self.amount = types.SimpleNamespace(id=id), n
inv_mod.ItemStack = ItemStack
pkg = types.ModuleType("endstone_galaxylink"); pkg.__path__ = [src]; sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import streets as S, gps as G

# ---------- the packs agree with the plugin ----------
root = os.path.join(here, "..", "..")
ent = json.load(open(os.path.join(root, "behavior-pack/src/entities/street_blade.json")))["minecraft:entity"]
ce = json.load(open(os.path.join(root, "resource-pack/src/entity/street_blade.entity.json")))["minecraft:client_entity"]["description"]
used = {e for n, x in ((S.GLYPHS[:18], ""), (S.GLYPHS[18:36], "st"), (S.GLYPHS[36:], "ave")) for e in S.Streets.letters(n, x)}
used |= {S.Streets.letters("A", k)[-1] for k in S.ENDINGS}
ok(used <= set(ent["events"]), "every letter and ending has its event in the blocks pack")
ok(len(ent["description"]["properties"]) <= 32, "no more than 32 numbers on one entity (Bedrock's limit)")
ok(all(os.path.exists(os.path.join(root, "resource-pack/src", t + ".png")) for t in ce["textures"].values()), "every picture is in the icons pack")
try:
    sys.path.insert(0, os.path.join(root, "resource-pack"))
    import draw_street_signs as D
    ok(D.GLYPHS == S.GLYPHS and D.SFX == S.SFX and D.SLOTS == S.SLOTS, "letters and endings are in the same order as the pictures")
except ImportError as e:
    print("SKIP the pictures (", e, ")")
ok(not os.path.exists(os.path.join(root, "behavior-pack/src/recipes/street_sign.json")), "the street sign has no recipe")

# ---------- names ----------
ok(S.clean_name("galaxy", "ave") == ("Galaxy", "ave"), "a name gets its capital")
ok(S.clean_name("5th Avenue", "st") == ("5th", "ave"), "an ending typed with the name is understood")
ok(S.clean_name("Broadway", "") == ("Broadway", "") and S.full_name("Broadway", "") == "Broadway", "Broadway needs no ending")
def refused(t):
    try:
        S.clean_name(t, "st")
    except ValueError:
        return True
ok(refused("") and refused("x" * 19) and refused("Straße") and refused("--"), "empty, long and odd names are refused")

# ---------- finding addresses ----------
known = {"123 galaxy ave", "7 broadway", "12 ohare pkwy", "5 w 42 st"}
f = lambda t: [(t[a:b], k, u) for a, b, k, u in S.find_addresses(t, known)]
ok(f("come to 123 Galaxy Avenue, apt 2b!") == [("123 Galaxy Avenue, apt 2b", "123 galaxy ave", "2B")], "long endings and apartments")
ok(f("meet at 7 broadway. or 12 O'Hare Parkway") == [("7 broadway", "7 broadway", ""), ("12 O'Hare Parkway", "12 ohare pkwy", "")], "two in one message")
ok(f("5 W. 42 St") == [("5 W. 42 St", "5 w 42 st", "")], "numbers in the street name")
ok(f("I live at 42 Maple Street and have 123 diamonds") == [], "a street that isn't ours is not an address")

# ---------- the way ----------
def street(name, sfx, axis, pts, o=0):
    return {"key": S.street_key(name, sfx), "name": name, "sfx": sfx, "dim": "Overworld", "axis": axis, "pts": pts, "o": o}
gal, main = street("Galaxy", "ave", "x", [(0, 0), (200, 0)]), street("Main", "st", "z", [(200, 0), (200, 200)])
way = G.find_way([gal, main], (0, 5), (210, 150))
ok([w[0] for w in way] == ["Galaxy Ave", "Main St", None] and way[0][1:] == (200, 0), "the way follows Galaxy Ave, then Main St, then to the door")
ok(G.next_text((0, 0), way) == "then right onto Main St", "going east, south is to the right")
ok(G.find_way([gal, main], (0, 0), (0, 5000)) == [(None, 0, 5000)] and G.find_way([], (0, 0), (9, 9)) == [(None, 9, 9)], "no street that helps: straight there")
ok(G.arrow(0, (0, 0), (0, 10)) == "↑" and G.arrow(0, (0, 0), (-10, 0)) == "→" and G.arrow(90, (0, 0), (10, 0)) == "↓", "arrows (0 looks south, west is to the right)")
ok(S.house_number(gal, 0, 10) % 2 == 1 and S.house_number(gal, 0, -10) % 2 == 0 and S.house_number(gal, 80, 10) > S.house_number(gal, 0, 10), "odd on one side, even on the other, rising along the street")

# ---------- a world ----------
class Block:
    def __init__(self, d, x, y, z):
        self.dimension, self.x, self.y, self.z = d, x, y, z
    k = property(lambda self: (self.x, self.y, self.z))
    type = property(lambda self: self.dimension.w.get(self.k, ("minecraft:air", {}))[0])
    data = property(lambda self: types.SimpleNamespace(block_states=self.dimension.w.get(self.k, ("", {}))[1]))
    def set_data(self, d, physics=True):
        self.dimension.w[self.k] = d
class Dim:
    name = "Overworld"
    loaded_chunks = [types.SimpleNamespace(x=x, z=z) for x in range(-20, 21) for z in range(-20, 21)]
    actors = []
    def __init__(self):
        self.w = {}
    def get_block_at(self, x, y, z):
        return Block(self, x, y, z)
dim = Dim()
class Player:
    def __init__(self, name, xuid, op=False):
        self.name, self.xuid, self.unique_id, self.is_op, self.is_sneaking, self.is_valid, self.dimension = name, xuid, name, op, False, True, dim
        self.msgs, self.forms, self.tips, self.items = [], [], [], []
        self.location = types.SimpleNamespace(x=0.0, y=70.0, z=5.0, yaw=0.0)
        self.inventory = types.SimpleNamespace(add_item=lambda s: self.items.append(s.type.id) or {})
    def send_message(self, m): self.msgs.append(m)
    def send_form(self, f): self.forms.append(f)
    def send_tip(self, t): self.tips.append(t)
    def play_sound(self, *a): pass
    def spawn_particle(self, *a): pass
hillel, bob = Player("Hillel", "1"), Player("Bob", "2")
players, tasks, lines, conf, sent = [hillel, bob], [], [], {}, []
server = types.SimpleNamespace(online_players=players, command_sender=None, level=types.SimpleNamespace(dimensions=[dim]), get_player=lambda u: next((q for q in players if q.name == u), None),
    create_block_data=lambda b, s=None: (b, dict(s or {})), dispatch_command=lambda who, line: lines.append(line),
    scheduler=types.SimpleNamespace(run_task=lambda pl, fn, delay=0, period=0: tasks.append(fn)))
def run():
    while tasks:
        tasks.pop(0)()
mk = lambda i, x, z, **k: {"id": i, "dim": "Overworld", "kind": "plot", "x1": x, "x2": x + 15, "z1": z, "z2": z + 15, "y0": 64, "top": 200, "bottom": -64, **k}
P = {1: mk(1, 20, 6, owner="1", owner_name="Hillel"), 2: mk(2, 20, -22, owner="2", owner_name="Bob", shop=True, name="Bob's Bagels"), 3: mk(3, 20, 300),
     4: mk(4, 60, 6, apt=True, bottom=64, top=68), 5: mk(5, 60, 6, apt=True, bottom=69, top=73), 6: mk(6, -400, -400, kind="area", name="City Hall")}
def at(d, x, y, z):
    return next((p for p in P.values() if p["x1"] <= x <= p["x2"] and p["z1"] <= z <= p["z2"] and p["bottom"] <= y <= p["top"]), None)
plots = types.SimpleNamespace(plots=P, at=at, at_player=lambda p: at("", int(p.location.x), int(p.location.y), int(p.location.z)), may_build=lambda p, pl: pl is None or pl.get("owner") == p.xuid,
    _owns=lambda p, i: P[i].get("owner") == p.xuid, label=lambda p: p.get("name") or f"Plot {p['id']}", kind_word=lambda p: "plot")
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE homes (xuid TEXT, name TEXT, data TEXT)")
eco = types.SimpleNamespace(db=db, get_config=lambda k: conf.get(k), charge=lambda p, c, w="": True)
voice = types.SimpleNamespace(ws=object(), send_json=sent.append)
plugin = types.SimpleNamespace(server=server, economy=eco, plots=plots, _voice=voice, warps=None, logger=types.SimpleNamespace(warning=lambda m: print("WARN", m)),
    chatfilter=types.SimpleNamespace(bad_spans=lambda t: [(0, 1)] if "darn" in t.lower() else []), phone=types.SimpleNamespace(has_phone=lambda p: True, home=None, shop=None))
st = plugin.streets = S.Streets(plugin)
gp = plugin.gps = G.Gps(plugin)
def event(p, x, y, z, right=True):
    b = dim.get_block_at(x, y, z)
    return types.SimpleNamespace(player=p, block=b, block_replaced=b, has_block=True, has_item=False, action=1 if right else 2, is_cancelled=False)
def click(p, word):
    next(b for b in p.forms[-1].buttons if word in b[0])[1](p)
def place(x, z, a, sa, b="", sb="st", high=3, facing="south", p=hillel):
    dim.w[(x, 64, z)] = (S.ITEM, {S.FACING: facing})
    st.on_placed(event(p, x, 64, z)); run()
    p.forms[-1].on_submit(p, json.dumps([a, S.ORDER.index(sa), b, S.ORDER.index(sb), high])); run()

place(0, 0, "galaxy", "ave", "Main", "st")
ok([dim.w[(0, y, 0)][0] for y in (64, 65, 66)] == [S.POLE] * 3 and (0, 67, 0) not in dim.w, "the pole goes up three blocks")
summons = [l for l in lines if " summon " in l]
ok(len(summons) == 2 and " 0.5 67.000 0.5 0 0 " in summons[0] and " 0.5 67.475 0.5 90 0 " in summons[1], "two blades, one across the other, on top of the pole")
ok(sum("event entity" in l and "_a]" in l for l in lines) == 7, "one event per letter, and one for AVE")
ok(st.streets["galaxy ave"]["axis"] == "x" and st.streets["main st"]["axis"] == "z", "the street runs the same way as its blade")
one, two = st.of_plot(P[1]), st.of_plot(P[2])
ok(one and one.endswith("Galaxy Ave") and int(one.split()[0]) % 2 == 1 and int(two.split()[0]) % 2 == 0, f"plots next to it got addresses ({one}; {two})")
ok(st.of_plot(P[3]) is None and st.of_plot(P[6]) is None, "plots far away and protected areas didn't")
ok(st.of_plot(P[4]).endswith("Apt 1") and st.of_plot(P[5]).endswith("Apt 2") and st.of_plot(P[4]).split(",")[0] == st.of_plot(P[5]).split(",")[0], "apartments in one building share a number")

for bad, why in (("darn", "isn't allowed"), ("", "Type a street name")):
    place(50, 0, bad, "st")
    ok(why in hillel.msgs[-1] and (50, 65, 0) not in dim.w, f"refused: {why}")
place(50, 0, "Main", "st", "Main", "st")
ok("different names" in hillel.msgs[-1], "a corner needs two streets")
st.JOIN, S.JOIN = 512, 30
place(50, 0, "Galaxy", "ave")
ok("somewhere else" in hillel.msgs[-1], "one Galaxy Ave per area")
S.JOIN = 512
place(100, 2, "Galaxy", "ave")
ok(len(st.streets["galaxy ave"]["pts"]) == 2 and st.of_plot(P[1]) == one, "a second sign makes the street longer, and addresses stay the same")

# taps, breaking, explosions
e = event(bob, 0, 65, 0); st.last.clear()
ok(st.on_interact(e) and e.is_cancelled and "Galaxy Ave and Main St" in bob.msgs[-1], "tapping someone's sign says its names")
e = event(bob, 0, 65, 0)
ok(st.on_break(e) and e.is_cancelled and not st.on_break(event(bob, 5, 65, 0)), "a pole can't be broken")
e = types.SimpleNamespace(is_cancelled=False, block_list=[dim.get_block_at(0, 64, 0)]); st.on_explode(e)
ok(e.is_cancelled, "or blown up")

# changing an address
st.plot_form(hillel, 1)
hillel.forms[-1].on_submit(hillel, json.dumps([0, two.split()[0], False]))
ok("is taken" in hillel.msgs[-1], "a number that's taken is refused")
hillel.forms[-1].on_submit(hillel, json.dumps([0, "123", False]))
ok(st.of_plot(P[1]) == "123 Galaxy Ave", "the owner can pick a number")
n = len(bob.forms); st.plot_form(bob, 1)
ok(len(bob.forms) == n, "nobody else can")

# chat
e = types.SimpleNamespace(message="come to 123 galaxy avenue", player=hillel, is_cancelled=False)
st.on_chat(e); run()
ok("§a123 galaxy avenue§r" in e.message and "/gps" in bob.msgs[-1], "an address in chat is green, with a hint")
gp.command(bob)
ok(any("123 Galaxy Ave" in b[0] and "Hillel wrote it" in b[0] for b in bob.forms[-1].buttons), "/gps offers the address from chat")

# GPS
click(bob, "123 Galaxy Ave")
gp.tick()
ok("Bob" in gp.trips and "123 Galaxy Ave" in bob.tips[-1] and "blocks" in bob.tips[-1], "a trip shows the way: " + re.sub("§.", "", bob.tips[-1]).replace("\n", " / "))
bob.location.x, bob.location.z = 25.0, 10.0
gp.tick()
ok("Bob" not in gp.trips and "arrived" in bob.msgs[-1], "and says when you're there")
bob.location.x, bob.location.z = 0.0, 5.0
gp.command(hillel, ["bob's bagels"])
ok(gp.trips["Hillel"]["label"] == "Bob's Bagels", "a shop is found by its name")
gp.command(hillel, ["stop"]); ok(not gp.trips, "/gps stop ends it")
gp.command(bob, ["99999", "Nowhere", "St"]); ok("Nothing found" in bob.forms[-1].title, "an unknown address says so")
conf["spawn"] = {"dim": "Overworld", "x": 0, "y": 64, "z": 0}
gp.places(bob)
names = " ".join(b[0] for b in bob.forms[-1].buttons)
ok("Bagels" in names and "City Hall" in names and "Spawn" in names and "Plot 1" not in names, "lists have shops, landmarks and spawn, but no private homes")
gp.street_list(bob); gp.my_places(bob)
ok(bob.forms[-1].title, "the other pages open")
gp.home(bob); ok(not any("sign" in b[0].lower() for b in bob.forms[-1].buttons), "GPS doesn't offer street signs")
given = []; was, S.money.give = S.money.give, lambda p, i: given.append(p)
bob.is_op, hillel.is_op = False, True
st.command(bob); ok(not given and "Only admins" in bob.msgs[-1], "a player can't get a street sign")
plugin.roads = types.SimpleNamespace(menu=st.give_sign)
st.command(hillel); ok(given == [hillel], "an admin gets one with /street")
S.money.give, hillel.is_op = was, False
dim.w[(70, 64, 70)] = (S.ITEM, {S.FACING: "south"})
e = event(bob, 70, 64, 70); ok(st.on_break(e) and e.is_cancelled, "a player can't pick up an admin's unnamed sign")
bob.is_op = True; ok(not st.on_break(event(bob, 70, 64, 70)), "an admin can"); bob.is_op = False; del dim.w[(70, 64, 70)]

# unlisted, and the website
st.plot_form(hillel, 1); hillel.forms[-1].on_submit(hillel, json.dumps([0, "123", True]))
ok(st.lookup(bob, "123 Galaxy Ave") == [] and len(st.lookup(hillel, "123 Galaxy Ave")) == 1, "an unlisted address is found only by its owner")
st.tick()
m = sent[-1]; row = next(r for r in m["addresses"] if r["a"] == "123 Galaxy Ave")
ok(m["type"] == "streets" and "x" not in row and any(r.get("p") and r["l"] == "Bob's Bagels" for r in m["addresses"]), "the website gets the streets, and no spot for an unlisted one")
k = len(sent); st.tick(); ok(len(sent) == k, "and only when something changed")

# a spot that isn't a plot
bob.location.x, bob.location.z = -30.0, 3.0
st.here_form(bob); bob.forms[-1].on_submit(bob, json.dumps([0, "9", False, "Old Oak"]))
ok(any(a.get("label") == "Old Oak" for a in st.adr.values()) and "9 Galaxy Ave" in bob.msgs[-1], "a build outside of plots can have an address")

# rename and take down
sid = st.cells[("Overworld", 0, 64, 0)]
st.last.clear(); st.on_interact(event(hillel, 0, 64, 0)); click(hillel, "Change")
hillel.forms[-1].on_submit(hillel, json.dumps(["Galaxy", S.ORDER.index("ave"), "Maple", 0, 1])); run()
ok("maple st" in st.streets and "main st" not in st.streets and dim.w[(0, 65, 0)][0] == "minecraft:air", "renaming the cross street and a shorter pole")
again = S.Streets(plugin)
ok(again.streets == st.streets and again.known == st.known, "everything is there after a restart")
had = hillel.items.count(S.ITEM)
for n, i in enumerate(list(st.signs)):
    hillel.is_op = n > 0
    st.take_down(hillel, i); run()
ok(not st.signs and not st.cells and hillel.items.count(S.ITEM) - had == 1 and dim.w[(0, 64, 0)][0] == "minecraft:air", "signs come down; only an admin gets the item back")
ok(st.of_plot(P[1]) is None and len(st.adr) >= 5, "no street, no address (kept for when the sign comes back)")
print("\nFAILED" if fails else "\nall good", fails or "")
sys.exit(1 if fails else 0)
