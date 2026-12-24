"""Work uniforms: the add-on files, who may wear which uniform, and that a player's own armor always comes back
(ending a shift, leaving mid-shift, a full inventory, a minigame keeping items, stray uniform pieces).
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_uniforms.py"""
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
root = os.path.join(os.path.dirname(__file__), "..", "..")
bp, rp = os.path.join(root, "behavior-pack", "src"), os.path.join(root, "resource-pack", "src")
sys.modules.setdefault("endstone", types.ModuleType("endstone"))
form_mod = types.ModuleType("endstone.form")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None):
        self.title, self.content, self.buttons = title, content, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None):
        self.buttons.append((text, icon, on_click))
for n in ("ActionForm", "ModalForm"):
    setattr(form_mod, n, Form)
for n in ("Dropdown", "TextInput", "Toggle"):
    setattr(form_mod, n, lambda *a, **k: None)
sys.modules["endstone.form"] = form_mod
inv_mod = types.ModuleType("endstone.inventory")
class Stack:
    def __init__(self, item, amount=1, data=0):
        self.type, self.amount, self.data, self.nbt = item, amount, data, None
inv_mod.ItemStack = Stack
sys.modules["endstone.inventory"] = inv_mod
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import fashion_catalog as C
from endstone_galaxylink import money
from endstone_galaxylink import uniforms as U

money.item_id = lambda s: s.type
money.snapshot = lambda s: {"id": s.type, "amount": s.amount, "name": getattr(s, "label", None)}
def rebuild(snap):
    st = Stack(snap["id"], snap["amount"])
    st.label = snap.get("name")
    return st
money.rebuild = rebuild

# ---------- the add-on ----------
tex = json.load(open(os.path.join(rp, "textures", "item_texture.json")))["texture_data"]
good = True
for item, job, slot in C.uniform_pieces():
    key = item.split(":")[1]
    it = json.load(open(os.path.join(bp, "items", key + ".json")))["minecraft:item"]
    att = json.load(open(os.path.join(rp, "attachables", key + ".json")))["minecraft:attachable"]["description"]
    good = good and it["components"]["minecraft:wearable"] == {"slot": C.WEAR_SLOT[slot], "protection": 0}
    good = good and os.path.exists(os.path.join(rp, att["textures"]["default"] + ".png")) and "galaxysmp_" + key in tex
ok(good and len(C.uniform_pieces()) == 16, "16 uniform pieces with item, worn texture, icon (4 jobs x 4 slots)")
ok(not any("uniform" in f for f in os.listdir(os.path.join(bp, "recipes"))), "uniforms can't be crafted")
ok(set(C.UNIFORMS) == {"police", "firefighter", "chef", "cashier"}, "police, firefighter, chef, cashier")

# ---------- who may wear what ----------
ok(U.business_jobs([{"role": "employee", "title": "Head Chef"}]) == {"chef"}, "a Head Chef gets the chef uniform")
ok(U.business_jobs([{"role": "employee", "title": "Line Cook"}, {"role": "employee", "title": "Cashier"}]) == {"chef", "cashier"}, "cook and cashier")
ok(U.business_jobs([{"role": "founder"}]) == {"chef", "cashier"}, "founders can wear both")
ok(U.business_jobs([{"role": "employee", "title": "Stocker"}, {"role": "shareholder"}]) == set(), "other jobs get none")

# ---------- a fake server ----------
class Eco:
    def __init__(self):
        self.cfg = {}
    def get_config(self, k):
        return json.loads(json.dumps(self.cfg.get(k))) if k in self.cfg else None
    def set_config(self, k, v):
        self.cfg[k] = json.loads(json.dumps(v))
class Inv:
    size = 36
    def __init__(self):
        self.helmet = self.chestplate = self.leggings = self.boots = None
        self.slots = [None] * 36
        self.item_in_off_hand = None
    def get_item(self, i):
        return self.slots[i]
    def set_item(self, i, s):
        self.slots[i] = s
class Player:
    def __init__(self, xuid="1", name="Steve", op=False):
        self.xuid, self.name, self.is_op, self.inventory, self.msgs, self.forms = xuid, name, op, Inv(), [], []
    def send_message(self, m):
        self.msgs.append(m)
    def send_popup(self, m):
        pass
    def send_form(self, f):
        self.forms.append(f)
class Server:
    command_sender = None
    def __init__(self):
        self.players = []
    @property
    def online_players(self):
        return self.players
    def dispatch_command(self, sender, cmd):   # replaceitem entity "<name>" slot.armor.<slot> 0 <item> 1 0 {...}
        parts = cmd.split()
        who, slot, item = parts[2].strip('"'), parts[3].split(".")[-1], parts[5]
        p = next(x for x in self.players if x.name == who)
        ok("item_lock" in cmd and "keep_on_death" in cmd, f"{item} is locked in its slot and kept on death") if slot == "head" else None
        setattr(p.inventory, U.ARMOR[slot], Stack(item))
        return True
class Police:
    roles = {}
    def role(self, x):
        return self.roles.get(str(x))
class Log:
    def warning(self, m):
        print("warn", m)
class Plugin:
    pass
plug = Plugin()
plug.economy, plug.server, plug.police, plug.logger, plug.business = Eco(), Server(), Police(), Log(), None
given = []
money.give = lambda p, stacks: given.extend(stacks if isinstance(stacks, list) else [stacks]) or 0
money.GIVE_HOOKS = []

u = U.Uniforms(plug)
p = Player()
plug.server.players.append(p)
dia = Stack("minecraft:diamond_helmet"); dia.label = "Lucky Hat"
p.inventory.helmet, p.inventory.boots = dia, Stack("minecraft:iron_boots")

# not a police officer: no police uniform
u.jobs_for(p, lambda pl, jobs: ok("police" not in jobs, "no police uniform without the role"))
Police.roles["1"] = "officer"
u.jobs_for(p, lambda pl, jobs: ok("police" in jobs, "officers can start a police shift"))

u.start(p, "police")
inv = p.inventory
ok(u.on_shift(p) and plug.economy.cfg[U.CONFIG]["1"]["saved"]["head"]["name"] == "Lucky Hat", "own armor saved to the database first")
ok(all(getattr(inv, a).type == C.uniform_id("police", s) for s, a in U.ARMOR.items()), "the whole uniform goes on")
u.start(p, "police")
ok(any("already" in m for m in p.msgs), "can't start twice")

u.end(p, "done")
ok(inv.helmet.type == "minecraft:diamond_helmet" and inv.helmet.label == "Lucky Hat" and inv.boots.type == "minecraft:iron_boots"
   and inv.chestplate is None and inv.leggings is None, "ending the shift puts the own armor back, uniform gone")
ok(not u.on_shift(p) and not given, "nothing extra handed out")

# leaving mid-shift (or a restart): back on the next join, even if something sits in the slot
u.start(p, "police")
inv.slots[3] = Stack(C.uniform_id("police", "head"))    # somehow a uniform piece in the bag
u2 = U.Uniforms(plug)                                     # the server restarted
inv.helmet = Stack("minecraft:carved_pumpkin")
u2.on_join(p)
ok(not u2.on_shift(p) and inv.slots[3] is None and inv.chestplate is None, "next join: uniform pieces removed")
ok(inv.helmet.type == "minecraft:carved_pumpkin" and given and given[0].type == "minecraft:diamond_helmet", "an occupied slot sends the saved item to the bag")
given.clear()

# a minigame has the inventory put away: the clothes go to its keep-for-later store
kept = []
u2.start(p, "police")
money.GIVE_HOOKS.append(lambda pl, stacks: kept.extend(stacks) or True)
u2.end(p)
ok(sorted(k.type for k in kept) == ["minecraft:carved_pumpkin", "minecraft:iron_boots"] and inv.helmet is None and not u2.on_shift(p), "minigames keep the clothes for after the game")
money.GIVE_HOOKS.clear()

# losing the job ends the shift; strays on anyone else are removed
u2.start(p, "police")
Police.roles.pop("1")
u2.tick()
ok(not u2.on_shift(p) and inv.chestplate is None, "losing the police job ends the shift")
q = Player("2", "Alex")
plug.server.players.append(q)
q.inventory.leggings = Stack(C.uniform_id("chef", "legs"))
q.inventory.slots[0] = Stack(C.uniform_id("cashier", "chest"))
u2.tick()
ok(q.inventory.leggings is None and q.inventory.slots[0] is None, "stray uniform pieces are taken away")

# staff can try any uniform; menu offers it
s = Player("3", "Admin", op=True)
plug.server.players.append(s)
u2.menu(s)
ok(len([b for b in s.forms[-1].buttons if "Start shift" in b[0]]) == 4, "staff see all four uniforms")

print("FAILED" if fails else "ALL PASSED", fails)
sys.exit(1 if fails else 0)
