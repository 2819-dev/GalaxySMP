"""Gas stations: Fuel Pumps that players own (cars and fuel are in cars.py).

    Fuel Pump   galaxysmp:fuel_pump (resource-pack/draw_fuel_pump.py), no crafting recipe: sold at the DMV ("Open a gas
                station"), and staff have it in the Creative inventory.
    Owning one  place it in your own plot and tap it to open your station: its name, the price per 1% of a tank, and
                (optionally) a company you run, whose bank account then gets the sales. Each 1% sold costs the station
                WHOLESALE (the fuel itself), so the price can't go below that; the rest is profit. Like a Cash Register,
                the station belongs to whoever owns the plot: if the plot changes hands, it starts over.
    Filling up  park within a few blocks and tap the pump: pick your car (yours, or one you have a key for), then how much.
                You pay the station's price (cash or your bank card). The station's owner fills up at the wholesale price.
"""
import json
import math
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

PUMP = "galaxysmp:fuel_pump"
CONFIG = "fuel_pumps"
WHOLESALE = 50             # $0.50 per 1% of a tank: what the fuel itself costs a station
DEFAULT_PRICE = 100        # $1 per 1% (a full tank $100)
MAX_PRICE = 500            # $5 per 1%
PUMP_RANGE = 8             # a car this close to the pump can fill up
ICON = "textures/ui/gsmp_mi_fuel"


def key_of(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def sale_split(price, pct):
    """(what the customer pays, the station's profit) for pct whole percent at this price per 1%."""
    total = price * pct
    return total, max(0, total - WHOLESALE * pct)


class Fuel:
    PUMP_PRICE = 150000    # $1,500 at the DMV

    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.pumps = self.eco.get_config(CONFIG) or {}   # "dim:x:y:z" -> station
        self.last_tap = {}

    def save(self):
        self.eco.set_config(CONFIG, self.pumps)

    @property
    def cars(self):
        return self.plugin.cars

    def licensed(self, st):
        """A station sells fuel to drivers only when its company holds a Gas station license (while staff require
        licenses: Galaxy Business > Licenses). The owner can always fill up their own cars at the wholesale price."""
        bank = getattr(self.plugin, "bank", None)
        if bank is None or not getattr(bank, "licenses_required", False):
            return True
        return bool(st.get("company")) and bank.licensed(st["company"], "gas_station")

    # ---------- the pump item ----------
    def buy_pump(self, player):
        if not self.eco.charge(player, self.PUMP_PRICE):
            return ui.say(player, "bad", f"A Fuel Pump costs {money.fmt(self.PUMP_PRICE)}.")
        try:
            money.give(player, money.make_stacks(PUMP, 1))
        except Exception as e:
            self.eco.credit(player, self.PUMP_PRICE)
            self.plugin.logger.warning(f"Fuel Pump: {e}")
            return ui.say(player, "bad", "Sorry, that didn't work. Your money is back.")
        ui.say(player, "good", "Here's your Fuel Pump. Place it in your own plot and tap it to open your gas station.")

    # ---------- events ----------
    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        if str(event.block.type) != PUMP:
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
        if str(event.block.type) != PUMP:
            return
        k = key_of(event.block)
        st = self.pumps.get(k)
        if st is None:
            return
        p = event.player
        if st["owner"] != str(p.xuid) and not p.is_op:
            event.is_cancelled = True
            p.send_message("§cOnly the owner of this gas station can remove its pump.")
            return
        del self.pumps[k]
        self.save()

    # ---------- tapping a pump ----------
    def tap(self, p, k, plot, where):
        from endstone_galaxylink.registers import may_own, still_valid
        st = self.pumps.get(k)
        if st is not None and not still_valid(st, plot):
            del self.pumps[k]
            self.save()
            st = None
        if st is None:
            if may_own(self.plugin, p, plot):
                return self.setup(p, k, plot)
            return p.send_message("§7This Fuel Pump isn't open yet. The owner of the plot it's in can tap it to open a gas station.")
        self.station(p, k, where)

    def setup(self, p, k, plot, st=None):
        st = st or {}

        def submit(p2, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            name = str(v[0]).strip()[:32] or f"{p2.name}'s Gas"
            price = money.parse(str(v[1]))
            if price is None or not WHOLESALE <= price <= MAX_PRICE:
                return ui.say(p2, "bad", f"The price per 1% is from {money.fmt(WHOLESALE)} (what the fuel costs you) to {money.fmt(MAX_PRICE)}.")
            new = dict(st, name=name, price=int(price), owner=str(p2.xuid), owner_name=p2.name, plot=plot["id"] if plot else st.get("plot"))
            new.setdefault("sold", 0)
            new.setdefault("profit", 0)
            self.pumps[k] = new
            self.save()
            ui.say(p2, "good", f"{name} is open: {money.fmt(price)} per 1% of a tank. Drivers park nearby and tap the pump.")
            if not st:
                self.link_company(p2, k)
        price = st.get("price", DEFAULT_PRICE)
        p.send_form(ModalForm(title=ui.title("Your gas station", "money"), controls=[
            TextInput("Station name", "e.g. Galaxy Gas", st.get("name", "")),
            TextInput(f"Price per 1% of a tank (the fuel costs you {money.fmt(WHOLESALE)})", "e.g. 4", f"{price / 100:g}")],
            submit_button="Open station" if not st else "Save", on_submit=submit))

    def link_company(self, p, k):
        """Optional: sales go to a company's bank account instead of the owner's balance."""
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return
        from endstone_galaxylink.registers import register_companies

        def got(p2, data):
            companies = register_companies(data or {}, False)
            st = self.pumps.get(k)
            if st is None or not companies:
                return
            names = ["None (my own balance)"] + [f"{c['name']} ({c.get('ticker', '')})" for c in companies]
            cur = next((i + 1 for i, c in enumerate(companies) if str(c["id"]) == str(st.get("company"))), 0)

            def submit(p3, d):
                try:
                    i = int(json.loads(d)[0])
                except (ValueError, TypeError, IndexError):
                    return
                c = companies[i - 1] if i > 0 else None
                st2 = self.pumps.get(k)
                if st2 is None:
                    return
                st2["company"], st2["company_name"] = (int(c["id"]), c["name"]) if c else (None, None)
                self.save()
                ui.say(p3, "good", f"Sales go to {c['name']}'s bank account." if c else "Sales go to your own balance.")
                if not self.licensed(st2):
                    ui.say(p3, "warn", (f"{c['name']} needs a Gas station license before drivers can buy fuel here."
                                        if c else "To sell fuel, link the station to a company with a Gas station license.")
                           + " Apply in /business > your company > Licenses.")
            p2.send_form(ModalForm(title=ui.title("Station owner", "money"), controls=[
                Dropdown("Who gets the sales?", names, cur)], submit_button="Save", on_submit=submit))
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    def nearby_cars(self, p, where):
        """Cars parked within PUMP_RANGE of the pump that this player owns or has a key for."""
        dim, x, y, z = where
        out = []
        for cid, o in self.cars.out.items():
            car = self.cars.cars.get(cid)
            if car is None or not self.cars.may_use(p, car) or o.get("x") is None:
                continue
            if "overworld" in str(dim).lower() and math.dist((o["x"], o["z"]), (x + 0.5, z + 0.5)) <= PUMP_RANGE:
                out.append(cid)
        return out

    def station(self, p, k, where):
        st = self.pumps[k]
        owner = st["owner"] == str(p.xuid)
        price = WHOLESALE if owner else st["price"]
        cars = self.nearby_cars(p, where)
        lines = [ui.intro(f"{st['name']}" + (f" · {st['company_name']}" if st.get("company_name") else "")),
                 ui.kv("Price", f"{money.fmt(price)} per 1%" + (" §7(wholesale, it's your station)" if owner else ""))]
        if owner:
            lines.append(ui.kv("Sold", f"{st.get('sold', 0)}%") + "\n" + ui.kv("Profit", money.fmt(st.get("profit", 0))))
            if not self.licensed(st):
                lines.append("§cDrivers can't buy fuel here yet: link the station to a company with a Gas station license"
                             " (/business > your company > Licenses).")
        elif not self.licensed(st):
            lines.append("§cThis station is closed: it doesn't have a gas station license.")
        if not cars:
            lines.append("§7Park your car within a few blocks of the pump, then tap it again.")
        form = ActionForm(title=ui.title("Gas station", "money"), content=ui.page(lines))
        for cid in cars:
            car = self.cars.cars[cid]
            from endstone_galaxylink.cars import car_name, fuel_of
            form.add_button(ui.button(f"{car_name(car)} · {fuel_of(car):.0f}%", car["plate"]), icon=ICON,
                            on_click=lambda p2, c=cid: self.fill_page(p2, k, c, where))
        if owner or p.is_op:
            form.add_button(ui.button("Station settings", "Name, price, who gets the sales"), icon="textures/ui/gsmp_mi_settings",
                            on_click=lambda p2: self.settings(p2, k))
        ui.close(form)
        p.send_form(form)

    def settings(self, p, k):
        st = self.pumps.get(k)
        if st is None:
            return
        form = ActionForm(title=ui.title(st["name"], "money"), content=ui.intro("Your gas station."))
        form.add_button(ui.button("Name and price", f"{money.fmt(st['price'])} per 1%"), icon="textures/ui/gsmp_mi_edit",
                        on_click=lambda p2: self.setup(p2, k, None, st))
        form.add_button(ui.button("Who gets the sales", st.get("company_name") or "Your own balance"), icon="textures/ui/gsmp_mi_business",
                        on_click=lambda p2: self.link_company(p2, k))
        ui.close(form)
        p.send_form(form)

    def fill_page(self, p, k, cid, where):
        from endstone_galaxylink.cars import car_name, fuel_of
        st = self.pumps.get(k)
        car = self.cars.cars.get(cid)
        if st is None or car is None:
            return
        owner = st["owner"] == str(p.xuid)
        price = WHOLESALE if owner else st["price"]
        room = int(100 - fuel_of(car))
        form = ActionForm(title=ui.title(car_name(car), "money"), content=ui.page([
            ui.intro(f"{st['name']} · {money.fmt(price)} per 1%"),
            ui.kv("Tank", ui.meter(round(fuel_of(car)), 100, 10) + "§7%")]))
        if room < 1:
            form.content += "\n\n§7The tank is full."
        for pct, label in ((room, "Fill it up"), (50, "Add 50%"), (25, "Add 25%"), (10, "Add 10%")):
            if 1 <= pct <= room and not (label != "Fill it up" and pct == room):
                form.add_button(ui.button(f"{label} · {money.fmt(price * pct)}", f"+{pct}% fuel"), icon=ICON,
                                on_click=lambda p2, n=pct: self.fill(p2, k, cid, n, where))
        ui.back(form, lambda p2: self.station(p2, k, where))
        p.send_form(form)

    def fill(self, p, k, cid, pct, where):
        from endstone_galaxylink.cars import car_name, fuel_of
        st = self.pumps.get(k)
        car = self.cars.cars.get(cid)
        if st is None or car is None or cid not in self.nearby_cars(p, where):
            return ui.say(p, "bad", "Your car has to be parked by the pump.")
        pct = max(0, min(int(pct), int(100 - fuel_of(car))))
        if pct < 1:
            return ui.say(p, "info", "The tank is full.")
        owner = st["owner"] == str(p.xuid)
        if not owner and not self.licensed(st):
            return ui.say(p, "bad", "This station is closed: it doesn't have a gas station license.")
        price = WHOLESALE if owner else st["price"]
        total, profit = sale_split(price, pct)
        if not self.eco.charge(p, total):
            return ui.say(p, "bad", f"That's {money.fmt(total)}. Try a smaller amount.")
        self.cars.add_fuel(cid, pct)
        st["sold"] = st.get("sold", 0) + pct
        if profit:
            st["profit"] = st.get("profit", 0) + profit
            self.pay_owner(st, profit, f"Fuel: {pct}% for {car['plate']}")
        self.save()
        ui.say(p, "good", f"Filled up {pct}% for {money.fmt(total)}. Your {car_name(car)} has {fuel_of(car):.0f}% now.")
        try:
            self.plugin.server.dispatch_command(self.plugin.server.command_sender,
                                                f'execute as "{p.name}" at @s run playsound bucket.fill_lava @s ~ ~ ~ 0.7 1.2')
        except Exception:
            pass

    def pay_owner(self, st, cents, memo):
        bank = getattr(self.plugin, "bank", None)
        if st.get("company") and bank is not None:
            try:
                if bank.banked(st["company"]):
                    return bank.company_sale(st["company"], cents, memo, st["owner"], st.get("owner_name", ""))
            except Exception:
                pass
        self.eco.add(st["owner"], st.get("owner_name"), cents)
