"""Restaurants, real food and the Farmers Market.

Food that counts
  Every dish (galaxysmp:burger, pizza_slice, ...) is a real food item in the add-on (resource-pack/draw_restaurant.py):
  each one fills a different amount of hunger and keeps you full for a different time, on vanilla's scale (a steak
  fills 8). DISHES below holds the same numbers (a test checks they match the add-on). Eating any food shows how much it
  filled. The Food guide (/restaurant > Food guide) lists every dish and common vanilla food, most filling first.

Cooking
  Dishes are cooked from ingredients (groceries.py: factories make them, stores sell them) at a Cooking Stove (its own 3 x 3 crafting grid, recipes only it knows; the Kitchen guide lists them).
  Anyone can cook at their own stove. In a restaurant's plot, its Chefs may use the stoves even if they aren't plot members.

Running a restaurant (/restaurant while standing in your own plot)
  Owner      the plot's owner. Picks a Galaxy Business company (optional: its bank account then gets the takings), a name,
             open or closed, the waiter's cut, and the menu (any dish or food, with a price).
  Jobs       by job title in /business > Team, like the Cash Register jobs: "Chef" or "Cook" cooks and marks orders ready;
             "Waiter", "Waitress" or "Server" serves. Founders and Co-Founders do both.
  Customers  stand in the restaurant and order from the menu (they pay when they order, plus an optional tip). A waiter
             brings the food: they need the dishes in their own inventory and must be within a few blocks of the customer.
             The waiter earns their cut of the bill and the whole tip; the rest goes to the restaurant. Orders nobody
             serves within 30 minutes are refunded; a customer can cancel until the kitchen marks the order ready.

Farmers Market (/restaurant > Farmers Market, or /farmers)
  Restaurants and stores post what they want to buy (a crop or farm good, a price each and how many). The money is set
  aside when the request is posted. Farmers sell crops from their inventory into any request and are paid at once; what
  they sold waits in the buyer's pantry until the buyer (or, for a restaurant, its Chefs) collects it. Cancelling a
  request gives back the money not spent.
"""

import json
import math
import time
import uuid

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput, Toggle

from endstone_galaxylink import money, ui
from endstone_galaxylink.groceries import DRINKS, INGREDIENTS

STOVE = "galaxysmp:cooking_stove"
ICON = "textures/ui/gsmp_mi_store"
ORDER_TIME = 30 * 60       # seconds before an unserved order is refunded
MAX_ORDERS = 3             # open orders per customer
MAX_MENU = 24              # dishes on one menu
MAX_CUT = 25               # % of a bill a waiter can earn
SERVE_RANGE = 6            # blocks: a waiter must be this close to the customer
MAX_PRICE = 10_000_000     # $100,000 per dish
HISTORY = 100
CHECK_TIME = 300
MAX_REQUESTS = 10          # open Farmers Market requests per buyer
MAX_WANT = 2304            # items in one request (36 stacks)

# GalaxySMP dishes: id -> (name, hunger filled, saturation modifier, cooked from, how many it makes).
# Keep in step with resource-pack/draw_restaurant.py DISHES.
DISHES = {
    "galaxysmp:burger": ("Burger", 10, 0.8, ["galaxysmp:bun", "cooked_beef", "galaxysmp:cheese"], 1),
    "galaxysmp:pizza_slice": ("Pizza Slice", 6, 0.6, ["galaxysmp:pizza_dough", "galaxysmp:pizza_sauce", "galaxysmp:cheese"], 4),
    "galaxysmp:pepperoni_pizza_slice": ("Pepperoni Pizza Slice", 7, 0.7, ["galaxysmp:pizza_dough", "galaxysmp:pizza_sauce", "galaxysmp:cheese", "galaxysmp:pepperoni"], 4),
    "galaxysmp:veggie_pizza_slice": ("Veggie Pizza Slice", 6, 0.7, ["galaxysmp:pizza_dough", "galaxysmp:pizza_sauce", "galaxysmp:cheese", "brown_mushroom"], 4),
    "galaxysmp:hot_dog": ("Hot Dog", 7, 0.6, ["galaxysmp:bun", "galaxysmp:sausage"], 1),
    "galaxysmp:grilled_cheese": ("Grilled Cheese", 7, 0.6, ["bread", "galaxysmp:cheese"], 1),
    "galaxysmp:donut": ("Donut", 3, 0.3, ["galaxysmp:flour", "sugar", "cocoa_beans"], 2),
    "galaxysmp:spaghetti": ("Spaghetti", 8, 0.7, ["bowl", "galaxysmp:pasta", "galaxysmp:pizza_sauce", "cooked_beef"], 1),
    "galaxysmp:taco": ("Taco", 6, 0.6, ["galaxysmp:tortilla", "cooked_chicken", "galaxysmp:cheese"], 2),
    "galaxysmp:sushi": ("Sushi", 5, 0.6, ["salmon", "dried_kelp", "dried_kelp"], 2),
    "galaxysmp:fries": ("Fries", 3, 0.4, ["baked_potato", "baked_potato"], 2),
    "galaxysmp:salad": ("Salad", 4, 0.6, ["bowl", "carrot", "beetroot", "sweet_berries"], 1),
    "galaxysmp:pancakes": ("Pancakes", 6, 0.5, ["galaxysmp:flour", "egg", "sugar"], 2),
    "galaxysmp:fried_chicken": ("Fried Chicken", 8, 0.8, ["cooked_chicken", "galaxysmp:flour", "egg"], 1),
    "galaxysmp:ice_cream": ("Ice Cream", 3, 0.3, ["snowball", "sugar", "cocoa_beans"], 2),
    "galaxysmp:hot_cocoa": ("Hot Cocoa", 2, 0.4, ["glass_bottle", "cocoa_beans", "sugar"], 1),
    "galaxysmp:steak_dinner": ("Steak Dinner", 12, 1.0, ["bowl", "cooked_beef", "baked_potato", "carrot"], 1),
}
# Vanilla food a restaurant can also sell (Bedrock's own numbers).
VANILLA = {
    "minecraft:cooked_beef": ("Steak", 8, 0.8), "minecraft:cooked_porkchop": ("Cooked Porkchop", 8, 0.8),
    "minecraft:pumpkin_pie": ("Pumpkin Pie", 8, 0.3), "minecraft:rabbit_stew": ("Rabbit Stew", 10, 0.6),
    "minecraft:cooked_mutton": ("Cooked Mutton", 6, 0.8), "minecraft:cooked_salmon": ("Cooked Salmon", 6, 0.8),
    "minecraft:cooked_chicken": ("Cooked Chicken", 6, 0.6), "minecraft:mushroom_stew": ("Mushroom Stew", 6, 0.6),
    "minecraft:beetroot_soup": ("Beetroot Soup", 6, 0.6), "minecraft:golden_carrot": ("Golden Carrot", 6, 1.2),
    "minecraft:honey_bottle": ("Honey Bottle", 6, 0.1), "minecraft:bread": ("Bread", 5, 0.6),
    "minecraft:baked_potato": ("Baked Potato", 5, 0.6), "minecraft:cooked_cod": ("Cooked Cod", 5, 0.6),
    "minecraft:cooked_rabbit": ("Cooked Rabbit", 5, 0.6), "minecraft:apple": ("Apple", 4, 0.3),
    "minecraft:golden_apple": ("Golden Apple", 4, 1.2), "minecraft:carrot": ("Carrot", 3, 0.6),
    "minecraft:cookie": ("Cookie", 2, 0.1), "minecraft:melon_slice": ("Melon Slice", 2, 0.3),
    "minecraft:sweet_berries": ("Sweet Berries", 2, 0.1), "minecraft:dried_kelp": ("Dried Kelp", 1, 0.3),
}
FOODS = {**{k: v[:3] for k, v in DISHES.items()}, **DRINKS, **VANILLA}

# What the Farmers Market trades: crops and farm goods (everything a kitchen cooks with).
CROPS = {
    "minecraft:wheat": "Wheat", "minecraft:carrot": "Carrot", "minecraft:potato": "Potato", "minecraft:beetroot": "Beetroot",
    "minecraft:sweet_berries": "Sweet Berries", "minecraft:melon_slice": "Melon Slice", "minecraft:pumpkin": "Pumpkin",
    "minecraft:sugar_cane": "Sugar Cane", "minecraft:sugar": "Sugar", "minecraft:cocoa_beans": "Cocoa Beans",
    "minecraft:brown_mushroom": "Brown Mushroom", "minecraft:red_mushroom": "Red Mushroom", "minecraft:apple": "Apple",
    "minecraft:egg": "Egg", "minecraft:kelp": "Kelp", "minecraft:dried_kelp": "Dried Kelp", "minecraft:bread": "Bread",
    "minecraft:baked_potato": "Baked Potato", "minecraft:honeycomb": "Honeycomb", "minecraft:glow_berries": "Glow Berries",
    "minecraft:beef": "Raw Beef", "minecraft:porkchop": "Raw Porkchop", "minecraft:chicken": "Raw Chicken",
    "minecraft:mutton": "Raw Mutton", "minecraft:salmon": "Raw Salmon", "minecraft:cod": "Raw Cod",
    "minecraft:cooked_beef": "Steak", "minecraft:cooked_chicken": "Cooked Chicken", "minecraft:cooked_porkchop": "Cooked Porkchop",
    "minecraft:milk_bucket": "Milk Bucket", **INGREDIENTS,
}


def food_name(item):
    f = FOODS.get(item)
    return f[0] if f else money.pretty_id(item)


def fills(item):
    """'Fills 10 hunger (5 drumsticks)' for a food, '' for anything else."""
    f = FOODS.get(item)
    if not f:
        return ""
    d = f[1] / 2
    return f"Fills {f[1]} hunger ({d:g} drumstick{'s' if d != 1 else ''})"


def staying_power(item):
    """How long a food keeps you full: saturation = hunger x modifier x 2 (vanilla's rule)."""
    f = FOODS.get(item)
    if not f:
        return ""
    sat = f[1] * f[2] * 2
    return "keeps you full a long time" if sat >= 12 else "keeps you full a while" if sat >= 6 else "wears off quickly"


def guide_order():
    return sorted(FOODS, key=lambda k: (-FOODS[k][1], -FOODS[k][2], FOODS[k][0]))


def recipe_text(item):
    d = DISHES.get(item)
    if not d:
        return ""
    parts = {}
    for i in d[3]:
        parts[i] = parts.get(i, 0) + 1
    out = ", ".join(f"{n}x {money.pretty_id(i)}" if n > 1 else money.pretty_id(i) for i, n in parts.items())
    return out + (f"  (makes {d[4]})" if d[4] > 1 else "")


def jobs_of(entry):
    """A player's restaurant jobs from their /api/stocks entry for the restaurant's company."""
    if not entry:
        return set()
    role = entry.get("role")
    if role in ("founder", "cofounder"):
        return {"chef", "waiter"}
    if role != "employee":
        return set()
    title = str(entry.get("title") or "").lower()
    out = set()
    if "chef" in title or "cook" in title:
        out.add("chef")
    if any(w in title for w in ("waiter", "waitress", "server")):
        out.add("waiter")
    return out


def bill_split(total, cut_pct, tip):
    """(the waiter's earnings, the restaurant's share) for a served order."""
    cut = total * max(0, min(MAX_CUT, int(cut_pct or 0))) // 100
    return cut + int(tip or 0), total - cut


def order_label(lines):
    return ", ".join(f"{l['n']}x {food_name(l['item'])}" for l in lines)


def who_for(o):
    """Who an order is for, with their room when it's hotel room service (hotels.py)."""
    return o["customer_name"] + (f" in room {o['room']}" if o.get("room") else "")


class Restaurants:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.rests = self.eco.get_config("restaurants") or {}            # plot id -> restaurant
        self.orders = self.eco.get_config("restaurant_orders") or {}     # order id -> order
        self.requests = self.eco.get_config("farmers_market") or {}      # request id -> crop request
        self.checks = {}     # (xuid, company id) -> (time, entry)
        self.last_tap = {}

    def save(self):
        self.eco.set_config("restaurants", self.rests)

    def save_orders(self):
        self.eco.set_config("restaurant_orders", self.orders)

    def save_requests(self):
        self.eco.set_config("farmers_market", self.requests)

    def online(self, xuid):
        return next((q for q in self.plugin.server.online_players if str(q.xuid) == str(xuid)), None)

    def tell(self, xuid, text):
        q = self.online(xuid)
        if q is not None:
            q.send_message(text)

    # ---------- where a player is ----------
    def here(self, p):
        """(plot, restaurant or None) where the player stands. A restaurant whose plot changed hands is forgotten."""
        plot = self.plugin.plots.at_player(p)
        if plot is None:
            return None, None
        r = self.rests.get(str(plot["id"]))
        if r is not None and not self.valid(r, plot):
            self.close_down(str(plot["id"]))
            r = None
        return plot, r

    @staticmethod
    def valid(r, plot):
        if plot is None:
            return False
        if plot.get("kind") == "area":
            return True
        return plot.get("owner") == r["owner"]

    def may_own(self, p, plot):
        if plot is None:
            return False
        if plot.get("kind") == "area":
            return bool(p.is_op) or self.plugin.plots.bypasses(p, plot)
        return plot.get("owner") == str(p.xuid)

    def close_down(self, pid):
        self.rests.pop(pid, None)
        for oid in [oid for oid, o in self.orders.items() if o["plot"] == pid]:
            self.refund(self.orders.pop(oid), "The restaurant closed")
        self.save()
        self.save_orders()

    def entry_for(self, p, cid, then):
        """then(p, entry): the player's /api/stocks entry for a company (cached a few minutes)."""
        key = (str(p.xuid), str(cid))
        hit = self.checks.get(key)
        if hit and time.time() - hit[0] < CHECK_TIME:
            return then(p, hit[1])
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return then(p, None)

        def got(p2, data):
            mine = next((c for c in (data.get("companies") or []) if str(c.get("id")) == str(cid)), None) if data.get("ok", True) else None
            entry = mine if mine and mine.get("role") else None
            self.checks[key] = (time.time(), entry)
            then(p2, entry)
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    def jobs(self, p, r, then):
        """then(p, jobs): the owner does every job; staff by job title."""
        if r["owner"] == str(p.xuid):
            return then(p, {"chef", "waiter", "owner"})
        if not r.get("company"):
            return then(p, set())
        self.entry_for(p, r["company"], lambda p2, e: then(p2, jobs_of(e)))

    # ---------- the Cooking Stove and eating ----------
    def on_interact(self, event):
        """Chefs may cook at the stoves in their restaurant's plot. True when this lets the tap through (skip plot rules)."""
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        block = event.block
        if str(block.type) != STOVE:
            return False
        p = event.player
        plot = self.plugin.plots.at_block(block)
        if plot is None or self.plugin.plots.may_build(p, plot):
            return False
        r = self.rests.get(str(plot["id"]))
        if r is None or not r.get("company"):
            return False
        hit = self.checks.get((str(p.xuid), str(r["company"])))
        if hit and time.time() - hit[0] < CHECK_TIME:
            return "chef" in jobs_of(hit[1])
        event.is_cancelled = True
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) > 1:
            self.last_tap[str(p.unique_id)] = now
            self.entry_for(p, r["company"], lambda p2, e: ui.say(
                p2, "good" if "chef" in jobs_of(e) else "warn",
                "You're a Chef here: tap the stove again to cook." if "chef" in jobs_of(e)
                else f"Only {r['name']}'s Chefs can use this stove."))
        return True

    def on_consume(self, event):
        """Shows how much a food filled."""
        item = money.item_id(event.item)
        f = FOODS.get(item)
        if not f:
            return
        skills = getattr(self.plugin, "skills", None)
        if skills is not None:
            skills.on_eat(event.player)
        if item in DISHES:
            prog = getattr(self.plugin, "progress", None)
            if prog is not None:
                prog.did(event.player, "dish")
        try:
            event.player.send_tip(f"§a+{f[1]} hunger §7· {f[0]}")
        except Exception:
            pass

    # ---------- /restaurant ----------
    def command(self, sender, args):
        from endstone import Player
        if not isinstance(sender, Player):
            return sender.send_message("Players only.")
        p = sender
        plot, r = self.here(p)
        if r is not None:
            if r["owner"] == str(p.xuid):
                return self.owner_menu(p, r)
            return self.jobs(p, r, lambda p2, jobs: self.staff_menu(p2, r, jobs) if jobs else self.customer_menu(p2, r))
        self.home(p, plot)

    def home(self, p, plot=None):
        self.expire()
        mine = [o for o in self.orders.values() if o["customer"] == str(p.xuid)]
        form = ActionForm(title=ui.app_title("food", "Restaurants", "shop"), content=ui.page([ui.intro(
            "Eat out, cook, or sell your crops. Stand inside a restaurant to see its menu and order.")]))
        if plot is not None and self.may_own(p, plot):
            form.add_button(ui.button("Open a restaurant here", "Set up this plot as a restaurant"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p2: self.setup(p2))
        form.add_button(ui.button("Restaurants", f"{sum(1 for r in self.rests.values() if r.get('open'))} open now"), icon=ICON,
                        on_click=lambda p2: self.directory(p2))
        if mine:
            form.add_button(ui.button("My orders", f"{len(mine)} on the way"), icon="textures/ui/gsmp_mi_library",
                            on_click=lambda p2: self.my_orders(p2))
        form.add_button(ui.button("Farmers Market", "Sell crops to restaurants and stores"), icon="textures/ui/gsmp_mi_coins",
                        on_click=lambda p2: self.market(p2))
        form.add_button(ui.button("Food guide", "How much each food fills you up"), icon="textures/ui/gsmp_mi_items",
                        on_click=lambda p2: self.food_guide(p2, lambda p3: self.home(p3)))
        form.add_button(ui.button("Kitchen guide", "What each dish is cooked from"), icon="textures/ui/gsmp_mi_library",
                        on_click=lambda p2: self.kitchen_guide(p2, lambda p3: self.home(p3)))
        ui.close(form)
        p.send_form(form)

    def directory(self, p):
        rows = sorted((r for r in self.rests.values() if r.get("open")), key=lambda r: -r.get("sales", 0))
        lines = [ui.intro("Open restaurants, busiest first. Go there and use /restaurant inside to order." if rows else "No restaurants are open right now.")]
        for r in rows[:30]:
            by = r.get("company_name") or r.get("owner_name", "?")
            lines.append(f"§f§l{r['name']}§r §7· {by}\n§8{len(r.get('menu') or [])} dishes · near {r.get('x', 0)}, {r.get('z', 0)}")
        form = ActionForm(title=ui.app_title("food", "Restaurants", "shop"), content=ui.page(lines))
        ui.back(form, lambda p2: self.home(p2))
        p.send_form(form)

    def food_guide(self, p, back):
        lines = [ui.intro("Different foods fill different amounts. A full hunger bar is 20 (10 drumsticks).")]
        for k in guide_order():
            lines.append(f"§f{food_name(k)}§r  §a{FOODS[k][1]}§7 · {staying_power(k)}" + ("  §8(GalaxySMP dish)" if k in DISHES else "  §8(drink)" if k in DRINKS else ""))
        form = ActionForm(title=ui.app_title("food", "Food guide", "shop"), content=ui.page([lines[0], "\n".join(lines[1:])]))
        ui.back(form, back)
        p.send_form(form)

    def kitchen_guide(self, p, back):
        lines = [ui.intro("Cook these at a Cooking Stove (crafted from 5 iron, a furnace and 3 smooth stone). Put the ingredients anywhere in its grid. "
            "Flour, dough, cheese and other groceries come from stores and factories: they can't be crafted.")]
        lines.append("\n".join(f"§f§l{d[0]}§r §7· fills {d[1]}\n§8{recipe_text(k)}" for k, d in DISHES.items()))
        form = ActionForm(title=ui.app_title("food", "Kitchen guide", "shop"), content=ui.page(lines))
        ui.back(form, back)
        p.send_form(form)

    # ---------- the owner ----------
    def setup(self, p):
        plot, r = self.here(p)
        if not self.may_own(p, plot):
            return ui.say(p, "bad", "Stand in your own plot to set up a restaurant.")
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return self.settings_form(p, plot, [])
        from endstone_galaxylink.registers import register_companies
        biz.ask(p, "GET", "/api/stocks", None, lambda p2, data: self.settings_form(p2, plot, register_companies(data, p2.is_op)))

    def settings_form(self, p, plot, companies):
        pid = str(plot["id"])
        r = self.rests.get(pid) or {}
        names = ["None: just me"] + [f"{c['name']} ({c['ticker']})" for c in companies]
        cur = next((i + 1 for i, c in enumerate(companies) if str(c["id"]) == str(r.get("company"))), 0)

        def submit(p2, data):
            try:
                v = json.loads(data)
                ci, name, is_open, cut = int(v[0]), str(v[1]).strip()[:32], bool(v[2]), int(float(str(v[3]).strip() or 0))
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Check the numbers and try again.")
            if not 0 <= cut <= MAX_CUT:
                return ui.say(p2, "bad", f"A waiter's cut is between 0% and {MAX_CUT}%.")
            now_plot, _ = self.here(p2)
            if now_plot is None or str(now_plot["id"]) != pid or not self.may_own(p2, now_plot):
                return ui.say(p2, "bad", "Stand in your restaurant's plot to change its settings.")
            c = companies[ci - 1] if ci > 0 else None
            l = p2.location
            rest = self.rests.get(pid) or {"menu": [], "sales": 0, "total": 0, "history": []}
            rest.update({"plot": pid, "owner": str(p2.xuid), "owner_name": p2.name, "name": name or f"{p2.name}'s Restaurant",
                         "open": is_open, "cut": cut, "company": int(c["id"]) if c else None, "company_name": c["name"] if c else None,
                         "x": int(math.floor(l.x)), "z": int(math.floor(l.z)), "dim": p2.dimension.name})
            new = pid not in self.rests
            self.rests[pid] = rest
            self.save()
            ui.say(p2, "good", f"{rest['name']} is set up." + (" Add dishes to the menu next." if new else ""))
            if c:
                p2.send_message("§7Hire staff in /business > your company > Team with the job title Chef or Waiter.")
            self.owner_menu(p2, rest)

        p.send_form(ModalForm(title=ui.app_title("food", "Restaurant settings", "shop"), controls=[
            Dropdown("Which business runs it? (its bank account gets the takings)", names, cur),
            TextInput("Name", "Galaxy Diner", r.get("name") or ""),
            Toggle("Open: customers can order", bool(r.get("open", True))),
            TextInput(f"Waiter's cut of each bill they serve (0-{MAX_CUT}%, tips are theirs too)", "10", str(r.get("cut", 10))),
        ], submit_button="Save", on_submit=submit))

    def owner_menu(self, p, r):
        self.expire()
        pid = r["plot"]
        waiting = [o for o in self.orders.values() if o["plot"] == pid]
        lines = [ui.intro(f"{r['name']}" + (f" · {r['company_name']}" if r.get("company_name") else "") + (" · §aOpen" if r.get("open") else " · §cClosed")),
                 "\n".join([ui.kv("Orders served", f"{r.get('sales', 0):,}"), ui.kv("Taken", money.exact(int(r.get("total", 0)))),
                            ui.kv("Waiter's cut", f"{r.get('cut', 0)}%"), ui.kv("On the menu", str(len(r.get("menu") or [])))])]
        form = ActionForm(title=ui.app_title("food", "Your restaurant", "shop"), content=ui.page(lines))
        form.add_button(ui.button("Orders", f"{len(waiting)} waiting" if waiting else "No orders right now"), icon="textures/ui/gsmp_mi_library",
                        on_click=lambda p2: self.orders_menu(p2, pid, {"chef", "waiter", "owner"}))
        form.add_button(ui.button("Menu", "Add dishes and set prices"), icon=ICON, on_click=lambda p2: self.menu_editor(p2, pid))
        form.add_button(ui.button("Sales history", "The last orders served"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.history(p2, pid))
        form.add_button(ui.button("Farmers Market", "Buy crops from farmers"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.market(p2))
        form.add_button(ui.button("Kitchen guide", "What each dish is cooked from"), icon="textures/ui/gsmp_mi_items",
                        on_click=lambda p2: self.kitchen_guide(p2, lambda p3: self.reopen(p3, pid)))
        form.add_button(ui.button("Settings", "Name, business, open or closed, waiter's cut"), icon="textures/ui/gsmp_mi_settings",
                        on_click=lambda p2: self.setup(p2))
        form.add_button(ui.button("Close for good", "Remove the restaurant (orders are refunded)"), icon="textures/ui/gsmp_mi_close",
                        on_click=lambda p2: self.confirm_close(p2, pid))
        ui.close(form)
        p.send_form(form)

    def reopen(self, p, pid):
        r = self.rests.get(pid)
        if r is None:
            return
        if r["owner"] == str(p.xuid):
            return self.owner_menu(p, r)
        self.jobs(p, r, lambda p2, jobs: self.staff_menu(p2, r, jobs) if jobs else self.customer_menu(p2, r))

    def confirm_close(self, p, pid):
        r = self.rests.get(pid)
        if r is None or r["owner"] != str(p.xuid):
            return
        form = ActionForm(title=ui.app_title("food", "Close for good?", "shop"), content=ui.page([ui.intro(
            f"{r['name']} and its menu are removed. Open orders are refunded.")]))
        form.add_button(ui.button("Yes, close it"), icon="textures/ui/gsmp_mi_close", on_click=lambda p2: (self.close_down(pid), ui.say(p2, "info", "Your restaurant is closed.")))
        ui.back(form, lambda p2: self.reopen(p2, pid))
        p.send_form(form)

    def menu_editor(self, p, pid):
        r = self.rests.get(pid)
        if r is None:
            return
        menu = r.get("menu") or []
        form = ActionForm(title=ui.app_title("food", "Menu", "shop"), content=ui.page([ui.intro(
            "Tap a dish to change its price or take it off. Your staff cook and serve them." if menu else "The menu is empty. Add a dish.")]))
        if len(menu) < MAX_MENU:
            form.add_button(ui.button("Add a dish"), icon="textures/ui/gsmp_mi_add", on_click=lambda p2: self.dish_form(p2, pid, None))
        for i, m in enumerate(menu):
            form.add_button(ui.button(f"{food_name(m['item'])} · {money.exact(m['price'])}", fills(m["item"])),
                            on_click=lambda p2, i=i: self.dish_form(p2, pid, i))
        ui.back(form, lambda p2: self.reopen(p2, pid))
        p.send_form(form)

    def dish_form(self, p, pid, i):
        r = self.rests.get(pid)
        if r is None:
            return
        choices = guide_order()
        m = (r.get("menu") or [])[i] if i is not None else None
        cur = choices.index(m["item"]) if m and m["item"] in choices else 0
        controls = [Dropdown("Dish", [f"{food_name(k)} (fills {FOODS[k][1]})" for k in choices], cur),
                    TextInput("Price ($)", "e.g. 12.50", f"{m['price'] / 100:g}" if m else "")]
        if m:
            controls.append(Toggle("Take it off the menu", False))

        def submit(p2, data):
            try:
                v = json.loads(data)
                item, price = choices[int(v[0])], money.parse(str(v[1]).strip())
                remove = bool(v[2]) if len(v) > 2 else False
            except (ValueError, IndexError, TypeError):
                return
            r2 = self.rests.get(pid)
            if r2 is None or r2["owner"] != str(p2.xuid):
                return
            menu = r2.setdefault("menu", [])
            if remove and i is not None and i < len(menu):
                menu.pop(i)
            else:
                if price is None or price > MAX_PRICE:
                    return ui.say(p2, "bad", f"Give a price like 12 or 7.50 (up to {money.fmt(MAX_PRICE)}).")
                row = {"item": item, "price": price}
                same = next((j for j, x in enumerate(menu) if x["item"] == item), None)
                if i is not None and i < len(menu):
                    menu[i] = row
                elif same is not None:
                    menu[same] = row
                elif len(menu) < MAX_MENU:
                    menu.append(row)
            self.save()
            self.menu_editor(p2, pid)
        p.send_form(ModalForm(title=ui.app_title("food", "Edit dish" if m else "Add a dish", "shop"), controls=controls,
                              submit_button="Save", on_submit=submit))

    def history(self, p, pid):
        r = self.rests.get(pid)
        if r is None:
            return
        rows = r.get("history") or []
        lines = [ui.intro(f"The last {len(rows)} orders served, newest first." if rows else "No orders served yet.")]
        for h in rows[:40]:
            lines.append(f"§f{h['what']}§r §7to {h['customer']}§r  §a{money.exact(h['total'])}§r\n§8served by {h['by']}"
                         + (f" · tip {money.exact(h['tip'])}" if h.get("tip") else ""))
        form = ActionForm(title=ui.app_title("food", "Sales history", "shop"), content=ui.page(lines))
        ui.back(form, lambda p2: self.reopen(p2, pid))
        p.send_form(form)

    # ---------- staff ----------
    def staff_menu(self, p, r, jobs):
        pid = r["plot"]
        self.expire()
        n = sum(1 for o in self.orders.values() if o["plot"] == pid)
        names = " and ".join(x for x, j in (("Chef", "chef"), ("Waiter", "waiter")) if j in jobs)
        intro = f"You work at {r['name']}: {names}."
        if "waiter" in jobs and r.get("cut"):
            intro += f" You earn {r['cut']}% of every bill you serve, plus tips."
        form = ActionForm(title=ui.app_title("food", r["name"], "shop"), content=ui.page([ui.intro(intro)]))
        form.add_button(ui.button("Orders", f"{n} waiting" if n else "No orders right now"), icon="textures/ui/gsmp_mi_library",
                        on_click=lambda p2: self.orders_menu(p2, pid, jobs))
        if "chef" in jobs:
            form.add_button(ui.button("Kitchen guide", "What each dish is cooked from"), icon="textures/ui/gsmp_mi_items",
                            on_click=lambda p2: self.kitchen_guide(p2, lambda p3: self.reopen(p3, pid)))
            form.add_button(ui.button("Pantry", "Crops bought at the Farmers Market"), icon="textures/ui/gsmp_mi_items",
                            on_click=lambda p2: self.pantry(p2, f"r:{pid}", lambda p3: self.reopen(p3, pid)))
        if r.get("open"):
            form.add_button(ui.button("Order as a customer", "See the menu"), icon=ICON, on_click=lambda p2: self.customer_menu(p2, r))
        ui.close(form)
        p.send_form(form)

    def orders_menu(self, p, pid, jobs):
        self.expire()
        rows = sorted((o for o in self.orders.values() if o["plot"] == pid), key=lambda o: o["t"])
        form = ActionForm(title=ui.app_title("food", "Orders", "shop"), content=ui.page([ui.intro(
            "Oldest first. Chefs cook and mark an order ready; a waiter brings it to the customer." if rows else "No orders right now.")]))
        for o in rows[:30]:
            state = "§aReady to serve" if o["status"] == "ready" else "Cooking"
            mins = int((time.time() - o["t"]) // 60)
            form.add_button(ui.button(order_label(o["lines"]), f"{state}§7 · {who_for(o)} · {mins}m ago"),
                            on_click=lambda p2, oid=o["id"]: self.order_detail(p2, oid, jobs))
        ui.back(form, lambda p2: self.reopen(p2, pid))
        p.send_form(form)

    def order_detail(self, p, oid, jobs):
        o = self.orders.get(oid)
        if o is None:
            return ui.say(p, "info", "That order was already served or cancelled.")
        lines = [ui.intro(f"For {who_for(o)}"), "\n".join(
            [ui.kv(food_name(l["item"]), f"x{l['n']}") for l in o["lines"]] + [ui.kv("Bill", money.exact(o["total"]))]
            + ([ui.kv("Tip", money.exact(o["tip"]))] if o.get("tip") else []))]
        form = ActionForm(title=ui.app_title("food", "Order", "shop"), content=ui.page(lines))
        if "chef" in jobs and o["status"] != "ready":
            form.add_button(ui.button("Mark ready", "Tell the waiters it's cooked"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p2: self.mark_ready(p2, oid, jobs))
        if "waiter" in jobs:
            form.add_button(ui.button("Serve", f"Hand it to {o['customer_name']} (have the food on you)"), icon="textures/ui/gsmp_mi_send",
                            on_click=lambda p2: self.serve(p2, oid))
        ui.back(form, lambda p2: self.orders_menu(p2, o["plot"], jobs))
        p.send_form(form)

    def staff_online(self, pid):
        """Players standing in the restaurant's plot (the staff hear about new orders there) plus the owner."""
        r = self.rests.get(pid)
        out = []
        for q in self.plugin.server.online_players:
            here = self.plugin.plots.at_player(q)
            if (here and str(here["id"]) == pid) or (r and str(q.xuid) == r["owner"]):
                out.append(q)
        return out

    def mark_ready(self, p, oid, jobs):
        o = self.orders.get(oid)
        if o is None:
            return
        o["status"] = "ready"
        o["chef"] = p.name
        self.save_orders()
        skills = getattr(self.plugin, "skills", None)
        if skills is not None:
            skills.on_cooked(p, sum(int(l.get("n", 1)) for l in o["lines"]))
        for q in self.staff_online(o["plot"]):
            if q.unique_id != p.unique_id and str(q.xuid) != o["customer"]:
                q.send_message(f"§aOrder up: {order_label(o['lines'])} for {who_for(o)}. §7(/restaurant > Orders)")
        self.tell(o["customer"], f"§aYour order is cooked: {order_label(o['lines'])}. A waiter will bring it.")
        self.orders_menu(p, o["plot"], jobs)

    def serve(self, p, oid):
        o = self.orders.get(oid)
        if o is None:
            return ui.say(p, "info", "That order was already served or cancelled.")
        q = self.online(o["customer"])
        if q is None:
            return ui.say(p, "warn", f"{o['customer_name']} isn't online. Serve it when they're back.")
        a, b = q.location, p.location
        if q.dimension.name != p.dimension.name or math.dist((a.x, a.y, a.z), (b.x, b.y, b.z)) > SERVE_RANGE:
            return ui.say(p, "warn", f"Walk over to {o['customer_name']} (within {SERVE_RANGE} blocks) to serve it.")
        shop = self.plugin.shop
        short = [l for l in o["lines"] if shop.count(p, l["item"]) < l["n"]]
        if short:
            return ui.say(p, "warn", "You need the food on you first: " + order_label(short) + ". Get it from the kitchen.")
        for l in o["lines"]:
            shop.remove(p, l["item"], l["n"])
        self.orders.pop(oid)
        self.save_orders()
        skills = getattr(self.plugin, "skills", None)
        if skills is not None:
            skills.on_served(p)
        dropped = 0
        for l in o["lines"]:
            dropped += money.give(q, money.make_stacks(l["item"], l["n"]))
        r = self.rests.get(o["plot"])
        if r is not None and str(p.xuid) != r["owner"]:
            earned, rest = bill_split(o["total"], r.get("cut", 0), o.get("tip", 0))
        else:
            earned, rest = int(o.get("tip", 0)), o["total"]
        if earned:
            self.eco.add(str(p.xuid), p.name, earned)
        if r is not None:
            self.pay_restaurant(r, rest, f"Restaurant: {order_label(o['lines'])}")
            r["sales"] = r.get("sales", 0) + 1
            r["total"] = r.get("total", 0) + o["total"]
            r.setdefault("history", []).insert(0, {"t": int(time.time()), "customer": o["customer_name"], "what": order_label(o["lines"]),
                                                   "total": o["total"], "tip": o.get("tip", 0), "by": p.name})
            del r["history"][HISTORY:]
            self.save()
        else:
            self.eco.add(o["owner"], o.get("owner_name"), rest)
        ui.say(q, "good", f"{p.name} served your order: {order_label(o['lines'])}. Enjoy!" + (" Some dropped at your feet." if dropped else ""))
        ui.say(p, "good", f"Served {o['customer_name']}." + (f" You earned {money.exact(earned)}." if earned else ""))
        try:
            p.play_sound(p.location, "random.orb", 0.6, 1.2)
        except Exception:
            pass

    def pay_restaurant(self, r, cents, memo):
        if cents <= 0:
            return
        bank = getattr(self.plugin, "bank", None)
        if r.get("company") and bank is not None:
            try:
                if bank.banked(r["company"]):
                    return bank.company_sale(r["company"], cents, memo, r["owner"], r.get("owner_name", ""))
            except Exception:
                pass
        self.eco.add(r["owner"], r.get("owner_name"), cents)

    # ---------- customers ----------
    def customer_menu(self, p, r):
        pid = r["plot"]
        menu = r.get("menu") or []
        lines = [ui.intro(f"{r['name']}" + (f" · {r['company_name']}" if r.get("company_name") else "")),
                 ui.kv("Your balance", self.eco.balance_text(p))]
        if not r.get("open"):
            lines.append("§cClosed right now.")
        elif not menu:
            lines.append("§7Nothing on the menu yet.")
        else:
            lines.append("§7Pick a dish. You pay now; a waiter brings it to your table.")
        form = ActionForm(title=ui.app_title("food", r["name"], "shop"), content=ui.page(lines))
        if r.get("open"):
            for m in menu:
                form.add_button(ui.button(f"{food_name(m['item'])} · {money.exact(m['price'])}", fills(m["item"])),
                                on_click=lambda p2, m=m: self.order_form(p2, pid, m["item"]))
        mine = [o for o in self.orders.values() if o["customer"] == str(p.xuid)]
        if mine:
            form.add_button(ui.button("My orders", f"{len(mine)} on the way"), icon="textures/ui/gsmp_mi_library", on_click=lambda p2: self.my_orders(p2))
        ui.close(form)
        p.send_form(form)

    def order_form(self, p, pid, item):
        r = self.rests.get(pid)
        m = next((x for x in (r or {}).get("menu") or [] if x["item"] == item), None)
        if m is None:
            return

        def submit(p2, data):
            try:
                v = json.loads(data)
                n = max(1, min(16, int(float(str(v[0]).strip() or 1))))
                tip_text = str(v[1]).strip()
                tip = 0 if tip_text in ("", "0") else money.parse(tip_text)
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Try again.")
            if tip is None:
                return ui.say(p2, "bad", "A tip is a number like 2 or 5.50 (or leave it empty).")
            self.place_order(p2, pid, item, n, tip)
        p.send_form(ModalForm(title=ui.app_title("food", food_name(item), "shop"), controls=[
            TextInput(f"How many? ({money.exact(m['price'])} each · {fills(item).lower()})", "1", "1"),
            TextInput("Tip for your waiter ($, optional)", "e.g. 2", ""),
        ], submit_button="Order", on_submit=submit))

    def place_order(self, p, pid, item, n, tip):
        self.expire()
        r = self.rests.get(pid)
        plot, here = self.here(p)
        if r is None or here is not r or not r.get("open"):
            return ui.say(p, "bad", "Order from inside the restaurant while it's open.")
        m = next((x for x in r.get("menu") or [] if x["item"] == item), None)
        if m is None:
            return ui.say(p, "bad", "That's not on the menu any more.")
        if sum(1 for o in self.orders.values() if o["customer"] == str(p.xuid)) >= MAX_ORDERS:
            return ui.say(p, "warn", f"You can have {MAX_ORDERS} orders at a time. Wait for one to arrive first.")
        total = m["price"] * n
        if not self.eco.charge(p, total + tip, f"{r['name']}: {n}x {food_name(item)}"):
            return ui.say(p, "bad", f"You need {money.exact(total + tip)} for that.")
        oid = uuid.uuid4().hex[:10]
        o = {"id": oid, "plot": pid, "owner": r["owner"], "owner_name": r.get("owner_name"), "customer": str(p.xuid), "customer_name": p.name,
             "lines": [{"item": item, "n": n, "price": m["price"]}], "total": total, "tip": tip, "status": "waiting", "t": time.time()}
        hotels = getattr(self.plugin, "hotels", None)   # room service: a hotel guest ordering from their room
        room = hotels.order_room(p, pid) if hotels is not None else None
        if room:
            o["room"] = room
        self.orders[oid] = o
        self.save_orders()
        ui.say(p, "good", f"Ordered {n}x {food_name(item)} for {money.exact(total)}" + (f" + {money.exact(tip)} tip" if tip else "")
               + (f". A waiter will bring it to room {room}." if room else ". A waiter will bring it to you here."))
        for q in self.staff_online(pid):
            if q.unique_id != p.unique_id:
                q.send_message(f"§eNew order at {r['name']}: {n}x {food_name(item)} for {who_for(o)}. §7(/restaurant > Orders)")

    def my_orders(self, p):
        self.expire()
        mine = sorted((o for o in self.orders.values() if o["customer"] == str(p.xuid)), key=lambda o: o["t"])
        form = ActionForm(title=ui.app_title("food", "My orders", "shop"), content=ui.page([ui.intro(
            "Tap an order that's still cooking to cancel it (you get your money back)." if mine else "No orders right now.")]))
        for o in mine:
            r = self.rests.get(o["plot"]) or {}
            state = "Ready: a waiter is bringing it" if o["status"] == "ready" else "Cooking · tap to cancel"
            form.add_button(ui.button(f"{order_label(o['lines'])} · {r.get('name', 'Restaurant')}", state),
                            on_click=lambda p2, oid=o["id"]: self.cancel(p2, oid))
        ui.close(form)
        p.send_form(form)

    def cancel(self, p, oid):
        o = self.orders.get(oid)
        if o is None or o["customer"] != str(p.xuid):
            return
        if o["status"] == "ready":
            return ui.say(p, "info", "It's already cooked and on its way. If nobody serves it within 30 minutes, you get your money back.")
        self.orders.pop(oid)
        self.save_orders()
        self.refund(o, "You cancelled your order")

    def refund(self, o, why):
        self.eco.add(o["customer"], o["customer_name"], o["total"] + int(o.get("tip", 0)))
        self.tell(o["customer"], f"§e{why}: {order_label(o['lines'])}. You got {money.exact(o['total'] + int(o.get('tip', 0)))} back.")

    def expire(self):
        now = time.time()
        old = [oid for oid, o in self.orders.items() if now - o["t"] > ORDER_TIME]
        for oid in old:
            self.refund(self.orders.pop(oid), "Nobody served your order in time")
        if old:
            self.save_orders()

    # ---------- the Farmers Market ----------
    def buyer_key(self, p):
        """Who a new request buys for: the restaurant the player owns and stands in (its Chefs can collect), else themselves."""
        plot, r = self.here(p)
        if r is not None and r["owner"] == str(p.xuid):
            return f"r:{r['plot']}", r["name"]
        return f"p:{p.xuid}", p.name

    def can_collect(self, p, key, then):
        if key == f"p:{p.xuid}":
            return then(p, True)
        if key.startswith("r:"):
            r = self.rests.get(key[2:])
            if r is None:
                return then(p, False)
            return self.jobs(p, r, lambda p2, jobs: then(p2, bool(jobs & {"chef", "owner"})))
        then(p, False)

    def open_requests(self):
        return [q for q in self.requests.values() if q["got"] < q["want"]]

    def market(self, p):
        rows = sorted(self.open_requests(), key=lambda q: -q["each"])
        key, _ = self.buyer_key(p)
        mine = [q for q in self.requests.values() if q["by_xuid"] == str(p.xuid)]
        form = ActionForm(title=ui.app_title("food", "Farmers Market", "shop"), content=ui.page([ui.intro(
            "Restaurants and stores buy crops here. Sell from your inventory and get paid at once. Best prices first."
            if rows else "Nobody is buying crops right now. Post a request to buy some yourself.")]))
        form.add_button(ui.button("Buy crops", "Post what you want and your price"), icon="textures/ui/gsmp_mi_add", on_click=lambda p2: self.request_form(p2))
        if mine:
            form.add_button(ui.button("My requests and pantry", f"{len(mine)} request{'s' if len(mine) != 1 else ''}"), icon="textures/ui/gsmp_mi_items",
                            on_click=lambda p2: self.my_requests(p2))
        for q in rows[:30]:
            have = self.plugin.shop.count(p, q["item"])
            form.add_button(ui.button(f"{CROPS.get(q['item'], money.pretty_id(q['item']))} · {money.exact(q['each'])} each",
                                      f"{q['by_name']} wants {q['want'] - q['got']:,} · you have {have:,}"),
                            on_click=lambda p2, rid=q["id"]: self.sell(p2, rid))
        ui.close(form)
        p.send_form(form)

    def request_form(self, p):
        crops = sorted(CROPS, key=lambda k: CROPS[k])
        key, name = self.buyer_key(p)

        def submit(p2, data):
            try:
                v = json.loads(data)
                item, each = crops[int(v[0])], money.parse(str(v[1]).strip())
                want = int(float(str(v[2]).strip()))
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Check the numbers and try again.")
            if each is None or each > 100_000:
                return ui.say(p2, "bad", "Give a price each like 0.50 or 3 (up to $1,000).")
            if not 1 <= want <= MAX_WANT:
                return ui.say(p2, "bad", f"Ask for between 1 and {MAX_WANT:,}.")
            if sum(1 for q in self.requests.values() if q["by_xuid"] == str(p2.xuid) and q["got"] < q["want"]) >= MAX_REQUESTS:
                return ui.say(p2, "warn", f"You can have {MAX_REQUESTS} open requests. Cancel one first.")
            cost = each * want
            if not self.eco.charge(p2, cost, f"Farmers Market: {want}x {CROPS[item]}"):
                return ui.say(p2, "bad", f"That needs {money.exact(cost)} set aside.")
            rid = uuid.uuid4().hex[:10]
            self.requests[rid] = {"id": rid, "item": item, "each": each, "want": want, "got": 0, "pantry": 0, "key": key,
                                  "by_xuid": str(p2.xuid), "by_name": name, "t": time.time()}
            self.save_requests()
            ui.say(p2, "good", f"Posted: buying {want:,} {CROPS[item]} at {money.exact(each)} each. {money.exact(cost)} is set aside for it.")
        p.send_form(ModalForm(title=ui.app_title("food", "Buy crops", "shop"), controls=[
            Dropdown(f"What do you want? (buying for {name})", [CROPS[k] for k in crops], 0),
            TextInput("Price each ($)", "e.g. 0.50", ""),
            TextInput("How many?", "e.g. 64", "64"),
        ], submit_button="Post", on_submit=submit))

    def sell(self, p, rid):
        q = self.requests.get(rid)
        if q is None or q["got"] >= q["want"]:
            return ui.say(p, "info", "That request is already filled.")
        if q["by_xuid"] == str(p.xuid):
            return ui.say(p, "info", "That's your own request.")
        have = self.plugin.shop.count(p, q["item"])
        n = min(have, q["want"] - q["got"])
        if n <= 0:
            return ui.say(p, "warn", f"You don't have any {CROPS.get(q['item'], money.pretty_id(q['item']))}.")
        self.plugin.shop.remove(p, q["item"], n)
        q["got"] += n
        q["pantry"] += n
        self.save_requests()
        pay = n * q["each"]
        self.eco.add(str(p.xuid), p.name, pay)
        name = CROPS.get(q["item"], money.pretty_id(q["item"]))
        ui.say(p, "good", f"Sold {n:,} {name} to {q['by_name']} for {money.exact(pay)}.")
        self.tell(q["by_xuid"], f"§a{p.name} sold you {n:,} {name} at the Farmers Market. §7Collect it from /farmers > My requests.")
        self.market(p)

    def my_requests(self, p):
        mine = sorted((q for q in self.requests.values() if q["by_xuid"] == str(p.xuid)), key=lambda q: -q["t"])
        form = ActionForm(title=ui.app_title("food", "My requests", "shop"), content=ui.page([ui.intro(
            "Tap a request to collect what farmers sold you, or to cancel it (you get back the money not spent).")]))
        for q in mine[:30]:
            name = CROPS.get(q["item"], money.pretty_id(q["item"]))
            form.add_button(ui.button(f"{name} · {q['got']:,}/{q['want']:,}", f"{q['pantry']:,} to collect · for {q['by_name']}"),
                            on_click=lambda p2, rid=q["id"]: self.request_detail(p2, rid))
        ui.back(form, lambda p2: self.market(p2))
        p.send_form(form)

    def request_detail(self, p, rid):
        q = self.requests.get(rid)
        if q is None:
            return
        form = ActionForm(title=ui.app_title("food", CROPS.get(q["item"], "Request"), "shop"), content=ui.page([ui.intro(
            f"Bought {q['got']:,} of {q['want']:,} at {money.exact(q['each'])} each. {q['pantry']:,} waiting to collect.")]))
        if q["pantry"]:
            form.add_button(ui.button("Collect", f"{q['pantry']:,} into your inventory"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p2: self.collect(p2, rid))
        if q["got"] < q["want"]:
            form.add_button(ui.button("Cancel the rest", f"Get back {money.exact((q['want'] - q['got']) * q['each'])}"), icon="textures/ui/gsmp_mi_close",
                            on_click=lambda p2: self.cancel_request(p2, rid))
        ui.back(form, lambda p2: self.my_requests(p2))
        p.send_form(form)

    def pantry(self, p, key, back):
        rows = [q for q in self.requests.values() if q["key"] == key and q["pantry"] > 0]
        form = ActionForm(title=ui.app_title("food", "Pantry", "shop"), content=ui.page([ui.intro(
            "Crops farmers sold to this restaurant. Tap to take them to the kitchen." if rows else "The pantry is empty.")]))
        for q in rows:
            form.add_button(ui.button(CROPS.get(q["item"], money.pretty_id(q["item"])), f"{q['pantry']:,} to collect"),
                            on_click=lambda p2, rid=q["id"]: self.collect(p2, rid))
        ui.back(form, back)
        p.send_form(form)

    def collect(self, p, rid):
        q = self.requests.get(rid)
        if q is None or q["pantry"] <= 0:
            return

        def go(p2, allowed):
            q2 = self.requests.get(rid)
            if not allowed or q2 is None or q2["pantry"] <= 0:
                return ui.say(p2, "bad", "You can't collect that.")
            n = q2["pantry"]
            left = money.give_fitting(p2, q2["item"], n)
            q2["pantry"] = left
            if q2["got"] >= q2["want"] and not left:
                self.requests.pop(rid, None)
            self.save_requests()
            got = n - left
            ui.say(p2, "good" if got else "warn", f"Collected {got:,} {CROPS.get(q2['item'], '')}." + (f" {left:,} didn't fit; make room and collect again." if left else ""))
        self.can_collect(p, q["key"], go)

    def cancel_request(self, p, rid):
        q = self.requests.get(rid)
        if q is None or q["by_xuid"] != str(p.xuid):
            return
        back = (q["want"] - q["got"]) * q["each"]
        q["want"] = q["got"]
        if not q["pantry"]:
            self.requests.pop(rid, None)
        self.save_requests()
        if back:
            self.eco.add(str(p.xuid), p.name, back)
        ui.say(p, "good", f"Cancelled. {money.exact(back)} is back in your balance." + (" Collect what you already bought from My requests." if q["pantry"] else ""))
