"""The Road Builder (roads.py): shapes, crossings, corners, slopes, signs, what it refuses, and taking a road away.
Run from endstone-plugin:  PYTHONPATH=src python3 tests/test_roads.py"""
from road_world import *

# a plain street
dim.w[(50, 65, 0)] = ("minecraft:short_grass", {}); dim.w[(51, 65, 3)] = ("minecraft:oak_log", {"pillar_axis": "x"}); dim.w[(52, 64, 0)] = dim.w[(52, 63, 0)] = ("minecraft:air", {})
before = snap()
m = road((0, 64, 0), (100, 64, 2), "galaxy", "ave")
ok("Galaxy Ave is ready" in m, "a road is built from two taps")
W, G, Y, Z = "smooth_stone", "gray_concrete", "yellow_concrete", "white_concrete"
ok(row(10)[2:15] == [W, W, G, G, G, G, G, G, G, G, G, W, W] and row(12)[8] == Y, "9 blocks of road with a dashed middle line, 2 of sidewalk on each side")
ok(dim.at(50, 65, 0) == dim.at(51, 65, 3) == "air" and dim.at(52, 63, 0) == "stone", "plants and trees go, dips are filled")
ok(dim.at(10, 64, 7) == "grass_block" and dim.at(101, 64, 0) == "grass_block", "nothing next to it changes")
sg = list(st.signs.values())
ok(sorted((s["x"], s["z"]) for s in sg) == [(1, 5), (99, 5)] and dim.at(1, 65, 5) == "street_pole" and st.streets["galaxy ave"]["axis"] == "x", "a street sign at both ends, on the same sidewalk")

# a crossing
mid = snap(); signs1 = json.dumps(sorted(st.signs.items()))
m = road((40, 64, -60), (40, 64, 60), "Main", "st")
ok("ready" in m, "a second road crosses it")
ok(dim.at(40, 64, 0) == dim.at(43, 64, 3) == G, "the lanes run through")
ok([dim.at(x, 64, 5) for x in range(34, 47)] == [W, W, Z, G, Z, G, Z, G, Z, G, Z, W, W], "a zebra crossing over the new road")
ok([dim.at(45, 64, z) for z in range(-6, 7)] == [W, W, Z, G, Z, G, Z, G, Z, G, Z, W, W], "and one over the old road")
c = [s for s in st.signs.values() if s.get("b")]
ok(len(c) == 1 and c[0]["a"] == ["Main", "st"] and c[0]["b"] == ["Galaxy", "ave"] and dim.at(c[0]["x"], 64, c[0]["z"]) == W, "one corner sign with both names, on a sidewalk corner")
ok(st.streets["main st"]["axis"] == "z" and st.streets["galaxy ave"]["axis"] == "x" and len(st.streets["main st"]["pts"]) == 3, "both streets keep their direction")

# a T, a longer piece, a corner
m = road((80, 64, 40), (80, 64, 1), "Elm", "rd", size=0, sw=1)
r = list(rd.roads.values())[-1]
ok("ready" in m and r["t0"] == 5 and dim.at(80, 64, 5) in (Z, G) and dim.at(80, 64, 4) == G and dim.at(80, 64, -5) == W, "a road that ends at another stops at its curb (T)")
m = road((102, 64, 1), (160, 64, 0), "galaxy", "ave")
r = list(rd.roads.values())[-1]
ok("ready" in m and r["t0"] == 101 and r["c"] == 0 and dim.at(100, 64, 0) != "grass_block" and len(st.streets["galaxy ave"]["pts"]) == 5, "the same street goes on where it ended, without a double sign")
m = road((159, 64, 0), (159, 64, -70), "Oak", "ln")
r = list(rd.roads.values())[-1]
ok("ready" in m and r["c"] == 156 and r["t1"] == 4 and dim.at(160, 64, 4) == G and dim.at(161, 64, 0) == W and dim.at(161, 64, 6) == W, "at the other road's end it makes a corner with a sidewalk around it")

# slopes and wide roads
m = road((-200, 64, 0), (-100, 74, 0), "Hill", "rd", size=2)
r = list(rd.roads.values())[-1]; hs = [R.height(r, t) for t in range(-200, -99)]
ok("ready" in m and hs[0] == 64 and hs[-1] == 74 and max(b - a for a, b in zip(hs, hs[1:])) == 1 and hs == sorted(hs), "a slope climbs one block at a time")
ok([dim.at(-197, 64, z) for z in (0, 5, 9, 10)] in ([Y, Z, G, W], [Y, G, G, W]), "a main road has two lanes each way")

# what it refuses
def no(why, *a, **k):
    n, s = len(rd.roads), snap(); m = road(*a, **k); ok(why in m and len(rd.roads) == n and snap() == s, f"refused: {why} ({m[2:70]}...)")
no("too steep", (-100, 64, 100), (-80, 80, 100))
no("on top of", (20, 64, 3), (70, 64, 3))
no("isn't level", (60, 66, -40), (60, 66, 40), "Fir", "st")
no("other way", (-60, 64, -40), (-60, 64, 40), "Galaxy", "ave")
no("another line", (0, 64, 120), (60, 64, 120), "Galaxy", "ave")
dim.w[(20, 65, 200)] = ("minecraft:chest", {}); no("chest in the way", (0, 64, 200), (60, 64, 200))
dim.w[(20, 65, 200)] = ("minecraft:water", {}); no("under water", (0, 64, 200), (60, 64, 200))
dim.w[(20, 65, 200)] = ("galaxysmp:fridge", {}); no("fridge in the way", (0, 64, 200), (60, 64, 200))
del dim.w[(20, 65, 200)]
P[1] = {"id": 1, "name": "Bob's plot", "dim": "Overworld", "kind": "plot", "x1": 20, "x2": 30, "z1": 205, "z2": 215, "top": 200}
no("Bob's plot", (0, 64, 200), (60, 64, 200)); P.clear()
st.swap([{**sg[0], "x": 30, "z": 201, "a": ["Old", "rd"]}]); no("Old Rd is in the way", (0, 64, 200), (60, 64, 200)); st.swap([], [max(st.signs)])
m = road((0, 72, 30), (0 + 60, 72, 30)); ok("ready" in m and dim.at(43, 64, 30) == G and dim.at(40, 72, 30) in (G, Y) and dim.at(20, 71, 30) == "air", "a road high above another is a bridge, not a crossing")
dim.w[(20, 65, 200)] = ("minecraft:oak_planks", {}); n = len(rd.roads); road((0, 64, 200), (60, 64, 200), build=False)
ok("oak planks" in me.forms[-1].content and len(rd.roads) == n, "it says which built blocks would go, and waits for the button")
rd.build(bob, dict(r)); ok(len(rd.roads) == n, "players can't build roads")

# taking them away
rd.ask(me, 1); ok("Take that one away first" in me.msgs[-1], "a road that others were built onto stays")
dim.w[(10, 64, 0)] = ("minecraft:gold_block", {})
again = R.Roads(plugin); ok(again.roads == rd.roads, "roads are remembered after a restart")
while len(rd.roads) > 1:
    undo(max(rd.roads))
del dim.w[(20, 65, 200)]
now = snap(); now.pop((10, 64, 0)); m2 = dict(mid); m2.pop((10, 64, 0))
diff = {k: (now.get(k), m2.get(k)) for k in set(now) | set(m2) if now.get(k) != m2.get(k)}
ok(not diff, f"after undoing the others, the first road looks like it did {list(diff.items())[:4]}")
ok(sorted((s["x"], s["z"]) for s in st.signs.values()) == [(1, 5), (99, 5)], "and has its own signs")
undo(1)
now = snap(); ok(now.pop((10, 64, 0))[0] == "minecraft:gold_block" and now == before, "the last one gives the land back, and leaves what was built since")
ok(not st.signs and not rd.roads and "1 blocks had been changed" in me.msgs[-1], "its signs are gone too")
print("\nFAILED" if fails else "\nall good", fails or "")
sys.exit(1 if fails else 0)
