"""Galaxy Business industry in game (2.145): /business > a company > Goods, Locations, Licenses; Find a job.

Everything is decided by the website (src/routes/industry.js), through the same routes the Galaxy Business app uses
(POST /api/plugin/biz, see business.py). Only real items need the game:

  Warehouse    Put items in: the plugin takes them from the inventory, then tells the website (POST /api/plugin/goods,
               with the plugin secret). If the website says no, the items are given back. Take items out: the website
               takes them off the stock first, then the plugin gives them (only as many as fit in the inventory).
  Factories    turn warehouse raw materials into goods; orders finish by themselves on the website.
  Wholesale    sell warehouse goods to other companies, or buy theirs (bank account to bank account).
  Licenses     apply, renew, see what the government decided. Permits: apply for one here, with where you stand.
  Locations    branches (open one where you stand), franchise applications, and opening a franchise of another brand.
  Find a job   every open job on the server; applying fills in the job's short form.
"""
import json
import threading
import uuid

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui
from endstone_galaxylink.groceries import DRINKS, INGREDIENTS
from endstone_galaxylink.restaurants import DISHES
from endstone_galaxylink.safety import alive

from endstone_galaxylink.petcare import SUPPLIES as PET_SUPPLIES
GROCERIES = set(INGREDIENTS) | set(DRINKS) | set(DISHES) | set(PET_SUPPLIES)   # GalaxySMP items a warehouse takes (industry-math.js GROCERIES, PET_SUPPLIES)
MAX_MOVE = 36 * 64           # items moved in one go (the website's limit too)
STATUS = {"pending": "§6waiting§r", "active": "§aactive§r", "lapsed": "§cran out§r", "denied": "§cdenied§r", "revoked": "§crevoked§r",
          "expired": "§cexpired§r", "approved": "§aapproved§r", "ended": "§7ended§r", "cancelled": "§7withdrawn§r"}


def pretty(item):
    return money.pretty_id(item)


def mins_left(iso_end):
    try:
        import datetime
        end = datetime.datetime.fromisoformat(str(iso_end).replace("Z", "+00:00"))
        s = max(0, int((end - datetime.datetime.now(datetime.timezone.utc)).total_seconds()))
    except Exception:
        return "soon"
    return f"{s}s" if s < 60 else f"{-(-s // 60)} min" if s < 3600 else f"{s // 3600} h {(s % 3600) // 60} min"


def number(text, low, high):
    try:
        n = int(str(text).strip().replace(",", ""))
    except (TypeError, ValueError):
        return None
    return n if low <= n <= high else None


def inventory_counts(player):
    """{item id: count} of plain vanilla items and GalaxySMP food in the inventory (named, enchanted or damaged items are left out)."""
    out = {}
    inv = player.inventory
    for i in range(36):
        s = inv.get_item(i)
        if s is None or money.is_special(s):
            continue
        item = money.item_id(s)
        if not str(item).startswith("minecraft:") and item not in GROCERIES:
            continue
        out[item] = out.get(item, 0) + s.amount
    return out


def room_for(player, item):
    """How many of an item fit in the inventory right now (empty slots and part-full stacks of it)."""
    try:
        from endstone.inventory import ItemStack
        size = max(1, ItemStack(item, 1).max_stack_size)
    except Exception:
        size = 64
    inv = player.inventory
    room = 0
    for i in range(36):
        s = inv.get_item(i)
        if s is None:
            room += size
        elif money.item_id(s) == item and not money.is_special(s):
            room += max(0, size - s.amount)
    return room


class Industry:
    def __init__(self, plugin):
        self.plugin = plugin

    @property
    def biz(self):
        return self.plugin.business

    # ---------- the website ----------
    def secret_call(self, player, body, done):
        """POST /api/plugin/goods on a background thread; done(p or None, answer) on the main thread."""
        uid = player.unique_id

        def work():
            try:
                status, answer = self.plugin._request("/api/plugin/goods", dict(body, uuid=str(uid)))
                if status != 200 and not answer.get("error"):
                    answer = {"ok": False, "error": "The website didn't answer. Try again in a moment."}
            except Exception:
                answer = {"ok": False, "error": "The website didn't answer. Try again in a moment."}
            self.plugin.server.scheduler.run_task(self.plugin, lambda: done(alive(self.plugin, uid), answer))
        threading.Thread(target=work, daemon=True).start()

    def load(self, player, cid, then):
        def got(p, d):
            if not self.biz.failed(p, d):
                then(p, d)
        self.biz.ask(player, "GET", f"/api/industry/{cid}", None, got)

    def act(self, player, path, data, then):
        self.biz.act(player, path, data, then)

    # ======================= Goods =======================
    def goods(self, player, c):
        cid = int(c["id"])

        def show(p, d):
            lead = bool(d.get("lead"))
            stock = d.get("stock") or []
            facs = d.get("factories") or []
            busy = sum(len(f.get("orders") or []) for f in facs)
            lines = [ui.intro("Your company's warehouse, factories and wholesale. Factories turn raw materials into goods; sell them to shops "
                              "or take them out to stock your own.")]
            rows = [ui.kv("Warehouse", f"{sum(s['count'] for s in stock):,} items ({len(stock)} kinds)"),
                    ui.kv("Factories", f"{len(facs)}" + (f" · {busy} order{'s' if busy != 1 else ''} running" if busy else ""))]
            if d.get("workers"):
                rows.append(ui.kv("Factory workers", f"{d['workers']} (+{round(d.get('boost', 0) * 100)}% speed)"))
            lines.append("\n".join(rows))
            if stock:
                lines.append(ui.section("In the warehouse") + "\n" + "\n".join(f"§f{s['name']}§r §7x{s['count']:,}" for s in stock[:12])
                             + (f"\n§7...and {len(stock) - 12} more" if len(stock) > 12 else ""))
            form = ActionForm(title=ui.app_title("biz", f"{c['name']}: Goods", "money"), content=ui.page(lines))
            form.add_button(ui.button("Put items in", "From your inventory"), icon="textures/ui/gsmp_mi_add", on_click=lambda p2: self.put_in(p2, c))
            if lead and stock:
                form.add_button(ui.button("Take items out", "Into your inventory"), icon="textures/ui/gsmp_mi_items", on_click=lambda p2: self.take_out(p2, c, stock))
            form.add_button(ui.button("Factories", f"{len(facs)} · make goods from raw materials"), icon="textures/ui/gsmp_mi_build", on_click=lambda p2: self.factories(p2, c, d))
            if lead:
                listings = [x for x in d.get("listings") or [] if x.get("open")]
                form.add_button(ui.button("Sell wholesale", f"{len(listings)} listing{'s' if len(listings) != 1 else ''} · sell to shops"), icon="textures/ui/gsmp_mi_store",
                                on_click=lambda p2: self.my_listings(p2, c, d))
                form.add_button(ui.button("Buy wholesale", "Goods other companies sell in bulk"), icon="textures/ui/gsmp_mi_search", on_click=lambda p2: self.market(p2, c))
            ui.back(form, lambda p2: self.biz.company(p2, cid))
            p.send_form(form)
        self.load(player, cid, show)

    def put_in(self, player, c):
        cid = int(c["id"])
        have = sorted(inventory_counts(player).items(), key=lambda kv: pretty(kv[0]))
        form = ActionForm(title=ui.app_title("biz", "Put items in", "money"), content=ui.intro(
            "Tap an item to move it into the warehouse. Named, enchanted or damaged items stay with you." if have else "You have nothing to put in."))
        for item, n in have[:60]:
            form.add_button(ui.button(pretty(item), f"You have {n:,}"), on_click=lambda p, item=item: self.put_in_amount(p, c, item))
        ui.back(form, lambda p: self.goods(p, c))
        player.send_form(form)

    def put_in_amount(self, player, c, item):
        have = min(MAX_MOVE, inventory_counts(player).get(item, 0))
        if have < 1:
            return ui.say(player, "warn", "You don't have any of those now.")

        def submit(p, data):
            try:
                n = number(json.loads(data)[0], 1, MAX_MOVE)
            except (ValueError, IndexError):
                return
            if n is None:
                return ui.say(p, "bad", f"Type a number from 1 to {have:,}.")
            self.deposit(p, c, item, n)
        player.send_form(ModalForm(title=ui.app_title("biz", f"Put in {pretty(item)}", "money"),
                                   controls=[TextInput(f"How many? (you have {have:,})", str(have), str(have))],
                                   submit_button="Put in", on_submit=submit, on_close=lambda p: self.put_in(p, c)))

    def deposit(self, player, c, item, n):
        took = self.plugin.shop.remove(player, item, min(n, inventory_counts(player).get(item, 0)))
        if took < 1:
            return ui.say(player, "warn", "You don't have any of those now.")
        ref = uuid.uuid4().hex
        xuid, name = str(player.xuid), player.name

        def done(p, a):
            if a.get("ok"):
                if p is not None:
                    ui.say(p, "good", a.get("message") or f"Put {took:,} {pretty(item)} in the warehouse.")
                    self.goods(p, c)
                return
            # the website said no (or didn't answer): the items go back
            if p is not None:
                money.give(p, money.make_stacks(item, took))
                ui.say(p, "bad", (a.get("error") or "That didn't work.") + " Your items are back.")
            else:
                # they left: the items wait for them as a parcel at the Post Office
                try:
                    snaps = [{"id": item, "amount": st.amount, "data": 0} for st in money.make_stacks(item, took)]
                    self.plugin.postoffice.post("parcel", "0", "Warehouse", xuid, name, "Your items", "The warehouse couldn't take these, so here they are back.",
                                                snaps, f"{took}x {pretty(item)}")
                except Exception as e:
                    self.plugin.logger.warning(f"Warehouse: couldn't return {took} {item} to {name} ({xuid}): {e}")
        self.secret_call(player, {"op": "deposit", "company": int(c["id"]), "item": item, "count": took, "ref": ref}, done)

    def take_out(self, player, c, stock):
        form = ActionForm(title=ui.app_title("biz", "Take items out", "money"), content=ui.intro("Tap an item. You get as many as fit in your inventory."))
        for s in stock[:60]:
            form.add_button(ui.button(s["name"], f"{s['count']:,} in the warehouse"), on_click=lambda p, s=s: self.take_out_amount(p, c, s))
        ui.back(form, lambda p: self.goods(p, c))
        player.send_form(form)

    def take_out_amount(self, player, c, s):
        most = min(s["count"], room_for(player, s["item"]), MAX_MOVE)
        if most < 1:
            return ui.say(player, "warn", "Your inventory is full.")

        def submit(p, data):
            try:
                n = number(json.loads(data)[0], 1, most)
            except (ValueError, IndexError):
                return
            if n is None:
                return ui.say(p, "bad", f"Type a number from 1 to {most:,}.")
            n = min(n, room_for(p, s["item"]))
            if n < 1:
                return ui.say(p, "warn", "Your inventory is full.")

            def done(p2, a):
                if p2 is None:
                    return
                if not a.get("ok"):
                    return ui.say(p2, "bad", a.get("error") or "That didn't work.")
                money.give(p2, money.make_stacks(s["item"], n))
                ui.say(p2, "good", a.get("message") or f"Took {n:,} {s['name']} out.")
                self.goods(p2, c)
            self.secret_call(p, {"op": "withdraw", "company": int(c["id"]), "item": s["item"], "count": n, "ref": uuid.uuid4().hex, "groceries": True}, done)
        player.send_form(ModalForm(title=ui.app_title("biz", f"Take out {s['name']}", "money"),
                                   controls=[TextInput(f"How many? (up to {most:,} fit)", str(most), str(most))],
                                   submit_button="Take out", on_submit=submit, on_close=lambda p: self.goods(p, c)))

    # factories
    def factories(self, player, c, d):
        cid = int(c["id"])
        R = d.get("rules") or {}
        ok = not d.get("required") or "factory" in (d.get("held") or [])
        facs = d.get("factories") or []
        lines = [ui.intro("A factory turns raw materials from the warehouse into goods, with a better yield than crafting and no fuel. "
                          "Orders finish by themselves, even when nobody is online.")]
        if not ok:
            lines.append("§cYou need a Factory license first: Licenses, on your company's page.")
        form = ActionForm(title=ui.app_title("biz", "Factories", "money"), content=ui.page(lines))
        for f in facs:
            orders = f.get("orders") or []
            sub = (f"Making {orders[0]['out']:,} {pretty(orders[0]['item'])} · ready in {mins_left(orders[0]['endsAt'])}" if orders and orders[0].get("running")
                   else f"{len(orders)} waiting" if orders else "Idle")
            form.add_button(ui.button(f["name"], sub), icon="textures/ui/gsmp_mi_build", on_click=lambda p, f=f: self.factory(p, c, d, f))
        if ok and d.get("lead") and len(facs) < int(R.get("maxFactories") or 3):
            form.add_button(ui.button("Build a factory", f"{money.fmt(int(R.get('factoryPrice') or 0))} from the company's bank account"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p: self.build(p, c, R))
        form.add_button(ui.button("Recipes", f"{len(d.get('recipes') or [])} things factories make"), icon="textures/ui/gsmp_mi_guide", on_click=lambda p: self.recipes(p, c, d))
        ui.back(form, lambda p: self.goods(p, c))
        player.send_form(form)

    def recipes(self, player, c, d):
        lines = []
        for r in d.get("recipes") or []:
            ins = " + ".join(f"{n} {pretty(i)}" for i, n in r["in"])
            lines.append(f"§f{r['name']}§r §8({r['line']}, {r['secs']}s)§r\n§7{ins} -> {r['out'][1]} {pretty(r['out'][0])}")
        form = ActionForm(title=ui.app_title("biz", "Recipes", "money"), content=ui.page(["\n\n".join(lines)]))
        ui.back(form, lambda p: self.factories(p, c, d))
        player.send_form(form)

    def build(self, player, c, R):
        def submit(p, data):
            try:
                name = str(json.loads(data)[0] or "").strip()[:32]
            except (ValueError, IndexError):
                return
            self.act(p, f"/api/industry/{int(c['id'])}/factories", {"name": name}, lambda p2: self.goods(p2, c))
        player.send_form(ModalForm(title=ui.app_title("biz", "Build a factory", "money"), controls=[
            TextInput(f"Name your factory. It costs {money.fmt(int(R.get('factoryPrice') or 0))} from the company's bank account.", "e.g. Northside Works", f"{c['name']} Factory")],
            submit_button="Build", on_submit=submit))

    def factory(self, player, c, d, f):
        cid = int(c["id"])
        orders = f.get("orders") or []
        lines = [ui.intro(f"{f['made']:,} items made so far.")]
        for o in orders:
            when = f"ready in {mins_left(o['endsAt'])}" if o.get("running") else f"starts in {mins_left(o['startsAt'])}"
            lines.append(f"§f{o['out']:,} {pretty(o['item'])}§r §7({o['batches']} x {o['name']}) · {when} · by {o.get('by', '?')}")
        if not orders:
            lines.append("§7Nothing is being made.")
        form = ActionForm(title=ui.app_title("biz", f["name"], "money"), content=ui.page(lines))
        ok = not d.get("required") or "factory" in (d.get("held") or [])
        if ok and len(orders) < int((d.get("rules") or {}).get("maxQueue") or 5):
            form.add_button(ui.button("Start an order", "Pick what to make"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.order_form(p, c, d, f))
        if d.get("lead"):
            for o in orders:
                form.add_button(ui.button(f"Cancel: {o['out']:,} {pretty(o['item'])}", "The raw materials go back"), icon="textures/ui/gsmp_mi_close",
                                on_click=lambda p, o=o: self.act(p, f"/api/industry/{cid}/orders/{o['id']}/cancel", {}, lambda p2: self.goods(p2, c)))
        ui.back(form, lambda p: self.factories(p, c, d))
        player.send_form(form)

    def order_form(self, player, c, d, f):
        have = {s["item"]: s["count"] for s in d.get("stock") or []}
        recipes = d.get("recipes") or []
        top = int((d.get("rules") or {}).get("maxBatches") or 64)

        def can(r):
            return min([top] + [have.get(i, 0) // n for i, n in r["in"]])
        names = [f"{r['line']}: {r['name']} " + (f"(up to {can(r)})" if can(r) else "(missing materials)") for r in recipes]
        first = next((i for i, r in enumerate(recipes) if can(r) > 0), 0)

        def submit(p, data):
            try:
                v = json.loads(data)
                r = recipes[int(v[0])]
                n = number(v[1], 1, top)
            except (ValueError, IndexError, TypeError):
                return
            if n is None:
                return ui.say(p, "bad", f"Type a number of batches from 1 to {top}.")
            self.act(p, f"/api/industry/{int(c['id'])}/factories/{f['id']}/orders", {"recipe": r["id"], "batches": n}, lambda p2: self.goods(p2, c))
        player.send_form(ModalForm(title=ui.app_title("biz", f"Order at {f['name']}", "money"), controls=[
            Dropdown("What to make (the warehouse needs the raw materials)", names, first),
            TextInput(f"How many batches? (1 to {top})", "8", str(max(1, min(8, can(recipes[first]) if recipes else 1))))],
            submit_button="Start", on_submit=submit))

    # wholesale
    def my_listings(self, player, c, d):
        cid = int(c["id"])
        mine = [x for x in d.get("listings") or [] if x.get("open")]
        lines = [ui.intro("Goods you sell in bulk to other companies. The money goes into your bank account; the goods go into their warehouse.")]
        form = ActionForm(title=ui.app_title("biz", "Sell wholesale", "money"), content=ui.page(lines))
        for x in mine:
            form.add_button(ui.button(f"{x['left']:,} {x['itemName']}", f"{money.exact(x['unit'])} each · {x['sold']:,} sold · tap to close"), icon="textures/ui/gsmp_mi_close",
                            on_click=lambda p, x=x: self.act(p, f"/api/industry/{cid}/wholesale/{x['id']}/close", {}, lambda p2: self.goods(p2, c)))
        for s in (d.get("stock") or [])[:40]:
            form.add_button(ui.button(f"List {s['name']}", f"{s['count']:,} in the warehouse"), icon="textures/ui/gsmp_mi_store", on_click=lambda p, s=s: self.list_form(p, c, s))
        ui.back(form, lambda p: self.goods(p, c))
        player.send_form(form)

    def list_form(self, player, c, s):
        def submit(p, data):
            try:
                v = json.loads(data)
                n = number(v[0], 1, s["count"])
                unit = money.parse(str(v[1]))
                least = number(v[2] or 1, 1, s["count"])
            except (ValueError, IndexError):
                return
            if n is None or unit is None or unit < 1 or least is None:
                return ui.say(p, "bad", "Check the numbers: how many, the price of one (like 2.50) and the smallest order.")
            self.act(p, f"/api/industry/{int(c['id'])}/wholesale", {"item": s["item"], "count": n, "unit": int(unit), "minBuy": least}, lambda p2: self.goods(p2, c))
        player.send_form(ModalForm(title=ui.app_title("biz", f"Sell {s['name']}", "money"), controls=[
            TextInput(f"How many? (you have {s['count']:,})", str(s["count"]), str(s["count"])),
            TextInput("Price for one", "e.g. 2.50", ""),
            TextInput("Smallest order", "1", "1")], submit_button="List", on_submit=submit))

    def market(self, player, c):
        cid = int(c["id"])

        def got(p, d):
            if self.biz.failed(p, d):
                return
            rows = [x for x in d.get("listings") or [] if int(x["seller"]["id"]) != cid]
            form = ActionForm(title=ui.app_title("biz", "Buy wholesale", "money"), content=ui.intro(
                f"Paid from {c['name']}'s bank account; the goods go into its warehouse." if rows else "Nothing is for sale right now."))
            for x in rows[:50]:
                form.add_button(ui.button(f"{x['itemName']} · {money.exact(x['unit'])} each", f"{x['seller']['name']} · {x['left']:,} left" + (f" · at least {x['minBuy']}" if x["minBuy"] > 1 else "")),
                                on_click=lambda p2, x=x: self.buy_form(p2, c, x))
            ui.back(form, lambda p2: self.goods(p2, c))
            p.send_form(form)
        self.biz.ask(player, "GET", "/api/industry/wholesale", None, got)

    def buy_form(self, player, c, x):
        def submit(p, data):
            try:
                n = number(json.loads(data)[0], x["minBuy"], x["left"])
            except (ValueError, IndexError):
                return
            if n is None:
                return ui.say(p, "bad", f"Buy {x['minBuy']:,} to {x['left']:,}.")
            self.act(p, f"/api/industry/{int(c['id'])}/wholesale/buy", {"listing": x["id"], "count": n}, lambda p2: self.goods(p2, c))
        start = min(x["left"], max(x["minBuy"], 64))
        player.send_form(ModalForm(title=ui.app_title("biz", f"Buy {x['itemName']}", "money"), controls=[
            TextInput(f"How many? ({x['minBuy']:,} to {x['left']:,} at {money.exact(x['unit'])} each)", str(start), str(start))],
            submit_button="Buy", on_submit=submit))

    # ======================= Licenses and permits =======================
    def licenses(self, player, c):
        cid = int(c["id"])

        def show(p, d):
            R = d.get("rules") or {}
            kinds = R.get("licenses") or {}
            by = {}
            for l in d.get("licenses") or []:
                if l["kind"] not in by or l["status"] in ("pending", "active", "lapsed"):
                    by[l["kind"]] = l
            lines = [ui.intro("The government (staff) issues business licenses. The fee comes from the company's bank account and is held until "
                              "they decide: if they say no, you get it back.")]
            if d.get("institution"):
                lines.append("§aBanks, card networks and the government hold every license.")
            elif not d.get("required"):
                lines.append("§7Licenses are switched off right now: every business can run without one.")
            rows = []
            for k, L in kinds.items():
                l = by.get(k)
                state = STATUS.get(l["status"], l["status"]) if l else "§7none§r"
                rows.append(ui.kv(L["name"], state + (f" §8until {str(l.get('expiresAt') or '')[:10]}" if l and l["status"] == "active" else "")))
            lines.append("\n".join(rows))
            permits = d.get("permits") or []
            if permits:
                lines.append(ui.section("Permits") + "\n" + "\n".join(f"§f{x['kindName']}: {x['title']}§r §8{x['startsOn']} to {x['endsOn']}§r {STATUS.get(x['status'], x['status'])}" for x in permits[:8]))
            form = ActionForm(title=ui.app_title("biz", f"{c['name']}: Licenses", "money"), content=ui.page(lines))
            if d.get("lead") and not d.get("institution"):
                open_kinds = [(k, L) for k, L in kinds.items() if not by.get(k) or by[k]["status"] in ("denied", "revoked", "expired")]
                if open_kinds:
                    form.add_button(ui.button("Apply for a license", ", ".join(L["name"] for _, L in open_kinds)), icon="textures/ui/gsmp_mi_license",
                                    on_click=lambda p2: self.license_form(p2, c, open_kinds))
                for k, l in by.items():
                    if l["status"] == "pending":
                        form.add_button(ui.button(f"Withdraw: {l['name']}", "The fee comes back"), icon="textures/ui/gsmp_mi_close",
                                        on_click=lambda p2, l=l: self.act(p2, f"/api/industry/{cid}/licenses/withdraw", {"id": l["id"]}, lambda p3: self.licenses(p3, c)))
                    elif l["status"] in ("active", "lapsed"):
                        form.add_button(ui.button(f"Renew: {l['name']}", f"{money.fmt(kinds.get(k, {}).get('fee', 0))} for 30 more days (last 10 days only)"), icon="textures/ui/gsmp_mi_refresh",
                                        on_click=lambda p2, k=k: self.act(p2, f"/api/industry/{cid}/licenses/renew", {"kind": k}, lambda p3: self.licenses(p3, c)))
            if d.get("lead"):
                form.add_button(ui.button("Apply for a permit", "Event, street vendor, advertising"), icon="textures/ui/gsmp_mi_calendar",
                                on_click=lambda p2: self.permit_form(p2, c, R.get("permits") or {}))
                for x in permits:
                    if x["status"] == "pending":
                        form.add_button(ui.button(f"Withdraw permit: {x['title']}", "The fee comes back"), icon="textures/ui/gsmp_mi_close",
                                        on_click=lambda p2, x=x: self.act(p2, f"/api/industry/permits/{x['id']}/withdraw", {}, lambda p3: self.licenses(p3, c)))
            ui.back(form, lambda p2: self.biz.company(p2, cid))
            p.send_form(form)
        self.load(player, cid, show)

    def license_form(self, player, c, kinds):
        def submit(p, data):
            try:
                v = json.loads(data)
                k = kinds[int(v[0])][0]
                note = str(v[1] or "").strip()[:300]
            except (ValueError, IndexError, TypeError):
                return
            self.act(p, f"/api/industry/{int(c['id'])}/licenses", {"kind": k, "note": note}, lambda p2: self.licenses(p2, c))
        player.send_form(ModalForm(title=ui.app_title("biz", "Apply for a license", "money"), controls=[
            Dropdown("License", [f"{L['name']} · {money.fmt(L['fee'])} · {L['blurb']}" for _, L in kinds], 0),
            TextInput("A note for the government (optional)", "e.g. A gas station by the highway at spawn", "")],
            submit_button="Apply", on_submit=submit))

    def permit_form(self, player, c, kinds):
        keys = list(kinds.keys())
        loc = player.location
        here = {"dim": player.dimension.name, "x": int(loc.x), "y": int(loc.y), "z": int(loc.z)}

        def submit(p, data):
            try:
                v = json.loads(data)
                kind = keys[int(v[0])]
                title, details, place = str(v[1] or "").strip()[:60], str(v[2] or "").strip()[:500], str(v[3] or "").strip()[:80]
                start = number(v[4] or 0, 0, 60)
                days = number(v[5] or 1, 1, 30)
                use_here = int(v[6]) == 0
            except (ValueError, IndexError, TypeError):
                return
            if start is None or days is None:
                return ui.say(p, "bad", "Starts in 0 to 60 days, and lasts 1 to 30 days.")
            import datetime
            d0 = datetime.date.today() + datetime.timedelta(days=start)
            d1 = d0 + datetime.timedelta(days=days - 1)
            body = {"company": int(c["id"]), "kind": kind, "title": title, "details": details, "place": place, "startsOn": d0.isoformat(), "endsOn": d1.isoformat()}
            if use_here:
                body["where"] = here
            self.act(p, "/api/industry/permits", body, lambda p2: self.licenses(p2, c))
        player.send_form(ModalForm(title=ui.app_title("biz", "Apply for a permit", "money"), controls=[
            Dropdown("Kind", [f"{kinds[k]['name']} · {money.fmt(kinds[k]['fee'])} · {kinds[k]['blurb']}" for k in keys], 0),
            TextInput("What it's for", "e.g. Grand opening party", ""),
            TextInput("Details (optional)", "What happens, how big", ""),
            TextInput("Where (a name)", "e.g. Town square at spawn", ""),
            TextInput("Starts in how many days? (0 = today)", "0", "0"),
            TextInput("For how many days? (1 to 30)", "1", "1"),
            Dropdown("Place on the permit", [f"Where I stand ({here['x']}, {here['y']}, {here['z']})", "No exact place"], 0)],
            submit_button="Apply", on_submit=submit))

    # ======================= Locations =======================
    def locations(self, player, c):
        cid = int(c["id"])

        def show(p, d):
            lines = []
            brand = d.get("brand")
            if brand:
                lines.append(f"§fA {brand['name']} franchise.§r §7{brand['royalty']}% of what this company earns goes to {brand['name']}.")
            branches = d.get("branches") or []
            lines.append(ui.section("Branches") + "\n" + ("\n".join(f"§f{b['name']}§r §7{b.get('place') or ''}" + (f" · manager {b['manager']}" if b.get("manager") else "")
                                                               for b in branches) if branches else "§7None yet."))
            fr = d.get("franchises") or []
            if fr:
                lines.append(ui.section("Franchises") + "\n" + "\n".join(f"§f{x['name']}§r §7run by {x['owner']}" for x in fr))
            f = d.get("franchising") or {}
            if not brand and f.get("open"):
                lines.append(f"§aSelling franchises:§r {f['royalty']}% royalty, {money.fmt(f['fee'])} to open one.")
            form = ActionForm(title=ui.app_title("biz", f"{c['name']}: Locations", "money"), content=ui.page([ui.intro("Branches you run yourself, and franchises other players run.")] + lines))
            if d.get("lead") and len(branches) < int((d.get("rules") or {}).get("maxBranches") or 10):
                form.add_button(ui.button("Open a branch here", "Where you stand"), icon="textures/ui/gsmp_mi_map", on_click=lambda p2: self.branch_form(p2, c))
            if d.get("lead"):
                for b in branches:
                    form.add_button(ui.button(f"Close branch: {b['name']}"), icon="textures/ui/gsmp_mi_close",
                                    on_click=lambda p2, b=b: self.act(p2, f"/api/industry/{cid}/branches/{b['id']}/close", {}, lambda p3: self.locations(p3, c)))
                for a in d.get("franchiseApps") or []:
                    form.add_button(ui.button(f"§6Franchise request: {a['name']}", f"With {a['company']['name']}" + (f" at {a['place']}" if a.get("place") else "")),
                                    icon="textures/ui/gsmp_mi_mail", on_click=lambda p2, a=a: self.franchise_app(p2, c, a))
            ui.back(form, lambda p2: self.biz.company(p2, cid))
            p.send_form(form)
        self.load(player, cid, show)

    def branch_form(self, player, c):
        loc = player.location
        here = {"dim": player.dimension.name, "x": int(loc.x), "y": int(loc.y), "z": int(loc.z)}

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            self.act(p, f"/api/industry/{int(c['id'])}/branches",
                     {"name": str(v[0] or "").strip()[:40], "place": str(v[1] or "").strip()[:80], "manager": str(v[2] or "").strip()[:32], "where": here},
                     lambda p2: self.locations(p2, c))
        player.send_form(ModalForm(title=ui.app_title("biz", "Open a branch", "money"), controls=[
            TextInput("Branch name", "e.g. Downtown", ""),
            TextInput("Where (a name people know)", "e.g. Next to the bank at spawn", ""),
            TextInput("Manager (a gamertag from your team, optional)", "", "")], submit_button="Open", on_submit=submit))

    def franchise_app(self, player, c, a):
        cid = int(c["id"])
        text = [ui.intro(f"{a['name']} wants to open a {c['name']} franchise with their company {a['company']['name']}.")]
        if a.get("place"):
            text.append(ui.kv("Where", a["place"]))
        if a.get("message"):
            text.append(f"§f\"{a['message']}\"")
        form = ActionForm(title=ui.app_title("biz", "Franchise request", "money"), content=ui.page(text))
        form.add_button(ui.button("§aAccept", "The fee moves to your account"), icon="textures/ui/gsmp_mi_check",
                        on_click=lambda p: self.act(p, f"/api/industry/{cid}/franchise/decide", {"app": a["id"], "accept": True}, lambda p2: self.locations(p2, c)))
        form.add_button(ui.button("§cDecline"), icon="textures/ui/gsmp_mi_close",
                        on_click=lambda p: self.act(p, f"/api/industry/{cid}/franchise/decide", {"app": a["id"], "accept": False}, lambda p2: self.locations(p2, c)))
        ui.back(form, lambda p: self.locations(p, c))
        player.send_form(form)

    def open_franchise(self, player, c):
        """On another company's page: apply to open a franchise of it with a company you founded."""
        cid = int(c["id"])

        def got(p, d):
            if self.biz.failed(p, d):
                return
            f = d.get("franchising")
            if not f:
                return ui.say(p, "info", f"{c['name']} isn't selling franchises right now.")
            mine = f.get("myCompanies") or []
            if not mine:
                return ui.say(p, "info", "Start a company first (you'll be its Founder), then apply with it.")

            def submit(p2, data):
                try:
                    v = json.loads(data)
                    co = mine[int(v[0])]
                except (ValueError, IndexError, TypeError):
                    return
                self.act(p2, f"/api/industry/{cid}/franchise/apply", {"company": co["id"], "place": str(v[1] or "").strip()[:80], "message": str(v[2] or "").strip()[:300]},
                         lambda p3: self.biz.company(p3, cid))
            p.send_form(ModalForm(title=ui.app_title("biz", f"Open a {c['name']} franchise", "money"), controls=[
                Dropdown(f"{money.fmt(f['fee'])} to open, then {f['royalty']}% of what your company earns. With which company?", [f"{x['name']} ({x['ticker']})" for x in mine], 0),
                TextInput("Where will it be?", "e.g. North town", ""),
                TextInput("A message for them (optional)", "", "")], submit_button="Apply", on_submit=submit))
        self.biz.ask(player, "GET", f"/api/industry/{cid}/public", None, got)

    # ======================= Find a job =======================
    def find_job(self, player):
        def got(p, d):
            if self.biz.failed(p, d):
                return
            jobs = d.get("jobs") or []
            form = ActionForm(title=ui.app_title("biz", "Find a job", "money"), content=ui.intro(
                "Open jobs at companies on the server. Tap one to apply." if jobs else "No company is hiring right now. Check back soon."))
            for j in jobs[:50]:
                co = j["company"]
                state = {"pending": "§6You applied§8", "accepted": "§aHired§8", "declined": "§7Not this time§8"}.get(j.get("applied"), "")
                sub = state or ((f"{money.fmt(j['wage'])} per payday" if j.get("wage") else "No wage set") + (f" · {len(j['questions'])}-question form" if j.get("questions") else ""))
                form.add_button(ui.button(f"{j['title']} at {co['name']}", sub), icon="textures/ui/gsmp_mi_business",
                                on_click=lambda p2, j=j: self.apply_form(p2, j["company"]["id"], j, back=self.find_job) if j.get("canApply") else ui.say(p2, "info", "You can't apply for this one."))
            ui.back(form, self.biz.open)
            p.send_form(form)
        self.biz.ask(player, "GET", "/api/industry/openings", None, got)

    def apply_form(self, player, cid, job, back=None):
        qs = list(job.get("questions") or [])

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            answers = [str(x or "").strip()[:200] for x in v[:len(qs)]]
            if any(not a for a in answers):
                return ui.say(p, "bad", "Answer every question on the form.")
            msg = str(v[len(qs)] or "").strip()[:140] if len(v) > len(qs) else ""
            self.act(p, f"/api/stocks/{int(cid)}/jobs/apply", {"id": job["id"], "message": msg, "answers": answers}, back or (lambda p2: self.biz.company(p2, cid)))
        controls = [TextInput(q, "Your answer", "") for q in qs] + [TextInput("A short message for the Founder (optional)", "e.g. I mine every day and have a farm", "")]
        player.send_form(ModalForm(title=ui.app_title("biz", f"Apply: {job['title']}", "money"), controls=controls, submit_button="Apply", on_submit=submit))
