"""/shop (buy and sell by category) and /sell (menu, hand, all).

Prices come from the website (Staff Tools > Economy) and are saved on the server
too, so the shop keeps working if the website is unreachable. The built-in price
list (shop_default.json) is used until an Admin changes it.

Shop demand: the Shop pays full price for the first $400 of items a player sells it each day (US Eastern), half price
up to $1,500, then a fifth. Farms and long mining trips still pay, but one activity can't out-earn the rest of the
server; selling to other players (shop chests, the Auction House, the Farmers Market) has no limit.
"""

import datetime
import json
from importlib import resources

from endstone.form import ActionForm, ModalForm, TextInput

from endstone_galaxylink import money, ui

MAX_BUY = 36 * 64  # one full inventory
# (sold today at full value up to, % paid): see "Shop demand" above. Amounts are what the items are worth at list price.
DEMAND = [(40_000, 100), (150_000, 50), (None, 20)]

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/New_York")
except Exception:
    TZ = datetime.timezone.utc


def demand_pay(sold_before, value):
    """What the Shop pays for items worth `value` (list price) when the player already sold `sold_before` today."""
    paid, at, left = 0, int(sold_before), int(value)
    lower = 0
    for upper, pct in DEMAND:
        if left <= 0:
            break
        if upper is not None and at >= upper:
            lower = upper
            continue
        room = left if upper is None else min(left, upper - max(at, lower))
        paid += room * pct // 100
        at += room
        left -= room
        lower = upper or lower
    return paid


def demand_rate(sold_before):
    """The % the Shop pays right now, and how much more (list value) sells at that rate today (None: no limit)."""
    for upper, pct in DEMAND:
        if upper is None or sold_before < upper:
            return pct, (None if upper is None else upper - sold_before)
    return DEMAND[-1][1], None


def default_shop():
    return json.loads(resources.files("endstone_galaxylink").joinpath("shop_default.json").read_text("utf-8"))


def add_new_items(shop):
    """Adds the Decoration category (the decorative Computer) to a price list saved before it
    existed. Runs once, so an Admin who removes it later keeps it removed."""
    cats = shop.setdefault("categories", [])
    if any(it.get("id") == "galaxysmp:desktop_computer" for c in cats for it in c.get("items", [])):
        return shop
    decor = next((c for c in default_shop()["categories"] if c.get("id") == "decor"), None)
    if decor:
        cats.append(decor)
    return shop


FIXED_IDS = {"minecraft:bricks": "minecraft:brick_block"}   # names Bedrock doesn't know, in lists saved before 2.179
LAPTOP = "galaxysmp:laptop"
MODERN_BLOCKS = ["galaxysmp:tv", "galaxysmp:console", "galaxysmp:tablet", "galaxysmp:speaker"]


def add_decor_items(shop, ids):
    """Adds these decoration items (by id, from the default price list) to the Decoration category of a price list saved before
    they existed (the category is made again if it is gone). Items already there are left alone. Callers run it once, so an
    Admin who removes an item later keeps it removed."""
    cats = shop.setdefault("categories", [])
    default_decor = next((c for c in default_shop()["categories"] if c.get("id") == "decor"), None)
    for item_id in ids:
        if any(it.get("id") == item_id for c in cats for it in c.get("items", [])):
            continue
        item = next((dict(it) for it in (default_decor or {}).get("items", []) if it.get("id") == item_id), None)
        if not item:
            continue
        decor = next((c for c in cats if c.get("id") == "decor"), None)
        if decor is None:
            cats.append({**default_decor, "items": [item]})
        else:
            decor.setdefault("items", []).append(item)
    return shop


def add_laptop(shop):
    return add_decor_items(shop, [LAPTOP])


# The Dec 2026 price rescale: (buy, sell) in dollars before it. A price list saved on the server that still has these
# exact prices gets the new ones (shop_default.json); anything staff changed by hand is left alone.
OLD_PRICES_2612 = {
    "minecraft:quartz_block": (60, None),
    "minecraft:obsidian": (150, 25),
    "minecraft:glowstone": (40, 8),
    "minecraft:sea_lantern": (80, None),
    "minecraft:copper_ingot": (20, 3),
    "minecraft:iron_ingot": (60, 10),
    "minecraft:gold_ingot": (80, 15),
    "minecraft:amethyst_shard": (30, 5),
    "minecraft:emerald": (300, 50),
    "minecraft:diamond": (1500, 250),
    "minecraft:ancient_debris": (None, 2000),
    "minecraft:netherite_scrap": (12000, 2000),
    "minecraft:netherite_ingot": (50000, 8000),
    "minecraft:golden_carrot": (120, 15),
    "minecraft:cake": (120, None),
    "minecraft:golden_apple": (2500, 300),
    "minecraft:enchanted_golden_apple": (250000, None),
    "minecraft:gunpowder": (20, 4),
    "minecraft:leather": (15, 3),
    "minecraft:slime_ball": (40, 8),
    "minecraft:ender_pearl": (150, 25),
    "minecraft:blaze_rod": (300, 40),
    "minecraft:phantom_membrane": (300, 50),
    "minecraft:ghast_tear": (500, 80),
    "minecraft:shulker_shell": (25000, 4000),
    "minecraft:firework_rocket": (50, None),
    "minecraft:experience_bottle": (100, None),
    "minecraft:shield": (300, None),
    "minecraft:bow": (400, None),
    "minecraft:name_tag": (1500, None),
    "minecraft:saddle": (2000, None),
    "minecraft:diamond_sword": (5000, None),
    "minecraft:diamond_pickaxe": (7500, None),
    "minecraft:ender_chest": (15000, None),
    "minecraft:totem_of_undying": (75000, 10000),
    "minecraft:undyed_shulker_box": (100000, None),
    "minecraft:netherite_sword": (120000, None),
    "minecraft:netherite_pickaxe": (150000, None),
    "minecraft:trident": (750000, None),
    "minecraft:beacon": (2500000, None),
    "minecraft:elytra": (25000000, None),
    "galaxysmp:desktop_computer": (500, None),
    "galaxysmp:laptop": (900, None),
    "galaxysmp:tv": (1200, None),
    "galaxysmp:console": (1000, None),
    "galaxysmp:tablet": (700, None),
    "galaxysmp:speaker": (600, None)
}


def rescale_prices(shop):
    new = {it["id"]: it for c in default_shop()["categories"] for it in c.get("items", [])}
    changed = 0
    for c in (shop or {}).get("categories", []):
        for it in c.get("items", []):
            was = OLD_PRICES_2612.get(it.get("id"))
            if was is None or it["id"] not in new:
                continue
            if (it.get("buy"), it.get("sell")) == was:
                it["buy"], it["sell"] = new[it["id"]]["buy"], new[it["id"]]["sell"]
                changed += 1
    return shop, changed


def add_modern_blocks(shop):
    """The TV, Game Console, Tablet and Smart Speaker (2.108)."""
    return add_decor_items(shop, MODERN_BLOCKS)


class Shop:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        saved = self.eco.get_config("shop")
        if saved and not self.eco.get_config("shop_added_computer"):
            saved = add_new_items(saved)
            self.eco.set_config("shop", saved)
        self.eco.set_config("shop_added_computer", True)
        if saved and not self.eco.get_config("shop_added_laptop"):
            saved = add_laptop(saved)
            self.eco.set_config("shop", saved)
        self.eco.set_config("shop_added_laptop", True)
        if saved and not self.eco.get_config("shop_added_modern_blocks"):
            saved = add_modern_blocks(saved)
            self.eco.set_config("shop", saved)
        self.eco.set_config("shop_added_modern_blocks", True)
        if saved and not self.eco.get_config("shop_rescale_2612"):
            saved, _ = rescale_prices(saved)
            self.eco.set_config("shop", saved)
        self.eco.set_config("shop_rescale_2612", True)
        self.set_shop(saved or default_shop(), save=False)

    # ---------- prices ----------
    def set_shop(self, shop, save=True):
        cats = []
        for c in (shop or {}).get("categories", []):
            items = []
            for it in c.get("items", []):
                if not it.get("id"):
                    continue
                iid = FIXED_IDS.get(it["id"], it["id"])
                items.append({
                    "id": iid, "name": it.get("name") or money.pretty_id(iid),
                    "buy": money.to_cents(it.get("buy")) if it.get("buy") not in (None, "") else None,
                    "sell": money.to_cents(it.get("sell")) if it.get("sell") not in (None, "") else None,
                    "icon": it.get("icon") or "",
                })
            cats.append({"id": c.get("id"), "name": c.get("name") or "Shop", "icon": c.get("icon") or "", "items": items})
        self.categories = cats
        self.sell_prices = {}
        self.names = {}
        for c in cats:
            for it in c["items"]:
                self.names[it["id"]] = it["name"]
                if it["sell"]:
                    self.sell_prices[it["id"]] = it["sell"]
        if save:
            self.eco.set_config("shop", shop)

    def update_from_website(self, msg):
        if isinstance(msg.get("shop"), dict):
            self.set_shop(msg["shop"])

    # ---------- inventory ----------
    def count(self, player, item):
        inv = player.inventory
        total = 0
        for i in range(inv.size):
            s = inv.get_item(i)
            if s is not None and money.item_id(s) == item and not money.is_special(s):
                total += s.amount
        return total

    def remove(self, player, item, count):
        inv = player.inventory
        removed = 0
        for i in range(inv.size):
            if removed >= count:
                break
            s = inv.get_item(i)
            if s is None or money.item_id(s) != item or money.is_special(s):
                continue
            take = min(s.amount, count - removed)
            if take == s.amount:
                inv.set_item(i, None)
            else:
                s.amount = s.amount - take
                inv.set_item(i, s)
            removed += take
        return removed

    def sellable(self, player):
        """{item id: amount} of everything in the inventory the shop buys."""
        inv = player.inventory
        found = {}
        for i in range(inv.size):
            s = inv.get_item(i)
            if s is None or money.is_special(s):
                continue
            key = money.item_id(s)
            if key in self.sell_prices:
                found[key] = found.get(key, 0) + s.amount
        return found

    # ---------- buying and selling ----------
    def buy(self, player, it, count):
        count = max(1, min(int(count), MAX_BUY))
        if not it["buy"]:
            player.send_message("§cThis item can't be bought.")
            return
        cost = it["buy"] * count
        if not self.eco.charge(player, cost):
            player.send_message(f"§cYou need §e{money.exact(cost)}§c but have §e{self.eco.balance_text(player)}§c.")
            return
        try:
            stacks = money.make_stacks(it["id"], count)
        except Exception:
            if not player.is_op:
                self.eco.credit(player, cost)  # refund
            player.send_message("§cThat item isn't available on this server version.")
            return
        dropped = money.give(player, stacks)
        extra = f" §7({dropped} didn't fit and were dropped at your feet)" if dropped else ""
        player.send_message(f"§aBought §f{count}x {it['name']}§a for §e{money.exact(cost)}§a.{extra}")
        from endstone_galaxylink import fx
        fx.purchase(self.plugin, player)

    def sell(self, player, item, count=None):
        price = self.sell_prices.get(item)
        if not price:
            player.send_message("§cThe shop doesn't buy that item.")
            return 0
        have = self.count(player, item)
        count = have if count is None else min(count, have)
        if count <= 0:
            player.send_message("§cYou don't have any to sell.")
            return 0
        removed = self.remove(player, item, count)
        value = removed * price
        earned = self.demand_take(player, value, self.event_value({item: removed}))
        self.eco.credit(player, earned)
        self._count_sale(player, earned)
        player.send_message(f"§aSold §f{removed}x {self.names.get(item, money.pretty_id(item))}§a for §e{money.exact(earned)}§a."
                            + self.demand_note(value, earned))
        return earned

    def sell_everything(self, player):
        found = self.sellable(player)
        if not found:
            player.send_message("§cYou have nothing the shop buys. §7Named and enchanted items are never sold.")
            return
        total, items, sold = 0, 0, {}
        for item, n in found.items():
            removed = self.remove(player, item, n)
            total += removed * self.sell_prices[item]
            items += removed
            sold[item] = removed
        value = total
        total = self.demand_take(player, value, self.event_value(sold))
        self.eco.credit(player, total)
        self._count_sale(player, total)
        player.send_message(f"§aSold §f{items} items§a for §e{money.exact(total)}§a." + self.demand_note(value, total))

    # ---------- shop demand ----------
    def demand(self):
        d = getattr(self, "_demand", None)
        if d is None:
            d = self.eco.get_config("shop_demand") or {}
        today = str(datetime.datetime.now(TZ).date())
        if d.get("day") != today:
            d = {"day": today, "sold": {}}
        self._demand = d
        return d

    def sold_today(self, player):
        return int(self.demand()["sold"].get(str(player.xuid), 0))

    def category_of(self, item):
        for c in self.categories:
            if any(it["id"] == item for it in c["items"]):
                return c["id"]
        return None

    def event_value(self, found):
        """{item: count} -> their value with a world event's market boom or crash applied (shop.py prices otherwise)."""
        events = getattr(self.plugin, "worldevents", None)
        total = 0
        for item, n in found.items():
            v = n * self.sell_prices.get(item, 0)
            if events is not None:
                v = int(v * events.sell_mult(self.category_of(item)))
            total += v
        return total

    def demand_take(self, player, value, adjusted=None):
        """Counts items worth `value` (list price) as sold today and returns what the Shop pays for them.
        `adjusted`: their value during a market boom or crash (the same demand share of it is paid)."""
        if value <= 0:
            return 0
        d = self.demand()
        x = str(player.xuid)
        before = int(d["sold"].get(x, 0))
        d["sold"][x] = before + int(value)
        self.eco.set_config("shop_demand", d)
        paid = demand_pay(before, value)
        if adjusted is not None and adjusted != value:
            paid = paid * int(adjusted) // int(value)
        return paid

    @staticmethod
    def demand_note(value, paid):
        if paid >= value:
            return ""
        return f" §7(Shop demand: the Shop pays less after {money.fmt(DEMAND[0][0])} of sales a day. Players pay full price.)"

    def event_line(self):
        events = getattr(self.plugin, "worldevents", None)
        ev = events.active() if events is not None else None
        return events.line() if ev and ev["kind"] in ("boom", "crash") else ""

    def demand_line(self, player):
        pct, left = demand_rate(self.sold_today(player))
        if pct == 100:
            return f"§7Full price for the next §f{money.fmt(left)}§7 of sales today."
        more = f" for the next {money.fmt(left)}" if left else ""
        return (f"§eShop demand: {pct}% of the price{more} today. §7Sell to players (shop chests, /ah) for full price, "
                "or come back tomorrow.")

    def _count_sale(self, player, cents):
        progress = getattr(self.plugin, "progress", None)
        if progress and cents:
            progress.on_sold(player, cents)

    def sell_hand(self, player):
        s = player.inventory.item_in_main_hand
        if s is None or not s.amount:
            player.send_message("§cHold the item you want to sell.")
            return
        if money.is_special(s):
            player.send_message("§cNamed or enchanted items can't be sold to the shop. Try the Auction House: /ah")
            return
        self.sell(player, money.item_id(s))

    # ---------- menus ----------
    # 2.192: the Shop app (on the phone, and from /shop): your balance at the top, then the categories
    def open(self, player):
        form = ActionForm(title=ui.app_title("shop", "Shop", "shop"), content="Buy and sell at server prices")
        page = ui.Page(form)
        page.hero(["§7Your balance"], big=f"§l{self.eco.balance_text(player)}")
        page.quick("Sell", "coins", self.open_sell)
        crates = getattr(self.plugin, "crates", None)
        if crates:
            page.quick("Keys", "key", lambda p: crates.crate_menu(p, "common"))
        page.section("Categories")
        page.card(rows=[(ui.button(c["name"], f"{len(c['items'])} items"), c["icon"] or None,
                         lambda p, c=c: self.open_category(p, c)) for c in self.categories])
        ui.close(form)
        player.send_form(form)

    def open_category(self, player, cat):
        form = ActionForm(title=ui.app_title("shop", cat["name"], "shop"), content=f"Balance {self.eco.balance_text(player)}")
        page = ui.Page(form)
        rows = []
        for it in cat["items"]:
            buy = f"§aBuy {money.fmt(it['buy'])}" if it["buy"] else "§8Can't buy"
            sell = f"§6Sell {money.fmt(it['sell'])}" if it["sell"] else "§8Can't sell"
            rows.append((f"{it['name']}\n{buy} §8· {sell}", it["icon"] or None, lambda p, it=it: self.open_item(p, it, cat)))
        page.card(rows=rows)
        page.row("Back to the Shop", "textures/ui/gsmp_mi_back", self.open)
        player.send_form(form)

    def open_item(self, player, it, cat):
        have = self.count(player, it["id"])
        form = ActionForm(title=ui.app_title("shop", it["name"], "shop"), content=f"You have {have}  ·  Balance {self.eco.balance_text(player)}")
        page = ui.Page(form)
        page.hero([("§7Buy price" if it["buy"] else "§7Can't be bought here"),
                   f"§7Sells for §6{money.exact(it['sell'])}§7 each" if it["sell"] else "§7The shop doesn't buy this"],
                  big=f"§l{money.exact(it['buy'])}§r§7 each" if it["buy"] else "§l—")
        try:
            from endstone.inventory import ItemStack
            stack_size = ItemStack(it["id"], 1).max_stack_size
        except Exception:
            stack_size = 64
        again = lambda p: self.open_item(p, it, cat)
        if it["buy"]:
            amounts = [1] if stack_size == 1 else [1, 16, stack_size] if stack_size > 16 else [1, stack_size]
            page.section("Buy")
            page.card(rows=[(ui.button(f"Buy {n}", money.fmt(it["buy"] * n)), "textures/ui/gsmp_mi_store",
                             lambda p, n=n: (self.buy(p, it, n), again(p))) for n in amounts])
            page.primary("Buy a custom amount", lambda p: self.custom(p, it, cat, "buy"))
        if it["sell"] and have:
            page.section("Sell")
            page.card(rows=[(ui.button("Sell 1", money.fmt(it["sell"])), "textures/ui/gsmp_mi_coins",
                             lambda p: (self.sell(p, it["id"], 1), again(p))),
                            (ui.button(f"Sell all ({have})", money.fmt(it["sell"] * have)), "textures/ui/gsmp_mi_coins",
                             lambda p: (self.sell(p, it["id"]), again(p)))])
        page.row(f"Back to {cat['name']}", "textures/ui/gsmp_mi_back", lambda p: self.open_category(p, cat))
        player.send_form(form)

    def custom(self, player, it, cat, mode):
        def submit(p, data):
            try:
                n = int(float(str(json.loads(data)[0]).replace(",", "")))
            except (ValueError, TypeError, IndexError):
                p.send_message("§cType a number, like 32.")
                return
            if n < 1:
                return
            if mode == "buy":
                self.buy(p, it, n)
            else:
                self.sell(p, it["id"], n)
            self.open_item(p, it, cat)

        player.send_form(ModalForm(
            title=ui.app_title("shop", f"Buy {it['name']}"),
            controls=[TextInput(f"How many? ({money.exact(it['buy'])} each, up to {MAX_BUY})", "e.g. 32", "64")],
            submit_button="Buy",
            on_submit=submit,
        ))

    def open_sell(self, player):
        found = self.sellable(player)
        if not found:
            form = ActionForm(title=ui.title("Sell Items", "shop"), content=ui.page([
                "You have nothing the shop buys right now.",
                "§7Named and enchanted items are never sold here. Sell those on the Auction House (/ah)."]))
            ui.back(form, self.open, "Back to the Shop")
            player.send_form(form)
            return
        total = sum(n * self.sell_prices[i] for i, n in found.items())
        before = self.sold_today(player)
        form = ActionForm(title=ui.title("Sell Items", "shop"), content=ui.page([
            ui.kv("Balance", f"§e{self.eco.balance_text(player)}", 8),
            self.demand_line(player),
            *([ev] if (ev := self.event_line()) else []),
            "§7Tap an item to sell all of it.  Shortcuts: §f/sell hand§7 and §f/sell all"]))
        form.add_button(ui.button("Sell everything", money.fmt(demand_pay(before, total)), "§6"), icon="textures/ui/gsmp_mi_coins",
                        on_click=self.sell_everything)
        icons = {it["id"]: it["icon"] for c in self.categories for it in c["items"]}
        for item, n in sorted(found.items(), key=lambda kv: -kv[1] * self.sell_prices[kv[0]]):
            form.add_button(f"§l{self.names.get(item, money.pretty_id(item))}§r §7x{n}\n§6{money.fmt(demand_pay(before, n * self.sell_prices[item]))}",
                            icon=icons.get(item) or None,
                            on_click=lambda p, item=item: (self.sell(p, item), self.open_sell(p)))
        ui.back(form, self.open)
        player.send_form(form)

    def cmd_sell(self, player, args):
        what = " ".join(args).strip().lower()
        if what in ("hand", "h"):
            self.sell_hand(player)
        elif what in ("all", "everything", "inv", "inventory"):
            self.sell_everything(player)
        else:
            self.open_sell(player)
