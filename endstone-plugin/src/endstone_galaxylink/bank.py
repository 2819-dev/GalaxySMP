"""/bank: Galaxy Bank in game (2.130), plus the two things the bank needs from the game server.

The bank lives on the website (galaxymc.us #Bank): checking and savings, the Galaxy Card, loans and the credit score,
company accounts, contracts and property tax. The /bank menu asks the website for every page and action (through
/api/plugin/biz, like /business), so the rules are exactly the website's.

The Galaxy Card in game
    A player who has a card gets a real card item (paper named "Galaxy Card", their number on it). While it's in their
    inventory, purchases (/shop, shop chests, Cash Registers, anything that uses Economy.charge) can be paid with it:
    by default only when their cash runs short, or always first if they chose that on the website. We keep each online
    card holder's spending power (checking + credit left) from the website, take purchases from it right away, and send
    the charges to the website in the background (each with a reference, so a retry never counts twice).
Company sales
    Sales at a Cash Register (or a shop chest in its plot) that's linked to a company go into the company's bank account
    instead of the owner's balance. They wait here (saved) until the website has them; if the company is gone, the money
    goes to the owner's balance instead.
"""
import json
import threading
import time
import uuid

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

OUTBOX = "bank_outbox"
CARD_ITEM = "minecraft:paper"
CARD_MARK = "§8galaxysmp card:"
FLUSH_TICKS = 200          # send waiting charges and company sales every 10 seconds
REFRESH_SECONDS = 60       # re-read online card holders' spending power every minute
ICON = "textures/ui/gsmp_mi_coins"
WEB = "galaxymc.us #Bank"


def parse_amount(text):
    return money.parse(text)


class Bank:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        box = self.eco.get_config(OUTBOX) or {}
        self.charges = list(box.get("charges") or [])
        self.deposits = list(box.get("deposits") or [])
        self.cards = {}            # xuid -> {last4, available, mode, frozen}
        self.busy = False
        self.refreshed = 0.0
        self._ticks = 0
        self.lock = threading.Lock()

    def save(self):
        self.eco.set_config(OUTBOX, {"charges": self.charges[-2000:], "deposits": self.deposits[-5000:]})

    # ---------- the card ----------
    def card_of(self, player):
        c = self.cards.get(str(player.xuid))
        if not c or c.get("frozen"):
            return None
        return c if self.holding(player, c["last4"]) else None

    def holding(self, player, last4):
        mark = f"{CARD_MARK}{player.xuid}:{last4}"
        try:
            inv = player.inventory
            for i in range(36):
                it = inv.get_item(i)
                if it is None or money.item_id(it) != CARD_ITEM:
                    continue
                meta = it.item_meta
                if meta.has_lore and any(mark in str(line) for line in meta.lore):
                    return True
        except Exception:
            pass
        return False

    def wants_first(self, player):
        c = self.card_of(player)
        return bool(c and c.get("mode") == "first")

    def card_pay(self, player, cents, what="Purchase in game"):
        """Pays with the player's Galaxy Card if they carry it and it can cover the whole amount. True if it paid."""
        c = self.card_of(player)
        if not c or cents <= 0 or c.get("available", 0) < cents:
            return False
        c["available"] -= cents
        self.charges.append({"ref": uuid.uuid4().hex, "xuid": str(player.xuid), "cents": int(cents), "merchant": str(what)[:80], "at": time.time()})
        self.save()
        ui.say(player, "info", f"Paid {money.exact(cents)} with your Galaxy Card ••{c['last4']}.")
        return True

    def give_card(self, player, last4):
        """Puts the card in the player's inventory (and takes away an old one with another number)."""
        from endstone.inventory import ItemStack
        try:
            inv = player.inventory
            for i in range(36):
                it = inv.get_item(i)
                if it is None or money.item_id(it) != CARD_ITEM:
                    continue
                meta = it.item_meta
                if meta.has_lore and any(f"{CARD_MARK}{player.xuid}:" in str(line) for line in meta.lore):
                    inv.set_item(i, None)
        except Exception:
            pass
        stack = ItemStack(CARD_ITEM, 1)
        meta = stack.item_meta
        meta.display_name = "§b§lGalaxy Card"
        meta.lore = [f"§f•••• •••• •••• {last4}", f"§7{player.name}", "§7Keep it in your inventory to pay with it.", f"{CARD_MARK}{player.xuid}:{last4}"]
        stack.set_item_meta(meta)
        money.give(player, stack)

    # ---------- company sales ----------
    def company_sale(self, company, cents, memo, owner, owner_name):
        """A sale for a company: goes to its bank account (through the website)."""
        if cents <= 0:
            return
        self.deposits.append({"ref": uuid.uuid4().hex, "company": int(company), "cents": int(cents), "memo": str(memo)[:120],
                              "owner": str(owner), "owner_name": str(owner_name or "")[:32], "at": time.time()})
        self.save()

    # ---------- talking to the website (in the background) ----------
    def tick(self):
        self._ticks += 1
        if self.busy:
            return
        need_refresh = time.time() - self.refreshed > REFRESH_SECONDS
        if not (self.charges or self.deposits or need_refresh):
            return
        charges, deposits = list(self.charges[:200]), list(self.deposits[:200])
        xuids = [str(p.xuid) for p in self.plugin.server.online_players] if need_refresh else []
        self.busy = True

        def work():
            out = {"charged": [], "deposited": [], "rejected": [], "cards": None}
            try:
                if charges:
                    st, a = self.plugin._request("/api/plugin/bank/card-charges", {"charges": [{k: c[k] for k in ("ref", "xuid", "cents", "merchant")} for c in charges]})
                    if st == 200:
                        out["charged"] = a.get("done") or []
                if deposits:
                    st, a = self.plugin._request("/api/plugin/bank/deposits", {"deposits": [{k: d[k] for k in ("ref", "company", "cents", "memo")} for d in deposits]})
                    if st == 200:
                        out["deposited"] = a.get("done") or []
                        out["rejected"] = a.get("rejected") or []
                if xuids:
                    st, a = self.plugin._request("/api/plugin/bank/cards", {"xuids": xuids})
                    if st == 200:
                        out["cards"] = a.get("cards") or {}
            except Exception as e:
                self.plugin.logger.warning(f"Galaxy Bank: couldn't reach the website ({e}). Will try again.")

            def back():
                self.busy = False
                self.apply(out, bool(xuids))
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=work, daemon=True).start()

    def apply(self, out, refreshed):
        done = set(out["charged"])
        if done:
            self.charges = [c for c in self.charges if c["ref"] not in done]
        rejected = set(out["rejected"])
        for d in self.deposits:
            if d["ref"] in rejected:   # the company is gone: the money goes to the owner's balance
                self.eco.add(d["owner"], d.get("owner_name") or None, d["cents"])
        gone = set(out["deposited"]) | rejected
        if gone:
            self.deposits = [d for d in self.deposits if d["ref"] not in gone]
        if done or gone:
            self.save()
        if out["cards"] is not None:
            pending = {}
            for c in self.charges:
                pending[c["xuid"]] = pending.get(c["xuid"], 0) + c["cents"]
            self.cards = {x: {**c, "available": max(0, int(c.get("available") or 0) - pending.get(x, 0))} for x, c in out["cards"].items()}
        if refreshed:
            self.refreshed = time.time()

    def refresh_soon(self):
        self.refreshed = 0.0

    # ---------- the /bank menu ----------
    def ask(self, player, method, path, data, done):
        self.plugin.business.ask(player, method, path, data, done)

    def failed(self, player, answer):
        return self.plugin.business.failed(player, answer)

    def act(self, player, path, data, then=None):
        def done(p, answer):
            if self.failed(p, answer):
                return
            if answer.get("message"):
                ui.say(p, "good", answer["message"])
            self.refresh_soon()
            (then or self.open)(p) if then is not False else None
        self.ask(player, "POST", path, data, done)

    def command(self, player, args=None):
        if not hasattr(player, "xuid"):
            return player.send_message("Only players can use /bank.")
        self.open(player)

    def open(self, player):
        self.ask(player, "GET", "/api/bank", None, self.home)

    def home(self, player, d):
        if self.failed(player, d):
            return
        if not d.get("linked"):
            return ui.say(player, "warn", "Link your account first: open /menu and pick Link Account.")
        a, s, card = d["accounts"], d["score"], d.get("card")
        lines = [ui.intro("Galaxy Bank"),
                 "\n".join([ui.kv("Checking", money.exact(a["checking"]["balance"])), ui.kv("Savings", money.exact(a["savings"]["balance"])),
                            ui.kv("In-game cash", self.eco.balance_text(player)), ui.kv("Credit score", f"{s['score']} ({s['band']})")])]
        if card:
            lines.append(ui.kv("Galaxy Card", f"••{card['last4']} · {money.exact(card['available'])} to spend" + (" · frozen" if card["frozen"] else "")))
        open_tax = [b for b in d["taxes"]["bills"] if b["status"] in ("due", "overdue")]
        if open_tax:
            lines.append(f"§eProperty tax due: {money.exact(sum(b['cents'] - b['paid'] for b in open_tax))}")
        form = ActionForm(title=ui.title("Bank"), content=ui.page(lines))
        form.add_button(ui.button("Deposit", "From your cash into the bank"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.money_form(p, "deposit", d))
        form.add_button(ui.button("Withdraw", "From the bank to your cash"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p: self.money_form(p, "withdraw", d))
        form.add_button(ui.button("Send money", "To a player or a company"), icon="textures/ui/gsmp_mi_send", on_click=lambda p: self.send_form(p, d))
        form.add_button(ui.button("Galaxy Card", f"••{card['last4']}" if card else "Pay in game with your bank money"), icon="textures/ui/gsmp_mi_tag", on_click=lambda p: self.card_page(p, d))
        loans = [l for l in d["loans"] if l["status"] != "paid" and l["kind"] == "personal"]
        form.add_button(ui.button("Loans", f"{len(loans)} open" if loans else f"Borrow up to {money.exact(d['offers']['loan'])}"), icon="textures/ui/gsmp_mi_up", on_click=lambda p: self.loans_page(p, d))
        if open_tax or d["taxes"]["bills"]:
            form.add_button(ui.button("Property tax", f"{len(open_tax)} to pay" if open_tax else "All paid"), icon="textures/ui/gsmp_mi_home", on_click=lambda p: self.tax_page(p, d))
        if d.get("companies"):
            form.add_button(ui.button("Company accounts", f"{len(d['companies'])} compan{'ies' if len(d['companies']) != 1 else 'y'}"), icon="textures/ui/gsmp_mi_users", on_click=lambda p: self.companies_page(p, d))
        form.add_button(ui.button("Contracts", "Paid jobs from companies"), icon="textures/ui/gsmp_mi_write", on_click=self.contracts)
        ui.close(form)
        player.send_form(form)

    def money_form(self, player, kind, d):
        a = d["accounts"]
        options = [f"Checking ({money.exact(a['checking']['balance'])})", f"Savings ({money.exact(a['savings']['balance'])})"]

        def submit(p, data):
            try:
                vals = json.loads(data)
            except (TypeError, ValueError):
                return
            cents = parse_amount(vals[0])
            if not cents:
                return ui.say(p, "bad", "Type an amount, like 500 or 2.5k.")
            acct = "savings" if int(vals[1] or 0) == 1 else "checking"
            body = {"amount": cents, "to": acct} if kind == "deposit" else {"amount": cents, "from": acct}
            self.act(p, f"/api/bank/{kind}", body)
        hint = f"You have {self.eco.balance_text(player)} in cash" if kind == "deposit" else "It arrives in your cash right away"
        player.send_form(ModalForm(title=ui.title("Deposit" if kind == "deposit" else "Withdraw"), controls=[
            TextInput(f"Amount ({hint})", "e.g. 500 or 2.5k"), Dropdown("Into" if kind == "deposit" else "From", options, 0)],
            submit_button="Deposit" if kind == "deposit" else "Withdraw", on_submit=submit))

    def send_form(self, player, d):
        def submit(p, data):
            try:
                vals = json.loads(data)
            except (TypeError, ValueError):
                return
            cents = parse_amount(vals[1])
            if not str(vals[0] or "").strip() or not cents:
                return ui.say(p, "bad", "Type who gets it and an amount.")
            self.act(p, "/api/bank/send", {"to": str(vals[0]).strip(), "amount": cents, "memo": str(vals[2] or "")[:60]})
        player.send_form(ModalForm(title=ui.title("Send money"), controls=[
            TextInput("To (a gamertag, or $TICKER for a company)", "Steve or $GLXY"),
            TextInput(f"Amount (from checking: {money.exact(d['accounts']['checking']['balance'])})", "e.g. 250"),
            TextInput("Note (optional)", "Rent for December")], submit_button="Send", on_submit=submit))

    # ---------- card ----------
    def card_page(self, player, d):
        c = d.get("card")
        if not c:
            form = ActionForm(title=ui.title("Galaxy Card"), content=ui.page([
                ui.intro("Pay in game with your bank money"),
                f"The Galaxy Card spends your checking first, then a {money.exact(d['offers']['card'])} credit line from your credit score. "
                "Carry it in your inventory and buy as usual: shops, shop chests and Cash Registers.",
                "§7A statement comes every week and is paid from your checking on its due date."]))

            def opened(p, answer):
                if self.failed(p, answer):
                    return
                ui.say(p, "good", answer.get("message") or "Card ready.")
                if answer.get("last4"):
                    self.give_card(p, answer["last4"])
                self.refresh_soon()
            form.add_button(ui.button("Get a Galaxy Card", "Free"), icon="textures/ui/gsmp_mi_check",
                            on_click=lambda p: self.ask(p, "POST", "/api/bank/card", {"action": "open"}, opened))
            ui.back(form, self.open)
            return player.send_form(form)
        lines = [ui.intro(f"Galaxy Card ••{c['last4']}" + (" · frozen" if c["frozen"] else "")),
                 "\n".join([ui.kv("Can spend", money.exact(c["available"])), ui.kv("Owed on credit", money.exact(c["owed"])),
                            ui.kv("Credit limit", money.exact(c["limit"]))])]
        if c.get("dueAt"):
            lines.append(ui.kv("Statement due", f"{money.exact(max(0, c['statement'] - c['statementPaid']))} (minimum {money.exact(c['minimum'])})"))
        lines.append("§7Pays " + ("first, before your cash." if c["mode"] == "first" else "only when your cash runs short."))
        form = ActionForm(title=ui.title("Galaxy Card"), content=ui.page(lines))
        if not self.holding(player, c["last4"]):
            form.add_button(ui.button("Get my card", "Put it in your inventory"), icon="textures/ui/gsmp_mi_tag",
                            on_click=lambda p: (self.give_card(p, c["last4"]), self.refresh_soon(), ui.say(p, "good", "Your Galaxy Card is in your inventory.")))
        if c["owed"] > 0:
            form.add_button(ui.button("Pay card", f"{money.exact(c['owed'])} owed"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p: self.pay_card_form(p, c))
        other = "backup" if c["mode"] == "first" else "first"
        form.add_button(ui.button("Pay first" if other == "first" else "Pay only when cash is short", "Change when the card pays"), icon="textures/ui/gsmp_mi_settings",
                        on_click=lambda p: self.act(p, "/api/bank/card", {"action": "mode", "mode": other}))
        form.add_button(ui.button("Unfreeze" if c["frozen"] else "Freeze card", "Stop it paying for anything" if not c["frozen"] else "Let it pay again"),
                        icon="textures/ui/gsmp_mi_unlock" if c["frozen"] else "textures/ui/gsmp_mi_lock",
                        on_click=lambda p: self.act(p, "/api/bank/card", {"action": "unfreeze" if c["frozen"] else "freeze"}))
        ui.back(form, self.open)
        player.send_form(form)

    def pay_card_form(self, player, c):
        def submit(p, data):
            try:
                text = str(json.loads(data)[0] or "").strip()
            except (TypeError, ValueError, IndexError):
                return
            cents = parse_amount(text) if text else None
            if text and not cents:
                return ui.say(p, "bad", "Type an amount, or leave it empty to pay it all.")
            self.act(p, "/api/bank/card/pay", {"amount": cents} if cents else {})
        player.send_form(ModalForm(title=ui.title("Pay card"), controls=[TextInput(f"Amount (empty pays all {money.exact(c['owed'])}, from checking)", "")],
                                   submit_button="Pay", on_submit=submit))

    # ---------- loans ----------
    def loans_page(self, player, d):
        o = d["offers"]
        loans = [l for l in d["loans"] if l["kind"] == "personal"]
        lines = [ui.intro("Loans"), ui.kv("Credit score", f"{d['score']['score']} ({d['score']['band']})"),
                 ui.kv("You can borrow", f"{money.exact(o['loan'])} at {o['rateBp'] / 100:g}% a week")]
        for l in loans:
            state = "paid off" if l["status"] == "paid" else "in default" if l["status"] == "defaulted" else f"{money.exact(l['daily'])} a day"
            lines.append(f"§fLoan #{l['id']}: §l{money.exact(l['owed'])}§r§7 left · {state}")
        form = ActionForm(title=ui.title("Loans"), content=ui.page(lines))
        if d["settings"]["loansOn"] and o["loan"] > 0:
            form.add_button(ui.button("Take a loan", f"Up to {money.exact(o['loan'])}"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.loan_form(p, d))
        for l in loans:
            if l["status"] != "paid":
                form.add_button(ui.button(f"Pay loan #{l['id']}", f"{money.exact(l['owed'])} from checking"), icon="textures/ui/gsmp_mi_coins",
                                on_click=lambda p, l=l: self.act(p, f"/api/bank/loans/{l['id']}/pay", {}))
        ui.back(form, self.open)
        player.send_form(form)

    def loan_form(self, player, d):
        o = d["offers"]
        terms = o["terms"]

        def submit(p, data):
            try:
                vals = json.loads(data)
            except (TypeError, ValueError):
                return
            cents = parse_amount(vals[0])
            if not cents:
                return ui.say(p, "bad", "Type an amount.")
            days = terms[int(vals[1] or 0)]
            factor = 1 if days <= 7 else 1.5 if days <= 14 else 2
            total = cents + round(cents * o["rateBp"] * factor / 10000)
            form = ActionForm(title=ui.title("Take this loan?"), content=ui.page([
                ui.kv("You get", money.exact(cents)), ui.kv("You pay back", money.exact(total)),
                ui.kv("Each day", f"about {money.exact(-(-total // days))} for {days} days"),
                "§7Payments are taken from your checking (then savings) every day. A missed payment adds a late fee and lowers your credit score."]))
            form.add_button(ui.button("Take the loan"), icon="textures/ui/gsmp_mi_check", on_click=lambda p2: self.act(p2, "/api/bank/loans", {"amount": cents, "days": days}))
            ui.back(form, lambda p2: self.loans_page(p2, d), "Cancel")
            p.send_form(form)
        player.send_form(ModalForm(title=ui.title("Take a loan"), controls=[
            TextInput(f"How much? (up to {money.exact(o['loan'])})", "e.g. 2k"), Dropdown("For how long?", [f"{t} days" for t in terms], 0)],
            submit_button="Next", on_submit=submit))

    # ---------- property tax ----------
    def tax_page(self, player, d):
        t = d["taxes"]
        s = d["settings"]
        lines = [ui.intro("Property tax"), f"§7Plots bigger than {s['taxFreeArea']:,} blocks pay {money.exact(s['taxRate'])} a week for each block over that, from your bank each Monday."]
        for b in t["bills"][:6]:
            lines.append(ui.kv(f"Week of {str(b['week'])[:10]}", f"{money.exact(b['cents'])} · {b['status']}"))
        form = ActionForm(title=ui.title("Property tax"), content=ui.page(lines))
        for b in t["bills"]:
            if b["status"] in ("due", "overdue"):
                form.add_button(ui.button(f"Pay {money.exact(b['cents'] - b['paid'])}", f"Week of {str(b['week'])[:10]}"), icon="textures/ui/gsmp_mi_coins",
                                on_click=lambda p, b=b: self.act(p, f"/api/bank/taxes/{b['id']}/pay", {}))
        ui.back(form, self.open)
        player.send_form(form)

    # ---------- company accounts ----------
    def companies_page(self, player, d):
        form = ActionForm(title=ui.title("Company accounts"), content=ui.page([ui.intro("Sales go into the company's own account"),
                                                                              "§7Sales at your Cash Registers and shop chests, and invoices, land here."]))
        for c in d["companies"]:
            form.add_button(ui.button(c["name"], f"{money.exact(c['balance'])} · ${c['ticker']}"), icon="textures/ui/gsmp_mi_users",
                            on_click=lambda p, c=c: self.ask(p, "GET", f"/api/bank/company/{c['id']}", None, lambda p2, x: self.company_page(p2, x, d)))
        ui.back(form, self.open)
        player.send_form(form)

    def company_page(self, player, x, d):
        if self.failed(player, x):
            return
        co, a = x["company"], x["account"]
        loan = next((l for l in x["loans"] if l["status"] != "paid"), None)
        lines = [ui.intro(f"{co['name']} (${co['ticker']})"),
                 "\n".join([ui.kv("Balance", money.exact(a["balance"])), ui.kv("Sales, 30 days", money.exact(x["income30"])),
                            ui.kv("Profit sharing", f"{x['profitShare']['pct']:g}%" if x["profitShare"]["pct"] else "Off")])]
        if loan:
            lines.append(ui.kv("Business loan", f"{money.exact(loan['owed'])} left"))
        lines.append("§7Business loans and profit sharing: galaxymc.us #Bank > Business.")
        form = ActionForm(title=ui.title(co["name"]), content=ui.page(lines))
        cid = co["id"]
        again = lambda p: self.ask(p, "GET", f"/api/bank/company/{cid}", None, lambda p2, y: self.company_page(p2, y, d))
        form.add_button(ui.button("Add money", "From your checking"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.company_move(p, cid, "in", again))
        if co["founder"]:
            form.add_button(ui.button("Take out", "To your checking"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p: self.company_move(p, cid, "out", again))
        if loan:
            form.add_button(ui.button(f"Pay loan #{loan['id']}", f"{money.exact(loan['owed'])} from this account"), icon="textures/ui/gsmp_mi_check",
                            on_click=lambda p: self.act(p, f"/api/bank/loans/{loan['id']}/pay", {}, again))
        ui.back(form, lambda p: self.companies_page(p, d))
        player.send_form(form)

    def company_move(self, player, cid, direction, then):
        def submit(p, data):
            try:
                cents = parse_amount(json.loads(data)[0])
            except (TypeError, ValueError, IndexError):
                return
            if not cents:
                return ui.say(p, "bad", "Type an amount.")
            self.act(p, f"/api/bank/company/{cid}/move", {"amount": cents, "direction": direction}, then)
        player.send_form(ModalForm(title=ui.title("Add money" if direction == "in" else "Take out"),
                                   controls=[TextInput("Amount", "e.g. 1k")], submit_button="OK", on_submit=submit))

    # ---------- contracts ----------
    def contracts(self, player):
        self.ask(player, "GET", "/api/bank/contracts", None, self.contracts_page)

    def contracts_page(self, player, k):
        if self.failed(player, k):
            return
        mine = [c for c in k.get("mine", []) if c["status"] in ("accepted", "submitted", "disputed")]
        review = [c for c in k.get("posted", []) if c["status"] == "submitted"]
        opened = [c for c in k.get("open", []) if not c.get("own")]
        form = ActionForm(title=ui.title("Contracts"), content=ui.page([
            ui.intro("Paid jobs from companies"),
            "§7The pay is held by the bank from the moment a contract is posted. Companies post contracts on galaxymc.us #Bank."]))
        for c in mine:
            sub = "Waiting for approval" if c["status"] == "submitted" else "Staff are deciding" if c["status"] == "disputed" else f"Yours · {money.exact(c['pay'])}"
            form.add_button(ui.button(c["title"], sub), icon="textures/ui/gsmp_mi_timer", on_click=lambda p, c=c: self.contract(p, c, "mine"))
        for c in review:
            form.add_button(ui.button(c["title"], f"{c['contractor']} finished it: review"), icon="textures/ui/gsmp_mi_warning", on_click=lambda p, c=c: self.contract(p, c, "review"))
        for c in opened[:20]:
            form.add_button(ui.button(c["title"], f"{money.exact(c['pay'])} · {c['company']['name']} · {c['days']}d"), icon="textures/ui/gsmp_mi_write",
                            on_click=lambda p, c=c: self.contract(p, c, "open"))
        if not (mine or review or opened):
            form.add_button(ui.button("No open contracts", "Check back later"), icon="textures/ui/gsmp_mi_refresh", on_click=self.contracts)
        ui.back(form, self.open)
        player.send_form(form)

    def contract(self, player, c, kind):
        lines = [ui.intro(f"{c['company']['name']} (${c['company']['ticker']})"), ui.kv("Pay", money.exact(c["pay"])), ui.kv("Time to finish", f"{c['days']} days")]
        if c.get("description"):
            lines.append(f"§f{c['description']}")
        if c.get("answer"):
            lines.append(f"§eCompany: {c['answer']}")
        if c.get("note"):
            lines.append(f"§7Contractor: {c['note']}")
        form = ActionForm(title=ui.title(c["title"][:40]), content=ui.page(lines))
        cid = c["id"]
        if kind == "open":
            form.add_button(ui.button("Accept", "It's yours to do"), icon="textures/ui/gsmp_mi_check",
                            on_click=lambda p: self.act(p, f"/api/bank/contracts/{cid}/accept", {}, self.contracts))
        elif kind == "mine" and c["status"] == "accepted":
            form.add_button(ui.button("Mark finished", "Send it to the company"), icon="textures/ui/gsmp_mi_check", on_click=lambda p: self.finish_form(p, cid))
            form.add_button(ui.button("Drop it", "It opens for someone else"), icon="textures/ui/gsmp_mi_trash",
                            on_click=lambda p: self.act(p, f"/api/bank/contracts/{cid}/drop", {}, self.contracts))
        elif kind == "review":
            form.add_button(ui.button("Approve and pay", money.exact(c["pay"])), icon="textures/ui/gsmp_mi_check",
                            on_click=lambda p: self.act(p, f"/api/bank/contracts/{cid}/review", {"approve": True}, self.contracts))
            form.add_button(ui.button("Needs more work", "Send it back with a note"), icon="textures/ui/gsmp_mi_edit", on_click=lambda p: self.reject_form(p, cid))
        ui.back(form, self.contracts)
        player.send_form(form)

    def finish_form(self, player, cid):
        def submit(p, data):
            try:
                note = str(json.loads(data)[0] or "")[:300]
            except (TypeError, ValueError, IndexError):
                return
            self.act(p, f"/api/bank/contracts/{cid}/submit", {"note": note}, self.contracts)
        player.send_form(ModalForm(title=ui.title("Mark finished"), controls=[TextInput("Note for the company (optional)", "Where it is")],
                                   submit_button="Send", on_submit=submit))

    def reject_form(self, player, cid):
        def submit(p, data):
            try:
                reason = str(json.loads(data)[0] or "")[:300]
            except (TypeError, ValueError, IndexError):
                return
            self.act(p, f"/api/bank/contracts/{cid}/review", {"approve": False, "reason": reason}, self.contracts)
        player.send_form(ModalForm(title=ui.title("Needs more work"), controls=[TextInput("What still needs doing", "The roof isn't finished")],
                                   submit_button="Send back", on_submit=submit))
