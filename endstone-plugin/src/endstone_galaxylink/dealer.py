"""Car dealerships: players run a showroom, buy new cars wholesale, offer test drives and buy and sell used cars.
(Cars are in cars.py. Cars still can't be crafted: a dealership's new cars come from the DMV's wholesale price list.)

    Dealer Desk   galaxysmp:dealer_desk (resource-pack/draw_fuel_pump.py), no crafting recipe: sold at the DMV ("Open a car
                  dealership"). Place it in your plot (the showroom) and tap it: the dealership's name, what it pays for used
                  cars (a share of the new price) and, optionally, a company whose bank account gets the sales. Like a Cash
                  Register, it belongs to whoever owns the plot.
    The lot       up to LOT_MAX cars. Lot cars are real registered cars owned by the dealership (xuid "lot:<id>"), so they
                  don't count towards anyone's 3 cars. The owner orders new cars at WHOLESALE of the DMV price, and sets
                  each car's sticker price.
    Customers     tap the desk: the lot, with new and used cars, their mileage, engine tune and price. Buy one (cash or
                  bank card: the car is registered to you on the spot), take a TEST_DRIVE second test drive (you need a
                  driver's license; the car goes back by itself), or sell your own car to the dealership for its offer.
"""
import json
import math
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

DESK = "galaxysmp:dealer_desk"
CONFIG = "car_dealers"
ICON = "textures/ui/gsmp_mi_car"
WHOLESALE = 85          # a dealership buys a new car for 85% of the DMV price
DEFAULT_OFFER = 40      # it offers 40% of the new price for a used car...
MAX_OFFER = 80          # ...and never more than 80%
LOT_MAX = 12
TEST_DRIVE = 120        # seconds
TEST_RANGE = 300        # blocks from the desk: further and the test drive ends
MAX_PRICE_X = 3         # a sticker price can't be more than 3 times the DMV price


def key_of(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def lot_id(k):
    return "lot:" + k


def used_offer(model_price, pct):
    return int(model_price * pct / 100)


class Dealers:
    DESK_PRICE = 200000     # $2,000 at the DMV

    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.desks = self.eco.get_config(CONFIG) or {}   # "dim:x:y:z" -> dealership
        self.tests = {}                                   # car id -> {"xuid", "until", "desk"}
        self.last_tap = {}

    def save(self):
        self.eco.set_config(CONFIG, self.desks)

    @property
    def cars(self):
        return self.plugin.cars

    def lot(self, k):
        return sorted(cid for cid, c in self.cars.cars.items() if c["xuid"] == lot_id(k))

    # ---------- the desk item ----------
    def buy_desk(self, player):
        if not self.eco.charge(player, self.DESK_PRICE):
            return ui.say(player, "bad", f"A Dealer Desk costs {money.fmt(self.DESK_PRICE)}.")
        try:
            money.give(player, money.make_stacks(DESK, 1))
        except Exception as e:
            self.eco.credit(player, self.DESK_PRICE)
            self.plugin.logger.warning(f"Dealer Desk: {e}")
            return ui.say(player, "bad", "Sorry, that didn't work. Your money is back.")
        ui.say(player, "good", "Here's your Dealer Desk. Place it in your showroom (your own plot) and tap it to open your dealership.")

    # ---------- events ----------
    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        if str(event.block.type) != DESK:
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
        if str(event.block.type) != DESK:
            return
        k = key_of(event.block)
        d = self.desks.get(k)
        if d is None:
            return
        p = event.player
        if d["owner"] != str(p.xuid) and not p.is_op:
            event.is_cancelled = True
            return p.send_message("§cOnly the owner of this dealership can remove its desk.")
        if self.lot(k):
            event.is_cancelled = True
            return p.send_message("§cSell or take every car on the lot first.")
        del self.desks[k]
        self.save()

    def tap(self, p, k, plot, where):
        from endstone_galaxylink.registers import may_own, still_valid
        d = self.desks.get(k)
        if d is not None and not still_valid(d, plot):
            if self.lot(k):
                d["closed"] = True    # the plot changed hands: the lot stays safe until the old owner takes the cars
            else:
                del self.desks[k]
                self.save()
                d = None
        if d is None:
            if may_own(self.plugin, p, plot):
                return self.setup(p, k, plot, where)
            return p.send_message("§7This Dealer Desk isn't open yet. The owner of the plot it's in can tap it to open a dealership.")
        self.showroom(p, k)

    # ---------- the owner ----------
    def setup(self, p, k, plot, where, d=None):
        d = d or {}

        def submit(p2, data):
            try:
                v = json.loads(data)
                pct = int(float(str(v[1]).strip().rstrip("%")))
            except (ValueError, TypeError, IndexError):
                return ui.say(p2, "bad", "Fill in every box.")
            if not 0 <= pct <= MAX_OFFER:
                return ui.say(p2, "bad", f"The used car offer is from 0% to {MAX_OFFER}% of the new price.")
            name = str(v[0]).strip()[:32] or f"{p2.name}'s Motors"
            dim, x, y, z = where
            new = dict(d, name=name, offer=pct, owner=str(p2.xuid), owner_name=p2.name, plot=plot["id"] if plot else d.get("plot"),
                       dim=dim, x=x, y=y, z=z)
            new.setdefault("sold", 0)
            new.setdefault("profit", 0)
            new.pop("closed", None)
            first = k not in self.desks
            self.desks[k] = new
            self.save()
            ui.say(p2, "good", f"{name} is open. Order cars for the lot from the desk.")
            if first:
                self.link_company(p2, k)
        p.send_form(ModalForm(title=ui.app_title("cars", "Your dealership", "money"), controls=[
            TextInput("Dealership name", "e.g. Galaxy Motors", d.get("name", "")),
            TextInput(f"Used cars: what you pay, as % of the new price (0 to {MAX_OFFER})", "e.g. 40", str(d.get("offer", DEFAULT_OFFER)))],
            submit_button="Open dealership" if not d else "Save", on_submit=submit))

    def link_company(self, p, k):
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return
        from endstone_galaxylink.registers import register_companies

        def got(p2, data):
            companies = register_companies(data or {}, False)
            d = self.desks.get(k)
            if d is None or not companies:
                return
            names = ["None (my own balance)"] + [f"{c['name']} ({c.get('ticker', '')})" for c in companies]
            cur = next((i + 1 for i, c in enumerate(companies) if str(c["id"]) == str(d.get("company"))), 0)

            def submit(p3, raw):
                try:
                    i = int(json.loads(raw)[0])
                except (ValueError, TypeError, IndexError):
                    return
                c = companies[i - 1] if i > 0 else None
                d2 = self.desks.get(k)
                if d2 is None:
                    return
                d2["company"], d2["company_name"] = (int(c["id"]), c["name"]) if c else (None, None)
                self.save()
                ui.say(p3, "good", f"Sales go to {c['name']}'s bank account." if c else "Sales go to your own balance.")
            p2.send_form(ModalForm(title=ui.app_title("cars", "Dealership owner", "money"), controls=[
                Dropdown("Who gets the sales?", names, cur)], submit_button="Save", on_submit=submit))
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    def order(self, p, k):
        from endstone_galaxylink.cars import MODELS, NOT_SOLD
        d = self.desks.get(k)
        if d is None:
            return
        form = ActionForm(title=ui.app_title("cars", "Order new cars", "money"), content=ui.page([
            ui.intro(f"New cars from the DMV at {WHOLESALE}% of their price. They go straight onto your lot."),
            ui.kv("On the lot", f"{len(self.lot(k))}/{LOT_MAX}"), ui.kv("Your money", money.fmt(self.eco.get(p.xuid)))]))
        for m, (name, price, seats, speed, about) in enumerate(MODELS):
            if m in NOT_SOLD:
                continue
            form.add_button(ui.button(f"{name} · {money.fmt(price * WHOLESALE // 100)}", f"DMV price {money.fmt(price)}"), icon=ICON,
                            on_click=lambda p2, m=m: self.cars.pick_color(p2, m, then=lambda p3, c, m=m: self.stock(p3, k, m, c)))
        ui.back(form, lambda p2: self.showroom(p2, k))
        p.send_form(form)

    def stock(self, p, k, m, c):
        """A new car onto the lot, bought at the wholesale price."""
        from endstone_galaxylink.cars import MODELS, car_name
        d = self.desks.get(k)
        if d is None or (d["owner"] != str(p.xuid) and not p.is_op):
            return
        if len(self.lot(k)) >= LOT_MAX:
            return ui.say(p, "bad", f"The lot holds {LOT_MAX} cars. Sell some first.")
        cost = MODELS[m][1] * WHOLESALE // 100
        if not self.eco.charge(p, cost):
            return ui.say(p, "bad", f"That's {money.fmt(cost)} at wholesale.")
        cid = self.cars.register(lot_id(k), d["name"], m, c, paid=cost, extra={"price": MODELS[m][1], "new": True})
        ui.say(p, "good", f"A new {car_name(self.cars.cars[cid])} is on your lot for {money.fmt(MODELS[m][1])}. Change its price from the desk.")
        self.showroom(p, k)

    def price_form(self, p, k, cid):
        from endstone_galaxylink.cars import MODELS, car_name
        car = self.cars.cars.get(cid)
        if car is None or car["xuid"] != lot_id(k):
            return
        top = MODELS[car["model"]][1] * MAX_PRICE_X

        def submit(p2, data):
            try:
                v = money.parse(str(json.loads(data)[0]))
            except (ValueError, IndexError):
                return
            if v is None or not 0 < v <= top:
                return ui.say(p2, "bad", f"Pick a price up to {money.fmt(top)}.")
            car2 = self.cars.cars.get(cid)
            if car2 is None or car2["xuid"] != lot_id(k):
                return
            car2["price"] = int(v)
            self.cars.save_car(cid)
            ui.say(p2, "good", f"The {car_name(car2)} is {money.fmt(v)} now.")
            self.car_page(p2, k, cid)
        p.send_form(ModalForm(title=ui.app_title("cars", car_name(car), "money"), controls=[
            TextInput(f"Price (the DMV sells it new for {money.fmt(MODELS[car['model']][1])})", "e.g. 2400", f"{car.get('price', 0) / 100:g}")],
            submit_button="Save", on_submit=submit))

    def take_for_me(self, p, k, cid):
        from endstone_galaxylink.cars import MAX_CARS, car_name
        car = self.cars.cars.get(cid)
        d = self.desks.get(k)
        if car is None or d is None or car["xuid"] != lot_id(k) or d["owner"] != str(p.xuid):
            return
        if len(self.cars.mine(p.xuid)) >= MAX_CARS:
            return ui.say(p, "bad", f"You already own {MAX_CARS} cars.")
        self.end_test(cid)
        self.hand_over(cid, p)
        ui.say(p, "good", f"The {car_name(car)} is registered to you now.")

    # ---------- the showroom ----------
    def showroom(self, p, k):
        from endstone_galaxylink.cars import car_name
        d = self.desks.get(k)
        if d is None:
            return
        owner = d["owner"] == str(p.xuid) or p.is_op
        lot = self.lot(k)
        lines = [ui.intro(d["name"] + (f" · {d['company_name']}" if d.get("company_name") else "")),
                 ui.kv("Cars on the lot", f"{len(lot)}/{LOT_MAX}") + "\n" + ui.kv("Used cars", f"we pay {d.get('offer', DEFAULT_OFFER)}% of the new price")]
        if owner:
            lines.append(ui.kv("Sold", d.get("sold", 0)) + "\n" + ui.kv("Profit", money.fmt(d.get("profit", 0))))
        if d.get("closed"):
            lines.append("§cThis plot has a new owner: the dealership is closed. Its old owner can still take the cars.")
        if not lot:
            lines.append("§7No cars on the lot right now.")
        form = ActionForm(title=ui.app_title("cars", "Car dealership", "money"), content=ui.page(lines))
        for cid in lot:
            car = self.cars.cars[cid]
            form.add_button(ui.button(f"{car_name(car)} · {money.fmt(car.get('price', 0))}", self.blurb(car)), icon=ICON,
                            on_click=lambda p2, c=cid: self.car_page(p2, k, c))
        if not d.get("closed"):
            form.add_button(ui.button("Sell your car here", f"We pay {d.get('offer', DEFAULT_OFFER)}% of the new price"),
                            icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.sell_pick(p2, k))
        if owner and not d.get("closed"):
            form.add_button(ui.button("Order new cars", f"From the DMV at {WHOLESALE}% of the price"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p2: self.order(p2, k))
        if owner:
            form.add_button(ui.button("Dealership settings", "Name, used car offer, who gets the sales"), icon="textures/ui/gsmp_mi_settings",
                            on_click=lambda p2: self.settings(p2, k))
        ui.close(form)
        p.send_form(form)

    def blurb(self, car):
        from endstone_galaxylink.cars import TUNE_NAMES
        bits = ["New" if car.get("new") else f"Used · {int(car.get('odometer', 0)):,} blocks"]
        if car.get("tune"):
            bits.append(TUNE_NAMES[int(car["tune"])])
        return " · ".join(bits)

    def settings(self, p, k):
        d = self.desks.get(k)
        if d is None:
            return
        form = ActionForm(title=ui.app_title("cars", d["name"], "money"), content=ui.intro("Your dealership."))
        form.add_button(ui.button("Name and used car offer", f"{d.get('offer', DEFAULT_OFFER)}% of the new price"), icon="textures/ui/gsmp_mi_edit",
                        on_click=lambda p2: self.setup(p2, k, None, (d["dim"], d["x"], d["y"], d["z"]), d))
        form.add_button(ui.button("Who gets the sales", d.get("company_name") or "Your own balance"), icon="textures/ui/gsmp_mi_business",
                        on_click=lambda p2: self.link_company(p2, k))
        ui.back(form, lambda p2: self.showroom(p2, k))
        p.send_form(form)

    def car_page(self, p, k, cid):
        from endstone_galaxylink.cars import MODELS, car_name, speed_dots, COLORS, COLOR_CODES
        d = self.desks.get(k)
        car = self.cars.cars.get(cid)
        if d is None or car is None or car["xuid"] != lot_id(k):
            return
        owner = d["owner"] == str(p.xuid) or p.is_op
        name, new_price, seats, speed, about = MODELS[car["model"]]
        lines = [ui.intro(about), "\n".join([
            ui.kv("Price", money.fmt(car.get("price", 0))), ui.kv("New at the DMV", money.fmt(new_price)),
            ui.kv("Condition", self.blurb(car)), ui.kv("Colour", COLOR_CODES[car["color"]] + COLORS[car["color"]]),
            ui.kv("Seats", seats), ui.kv("Speed", speed_dots(speed))])]
        form = ActionForm(title=ui.app_title("cars", car_name(car), "money"), content=ui.page(lines))
        if not d.get("closed"):
            form.add_button(ui.button(f"Buy it · {money.fmt(car.get('price', 0))}", "Registered to you on the spot"), icon=ICON,
                            on_click=lambda p2: self.buy(p2, k, cid))
            if cid not in self.tests:
                form.add_button(ui.button("Test drive", f"{TEST_DRIVE // 60} minutes, free"), icon="textures/ui/gsmp_mi_license",
                                on_click=lambda p2: self.test_drive(p2, k, cid))
        if owner:
            form.add_button(ui.button("Change the price", money.fmt(car.get("price", 0))), icon="textures/ui/gsmp_mi_edit",
                            on_click=lambda p2: self.price_form(p2, k, cid))
            if d["owner"] == str(p.xuid):
                form.add_button(ui.button("Take it for myself", "Register it to you, no charge"), icon="textures/ui/gsmp_mi_home",
                                on_click=lambda p2: self.take_for_me(p2, k, cid))
        ui.back(form, lambda p2: self.showroom(p2, k))
        p.send_form(form)

    # ---------- buying ----------
    def hand_over(self, cid, player):
        car = self.cars.cars[cid]
        if cid in self.cars.out:
            self.cars.put_away(cid, quiet=True)
        car.update({"xuid": str(player.xuid), "name": player.name, "keys": {}, "locked": True, "bought": time.time()})
        car.pop("new", None)
        car.pop("price", None)
        self.cars.save_car(cid)

    def buy(self, p, k, cid):
        from endstone_galaxylink.cars import MAX_CARS, car_name
        d = self.desks.get(k)
        car = self.cars.cars.get(cid)
        if d is None or car is None or car["xuid"] != lot_id(k) or d.get("closed"):
            return ui.say(p, "info", "That car isn't for sale any more.")
        if len(self.cars.mine(p.xuid)) >= MAX_CARS and not p.is_op:
            return ui.say(p, "bad", f"You can own {MAX_CARS} cars. Sell one first (this dealership buys used cars).")
        price = int(car.get("price", 0))
        if not self.eco.charge(p, price):
            return ui.say(p, "bad", f"You need {money.fmt(price)} for this car.")
        self.end_test(cid)
        cost = int(car.get("paid", 0))
        self.hand_over(cid, p)
        car["paid"] = price
        self.cars.save_car(cid)
        d["sold"] = d.get("sold", 0) + 1
        d["profit"] = d.get("profit", 0) + price - cost
        self.save()
        self.pay_owner(d, price, f"Car sale: {car_name(car)} {car['plate']} to {p.name}")
        p.send_message(f"§a§lCongratulations!§r §fYour {car_name(car)} from {d['name']} is registered with plate §b{car['plate']}§f. Bring it out with §b/car§f.")
        self.cars.celebrate(p, "§bNew car!", f"§f{car_name(car)} · {car['plate']}")
        owner = self.cars.online(d["owner"])
        if owner is not None and str(owner.xuid) != str(p.xuid):
            owner.send_message(f"§a{p.name} bought a {car_name(car)} at {d['name']} for {money.fmt(price)}.")

    def pay_owner(self, d, cents, memo):
        bank = getattr(self.plugin, "bank", None)
        if d.get("company") and bank is not None:
            try:
                if bank.banked(d["company"]):
                    return bank.company_sale(d["company"], cents, memo, d["owner"], d.get("owner_name", ""))
            except Exception:
                pass
        self.eco.add(d["owner"], d.get("owner_name"), cents)

    # ---------- selling a used car to the dealership ----------
    def sell_pick(self, p, k):
        from endstone_galaxylink.cars import MODELS, car_name
        d = self.desks.get(k)
        if d is None:
            return
        mine = self.cars.mine(p.xuid)
        form = ActionForm(title=ui.app_title("cars", "Sell your car", "money"), content=ui.intro(
            f"{d['name']} pays {d.get('offer', DEFAULT_OFFER)}% of what the car costs new." if mine else "You don't have a car to sell."))
        for cid in mine:
            car = self.cars.cars[cid]
            offer = used_offer(MODELS[car["model"]][1], d.get("offer", DEFAULT_OFFER))
            form.add_button(ui.button(f"{car_name(car)} · {money.fmt(offer)}", car["plate"]), icon=ICON,
                            on_click=lambda p2, c=cid: self.confirm_sell(p2, k, c))
        ui.back(form, lambda p2: self.showroom(p2, k))
        p.send_form(form)

    def confirm_sell(self, p, k, cid):
        from endstone_galaxylink.cars import MODELS, car_name
        d = self.desks.get(k)
        car = self.cars.cars.get(cid)
        if d is None or car is None:
            return
        offer = used_offer(MODELS[car["model"]][1], d.get("offer", DEFAULT_OFFER))
        form = ActionForm(title=ui.app_title("cars", "Sell your car", "money"), content=ui.page([
            ui.intro(f"Sell your {car_name(car)} ({car['plate']}) to {d['name']} for {money.fmt(offer)}?"),
            "§7Its keys and insurance end. This can't be undone."]))
        form.add_button(ui.button(f"Sell it · {money.fmt(offer)}", "Paid by the dealership"), icon="textures/ui/gsmp_mi_coins",
                        on_click=lambda p2: self.sell(p2, k, cid))
        ui.back(form, lambda p2: self.sell_pick(p2, k))
        p.send_form(form)

    def sell(self, p, k, cid):
        from endstone_galaxylink.cars import MODELS, car_name
        d = self.desks.get(k)
        car = self.cars.cars.get(cid)
        if d is None or car is None or car["xuid"] != str(p.xuid) or d.get("closed"):
            return
        if car.get("broken"):
            return ui.say(p, "bad", "Dealerships don't buy crashed cars. Get it repaired at the DMV first.")
        if car.get("impound"):
            return ui.say(p, "bad", "It's in the impound. Get it back first (/car).")
        if car.get("cargo") or car.get("freight"):
            return ui.say(p, "bad", "Unload its cargo at a Loading Dock first.")
        if getattr(self.plugin, "moving", None) and self.plugin.moving.in_car(cid):
            return ui.say(p, "bad", "Unload the moving boxes first (Plot Manager > Moving day).")
        if len(self.lot(k)) >= LOT_MAX:
            return ui.say(p, "bad", "The dealership's lot is full.")
        if d["owner"] == str(p.xuid):
            return ui.say(p, "info", "You can't sell a car to your own dealership.")
        offer = used_offer(MODELS[car["model"]][1], d.get("offer", DEFAULT_OFFER))
        if offer and not self.eco.take(d["owner"], offer):
            return ui.say(p, "bad", f"{d['name']} can't pay for a car right now.")
        if cid in self.cars.out:
            self.cars.put_away(cid, quiet=True)
        car.update({"xuid": lot_id(k), "name": d["name"], "keys": {}, "locked": True, "paid": offer,
                    "price": max(offer, int(MODELS[car["model"]][1] * 0.7))})
        car.pop("insurance", None)
        self.cars.save_car(cid)
        self.eco.add(str(p.xuid), p.name, offer)
        ui.say(p, "good", f"Sold your {car_name(car)} to {d['name']} for {money.fmt(offer)}.")
        owner = self.cars.online(d["owner"])
        if owner is not None:
            owner.send_message(f"§a{p.name} sold a used {car_name(car)} to {d['name']} for {money.fmt(offer)}. Set its price at the desk.")

    # ---------- test drives ----------
    def test_drive(self, p, k, cid):
        from endstone_galaxylink.cars import car_name
        d = self.desks.get(k)
        car = self.cars.cars.get(cid)
        if d is None or car is None or car["xuid"] != lot_id(k):
            return
        if not self.cars.can_drive(p):
            return ui.say(p, "bad", "You need a driver's license for a test drive. Get one at the DMV.")
        if cid in self.tests:
            return ui.say(p, "info", "Someone is test driving this car right now.")
        if any(t["xuid"] == str(p.xuid) for t in self.tests.values()):
            return ui.say(p, "info", "Finish your other test drive first.")
        car.setdefault("keys", {})[str(p.xuid)] = p.name
        self.cars.save_car(cid)
        self.tests[cid] = {"xuid": str(p.xuid), "until": time.time() + TEST_DRIVE, "desk": k}
        self.cars.bring(p, cid, force=True)
        if cid not in self.cars.out:
            return self.end_test(cid)
        ui.say(p, "good", f"Enjoy the {car_name(car)}! You have {TEST_DRIVE // 60} minutes; stay within {TEST_RANGE} blocks of {d['name']}.")

    def end_test(self, cid, why=None):
        t = self.tests.pop(cid, None)
        car = self.cars.cars.get(cid)
        if t is None or car is None:
            return
        car.get("keys", {}).pop(t["xuid"], None)
        self.cars.save_car(cid)
        if cid in self.cars.out and str(car["xuid"]).startswith("lot:"):
            self.cars.put_away(cid, quiet=True)
        p = self.cars.online(t["xuid"])
        if p is not None and why:
            ui.say(p, "info", why)

    def tick(self):
        """Every second: ends test drives that ran out of time, went too far, or whose driver left."""
        if not self.tests:
            return
        now = time.time()
        for cid, t in list(self.tests.items()):
            d = self.desks.get(t["desk"])
            o = self.cars.out.get(cid)
            if d is None or o is None or self.cars.online(t["xuid"]) is None:
                self.end_test(cid)
            elif now > t["until"]:
                self.end_test(cid, "Your test drive is over. The car went back to the dealership.")
            elif o.get("x") is not None and math.dist((o["x"], o["z"]), (d["x"], d["z"])) > TEST_RANGE:
                self.end_test(cid, "You drove too far, so the test drive ended. The car went back to the dealership.")

    def cleanup(self):
        """At start-up: no test drive survives a restart (the keys are taken back)."""
        for cid, car in self.cars.cars.items():
            if str(car.get("xuid", "")).startswith("lot:") and car.get("keys"):
                car["keys"] = {}
                self.cars.save_car(cid)
