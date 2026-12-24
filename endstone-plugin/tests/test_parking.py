"""Parking: the blocks, painted spaces, paying, tickets, towing and the impound.
Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_parking.py   (needs the endstone package)"""
import json
import os
import sqlite3
import time
import types
import uuid

import endstone.form


class Form:
    def __init__(s, title="", content="", controls=None, submit_button=None, on_submit=None, on_close=None):
        s.title, s.content, s.buttons, s.controls, s.on_submit = title, content, [], controls or [], on_submit

    def add_button(s, text, icon=None, on_click=None):
        s.buttons.append((text, icon, on_click))

    def add_label(s, text):
        s.__dict__.setdefault('labels', []).append(text)
        return s

    add_header = add_label


endstone.form.ActionForm = endstone.form.ModalForm = Form
endstone.form.Dropdown = endstone.form.TextInput = lambda *a, **k: a

from endstone_galaxylink import cars as C, parking as K, police as P  # noqa: E402

fails = 0


def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)


root = os.path.join(os.path.dirname(__file__), "..", "..")
for ident, name in ((K.METER, "Parking Meter"), (K.STATION, "Parking Pay Station"), (K.SIGN, "No Parking Sign")):
    key = ident.split(":")[1]
    blk = json.load(open(os.path.join(root, "behavior-pack/src/blocks", key + ".json")))["minecraft:block"]
    ok(blk["description"]["identifier"] == ident and blk["components"]["minecraft:display_name"] == name
       and os.path.exists(os.path.join(root, f"resource-pack/src/models/blocks/galaxysmp_{key}.geo.json"))
       and not os.path.exists(os.path.join(root, f"behavior-pack/src/recipes/{key}.json")), f"{name}: files, no recipe")

# ---------- painted spaces ----------
for yaw, inward in ((0, (0, 1)), (90, (-1, 0)), (180, (0, -1)), (-90, (1, 0))):
    lines, spaces = K.layout(0, 0, yaw, 3, 6)
    inside = {(x, z) for s in spaces for x in range(s[0], s[2] + 1) for z in range(s[1], s[3] + 1)}
    ok(len(spaces) == 3 and len(inside) == 3 * 3 * 5 and not inside & set(lines) and all(x * inward[0] + z * inward[1] >= 0 for x, z in lines),
       f"3 spaces facing {yaw}: 3 wide, clear of the lines, in front of you")
    right = (-inward[1], inward[0])
    ok(max(x * right[0] + z * right[1] for x, z in lines) == 12, "...going to the right")
ok(K.fee(800, 15) == 200 and K.fee(100, 1) == 2, "15 minutes at $8 an hour is $2 (rounded up to a cent)")


# ---------- stand-ins ----------
class Eco:
    def __init__(s):
        s.db, s.bal, s.cfg = sqlite3.connect(":memory:"), {}, {}

    def get(s, x): return s.bal.get(str(x), 0)
    def add(s, x, name, c): s.bal[str(x)] = s.get(x) + c
    def credit(s, p, c): s.add(p.xuid, p.name, c)
    def get_config(s, k): return json.loads(json.dumps(s.cfg.get(k)))
    def set_config(s, k, v): s.cfg[k] = json.loads(json.dumps(v))

    def take(s, x, c):
        if s.get(x) < c:
            return False
        s.bal[str(x)] -= c
        return True

    def charge(s, p, c, what=""):
        return p.is_op or s.take(p.xuid, c)


class Data:
    def __init__(s, t, st=None): s.type, s.block_states = t, st or {}


class Block:
    def __init__(s, w, x, y, z): s.w, s.x, s.y, s.z, s.dimension = w, x, y, z, w
    @property
    def data(s): return s.w.blocks.get((s.x, s.y, s.z)) or Data("minecraft:grass_block" if s.y < 64 else "minecraft:air")
    @property
    def type(s): return s.data.type
    def set_data(s, d, physics=True): s.w.blocks[(s.x, s.y, s.z)] = d


class World:
    name = "Overworld"
    def __init__(s): s.blocks = {}
    def get_block_at(s, x, y, z): return Block(s, x, y, z)


world = World()


class Player:
    def __init__(s, name, xuid, op=False, x=0.5, z=0.5, yaw=0.0):
        s.name, s.xuid, s.is_op, s.unique_id, s.is_sneaking, s.dimension = name, xuid, op, uuid.uuid4(), False, world
        s.location = types.SimpleNamespace(x=x, y=64.0, z=z, yaw=yaw)
        s.forms, s.msgs = [], []
    def send_form(s, f): s.forms.append(f)
    def send_message(s, m): s.msgs.append(m)
    def send_toast(s, *a): pass
    def send_tip(s, *a): pass
    def play_sound(s, *a): pass


def press(p, text):
    p.forms[-1].buttons and None
    hit = [b for b in p.forms[-1].buttons if text in b[0]]
    assert hit, (text, [b[0] for b in p.forms[-1].buttons])
    hit[0][2](p)


def has(p, text): return any(text in b[0] for b in p.forms[-1].buttons)
def submit(p, v): p.forms[-1].on_submit(p, json.dumps(v))


staff, cop = Player("Boss", "1", True), Player("Cop", "2")
ann, bob = Player("Ann", "3"), Player("Bob", "4")
plot = {"id": "p1", "kind": "plot", "owner": "3", "x1": 100, "x2": 140, "z1": 100, "z2": 140}


class Plots:
    def at(s, dim, x, y, z): return plot if 100 <= x <= 140 and 100 <= z <= 140 else None


plugin = types.SimpleNamespace(economy=Eco(), plots=Plots(), logger=types.SimpleNamespace(warning=print), gov_paid=[], paid_out=[])
plugin.server = types.SimpleNamespace(online_players=[staff, cop, ann, bob], create_block_data=lambda t, st=None: Data(t, st), command_sender=None,
                                      dispatch_command=lambda *a: True, level=types.SimpleNamespace(dimensions=[]),
                                      scheduler=types.SimpleNamespace(run_task=lambda pl, fn, delay=0, period=0: fn()))
plugin.server.get_player = lambda u: next((p for p in plugin.server.online_players if u in (p.unique_id, p.name)), None)
plugin.bank = types.SimpleNamespace(government_income=lambda c, memo, agency=None, player=None: plugin.gov_paid.append((c, agency)))
plugin.fuel = types.SimpleNamespace(pay_owner=lambda st, c, memo: plugin.paid_out.append((st["owner"], c)), PUMP_PRICE=1)
plugin.police = pol = P.Police(plugin)
plugin.cars = cars = C.Cars(plugin)
cars.cmd = lambda line, quiet=True: True
plugin.parking = park = K.Parking(plugin)
eco = plugin.economy
eco.bal = {"3": 100000, "4": 100000}
pol.set_role("2", "Cop", "officer")


def new_car(owner, plate):
    cid = eco.db.execute("INSERT INTO cars (xuid, data) VALUES (?, '{}')", (owner.xuid,)).lastrowid
    cars.cars[cid] = {"xuid": owner.xuid, "name": owner.name, "model": 1, "color": 0, "plate": plate, "paid": 1, "fuel": 100.0}
    return cid


def put(cid, x, z, y=64.0): cars.out[cid] = {"aid": cid, "x": x, "y": y, "z": z, "at": 0}
def older(cid, m): park.parked[cid]["since"] -= m * 60


bobs = new_car(bob, "BOB 111")

# ---------- a city meter ----------
where = ("Overworld", 0, 64, 5)
mk = "Overworld:0:64:5"
park.tap(bob, mk, "meter", None, where)
ok("isn't set up" in bob.msgs[-1], "players can't set up a city meter")
park.tap(staff, mk, "meter", plot, where)
ok("not in a player's plot" in staff.msgs[-1], "a city meter doesn't go in a player's plot")
park.tap(staff, mk, "meter", None, where)
submit(staff, ["Main St", "8"])
ok(park.lots[mk]["owner"] == "city" and park.lots[mk]["rate"] == 800, "staff set up a meter")
put(bobs, 1.5, 7.5)
cars.driving[bobs] = bob.xuid
park.tick()
ok(bobs not in park.parked, "a car with its driver isn't parked")
cars.driving.clear()
park.tick()
ok("Paid parking at Main St" in bob.msgs[-1], "the driver hears it's paid parking")
ok(park.offence(bobs) is None, "no ticket right away")
older(bobs, 6)
ok(park.offence(bobs) == ("parking_fine", "Parked without paying at Main St"), "after 5 minutes it can get a ticket")
park.page(bob, mk)
press(bob, "Sedan")
press(bob, "15 min")
ok(eco.get("4") == 99800 and plugin.gov_paid[-1] == (200, "works") and park.offence(bobs) is None, "paying: the money goes to Public Works, no ticket")
for _ in range(20):
    park.pay(bob, mk, bobs, 60)
ok(park.paid_until(bobs, mk) - time.time() <= K.MAX_AHEAD + 61 and "4 hours ahead" in bob.msgs[-1], "up to 4 hours ahead")
eco.bal["4"] = 100000
park.paid[str(bobs)]["until"] = time.time() + 100
n = len(bob.msgs)
park.tick(); park.tick()
ok(len(bob.msgs) == n + 1 and "runs out in 2 min" in bob.msgs[-1], "one warning before the time is up")
park.paid[str(bobs)]["until"] = time.time() - 10
park.tick(); park.tick()
ok(len(bob.msgs) == n + 2 and "is up" in bob.msgs[-1], "...and one when it's over")

# ---------- tickets ----------
park.paid[str(bobs)]["until"] = time.time() - 400
ok(park.on_car_tap(cop, bobs) and not park.on_car_tap(ann, bobs), "only officers get police actions from a car")
press(cop, "Write a ticket")
f = pol.store.open_fines("4")[-1]
ok((f["kind"], f["plate"], f["cents"], f["reason"]) == ("parking", "BOB 111", 2500, "Time ran out at Main St"), "a parking ticket for the owner")
park.police_page(cop, bobs)
ok(not has(cop, "ticket") and has(cop, "Tow it"), "one ticket per half hour")
park.ticket(cop, bobs, "parking_fine", "x")
ok(len(pol.store.open_fines("4")) == 1, "...also when an old menu is still open")
cops = new_car(cop, "COP 1")
put(cops, 3.5, 7.5)
park.tick()
park.police_page(cop, cops)
ok(not has(cop, "Tow") and "your own car" in cop.forms[-1].content, "officers can't ticket their own car")
cop.location.x = 500
ok("within" in park.why_not(cop, bobs), "officers have to be there")
cop.location.x = 0.5
cars.cars[cops]["xuid"] = "lot:1"
park.police_page(cop, cops)
ok(not has(cop, "Tow") and "dealership" in cop.forms[-1].content, "a dealership's test car is left alone")
cars.cars[cops]["xuid"] = "2"
cars.out.pop(cops)

# ---------- towing ----------
park.tow_page(cop, bobs)
press(cop, "Time ran out")
car = cars.cars[bobs]
ok(bobs not in cars.out and car["impound"]["why"].startswith("Time ran out") and len(car["impound"]["fines"]) == 2, "towed: the car is gone, with its open ticket and the towing fee")
cars.bring(bob, bobs)
ok("impound" in bob.msgs[-1] and bobs not in cars.out, "an impounded car can't be brought out")
cars.sell(bob, bobs)
ok(bobs in cars.cars, "...or sold")
pol.station(bob)
press(bob, "Get your car back")
ok("$125" in bob.forms[-1].buttons[0][0] and not has(bob, "Pick it up"), "the impound page shows what to pay")
park.release(bob, bobs)
ok("impound" in car, "not before it's paid")
before = eco.get("4")
press(bob, "Pay it all")
ok(eco.get("4") == before - 12500 and not pol.store.open_fines("4") and plugin.gov_paid[-1] == (10000, "police"), "paid: both tickets are settled")
pol.places["Overworld:900:64:900"] = "desk"
park.impound_page(bob, bobs)
ok(not has(bob, "Pick it up"), "picking it up happens at a Police Desk or the DMV")
bob.location.x = bob.location.z = 895
park.impound_page(bob, bobs)
press(bob, "Pick it up")
ok("impound" not in car, "picked up")
bob.location.x = bob.location.z = 0.5

# contested: the car comes back while the judge has the case
park.set_sign(staff, "Overworld:50:64:50", 5)
put(bobs, 52.0, 50.0)
park.tick()
ok("No parking here" in bob.msgs[-1] and park.offence(bobs)[0] == "no_parking_fine", "a No Parking sign")
cop.location.x = cop.location.z = 48
park.officer_tow(cop, bobs, "Parked in a no parking zone")
fid = car["impound"]["fines"][0]
pol.contest_form(bob, fid)
submit(bob, ["There was no sign"])
ok(not park.owed(car), "a contested tow doesn't hold the car")
bob.is_op = True; park.release(bob, bobs); bob.is_op = False
ok("impound" not in car, "...so its owner can have it back")

# a crashed car
car["broken"] = {"at": 0, "kmh": 40, "x": 0, "z": 0}
put(bobs, 60.0, 60.0)
park.tick()
park.tow_page(cop, bobs)
ok(has(cop, "Crashed and left behind"), "a crashed car can be towed")
press(cop, "Crashed")
bob.is_op = True; park.pay_all(bob, bobs); park.release(bob, bobs); bob.is_op = False
ok(car.get("at_dmv") and "impound" not in car, "it comes back to the DMV for its repair, without a second tow")
car.pop("broken"); car.pop("at_dmv")

# ---------- a player's garage ----------
gk, at = "Overworld:110:64:110", ("Overworld", 110, 64, 110)
park.tap(bob, gk, "garage", plot, at)
ok(gk not in park.lots, "only the plot's owner opens a garage in it")
park.tap(ann, gk, "garage", plot, at)
submit(ann, ["Ann's Garage", "999", "60"])
ok(gk not in park.lots and "$50" in ann.msgs[-1], "the price has a limit")
park.tap(ann, gk, "garage", plot, at)
submit(ann, ["Ann's Garage", "10", "60"])
ok(park.lots[gk]["owner"] == "3" and park.lots[gk]["week"] == 6000, "her garage is open")
put(bobs, 130.5, 130.5)
ok(park.lot_at(130.5, 64, 130.5) == gk, "without painted spaces it covers the whole plot")
ann.location = types.SimpleNamespace(x=112.5, y=64.0, z=112.5, yaw=0.0)
world.blocks[(112, 63, 112)] = Data("minecraft:stone_bricks", {"a": 1})
world.blocks[(100, 63, 113)] = Data("minecraft:chest")
park.paint(ann, gk, 3, 6, "minecraft:white_concrete")
ok("Chest" in ann.msgs[-1] and not park.lots[gk].get("spaces"), "paint never replaces a chest (and then nothing changes)")
del world.blocks[(100, 63, 113)]
park.paint(ann, gk, 3, 6, "minecraft:white_concrete")
lot = park.lots[gk]
ok(len(lot["spaces"]) == 3 and world.get_block_at(112, 63, 112).type == "minecraft:white_concrete" and world.get_block_at(111, 63, 113).type == "minecraft:grass_block",
   "three painted spaces")
park.paint(ann, gk, 1, 6, "minecraft:white_concrete")
ok(len(lot["spaces"]) == 3 and "already" in ann.msgs[-1], "not twice in the same place")
ann.location.x = 102.5
ann.location.z = 130.5
park.paint(ann, gk, 3, 6, "minecraft:white_concrete")
ok(len(lot["spaces"]) == 3 and "outside your plot" in ann.msgs[-1], "not outside the plot")
ok(park.lot_at(130.5, 64, 130.5) is None, "now only the painted spaces are paid parking")
s = lot["spaces"][0]
mid = (s[0] + s[2] + 1) / 2, (s[1] + s[3] + 1) / 2
ok(park.lot_at(mid[0], 64, mid[1]) == gk and park.lot_at(mid[0], 69, mid[1]) is None, "another floor of the garage is not the same space")
put(bobs, *mid)
park.parked.clear()
park.tick()
ok(park.spaces_line(gk) == "2 of 3 free", "free spaces")
park.pay(bob, gk, bobs, 60)
ok(plugin.paid_out[-1] == ("3", 1000), "the garage's owner gets the money")
park.lot_car(ann, gk, bobs)
ok(not has(ann, "towed"), "a paid car can't be towed")
park.paid.clear()
older(bobs, 11)
park.lot_car(ann, gk, bobs)
ok(has(ann, "Have it towed"), "a car that hasn't paid for 10 minutes can")
park.owner_tow(bob, gk, bobs)
ok(bobs in cars.out, "...only by the garage")
press(ann, "Have it towed")
t = pol.store.fine(car["impound"]["fines"][-1])
ok(t["kind"] == "towing" and t["by_name"] == "Ann's Garage" and t["payee"] == "government", "a garage's tow names the garage, and the fee isn't the garage's")
eco.bal["4"] = 100000
bob.is_op = True; park.pay_all(bob, bobs); park.release(bob, bobs); bob.is_op = False
park.buy_pass(bob, gk)
put(bobs, *mid)
park.tick(); older(bobs, 60)
ok(eco.get("4") == 94000 and park.offence(bobs) is None and park.unpaid_for(bobs, gk) == 0, "a 7-day pass")
annas = new_car(ann, "ANN 1")
put(annas, *mid)
ok(park.free_here(annas, lot), "the owner parks free")


class Ev:
    def __init__(s, p, t, x, y, z): s.player, s.is_cancelled, s.block = p, False, types.SimpleNamespace(type=t, x=x, y=y, z=z, dimension=world)


e = Ev(bob, K.STATION, 110, 64, 110); park.on_break(e)
ok(e.is_cancelled, "nobody else breaks the pay station")
e = Ev(ann, K.STATION, 110, 64, 110); park.on_break(e)
ok(e.is_cancelled and gk in park.lots, "the paint goes first")
from endstone_galaxylink import safety  # noqa: E402
safety.area_loaded = lambda *a, **k: True
park.unpaint(ann, gk)
b = world.get_block_at(112, 63, 112)
ok(b.type == "minecraft:stone_bricks" and b.data.block_states == {"a": 1} and not lot["spaces"], "the ground goes back to what it was")
e = Ev(ann, K.STATION, 110, 64, 110); park.on_break(e)
ok(not e.is_cancelled and gk not in park.lots, "then she can take it down")
e = Ev(bob, K.SIGN, 50, 64, 50); park.on_break(e)
ok(e.is_cancelled and park.signs, "only staff take down a No Parking sign")
park.find(bob)
ok(has(bob, "Main St"), "Find parking lists the meter")
again = K.Parking(plugin)
ok(again.lots == park.lots and again.signs == park.signs, "everything is kept over a restart")
pol.officer(cop); press(cop, "Parked cars")
ok("Cars near you" in cop.forms[-1].content or "No cars" in cop.forms[-1].content, "officer tools: parked cars")

print("\n" + ("ALL PASSED" if not fails else f"{fails} FAILED"))
raise SystemExit(1 if fails else 0)
