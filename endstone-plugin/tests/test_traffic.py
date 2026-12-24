"""Traffic lights, stop signs, speed limits, street lights and speeding tickets (traffic.py), with the Road Builder.
Run from endstone-plugin:  PYTHONPATH=src python3 tests/test_traffic.py"""
from road_world import *
import math, re

kinds = lambda k: [s for s in tr.items.values() if s["kind"] == k]
at = lambda ss: sorted((s["x"], s["z"], s["facing"]) for s in ss)
top = lambda s: Block(dim, s["x"], s["y"] + s["high"], s["z"]).data
AUTO = dict(cross=0, limit=0, lamps=True)
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
pack = lambda n: json.load(open(os.path.join(root, "behavior-pack/src/blocks", n + ".json")))["minecraft:block"]["description"]["states"]
ok(pack("speed_limit")["galaxysmp:limit"] == T.LIMITS and pack("traffic_light")["galaxysmp:light"] == ["red", "yellow", "green"] and pack("street_light")["galaxysmp:lit"] == [False, True],
   "the blocks pack has the states the plugin sets")

# the clock
seen = [(T.light_for("x", t), T.light_for("z", t)) for t in range(T.CYCLE)]
ok(all("red" in s for s in seen) and {s[0] for s in seen} == {s[1] for s in seen} == {"red", "yellow", "green"}, "never two ways green (or yellow) at once")
ok(("red", "red") in seen, "a moment of red for everyone in between")

# one road: a limit sign for each way in, street lights on both sides
start = snap()
road((0, 64, 0), (100, 64, 0), "Galaxy", "ave", **AUTO)
ok(at(kinds("speed")) == [(5, 5, "west"), (95, -5, "east")] and all(s["limit"] == 40 for s in kinds("speed")), "a speed limit sign on the right for each way in, facing the drivers")
L = kinds("lamp")
ok(len(L) == 7 and {s["z"] for s in L} == {5, -5} and all(s["facing"] == ("north" if s["z"] > 0 else "south") for s in L), "street lights on both sides, reaching over the road")
ok(dim.at(L[0]["x"], 65, L[0]["z"]) == "street_pole" and top(L[0]).type == T.LAMP and top(L[0]).block_states["galaxysmp:lit"] is False, "on poles, off by day")
me.location = bob.location = types.SimpleNamespace(x=50, y=65, z=0)
server.level.time = 14000; tr.tick()
ok(all(top(s).block_states["galaxysmp:lit"] for s in L), "on at night")
server.level.time = 1000; tr.tick()
ok(not any(top(s).block_states["galaxysmp:lit"] for s in L), "off in the morning")
one = snap()

# a main road across it: four lights
road((50, 64, -80), (50, 64, 80), "Main", "st", size=2, **AUTO)
c = at(kinds("light"))
ok(len(c) == 4 and [f for *_, f in c] and {f for *_, f in c} == {"north", "south", "east", "west"}, f"four traffic lights where a main road crosses {c}")
ok(all((x - 50) * {"west": 1, "east": -1}.get(f, 0) + z * {"north": 1, "south": -1}.get(f, 0) > 0 for x, z, f in c), "each on the far side, facing its drivers")
ok(all(dim.at(x, 64, z) == "smooth_stone" for x, z, _ in c), "on the sidewalk")
posts = [(s["x"], s["z"]) for s in [*st.signs.values(), *tr.items.values()]]
ok(len(posts) == len(set(posts)), "nothing stands in the same spot")
tr.tick()
lit = {s["facing"]: top(s).block_states["galaxysmp:light"] for s in kinds("light")}
ok(lit["west"] == lit["east"] and lit["north"] == lit["south"] and "red" in (lit["west"], lit["north"]), f"they show the right color {lit}")
ok(tr.limits() == {"galaxy ave": 40, "main st": 50}, "each street has its own limit")

# a T with a street: only the road that ends has to stop
road((20, 64, 60), (20, 64, 2), "Elm", "rd", **AUTO)
s = kinds("stop"); r3 = rd.roads[3]
ok(len(s) == 1 and s[0]["facing"] == "south" and s[0]["x"] < 0 + 20 + 7 and s[0]["z"] in (5, 6, 7, 8), f"one stop sign at a T, for the road that ends {at(s)}")
undo(3)
road((20, 64, -60), (20, 64, 60), "Oak", "ln", **AUTO)
ok(len(kinds("stop")) == 4, "stop signs all around where two streets cross")
undo(max(rd.roads))
road((5, 64, -60), (5, 64, 60), "Pine", "ln", size=0, sw=1, cross=0, limit=0, lamps=False)
ok(len(kinds("stop")) == 2 and all(q["facing"] in ("north", "south") for q in kinds("stop")), "a side street waits for the street")
ok(any(q["facing"] == "west" and q["z"] == 5 and q["x"] != 5 for q in kinds("speed")) and tr.limits()["galaxy ave"] == 40, "a limit sign in the way moves next to the crossing")
undo(max(rd.roads))
ok(sum(q["limit"] == 40 for q in kinds("speed")) == 2 and (5, 5, "west") in at(kinds("speed")), "and back when that road goes")

# speeding
tickets = []
plugin.police = types.SimpleNamespace(rules={"speeding": 2500}, role=lambda x: None, ticket=lambda *a, **k: tickets.append((a, k)))
bob.pops = []; bob.send_popup = bob.pops.append
def drive(kmh, secs, t0, x0=5.0, z=2.0):
    n = int(secs / 0.5)
    for i in range(n + 1):
        tr.on_drive(bob, {"plate": "ABC123"}, x0 + kmh / 3.6 * 0.5 * i % 40, 65, z, now=t0 + i * 0.5) if kmh / 3.6 * 0.5 * i < 40 else None
drive(45, 3, 1000); ok(not bob.pops and not tickets, "a little over is fine")
drive(70, 1.0, 2000); ok(not bob.pops, "a short moment too")
tr.driven.clear()
for i in range(11): tr.on_drive(bob, {"plate": "ABC123"}, 65 / 3.6 * 0.5 * i, 65, 2, now=3000 + i * 0.5)     # along the avenue at 65 km/h
ok(bob.pops and "40" in bob.pops[0], "first a warning")
ok(len(tickets) == 1 and tickets[0][0][2] == "speeding" and tickets[0][0][3] in (2500, 5000) and tickets[0][1]["plate"] == "ABC123", f"then one ticket {tickets}")
ok([T.price(2500, o) for o in (10, 19, 20, 35, 90)] == [2500, 2500, 5000, 7500, 7500], "the price grows with the speed")
tickets.clear(); tr.driven.clear(); tr.ticketed.clear(); plugin.police.rules["speeding"] = 0
for i in range(11): tr.on_drive(bob, {}, 9 * i, 65, 2, now=5000 + i * 0.5)
ok(not tickets, "no tickets when staff turned them off")
ok(tr.limit_at("Overworld", 5, 65, 40) is None and tr.limit_at("Overworld", 50, 65, 0) == 50 and tr.limit_at("Overworld", 10, 75, 0) is None, "no limit off the road; the higher one at a crossing")

# by hand
def place(kind, x, z, facing):
    dim.w[(x, 65, z)] = (T.KINDS[kind], {"minecraft:cardinal_direction": facing})
    tr.on_placed(types.SimpleNamespace(block_replaced=Block(dim, x, 65, z), player=me))
    while tasks: tasks.pop(0)()
import endstone_galaxylink.streets as SS
given = []
sys.modules.setdefault("endstone.inventory", types.ModuleType("endstone.inventory")).ItemStack = lambda i, n=1: given.append(i)
T.money.give = lambda *a, **k: None
place("lamp", 0, 40, "north"); ok(dim.at(0, 65, 40) == "street_pole" and dim.at(0, 69, 40) == "street_light", "one placed by hand gets its poles")
i = max(tr.items); me.forms.clear(); tr.page(me, i); me.forms[-1].buttons[0].on_click(me)
ok(i not in tr.items and dim.at(0, 65, 40) == dim.at(0, 69, 40) == "air" and given == [T.LAMP], "and comes down through its menu")
place("speed", 0, 200, "west"); ok(dim.at(0, 65, 200) == "air" and "next to a street" in me.msgs[-1], "a limit sign needs a road")
place("speed", 66, 5, "west"); me.forms[-1].on_submit(me, json.dumps([0]))
ok({q["limit"] for q in kinds("speed") if T.axis_of(q["facing"]) == "x"} == {20}, "changing one sign changes the whole road")
tr.swap([], [max(tr.items)])
ev = types.SimpleNamespace(player=bob, block_placed_state=types.SimpleNamespace(type=T.STOP), is_cancelled=False)
ok(tr.on_place(ev) and ev.is_cancelled, "players can't put them up")
ok(T.Traffic(plugin).items == tr.items, "remembered after a restart")
x = kinds("light")[0]; del dim.w[(x["x"], x["y"], x["z"])]; tr.shown.clear(); tr.tick(); ok(dim.at(x["x"], x["y"], x["z"]) == "street_pole", "a missing pole comes back")

# everything goes with its road
undo(max(rd.roads))
ok(not kinds("light") and at(kinds("lamp")) == at(L), "its lights go with the main road, and the street lights that made room come back")
undo(1)
ok(not tr.items and not st.signs and snap() == start, "nothing is left after the last one")
print("\nFAILED" if fails else "\nall good", fails or "")
sys.exit(1 if fails else 0)
