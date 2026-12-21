"""Tuning shops: Tuning Stations that players own, selling car upgrades (cars are in cars.py).

    Tuning Station  galaxysmp:tuning_station (resource-pack/draw_fuel_pump.py), no crafting recipe: sold at the DMV
                    ("Open a tuning shop"), and staff have it in the Creative inventory.
    Owning one      place it in your own plot and tap it: the shop's name, its markup (what it adds on top of the parts)
                    and, optionally, a company you run whose bank account gets the profit. Like a Cash Register, the
                    station belongs to whoever owns the plot: if the plot changes hands, it starts over.
    Upgrades        park within a few blocks and tap the station, pick your car, then:
                      Engine     Stage 1, 2 and 3 (+10% top speed each), one stage at a time
                      Paint      any colour, including the special paints only tuning shops have (Chrome, Gold, ...)
                      Horn       Air Horn, Goat Horn, Melody, Bell (the Car Horn item in /car plays it)
                    The customer pays parts + markup (cash or bank card); the markup is the shop's profit. The owner's
                    own cars get the parts price.
"""
import json
import math
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

STATION = "galaxysmp:tuning_station"
CONFIG = "tuning_shops"
ICON = "textures/ui/gsmp_mi_wrench"
RANGE = 8                       # a car this close to the station can be worked on
DEFAULT_MARKUP = 25             # percent on top of the parts
MAX_MARKUP = 200
ENGINE_PARTS = [0.08, 0.15, 0.25]   # Stage 1/2/3 parts, as a share of the car's price
PAINT_PARTS = 100000            # $1,000 any colour
SPECIAL_PAINT_PARTS = 150000    # $1,500 a special paint
HORN_PARTS = 25000              # $250


def key_of(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def with_markup(parts, markup):
    """(what the customer pays, the shop's profit)."""
    total = int(round(parts * (100 + markup) / 100))
    return total, total - parts


def engine_parts(car):
    from endstone_galaxylink.cars import MODELS
    stage = int(car.get("tune") or 0)
    if stage >= len(ENGINE_PARTS):
        return None
    return int(MODELS[car["model"]][1] * ENGINE_PARTS[stage])


def paint_parts(c):
    from endstone_galaxylink.cars import BASIC_COLORS
    return PAINT_PARTS if c < BASIC_COLORS else SPECIAL_PAINT_PARTS


class Tuning:
    STATION_PRICE = 500000      # $5,000 at the DMV

    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.shops = self.eco.get_config(CONFIG) or {}   # "dim:x:y:z" -> shop
        self.last_tap = {}

    def save(self):
        self.eco.set_config(CONFIG, self.shops)

    @property
    def cars(self):
        return self.plugin.cars

    # ---------- the station item ----------
    def buy_station(self, player):
        if not self.eco.charge(player, self.STATION_PRICE):
            return ui.say(player, "bad", f"A Tuning Station costs {money.fmt(self.STATION_PRICE)}.")
        try:
            money.give(player, money.make_stacks(STATION, 1))
        except Exception as e:
            self.eco.credit(player, self.STATION_PRICE)
            self.plugin.logger.warning(f"Tuning Station: {e}")
            return ui.say(player, "bad", "Sorry, that didn't work. Your money is back.")
        ui.say(player, "good", "Here's your Tuning Station. Place it in your own plot and tap it to open your tuning shop.")

    # ---------- events ----------
    def on_interact(self, event):
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        if str(event.block.type) != STATION:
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
        if str(event.block.type) != STATION:
            return
        k = key_of(event.block)
        shop = self.shops.get(k)
        if shop is None:
            return
        p = event.player
        if shop["owner"] != str(p.xuid) and not p.is_op:
            event.is_cancelled = True
            p.send_message("§cOnly the owner of this tuning shop can remove its station.")
            return
        del self.shops[k]
        self.save()

    def tap(self, p, k, plot, where):
        from endstone_galaxylink.registers import may_own, still_valid
        shop = self.shops.get(k)
        if shop is not None and not still_valid(shop, plot):
            del self.shops[k]
            self.save()
            shop = None
        if shop is None:
            if may_own(self.plugin, p, plot):
                return self.setup(p, k, plot)
            return p.send_message("§7This Tuning Station isn't open yet. The owner of the plot it's in can tap it to open a tuning shop.")
        self.shop(p, k, where)

    # ---------- the owner ----------
    def setup(self, p, k, plot, shop=None):
        shop = shop or {}

        def submit(p2, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            name = str(v[0]).strip()[:32] or f"{p2.name}'s Garage"
            try:
                markup = int(float(str(v[1]).strip().rstrip("%")))
            except ValueError:
                markup = -1
            if not 0 <= markup <= MAX_MARKUP:
                return ui.say(p2, "bad", f"The markup is from 0% to {MAX_MARKUP}%.")
            new = dict(shop, name=name, markup=markup, owner=str(p2.xuid), owner_name=p2.name,
                       plot=plot["id"] if plot else shop.get("plot"))
            new.setdefault("jobs", 0)
            new.setdefault("profit", 0)
            self.shops[k] = new
            self.save()
            ui.say(p2, "good", f"{name} is open with a {markup}% markup. Drivers park nearby and tap the station.")
            if not shop:
                self.link_company(p2, k)
        p.send_form(ModalForm(title=ui.title("Your tuning shop", "money"), controls=[
            TextInput("Shop name", "e.g. Galaxy Customs", shop.get("name", "")),
            TextInput("Markup on top of the parts (%)", "e.g. 25", str(shop.get("markup", DEFAULT_MARKUP)))],
            submit_button="Open shop" if not shop else "Save", on_submit=submit))

    def link_company(self, p, k):
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return
        from endstone_galaxylink.registers import register_companies

        def got(p2, data):
            companies = register_companies(data or {}, False)
            shop = self.shops.get(k)
            if shop is None or not companies:
                return
            names = ["None (my own balance)"] + [f"{c['name']} ({c.get('ticker', '')})" for c in companies]
            cur = next((i + 1 for i, c in enumerate(companies) if str(c["id"]) == str(shop.get("company"))), 0)

            def submit(p3, d):
                try:
                    i = int(json.loads(d)[0])
                except (ValueError, TypeError, IndexError):
                    return
                c = companies[i - 1] if i > 0 else None
                s2 = self.shops.get(k)
                if s2 is None:
                    return
                s2["company"], s2["company_name"] = (int(c["id"]), c["name"]) if c else (None, None)
                self.save()
                ui.say(p3, "good", f"Profit goes to {c['name']}'s bank account." if c else "Profit goes to your own balance.")
            p2.send_form(ModalForm(title=ui.title("Shop owner", "money"), controls=[
                Dropdown("Who gets the profit?", names, cur)], submit_button="Save", on_submit=submit))
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    def settings(self, p, k):
        shop = self.shops.get(k)
        if shop is None:
            return
        form = ActionForm(title=ui.title(shop["name"], "money"), content=ui.intro("Your tuning shop."))
        form.add_button(ui.button("Name and markup", f"{shop['markup']}% on top of the parts"), icon="textures/ui/gsmp_mi_edit",
                        on_click=lambda p2: self.setup(p2, k, None, shop))
        form.add_button(ui.button("Who gets the profit", shop.get("company_name") or "Your own balance"), icon="textures/ui/gsmp_mi_business",
                        on_click=lambda p2: self.link_company(p2, k))
        ui.close(form)
        p.send_form(form)

    # ---------- customers ----------
    def nearby_cars(self, p, where):
        """The player's own cars parked within RANGE of the station (only the owner can change a car)."""
        dim, x, y, z = where
        out = []
        for cid, o in self.cars.out.items():
            car = self.cars.cars.get(cid)
            if car is None or o.get("x") is None or (car["xuid"] != str(p.xuid) and not p.is_op):
                continue
            if "overworld" in str(dim).lower() and math.dist((o["x"], o["z"]), (x + 0.5, z + 0.5)) <= RANGE:
                out.append(cid)
        return out

    def markup_for(self, p, shop):
        return 0 if shop["owner"] == str(p.xuid) else int(shop.get("markup", DEFAULT_MARKUP))

    def shop(self, p, k, where):
        from endstone_galaxylink.cars import car_name, TUNE_NAMES
        shop = self.shops[k]
        owner = shop["owner"] == str(p.xuid)
        cars = self.nearby_cars(p, where)
        lines = [ui.intro(shop["name"] + (f" · {shop['company_name']}" if shop.get("company_name") else "")),
                 ui.kv("Markup", f"{shop['markup']}%" + (" §7(you pay parts only, it's your shop)" if owner else ""))]
        if owner:
            lines.append(ui.kv("Jobs done", shop.get("jobs", 0)) + "\n" + ui.kv("Profit", money.fmt(shop.get("profit", 0))))
        if not cars:
            lines.append("§7Park your car within a few blocks of the station, then tap it again.")
        form = ActionForm(title=ui.title("Tuning shop", "money"), content=ui.page(lines))
        for cid in cars:
            car = self.cars.cars[cid]
            form.add_button(ui.button(car_name(car), f"{car['plate']} · {TUNE_NAMES[int(car.get('tune') or 0)]}"), icon=ICON,
                            on_click=lambda p2, c=cid: self.car_menu(p2, k, c, where))
        if owner or p.is_op:
            form.add_button(ui.button("Shop settings", "Name, markup, who gets the profit"), icon="textures/ui/gsmp_mi_settings",
                            on_click=lambda p2: self.settings(p2, k))
        ui.close(form)
        p.send_form(form)

    def car_menu(self, p, k, cid, where):
        from endstone_galaxylink.cars import car_name, TUNE_NAMES, HORNS, COLORS, COLOR_CODES
        shop = self.shops.get(k)
        car = self.cars.cars.get(cid)
        if shop is None or car is None:
            return
        mk = self.markup_for(p, shop)
        stage = int(car.get("tune") or 0)
        form = ActionForm(title=ui.title(car_name(car), "money"), content=ui.page([
            ui.intro(f"{shop['name']}: upgrades for your {car_name(car)}."),
            "\n".join([ui.kv("Engine", TUNE_NAMES[stage]), ui.kv("Paint", COLOR_CODES[car["color"]] + COLORS[car["color"]]),
                       ui.kv("Horn", HORNS.get(car.get("horn") or "classic", HORNS["classic"])[0])])]))
        parts = engine_parts(car)
        if parts is not None:
            total, _ = with_markup(parts, mk)
            form.add_button(ui.button(f"Engine {TUNE_NAMES[stage + 1]} · {money.fmt(total)}", "+10% top speed"),
                            icon="textures/ui/gsmp_mi_car", on_click=lambda p2: self.upgrade(p2, k, cid, where, "tune", stage + 1))
        else:
            form.content += "\n\n§7The engine is fully tuned."
        form.add_button(ui.button("Paint", "Special paints: Chrome, Gold, Matte Black and more"), icon="textures/ui/gsmp_mi_edit",
                        on_click=lambda p2: self.paint_menu(p2, k, cid, where))
        form.add_button(ui.button("Horn", "Air Horn, Goat Horn, Melody, Bell"), icon="textures/ui/gsmp_mi_music",
                        on_click=lambda p2: self.horn_menu(p2, k, cid, where))
        ui.back(form, lambda p2: self.shop(p2, k, where))
        p.send_form(form)

    def paint_menu(self, p, k, cid, where):
        from endstone_galaxylink.cars import COLORS, COLOR_CODES, BASIC_COLORS
        shop = self.shops.get(k)
        car = self.cars.cars.get(cid)
        if shop is None or car is None:
            return
        mk = self.markup_for(p, shop)
        form = ActionForm(title=ui.title("Paint", "money"), content=ui.intro("Special paints are only sold at tuning shops."))
        for c, name in enumerate(COLORS):
            if c == car["color"]:
                continue
            total, _ = with_markup(paint_parts(c), mk)
            tag = " §8special" if c >= BASIC_COLORS else ""
            form.add_button(f"§l{COLOR_CODES[c]}■ §r§l{name}{tag}\n§r§7{money.fmt(total)}",
                            on_click=lambda p2, c=c: self.upgrade(p2, k, cid, where, "color", c))
        ui.back(form, lambda p2: self.car_menu(p2, k, cid, where))
        p.send_form(form)

    def horn_menu(self, p, k, cid, where):
        from endstone_galaxylink.cars import HORNS
        shop = self.shops.get(k)
        car = self.cars.cars.get(cid)
        if shop is None or car is None:
            return
        total, _ = with_markup(HORN_PARTS, self.markup_for(p, shop))
        form = ActionForm(title=ui.title("Horn", "money"), content=ui.intro("Honk with the Car Horn item while driving (get one in /car)."))
        for key, (name, _, _) in HORNS.items():
            if key == (car.get("horn") or "classic"):
                continue
            form.add_button(ui.button(f"{name} · {money.fmt(total)}", "Hear it first: tap Preview below"), icon="textures/ui/gsmp_mi_music",
                            on_click=lambda p2, h=key: self.upgrade(p2, k, cid, where, "horn", h))
        form.add_button(ui.button("Preview the horns", "Plays each one for you"), icon="textures/ui/gsmp_mi_music",
                        on_click=lambda p2: self.preview(p2, k, cid, where))
        ui.back(form, lambda p2: self.car_menu(p2, k, cid, where))
        p.send_form(form)

    def preview(self, p, k, cid, where):
        from endstone_galaxylink.cars import HORNS
        for i, (name, sound, pitch) in enumerate(HORNS.values()):
            def play(sound=sound, pitch=pitch, name=name):
                from endstone_galaxylink.safety import run_cmd
                try:
                    run_cmd(self.plugin, f'execute as "{p.name}" at @s run playsound {sound} @s ~ ~ ~ 1 {pitch}', quiet=True)
                    p.send_tip(f"§b{name}")
                except Exception:
                    pass
            self.plugin.server.scheduler.run_task(self.plugin, play, delay=1 + i * 30)

    def upgrade(self, p, k, cid, where, what, value):
        from endstone_galaxylink.cars import car_name, COLORS, HORNS, TUNE_NAMES, CAR, TAG
        shop = self.shops.get(k)
        car = self.cars.cars.get(cid)
        if shop is None or car is None or cid not in self.nearby_cars(p, where):
            return ui.say(p, "bad", "Your car has to be parked by the station.")
        if what == "tune":
            if int(car.get("tune") or 0) + 1 != value:
                return
            parts = engine_parts(car)
            if parts is None:
                return ui.say(p, "info", "The engine is fully tuned.")
            label = f"Engine {TUNE_NAMES[value]}"
        elif what == "color":
            if not 0 <= value < len(COLORS) or value == car["color"]:
                return
            parts, label = paint_parts(value), f"{COLORS[value]} paint"
        else:
            if value not in HORNS:
                return
            parts, label = HORN_PARTS, f"{HORNS[value][0]} horn"
        total, profit = with_markup(parts, self.markup_for(p, shop))
        if not self.eco.charge(p, total):
            return ui.say(p, "bad", f"{label} is {money.fmt(total)}.")
        car[what] = value
        self.cars.save_car(cid)
        if cid in self.cars.out:
            if what == "tune":
                self.cars.cmd(f"execute in overworld run event entity @e[type={CAR},tag={TAG}_{cid}] galaxysmp:tune_{value}")
                if cid in self.cars.driving:   # the new speed applies when the engine starts again
                    self.cars.engine(cid, True)
            elif what == "color":
                self.cars.cmd(f"execute in overworld run event entity @e[type={CAR},tag={TAG}_{cid}] galaxysmp:paint_{value}")
        shop["jobs"] = shop.get("jobs", 0) + 1
        if profit:
            shop["profit"] = shop.get("profit", 0) + profit
            self.pay_owner(shop, profit, f"Tuning: {label} for {car['plate']}")
        self.save()
        ui.say(p, "good", f"{label} done on your {car_name(car)} for {money.fmt(total)}.")
        try:
            self.plugin.server.dispatch_command(self.plugin.server.command_sender,
                                                f'execute as "{p.name}" at @s run playsound random.anvil_use @s ~ ~ ~ 0.6 1.3')
        except Exception:
            pass

    def pay_owner(self, shop, cents, memo):
        bank = getattr(self.plugin, "bank", None)
        if shop.get("company") and bank is not None:
            try:
                if bank.banked(shop["company"]):
                    return bank.company_sale(shop["company"], cents, memo, shop["owner"], shop.get("owner_name", ""))
            except Exception:
                pass
        self.eco.add(shop["owner"], shop.get("owner_name"), cents)
