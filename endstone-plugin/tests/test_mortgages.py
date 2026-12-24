"""Apartments (3D plots): which plot a block belongs to, what may overlap, stacking floors, renting from the server
(paying, renewing, freeing unpaid ones) and the allowance, with stand-ins for Endstone and the database.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_mortgages.py"""
import json
import os
import sqlite3
import sys
import time
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, on_click))
class Control:
    def __init__(self, *a, **k):
        self.a = a
for n in ("ActionForm", "ModalForm"):
    setattr(form_mod, n, Form)
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, Control)
sys.modules["endstone.form"] = form_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import plots as P
from endstone_galaxylink.plotplus import PlotPlus


class Eco:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.bal = {}
    def take(self, xuid, c):
        if self.bal.get(str(xuid), 0) < c:
            return False
        self.bal[str(xuid)] -= c
        return True
    def charge(self, player, c):
        return self.take(player.xuid, c)
    def add(self, xuid, name, c):
        self.bal[str(xuid)] = self.bal.get(str(xuid), 0) + c
    def get_config(self, k):
        return None


class Player:
    def __init__(self, name, xuid):
        self.name, self.xuid, self.is_op, self.unique_id = name, xuid, False, name
        self.msgs, self.forms, self.tools = [], [], {"shovel"}
    def send_message(self, m):
        self.msgs.append(m)
    def send_form(self, f):
        self.forms.append(f)


class Server:
    def __init__(self):
        self.online_players = []
    def get_player(self, uid):
        return None


plugin = types.SimpleNamespace(economy=Eco(), server=Server(), logger=types.SimpleNamespace(info=print, warning=print))
plots = P.Plots(plugin)
plugin.plots = plots
plots.run = lambda gen: None                       # no world here: saving/resetting jobs don't run
plots.has_tool = lambda p, k: k in p.tools
plots.take_tool = lambda p, k, every=False: p.tools.discard(k) or True
plots.give_tool = lambda p, k: p.tools.add(k)
plots.restore_edge = lambda plot: None

def make(**kw):
    plot = dict({"kind": "plot", "dim": "Overworld", "x1": 0, "z1": 0, "x2": 15, "z2": 15, "y0": 64, "top": 128, "bottom": -64,
                 "owner": None, "members": {}, "status": "ready"}, **kw)
    cur = plots.db.execute("INSERT INTO plots (data) VALUES (?)", (json.dumps(plot),))
    plot["id"] = cur.lastrowid
    plots.plots[plot["id"]] = plot
    return plot


from endstone_galaxylink import mortgages as MG
# no threads or scheduler here: everything runs right away
MG.threading = types.SimpleNamespace(Thread=lambda target, daemon=True: types.SimpleNamespace(start=target))
plugin.server.scheduler = types.SimpleNamespace(run_task=lambda pl, fn, **k: fn())
plugin.economy.set_config = lambda k, v: None
web = {"answer": {}, "calls": []}
def request(path, body=None):
    web["calls"].append((path, body))
    a = web["answer"](path, body) if callable(web["answer"]) else web["answer"]
    return 200, a
plugin._request = request
sales = []
plugin.bank = types.SimpleNamespace(company_sale=lambda c, cents, memo, o, n: sales.append((c, cents)),
                                    ask=lambda p, m, path, d, done: done(p, request(path, d)[1]), failed=lambda p, a: not a.get("ok", True))
pp = PlotPlus(plugin)
pp.push = lambda: None
plugin.plotplus = pp
mo = MG.Mortgages(plugin)
plugin.mortgages = mo
eco = plugin.economy

ann, bo, cara = Player("Ann", "100"), Player("Bo", "200"), Player("Cara", "300")
plugin.server.online_players = [ann, bo, cara]
lot = make(owner="200", owner_name="Bo", listing={"type": "sell", "price": 2_000_000, "maxDays": 1})

# ---------- buying with a mortgage ----------
ok(mo.what(ann, lot["id"])[0] == 2_000_000, "a plot for sale can be bought with a mortgage")
eco.bal["100"] = 1_000_000
web["answer"] = {"ok": True, "id": 5, "total": 1_500_000, "weekly": 375_000, "weeks": 4, "lender": "PM Bank"}
mo.buy(ann, lot["id"], 2_000_000, 600_000, 4)
ok(lot["owner"] == "100" and eco.bal["100"] == 400_000 and eco.bal["200"] == 2_000_000, "Ann paid $6,000 down, the plot is hers, Bo got the full $20,000")
path, body = [c for c in web["calls"] if c[0] == "/api/plugin/biz"][-1]
ok(body["path"] == "/api/bank/mortgage" and body["data"]["plot"] == str(lot["id"]) and body["data"]["down"] == 600_000, "the website got the plot and the down payment")
ok(any("Mortgage approved" in m for m in ann.msgs), "Ann is told the weekly payment")

# ---------- locked while it's owed ----------
pp.list_plot(ann, lot["id"], "sell", 3_000_000)
ok(not lot.get("listing") and any("mortgage" in m for m in ann.msgs), "she can't sell it while it has a mortgage")
plots.unclaim(ann, lot["id"])
ok(lot["owner"] == "100", "...or give it up")
res = pp.agent_list({"id": lot["id"], "owner": "100", "op": "list", "kind": "sell", "price": 100})
ok(not res["ok"], "...or have an agent list it")

# ---------- the bank says no ----------
lot2 = make(x1=100, x2=115, owner="200", owner_name="Bo", listing={"type": "sell", "price": 1_000_000, "maxDays": 1})
eco.bal["300"] = 500_000
web["answer"] = {"ok": False, "error": "Mortgages need a Fair credit score or better."}
mo.buy(cara, lot2["id"], 1_000_000, 300_000, 4)
ok(lot2["owner"] == "200" and eco.bal["300"] == 500_000, "refused: nothing changes hands and her down payment is back")

# ---------- the plot is gone by the time the bank says yes ----------
def gone(path, body):
    if body and body.get("path") == "/api/bank/mortgage":
        lot2["listing"] = None   # Bo took it off the market meanwhile
    return {"ok": True, "id": 9, "total": 800_000, "weekly": 200_000, "weeks": 4}
web["answer"] = gone
mo.buy(cara, lot2["id"], 1_000_000, 300_000, 4)
ok(lot2["owner"] == "200" and eco.bal["300"] == 500_000 and any(c[1] and c[1].get("path") == "/api/bank/mortgage/9/cancel" for c in web["calls"]),
   "the plot changed: the mortgage is cancelled and the down payment comes back")

# ---------- default: the bank takes it back ----------
web["answer"] = {"ok": True, "mortgages": [{"id": 5, "xuid": "100", "plot": str(lot["id"]), "owed": 1_200_000, "foreclose": True, "bank": 12, "bankName": "PM Bank"}]}
mo.synced = 0
mo.tick()
ok(lot["owner"] == "bank:12" and lot["owner_name"] == "PM Bank" and lot["listing"]["price"] == 1_200_000, "3 missed weeks: PM Bank owns it and lists it at what was owed")
ok(mo.repossessed == [5], "it will tell the website")
web["answer"] = {"ok": True, "mortgages": []}
mo.synced = 0
mo.tick()
ok(web["calls"][-1][1] == {"repossessed": [5]} and mo.repossessed == [], "...and did")
eco.bal["300"] = 2_000_000
res = pp.buy("300", lot["id"], 1_200_000)
ok(res[0] and lot["owner"] == "300" and sales == [(12, 1_200_000)] and eco.bal["300"] == 800_000, "Cara buys it: the money goes to PM Bank's account")

# ---------- an apartment with a price ----------
apt = make(x1=300, x2=309, apt=True, price=1_500_000, rent=0, bottom=70, top=74)
eco.bal["200"] = 1_000_000
web["answer"] = {"ok": True, "id": 7, "total": 1_100_000, "weekly": 275_000, "weeks": 4, "lender": "Galaxy Bank"}
mo.buy(bo, apt["id"], 1_500_000, 450_000, 4)
ok(apt["owner"] == "200" and eco.bal["200"] == 4_550_000 - 4_000_000, "Bo moves into the apartment for the down payment")

# ---------- the forms ----------
lot3 = make(x1=400, x2=415, owner="200", owner_name="Bo", listing={"type": "sell", "price": 1_000_000, "maxDays": 1})
web["answer"] = {"ok": True, "offer": {"blocked": None, "lender": "PM Bank", "score": 700, "band": "Good", "rateBp": 700}, "minDown": 200_000,
                 "quotes": [{"weeks": w, "weekly": 100_000, "total": 850_000, "principal": 800_000, "interest": 50_000} for w in (4, 8, 12)]}
cara = Player("Dan", "400")   # (Cara already has her one plot)
plugin.server.online_players.append(cara)
plots.for_sale_form(cara, lot3)
f = cara.forms[-1]
ok([t for t, _ in f.buttons][1].startswith("§lBuy with a mortgage") or "mortgage" in f.buttons[1][0], "the for-sale form offers a mortgage")
f.buttons[1][1](cara)
info = cara.forms[-1]
ok("PM Bank" in info.content and "Good" in info.content, "it shows the bank's offer")
info.buttons[0][1](cara)
modal = cara.forms[-1]
eco.bal["400"] = 1_000_000
web["answer"] = {"ok": True, "id": 11, "total": 850_000, "weekly": 212_500, "weeks": 4, "lender": "PM Bank"}
modal.on_submit(cara, json.dumps([0, "2500"]))
conf = cara.forms[-1]
ok("$2,500" in conf.content or "2,500" in conf.content or "$2.5K" in conf.content, "a bigger down payment is used: " + conf.content.split(chr(10))[2][:60])
conf.buttons[0][1](cara)
ok(lot3["owner"] == "400" and eco.bal["400"] == 750_000, "confirmed: Dan owns it, $2,500 down")
plots.claim_apartment_form(ann, make(x1=500, x2=509, apt=True, price=1_500_000, rent=0, bottom=70, top=74), 0, 1)
ok(any("mortgage" in t for t, _ in ann.forms[-1].buttons), "a priced apartment offers a mortgage too")

print("All passed." if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
