"""Cash Registers (Shop Furniture): the checkout of a player's shop, run by the shop's business and its cashiers.

Setting one up
  Place a Cash Register inside a plot you own (staff: or inside a protected area) and tap it. Pick which of your Galaxy Business companies runs it
  (any company, not only shops; staff can pick any company on the server) or none,
  give it a name, choose who may work it and what cashiers earn per sale.

Who can do what
  Owner (the plot owner who set it up)   ring up sales, settings, sales report, reset
  Cashier                                ring up sales. Cashiers are the company's Founder and Co-Founders, plus employees whose job
                                         title has "Cashier" in it (hire them in /business > Team). The owner can widen this to the
                                         whole team. Checked with the website each time (cached for a few minutes).
  Customers                              self checkout (if on): buy anything the plot's shop chests sell, all in one place;
                                         pay a bill a cashier rang up for them.

Ringing up a sale
  The cashier picks a customer standing nearby and either an item from this shop's chests (and how many) or a custom amount
  with a note. The customer gets a bill to pay or decline (it runs out after a minute). When they pay, items come out of the
  shop chest stock and go into their inventory, the money goes to the register's owner, and the cashier gets their cut of the
  sale (the owner's commission setting, paid out of the sale).
"""

import json
import math
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput, Toggle

from endstone_galaxylink import money, ui

REGISTER = "galaxysmp:cash_register"
BILL_TIME = 60            # seconds a customer has to pay a bill
NEAR = 8                  # blocks: customers the cashier can pick
MAX_CUSTOM = 100_000_000  # $1,000,000
MAX_CUT = 25              # % of a sale a cashier can earn
CHECK_TIME = 300          # seconds a cashier check stays good
RULES = [("cashier", "Employees whose job title has \"Cashier\""), ("team", "Everyone on the company team"), ("owner", "Only me")]


def key_of(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def is_cashier(company, rule):
    """company: this player's entry for the register's company in /api/stocks (or None)."""
    if not company or rule == "owner":
        return False
    role = company.get("role")
    if role in ("founder", "cofounder"):
        return True
    if role != "employee":
        return False
    return rule == "team" or "cashier" in str(company.get("title") or "").lower()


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
    """Who can set up a register here: the owner of a player plot, or (in a protected area, which has no owner) staff
    and players on the area's bypass list."""
    if plot is None:
        return False
    if plot.get("kind") == "area":
        return bool(p.is_op) or plugin.plots.bypasses(p, plot)
    return plot.get("owner") == str(p.xuid)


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
        self.bills = {}       # customer xuid -> bill
        self.checks = {}      # (xuid, company id) -> (time, allowed, title)
        self.last_tap = {}

    def save(self):
        self.eco.set_config("cash_registers", self.regs)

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
        if r["owner"] == str(p.xuid):
            return self.owner_menu(p, k)
        if r.get("company") and r.get("rule", "cashier") != "owner":
            return self.check_cashier(p, k, lambda p2, ok: self.cashier_menu(p2, k) if ok else self.customer_menu(p2, k))
        self.customer_menu(p, k)

    # ---------- products: the plot's shop chests ----------
    def products(self, r):
        """[(shop chest id, shop chest)] the register can sell: Sell shop chests in the same plot, with stock."""
        sc = getattr(self.plugin, "shopchests", None)
        if sc is None:
            return []
        return [(sid, s) for sid, s in sc.shops.items()
                if s.get("plot") == r["plot"] and s.get("mode") == "sell" and s["stock"] >= s["amount"]]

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
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Check the numbers and try again.")
            if not 0 <= cut <= MAX_CUT:
                return ui.say(p2, "bad", f"A cashier's cut is between 0% and {MAX_CUT}%.")
            dim, x, y, z = k.rsplit(":", 3)
            now_plot = self.plugin.plots.at(dim, int(x), int(y), int(z))
            if not may_own(self.plugin, p2, now_plot):
                return ui.say(p2, "bad", "You can't set up a register here any more.")
            c = companies[ci - 1] if ci > 0 else None
            reg = self.regs.get(k) or {"sales": 0, "total": 0, "by": {}}
            reg.update({"dim": dim, "x": int(x), "y": int(y), "z": int(z), "plot": now_plot["id"], "owner": str(p2.xuid), "owner_name": p2.name,
                        "company": int(c["id"]) if c else None, "company_name": c["name"] if c else None, "ticker": c["ticker"] if c else None,
                        "name": name or "Checkout", "rule": RULES[ri][0] if c else "owner", "cut": cut, "self": selfc})
            self.regs[k] = reg
            self.save()
            who = {"cashier": "employees with \"Cashier\" in their job title", "team": "your whole team", "owner": "only you"}[reg["rule"]]
            ui.say(p2, "good", f"{reg['name']} is ready" + (f" for {reg['company_name']}" if c else "") + f". Who can ring up sales: {who}.")
            if c and reg["rule"] == "cashier":
                p2.send_message("§7Hire cashiers in /business > your company > Team, with the job title Cashier.")

        p.send_form(ModalForm(title=ui.title("Set up the register" if new else "Register settings", "shop"), controls=[
            Dropdown("Which business runs this checkout?", names, current),
            TextInput("Name (shown to customers)", "Checkout", r.get("name") or "Checkout"),
            Dropdown("Who can ring up sales (needs a business)", [t for _, t in RULES], rule_i),
            TextInput(f"Cashier's cut of each sale they ring up (0-{MAX_CUT}%)", "0", str(r.get("cut", 5))),
            Toggle("Self checkout: customers can buy this shop's items here themselves", bool(r.get("self", True))),
        ], submit_button="Save", on_submit=submit))

    def owner_menu(self, p, k):
        r = self.regs[k]
        lines = [ui.intro(f"{r['name']}" + (f" · {r['company_name']} ({r['ticker']})" if r.get("company") else " · your shop")),
                 "\n".join([ui.kv("Sales", f"{r.get('sales', 0):,}"), ui.kv("Taken", money.exact(int(r.get("total", 0)))),
                            ui.kv("Cashier's cut", f"{r.get('cut', 0)}%"), ui.kv("Items for sale", str(len(self.products(r))))])]
        form = ActionForm(title=ui.title("Cash Register", "shop"), content=ui.page(lines))
        form.add_button(ui.button("Ring up a sale", "Bill a customer standing nearby"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.ring_form(p2, k))
        form.add_button(ui.button("Sales by cashier", "Who sold what"), icon="textures/ui/gsmp_mi_users", on_click=lambda p2: self.report(p2, k))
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
        form = ActionForm(title=ui.title("Sales by cashier", "shop"), content=ui.page(lines))
        ui.back(form, lambda p2: self.owner_menu(p2, k))
        p.send_form(form)

    # ---------- cashiers ----------
    def check_cashier(self, p, k, then):
        r = self.regs[k]
        key = (str(p.xuid), r["company"])
        hit = self.checks.get(key)
        if hit and time.time() - hit[0] < CHECK_TIME:
            return then(p, hit[1])
        biz = getattr(self.plugin, "business", None)
        if biz is None:
            return then(p, False)

        def got(p2, data):
            r2 = self.regs.get(k)
            if r2 is None:
                return
            mine = next((c for c in (data.get("companies") or []) if str(c.get("id")) == str(r2.get("company"))), None) if data.get("ok", True) else None
            ok = is_cashier(mine, r2.get("rule", "cashier"))
            self.checks[key] = (time.time(), ok, (mine or {}).get("title"))
            then(p2, ok)
        biz.ask(p, "GET", "/api/stocks", None, got, busy=False)

    def cashier_menu(self, p, k):
        r = self.regs.get(k)
        if not r:
            return
        form = ActionForm(title=ui.title(r["name"], "shop"),
                          content=ui.page([ui.intro(f"You're on the till for {r['company_name']}." + (f" You earn {r['cut']}% of every sale you ring up." if r.get("cut") else ""))]))
        form.add_button(ui.button("Ring up a sale", "Bill a customer standing nearby"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p2: self.ring_form(p2, k))
        if r.get("self", True):
            form.add_button(ui.button("Shop as a customer", "Buy something yourself"), icon="textures/ui/gsmp_mi_store", on_click=lambda p2: self.customer_menu(p2, k))
        ui.close(form)
        p.send_form(form)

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
        options = [f"{s.get('name') or money.pretty_id(s['item'])}: {s['amount']} for {money.exact(s['price'])}" for _, s in goods] + ["Custom amount (type it below)"]

        def submit(p2, data):
            try:
                v = json.loads(data)
                who, what, qty = int(v[0]), int(v[1]), int(float(str(v[2]).strip() or 1))
            except (ValueError, IndexError, TypeError):
                return ui.say(p2, "bad", "That didn't work. Check the numbers and try again.")
            customer = people[who] if 0 <= who < len(people) else None
            if customer is None:
                return
            if what < len(goods):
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

        p.send_form(ModalForm(title=ui.title("Ring up a sale", "shop"), controls=[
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
        form = ActionForm(title=ui.title(f"Pay {money.exact(bill['total'])}?", "shop"), content=ui.page(lines))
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
        if bill["kind"] == "item":
            s = sc.shops.get(bill["sid"]) if sc else None
            if s is None or s["stock"] < bill["times"] * s["amount"]:
                self.tell(bill["cashier"], f"§c{customer.name} couldn't pay: that item ran out.")
                return ui.say(customer, "bad", "That item just ran out. Nothing was charged.")
        if not self.eco.charge(customer, total):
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
        self.eco.add(seller, seller_name, total)
        earned = 0
        if bill["cashier"] != seller:
            earned = cut_of(total, r.get("cut"))
            if earned and self.eco.take(seller, earned):
                self.eco.add(bill["cashier"], bill["cashier_name"], earned)
            else:
                earned = 0
        r["sales"] = r.get("sales", 0) + 1
        r["total"] = r.get("total", 0) + total
        b = r.setdefault("by", {}).setdefault(bill["cashier"], {"name": bill["cashier_name"], "sales": 0, "total": 0, "earned": 0})
        b.update(name=bill["cashier_name"], sales=b["sales"] + 1, total=b["total"] + total, earned=b.get("earned", 0) + earned)
        self.save()
        ui.say(customer, "good", f"Paid {money.exact(total)} for {bill['label']}." + (" Some items dropped at your feet." if dropped else ""))
        try:
            from endstone_galaxylink import fx
            fx.purchase(self.plugin, customer)
        except Exception:
            pass
        self.tell(bill["cashier"], f"§a{customer.name} paid {money.exact(total)} for {bill['label']}." + (f" §7You earned {money.exact(earned)}." if earned else ""))
        if r["owner"] != bill["cashier"]:
            self.tell(r["owner"], f"§a{bill['cashier_name']} sold {bill['label']} to {customer.name} for {money.exact(total)} at {r['name']}.")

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
        form = ActionForm(title=ui.title(shop, "shop"), content=ui.page(lines))
        sc = self.plugin.shopchests
        for sid, s in goods:
            form.add_button(ui.button(s.get("name") or money.pretty_id(s["item"]), f"{s['amount']} for {money.exact(s['price'])} · {s['stock']:,} in stock"),
                            on_click=lambda p2, sid=sid: sc.trade(p2, sid))
        ui.close(form)
        p.send_form(form)
