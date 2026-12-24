"""Freight: business deliveries by car (cars.py holds the cars; industry.py the warehouses and factories).

    Loading Dock  galaxysmp:loading_dock (resource-pack/draw_fuel_pump.py), no crafting recipe: sold at the DMV ("Open a
                  loading dock"). Place it in your plot (a factory, a warehouse, a store) and tap it: name it and pick the
                  company it belongs to. Like a Cash Register, it belongs to whoever owns the plot.
    Cargo         every vehicle has a cargo hold (cars.CARGO_STACKS: a Pickup 9 stacks, a Box Truck 27, a Semi Truck 54).
                  Park within DOCK_RANGE of a dock and tap it:
                    Load from the warehouse   Founders and Co-Founders: the company's warehouse goods go into the truck
                    Load from your inventory  anyone on the team
                    Unload here               the truck's cargo goes into the dock's bay
                    Collect deliveries        the team moves what's in the bay into the warehouse, or into their inventory
    Freight jobs  a Founder or Co-Founder posts a job at their dock: goods from the warehouse, another dock to take them to,
                  and the driver's pay (paid now, held until delivery). Any licensed driver picks it from the board (/car >
                  Freight jobs, or at the dock), GPS shows the way, they load at the pickup dock, drive, and deliver at the
                  destination dock to get paid. The car has to really be driven there (its odometer must cover most of the
                  distance). Jobs nobody finishes in JOB_HOURS go back: the goods to the pickup dock's bay, the pay to whoever
                  posted it.
"""
import json
import math
import time
import uuid

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

DOCK = "galaxysmp:loading_dock"
CONFIG = "loading_docks"
JOBS = "freight_jobs"
ICON = "textures/ui/gsmp_mi_send"
DOCK_RANGE = 10              # a vehicle this close to the dock can load and unload
STACK = 64                   # cargo counts in stacks of 64
JOB_HOURS = 48
MIN_PAY = 2000               # $20
MAX_PAY = 500000             # $5,000
DRIVEN = 0.7                 # a delivery needs the odometer to cover 70% of the straight distance between the docks
MAX_JOBS = 10                # open jobs a dock can have


def key_of(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def stacks(goods):
    return sum(-(-int(n) // STACK) for n in goods.values() if n > 0)


def add_goods(into, item, n):
    into[item] = into.get(item, 0) + int(n)
    if into[item] <= 0:
        into.pop(item, None)


def goods_text(goods, most=6):
    rows = sorted(goods.items(), key=lambda kv: -kv[1])
    out = ", ".join(f"{n:,} {money.pretty_id(i)}" for i, n in rows[:most])
    return out + (f" and {len(rows) - most} more" if len(rows) > most else "") if rows else "nothing"


class Freight:
    DOCK_PRICE = 100000      # $1,000 at the DMV

    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.docks = self.eco.get_config(CONFIG) or {}   # "dim:x:y:z" -> dock
        self.jobs = self.eco.get_config(JOBS) or {}      # job id -> job
        self.last_tap = {}

    def save(self):
        self.eco.set_config(CONFIG, self.docks)

    def save_jobs(self):
        self.eco.set_config(JOBS, self.jobs)

    @property
    def cars(self):
        return self.plugin.cars

    # ---------- cargo in a car ----------
    def hold(self, car):
        from endstone_galaxylink.cars import CARGO_STACKS
        return CARGO_STACKS[car["model"]] if car["model"] < len(CARGO_STACKS) else 0

    def used(self, car):
        n = stacks(car.get("cargo") or {})
        for job in (car.get("freight") or {}).values():
            n += stacks(job)
        moving = getattr(self.plugin, "moving", None)
        if moving is not None:
            cid = next((c for c, v in self.cars.cars.items() if v is car), None)
            n += moving.in_car(cid) if cid else 0   # moving boxes: a stack each
        return n

    def room(self, car, item):
        """How many more of this item fit in the car."""
        free = self.hold(car) - self.used(car)
        part = (car.get("cargo") or {}).get(item, 0) % STACK
        return max(0, free) * STACK + ((STACK - part) if part else 0)

    def cargo_line(self, car):
        h = self.hold(car)
        if not h:
            return "§7No cargo space"
        jobs = len(car.get("freight") or {})
        return f"{self.used(car)}/{h} stacks" + (f" · {jobs} job{'s' if jobs != 1 else ''}" if jobs else "")

    # ---------- the dock item ----------
    def buy_dock(self, player):
        if not self.eco.charge(player, self.DOCK_PRICE):
            return ui.say(player, "bad", f"A Loading Dock costs {money.fmt(self.DOCK_PRICE)}.")
        try:
            money.give(player, money.make_stacks(DOCK, 1))
        except Exception as e:
            self.eco.credit(player, self.DOCK_PRICE)
            self.plugin.logger.warning(f"Loading Dock: {e}")
            return ui.say(player, "bad", "Sorry, that didn't work. Your money is back.")
        ui.say(player, "good", "Here's your Loading Dock. Place it in your plot by a road and tap it to set it up for your company.")

    # ---------- events ----------
    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        if str(event.block.type) != DOCK:
            return False
        event.is_cancelled = True
        p = event.player
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.7:
            return True
        self.last_tap[str(p.unique_id)] = now
        b = event.block
        self.tap(p, key_of(b), self.plugin.plots.at_block(b), (b.dimension.name, b.x, b.y, b.z))
        return True

    def on_break(self, event):
        if str(event.block.type) != DOCK:
            return
        k = key_of(event.block)
        d = self.docks.get(k)
        if d is None:
            return
        p = event.player
        if d["owner"] != str(p.xuid) and not p.is_op:
            event.is_cancelled = True
            return p.send_message("§cOnly the owner of this loading dock can remove it.")
        if d.get("bay") or any(j["from"] == k or j["to"] == k for j in self.jobs.values()):
            event.is_cancelled = True
            return p.send_message("§cEmpty the bay and finish or cancel this dock's freight jobs first.")
        del self.docks[k]
        self.save()

    def tap(self, p, k, plot, where):
        from endstone_galaxylink.registers import may_own, still_valid
        d = self.docks.get(k)
        if d is not None and not still_valid(d, plot):
            if d.get("bay") or any(j["from"] == k or j["to"] == k for j in self.jobs.values()):
                d["closed"] = True   # the plot changed hands: keep the goods safe, but nothing new happens here
            else:
                del self.docks[k]
                self.save()
                d = None
        if d is None:
            if may_own(self.plugin, p, plot):
                return self.setup(p, k, plot, where)
            return p.send_message("§7This Loading Dock isn't set up yet. The owner of the plot it's in can tap it.")
        self.role_then(p, d, lambda p2, role: self.dock(p2, k, role))

    # ---------- setting a dock up ----------
    def setup(self, p, k, plot, where, d=None):
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return ui.say(p, "bad", "Galaxy Business isn't connected right now.")
        from endstone_galaxylink.registers import register_companies

        def got(p2, data):
            companies = register_companies(data or {}, p2.is_op)
            if not companies:
                return ui.say(p2, "bad", "A loading dock belongs to a company you run (Founder or Co-Founder). Start one in /business.")
            names = [f"{c['name']} ({c.get('ticker', '')})" for c in companies]
            cur = next((i for i, c in enumerate(companies) if d and str(c["id"]) == str(d.get("company"))), 0)

            def submit(p3, raw):
                try:
                    v = json.loads(raw)
                    c = companies[int(v[1])]
                except (ValueError, TypeError, IndexError):
                    return
                name = str(v[0]).strip()[:32] or f"{c['name']} Dock"
                dim, x, y, z = where
                new = dict(d or {}, name=name, company=int(c["id"]), company_name=c["name"], owner=str(p3.xuid), owner_name=p3.name,
                           plot=plot["id"] if plot else (d or {}).get("plot"), dim=dim, x=x, y=y, z=z)
                new.setdefault("bay", {})
                new.pop("closed", None)
                self.docks[k] = new
                self.save()
                ui.say(p3, "good", f"{name} is ready for {c['name']}. Park a vehicle by it and tap it to load and unload.")
            p2.send_form(ModalForm(title=ui.title("Loading dock", "money"), controls=[
                TextInput("Dock name", "e.g. Acme Factory", (d or {}).get("name", "")),
                Dropdown("Company", names, cur)], submit_button="Save", on_submit=submit))
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    def role_then(self, p, d, then):
        """then(p, role) with the player's role in the dock's company: founder, cofounder, employee or None."""
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return then(p, "founder" if d["owner"] == str(p.xuid) else None)

        def got(p2, data):
            role = None
            for c in (data or {}).get("companies") or []:
                if str(c.get("id")) == str(d.get("company")):
                    role = c.get("role")
            if role is None and d["owner"] == str(p2.xuid):
                role = "founder"
            then(p2, role)
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    # ---------- at the dock ----------
    def parked(self, p, k, mine_only=True):
        """Cars parked by this dock that this player owns (or has a key for)."""
        d = self.docks.get(k)
        out = []
        if d is None or "overworld" not in str(d["dim"]).lower():
            return out
        for cid, o in self.cars.out.items():
            car = self.cars.cars.get(cid)
            if car is None or o.get("x") is None or not self.cars.may_use(p, car):
                continue
            if math.dist((o["x"], o["z"]), (d["x"] + 0.5, d["z"] + 0.5)) <= DOCK_RANGE:
                out.append(cid)
        return out

    def dock(self, p, k, role):
        from endstone_galaxylink.cars import car_name
        d = self.docks.get(k)
        if d is None:
            return
        team, lead = role in ("founder", "cofounder", "employee"), role in ("founder", "cofounder")
        cars = self.parked(p, k)
        here = [j for j in self.jobs.values() if j["to"] == k and j.get("driver") == str(p.xuid)]
        waiting = [j for j in self.jobs.values() if j["from"] == k and not j.get("driver")]
        lines = [ui.intro(f"{d['name']} · {d['company_name']}"),
                 ui.kv("In the bay", goods_text(d.get("bay") or {})) if team else ui.kv("Open freight jobs here", len(waiting))]
        if d.get("closed"):
            lines.append("§cThis dock's plot has a new owner: only goods already here can leave.")
        if cars:
            lines.append("\n".join(ui.kv(car_name(self.cars.cars[c]), self.cargo_line(self.cars.cars[c])) for c in cars))
        else:
            lines.append(f"§7Park a vehicle within {DOCK_RANGE} blocks to load or unload.")
        form = ActionForm(title=ui.title("Loading dock", "money"), content=ui.page(lines))
        for j in self.jobs.values():
            if j["from"] == k and j.get("driver") == str(p.xuid) and j.get("car") is None:
                form.add_button(ui.button(f"Load your job: {goods_text(j['goods'], 2)}", f"To {self.dock_name(j['to'])}", "§a"),
                                icon=ICON, on_click=lambda p2, j=j: self.load_job(p2, k, j["id"]))
        for j in here:
            form.add_button(ui.button(f"Deliver: {goods_text(j['goods'], 2)}", f"For {d['company_name']} · you get {money.fmt(j['pay'])}", "§a"),
                            icon=ICON, on_click=lambda p2, j=j: self.deliver(p2, k, j["id"]))
        for j in waiting:
            if not d.get("closed"):
                form.add_button(ui.button(f"Freight job: {goods_text(j['goods'], 2)}", f"To {self.dock_name(j['to'])} · pays {money.fmt(j['pay'])}"),
                                icon=ICON, on_click=lambda p2, j=j: self.job_page(p2, j["id"]))
        if team and cars and not d.get("closed"):
            if lead:
                form.add_button(ui.button("Load from the warehouse", f"{d['company_name']}'s goods into your vehicle"), icon="textures/ui/gsmp_mi_items",
                                on_click=lambda p2: self.pick_car(p2, k, cars, self.load_warehouse))
            form.add_button(ui.button("Load from your inventory", "Your items into your vehicle"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p2: self.pick_car(p2, k, cars, self.load_inventory))
        if team and cars and any((self.cars.cars[c].get("cargo") or {}) for c in cars):
            form.add_button(ui.button("Unload here", "Your vehicle's cargo into the bay"), icon="textures/ui/gsmp_mi_send",
                            on_click=lambda p2: self.unload(p2, k, cars))
        if team and d.get("bay"):
            form.add_button(ui.button("Collect deliveries", goods_text(d["bay"], 3)), icon="textures/ui/gsmp_mi_box",
                            on_click=lambda p2: self.collect(p2, k, role))
        if lead and not d.get("closed"):
            form.add_button(ui.button("Post a freight job", "Pay a driver to take goods to another dock"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p2: self.post_job(p2, k))
        if d["owner"] == str(p.xuid) or p.is_op:
            form.add_button(ui.button("Dock settings", "Name, company"), icon="textures/ui/gsmp_mi_settings",
                            on_click=lambda p2: self.setup(p2, k, None, (d["dim"], d["x"], d["y"], d["z"]), d))
        ui.close(form)
        p.send_form(form)

    def dock_name(self, k):
        d = self.docks.get(k)
        return f"{d['name']} ({d['company_name']})" if d else "a closed dock"

    def pick_car(self, p, k, cars, then):
        if len(cars) == 1:
            return then(p, k, cars[0])
        from endstone_galaxylink.cars import car_name
        form = ActionForm(title=ui.title("Which vehicle?", "money"), content=ui.intro("Pick the vehicle to load."))
        for c in cars:
            form.add_button(ui.button(car_name(self.cars.cars[c]), self.cargo_line(self.cars.cars[c])), icon="textures/ui/gsmp_mi_car",
                            on_click=lambda p2, c=c: then(p2, k, c))
        ui.close(form)
        p.send_form(form)

    # ---------- loading ----------
    def load_warehouse(self, p, k, cid):
        d = self.docks.get(k)
        industry = getattr(self.plugin, "industry", None)
        if d is None or industry is None:
            return

        def show(p2, data):
            car = self.cars.cars.get(cid)
            stock = [s for s in (data.get("stock") or []) if s.get("count")]
            form = ActionForm(title=ui.title("Load from the warehouse", "money"), content=ui.page([
                ui.intro(f"{d['company_name']}'s warehouse. The goods go into your vehicle, not your inventory."),
                ui.kv("Cargo", self.cargo_line(car))]))
            if not stock:
                form.content += "\n\n§7The warehouse is empty."
            for s in stock[:60]:
                form.add_button(ui.button(s["name"], f"{s['count']:,} in the warehouse"),
                                on_click=lambda p3, s=s: self.amount(p3, s["name"], min(s["count"], self.room(car, s["item"])),
                                                                     lambda p4, n, s=s: self.withdraw(p4, k, cid, s["item"], n)))
            ui.close(form)
            p2.send_form(form)
        industry.load(p, int(d["company"]), show)

    def amount(self, p, name, most, then):
        if most < 1:
            return ui.say(p, "warn", "There's no room left in this vehicle.")

        def submit(p2, data):
            try:
                n = int(str(json.loads(data)[0]).strip().replace(",", ""))
            except (ValueError, IndexError, TypeError):
                return
            if not 1 <= n <= most:
                return ui.say(p2, "bad", f"Type a number from 1 to {most:,}.")
            then(p2, n)
        p.send_form(ModalForm(title=ui.title(name, "money"), controls=[TextInput(f"How many? (up to {most:,})", str(most), str(most))],
                              submit_button="Load", on_submit=submit))

    def withdraw(self, p, k, cid, item, n, job=None):
        """Takes goods out of the dock company's warehouse, into a car's cargo (or a new job's goods: then job(p) runs)."""
        d = self.docks.get(k)
        car = self.cars.cars.get(cid) if cid is not None else None
        if d is None or (job is None and car is None):
            return
        if car is not None and n > self.room(car, item):
            return ui.say(p, "warn", "That doesn't fit in this vehicle.")

        def done(p2, a):
            if not a.get("ok"):
                return ui.say(p2, "bad", a.get("error") or "That didn't work.") if p2 else None
            if job is not None:
                return job(p2)
            car2 = self.cars.cars.get(cid)
            if car2 is None:
                add_goods(d.setdefault("bay", {}), item, n)
                return self.save()
            add_goods(car2.setdefault("cargo", {}), item, n)
            self.cars.save_car(cid)
            if p2:
                ui.say(p2, "good", f"Loaded {n:,} {money.pretty_id(item)}. Cargo: {self.cargo_line(car2)}.")
        self.plugin.industry.secret_call(p, {"op": "withdraw", "company": int(d["company"]), "item": item, "count": int(n),
                                              "ref": uuid.uuid4().hex, "groceries": True}, done)

    def load_inventory(self, p, k, cid):
        from endstone_galaxylink.industry import inventory_counts
        car = self.cars.cars.get(cid)
        have = sorted(inventory_counts(p).items(), key=lambda kv: money.pretty_id(kv[0]))
        form = ActionForm(title=ui.title("Load from your inventory", "money"), content=ui.page([
            ui.intro("Tap an item to put it in your vehicle." if have else "You have nothing to load."), ui.kv("Cargo", self.cargo_line(car))]))
        for item, n in have[:60]:
            form.add_button(ui.button(money.pretty_id(item), f"You have {n:,}"),
                            on_click=lambda p2, item=item, n=n: self.amount(p2, money.pretty_id(item), min(n, self.room(car, item)),
                                                                            lambda p3, m, item=item: self.put_in(p3, cid, item, m)))
        ui.close(form)
        p.send_form(form)

    def put_in(self, p, cid, item, n):
        from endstone_galaxylink.industry import inventory_counts
        car = self.cars.cars.get(cid)
        if car is None:
            return
        n = min(n, inventory_counts(p).get(item, 0), self.room(car, item))
        took = self.plugin.shop.remove(p, item, n) if n > 0 else 0
        if took < 1:
            return ui.say(p, "warn", "Nothing was loaded.")
        add_goods(car.setdefault("cargo", {}), item, took)
        self.cars.save_car(cid)
        ui.say(p, "good", f"Loaded {took:,} {money.pretty_id(item)}. Cargo: {self.cargo_line(car)}.")

    # ---------- unloading and collecting ----------
    def unload(self, p, k, cars):
        d = self.docks.get(k)
        if d is None:
            return
        moved = {}
        for cid in cars:
            car = self.cars.cars.get(cid)
            if car is None or cid not in self.parked(p, k):
                continue
            for item, n in (car.get("cargo") or {}).items():
                add_goods(d.setdefault("bay", {}), item, n)
                add_goods(moved, item, n)
            car["cargo"] = {}
            self.cars.save_car(cid)
        self.save()
        ui.say(p, "good", f"Unloaded {goods_text(moved)} into the bay." if moved else "There was nothing to unload.")

    def collect(self, p, k, role):
        d = self.docks.get(k)
        if d is None or not d.get("bay"):
            return
        form = ActionForm(title=ui.title("Collect deliveries", "money"), content=ui.intro("Tap an item: into the warehouse, or into your inventory."))
        for item, n in sorted(d["bay"].items(), key=lambda kv: money.pretty_id(kv[0])):
            form.add_button(ui.button(money.pretty_id(item), f"{n:,} in the bay"), on_click=lambda p2, item=item: self.collect_item(p2, k, item))
        ui.close(form)
        p.send_form(form)

    def collect_item(self, p, k, item):
        d = self.docks.get(k)
        n = (d or {}).get("bay", {}).get(item, 0)
        if n < 1:
            return
        form = ActionForm(title=ui.title(money.pretty_id(item), "money"), content=ui.intro(f"{n:,} in the bay."))
        form.add_button(ui.button("Into the warehouse", f"{d['company_name']}'s stock"), icon="textures/ui/gsmp_mi_items",
                        on_click=lambda p2: self.to_warehouse(p2, k, item))
        form.add_button(ui.button("Into my inventory", "As many as fit"), icon="textures/ui/gsmp_mi_add",
                        on_click=lambda p2: self.to_inventory(p2, k, item))
        ui.close(form)
        p.send_form(form)

    def to_warehouse(self, p, k, item):
        d = self.docks.get(k)
        n = (d or {}).get("bay", {}).get(item, 0)
        if n < 1:
            return
        add_goods(d["bay"], item, -n)   # taken off first, put back if the website says no
        self.save()

        def done(p2, a):
            if a.get("ok"):
                return ui.say(p2, "good", f"{n:,} {money.pretty_id(item)} went into the warehouse.") if p2 else None
            d2 = self.docks.get(k)
            if d2 is not None:
                add_goods(d2.setdefault("bay", {}), item, n)
                self.save()
            if p2:
                ui.say(p2, "bad", (a.get("error") or "That didn't work.") + " The goods stay in the bay.")
        self.plugin.industry.secret_call(p, {"op": "deposit", "company": int(d["company"]), "item": item, "count": int(n), "ref": uuid.uuid4().hex}, done)

    def to_inventory(self, p, k, item):
        from endstone_galaxylink.industry import room_for
        d = self.docks.get(k)
        n = min((d or {}).get("bay", {}).get(item, 0), room_for(p, item))
        if n < 1:
            return ui.say(p, "warn", "Your inventory is full.")
        add_goods(d["bay"], item, -n)
        self.save()
        money.give(p, money.make_stacks(item, n))
        ui.say(p, "good", f"Took {n:,} {money.pretty_id(item)}.")

    # ---------- freight jobs ----------
    def post_job(self, p, k):
        d = self.docks.get(k)
        others = [(key, o) for key, o in sorted(self.docks.items(), key=lambda kv: kv[1]["name"].lower()) if key != k and not o.get("closed")]
        if d is None:
            return
        if not others:
            return ui.say(p, "info", "There are no other loading docks to send goods to yet.")
        if sum(1 for j in self.jobs.values() if j["from"] == k) >= MAX_JOBS:
            return ui.say(p, "warn", f"This dock has {MAX_JOBS} open jobs already.")
        industry = getattr(self.plugin, "industry", None)
        if industry is None:
            return

        def show(p2, data):
            stock = [s for s in (data.get("stock") or []) if s.get("count")]
            if not stock:
                return ui.say(p2, "info", f"{d['company_name']}'s warehouse is empty.")
            names = [f"{s['name']} ({s['count']:,})" for s in stock[:60]]
            dests = [f"{o['name']} ({o['company_name']}) · {int(math.dist((o['x'], o['z']), (d['x'], d['z']))):,} blocks" for _, o in others]

            def submit(p3, raw):
                try:
                    v = json.loads(raw)
                    s, (to, _) = stock[int(v[0])], others[int(v[2])]
                    n = int(str(v[1]).strip().replace(",", ""))
                except (ValueError, TypeError, IndexError):
                    return ui.say(p3, "bad", "Fill in every box.")
                pay = money.parse(str(v[3]))
                if not 1 <= n <= min(s["count"], 54 * STACK):
                    return ui.say(p3, "bad", f"Send from 1 to {min(s['count'], 54 * STACK):,}.")
                if pay is None or not MIN_PAY <= pay <= MAX_PAY:
                    return ui.say(p3, "bad", f"The driver's pay is from {money.fmt(MIN_PAY)} to {money.fmt(MAX_PAY)}.")
                if not self.eco.charge(p3, int(pay)):
                    return ui.say(p3, "bad", f"You need {money.fmt(pay)} for the driver's pay.")

                def made(p4):
                    jid = uuid.uuid4().hex[:8]
                    self.jobs[jid] = {"id": jid, "from": k, "to": to, "goods": {s["item"]: n}, "pay": int(pay), "poster": str(p3.xuid),
                                      "poster_name": p3.name, "at": time.time(), "driver": None}
                    self.save_jobs()
                    if p4:
                        ui.say(p4, "good", f"Freight job posted: {n:,} {s['name']} to {self.dock_name(to)}. Drivers find it in /car > Freight jobs.")

                def failed_back(p4, a):
                    if not a.get("ok"):
                        self.eco.add(str(p3.xuid), p3.name, int(pay))
                        if p4:
                            ui.say(p4, "bad", (a.get("error") or "That didn't work.") + " Your money is back.")
                    else:
                        made(p4)
                self.plugin.industry.secret_call(p3, {"op": "withdraw", "company": int(d["company"]), "item": s["item"], "count": n,
                                                      "ref": uuid.uuid4().hex, "groceries": True}, failed_back)
            p2.send_form(ModalForm(title=ui.title("Post a freight job", "money"), controls=[
                Dropdown("Goods from the warehouse", names, 0), TextInput("How many?", "e.g. 640", ""),
                Dropdown("Take them to", dests, 0), TextInput(f"Driver's pay (paid now, {money.fmt(MIN_PAY)} to {money.fmt(MAX_PAY)})", "e.g. 150", "")],
                submit_button="Post job", on_submit=submit))
        industry.load(p, int(d["company"]), show)

    def board(self, p):
        """/car > Freight jobs: every open job, and the ones you're driving."""
        mine = [j for j in self.jobs.values() if j.get("driver") == str(p.xuid)]
        open_ = [j for j in self.jobs.values() if not j.get("driver") and j["from"] in self.docks and j["to"] in self.docks]
        lines = [ui.intro("Drive goods between businesses' loading docks and get paid on delivery. You need a driver's license and a "
                          "vehicle with cargo space (a Pickup, Box Truck or Semi Truck).")]
        if not mine and not open_:
            lines.append("§7No freight jobs right now. Check back later.")
        form = ActionForm(title=ui.title("Freight jobs", "home"), content=ui.page(lines))
        for j in mine:
            form.add_button(ui.button(f"Driving: to {self.dock_name(j['to'])}", f"{goods_text(j['goods'], 2)} · {money.fmt(j['pay'])}", "§a"),
                            icon=ICON, on_click=lambda p2, j=j: self.job_page(p2, j["id"]))
        for j in sorted(open_, key=lambda j: -j["pay"])[:40]:
            form.add_button(ui.button(f"{money.fmt(j['pay'])} · {goods_text(j['goods'], 2)}", f"{self.dock_name(j['from'])} to {self.dock_name(j['to'])}"),
                            icon=ICON, on_click=lambda p2, j=j: self.job_page(p2, j["id"]))
        ui.back(form, self.cars.menu)
        p.send_form(form)

    def job_page(self, p, jid):
        j = self.jobs.get(jid)
        if j is None:
            return ui.say(p, "info", "That job is gone.")
        a, b = self.docks.get(j["from"]), self.docks.get(j["to"])
        far = int(math.dist((a["x"], a["z"]), (b["x"], b["z"]))) if a and b else 0
        stacks_needed = stacks(j["goods"])
        lines = [ui.intro("Freight job"), "\n".join([
            ui.kv("Goods", goods_text(j["goods"])), ui.kv("Space", f"{stacks_needed} stack{'s' if stacks_needed != 1 else ''}"),
            ui.kv("Pick up", f"{self.dock_name(j['from'])}" + (f" at {a['x']}, {a['z']}" if a else "")),
            ui.kv("Deliver to", f"{self.dock_name(j['to'])}" + (f" at {b['x']}, {b['z']}" if b else "")),
            ui.kv("Distance", f"{far:,} blocks"), ui.kv("Pay", money.fmt(j["pay"])),
            ui.kv("Time left", f"{max(0, int((j['at'] + JOB_HOURS * 3600 - time.time()) / 3600))} h")])]
        form = ActionForm(title=ui.title("Freight job", "home"), content=ui.page(lines))
        mine = j.get("driver") == str(p.xuid)
        if not j.get("driver"):
            form.add_button(ui.button("Take this job", "Load it at the pickup dock"), icon=ICON, on_click=lambda p2: self.take(p2, jid))
        if mine and j.get("car") is None and a:
            form.add_button(ui.button("GPS to the pickup", self.dock_name(j["from"])), icon="textures/ui/gsmp_mi_map",
                            on_click=lambda p2: self.gps(p2, a))
        if mine and j.get("car") is not None and b:
            form.add_button(ui.button("GPS to the delivery", self.dock_name(j["to"])), icon="textures/ui/gsmp_mi_map",
                            on_click=lambda p2: self.gps(p2, b))
        if mine and j.get("car") is None:
            form.add_button(ui.button("Drop this job", "Someone else can take it"), icon="textures/ui/gsmp_mi_close",
                            on_click=lambda p2: self.drop(p2, jid))
        if j["poster"] == str(p.xuid) and not j.get("driver"):
            form.add_button(ui.button("Cancel this job", "The goods wait in the pickup dock's bay, your money comes back"),
                            icon="textures/ui/gsmp_mi_trash", on_click=lambda p2: self.cancel(p2, jid))
        ui.back(form, self.board)
        p.send_form(form)

    def gps(self, p, d):
        g = getattr(self.plugin, "gps", None)
        if g is None:
            return ui.say(p, "info", f"{d['name']} is at {d['x']}, {d['z']}.")
        g.go(p, g.spot_place(d["name"], {"dim": d["dim"], "x": d["x"] + 0.5, "y": d["y"], "z": d["z"] + 0.5}))

    def take(self, p, jid):
        j = self.jobs.get(jid)
        if j is None or j.get("driver"):
            return ui.say(p, "info", "Someone else took that job.")
        if not self.cars.can_drive(p):
            return ui.say(p, "bad", "You need a driver's license for freight jobs. Get one at the DMV.")
        need = stacks(j["goods"])
        cars = [c for c in self.cars.mine(p.xuid) + self.cars.keyed(p.xuid) if self.hold(self.cars.cars[c]) - self.used(self.cars.cars[c]) >= need]
        if not cars:
            return ui.say(p, "bad", f"This job needs a vehicle with {need} free stack{'s' if need != 1 else ''} of cargo space.")
        if sum(1 for x in self.jobs.values() if x.get("driver") == str(p.xuid)) >= 3:
            return ui.say(p, "warn", "You can drive 3 jobs at a time.")
        j["driver"], j["driver_name"], j["taken"] = str(p.xuid), p.name, time.time()
        self.save_jobs()
        ui.say(p, "good", f"Job taken. Drive to {self.dock_name(j['from'])} and tap the dock to load.")
        a = self.docks.get(j["from"])
        if a:
            self.gps(p, a)

    def drop(self, p, jid):
        j = self.jobs.get(jid)
        if j is None or j.get("driver") != str(p.xuid) or j.get("car") is not None:
            return
        j["driver"] = j["driver_name"] = None
        self.save_jobs()
        ui.say(p, "info", "You dropped the job.")

    def cancel(self, p, jid):
        j = self.jobs.get(jid)
        if j is None or j["poster"] != str(p.xuid) or j.get("driver"):
            return
        self.give_back(j, "cancelled")
        ui.say(p, "good", "Job cancelled. The goods are in the pickup dock's bay, and your money is back.")

    def give_back(self, j, why):
        """The goods go to the pickup dock's bay, the pay back to the poster."""
        self.jobs.pop(j["id"], None)
        a = self.docks.get(j["from"])
        if a is not None:
            for item, n in j["goods"].items():
                add_goods(a.setdefault("bay", {}), item, n)
            self.save()
        self.eco.add(j["poster"], j.get("poster_name"), j["pay"])
        self.save_jobs()

    def load_job(self, p, k, jid):
        """At the pickup dock: the job's goods into the driver's vehicle."""
        j = self.jobs.get(jid)
        if j is None or j.get("driver") != str(p.xuid) or j["from"] != k or j.get("car") is not None:
            return
        need = stacks(j["goods"])
        cars = [c for c in self.parked(p, k) if self.hold(self.cars.cars[c]) - self.used(self.cars.cars[c]) >= need]
        if not cars:
            return ui.say(p, "bad", f"Park a vehicle with {need} free stack{'s' if need != 1 else ''} of cargo space by the dock.")
        cid = cars[0]
        car = self.cars.cars[cid]
        car.setdefault("freight", {})[jid] = dict(j["goods"])
        self.cars.save_car(cid)
        j["car"], j["odo"] = cid, car.get("odometer", 0)
        self.save_jobs()
        b = self.docks.get(j["to"])
        ui.say(p, "good", f"Loaded {goods_text(j['goods'])}. Now drive to {self.dock_name(j['to'])}.")
        if b:
            self.gps(p, b)

    def deliver(self, p, k, jid):
        j = self.jobs.get(jid)
        if j is None or j.get("driver") != str(p.xuid) or j["to"] != k:
            return
        cid = j.get("car")
        car = self.cars.cars.get(cid) if cid is not None else None
        if car is None or jid not in (car.get("freight") or {}):
            return ui.say(p, "bad", "Load this job's goods at the pickup dock first.")
        if cid not in self.parked(p, k):
            return ui.say(p, "bad", "Park the vehicle with the goods by this dock.")
        a, b = self.docks.get(j["from"]), self.docks.get(k)
        far = math.dist((a["x"], a["z"]), (b["x"], b["z"])) if a and b else 0
        if car.get("odometer", 0) - j.get("odo", 0) < far * DRIVEN:
            return ui.say(p, "bad", "These goods have to be driven here from the pickup dock.")
        goods = car["freight"].pop(jid)
        self.cars.save_car(cid)
        for item, n in goods.items():
            add_goods(b.setdefault("bay", {}), item, n)
        self.save()
        self.jobs.pop(jid, None)
        self.save_jobs()
        self.eco.add(str(p.xuid), p.name, j["pay"])
        ui.say(p, "good", f"Delivered! You earned {money.fmt(j['pay'])}.")
        try:
            self.cars.celebrate(p, "§aDelivered!", f"§f+{money.fmt(j['pay'])}")
        except Exception:
            pass
        poster = self.cars.online(j["poster"])
        if poster is not None:
            poster.send_message(f"§a{p.name} delivered {goods_text(goods)} to {self.dock_name(k)}.")

    def expire(self):
        """Jobs past JOB_HOURS go back (goods to the pickup dock, pay to the poster). Runs now and then from cars.tick."""
        now = time.time()
        for jid, j in list(self.jobs.items()):
            if now - j["at"] < JOB_HOURS * 3600:
                continue
            car = self.cars.cars.get(j.get("car")) if j.get("car") is not None else None
            if car is not None and jid in (car.get("freight") or {}):
                car["freight"].pop(jid)
                self.cars.save_car(j["car"])
            self.give_back(j, "expired")
            driver = self.cars.online(j["driver"]) if j.get("driver") else None
            if driver is not None:
                driver.send_message("§cA freight job ran out of time: the goods went back to the pickup dock.")
