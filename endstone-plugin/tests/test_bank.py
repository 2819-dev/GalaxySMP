"""The bank in game (/bank, bank cards, company sales) with a stand-in website and a stand-in Endstone, so this runs
anywhere.  Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_bank.py"""
import json
import pathlib
import re
import sys
import tempfile
import types

fails = 0


def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)


plain = lambda s: re.sub("§.", "", s or "")  # noqa: E731


class Form:
    def __init__(s, title="", content="", controls=None, submit_button=None, on_submit=None, on_close=None):
        s.title, s.content, s.buttons, s.controls, s.on_submit = title, content, [], controls or [], on_submit

    def add_button(s, text, icon=None, on_click=None):
        s.buttons.append((text, icon, on_click))
        return s

    def add_label(s, text):
        s.__dict__.setdefault('labels', []).append(text)
        return s

    add_header = add_label


class Meta:
    def __init__(s):
        s.display_name, s.lore = None, []

    @property
    def has_lore(s): return bool(s.lore)

    @property
    def has_display_name(s): return bool(s.display_name)

    has_enchants = False


class ItemStack:
    def __init__(s, item, amount=1, data=0):
        s.type, s.amount, s.data, s._meta = types.SimpleNamespace(id=item), amount, data, Meta()

    @property
    def item_meta(s): return s._meta

    def set_item_meta(s, m): s._meta = m

    max_stack_size = 64


# a stand-in for the parts of Endstone these modules import
endstone = types.ModuleType("endstone")
form = types.ModuleType("endstone.form")
form.ActionForm = form.ModalForm = Form
form.Dropdown = form.TextInput = form.Toggle = lambda *a, **k: (a, k)
inventory = types.ModuleType("endstone.inventory")
inventory.ItemStack = ItemStack
endstone.form, endstone.inventory = form, inventory
sys.modules.update({"endstone": endstone, "endstone.form": form, "endstone.inventory": inventory})
# load the package without its __init__ (which needs the real Endstone server)
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [str(pathlib.Path(__file__).resolve().parent.parent / "src" / "endstone_galaxylink")]
sys.modules["endstone_galaxylink"] = pkg

import endstone_galaxylink.bank as BK  # noqa: E402
import endstone_galaxylink.business as B  # noqa: E402
from endstone_galaxylink.economy import Economy  # noqa: E402


class Thread:
    def __init__(s, target, daemon=True):
        s.target = target

    def start(s):
        s.target()


BK.threading = B.threading = types.SimpleNamespace(Thread=Thread, Lock=lambda: None)


class Inventory:
    def __init__(s):
        s.slots = [None] * 36

    def get_item(s, i): return s.slots[i]

    def set_item(s, i, it): s.slots[i] = it

    def add_item(s, it):
        s.slots[s.slots.index(None)] = it
        return {}


class Player:
    def __init__(s):
        s.name, s.xuid, s.unique_id, s.is_op, s.forms, s.sent, s.inventory = "Alex", "11", "u1", False, [], [], Inventory()

    def send_form(s, f): s.forms.append(f)
    def send_message(s, m): s.sent.append(m)

    @property
    def last(s): return s.forms[-1]


me = Player()
B.alive = lambda plugin, uid: me
calls = []
OVERVIEW = {"ok": True, "linked": True, "name": "Alex", "wallet": 50000,
            "settings": {"taxOn": True, "taxFreeArea": 1024, "taxRate": 10, "savingsBp": 50, "loansOn": True, "cardsOn": True},
            "accounts": {"checking": {"id": 1, "balance": 120000}, "savings": {"id": 2, "balance": 5000}},
            "score": {"score": 690, "band": "Good"}, "offers": {"loan": 1500000, "rateBp": 700, "terms": [7, 14, 28], "card": 300000},
            "card": None, "cards": [], "bank": {"id": None, "name": "Galaxy Bank"}, "loans": [], "taxes": {"bills": [{"id": 4, "week": "2027-01-04", "cents": 2000, "paid": 0, "status": "due"}], "plots": []},
            "companies": [{"id": 7, "name": "Diamond Diggers", "ticker": "DIGS", "founder": True, "balance": 90000}]}
CARD = {"id": 5, "last4": "4242", "available": 30000, "mode": "backup", "frozen": False, "label": "Nova Platinum", "kind": "credit", "color": "#c0c0c0",
        "bank": "Nova Bank", "network": "Orbit", "primary": True, "owed": 0, "limit": 30000, "balance": 0}
lists = {"11": [CARD]}
INST = {"ok": True, "banks": [{"id": 3, "name": "Nova Bank", "runs": False, "atmFee": 200, "products": [
    {"id": 9, "name": "Nova Platinum", "kind": "credit", "kindName": "Credit", "active": True, "minScore": 600, "weeklyFee": 500, "cashbackBp": 200, "network": {"id": 4, "name": "Orbit"}},
    {"id": 10, "name": "Nova Black", "kind": "charge", "kindName": "Charge", "active": True, "minScore": 300, "weeklyFee": 2500, "cashbackBp": 300, "inviteOnly": True, "invited": False}]}]}
web = {"charges": [], "deposits": [], "places": None}


def request(path, body):
    calls.append((path, body))
    if path == "/api/plugin/biz":
        if body["method"] == "GET" and body["path"] == "/api/bank":
            return 200, OVERVIEW
        if body["method"] == "GET" and body["path"] == "/api/bank/institutions":
            return 200, INST
        if body["path"] == "/api/bank/card" and body["data"].get("action") == "open":
            OVERVIEW["cards"] = [CARD]
            return 200, {"ok": True, "card": 5, "last4": "4242", "message": "Card ready."}
        return 200, {"ok": True, "message": "Done: " + body["path"]}
    if path == "/api/plugin/bank/cards":
        return 200, {"ok": True, "cards": {x: c[0] for x, c in lists.items()}, "lists": lists}
    if path == "/api/plugin/bank/places":
        web["places"] = body["places"]
        return 200, {"ok": True}
    if path == "/api/plugin/bank/card-charges":
        web["charges"] += body["charges"]
        return 200, {"ok": True, "done": [c["ref"] for c in body["charges"]]}
    if path == "/api/plugin/bank/deposits":
        web["deposits"] += body["deposits"]
        return 200, {"ok": True, "done": [d["ref"] for d in body["deposits"] if d["company"] == 7], "rejected": [d["ref"] for d in body["deposits"] if d["company"] != 7]}
    return 404, {"ok": False, "error": "Not found."}


plugin = types.SimpleNamespace(_request=request, data_folder=pathlib.Path(tempfile.mkdtemp()), logger=types.SimpleNamespace(warning=print, info=print),
                               server=types.SimpleNamespace(online_players=[me], scheduler=types.SimpleNamespace(run_task=lambda pl, fn, delay=0: fn())))
plugin.economy = Economy(plugin)
plugin.business = B.Business(plugin)
plugin.bank = bank = BK.Bank(plugin)
eco = plugin.economy
eco.set("11", "Alex", 1000)     # $10 cash

# ---- the menu ----
bank.command(me)
f = me.last
labels = [plain(b[0]) for b in f.buttons]
texts = " | ".join(plain(x) for x in getattr(f, "labels", []))
ok(plain(f.title) == "Home" and "Checking  $1.2K" in texts and any("690" in x and "Good" in x for x in labels), "/bank shows checking and the score")
ok(any(x.startswith("Due soon") and "$20" in x for x in labels), "property tax due shows")
ok(labels[-5:] == ["Home", "Cards", "Credit", "Business", "More"], "the tab bar like the Galaxy Bank app")
f.buttons[0][2](me)                                   # Deposit
me.last.on_submit(me, json.dumps(["2.5k", 1]))
ok(calls[-2][1]["path"] == "/api/bank/deposit" and calls[-2][1]["data"] == {"amount": 250000, "to": "savings"}, "deposit 2.5k into savings")
next(b for b in f.buttons if plain(b[0]).startswith("Cards"))[2](me)
ok(any(plain(b[0]) == "New card" for b in me.last.buttons), "no card yet: offer one")
me.last.buttons[0][2](me)
names = [plain(b[0]).split("\n")[0] for b in me.last.buttons]
ok(names[:2] == ["Bank Card", "Nova Platinum"] and "Nova Black" not in names, "card choices: basic card, the banks' cards, no uninvited black card (" + ", ".join(names) + ")")
me.last.buttons[1][2](me)
ok(calls[-2][1]["data"] == {"action": "open", "product": "9"} and bank.holding(me, "4242"), "getting a card puts it in the inventory")
item = next(x for x in me.inventory.slots if x)
ok(plain(item.item_meta.display_name) == "Nova Platinum" and "Nova Bank · Credit · Orbit" in plain(item.item_meta.lore[1]), "the item shows the card, its bank and network")

# ---- paying with the card ----
bank.tick()                                           # reads spending power
ok(bank.cards.get("11", [{}])[0].get("available") == 30000, "spending power is read from the website")
ok(eco.charge(me, 500) and eco.get("11") == 500, "cash pays first when there's enough")
ok(eco.charge(me, 2000, "Pickaxe") and eco.get("11") == 500 and bank.cards["11"][0]["available"] == 28000, "the card pays when cash is short")
ok(any("Nova Platinum ••4242" in m for m in me.sent), "chat says which card paid")
ok(not eco.charge(me, 50000), "nothing pays when the card can't cover it")
bank.refreshed = 1e18
bank.tick()
ok(len(web["charges"]) == 1 and web["charges"][0]["cents"] == 2000 and web["charges"][0]["last4"] == "4242" and not bank.charges, "the charge reaches the website, then leaves the outbox")
me.inventory.slots = [None] * 36
ok(not eco.charge(me, 1000), "without the card in the inventory it doesn't pay")

# ---- company sales ----
bank.company_sale(7, 9000, "Bread at Checkout", "11", "Alex")
bank.company_sale(99, 3000, "Old shop", "11", "Alex")
before = eco.get("11")
bank.tick()
ok(any(d["company"] == 7 and d["cents"] == 9000 for d in web["deposits"]) and not bank.deposits, "sales go to the company account")
ok(eco.get("11") == before + 3000, "a sale for a company that's gone goes to the owner")

# ---- ATMs ----
class Act:
    RIGHT_CLICK_BLOCK = 1
event_mod = types.ModuleType("endstone.event")
event_mod.PlayerInteractEvent = types.SimpleNamespace(Action=Act)
sys.modules["endstone.event"] = event_mod
blk = types.SimpleNamespace(type="galaxysmp:atm", x=5, y=64, z=-3, dimension=types.SimpleNamespace(name="Overworld"))
ev = types.SimpleNamespace(action=1, has_block=True, block=blk, player=me, is_cancelled=False)
n = len(calls)
ok(bank.on_interact(ev) and ev.is_cancelled, "tapping an ATM opens it")
ok(plain(me.last.title) == "ATM" and calls[n][1].get("place") == {"kind": "atm", "bank": None, "key": "Overworld:5:64:-3", "name": ""}, "the website hears it's from an ATM")
labels = [plain(b[0]).split("\n")[0] for b in me.last.buttons]
ok(labels[0] == "Withdraw cash" and "Link to a bank" in labels, "ATM: cash first, link button")
bank.tick()
ok(web["places"] and web["places"][0]["key"] == "Overworld:5:64:-3" and web["places"][0]["kind"] == "atm", "ATMs are reported to the website")
me.is_op = True
next(b for b in me.last.buttons if plain(b[0]).startswith("Link to a bank"))[2](me)
me.last.buttons[0][2](me)
ok(bank.places["Overworld:5:64:-3"]["bank"] == 3 and plain(me.last.title) == "ATM", "staff link the ATM to a bank")
bank.command(me)
ok(calls[-1][1].get("place") is None, "/bank is online banking: no place")

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
