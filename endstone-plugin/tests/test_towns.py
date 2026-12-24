"""Player towns in game: who can build on a plot shared with a town, sharing stopping when the owner leaves,
/town and the town chat both ways, with stand-ins for Endstone.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_towns.py"""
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
class Action:
    RIGHT_CLICK_BLOCK, RIGHT_CLICK_AIR, LEFT_CLICK_BLOCK = 1, 2, 3
ev = types.ModuleType("endstone.event")
ev.PlayerInteractEvent = types.SimpleNamespace(Action=Action)
sys.modules["endstone.event"] = ev
pkg = types.ModuleType("endstone_galaxylink")
pkg.__path__ = [src]
sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import towns as TW
from endstone_galaxylink import plots as PL
import types as _t


class Player:
    def __init__(self, name, xuid, op=False):
        self.name, self.xuid, self.is_op, self.got, self.forms = name, xuid, op, [], []
    def send_message(self, m):
        self.got.append(m)
    def send_form(self, f):
        self.forms.append(f)


class Eco:
    def __init__(self):
        self.cfg = {}
    def get_config(self, k):
        return self.cfg.get(k)
    def set_config(self, k, v):
        self.cfg[k] = v


class Voice:
    ws = True
    def __init__(self):
        self.sent = []
    def send_json(self, m):
        self.sent.append(m)


alice, bob, cara, dan = Player("Alice", "x1"), Player("Bob", "x2"), Player("Cara", "x3"), Player("Dan", "x4")
plugin = _t.SimpleNamespace(economy=Eco(), _voice=Voice(), teams=None, moderation=None, chatfilter=None,
                            server=_t.SimpleNamespace(online_players=[alice, bob, cara, dan]))
saved = []
plot = {"id": 7, "kind": "plot", "owner": "x1", "owner_name": "Alice", "members": {}, "x1": 0, "x2": 15, "z1": 0, "z2": 15, "dim": "Overworld", "y0": 64}
fake_plots = _t.SimpleNamespace(plots={7: plot}, save=lambda pid: saved.append(pid), label=lambda p: "Plot 7",
                                _owns=lambda p, pid: str(p.xuid) == plot["owner"], manage=lambda p, pid: None)
plugin.plots = fake_plots
towns = TW.Towns(plugin)
plugin.towns = towns
towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x1", "members": ["x1", "x2"], "officials": ["x2"]},
                        {"id": 2, "name": "Pine Hill", "mayor": "x3", "members": ["x3"], "officials": []}]})
ok(towns.town_of("x2")["name"] == "Maple Harbor" and towns.town_of("x4") is None, "towns load from the website message")
ok(plugin.economy.cfg["towns_cache"]["towns"][0]["id"] == 1, "towns are cached for restarts")
ok(towns.role_word(towns.town_of("x1"), "x1") == "Mayor" and towns.role_word(towns.town_of("x2"), "x2") == "Government official", "roles")

role = lambda p: PL.Plots.role(_t.SimpleNamespace(plugin=plugin), p, plot)
ok(role(bob) is None, "an unshared plot: townsfolk can't build")
towns.share_menu(alice, 7)
form = alice.forms[-1]
form.buttons[0][1](alice)
ok(plot["town"] == 1 and plugin._voice.sent[-1]["type"] == "town_plot" and plugin._voice.sent[-1]["townId"] == 1, "sharing a plot tells the website")
ok(role(bob) == "builder", "a citizen can build on a plot shared with their town")
ok(role(cara) is None and role(dan) is None, "people of another town, or no town, can't")
towns.share_menu(cara, 7)
ok(len(cara.forms) == 0, "only the owner can share a plot")

towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x2", "members": ["x2"], "officials": []}]})
ok(plot["town"] is None and plugin._voice.sent[-1]["townId"] is None, "the owner left the town: sharing stops and the website is told")
ok(role(bob) is None, "...and the town can't build there any more")

towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x1", "members": ["x1", "x2"], "officials": []}]})
plot["town"] = 1
plot["owner"] = "x9"   # sold to someone outside the town before the next update
ok(role(bob) is None, "a shared plot that changed owner doesn't let the old town build")
plot["owner"] = "x1"

bob.got.clear(); alice.got.clear(); cara.got.clear()
towns.command(bob, ["hello", "town"])
ok(any("hello town" in m for m in alice.got) and not cara.got, "/town <message> reaches the town's people only")
ok(plugin._voice.sent[-1] == {"type": "towntalk", "townId": 1, "xuid": "x2", "name": "Bob", "text": "hello town"}, "...and goes to the website")
towns.from_website({"townId": 1, "name": "Web", "text": "hi from the site"})
ok(any("hi from the site" in m and "(web)" in m for m in bob.got), "website messages show in game")
dan.got.clear()
towns.command(dan, [])
ok("not in a town" in dan.got[-1], "/town without a town explains where to find one")
towns.command(alice, [])
ok("Maple Harbor" in alice.got[-1] and "1 shared plot" in alice.got[-1], "/town shows the town and its shared plots")

# ---------- town government: permits, utilities, laws, warp ----------
towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x1", "members": ["x1", "x2"], "officials": [], "level": 2,
                         "power": False, "water": True, "cut": False, "permitsRequired": True, "permits": [{"plot": "7", "xuid": "x2"}],
                         "laws": ["no_pvp", "no_fire", "curfew"], "warp": None}]})
plot["town"] = 1
ok(role(bob) == "builder", "permits required: a citizen with an approved permit for the plot can build")
towns.update({"towns": [{"id": 1, "name": "Maple Harbor", "mayor": "x1", "members": ["x1", "x2"], "officials": [], "level": 2,
                         "power": False, "water": False, "cut": True, "permitsRequired": True, "permits": [], "laws": ["no_pvp", "no_fire", "curfew"]}]})
plot["town"] = 1
ok(role(bob) is None, "...and without a permit they can't")
ok("power is off" in (towns.utility_block(plot, "minecraft:furnace") or ""), "power off: furnaces don't work on town plots")
ok("unpaid" in (towns.utility_block(plot, "minecraft:hopper") or ""), "...and the message says the bill is unpaid")
ok("water is off" in (towns.utility_block(plot, "minecraft:dirt", "minecraft:water_bucket") or ""), "water off: no water buckets")
ok(towns.utility_block(plot, "minecraft:oak_door") is None, "doors still work")
ok(towns.no_pvp(plot) and towns.no_fire(plot, "minecraft:flint_and_steel") and towns.no_fire(plot, "minecraft:stick") is None, "laws: no PvP and no fire")
ok(towns.utility_block({"town": None}, "minecraft:furnace") is None, "plots outside towns are untouched")

class Loc:
    def __init__(self):
        self.x, self.y, self.z, self.yaw, self.pitch = 1.0, 64.0, 2.0, 0.0, 0.0
class Dim:
    name = "Overworld"
for pl in (alice, bob, cara, dan):
    pl.unique_id, pl.location, pl.dimension = pl.name, Loc(), Dim()
    pl.teleported = []
    pl.teleport = (lambda pp: (lambda loc: pp.teleported.append(loc)))(pl)
plugin.teleports = _t.SimpleNamespace(location=lambda spot: ("LOC", spot["x"]), go=lambda p, get, label: p.teleported.append(get()))
TW.Towns.curfew_now = staticmethod(lambda: True)
ok(towns.patrol(dan, None) is False and "Dan" in towns.safe, "outside town plots, a safe spot is remembered")
ok(towns.patrol(dan, plot) is True and dan.teleported, "curfew: an outsider on the town's plot is sent back")
ok(towns.patrol(bob, plot) is False, "curfew doesn't apply to the town's own people")
TW.Towns.curfew_now = staticmethod(lambda: False)
ok(towns.patrol(dan, plot) is False, "no curfew in the daytime")

alice.got.clear()
towns.command(alice, ["warp"])
ok("comes at" in alice.got[-1] or "hasn't set" in alice.got[-1], "/town warp needs level 2 and a warp")
towns.towns[1]["level"] = 2
plugin.plots.at_player = lambda p: plot
towns.command(alice, ["setwarp"])
ok(plugin._voice.sent[-1]["type"] == "town_warp" and towns.towns[1]["warp"], "/town setwarp (mayor, in a town plot) tells the website")
bob.teleported.clear()
towns.command(bob, ["warp"])
ok(bob.teleported, "/town warp takes a citizen there")
towns.command(bob, ["setwarp"])
ok("Only the mayor" in bob.got[-1], "only the mayor sets the warp")
towns.command(alice, ["announce", "Meeting", "at", "spawn"])
ok("level 4" in alice.got[-1], "announcements need level 4")
towns.towns[1]["level"] = 4
bob.got.clear()
towns.command(alice, ["announce", "Meeting", "at", "spawn"])
ok(any("Meeting at spawn" in m for m in bob.got), "the mayor's announcement reaches citizens")

print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
