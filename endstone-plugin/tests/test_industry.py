"""Galaxy Business industry in game (industry.py): the warehouse door (items in and out, given back when the website says
no), Goods / Licenses / Locations pages, Find a job with the job's form, and the license and street vendor checks used by
gas stations, insurance and Cash Registers (bank.py). Stand-ins for Endstone and the website.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_industry.py"""
import json
import os
import sys
import types

fails = 0


def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)


src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")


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


class Meta:
    has_display_name = has_enchants = has_damage = has_lore = False


class ItemStack:
    def __init__(self, item, amount=1):
        self.type, self.amount, self.item_meta = types.SimpleNamespace(id=item), amount, Meta()
    max_stack_size = 64


endstone = types.ModuleType("endstone")
form_mod = types.ModuleType("endstone.form")
form_mod.ActionForm = form_mod.ModalForm = Form
form_mod.Dropdown = form_mod.TextInput = form_mod.Toggle = lambda *a, **k: (a, k)
inv_mod = types.ModuleType("endstone.inventory")
inv_mod.ItemStack = ItemStack
sys.modules.update({"endstone": endstone, "endstone.form": form_mod, "endstone.inventory": inv_mod})
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
safety = types.ModuleType("endstone_galaxylink.safety")
safety.alive = lambda plugin, uid: uid   # the stand-in player is its own id
sys.modules["endstone_galaxylink.safety"] = safety
from endstone_galaxylink import industry as IND   # noqa: E402
from endstone_galaxylink import money   # noqa: E402


class Inventory:
    size = 36

    def __init__(self):
        self.slots = [None] * 36

    def get_item(self, i):
        return self.slots[i]

    def set_item(self, i, s):
        self.slots[i] = s

    def add_item(self, stack):
        for i, s in enumerate(self.slots):
            if s is None:
                self.slots[i] = stack
                return {}
        return {0: stack}


class Player:
    def __init__(self, name, xuid):
        self.name, self.xuid, self.unique_id, self.got, self.forms = name, xuid, self, [], []
        self.inventory = Inventory()
        self.location = types.SimpleNamespace(x=100.4, y=64, z=-20.2)
        self.dimension = types.SimpleNamespace(name="Overworld")
        self.is_op = False

    def send_message(self, m):
        self.got.append(m)

    def send_form(self, f):
        self.forms.append(f)


def count(p, item):
    return sum(s.amount for s in p.inventory.slots if s is not None and s.type.id == item)


class Shop:   # shop.remove, the same as shop.py
    def remove(self, player, item, n):
        took = 0
        for i, s in enumerate(player.inventory.slots):
            if s is None or s.type.id != item or took >= n:
                continue
            k = min(s.amount, n - took)
            s.amount -= k
            took += k
            if s.amount == 0:
                player.inventory.slots[i] = None
        return took


VIEW = {"ok": True, "role": "founder", "lead": True, "isFounder": True, "required": True, "held": ["factory"], "institution": False,
        "licenses": [{"id": 1, "kind": "factory", "name": "Factory", "status": "active", "expiresAt": "2027-01-20T00:00:00Z"},
                     {"id": 2, "kind": "gas_station", "name": "Gas station", "status": "pending"}],
        "permits": [], "stock": [{"item": "minecraft:raw_iron", "name": "Raw Iron", "count": 80}],
        "factories": [{"id": 5, "name": "Works", "made": 9, "orders": []}], "listings": [], "branches": [], "franchises": [], "franchiseApps": [],
        "franchising": {"open": False, "royalty": 0, "fee": 0, "pitch": ""}, "brand": None, "workers": 1, "boost": 0.15,
        "rules": {"licenses": {"factory": {"name": "Factory", "fee": 250000, "blurb": "Build factories."},
                               "gas_station": {"name": "Gas station", "fee": 200000, "blurb": "Sell fuel."},
                               "insurance": {"name": "Insurance", "fee": 500000, "blurb": "Sell insurance."}},
                  "permits": {"event": {"name": "Event", "fee": 25000, "blurb": "Host an event."}},
                  "maxFactories": 3, "factoryPrice": 1000000, "maxQueue": 5, "maxBatches": 64, "maxBranches": 10},
        "recipes": [{"id": "iron", "line": "Smelter", "name": "Iron ingots", "in": [["minecraft:raw_iron", 8]], "out": ["minecraft:iron_ingot", 9], "secs": 40}]}
OPENINGS = {"ok": True, "jobs": [{"id": 7, "title": "Miner", "wage": 5000, "questions": ["Hours a week?", "Got a pickaxe?"], "canApply": True,
                                  "company": {"id": 3, "name": "Rock Co", "ticker": "ROCK"}}]}


class Biz:   # business.py stand-in: GETs answer from the table, POSTs are recorded
    def __init__(self):
        self.posts, self.opened = [], 0

    def ask(self, player, method, path, data, done, busy=True):
        table = {"/api/industry/3": VIEW, "/api/industry/openings": OPENINGS}
        done(player, table.get(path, {"ok": True}))

    def failed(self, player, answer):
        return not answer.get("ok", True)

    def act(self, player, path, data, then=None):
        self.posts.append((path, data))

    def company(self, player, cid):
        pass

    def open(self, player):
        self.opened += 1


class Threads:   # run "background" work right away
    def __init__(self, target, daemon=True):
        self.target = target

    def start(self):
        self.target()


IND.threading = types.SimpleNamespace(Thread=Threads)
calls, answer = [], {"deposit": (200, {"ok": True, "message": "Put 20 Raw Iron in."}), "withdraw": (200, {"ok": True})}


def request(path, body):
    calls.append((path, body))
    return answer[body["op"]]


posted = []
plugin = types.SimpleNamespace(_request=request, shop=Shop(), business=Biz(), logger=types.SimpleNamespace(warning=print),
                               postoffice=types.SimpleNamespace(post=lambda *a: posted.append(a)),
                               server=types.SimpleNamespace(scheduler=types.SimpleNamespace(run_task=lambda pl, fn: fn())))
ind = IND.Industry(plugin)
alice = Player("Alice", "x1")
alice.inventory.slots[0] = ItemStack("minecraft:raw_iron", 20)
alice.inventory.slots[1] = ItemStack("galaxysmp:car_key", 1)
c = {"id": 3, "name": "Rock Co", "ticker": "ROCK"}

# inventory helpers
ok(IND.inventory_counts(alice) == {"minecraft:raw_iron": 20}, "only plain vanilla items can go in the warehouse")
ok(IND.room_for(alice, "minecraft:raw_iron") == 44 + 34 * 64, "room counts part-full stacks and empty slots")

# Goods page
ind.goods(alice, c)
g = alice.forms[-1]
labels = [b[0] for b in g.buttons]
ok("80 items" in g.content and "Raw Iron" in g.content, "the Goods page shows the warehouse")
ok(any("Put items in" in l for l in labels) and any("Take items out" in l for l in labels) and any("Factories" in l for l in labels)
   and any("Sell wholesale" in l for l in labels) and any("Buy wholesale" in l for l in labels), "Founder sees every Goods button")

# putting items in
ind.deposit(alice, c, "minecraft:raw_iron", 20)
ok(count(alice, "minecraft:raw_iron") == 0, "the items leave the inventory")
ok(calls[-1][0] == "/api/plugin/goods" and calls[-1][1]["op"] == "deposit" and calls[-1][1]["count"] == 20 and calls[-1][1]["company"] == 3
   and calls[-1][1]["uuid"] and calls[-1][1]["ref"], "the website is told what went in, with a ref")
ok("Put 20" in alice.got[-1], "the player hears it worked")
alice.inventory.slots[0] = ItemStack("minecraft:raw_iron", 20)
answer["deposit"] = (200, {"ok": False, "error": "A warehouse holds up to 100,000 of one item."})
ind.deposit(alice, c, "minecraft:raw_iron", 20)
ok(count(alice, "minecraft:raw_iron") == 20 and "back" in alice.got[-1], "when the website says no, the items come back")
answer["deposit"] = (500, {})
ind.deposit(alice, c, "minecraft:raw_iron", 5)
ok(count(alice, "minecraft:raw_iron") == 20, "when the website doesn't answer, the items come back too")

# taking items out
answer["withdraw"] = (200, {"ok": True, "message": "Took 30 Raw Iron out."})
ind.take_out_amount(alice, c, {"item": "minecraft:raw_iron", "name": "Raw Iron", "count": 80})
alice.forms[-1].on_submit(alice, json.dumps(["30"]))
ok(calls[-1][1]["op"] == "withdraw" and calls[-1][1]["count"] == 30 and count(alice, "minecraft:raw_iron") == 50, "taking out gives the items after the website agrees")
answer["withdraw"] = (200, {"ok": False, "error": "Only the Founder and Co-Founders can take items out."})
ind.take_out_amount(alice, c, {"item": "minecraft:raw_iron", "name": "Raw Iron", "count": 80})
alice.forms[-1].on_submit(alice, json.dumps(["10"]))
ok(count(alice, "minecraft:raw_iron") == 50 and "Only the Founder" in alice.got[-1], "no items when the website says no")

# factories
ind.factories(alice, c, VIEW)
f = alice.forms[-1]
ok(any("Works" in b[0] for b in f.buttons) and any("Build a factory" in b[0] for b in f.buttons), "factories list and Build")
ind.order_form(alice, c, VIEW, VIEW["factories"][0])
alice.forms[-1].on_submit(alice, json.dumps([0, "10"]))
ok(plugin.business.posts[-1] == ("/api/industry/3/factories/5/orders", {"recipe": "iron", "batches": 10}), "starting an order asks the website")

# licenses
ind.licenses(alice, c)
lic = alice.forms[-1]
ok("Factory" in lic.content and "active" in lic.content and "waiting" in lic.content, "licenses show their status")
apply_btn = [b for b in lic.buttons if "Apply for a license" in b[0]][0]
ok("Insurance" in apply_btn[0] and "Factory" not in apply_btn[0], "only licenses you don't have can be applied for")
apply_btn[1](alice)
alice.forms[-1].on_submit(alice, json.dumps([0, "By the highway"]))
ok(plugin.business.posts[-1] == ("/api/industry/3/licenses", {"kind": "insurance", "note": "By the highway"}), "applying sends the kind and note")
[b for b in lic.buttons if "Apply for a permit" in b[0]][0][1](alice)
alice.forms[-1].on_submit(alice, json.dumps([0, "Opening party", "", "Spawn", "2", "3", 0]))
path, body = plugin.business.posts[-1]
ok(path == "/api/industry/permits" and body["kind"] == "event" and body["company"] == 3 and body["where"]["x"] == 100 and body["startsOn"] < body["endsOn"],
   "a permit carries the dates and where you stand")

# locations
ind.branch_form(alice, c)
alice.forms[-1].on_submit(alice, json.dumps(["Downtown", "By the bank", ""]))
ok(plugin.business.posts[-1][0] == "/api/industry/3/branches" and plugin.business.posts[-1][1]["where"]["z"] == -20, "a branch opens where you stand")

# find a job and its form
ind.find_job(alice)
jobs = alice.forms[-1]
ok("Miner at Rock Co" in jobs.buttons[0][0] and "2-question form" in jobs.buttons[0][0] + str(jobs.buttons[0]), "Find a job lists open jobs")
jobs.buttons[0][1](alice)
form = alice.forms[-1]
ok(len(form.controls) == 3, "the form asks each question, then the message")
n = len(plugin.business.posts)
form.on_submit(alice, json.dumps(["", "yes", ""]))
ok(len(plugin.business.posts) == n and "Answer every question" in alice.got[-1], "every question needs an answer")
form.on_submit(alice, json.dumps(["20", "yes", "hi"]))
ok(plugin.business.posts[-1] == ("/api/stocks/3/jobs/apply", {"id": 7, "message": "hi", "answers": ["20", "yes"]}), "the answers go with the application")

# bank.py: licenses and street vendor permits from the website
bank_src = open(os.path.join(src, "bank.py")).read()
ns = {}
start = bank_src.index("    def licensed(self, company, kind):")
end = bank_src.index("    def company_sale(self, company, cents, memo, owner, owner_name):")
exec("class B:\n" + bank_src[start:end], ns)
b = ns["B"]()
b.licenses_required, b.licenses, b.vendors = False, {}, []
ok(b.licensed(4, "gas_station"), "licenses switched off: everyone may sell")
b.licenses_required, b.licenses = True, {4: {"gas_station"}}
ok(b.licensed(4, "gas_station") and not b.licensed(4, "insurance") and not b.licensed(None, "gas_station"), "licenses on: only the license held counts")
b.vendors = [{"company": 4, "xuids": ["x1", "x9"], "dim": "overworld", "x": 100, "z": -20, "ends": "2026-12-25"}]
ok(b.vendor_permit("x1", "Overworld", 120, -10) is not None, "a vendor near the permit's place may set up")
ok(b.vendor_permit("x1", "Overworld", 400, -10) is None, "too far from the permit's place: no")
ok(b.vendor_permit("x2", "Overworld", 100, -20) is None, "someone else's permit doesn't count")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
