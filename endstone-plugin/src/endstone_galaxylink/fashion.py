"""Seasonal Fashion: limited cosmetic outfits sold in clothing stores (2.145).

Every season (winter Dec-Feb, spring Mar-May, summer Jun-Aug, fall Sep-Nov, New York dates) has its own collection of
three outfits, each a hat, a top, bottoms and shoes (fashion_catalog.py; drawn by resource-pack/draw_fashion.py). The
pieces are worn in the armor slots and give no protection.

    Clothing stores   any business a player runs (Founder or Co-Founder) can buy the season's pieces at wholesale and
                      sell them at its own price: shop chests, a Cash Register, trades, deliveries. Ordering stock is
                      what makes it a clothing store for the season, and it is listed in /fashion.
    Galaxy Fashion    the official outlet sells every piece of the season at twice the wholesale price, so stores can
                      always beat it.
    Limited           when the season ends, the collection leaves the shelves: nobody can order more until it comes back
                      the same season next year. Pieces already made stay for good (and can still be resold).

/fashion (or /clothes): the lookbook, the stores, stock your store, the outlet. Staff: /fashion season <season|auto>.
"""
import datetime

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import fashion_catalog as C
from endstone_galaxylink import money, ui

CONFIG = "fashion_season"     # "auto" (by the date) or a season id picked by staff
STORES = "fashion_stores"     # {season key: {company id: {name, ticker, owner, pieces}}}
ICON = "textures/ui/gsmp_mi_shirt"
MAX_ORDER = 64                # pieces of one kind per order
SLOT_ICON = {"head": "textures/ui/gsmp_mi_crown", "chest": "textures/ui/gsmp_mi_shirt",
             "legs": "textures/ui/gsmp_mi_tag", "feet": "textures/ui/gsmp_mi_follow"}


def outlet_price(slot):
    return C.WHOLESALE[slot] * C.OUTLET_MARKUP


def outfit_price(prices):
    return sum(prices[s] for s in C.SLOTS)


def decorate(item, stack):
    """money.make_stacks hook: a fashion piece gets its collection lines, whoever makes it (stores, shop chests, trades)."""
    lines = C.lore(item)
    if not lines:
        return
    meta = stack.item_meta
    meta.lore = lines
    stack.set_item_meta(meta)


class Fashion:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        if decorate not in money.STACK_DECOR:
            money.STACK_DECOR.append(decorate)

    # ---------- the season ----------
    def today(self):
        return self.plugin.progress.today()

    def season(self):
        """(season id, year, first day of the next season)."""
        day = self.today()
        sid, year = C.season_of(day)
        pick = self.eco.get_config(CONFIG)
        if isinstance(pick, str) and pick in C.SEASONS:
            sid = pick
        return sid, year, C.season_end(day)

    def key(self):
        sid, year, _ = self.season()
        return f"{sid}-{year}"

    def name(self):
        sid, year, _ = self.season()
        s = C.SEASONS[sid]
        return f"{s['name']} {year}" if sid != "winter" else f"Winter {year}-{str(year + 1)[-2:]}"

    def outfits(self):
        return C.outfits_of(self.season()[0])

    def in_season(self, outfit):
        return outfit in self.outfits()

    # ---------- the clothing stores of this season ----------
    def stores(self):
        allx = self.eco.get_config(STORES) or {}
        return dict(allx.get(self.key()) or {})

    def note_store(self, company, owner, pieces):
        allx = self.eco.get_config(STORES) or {}
        key = self.key()
        now = {key: dict(allx.get(key) or {})}     # older seasons are dropped
        cid = str(company["id"])
        rec = now[key].get(cid) or {"pieces": 0}
        rec.update(name=str(company.get("name") or "?"), ticker=str(company.get("ticker") or ""), owner=owner)
        rec["pieces"] = int(rec.get("pieces") or 0) + pieces
        now[key][cid] = rec
        self.eco.set_config(STORES, now)

    # ---------- /fashion ----------
    def command(self, sender, args):
        sub = args[0].lower() if args else ""
        if sub == "season":
            if not getattr(sender, "is_op", False):
                return sender.send_message("§cOnly staff can change the fashion season.")
            pick = args[1].lower() if len(args) > 1 else ""
            if pick == "auto":
                self.eco.set_config(CONFIG, None)
            elif pick in C.SEASONS:
                self.eco.set_config(CONFIG, pick)
            else:
                return sender.send_message(f"§c/fashion season {' | '.join(C.SEASON_ORDER)} | auto")
            return sender.send_message(f"§eFashion season: §f{self.name()}§7 ({'by the date' if pick == 'auto' else 'set by staff'}).")
        if not hasattr(sender, "xuid"):
            return sender.send_message(f"§eFashion season: §f{self.name()}§7. /fashion season <season|auto>")
        self.menu(sender)

    def menu(self, player):
        sid, _, end = self.season()
        s = C.SEASONS[sid]
        stores = self.stores()
        left = (end - self.today()).days
        last = end - datetime.timedelta(days=1)
        lines = [ui.intro("Limited outfits for each season, sold in clothing stores run by players. They're worn in the armor "
                          "slots and give no protection."),
                 "\n".join([ui.kv("Collection", f"{s['colour']}{self.name()}"),
                            ui.kv("In stores", f"until {last:%a} {last.day} {last:%b}"),
                            ui.kv("Days left", str(max(0, left)))])]
        form = ActionForm(title=ui.title("Seasonal Fashion", "money"), content=ui.page(lines))
        for oid in self.outfits():
            o = C.OUTFITS[oid]
            form.add_button(ui.button(o["name"], o["about"]), icon=ICON, on_click=lambda p, o=oid: self.outfit(p, o))
        form.add_button(ui.button("Clothing stores", f"{len(stores)} selling the {s['name'].lower()} collection" if stores
                                  else "None yet: open the first one"), icon="textures/ui/gsmp_mi_store", on_click=self.store_list)
        form.add_button(ui.button("Stock my store", "Buy pieces at wholesale for a business you run"),
                        icon="textures/ui/gsmp_mi_business", on_click=self.stock_start)
        ui.close(form)
        player.send_form(form)

    def outfit(self, player, oid):
        if not self.in_season(oid):
            return self.menu(player)
        o = C.OUTFITS[oid]
        prices = {sl: outlet_price(sl) for sl in C.SLOTS}
        lines = [ui.intro(o["about"]),
                 "\n".join(ui.kv(C.SLOT_NAMES[sl], o["pieces"][sl]["name"], 8) for sl in C.SLOTS),
                 "§7Clothing stores set their own prices, usually below the Galaxy Fashion outlet. "
                 f"You have {money.fmt(self.eco.get(player.xuid))}."]
        form = ActionForm(title=ui.title(o["name"], "money"), content=ui.page(lines))
        for sl in C.SLOTS:
            form.add_button(ui.button(f"{o['pieces'][sl]['name']} · {money.fmt(prices[sl])}", f"{C.SLOT_NAMES[sl]} at the Galaxy Fashion outlet"),
                            icon=SLOT_ICON[sl], on_click=lambda p, sl=sl: self.outlet_buy(p, oid, [sl]))
        form.add_button(ui.button(f"Whole outfit · {money.fmt(outfit_price(prices))}", "All four pieces at the outlet"),
                        icon="textures/ui/gsmp_mi_gift", on_click=lambda p: self.outlet_buy(p, oid, list(C.SLOTS)))
        form.add_button(ui.button("Clothing stores", "Find a store selling it"), icon="textures/ui/gsmp_mi_store", on_click=self.store_list)
        ui.back(form, self.menu)
        player.send_form(form)

    def store_list(self, player):
        stores = sorted(self.stores().values(), key=lambda r: -int(r.get("pieces") or 0))
        sid = self.season()[0]
        lines = [ui.intro(f"Businesses that stocked the {C.SEASONS[sid]['name'].lower()} collection this season. "
                          "Visit their shop or ask the owner; prices are theirs.")]
        if stores:
            lines.append("\n".join(f"§f§l{r['name']}§r §7({r.get('ticker') or '-'}) · {r.get('owner') or '?'} · {r.get('pieces', 0)} pieces"
                                   for r in stores[:30]))
        else:
            lines.append("§7No clothing stores yet this season. Run a business? Tap Stock my store to be the first.")
        form = ActionForm(title=ui.title("Clothing stores", "money"), content=ui.page(lines))
        form.add_button(ui.button("Stock my store", "Buy pieces at wholesale"), icon="textures/ui/gsmp_mi_business", on_click=self.stock_start)
        ui.back(form, self.menu)
        player.send_form(form)

    # ---------- the outlet ----------
    def outlet_buy(self, player, oid, slots):
        if not self.in_season(oid):
            ui.say(player, "bad", "That collection has left the shelves.")
            return self.menu(player)
        o = C.OUTFITS[oid]
        cost = sum(outlet_price(sl) for sl in slots)
        if not self.eco.charge(player, cost):
            ui.say(player, "bad", f"You need {money.fmt(cost)} for that.")
            return self.outfit(player, oid)
        if not self.hand_over(player, [(C.item_id(oid, sl), 1) for sl in slots]):
            self.eco.credit(player, cost)
            return ui.say(player, "bad", "Sorry, that didn't work. Your money is back.")
        what = o["name"] + " outfit" if len(slots) == 4 else o["pieces"][slots[0]]["name"]
        ui.say(player, "good", f"Bought the {what} for {money.fmt(cost)}. Wear it in your armor slots.")
        self.outfit(player, oid)

    def hand_over(self, player, items):
        stacks = []
        try:
            for item, n in items:
                stacks += money.make_stacks(item, n)
        except Exception as e:
            self.plugin.logger.warning(f"Fashion: couldn't make {items}: {e}")
            return False
        money.give(player, stacks)
        return True

    # ---------- stocking a clothing store ----------
    def stock_start(self, player):
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return ui.say(player, "bad", "Business isn't available right now.")
        from endstone_galaxylink.registers import register_companies

        def got(p, data):
            if biz.failed(p, data):
                return
            self.pick_company(p, register_companies(data, p.is_op))
        biz.ask(player, "GET", "/api/stocks", None, got)

    def pick_company(self, player, companies):
        if not companies:
            form = ActionForm(title=ui.title("Stock my store", "money"), content=ui.page([
                ui.intro("Only a business's Founder or Co-Founder can order stock."),
                "§7Start a shop in /business, then come back to fill its racks."]))
            form.add_button(ui.button("Open Business", "Start a shop"), icon="textures/ui/gsmp_mi_business",
                            on_click=lambda p: self.plugin.business.open(p))
            ui.back(form, self.menu)
            return player.send_form(form)
        if len(companies) == 1:
            return self.stock_menu(player, companies[0])
        form = ActionForm(title=ui.title("Which store?", "money"), content=ui.intro("Pick the business you're stocking."))
        for c in companies[:30]:
            form.add_button(ui.button(f"{c['name']} ({c['ticker']})", "Kind: shop" if c.get("kind") == "shop" else "Kind: company"),
                            icon="textures/ui/gsmp_mi_coins", on_click=lambda p, c=c: self.stock_menu(p, c))
        ui.back(form, self.menu)
        player.send_form(form)

    def stock_menu(self, player, company):
        lines = [ui.intro(f"Wholesale prices for {company['name']}. Sell them at any price in your shop chests, at a Cash "
                          "Register or by trade. The outlet charges twice these prices."),
                 "\n".join(ui.kv(C.SLOT_NAMES[sl], money.fmt(C.WHOLESALE[sl]), 8) for sl in C.SLOTS),
                 f"§7You have {money.fmt(self.eco.get(player.xuid))}."]
        form = ActionForm(title=ui.title("Stock my store", "money"), content=ui.page(lines))
        for oid in self.outfits():
            o = C.OUTFITS[oid]
            form.add_button(ui.button(o["name"], f"Outfit {money.fmt(outfit_price(C.WHOLESALE))} wholesale"), icon=ICON,
                            on_click=lambda p, o=oid: self.order_form(p, company, o))
        ui.back(form, self.menu)
        player.send_form(form)

    def order_form(self, player, company, oid):
        o = C.OUTFITS[oid]
        choices = [f"Whole outfits ({money.fmt(outfit_price(C.WHOLESALE))} each)"] + \
                  [f"{o['pieces'][sl]['name']} ({money.fmt(C.WHOLESALE[sl])} each)" for sl in C.SLOTS]

        def submit(p, data):
            try:
                import json
                v = json.loads(data) if isinstance(data, str) else data
                pick = int(v[0] or 0)
                n = int(str(v[1] or "").strip())
            except Exception:
                return ui.say(p, "bad", "Type how many as a number.")
            if not 1 <= n <= MAX_ORDER:
                return ui.say(p, "bad", f"Order 1 to {MAX_ORDER} at a time.")
            slots = list(C.SLOTS) if pick == 0 else [C.SLOTS[pick - 1]]
            self.place_order(p, company, oid, slots, n)
        player.send_form(ModalForm(title=ui.title(f"Order {o['name']}", "money"), controls=[
            Dropdown("What", choices, 0),
            TextInput("How many", f"1 to {MAX_ORDER}", "4"),
        ], submit_button="Order", on_submit=submit))

    def place_order(self, player, company, oid, slots, n):
        if not self.in_season(oid):
            ui.say(player, "bad", "That collection has left the shelves.")
            return self.menu(player)
        cost = sum(C.WHOLESALE[sl] for sl in slots) * n
        if not self.eco.charge(player, cost):
            ui.say(player, "bad", f"That order costs {money.fmt(cost)}. You have {money.fmt(self.eco.get(player.xuid))}.")
            return self.stock_menu(player, company)
        if not self.hand_over(player, [(C.item_id(oid, sl), n) for sl in slots]):
            self.eco.credit(player, cost)
            return ui.say(player, "bad", "Sorry, that didn't work. Your money is back.")
        self.note_store(company, player.name, n * len(slots))
        ui.say(player, "good", f"{company['name']} stocked {n * len(slots)} {C.OUTFITS[oid]['name']} pieces for {money.fmt(cost)}. "
                               "Put them in a shop chest to sell them.")
        self.stock_menu(player, company)
