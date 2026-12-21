"""Cash Registers: who counts as a cashier, the cashier's cut, setting up only in your own plot, and a full sale
(bill -> pay -> stock, money, cut, report), with stand-ins for Endstone.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_registers.py"""
import json
import os
import sys
import types

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

# ---------- stand-ins: Endstone forms, and the package without its plugin (which needs the real Endstone) ----------
src = os.path.join(os.path.dirname(__file__), "..", "src", "endstone_galaxylink")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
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
class Action:
    RIGHT_CLICK_BLOCK, RIGHT_CLICK_AIR, LEFT_CLICK_BLOCK = 1, 2, 3
ev = types.ModuleType("endstone.event")
ev.PlayerInteractEvent = types.SimpleNamespace(Action=Action)
sys.modules["endstone.event"] = ev
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import registers as R
from endstone_galaxylink import money

# ---------- the rules ----------
ok(R.is_cashier({"role": "employee", "title": "Head Cashier"}, "cashier"), "an employee with Cashier in the job title is a cashier")
ok(not R.is_cashier({"role": "employee", "title": "Miner"}, "cashier"), "other employees aren't (cashier rule)")
ok(R.is_cashier({"role": "employee", "title": "Miner"}, "team"), "...but are with the whole-team rule")
ok(R.is_cashier({"role": "founder"}, "cashier") and R.is_cashier({"role": "cofounder"}, "cashier"), "Founders and Co-Founders always are")
ok(not R.is_cashier({"role": "shareholder"}, "team") and not R.is_cashier(None, "team"), "shareholders and strangers aren't")
ok(not R.is_cashier({"role": "founder"}, "owner"), "only-me rule: nobody else")

# which companies a register can be linked to: any kind; staff see every company
market = {"ok": True, "me": {"canStaff": False}, "companies": [
    {"id": 1, "name": "Zed Mining", "kind": "company", "role": "founder"},
    {"id": 2, "name": "Apple Shop", "kind": "shop", "role": "cofounder"},
    {"id": 3, "name": "Bee Co", "kind": "company", "role": "employee"},
    {"id": 4, "name": "Alpha Corp", "kind": "company", "role": None}]}
ok([c["id"] for c in R.register_companies(market)] == [1, 2], "players: companies and shops they run")
ok([c["id"] for c in R.register_companies(market, op=True)] == [1, 2, 4, 3], "ops: theirs first, then every other company")
market["me"]["canStaff"] = True
ok(len(R.register_companies(market)) == 4, "website staff see every company too")
ok(R.register_companies({"ok": False, "error": "x"}) == [], "a website error gives no companies")
ok(R.cut_of(10_000, 5) == 500 and R.cut_of(10_000, 90) == 2_500 and R.cut_of(999, 0) == 0, "the cut is a % of the sale, at most 25%")

# ---------- a small world ----------
class Eco:
    def __init__(self):
        self.bal, self.cfg = {}, {}
    def get_config(self, k): return self.cfg.get(k)
    def set_config(self, k, v): self.cfg[k] = json.loads(json.dumps(v))
    def get(self, x): return self.bal.get(str(x), 0)
    def add(self, x, name, c): self.bal[str(x)] = self.get(x) + c
    def take(self, x, c):
        if self.get(x) < c: return False
        self.bal[str(x)] -= c; return True
    def charge(self, p, c): return self.take(p.xuid, c)
    def balance_text(self, p): return money.exact(self.get(p.xuid))

class Loc:
    def __init__(self, x, y, z): self.x, self.y, self.z = x, y, z

class Player:
    def __init__(self, name, xuid, x=0):
        self.name, self.xuid, self.unique_id = name, xuid, "u" + xuid
        self.location, self.dimension, self.is_op = Loc(x, 64, 0), types.SimpleNamespace(name="Overworld"), False
        self.forms, self.msgs = [], []
    def send_form(self, f): self.forms.append(f)
    def send_message(self, m): self.msgs.append(m)

owner, cash, cust, far = Player("Owner", "1"), Player("Cashy", "2", 2), Player("Cust", "3", 3), Player("Far", "4", 50)
plot = {"id": 7, "owner": "1", "shop": True}
area = {"id": 9, "kind": "area", "owner": None, "bypass": []}
class Plots:
    plots = {7: plot, 9: area}
    def at_block(self, b): return plot if abs(b.x) < 20 else area if abs(b.x) < 100 else None
    def at(self, dim, x, y, z): return plot if abs(x) < 20 else area if abs(x) < 100 else None
    @staticmethod
    def bypasses(p, pl): return pl.get("kind") == "area" and p.name.lower() in pl.get("bypass", [])
shop = {"plot": 7, "mode": "sell", "item": "minecraft:bread", "name": "Bread", "amount": 2, "price": 300, "stock": 10, "owner": "1", "owner_name": "Owner"}
saved, sales = [], []
sc = types.SimpleNamespace(shops={5: shop}, save=lambda sid: saved.append(sid), _sale=lambda *a: sales.append(a), trade=lambda p, sid: None)
eco = Eco()
company_answer = {"companies": []}
biz = types.SimpleNamespace(ask=lambda p, m, path, d, done, busy=True: done(p, company_answer))
given = []
money.give = lambda p, stacks: given.append((p.name, stacks)) or False
money.make_stacks = lambda item, n: [(item, n)]
plugin = types.SimpleNamespace(economy=eco, plots=Plots(), shopchests=sc, business=biz,
                               server=types.SimpleNamespace(online_players=[owner, cash, cust, far]))
regs = R.Registers(plugin)
block = types.SimpleNamespace(type=R.REGISTER, x=1, y=64, z=1, dimension=types.SimpleNamespace(name="Overworld"))
k = R.key_of(block)

def tap(p):
    regs.last_tap.clear()
    e = types.SimpleNamespace(action=Action.RIGHT_CLICK_BLOCK, has_block=True, block=block, player=p, is_cancelled=False)
    return regs.on_interact(e), e

handled, e = tap(cust)
ok(handled and e.is_cancelled and "isn't set up" in cust.msgs[-1], "a stranger can't set up a register in someone else's plot")
company_answer = {"companies": [{"id": 12, "name": "Bread Co", "ticker": "BRD", "role": "founder"}]}
tap(owner)
setup = owner.forms[-1]
ok(setup.on_submit is not None, "the plot owner gets the setup form")
setup.on_submit(owner, json.dumps([1, "Front till", 0, "10", True]))
r = regs.regs.get(k)
ok(r and r["company"] == 12 and r["rule"] == "cashier" and r["cut"] == 10 and r["name"] == "Front till", "set up for Bread Co, cashiers get 10%")

# a cashier (employee titled Cashier) rings up 2 trades of bread for the customer
company_answer = {"companies": [{"id": 12, "name": "Bread Co", "ticker": "BRD", "role": "employee", "title": "Cashier"}]}
tap(cash)
menu = cash.forms[-1]
ok(menu.buttons and "Ring up" in menu.buttons[0][0], "the cashier gets the till menu")
menu.buttons[0][1](cash)
ring = cash.forms[-1]
ring.on_submit(cash, json.dumps([1, 0, "2", "", ""]))   # nearby: [Owner, Cust] (Far is too far)
ok(str(cust.xuid) in regs.bills and regs.bills["3"]["total"] == 600, "the customer gets a bill for $6.00")
eco.bal["3"] = 10_000
bill_form = cust.forms[-1]
bill_form.buttons[0][1](cust)   # Pay
ok(eco.get("3") == 9_400 and shop["stock"] == 6 and given[-1] == ("Cust", [("minecraft:bread", 4)]), "paying takes $6, 4 bread out of stock and into the inventory")
ok(eco.get("1") == 540 and eco.get("2") == 60, "the shop owner gets the sale minus the cashier's 10% cut")
b = regs.regs[k]["by"]["2"]
ok(regs.regs[k]["sales"] == 1 and b["sales"] == 1 and b["total"] == 600 and b["earned"] == 60, "the sales report counts it for the cashier")

# custom amount, declined
tap(cash); cash.forms[-1].buttons[0][1](cash)
cash.forms[-1].on_submit(cash, json.dumps([1, 1, "1", "25", "Gift wrap"]))
ok(regs.bills["3"]["total"] == 2_500 and regs.bills["3"]["label"] == "Gift wrap", "a custom amount with a note")
cust.forms[-1].buttons[1][1](cust)
ok("3" not in regs.bills and any("declined" in m for m in cash.msgs), "declining tells the cashier")

# not enough money
tap(cash); cash.forms[-1].buttons[0][1](cash)
cash.forms[-1].on_submit(cash, json.dumps([1, 1, "1", "500000", "Car"]))
cust.forms[-1].buttons[0][1](cust)
ok(eco.get("3") == 9_400 and "need" in cust.msgs[-1], "a customer without enough money isn't charged")

# a plain employee isn't a cashier: they get the customer view
regs.checks.clear()
company_answer = {"companies": [{"id": 12, "role": "employee", "title": "Baker"}]}
tap(cash)
ok("Ring up" not in str(cash.forms[-1].buttons), "an employee without the Cashier title gets the customer view")
ok(any("Bread" in t for t, _ in cash.forms[-1].buttons), "self checkout lists this plot's shop chest items")

# breaking
e = types.SimpleNamespace(block=block, player=cust, is_cancelled=False)
regs.on_break(e)
ok(e.is_cancelled and k in regs.regs, "someone else can't break a set-up register")
e = types.SimpleNamespace(block=block, player=owner, is_cancelled=False)
regs.on_break(e)
ok(not e.is_cancelled and k not in regs.regs, "the owner can, and it forgets its settings")

# protected areas (no owner): staff can set a register up there
ablock = types.SimpleNamespace(type=R.REGISTER, x=50, y=64, z=1, dimension=types.SimpleNamespace(name="Overworld"))
ak = R.key_of(ablock)
regs.last_tap.clear()
regs.on_interact(types.SimpleNamespace(action=Action.RIGHT_CLICK_BLOCK, has_block=True, block=ablock, player=cust, is_cancelled=False))
ok(ak not in regs.regs and "isn't set up" in cust.msgs[-1], "a player can't set up a register in a protected area")
staff = Player("Staff", "9"); staff.is_op = True
regs.last_tap.clear()
company_answer = {"companies": []}
regs.on_interact(types.SimpleNamespace(action=Action.RIGHT_CLICK_BLOCK, has_block=True, block=ablock, player=staff, is_cancelled=False))
staff.forms[-1].on_submit(staff, json.dumps([0, "Spawn shop", 0, "0", True]))
ok(regs.regs.get(ak, {}).get("owner") == "9" and regs.regs[ak]["plot"] == 9, "staff can set one up in a protected area, as its owner")
regs.last_tap.clear()
regs.on_interact(types.SimpleNamespace(action=Action.RIGHT_CLICK_BLOCK, has_block=True, block=ablock, player=staff, is_cancelled=False))
ok(ak in regs.regs and "Ring up" in staff.forms[-1].buttons[0][0], "...and it stays set up (the area has no owner to compare)")

print("\n%d failed" % fails if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
