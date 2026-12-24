"""The Editor (editor.py): fill, replace, copy, turn, move, repeat, flat land, what it leaves alone, undo and redo.
Run from endstone-plugin:  PYTHONPATH=src python3 tests/test_editor.py"""
import json, os, sqlite3, sys, types
mod = lambda n: sys.modules.setdefault(n, types.ModuleType(n))
mod("endstone")
form_mod, ev_mod, blk_mod = mod("endstone.form"), mod("endstone.event"), mod("endstone.block")
class Form:
    def __init__(self, title="", content="", controls=None, submit_button="", on_submit=None, on_close=None):
        self.title, self.content, self.controls, self.on_submit, self.buttons = title, content, controls or [], on_submit, []
    def add_label(self, text, *a, **k):
        self.__dict__.setdefault("labels", []).append(text)
    add_header = add_label
    def add_divider(self, *a, **k):
        pass
    def add_button(self, text, icon=None, on_click=None): self.buttons.append(types.SimpleNamespace(text=text, on_click=on_click))
form_mod.ActionForm = form_mod.ModalForm = Form
form_mod.Dropdown = form_mod.Slider = form_mod.Toggle = form_mod.TextInput = lambda *a, **k: a
ev_mod.PlayerInteractEvent = types.SimpleNamespace(Action=types.SimpleNamespace(RIGHT_CLICK_BLOCK=1, RIGHT_CLICK_AIR=2))
class BlockType: pass
blk_mod.BlockType = BlockType
src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "endstone_galaxylink")
pkg = types.ModuleType("endstone_galaxylink"); pkg.__path__ = [src]; sys.modules["endstone_galaxylink"] = pkg
from endstone_galaxylink import editor as E
fails = []
def ok(c, what):
    print("PASS" if c else "FAIL", what)
    if not c: fails.append(what)

ids = {}
def data(t, s=None):
    s = dict(s or {})
    return types.SimpleNamespace(type=t, block_states=s, runtime_id=ids.setdefault((t, json.dumps(s, sort_keys=True)), len(ids)))
class Block:
    def __init__(self, dim, *c): self.dimension, self.c, (self.x, self.y, self.z) = dim, c, c
    @property
    def data(self): return self.dimension.w.get(self.c) or data("minecraft:air" if self.y > 64 else "minecraft:grass_block" if self.y == 64 else "minecraft:dirt")
    @property
    def type(self): return self.data.type
    def set_data(self, d, physics=True): self.dimension.w[self.c] = d
class Dim:
    name = "Overworld"
    loaded_chunks = [types.SimpleNamespace(x=x, z=z) for x in range(-20, 21) for z in range(-20, 21)]
    def __init__(self): self.w = {}
    def get_block_at(self, x, y, z): return Block(self, x, y, z)
    def at(self, x, y, z): return Block(self, x, y, z).type.split(":")[1]
dim = Dim()
def put(x, y, z, t, **s): dim.w[(x, y, z)] = data(t if ":" in t else "minecraft:" + t, s)
class Player:
    is_valid, is_sneaking = True, False
    def __init__(self, name, op):
        self.name, self.xuid, self.unique_id, self.is_op, self.dimension, self.msgs, self.forms = name, name, name, op, dim, [], []
        self.location = types.SimpleNamespace(x=0, y=65, z=0, yaw=0.0)
    def has_permission(self, p): return self.is_op
    def send_message(self, m): self.msgs.append(m)
    def send_form(self, f): self.forms.append(f)
me, bob = Player("Hillel", True), Player("Bob", False)
P, jobs = {}, []
server = types.SimpleNamespace(online_players=[me, bob], command_sender=None, level=types.SimpleNamespace(dimensions=[dim]), get_player=lambda u: {"Hillel": me, "Bob": bob}.get(u),
    create_block_data=data, dispatch_command=lambda w, line: True, get_registry=lambda t: [types.SimpleNamespace(id="minecraft:" + n) for n in ("stone", "oak_door", "oak_trapdoor", "chest", "oak_planks", "dark_oak_planks", "fire")])
def drain(gen):
    for _ in gen: pass
plots = types.SimpleNamespace(plots=P, run=drain, label=lambda p: p["name"], bypasses=lambda p, q: False, has_tool=lambda p, k: True, give_tool=lambda p, k: None, tool_kind=lambda s: s)
cfg = types.SimpleNamespace(cfg={"spleef": {}}, blocks=[], tiles={}, held={}, plates={}, index={}, list={})
db = sqlite3.connect(":memory:")
plugin = types.SimpleNamespace(server=server, economy=types.SimpleNamespace(db=db), plots=plots, elevators=cfg, bedwars=cfg, buildcontest=cfg, arcade=cfg, crates=cfg, logosigns=cfg, plates=cfg,
                               parkour=cfg, roads=types.SimpleNamespace(menu=lambda p: None), logger=types.SimpleNamespace(warning=lambda m: (print("WARN", m), fails.append(m))))
ed = plugin.editor = E.Editor(plugin)
def sel(a, b): ed.sel["Hillel"] = {"dim": "Overworld", "a": a, "b": b}
def snap(): return {c: ids[(d.type, json.dumps(d.block_states, sort_keys=True))] for c, d in dim.w.items() if d.runtime_id != Block(Dim(), *c).data.runtime_id}

# taps and fill
ed.tap(me, "Overworld", 0, 65, 0); ed.tap(me, "Overworld", 0, 65, 0)
ok(not me.forms and ed.sel["Hillel"]["b"] is None, "tapping the first corner twice doesn't count as two corners")
ed.tap(me, "Overworld", 4, 68, 4)
ok("5 x 5, 4 high" in me.forms[-1].content, "the menu opens after the second corner")
start = snap()
ed.fill(me, "room", "minecraft:stone")
ok(dim.at(0, 65, 0) == dim.at(2, 68, 2) == dim.at(2, 65, 2) == "stone" and dim.at(2, 66, 2) == "air", "a hollow room has walls, a floor and a ceiling")
room = snap(); ed.undo(me); ok(snap() == start, "undo puts everything back")
ed.undo(me, True); ok(snap() == room, "redo does it again")
put(0, 65, 0, "gold_block"); ed.undo(me); ok(dim.at(0, 65, 0) == "gold_block" and "stayed" in me.msgs[-1], "a block changed since then stays"); dim.w.clear()

# what it leaves alone
put(1, 65, 1, "chest"); put(2, 65, 1, "galaxysmp:street_light")
P[1] = {"id": 1, "name": "Bob's plot", "dim": "Overworld", "kind": "plot", "owner": "Bob", "x1": 3, "x2": 9, "z1": 3, "z2": 9, "top": 200}
P[2] = {"id": 2, "name": "Spawn", "dim": "Overworld", "kind": "area", "x1": -50, "x2": 50, "z1": -50, "z2": 50, "top": 200}
cfg.held = {("Overworld", 0, 65, 4): 1}
n = len(me.forms); ed.fill(me, "floor", "minecraft:stone")
ok(len(me.forms) == n + 1 and "left alone" in me.forms[-1].content and "Bob's plot" in me.forms[-1].content and dim.at(0, 65, 0) == "air", "it asks first when something has to stay")
me.forms[-1].buttons[0].on_click(me)
ok(dim.at(1, 65, 1) == "chest" and dim.at(2, 65, 1) == "street_light" and dim.at(3, 65, 3) == dim.at(0, 65, 4) == "air" and dim.at(0, 65, 0) == "stone", "chests, our blocks, wall signs and other players' plots stay")
ed.clear(me); me.forms[-1].buttons[0].on_click(me); ok(dim.at(1, 65, 1) == "chest", "clearing keeps chests too")
me.is_op = False; g = ed.guard(me, "Overworld", (0, 0, 0, 9, 99, 9)); me.is_op = True
ok(g(0, 65, 0) == "Spawn", "someone with only the permission can't change protected areas")
P.clear(); cfg.held = {}; dim.w.clear()
P[1] = {"id": 1, "name": "Mine", "dim": "Overworld", "kind": "plot", "owner": "Hillel", "x1": 0, "x2": 9, "z1": 0, "z2": 9, "top": 200}
ok(ed.guard(me, "Overworld", (0, 0, 0, 9, 99, 9))(1, 65, 1) is None, "your own plot can be changed"); P.clear()

# replace, copy, turn
put(0, 65, 0, "oak_stairs", weirdo_direction=3, upside_down_bit=False); put(2, 65, 1, "red_wool"); sel((0, 65, 0), (2, 66, 1))
ed.replace(me, "minecraft:red_wool", "minecraft:blue_wool"); ok(dim.at(2, 65, 1) == "blue_wool" and dim.at(0, 65, 0) == "oak_stairs", "replace changes only that block")
ed.copy(me); ed.tap(me, "Overworld", 20, 64, 20); f = me.forms[-1]
f.buttons[1].on_click(me); me.forms[-1].buttons[0].on_click(me)
s = dim.w.get((20, 65, 19))
ok(s and s.type == "minecraft:oak_stairs" and s.block_states["weirdo_direction"] == 0 and dim.at(19, 65, 21) == "blue_wool", "a copy can be turned: its blocks turn with it")
piece = ed.clip["Hillel"]
ok([list(piece.turned(4).cells), piece.turned(4).pal] == [list(piece.cells), piece.pal] and E.Piece.unpack(piece.pack()).turned(1).pal == piece.turned(1).pal, "four turns are none, and saving keeps it whole")
T = E.turn_states
ok(all(T(b, T(b, T(b, T(b, st)))) == st for b, st in [("minecraft:glow_lichen", {"multi_face_direction_bits": 13}), ("minecraft:rail", {"rail_direction": 6}), ("minecraft:oak_trapdoor", {"direction": 1}),
    ("minecraft:tube_coral_wall_fan", {"coral_direction": 2}), ("minecraft:x_wall", {"wall_connection_type_north": "tall", "wall_connection_type_east": "none", "wall_connection_type_south": "short", "wall_connection_type_west": "none"}),
    ("minecraft:lever", {"lever_direction": "down_east_west"}), ("minecraft:vine", {"vine_direction_bits": 5})]), "every kind of direction comes back after four turns")

# move and repeat
dim.w.clear(); put(0, 65, 0, "red_wool"); put(1, 65, 0, "blue_wool"); sel((0, 65, 0), (1, 65, 0)); before = snap()
ed.move(me, (1, 0, 0), 1)
ok([dim.at(x, 65, 0) for x in range(4)] == ["air", "red_wool", "blue_wool", "air"] and ed.sel["Hillel"]["a"] == (1, 65, 0), "moving one block over itself works, and the selection goes along")
ed.undo(me); ok(snap() == before, "a move is one undo")
put(5, 65, 0, "chest"); sel((0, 65, 0), (1, 65, 0)); before = snap(); ed.move(me, (1, 0, 0), 4); ok(snap() == before and "in the way" in me.msgs[-1], "nothing moves onto a chest"); del dim.w[(5, 65, 0)]
sel((0, 65, 0), (1, 65, 0)); ed.repeat(me, (1, 0, 0), 3, 1)
ok([dim.at(x, 65, 0) for x in range(12)] == ["red_wool", "blue_wool", "air"] * 4, "a row of copies with a gap")

# flat land
dim.w.clear()
for y in (65, 66): put(1, y, 1, "dirt")
for y in (64, 63, 62): put(3, y, 3, "air")
put(5, 65, 5, "stone_bricks"); put(5, 66, 5, "dirt"); before = snap()
sel((0, 64, 0), (6, 64, 6)); ed.flat(me)
ok(dim.at(1, 65, 1) == "air" and dim.at(3, 64, 3) == "grass_block" and dim.at(3, 62, 3) == "dirt" and dim.at(5, 66, 5) == "dirt", "hills go, holes fill, buildings stay")
ed.undo(me); ok(snap() == before, "and back")

# limits and people
sel((0, 0, 0), (200, 0, 0)); ed.fill(me, "all", "minecraft:stone"); ok("up to 128" in me.msgs[-1], "too long is refused")
sel((0, 0, 0), (100, 99, 100)); ed.fill(me, "all", "minecraft:stone"); ok("150,000" in me.msgs[-1], "too many blocks is refused")
sel((0, 300, 0), (1, 319, 1)); ed.move(me, (0, 1, 0), 5); ok("top or bottom" in me.msgs[-1], "the world has an end")
ed.command(bob); ok("Only admins" in bob.msgs[-1] and not bob.forms, "players can't use it")
ok(ed.find("oak planks") == ["minecraft:oak_planks", "minecraft:dark_oak_planks"] and ed.names() == ["minecraft:dark_oak_planks", "minecraft:oak_planks", "minecraft:oak_trapdoor", "minecraft:stone"], "searching a block; chests, doors and fire can't be picked")
for _ in range(40): sel((0, 70, 0), (0, 70, 0)); ed.fill(me, "all", "minecraft:stone" if dim.at(0, 70, 0) == "air" else "minecraft:dirt")
ok(db.execute("SELECT COUNT(*) FROM editor_history").fetchone()[0] <= E.HISTORY, "old changes are forgotten")
print("\nAll good" if not fails else f"\n{len(fails)} FAILED: {fails}"); sys.exit(bool(fails))
