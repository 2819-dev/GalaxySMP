"""Store shopping baskets and Anti-Theft Alarms, with stand-ins for Endstone.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_baskets.py"""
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
from endstone_galaxylink import baskets as B
from endstone_galaxylink import registers as R
from endstone_galaxylink import money

cmds = []
safety = types.ModuleType("endstone_galaxylink.safety")
safety.run_cmd = lambda plugin, line, quiet=False: cmds.append(line)
sys.modules["endstone_galaxylink.safety"] = safety
plots_mod = types.ModuleType("endstone_galaxylink.plots")
plots_mod.dim_cmd = lambda d: "overworld"
sys.modules["endstone_galaxylink.plots"] = plots_mod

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
    def __init__(self, name, xuid, x=0, z=0):
        self.name, self.xuid, self.unique_id = name, xuid, "u" + xuid
        self.location, self.dimension, self.is_op, self.is_sneaking = Loc(x, 64, z), types.SimpleNamespace(name="Overworld"), False, False
        self.forms, self.msgs = [], []
    def send_form(self, f): self.forms.append(f)
    def send_message(self, m): self.msgs.append(m)

owner, cust, cash = Player("Owner", "1"), Player("Cust", "3", 2), Player("Cashy", "2", 1)
plot = {"id": 7, "owner": "1", "owner_name": "Owner", "shop": True, "x1": -10, "x2": 10, "z1": -10, "z2": 10}
class Plots:
    plots = {7: plot}
    def at_block(self, b): return plot if abs(b.x) <= 10 and abs(b.z) <= 10 else None
    def at_player(self, p): return plot if abs(p.location.x) <= 10 and abs(p.location.z) <= 10 else None
    def at(self, dim, x, y, z): return plot if abs(x) <= 10 and abs(z) <= 10 else None
    def label(self, pl): return "Bob's Bakery"
    @staticmethod
    def bypasses(p, pl): return False
bread = {"plot": 7, "mode": "sell", "item": "minecraft:bread", "name": "Bread", "amount": 2, "price": 300, "stock": 10, "owner": "1", "owner_name": "Owner"}
cake = {"plot": 7, "mode": "sell", "item": "minecraft:cake", "name": "Cake", "amount": 1, "price": 1000, "stock": 1, "owner": "8", "owner_name": "Baker"}
given, told = [], []
sc = types.SimpleNamespace(shops={5: bread, 6: cake}, save=lambda sid: None, _sale=lambda *a: None, item_name=lambda s: s["name"],
                           tell_owner=lambda s, t: told.append((s["owner"], t)), no_bank=lambda s: closed[0],
                           pay_owner=lambda s, cost, n: eco.add(s["owner"], s["owner_name"], cost))
closed, quests = [False], []
progress = types.SimpleNamespace(add=lambda p, k, n=1: quests.append((p.name, k)), did=lambda p, k: quests.append((p.name, k)), bump=lambda x, k, n, name="": quests.append((x, k, n)))
money.give = lambda p, stacks: given.append((p.name, stacks)) or False
money.make_stacks = lambda item, n: [(item, n)]
eco = Eco()
sched = types.SimpleNamespace(run_task=lambda plugin, fn, delay=0, period=0: fn())
plugin = types.SimpleNamespace(economy=eco, plots=Plots(), shopchests=sc, progress=progress, server=types.SimpleNamespace(online_players=[owner, cust, cash], scheduler=sched))
regs = R.Registers(plugin)
plugin.registers = regs
bk = B.Baskets(plugin)
plugin.baskets = bk

# no register yet: no basket
ok(not bk.can_basket(bread), "a shop without a Cash Register has no basket")
regs.regs["Overworld:0:64:0"] = {"dim": "Overworld", "x": 0, "y": 64, "z": 0, "plot": 7, "owner": "1", "owner_name": "Owner", "company": None,
                                 "company_name": None, "ticker": None, "name": "Till", "rule": "owner", "cut": 10, "self": True, "sales": 0, "total": 0, "by": {}}
k = "Overworld:0:64:0"
ok(bk.can_basket(bread), "with a register, shop chests offer Add to basket")

bk.add(cust, 5, 2)
bk.add(cust, 6, 5)
total, items, lines = bk.summary("3")
ok(total == 2 * 300 + 1000 and items == 5, "basket: 2 trades of bread and the only cake ($16)")
ok(bread["stock"] == 10 and eco.get("3") == 0, "nothing is taken or charged yet")
bk.add(cust, 6, 1)
ok("more of that" in cust.msgs[-1], "can't put more in the basket than the shop has")

# self checkout at the register
eco.bal["3"] = 5000
regs.customer_menu(cust, k)
menu = cust.forms[-1]
ok("Pay for your basket" in menu.buttons[0][0], "the register offers to pay for the basket")
menu.buttons[0][1](cust)
ok(eco.get("3") == 3400 and bread["stock"] == 6 and cake["stock"] == 0, "paying charges $16 and takes the items off the shelves")
ok(eco.get("1") == 600 and eco.get("8") == 1000, "each shop chest's owner gets their part")
ok(("Cust", [("minecraft:bread", 4)]) in given and ("Cust", [("minecraft:cake", 1)]) in given, "the customer gets the items")
ok(bk.of("3") is None and regs.regs[k]["history"][0]["kind"] == "self", "the basket is empty and the sale is in the history")

ok(("Cust", "shop_buy") in quests and ("1", "shop_earned", 600) in quests, "a basket counts for the same quests as buying from a shop chest")

# a business without a bank account can't sell baskets either
bk.add(cust, 5, 1)
closed[0] = True
ok(bk.settle(cust, 7) is None and eco.get("3") == 3400 and bread["stock"] == 6 and "bank account" in cust.msgs[-1], "no bank account: nothing is charged or taken")
closed[0] = False
bk.empty(cust)

# a cashier rings up a basket
bk.add(cust, 5, 1)
regs.regs[k]["rule"] = "cashier"
regs.ring_form(cash, k)
cash.forms[-1].on_submit(cash, json.dumps([1, 2, "1", "", ""]))   # people near Cashy: [Owner, Cust]; option 2 = basket (1 item on sale + custom)
bill = regs.bills.get("3")
ok(bill and bill["kind"] == "basket" and bill["total"] == 300, "a cashier can ring up the customer's basket")
cust.forms[-1].buttons[0][1](cust)
ok(eco.get("3") == 3100 and eco.get("2") == 30 and eco.get("1") == 870, "paid: the owner gets it minus the cashier's 10% cut")
ok(regs.regs[k]["history"][0]["by"] == "Cashy", "the till sale is in the history")

# the alarm
a = {"dim": "Overworld", "x": 0, "y": 66, "z": 9, "plot": 7, "owner": "1", "owner_name": "Owner"}
ok(B.under_alarm(a, 0.5, 64, 9.5) and B.under_alarm(a, 1.5, 64, 9.0) and not B.under_alarm(a, 4, 64, 9) and not B.under_alarm(a, 0.5, 70, 9.5),
   "an alarm covers the doorway under it, not the rest of the shop")
bk.alarms["Overworld:0:66:9"] = a
bk.add(cust, 5, 1)
cust.location = Loc(0.5, 64, 2)
bk.tick()
ok(bk.of("3") is not None, "walking around the shop is fine")
cust.location = Loc(0.4, 64, 9.4)
cmds.clear()
bk.tick()
ok(bk.of("3") is None and any("playsound" in c for c in cmds) and any("ALARM" in c for c in cmds), "walking out under it with an unpaid basket sounds the alarm")
ok(any("[Alarm]" in m for m in owner.msgs), "the shop owner is told")
ok(bread["stock"] == 4, "the items stay in the shop (nothing was ever taken)")
# leaving another way just empties the basket
bk.add(cust, 5, 1)
cust.location = Loc(30, 64, 0)
bk.tick()
ok(bk.of("3") is None and "went back on the shelves" in cust.msgs[-1], "leaving the shop without paying empties the basket")

# turning an alarm on and off: only the shop owner
blk = types.SimpleNamespace(type=B.ALARM, x=3, y=66, z=9, dimension=types.SimpleNamespace(name="Overworld"))
bk.tap_alarm(cust, blk)
ok("Overworld:3:66:9" not in bk.alarms, "a customer can't turn an alarm on")
bk.tap_alarm(owner, blk)
ok("Overworld:3:66:9" in bk.alarms, "the owner turns it on")
e = types.SimpleNamespace(block=blk, player=cust, is_cancelled=False)
bk.on_break(e)
ok(e.is_cancelled, "someone else can't break an alarm that's on")
bk.tap_alarm(owner, blk)
ok("Overworld:3:66:9" not in bk.alarms, "...and tapping again turns it off")

print("\n%d failed" % fails if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
