"""Build jobs in game (construction.py): the hired crew's access to the plot (plots.py), and the /business > Build jobs pages.
Stand-ins for Endstone and the website. Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_construction.py"""
import json
import os
import sys
import types

fails = 0


def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)


NS = types.SimpleNamespace


class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []

    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click))

    def tap(self, player, word):
        next(b for t, b in self.buttons if word in t)(player)

    def has(self, word):
        return any(word in t for t, _ in self.buttons)


endstone = types.ModuleType("endstone")
form_mod = types.ModuleType("endstone.form")
form_mod.ActionForm = form_mod.ModalForm = Form
form_mod.Dropdown = form_mod.TextInput = form_mod.Toggle = lambda *a, **k: a
event_mod = types.ModuleType("endstone.event")
event_mod.PlayerInteractEvent = NS(Action=NS(RIGHT_CLICK_BLOCK=1, RIGHT_CLICK_AIR=2, LEFT_CLICK_BLOCK=3))
sys.modules.update({"endstone": endstone, "endstone.form": form_mod, "endstone.event": event_mod})
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import construction as CON   # noqa: E402
from endstone_galaxylink.plots import Plots           # noqa: E402
from endstone_galaxylink.towns import Towns           # noqa: E402


class Player:
    is_op = is_sneaking = False

    def __init__(self, name, xuid, x=5.5, z=5.5):
        self.name, self.xuid, self.unique_id, self.got, self.forms, self.pops = name, xuid, name, [], [], []
        self.location, self.dimension = NS(x=x, y=64, z=z), WORLD
        self.inventory = NS(item_in_main_hand=None)

    def send_message(self, m):
        self.got.append(m)

    def send_popup(self, m):
        self.pops.append(m)

    def send_form(self, f):
        self.forms.append(f)


class World:
    name = "Overworld"

    def __init__(self):
        self.blocks = {}

    def get_block_at(self, x, y, z):
        return NS(type=self.blocks.get((x, y, z), "minecraft:air"), x=x, y=y, z=z, dimension=self)


WORLD = World()


class Eco:
    def __init__(self):
        self.cfg = {}

    def get_config(self, k):
        return self.cfg.get(k)

    def set_config(self, k, v):
        self.cfg[k] = json.loads(json.dumps(v))


class Biz:
    def __init__(self):
        self.posts, self.answers = [], {}

    def ask(self, player, method, path, data, done, busy=True):
        done(player, self.answers[path])

    def failed(self, player, a):
        return not a.get("ok", True)

    def act(self, player, path, data, then=None):
        self.posts.append((path, data))
        if path.endswith(("/approve", "/leave")):
            then(player)

    def open(self, player):
        pass


trips, refreshed = [], []
eco = Eco()
plugin = NS(economy=eco, bank=NS(refresh_soon=lambda: refreshed.append(1)), business=Biz(), gps=NS(go=lambda p, place: trips.append(place), plot_place=lambda p: ("plot", p["id"]), spot_place=lambda label, s: ("spot", s["x"])))
plots = Plots.__new__(Plots)
plots.plugin, plots._index = plugin, None
PLOT = {"id": 7, "kind": "plot", "owner": "c1", "owner_name": "Cleo", "dim": "Overworld", "x1": 0, "x2": 15, "z1": 0, "z2": 15, "top": 320}
AREA = {"id": 8, "kind": "area", "dim": "Overworld", "x1": 40, "x2": 50, "z1": 0, "z2": 15, "top": 320}
plots.plots = {7: PLOT, 8: AREA}
towns = Towns.__new__(Towns)
towns.towns, towns.by_xuid = {}, {}
plugin.plots, plugin.towns = plots, towns
con = plugin.construction = CON.Construction(plugin)
SITE = [{"job": 3, "title": "House", "company": "Bob Builds", "plot": "7", "client": "c1", "crew": ["b1", "w1"]}]
owner, worker, stranger = Player("Cleo", "c1"), Player("Will", "w1"), Player("Sam", "s1")


def brk(p, x, y, z, allowed_hook=True):
    e = NS(player=p, block=WORLD.get_block_at(x, y, z), is_cancelled=False)
    plots.on_break(e)
    if not e.is_cancelled:
        con.on_broken(e.block)
        WORLD.blocks.pop((x, y, z), None)
    return not e.is_cancelled


def put(p, t, x, y, z):
    e = NS(player=p, block_replaced=WORLD.get_block_at(x, y, z), block_placed_state=NS(type=t), is_cancelled=False)
    plots.on_place(e)
    if not e.is_cancelled:
        WORLD.blocks[(x, y, z)] = t
    return not e.is_cancelled


def use(p, x, y, z, item=None):
    e = NS(player=p, action=1, has_item=item is not None, item=NS(type=NS(id=item), item_meta=NS(has_lore=False, lore=None)) if item else None, has_block=True,
           block=WORLD.get_block_at(x, y, z), block_face=None, is_cancelled=False)
    plots.on_interact(e)
    return not e.is_cancelled


# ---------- the site ----------
ok(not put(worker, "minecraft:stone", 1, 64, 1), "before the job runs, the company can't build on the plot")
con.update(SITE)
ok(put(worker, "minecraft:stone", 1, 64, 1) and brk(worker, 1, 64, 1), "while it runs, its team places and breaks blocks")
ok(not put(stranger, "minecraft:stone", 1, 64, 1), "nobody else can")
ok(not put(worker, "minecraft:stone", 42, 64, 1), "and only on that plot, not in a protected area")
ok(plots.role(worker, PLOT) is None and not plots.may_build(worker, PLOT), "the crew isn't a resident (door locks, signs and animals stay the client's)")

WORLD.blocks[(3, 64, 3)] = "minecraft:chest"
WORLD.blocks[(3, 65, 3)] = "minecraft:frame"
WORLD.blocks[(4, 64, 3)] = "minecraft:wooden_door"
ok(not use(worker, 3, 64, 3) and not brk(worker, 3, 64, 3), "the client's chest can't be opened or broken")
ok(not use(worker, 3, 65, 3) and not brk(worker, 3, 65, 3), "nor an item frame")
ok(use(worker, 4, 64, 3) and use(worker, 1, 64, 1, "minecraft:water_bucket"), "doors and buckets work")
ok(use(owner, 3, 64, 3), "the client still opens their own chest")
ok(put(worker, "minecraft:barrel", 8, 64, 8) and use(worker, 8, 64, 8), "a barrel the crew put down opens for the crew")
ok(eco.cfg["build_boxes"] == {"Overworld:8:64:8": 3}, "and it's remembered over a restart")
ok(brk(worker, 8, 64, 8) and eco.cfg["build_boxes"] == {}, "they can take it away again, and it's forgotten")
ok(put(worker, "minecraft:chest", 2, 64, 3) and not use(worker, 2, 64, 3), "a chest joined to the client's chest stays shut")
brk(owner, 2, 64, 3)
for t in ("minecraft:hopper", "minecraft:piston", "minecraft:sticky_piston"):
    ok(not put(worker, t, 6, 64, 6), f"no {t.split(':')[1]} for the crew")
WORLD.blocks[(9, 64, 9)] = "minecraft:rail"
ok(not use(worker, 9, 64, 9, "minecraft:hopper_minecart"), "no hopper minecarts")
ok(put(worker, "galaxysmp:fridge", 10, 64, 10), "a Fridge goes down")
WORLD.blocks[(10, 65, 10)] = "galaxysmp:fridge"
ok(use(worker, 10, 65, 10), "its top half counts as theirs")

PLOT["owner"] = "s1"
ok(not put(worker, "minecraft:stone", 1, 64, 1), "a plot that was sold closes the site")
PLOT["roommates"] = {"c1": {"name": "Cleo"}}
ok(put(worker, "minecraft:stone", 1, 64, 1), "a roommate can hire a crew")
PLOT.pop("roommates")
PLOT["town"] = 1
town = {"id": 1, "members": ["s1", "c1"], "permits_required": True, "permits": set()}
towns.towns, towns.by_xuid = {1: town}, {"s1": town, "c1": town}
ok(not brk(worker, 1, 64, 1), "a town that asks for permits: no crew before the client has one")
town["permits"] = {("7", "c1")}
ok(brk(worker, 1, 64, 1), "the client's permit covers the crew")
PLOT.pop("town")
PLOT["owner"] = "c1"
con2 = CON.Construction(plugin)
ok(con2.sites == con.sites and con2.boxes == con.boxes, "a restart keeps the sites")
con.update([])
ok(not put(worker, "minecraft:stone", 1, 64, 1) and eco.cfg["build_boxes"] == {}, "when the job is over the crew is out")
con.update([{"plot": None}, "x", {"job": 1}])
ok(con.sites == {}, "bad rows are skipped")

# ---------- the pages ----------
biz = plugin.business
JOB = {"id": 3, "title": "House", "description": "Two floors", "budget": 180000, "days": 14, "place": "plot", "placeName": "A plot", "placeNote": "", "plot": {"id": "7", "label": "Plot 7"}, "where": None,
       "status": "open", "client": {"name": "Cleo"}, "builder": None, "price": None, "note": "", "waiting": 1, "mine": True}
LIST = {"ok": True, "mine": [JOB], "work": [], "open": [JOB, {**JOB, "id": 4, "title": "Bus stop", "mine": False}], "companies": [{"id": 6, "name": "Bob Builds", "builder": True}],
        "rules": {"min": 5000, "max": 100000000, "days": [3, 7, 14, 30, 60]}}
biz.answers["/api/build?lite=1"] = LIST
con.open(owner)
f = owner.forms[-1]
ok(f.has("Post a build job") and f.has("1 plan to answer") and any("1 waiting" in t for t, _ in f.buttons), "the menu shows my build and the open jobs")
f.tap(owner, "Open jobs")
ok(owner.forms[-1].has("Bus stop") and not owner.forms[-1].has("House"), "open jobs leave out my own")
f.tap(owner, "Post a build job")
ok("Plot 7" in str(owner.forms[-1].controls[4]), "the plot they stand in is the first place")
owner.forms[-1].on_submit(owner, json.dumps(["House", "Two floors", "$1800", 2, 0, 0]))
ok(biz.posts[-1] == ("/api/build", {"title": "House", "description": "Two floors", "budget": 180000, "days": 14, "place": "plot", "company": None, "plot": {"id": "7", "label": "Plot 7"},
                                    "where": {"dim": "Overworld", "x": 5, "y": 64, "z": 5}}), "posting sends the job with the plot")
owner.forms[-1].on_submit(owner, json.dumps(["House", "", "10", 2, 0, 1]))
ok(len(biz.posts) == 1 and "budget" in owner.got[-1], "a budget that's too small is refused")
con.post_form(stranger, {**LIST, "companies": []})
ok("Plot 7" not in str(stranger.forms[-1].controls[4]) and len(stranger.forms[-1].controls) == 5, "someone else's plot isn't offered")

PLAN = {"id": 9, "company": {"id": 6, "name": "Bob Builds"}, "text": "Red brick", "price": 165000, "days": 8, "version": 2, "status": "sent", "note": "", "images": [], "stars": 5, "done": 0,
        "stages": [{"name": "Foundation", "cents": 40000}, {"name": "Roof", "cents": 125000}]}
biz.answers["/api/build/3"] = {"ok": True, "job": JOB, "client": True, "plans": [PLAN], "stages": [], "companies": [], "can": {"cancel": True}, "paper": None}
con.job(owner, 3)
f = owner.forms[-1]
ok(f.has("Bob Builds") and f.has("Take it down") and not f.has("Send a plan"), "the client sees the plans")
f.tap(owner, "Take me there")
ok(trips == [("plot", 7)], "GPS goes to the plot")
f.tap(owner, "Bob Builds")
f = owner.forms[-1]
ok("$1,650" in f.content and "Foundation" in f.content, "the plan shows its price and stages")
f.tap(owner, "Approve this plan")
ok(len(biz.posts) == 1 and "$1,650" in owner.forms[-1].content and "chests" in owner.forms[-1].content, "approving asks first")
owner.forms[-1].tap(owner, "Approve and hire")
ok(biz.posts[-1] == ("/api/build/3/plans/9/approve", {"version": 2}), "and approves the version they read")
ok(refreshed == [1], "the crew can start right away, without waiting for the next refresh")
f.tap(owner, "Ask for changes")
owner.forms[-1].on_submit(owner, json.dumps(["Bigger garden"]))
ok(biz.posts[-1] == ("/api/build/3/plans/9/changes", {"note": "Bigger garden"}), "asking for changes")

boss = Player("Bob", "b1")
biz.answers["/api/build/3"] = {"ok": True, "job": {**JOB, "mine": False}, "client": False, "plans": [], "stages": [], "companies": [{"id": 6, "name": "Bob Builds"}], "can": {"plan": True}, "paper": None}
con.job(boss, 3)
boss.forms[-1].tap(boss, "Send a plan")
boss.forms[-1].on_submit(boss, json.dumps(["Red brick", "1650", "8", "Foundation, Roof"]))
ok(biz.posts[-1] == ("/api/build/3/plans", {"company": 6, "text": "Red brick", "price": 165000, "days": 8, "stages": ["Foundation", "Roof"]}), "a plan sends its stage names")
n = len(biz.posts)
boss.forms[-1].on_submit(boss, json.dumps(["Red brick", "1900", "8", "Foundation"]))
ok(len(biz.posts) == n and "budget" in boss.got[-1], "a price over the budget is refused")
con.plan_form(boss, biz.answers["/api/build/3"], {"id": 6, "name": "Bob Builds"}, PLAN)
boss.forms[-1].on_submit(boss, json.dumps(["Red brick, big garden", "1650", "8", "Foundation, Roof"]))
ok(biz.posts[-1][1]["stages"] == PLAN["stages"], "a new version with the same price keeps the amounts of each stage")

running = {**JOB, "status": "building", "price": 165000, "builder": {"id": 6, "name": "Bob Builds"}, "deadlineAt": "2027-01-01T10:00:00Z"}
STAGES = [{"id": 20, "name": "Foundation", "cents": 40000, "status": "submitted", "note": "Look", "answer": ""}, {"id": 21, "name": "Roof", "cents": 125000, "status": "next", "note": "", "answer": ""}]
biz.answers["/api/build/3"] = {"ok": True, "job": running, "client": True, "plans": [PLAN], "stages": STAGES, "companies": [], "can": {"review": True, "extend": True, "problem": True}, "paper": None}
con.job(owner, 3)
f = owner.forms[-1]
ok("Ready to check" in f.content and "Bob Builds: Look" in f.content and "1/1" in f.content, "a running job shows its stages")
f.tap(owner, "Approve")
ok(biz.posts[-1] == ("/api/bank/contracts/20/review", {"approve": True}), "approving a stage pays it")
f.tap(owner, "Needs more work")
owner.forms[-1].on_submit(owner, json.dumps(["Holes"]))
ok(biz.posts[-1] == ("/api/bank/contracts/20/review", {"approve": False, "reason": "Holes"}), "or it goes back with a reason")
f.tap(owner, "Give more time")
owner.forms[-1].on_submit(owner, json.dumps(["7"]))
ok(biz.posts[-1] == ("/api/build/3/extend", {"days": 7}), "more time")
STAGES[0]["status"] = "accepted"
biz.answers["/api/build/3"].update(client=False, builder=True, can={"submit": True, "leave": True, "problem": True}, plans=[], paper={"ok": False, "text": "A permit is needed."})
con.job(boss, 3)
f = boss.forms[-1]
ok("A permit is needed." in f.content and f.has("is finished"), "the company sees the permit and the finish button")
f.tap(boss, "is finished")
boss.forms[-1].on_submit(boss, json.dumps([""]))
ok(biz.posts[-1] == ("/api/bank/contracts/20/submit", {"note": ""}), "finishing a stage needs no note")
f.tap(boss, "Leave the job")
boss.forms[-1].tap(boss, "Leave")
ok(biz.posts[-1][0] == "/api/build/3/leave", "leaving asks first")

print("\nALL PASS" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)
