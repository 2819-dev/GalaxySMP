"""A flat pretend world with streets, roads and traffic, for test_roads.py and test_traffic.py."""
import json, os, sqlite3, sys, types
fails = []
def ok(c, what):
    print("PASS" if c else "FAIL", what)
    if not c: fails.append(what)

mod = lambda n: sys.modules.setdefault(n, types.ModuleType(n))
mod("endstone")
form_mod, ev_mod = mod("endstone.form"), mod("endstone.event")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_button(self, text, icon=None, on_click=None): self.buttons.append(types.SimpleNamespace(text=text, on_click=on_click))
form_mod.ActionForm = form_mod.ModalForm = Form
form_mod.Dropdown = form_mod.Slider = form_mod.Toggle = form_mod.TextInput = lambda *a, **k: a
ev_mod.PlayerInteractEvent = types.SimpleNamespace(Action=types.SimpleNamespace(RIGHT_CLICK_BLOCK=1))
src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "endstone_galaxylink")
pkg = types.ModuleType("endstone_galaxylink"); pkg.__path__ = [src]; sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import roads as R, streets as S, traffic as T
fails = []
def ok(c, what):
    print("PASS" if c else "FAIL", what)
    if not c: fails.append(what)

class Block:
    def __init__(self, dim, *c): self.dimension, self.c, (self.x, self.y, self.z) = dim, c, c
    @property
    def _v(self):
        if self.c in self.dimension.w: return self.dimension.w[self.c]
        return ("minecraft:air", {}) if self.y > 64 else ("minecraft:grass_block", {}) if self.y == 64 else ("minecraft:dirt", {})
    @property
    def type(self): return self._v[0]
    @property
    def data(self): return types.SimpleNamespace(type=self._v[0], block_states=self._v[1])
    def set_data(self, d, physics=True): self.dimension.w[self.c] = d
class Dim:
    name = "Overworld"
    actors = []
    loaded_chunks = [types.SimpleNamespace(x=x, z=z) for x in range(-40, 41) for z in range(-40, 41)]
    def __init__(self): self.w = {}
    def get_block_at(self, x, y, z): return Block(self, int(x), int(y), int(z))
    def at(self, x, y, z): return Block(self, x, y, z).type.split(":")[1]
dim = Dim()
class Player:
    is_valid, is_sneaking = True, False
    def __init__(self, name, op): self.name, self.xuid, self.unique_id, self.is_op, self.dimension, self.msgs, self.forms = name, name, name, op, dim, [], []
    def send_message(self, m): self.msgs.append(m)
    def send_form(self, f): self.forms.append(f)
me, bob = Player("Hillel", True), Player("Bob", False)
tasks, lines, P = [], [], {}
server = types.SimpleNamespace(online_players=[me, bob], command_sender=None, level=types.SimpleNamespace(dimensions=[dim], time=6000), get_player=lambda u: {"Hillel": me, "Bob": bob}.get(u),
    create_block_data=lambda b, s=None: (b, dict(s or {})), dispatch_command=lambda w, line: lines.append(line) or True,
    scheduler=types.SimpleNamespace(run_task=lambda pl, fn, delay=0, period=0: tasks.append(fn)))
def drain(gen):
    for _ in gen: pass
    while tasks: tasks.pop(0)()
plots = types.SimpleNamespace(plots=P, run=drain, label=lambda p: p["name"], at=lambda *a: None, may_build=lambda p, q: True, has_tool=lambda p, k: False, give_tool=lambda p, k: None, tool_kind=lambda s: s)
db = sqlite3.connect(":memory:")
plugin = types.SimpleNamespace(server=server, economy=types.SimpleNamespace(db=db, get_config=lambda k: None), plots=plots, _voice=None, chatfilter=None,
                               logger=types.SimpleNamespace(warning=lambda m: (print("WARN", m), fails.append(m))))
st = plugin.streets = S.Streets(plugin)
tr = plugin.traffic = T.Traffic(plugin)
rd = plugin.roads = R.Roads(plugin)

def road(a, b, name="", sfx="st", size=1, sw=2, surface=0, build=True, cross=3, limit=1, lamps=False):
    """Two taps and the forms, like a player. Returns the last message."""
    rd.first.clear(); n = len(me.forms)
    rd.tap(me, "Overworld", *a); rd.tap(me, "Overworld", *b)
    me.forms[-1].on_submit(me, json.dumps([size, sw, name, S.ORDER.index(sfx), surface, cross, limit, lamps]))
    while tasks: tasks.pop(0)()
    if len(me.forms) == n + 2 and build:
        me.forms[-1].buttons[0].on_click(me)
    return me.msgs[-1]
def undo(rid): rd.ask(me, rid); me.forms[-1].buttons[0].on_click(me)
def row(x, y=64, z0=-8, z1=8): return [dim.at(x, y, z) for z in range(z0, z1 + 1)]
snap = lambda: {c: v for c, v in dim.w.items() if v != Block(Dim(), *c)._v}

