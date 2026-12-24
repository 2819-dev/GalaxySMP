"""Cash Registers (Shop Furniture): the checkout of a player's shop, run by the shop's business and its cashiers.

Setting one up
  Place a Cash Register inside a plot you own (staff: or inside a protected area) and tap it. Pick which of your Galaxy Business companies runs it
  (any company, not only shops; staff can pick any company on the server) or none,
  give it a name, choose who may work it and what cashiers earn per sale.

Who can do what
  Owner (the plot owner who set it up)   everything below, plus settings, the sales history and the report
  Shop jobs                              set by the employee's job title in /business > Team (the Founder and Co-Founders can do
                                         all of them). Checked with the website (cached for a few minutes).
    Cashier    ring up sales (the owner can widen this to the whole team, or turn it off)
    Stocker    restock the shop's chests from their own inventory (the stock belongs to the shop owner)
    Security   ask a player to leave the shop: they're moved just outside the plot
    Delivery   pick up delivery orders here and hand them to the customer, anywhere; they earn the delivery fee
  Customers                              self checkout (if on): buy anything the plot's shop chests sell, all in one place;
                                         pay a bill a cashier rang up for them; order for delivery from /business (if on).

Receipts and history
  Every sale (till, self checkout, delivery) gives the customer a paper receipt and is kept in the register's sales history
  (the last 100).

Ringing up a sale
  The cashier picks a customer standing nearby and either an item from this shop's chests (and how many) or a custom amount
  with a note. The customer gets a bill to pay or decline (it runs out after a minute). When they pay, items come out of the
  shop chest stock and go into their inventory, the money goes to the register's owner, and the cashier gets their cut of the
  sale (the owner's commission setting, paid out of the sale).
"""

import json
import math
import time
import uuid

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput, Toggle

from endstone_galaxylink import money, ui

try:
    import datetime
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/New_York")
except Exception:
    TZ = None

REGISTER = "galaxysmp:cash_register"
BILL_TIME = 60            # seconds a customer has to pay a bill
NEAR = 8                  # blocks: customers the cashier can pick
MAX_CUSTOM = 100_000_000  # $1,000,000
MAX_CUT = 25              # % of a sale a cashier can earn
CHECK_TIME = 300          # seconds a cashier check stays good
RULES = [("cashier", "Employees whose job title has \"Cashier\""), ("team", "Everyone on the company team"), ("owner", "Only me")]
JOBS = ("cashier", "stocker", "security", "delivery")
JOB_NAMES = {"cashier": "Cashier", "stocker": "Stocker", "security": "Security", "delivery": "Delivery"}
HISTORY = 100             # sales kept per register
ORDER_TIME = 24 * 3600    # seconds a delivery order can wait before the customer gets their money back
MAX_ORDERS = 3            # open delivery orders per customer
HAND_OVER = 6             # blocks: how close a courier must be to hand over an order
MAX_FEE = 100_000         # $1,000 delivery fee


def key_of(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def jobs_of(company, rule="cashier"):
    """The shop jobs a player has at a register. company: their entry for the register's company in /api/stocks (or None).
    Founders and Co-Founders do every job; employees do the jobs named in their job title ("Head Cashier", "Stocker").
    rule (who may ring up sales): "team" makes every employee a cashier, "owner" makes nobody but the owner one."""
    if not company:
        return set()
    role = company.get("role")
    if role in ("founder", "cofounder"):
        out = set(JOBS)
    elif role == "employee":
        title = str(company.get("title") or "").lower()
        out = {j for j in JOBS if j in title}
        if rule == "team":
            out.add("cashier")
    else:
        return set()
    if rule == "owner":
        out.discard("cashier")
    return out


def is_cashier(company, rule):
    return "cashier" in jobs_of(company, rule)


def when_text(t):
    try:
        d = datetime.datetime.fromtimestamp(t, TZ) if TZ else datetime.datetime.fromtimestamp(t)
        return d.strftime("%b %d, %I:%M %p").replace(" 0", " ")
    except Exception:
        return ""


def receipt_lines(shop, what, total, by="", fee=0, t=None):
    """The lore of a paper receipt."""
    lines = [f"§7{when_text(t or time.time())}", f"§f{what}", f"§7Total: §f{money.exact(total)}"]
    if fee:
        lines.insert(2, f"§7Delivery: §f{money.exact(fee)}")
    if by:
        lines.append(f"§7Served by {by}")
    lines.append(f"§8{shop}")
    return lines


def outside_spot(plot, x, z):
    """The nearest place just outside a plot's edge (2 blocks out), for Security."""
    x1, x2, z1, z2 = plot["x1"], plot["x2"], plot["z1"], plot["z2"]
    d = {"w": x - x1, "e": x2 - x, "n": z - z1, "s": z2 - z}
    side = min(d, key=d.get)
    if side == "w":
        return x1 - 2, z
    if side == "e":
        return x2 + 3, z
    if side == "n":
        return x, z1 - 2
    return x, z2 + 3


def register_companies(data, op=False):
    """The companies a player can link a register to: any kind (a company or a shop) that they run as Founder or
    Co-Founder. Staff (and ops) can pick any company on the server; theirs come first."""
    if not data.get("ok", True):
        return []
    every = data.get("companies") or []
    mine = [c for c in every if c.get("role") in ("founder", "cofounder")]
    if not (op or (data.get("me") or {}).get("canStaff")):
        return mine
    return mine + sorted((c for c in every if c not in mine), key=lambda c: str(c.get("name") or "").lower())


def may_own(plugin, p, plot):
    """Who can set up a register here: the owner of a player plot, or (in a protected area, which has no owner) staff,
    players on the area's bypass list, and street vendors (a Street vendor permit from Galaxy Business > Licenses, in force
    today and, if the permit names a place, near it)."""
    if plot is None:
        return False
    if plot.get("kind") == "area":
        return bool(p.is_op) or plugin.plots.bypasses(p, plot) or vendor_here(plugin, p)
    return plot.get("owner") == str(p.xuid)


def vendor_here(plugin, p):
    bank = getattr(plugin, "bank", None)
    if bank is None:
        return False
    try:
        loc = p.location
        return bank.vendor_permit(p.xuid, p.dimension.name, int(loc.x), int(loc.z)) is not None
    except Exception:
        return False


def still_valid(r, plot):
    """A register keeps its settings while its plot keeps its owner (protected areas: while the area is there)."""
    if plot is None:
        return False
    if plot.get("kind") == "area":
        return r.get("plot") == plot["id"]
    return plot.get("owner") == r["owner"]


def cut_of(total, pct):
    return total * max(0, min(MAX_CUT, int(pct or 0))) // 100


class Registers:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.regs = self.eco.get_config("cash_registers") or {}   # "dim:x:y:z" -> register
        self.orders = self.eco.get_config("register_orders") or {}   # order id -> delivery order
        self.bills = {}       # customer xuid -> bill
        self.checks = {}      # (xuid, company id) -> (time, their /api/stocks entry)
        self.last_tap = {}

    def save(self):
        self.eco.set_config("cash_registers", self.regs)

    def save_orders(self):
        self.eco.set_config("register_orders", self.orders)

    def _debounce(self, p):
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.7:
            return False
        self.last_tap[str(p.unique_id)] = now
        return True

    # ---------- the game ----------
    def on_interact(self, event):
        """Runs before the plot rules (customers who aren't plot members must reach the register). True when handled."""
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        block = event.block
        if str(block.type) != REGISTER:
            return False
        event.is_cancelled = True
        p = event.player
        if self._debounce(p):
            self.tap(p, block)
        return True

    def on_break(self, event):
        """A broken register forgets its settings. Only its owner (or staff) can break a set-up register."""
        if str(event.block.type) != REGISTER:
            return
        k = key_of(event.block)
        r = self.regs.get(k)
        if r is None:
            return
        p = event.player
        if r["owner"] != str(p.xuid) and not p.is_op:
            event.is_cancelled = True
            p.send_message("§cOnly the owner of this register can remove it.")
            return
        del self.regs[k]
        self.save()

    def tap(self, p, block):
        k = key_of(block)
        plot = self.plugin.plots.at_block(block)
        r = self.regs.get(k)
        if r is not None and not still_valid(r, plot):
            del self.regs[k]      # the plot changed hands (or is gone): the register starts over
            self.save()
            r = None
        if r is None:
            if may_own(self.plugin, p, plot):
                return self.setup(p, k, plot)
            return p.send_message("§7This Cash Register isn't set up. The owner of the plot it's in can tap it to set it up.")
        if r.get("vendor") and not self.vendor_open(r):
            if r["owner"] == str(p.xuid):
                p.send_message("§eYour street vendor permit isn't in force today, so customers can't buy here. Apply for a new one in /business > Licenses.")
                return self.owner_menu(p, k)
            return p.send_message("§7This stall is closed today.")
        if r["owner"] == str(p.xuid):
            return self.owner_menu(p, k)
        if r.get("company"):
            def got(p2, entry):
                r2 = self.regs.get(k)
                jobs = jobs_of(entry, r2.get("rule", "cashier")) if r2 else set()
                return self.staff_menu(p2, k, jobs) if jobs else self.customer_menu(p2, k)
            return self.entry_for(p, r["company"], got)
        self.customer_menu(p, k)

    def vendor_open(self, r):
        bank = getattr(self.plugin, "bank", None)
        if bank is None:
            return True
        return bank.vendor_permit(r["owner"], r.get("dim"), r.get("x"), r.get("z")) is not None

    # ---------- products: the plot's shop chests ----------
    def products(self, r):
        """[(shop chest id, shop chest)] the register can sell: Sell shop chests in the same plot, with stock."""
        sc = getattr(self.plugin, "shopchests", None)
        if sc is None:
            return []
        return [(sid, s) for sid, s in sc.shops.items()
                if s.get("plot") == r["plot"] and s.get("mode") == "sell" and s["stock"] >= s["amount"]]

    def shelves(self, r):
        """Every Sell shop chest in the register's plot, sold out or not (for Stockers)."""
        sc = getattr(self.plugin, "shopchests", None)
        return [(sid, s) for sid, s in (sc.shops.items() if sc else []) if s.get("plot") == r["plot"] and s.get("mode") == "sell"]

    # ---------- setup and settings ----------
    def setup(self, p, k, plot):
        biz = getattr(self.plugin, "business", None)

        def got(p2, data):
            self.settings_form(p2, k, plot, register_companies(data, p2.is_op), new=True)
        if biz is None:
            return self.settings_form(p, k, plot, [], new=True)
        biz.ask(p, "GET", "/api/stocks", None, got)

    def settings_form(self, p, k, plot, companies, new=False):
        r = self.regs.get(k) or {}
        names = ["None: just me"] + [f"{c['name']} ({c['ticker']})" for c in companies]
        current = next((i + 1 for i, c in enumerate(companies) if str(c["id"]) == str(r.get("company"))), 0)
        rule_i = next((i for i, (v, _) in enumerate(RULES) if v == r.get("rule", "cashier")), 0)

        def submit(p2, data):
            try:
                v = json.loads(data)
                ci, name, ri, cut, selfc = int(v[0]), str(v[1]).strip()[:24], int(v[2]), int(float(str(v[3]).strip() or 0)), bool(v[4])
                deliver = bool(v[5]) if len(v) > 5 else False
                fee = money.parse(str(v[6]).strip() or "0") if len(v) > 6 and str(v[6]).strip() not in ("", "0") else 0
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Check the numbers and try again.")
            if not 0 <= cut <= MAX_CUT:
                return ui.say(p2, "bad", f"A cashier's cut is between 0% and {MAX_CUT}%.")
            if fee is None or not 0 <= fee <= MAX_FEE:
                return ui.say(p2, "bad", f"The delivery fee is a number like 5 or 12.50, up to {money.fmt(MAX_FEE)}.")
            dim, x, y, z = k.rsplit(":", 3)
            now_plot = self.plugin.plots.at(dim, int(x), int(y), int(z))
            if not may_own(self.plugin, p2, now_plot):
                return ui.say(p2, "bad", "You can't set up a register here any more.")
            c = companies[ci - 1] if ci > 0 else None
            if deliver and not c:
                deliver = False
                p2.send_message("§7Delivery needs a business (its Delivery employees bring the orders).")
            reg = self.regs.get(k) or {"sales": 0, "total": 0, "by": {}}
            reg.update({"dim": dim, "x": int(x), "y": int(y), "z": int(z), "plot": now_plot["id"], "owner": str(p2.xuid), "owner_name": p2.name,
                        "company": int(c["id"]) if c else None, "company_name": c["name"] if c else None, "ticker": c["ticker"] if c else None,
                        "name": name or "Checkout", "rule": RULES[ri][0] if c else "owner", "cut": cut, "self": selfc,
                        "delivery": deliver, "fee": fee})
            # set up in a public area only because of a street vendor permit: the stall opens on the permit's days
            reg["vendor"] = now_plot.get("kind") == "area" and not p2.is_op and not self.plugin.plots.bypasses(p2, now_plot)
            self.regs[k] = reg
            self.save()
            who = {"cashier": "employees with \"Cashier\" in their job title", "team": "your whole team", "owner": "only you"}[reg["rule"]]
            ui.say(p2, "good", f"{reg['name']} is ready" + (f" for {reg['company_name']}" if c else "") + f". Who can ring up sales: {who}.")
            if c and reg["rule"] == "cashier":
                p2.send_message("§7Hire cashiers in /business > your company > Team, with the job title Cashier.")

        p.send_form(ModalForm(title=ui.app_title("register", "Set up the register" if new else "Register settings", "shop"), controls=[
            Dropdown("Which business runs this checkout?", names, current),
            TextInput("Name (shown to customers)", "Checkout", r.get("name") or "Checkout"),
            Dropdown("Who can ring up sales (needs a business)", [t for _, t in RULES], rule_i),
            TextInput(f"Cashier's cut of each sale they ring up (0-{MAX_CUT}%)", "0", str(r.get("cut", 5))),
            Toggle("Self checkout: customers can buy this shop's items here themselves", bool(r.get("self", True))),
            Toggle("Delivery: customers can order from /business, and your Delivery employees bring it", bool(r.get("delivery", False))),
            TextInput("Delivery fee ($, goes to the courier)", "e.g. 5", f"{int(r.get('fee', 500)) / 100:g}"),
        ], submit_button="Save", on_submit=submit))

    def owner_menu(self, p, k):
        r = self.regs[k]
        lines = [ui.intro(f"{r['name']}" + (f" · {r['company_name']} ({r['ticker']})" if r.get("company") else " · your shop")),
                 "\n".join([ui.kv("Sales", f"{r.get('sales', 0):,}"), ui.kv("Taken", money.exact(int(r.get("total", 0)))),
                            ui.kv("Cashier's cut", f"{r.get('cut', 0)}%"), ui.kv("Items for sale", str(len(self.products(r))))])]
        form = ActionForm(title=ui.app_title("register", "Cash Register", "shop"), content=ui.page(lines))
        form.add_button(ui.button("Ring up a sale", "Bill a customer standing nearby"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.ring_form(p2, k))
        form.add_button(ui.button("Sales history", f"The last {len(r.get('history') or [])} sales, with receipts"), icon="textures/ui/gsmp_mi_library",
                        on_click=lambda p2: self.history(p2, k))
        form.add_button(ui.button("Sales by cashier", "Who sold what"), icon="textures/ui/gsmp_mi_users", on_click=lambda p2: self.report(p2, k))
        self.job_buttons(form, k, set(JOBS) - {"cashier"})
        form.add_button(ui.button("Settings", "Business, name, cashiers and their cut"), icon="textures/ui/gsmp_mi_settings",
                        on_click=lambda p2: self.setup(p2, k, self.plugin.plots.plots.get(r["plot"])))
        ui.close(form)
        p.send_form(form)

    def report(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        rows = sorted((r.get("by") or {}).values(), key=lambda b: -b["total"])
        lines = [ui.intro(f"{r['name']}: every sale rung up here, by cashier.")]
        lines.append("\n".join(ui.kv(b["name"], f"{b['sales']:,} sales · {money.exact(b['total'])} · earned {money.exact(b.get('earned', 0))}") for b in rows[:20])
                     or "§7No sales yet.")
        form = ActionForm(title=ui.app_title("register", "Sales by cashier", "shop"), content=ui.page(lines))
        ui.back(form, lambda p2: self.owner_menu(p2, k))
        p.send_form(form)

    def history(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        rows = r.get("history") or []
        how = {"till": "at the till", "self": "self checkout", "delivery": "delivered"}
        lines = [ui.intro(f"{r['name']}: the last {len(rows)} sales, newest first." if rows else "No sales yet.")]
        for h in rows[:40]:
            by = f" · {h['by']}" if h.get("by") else ""
            lines.append(f"§f{h['what']}§r §7to {h['customer']}§r  §a{money.exact(h['total'])}§r\n§8{when_text(h['t'])} · {how.get(h['kind'], h['kind'])}{by}")
        form = ActionForm(title=ui.app_title("register", "Sales history", "shop"), content=ui.page(lines))
        ui.back(form, lambda p2: self.owner_menu(p2, k))
        p.send_form(form)

    # ---------- every sale: history and the customer's receipt ----------
    def record(self, k, kind, customer, what, total, by="", earned=0, fee=0):
        r = self.regs.get(k)
        if r is None:
            return
        r.setdefault("history", []).insert(0, {"t": int(time.time()), "kind": kind, "customer": customer.name if hasattr(customer, "name") else str(customer),
                                               "what": what, "total": int(total), "by": by, "earned": int(earned), "fee": int(fee)})
        del r["history"][HISTORY:]
        self.save()

    def receipt(self, customer, k, what, total, by="", fee=0):
        """A paper receipt in the customer's inventory."""
        r = self.regs.get(k) or {}
        shop = r.get("company_name") or f"{r.get('owner_name', '?')}'s shop"
        try:
            from endstone.inventory import ItemStack
            stack = ItemStack("minecraft:paper", 1)
            meta = stack.item_meta
            meta.display_name = f"§fReceipt: {r.get('name') or 'Shop'}"
            meta.lore = receipt_lines(f"{r.get('name') or 'Checkout'} · {shop}", what, total, by, fee)
            stack.set_item_meta(meta)
            money.give(customer, stack)
        except Exception:
            pass

    def self_sale(self, k, p, s, n, cost):
        """Self checkout at a register: shop chest sales started here get a receipt and go in the history."""
        what = f"{n}x {s.get('name') or money.pretty_id(s['item'])}"
        r = self.regs.get(k)
        if r is None:
            return
        r["sales"] = r.get("sales", 0) + 1
        r["total"] = r.get("total", 0) + cost
        self.record(k, "self", p, what, cost)
        self.receipt(p, k, what, cost)

    # ---------- shop jobs ----------
    def job_buttons(self, form, k, jobs):
        r = self.regs.get(k) or {}
        if "stocker" in jobs:
            form.add_button(ui.button("Restock shelves", "Add stock from your inventory"), icon="textures/ui/gsmp_mi_items",
                            on_click=lambda p2: self.restock_menu(p2, k))
        if "delivery" in jobs and r.get("delivery"):
            self.expire()
            n = sum(1 for o in self.orders.values() if o["company"] == r.get("company") and o["status"] == "waiting")
            form.add_button(ui.button("Deliveries", f"{n} order{'s' if n != 1 else ''} to pick up" if n else "No orders waiting"),
                            icon="textures/ui/gsmp_mi_send", on_click=lambda p2: self.deliveries(p2, k))
        if "security" in jobs:
            form.add_button(ui.button("Security", "Ask someone to leave the shop"), icon="textures/ui/gsmp_mi_shield",
                            on_click=lambda p2: self.security_menu(p2, k))

    def staff_menu(self, p, k, jobs):
        r = self.regs.get(k)
        if not r:
            return
        names = ", ".join(JOB_NAMES[j] for j in JOBS if j in jobs)
        intro = f"You work at {r['company_name']}: {names}."
        if "cashier" in jobs and r.get("cut"):
            intro += f" You earn {r['cut']}% of every sale you ring up."
        form = ActionForm(title=ui.app_title("register", r["name"], "shop"), content=ui.page([ui.intro(intro)]))
        if "cashier" in jobs:
            form.add_button(ui.button("Ring up a sale", "Bill a customer standing nearby"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.ring_form(p2, k))
        self.job_buttons(form, k, jobs)
        if r.get("self", True):
            form.add_button(ui.button("Shop as a customer", "Buy something yourself"), icon="textures/ui/gsmp_mi_store", on_click=lambda p2: self.customer_menu(p2, k))
        ui.close(form)
        p.send_form(form)

    def back_to(self, p, k):
        r = self.regs.get(k)
        if r and r["owner"] == str(p.xuid):
            return self.owner_menu(p, k)
        self.tap_again(p, k)

    def tap_again(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        if r.get("company"):
            return self.entry_for(p, r["company"], lambda p2, e: self.staff_menu(p2, k, jobs_of(e, r.get("rule", "cashier"))))
        self.customer_menu(p, k)

    # Stocker
    def restock_menu(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        sc = self.plugin.shopchests
        rows = sorted(self.shelves(r), key=lambda x: x[1]["stock"] // max(1, x[1]["amount"]))
        form = ActionForm(title=ui.app_title("register", "Restock shelves", "shop"), content=ui.page([ui.intro(
            "Tap an item to put every one you carry into its shop chest. The stock belongs to the shop owner." if rows else "This shop has no shop chests yet.")]))
        for sid, s in rows[:40]:
            have = self.plugin.shop.count(p, s["item"])
            low = "§cSold out§8" if s["stock"] < s["amount"] else f"{s['stock']:,} in stock"
            form.add_button(ui.button(sc.item_name(s), f"{low} · you have {have:,}"), on_click=lambda p2, sid=sid: self.restock(p2, k, sid))
        ui.back(form, lambda p2: self.back_to(p2, k))
        p.send_form(form)

    def restock(self, p, k, sid):
        sc = self.plugin.shopchests
        s = sc.shops.get(sid)
        if not s:
            return
        before = s["stock"]
        sc.add_stock(p, sid)
        added = s["stock"] - before
        if added and s["owner"] != str(p.xuid):
            self.tell(s["owner"], f"§a{p.name} restocked {added:,} {sc.item_name(s)} in your shop.")
        self.restock_menu(p, k)

    # Security
    def security_menu(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        plot = self.plugin.plots.plots.get(r["plot"])
        if plot is None:
            return
        people = []
        for q in self.plugin.server.online_players:
            if q.unique_id == p.unique_id or q.is_op or str(q.xuid) == r["owner"] or q.dimension.name != plot["dim"]:
                continue
            here = self.plugin.plots.at_player(q)
            if here and here["id"] == plot["id"]:
                people.append(q)
        form = ActionForm(title=ui.app_title("register", "Security", "shop"), content=ui.page([ui.intro(
            "Pick someone to move just outside the shop. Use it for players who are causing trouble." if people else "Nobody else is in the shop right now.")]))
        for q in people[:30]:
            form.add_button(ui.button(q.name, "Ask to leave"), on_click=lambda p2, uid=q.unique_id: self.ask_to_leave(p2, k, uid))
        ui.back(form, lambda p2: self.back_to(p2, k))
        p.send_form(form)

    def ask_to_leave(self, p, k, uid):
        r = self.regs.get(k)
        plot = self.plugin.plots.plots.get(r["plot"]) if r else None
        q = next((x for x in self.plugin.server.online_players if x.unique_id == uid), None)
        if plot is None or q is None:
            return ui.say(p, "warn", "They already left.")
        here = self.plugin.plots.at_player(q)
        if not here or here["id"] != plot["id"]:
            return ui.say(p, "info", f"{q.name} already left the shop.")
        from endstone.level import Location
        l = q.location
        x, z = outside_spot(plot, int(math.floor(l.x)), int(math.floor(l.z)))
        try:
            y = q.dimension.get_highest_block_y_at(x, z) + 1
        except Exception:
            y = int(l.y)
        q.teleport(Location(q.dimension, x + 0.5, y, z + 0.5, l.pitch, l.yaw))
        shop = r.get("company_name") or f"{r['owner_name']}'s shop"
        ui.say(q, "warn", f"Security at {shop} asked you to leave.")
        ui.say(p, "good", f"{q.name} was moved outside the shop.")
        if r["owner"] != str(p.xuid):
            self.tell(r["owner"], f"§7{p.name} (Security) moved {q.name} out of your shop.")

    # Delivery: customers order from /business, couriers pick up at a register and hand over anywhere
    def expire(self):
        """Orders nobody delivered in time: the customer gets everything back, the items go back on the shelf."""
        now = time.time()
        old = [oid for oid, o in self.orders.items() if now - o["t"] > ORDER_TIME]
        for oid in old:
            self.refund(self.orders.pop(oid), "Nobody delivered your order in time")
        if old:
            self.save_orders()

    def refund(self, o, why):
        self.eco.add(o["customer"], o["customer_name"], o["total"] + o["fee"])
        sc = getattr(self.plugin, "shopchests", None)
        s = sc.shops.get(o["sid"]) if sc else None
        if s is not None and s["item"] == o["item"]:
            s["stock"] += o["n"]
            sc.save(o["sid"])
        elif sc is not None:
            sc.give_back(o["seller"], o["item"], o["n"])
        self.tell(o["customer"], f"§e{why}: {o['label']}. You got {money.exact(o['total'] + o['fee'])} back.")
        if o.get("courier"):
            self.tell(o["courier"], f"§7The delivery of {o['label']} to {o['customer_name']} was cancelled.")

    def delivery_goods(self, cid):
        """[(register key, shop chest id, shop chest)] a company sells for delivery."""
        out, seen = [], set()
        for k, r in self.regs.items():
            if str(r.get("company")) != str(cid) or not r.get("delivery"):
                continue
            for sid, s in self.products(r):
                if sid not in seen:
                    seen.add(sid)
                    out.append((k, sid, s))
        return out

    def order_menu(self, p, cid, back=None):
        self.expire()
        goods = self.delivery_goods(cid)
        name = next((r.get("company_name") for r in self.regs.values() if str(r.get("company")) == str(cid)), "this business")
        form = ActionForm(title=ui.app_title("register", "Order for delivery", "shop"), content=ui.page([ui.intro(
            f"Pick something from {name}. You pay now; a courier brings it to you. If nobody delivers it within 24 hours, you get your money back."
            if goods else "Nothing is for sale for delivery right now."), ui.kv("Your balance", self.eco.balance_text(p))]))
        sc = self.plugin.shopchests
        for k, sid, s in goods[:40]:
            fee = int(self.regs[k].get("fee", 0))
            form.add_button(ui.button(sc.item_name(s), f"{s['amount']} for {money.exact(s['price'])}" + (f" + {money.exact(fee)} delivery" if fee else "")),
                            on_click=lambda p2, k=k, sid=sid: self.order_form(p2, k, sid))
        if back:
            ui.back(form, back)
        else:
            ui.close(form)
        p.send_form(form)

    def order_form(self, p, k, sid):
        r = self.regs.get(k)
        s = self.plugin.shopchests.shops.get(sid)
        if not r or not s:
            return

        def submit(p2, data):
            try:
                times = max(1, min(64, int(float(json.loads(data)[0]))))
            except (ValueError, IndexError, TypeError):
                return
            self.place_order(p2, k, sid, times)
        p.send_form(ModalForm(title=ui.app_title("register", "Order for delivery", "shop"), controls=[
            TextInput(f"How many? ({s['amount']} {self.plugin.shopchests.item_name(s)} for {money.exact(s['price'])} each time)", "1", "1")],
            submit_button="Order", on_submit=submit))

    def place_order(self, p, k, sid, times):
        r = self.regs.get(k)
        sc = self.plugin.shopchests
        s = sc.shops.get(sid)
        if not r or not s or not r.get("delivery"):
            return ui.say(p, "bad", "That shop doesn't deliver any more.")
        if sum(1 for o in self.orders.values() if o["customer"] == str(p.xuid)) >= MAX_ORDERS:
            return ui.say(p, "warn", f"You can have {MAX_ORDERS} delivery orders at a time. Wait for one to arrive first.")
        n = times * s["amount"]
        if s["stock"] < n:
            return ui.say(p, "bad", f"Only {s['stock'] // s['amount']} left. Order fewer.")
        total, fee = times * s["price"], int(r.get("fee", 0))
        if not self.eco.charge(p, total + fee):
            return ui.say(p, "bad", f"You need {money.exact(total + fee)} for that.")
        s["stock"] -= n
        sc.save(sid)
        oid = uuid.uuid4().hex[:12]
        label = f"{n}x {sc.item_name(s)}"
        self.orders[oid] = {"id": oid, "reg": k, "company": r["company"], "shop": r.get("company_name") or r["name"], "customer": str(p.xuid),
                            "customer_name": p.name, "sid": sid, "item": s["item"], "n": n, "label": label, "seller": s["owner"],
                            "seller_name": s["owner_name"], "total": total, "fee": fee, "status": "waiting", "courier": None,
                            "courier_name": None, "t": time.time()}
        self.save_orders()
        ui.say(p, "good", f"Ordered {label} for {money.exact(total + fee)}. A courier from {self.orders[oid]['shop']} will bring it to you.")
        self.tell(r["owner"], f"§aNew delivery order: {label} for {p.name}. §7Delivery employees pick it up at {r['name']}.")

    def deliveries(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        self.expire()
        waiting = [o for o in self.orders.values() if o["company"] == r["company"] and o["status"] == "waiting"]
        mine = [o for o in self.orders.values() if o.get("courier") == str(p.xuid) and o["status"] == "out"]
        fee = lambda o: f" · you earn {money.exact(o['fee'])}" if o["fee"] else ""
        form = ActionForm(title=ui.app_title("register", "Deliveries", "shop"), content=ui.page([ui.intro(
            "Pick up an order, then find the customer and hand it over (be within 6 blocks of them)." if waiting or mine else "No orders right now.")]))
        for o in sorted(mine, key=lambda o: o["t"]):
            form.add_button(ui.button(f"Hand over: {o['label']}", f"To {o['customer_name']}{fee(o)}"), icon="textures/ui/gsmp_mi_send",
                            on_click=lambda p2, oid=o["id"]: self.hand_over(p2, oid))
        for o in sorted(waiting, key=lambda o: o["t"])[:30]:
            form.add_button(ui.button(f"Pick up: {o['label']}", f"For {o['customer_name']}{fee(o)}"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p2, oid=o["id"]: self.pick_up(p2, k, oid))
        ui.back(form, lambda p2: self.back_to(p2, k))
        p.send_form(form)

    def pick_up(self, p, k, oid):
        o = self.orders.get(oid)
        if not o or o["status"] != "waiting":
            return ui.say(p, "warn", "Someone else already picked that one up.")
        o.update(status="out", courier=str(p.xuid), courier_name=p.name)
        self.save_orders()
        ui.say(p, "good", f"Picked up {o['label']} for {o['customer_name']}. Find them, then hand it over from /business or here.")
        self.tell(o["customer"], f"§a{p.name} picked up your order ({o['label']}) and is on the way.")
        self.deliveries(p, k)

    def courier_orders(self, xuid):
        self.expire()
        return [o for o in self.orders.values() if o.get("courier") == str(xuid) and o["status"] == "out"]

    def customer_orders(self, xuid):
        self.expire()
        return [o for o in self.orders.values() if o["customer"] == str(xuid)]

    def my_orders(self, p, back=None):
        """/business: deliveries to hand over (couriers) and your own orders (customers)."""
        carry, mine = self.courier_orders(p.xuid), self.customer_orders(p.xuid)
        form = ActionForm(title=ui.app_title("register", "Deliveries", "shop"), content=ui.page([ui.intro(
            "Orders you're delivering, and orders on their way to you." if carry or mine else "No deliveries right now.")]))
        for o in carry:
            form.add_button(ui.button(f"Hand over: {o['label']}", f"To {o['customer_name']}"), icon="textures/ui/gsmp_mi_send",
                            on_click=lambda p2, oid=o["id"]: self.hand_over(p2, oid))
        for o in mine:
            state = f"{o['courier_name']} is bringing it" if o["status"] == "out" else "Waiting for a courier · tap to cancel"
            form.add_button(ui.button(f"{o['label']} from {o['shop']}", state), icon="textures/ui/gsmp_mi_store",
                            on_click=lambda p2, oid=o["id"]: self.cancel_order(p2, oid))
        if back:
            ui.back(form, back)
        else:
            ui.close(form)
        p.send_form(form)

    def cancel_order(self, p, oid):
        o = self.orders.get(oid)
        if not o or o["customer"] != str(p.xuid):
            return
        if o["status"] != "waiting":
            return ui.say(p, "info", f"{o['courier_name']} already picked it up. If it doesn't arrive within a day, you get your money back.")
        self.orders.pop(oid)
        self.save_orders()
        self.refund(o, "You cancelled your order")

    def hand_over(self, p, oid):
        o = self.orders.get(oid)
        if not o or o.get("courier") != str(p.xuid) or o["status"] != "out":
            return ui.say(p, "warn", "That order isn't yours to deliver any more.")
        q = next((x for x in self.plugin.server.online_players if str(x.xuid) == o["customer"]), None)
        if q is None:
            return ui.say(p, "warn", f"{o['customer_name']} isn't online. Try again when they are.")
        a, b = q.location, p.location
        if q.dimension.name != p.dimension.name or math.dist((a.x, a.y, a.z), (b.x, b.y, b.z)) > HAND_OVER:
            return ui.say(p, "warn", f"Get closer to {o['customer_name']} (within {HAND_OVER} blocks) to hand it over.")
        self.orders.pop(oid)
        self.save_orders()
        dropped = money.give(q, money.make_stacks(o["item"], o["n"]))
        self.eco.add(o["seller"], o["seller_name"], o["total"])
        if o["fee"]:
            self.eco.add(str(p.xuid), p.name, o["fee"])
        sc = getattr(self.plugin, "shopchests", None)
        if sc is not None:
            market = getattr(self.plugin, "market", None)
            if market is not None:
                try:
                    market.record_sale("shop", f"{o['sid']}-{int(time.time())}", o["seller"], o["seller_name"], q.xuid, q.name,
                                       money.pretty_id(o["item"]), o["n"], o["total"])
                except Exception:
                    pass
        r = self.regs.get(o["reg"])
        if r is not None:
            r["sales"] = r.get("sales", 0) + 1
            r["total"] = r.get("total", 0) + o["total"]
            self.record(o["reg"], "delivery", q, o["label"], o["total"], by=p.name, earned=o["fee"], fee=o["fee"])
        self.receipt(q, o["reg"], o["label"], o["total"] + o["fee"], by=p.name, fee=o["fee"])
        ui.say(q, "good", f"{p.name} delivered your order: {o['label']}." + (" Some items dropped at your feet." if dropped else ""))
        ui.say(p, "good", f"Delivered {o['label']} to {q.name}." + (f" You earned {money.exact(o['fee'])}." if o["fee"] else ""))
        if r is not None and r["owner"] != str(p.xuid):
            self.tell(r["owner"], f"§a{p.name} delivered {o['label']} to {q.name}.")

    # ---------- cashiers ----------
    def entry_for(self, p, cid, then):
        """then(p, entry): this player's /api/stocks entry for a company (None if they have no part in it). Cached a few minutes."""
        key = (str(p.xuid), cid)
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

    def check_cashier(self, p, k, then):
        r = self.regs[k]
        self.entry_for(p, r["company"], lambda p2, e: then(p2, is_cashier(e, (self.regs.get(k) or {}).get("rule", "cashier"))))

    def cashier_menu(self, p, k):
        self.staff_menu(p, k, {"cashier"})

    def nearby(self, p):
        out = []
        for q in self.plugin.server.online_players:
            if q.unique_id == p.unique_id or q.dimension.name != p.dimension.name:
                continue
            a, b = q.location, p.location
            if math.dist((a.x, a.y, a.z), (b.x, b.y, b.z)) <= NEAR:
                out.append(q)
        return out

    def ring_form(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        people = self.nearby(p)
        if not people:
            return ui.say(p, "warn", f"Nobody is standing near you. Customers need to be within {NEAR} blocks of you.")
        goods = self.products(r)
        options = [f"{s.get('name') or money.pretty_id(s['item'])}: {s['amount']} for {money.exact(s['price'])}" for _, s in goods] + ["Custom amount (type it below)",
                   "The customer's shopping basket"]
        bk = getattr(self.plugin, "baskets", None)

        def submit(p2, data):
            try:
                v = json.loads(data)
                who, what, qty = int(v[0]), int(v[1]), int(float(str(v[2]).strip() or 1))
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Check the numbers and try again.")
            customer = people[who] if 0 <= who < len(people) else None
            if customer is None:
                return
            if what == len(goods) + 1:
                b_total, b_items, _ = bk.summary(customer.xuid, r["plot"]) if bk else (0, 0, [])
                if not b_items:
                    return ui.say(p2, "warn", f"{customer.name}'s basket is empty.")
                bill = {"kind": "basket", "total": b_total, "label": f"Basket ({b_items} items)"}
            elif what < len(goods):
                sid, s = goods[what]
                qty = max(1, min(qty, 64))
                bill = {"kind": "item", "sid": sid, "times": qty, "total": s["price"] * qty,
                        "label": f"{qty * s['amount']}x {s.get('name') or money.pretty_id(s['item'])}"}
            else:
                cents = money.parse(str(v[3]))
                if cents is None or cents <= 0 or cents > MAX_CUSTOM:
                    return ui.say(p2, "bad", "Type the amount to charge, like 25 or 7.50.")
                bill = {"kind": "custom", "total": cents, "label": str(v[4]).strip()[:40] or "Custom sale"}
            self.send_bill(p2, customer, k, bill)

        p.send_form(ModalForm(title=ui.app_title("register", "Ring up a sale", "shop"), controls=[
            Dropdown("Customer", [q.name for q in people], 0),
            Dropdown("What are they buying?", options, 0),
            TextInput("How many trades (items from this shop)", "1", "1"),
            TextInput("Custom amount ($)", "e.g. 25", ""),
            TextInput("Note for a custom amount", "e.g. Build service", ""),
        ], submit_button="Send bill", on_submit=submit))

    def send_bill(self, cashier, customer, k, bill):
        r = self.regs[k]
        bill.update({"reg": k, "cashier": str(cashier.xuid), "cashier_name": cashier.name, "until": time.time() + BILL_TIME})
        self.bills[str(customer.xuid)] = bill
        ui.say(cashier, "info", f"Sent {customer.name} a bill for {bill['label']}: {money.exact(bill['total'])}.")
        self.show_bill(customer)

    def show_bill(self, customer):
        bill = self.bills.get(str(customer.xuid))
        if not bill:
            return
        r = self.regs.get(bill["reg"])
        if r is None or time.time() > bill["until"]:
            self.bills.pop(str(customer.xuid), None)
            return ui.say(customer, "warn", "That bill ran out. Ask the cashier to ring it up again.")
        shop = r.get("company_name") or f"{r['owner_name']}'s shop"
        lines = [ui.intro(f"{bill['cashier_name']} at {shop} rang up:"),
                 "\n".join([ui.kv(bill["label"], money.exact(bill["total"])), ui.kv("Your balance", self.eco.balance_text(customer))])]
        form = ActionForm(title=ui.app_title("register", f"Pay {money.exact(bill['total'])}?", "shop"), content=ui.page(lines))
        form.add_button(ui.button("Pay", money.exact(bill["total"])), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.pay(p2))
        form.add_button(ui.button("No thanks", "Decline the bill"), icon=ui.CLOSE_ICON, on_click=lambda p2: self.decline(p2))
        customer.send_form(form)

    def decline(self, customer):
        bill = self.bills.pop(str(customer.xuid), None)
        if bill:
            self.tell(bill["cashier"], f"§e{customer.name} declined the bill for {bill['label']}.")

    def pay(self, customer):
        bill = self.bills.pop(str(customer.xuid), None)
        if not bill:
            return
        r = self.regs.get(bill["reg"])
        if r is None or time.time() > bill["until"]:
            return ui.say(customer, "warn", "That bill ran out. Ask the cashier to ring it up again.")
        total = bill["total"]
        sc = getattr(self.plugin, "shopchests", None)
        s = None
        if bill["kind"] == "basket":
            return self.pay_basket_bill(customer, bill, r)
        if bill["kind"] == "item":
            s = sc.shops.get(bill["sid"]) if sc else None
            if s is None or s["stock"] < bill["times"] * s["amount"]:
                self.tell(bill["cashier"], f"§c{customer.name} couldn't pay: that item ran out.")
                return ui.say(customer, "bad", "That item just ran out. Nothing was charged.")
        shop = r.get("company_name") or f"{r['owner_name']}'s shop"
        bank = getattr(self.plugin, "bank", None)
        if r.get("company") and (s["owner"] if s is not None else r["owner"]) == r["owner"] and bank is not None and not bank.banked(r["company"]):
            self.tell(bill["cashier"], f"§c{shop} has no bank account, so it can't take payments. The owner opens one in #Bank > Business.")
            return ui.say(customer, "bad", "This business can't take payments yet (it has no bank account). Nothing was charged.")
        if not self.eco.charge(customer, total, f"{shop}: {bill['label']}"):
            self.tell(bill["cashier"], f"§c{customer.name} doesn't have {money.exact(total)}.")
            return ui.say(customer, "bad", f"You need {money.exact(total)} for that.")
        if s is not None:
            n = bill["times"] * s["amount"]
            s["stock"] -= n
            sc.save(bill["sid"])
            seller, seller_name = s["owner"], s["owner_name"]
            sc._sale(s, bill["sid"], customer.xuid, customer.name, n, total)
            dropped = money.give(customer, money.make_stacks(s["item"], n))
        else:
            seller, seller_name, dropped = r["owner"], r["owner_name"], False
        earned = cut_of(total, r.get("cut")) if bill["cashier"] != seller else 0
        bank = getattr(self.plugin, "bank", None)
        if r.get("company") and seller == r["owner"] and bank is not None:
            # a register linked to a company: the sale goes into the company's bank account (the cashier's cut first)
            if earned:
                self.eco.add(bill["cashier"], bill["cashier_name"], earned)
            bank.company_sale(r["company"], total - earned, f"{bill['label']} at {r['name']}", seller, seller_name)
        else:
            self.eco.add(seller, seller_name, total)
            if earned and self.eco.take(seller, earned):
                self.eco.add(bill["cashier"], bill["cashier_name"], earned)
            else:
                earned = 0
        r["sales"] = r.get("sales", 0) + 1
        r["total"] = r.get("total", 0) + total
        b = r.setdefault("by", {}).setdefault(bill["cashier"], {"name": bill["cashier_name"], "sales": 0, "total": 0, "earned": 0})
        b.update(name=bill["cashier_name"], sales=b["sales"] + 1, total=b["total"] + total, earned=b.get("earned", 0) + earned)
        self.record(bill["reg"], "till", customer, bill["label"], total, by=bill["cashier_name"], earned=earned)
        self.receipt(customer, bill["reg"], bill["label"], total, by=bill["cashier_name"])
        ui.say(customer, "good", f"Paid {money.exact(total)} for {bill['label']}." + (" Some items dropped at your feet." if dropped else ""))
        try:
            from endstone_galaxylink import fx
            fx.purchase(self.plugin, customer)
        except Exception:
            pass
        self.tell(bill["cashier"], f"§a{customer.name} paid {money.exact(total)} for {bill['label']}." + (f" §7You earned {money.exact(earned)}." if earned else ""))
        if r["owner"] != bill["cashier"]:
            self.tell(r["owner"], f"§a{bill['cashier_name']} sold {bill['label']} to {customer.name} for {money.exact(total)} at {r['name']}.")

    def company_for(self, plot_id, owner):
        """The company a plot's sales belong to: a register in that plot, set up by the same owner, linked to a company."""
        for r in self.regs.values():
            if r.get("plot") == plot_id and r.get("company") and r.get("owner") == str(owner):
                return r["company"]
        return None

    def pay_basket_bill(self, customer, bill, r):
        """A cashier rang up the customer's basket: each shop chest owner is paid; the cashier's cut comes from the register owner."""
        bk = getattr(self.plugin, "baskets", None)
        done = bk.settle(customer, r["plot"], expect=bill["total"]) if bk else None
        if not done:
            return self.tell(bill["cashier"], f"§c{customer.name} couldn't pay for their basket.")
        total, label = done
        earned = 0
        if bill["cashier"] != r["owner"]:
            earned = cut_of(total, r.get("cut"))
            if earned and self.eco.take(r["owner"], earned):
                self.eco.add(bill["cashier"], bill["cashier_name"], earned)
            else:
                earned = 0
        r["sales"] = r.get("sales", 0) + 1
        r["total"] = r.get("total", 0) + total
        b = r.setdefault("by", {}).setdefault(bill["cashier"], {"name": bill["cashier_name"], "sales": 0, "total": 0, "earned": 0})
        b.update(name=bill["cashier_name"], sales=b["sales"] + 1, total=b["total"] + total, earned=b.get("earned", 0) + earned)
        self.record(bill["reg"], "till", customer, label, total, by=bill["cashier_name"], earned=earned)
        self.receipt(customer, bill["reg"], label, total, by=bill["cashier_name"])
        ui.say(customer, "good", f"Paid {money.exact(total)} for your basket: {label}.")
        self.tell(bill["cashier"], f"§a{customer.name} paid {money.exact(total)} for their basket." + (f" §7You earned {money.exact(earned)}." if earned else ""))

    def pay_basket(self, p, k):
        """Self checkout for a shopping basket."""
        r = self.regs.get(k)
        bk = getattr(self.plugin, "baskets", None)
        if not r or not bk:
            return
        done = bk.settle(p, r["plot"])
        if not done:
            return
        total, label = done
        r["sales"] = r.get("sales", 0) + 1
        r["total"] = r.get("total", 0) + total
        self.record(k, "self", p, label, total)
        self.receipt(p, k, label, total)
        ui.say(p, "good", f"Paid {money.exact(total)} for your basket: {label}.")
        try:
            from endstone_galaxylink import fx
            fx.purchase(self.plugin, p)
        except Exception:
            pass

    def tell(self, xuid, text):
        for q in self.plugin.server.online_players:
            if str(q.xuid) == str(xuid):
                q.send_message(text)

    # ---------- customers ----------
    def customer_menu(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        if str(p.xuid) in self.bills:
            return self.show_bill(p)
        shop = r.get("company_name") or f"{r['owner_name']}'s shop"
        goods = self.products(r) if r.get("self", True) else []
        lines = [ui.intro(f"{r['name']} · {shop}"), ui.kv("Your balance", self.eco.balance_text(p))]
        if not r.get("self", True):
            lines.append("§7Ask a cashier to ring you up.")
        elif not goods:
            lines.append("§7Nothing is for sale here right now.")
        bk = getattr(self.plugin, "baskets", None)
        b_total, b_items, _ = bk.summary(p.xuid, r["plot"]) if bk else (0, 0, [])
        if b_items and not r.get("self", True):
            lines.append(f"§7Your basket: {b_items} items, {money.exact(b_total)}. Ask a cashier to ring it up.")
        form = ActionForm(title=ui.app_title("register", shop, "shop"), content=ui.page(lines))
        if b_items and r.get("self", True):
            form.add_button(ui.button("§aPay for your basket", f"{b_items} items · {money.exact(b_total)}"), icon="textures/ui/gsmp_mi_coins",
                            on_click=lambda p2: self.pay_basket(p2, k))
        if b_items:
            form.add_button(ui.button("Your basket", "See or change it"), icon="textures/ui/gsmp_mi_items", on_click=lambda p2: bk.show(p2))
        sc = self.plugin.shopchests
        for sid, s in goods:
            form.add_button(ui.button(s.get("name") or money.pretty_id(s["item"]), f"{s['amount']} for {money.exact(s['price'])} · {s['stock']:,} in stock"),
                            on_click=lambda p2, sid=sid: sc.trade(p2, sid, after=lambda p3, s3, n, cost: self.self_sale(k, p3, s3, n, cost)))
        ui.close(form)
        p.send_form(form)
