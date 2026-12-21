"""Mortgages (2.148): buy a plot or an apartment now and pay the bank back every week.

The loan lives on the website (galaxymc.us #Bank > Credit, src/routes/mortgages.js); the plot lives here.

Buying with a mortgage
    A plot that's for sale (/plot buy while standing in it, or tapping it with a Plot Claiming Shovel) or an apartment
    with a price offers "Buy with a mortgage". We ask the website what the player's bank offers (down payment, 4, 8 or
    12 weeks, the weekly payment), the player picks, we take the down payment from their balance, the website opens
    the mortgage (the bank pays the rest) and we hand the plot over: the seller gets the full price. If the plot can't
    change hands after all, we cancel the mortgage and give the down payment back.
While a plot has a mortgage
    It can't be sold, rented out or given up until the mortgage is paid off (the website tells us every few minutes).
When a mortgage goes into default
    After 3 missed weekly payments the bank takes the plot back: it becomes the bank's, is listed for sale at what was
    still owed, and when someone buys it the money goes into the bank's account. The builds stay.
"""
import json
import threading
import time
import uuid

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

SYNC_SECONDS = 180
MIN_PRICE = 100_000          # $1,000: the website's MORTGAGE_MIN
BANK_OWNER = "bank:"         # owner of a plot the bank took back: "bank:<company id>" ("bank:0" = Galaxy Bank)
STATE = "mortgages_state"


def mortgage_quote(price, down, weeks, rate_bp):
    """The same numbers as the website's mortgageQuote (public/js/bank-math.js)."""
    principal = max(0, int(price) - int(down))
    factor = 1 if weeks <= 4 else 1.5 if weeks <= 8 else 2
    rate = round(rate_bp * factor)
    interest = round(principal * rate / 10_000)
    total = principal + interest
    return {"down": int(down), "principal": principal, "interest": interest, "total": total, "weekly": -(-total // weeks), "rateBp": rate}


class Mortgages:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.by_plot = {}          # plot id (str) -> {id, xuid, owed, foreclose, bank, bankName, label}
        self.synced = 0.0
        self.busy = False
        self.repossessed = []      # mortgage ids we took plots back for, still to report
        self.working = set()       # players in the middle of a mortgage purchase
        try:
            raw = self.eco.get_config(STATE)
            self.repossessed = [int(x) for x in (json.loads(raw) if isinstance(raw, str) else raw or [])]
        except Exception:
            self.repossessed = []

    @property
    def plots(self):
        return self.plugin.plots

    def save(self):
        self.eco.set_config(STATE, json.dumps(self.repossessed[-200:]))

    # ---------- what's mortgaged ----------
    def locked(self, pid):
        """The mortgage on a plot (while it still belongs to the borrower), or None."""
        m = self.by_plot.get(str(pid))
        plot = self.plots.plots.get(pid) if not isinstance(pid, str) else self.plots.plots.get(int(pid)) if pid.isdigit() else None
        if not m or not plot or str(plot.get("owner")) != str(m["xuid"]):
            return None
        return m

    def refuse(self, player, pid, what="sell"):
        """Tells the player why they can't sell / rent out / give up a mortgaged plot. True if refused."""
        m = self.locked(pid)
        if not m:
            return False
        words = {"sell": "sell it", "rent": "rent it out", "unclaim": "give it up"}.get(what, "do that")
        player.send_message(f"§cThis plot has a mortgage from {m.get('bankName') or 'the bank'} "
                            f"({money.exact(int(m.get('owed') or 0))} left). Pay it off in #Bank on galaxymc.us before you {words}. "
                            "§7Just paid it? Try again in a few minutes.")
        return True

    @staticmethod
    def bank_of(owner):
        """The bank's company id for a plot the bank took back (0 for Galaxy Bank), or None."""
        o = str(owner or "")
        if not o.startswith(BANK_OWNER):
            return None
        try:
            return int(o[len(BANK_OWNER):] or 0)
        except ValueError:
            return 0

    def paid_to_bank(self, owner, cents, label):
        """A plot the bank took back was sold: the money goes into the bank's account."""
        bank_id = self.bank_of(owner)
        b = getattr(self.plugin, "bank", None)
        if bank_id and b is not None:
            b.company_sale(bank_id, cents, f"Sale of {label} (taken back for a mortgage)", "", "")

    # ---------- every few minutes ----------
    def tick(self):
        if self.busy or time.time() - self.synced < SYNC_SECONDS:
            return
        self.busy = True
        report = list(self.repossessed)

        def work():
            out = None
            try:
                st, a = self.plugin._request("/api/plugin/bank/mortgages", {"repossessed": report})
                if st == 200 and isinstance(a.get("mortgages"), list):
                    out = a["mortgages"]
            except Exception as e:
                self.plugin.logger.warning(f"Mortgages: couldn't reach the website ({e}).")

            def back():
                self.busy = False
                self.synced = time.time()
                if out is None:
                    return
                self.repossessed = [x for x in self.repossessed if x not in report]
                self.save()
                self.by_plot = {str(m.get("plot")): m for m in out if m.get("plot") is not None}
                for m in out:
                    if m.get("foreclose") and int(m["id"]) not in self.repossessed:
                        self.repossess(m)
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=work, daemon=True).start()

    def repossess(self, m):
        pid = int(m["plot"]) if str(m.get("plot", "")).isdigit() else None
        plot = self.plots.plots.get(pid) if pid is not None else None
        if plot and str(plot.get("owner")) == str(m["xuid"]):
            pp = getattr(self.plugin, "plotplus", None)
            sc = getattr(self.plugin, "shopchests", None)
            if plot.get("shop") and sc is not None:
                sc.close_plot(pid, plot["owner"])
            price = max(MIN_PRICE // 10, int(m.get("owed") or 0))
            plot.update({"owner": f"{BANK_OWNER}{int(m.get('bank') or 0)}", "owner_name": m.get("bankName") or "Galaxy Bank", "members": {},
                         "rental": None, "lease": None, "public": False, "town": None,
                         "listing": {"type": "sell", "price": price, "maxDays": 1, "at": time.time()}})
            self.plots.save(pid)
            if pp is not None:
                pp.push()
            owner = next((p for p in self.plugin.server.online_players if str(p.xuid) == str(m["xuid"])), None)
            if owner is not None:
                owner.send_message(f"§c{m.get('bankName') or 'The bank'} took back §f{self.plots.label(plot)}§c: the mortgage missed 3 weekly payments.")
            self.plugin.logger.info(f"Mortgage #{m['id']}: plot {pid} taken back for {m.get('bankName')} and listed at {money.exact(price)}.")
        self.by_plot.pop(str(m.get("plot")), None)
        self.repossessed.append(int(m["id"]))
        self.save()
        self.synced = 0.0   # report it soon

    # ---------- buying with a mortgage ----------
    def offer_button(self, form, price, on_click):
        """Adds "Buy with a mortgage" to a buy form when the price is big enough."""
        if int(price or 0) >= MIN_PRICE:
            form.add_button(ui.button("Buy with a mortgage", "Pay part now, the rest weekly"), icon="textures/ui/gsmp_mi_coins", on_click=on_click)

    def what(self, player, pid):
        """(price, kind, plot) for a plot this player could buy now, or (None, error, None)."""
        plot = self.plots.plots.get(pid)
        if not plot:
            return None, "That plot is gone.", None
        if plot.get("owner") == str(player.xuid):
            return None, "That's already yours.", None
        l = plot.get("listing")
        if plot.get("owner") and l and l.get("type") == "sell":
            return int(l["price"]), "listing", plot
        if not plot.get("owner") and plot.get("apt") and not int(plot.get("rent") or 0) and int(plot.get("price") or 0) > 0 and plot.get("status") == "ready":
            return int(plot["price"]), "apt", plot
        return None, "That plot isn't for sale any more.", None

    def start(self, player, pid):
        price, kind, plot = self.what(player, pid)
        if price is None:
            return player.send_message(f"§c{kind}")
        if str(player.xuid) in self.working:
            return player.send_message("§eYour last mortgage is still going through. One moment.")
        self.plugin.bank.ask(player, "POST", "/api/bank/mortgage/quote", {"price": price}, lambda p, a: self.quote_form(p, pid, price, a))

    def quote_form(self, player, pid, price, a):
        if self.plugin.bank.failed(player, a):
            return
        o = a.get("offer") or {}
        if o.get("blocked"):
            return ui.say(player, "bad", o["blocked"])
        quotes = a.get("quotes") or []
        if not quotes:
            return ui.say(player, "bad", "The bank can't offer a mortgage for this one.")
        min_down = int(a.get("minDown") or 0)
        label = self.plots.label(self.plots.plots.get(pid) or {"id": pid})
        terms = [f"{q['weeks']} weeks: {money.exact(q['weekly'])} a week ({money.exact(q['total'])} in all)" for q in quotes]

        def submit(p, data):
            v = json.loads(data) if isinstance(data, str) else data
            try:
                q = quotes[int(v[0])]
            except (TypeError, ValueError, IndexError):
                q = quotes[0]
            down = money.parse(str(v[1]).strip()) if len(v) > 1 and str(v[1]).strip() else min_down
            if down is None or down < min_down:
                return ui.say(p, "bad", f"The down payment has to be at least {money.exact(min_down)}.")
            if price - down < MIN_PRICE:
                return ui.say(p, "bad", f"That leaves less than {money.exact(MIN_PRICE)} to borrow. Buy it outright instead.")
            self.confirm(p, pid, price, down, q["weeks"], o.get("rateBp") or 0, o.get("lender") or "the bank")

        # the facts first (a ModalForm can't show text), then the choices
        info = ActionForm(title=ui.title("Buy with a mortgage"), content=ui.page([
            ui.intro(f"{o.get('lender') or 'Your bank'} pays for most of {label}. You pay the down payment now and the rest every week from your bank checking."),
            ui.kv("Price", money.exact(price), 12) + "\n" + ui.kv("Down payment", f"at least {money.exact(min_down)}", 12)
            + "\n" + ui.kv("Your score", f"{o.get('score')} ({o.get('band')})", 12),
            "\n".join(f"§f{t}" for t in terms),
            "§7Miss 3 weekly payments and the bank takes the plot back. You can't sell it until the mortgage is paid off.",
        ]))

        def choose(p):
            p.send_form(ModalForm(title=ui.title("Your mortgage"), controls=[
                Dropdown("How long to pay it back", terms, 0),
                TextInput(f"Down payment, at least {money.exact(min_down)}", money.exact(min_down), str(round(min_down / 100, 2))),
            ], submit_button="Next", on_submit=submit))
        info.add_button(ui.button("Choose my mortgage", "Term and down payment", "§2"), icon="textures/ui/gsmp_mi_check", on_click=choose)
        ui.close(info, "Not now")
        player.send_form(info)

    def confirm(self, player, pid, price, down, weeks, rate_bp, lender):
        q = mortgage_quote(price, down, weeks, rate_bp)
        label = self.plots.label(self.plots.plots.get(pid) or {"id": pid})
        form = ActionForm(title=ui.title("Check your mortgage", "coins"), content=ui.page([
            ui.intro(f"{label} from {lender}"),
            ui.kv("You pay now", money.exact(q["down"]), 12) + "\n" + ui.kv("Bank lends", money.exact(q["principal"]), 12)
            + "\n" + ui.kv("Pay back", f"{money.exact(q['weekly'])} a week for {weeks} weeks", 12)
            + "\n" + ui.kv("In all", f"{money.exact(q['total'])} ({money.exact(q['interest'])} interest)", 12),
            "§7Payments come out of your bank checking (then savings) every week.",
        ]))
        form.add_button(ui.button("Buy it", f"Pay {money.exact(q['down'])} now", "§2"), icon="textures/ui/gsmp_mi_check",
                        on_click=lambda p: self.buy(p, pid, price, q["down"], weeks))
        ui.close(form, "Not now")
        player.send_form(form)

    def buy(self, player, pid, price, down, weeks):
        now_price, kind, plot = self.what(player, pid)
        if now_price is None:
            return player.send_message(f"§c{kind}")
        if now_price != price:
            return player.send_message("§cThe price just changed. Look again.")
        pl = self.plots
        if not pl.room(player, pl.slot(plot)) and not player.is_op:
            return player.send_message(f"§cYou've reached your {pl.kind_word(plot)} limit.")
        if kind == "apt" and not pl.has_tool(player, "shovel"):
            return player.send_message("§cYou need a Plot Claiming Shovel to move in (/plot shovel).")
        xuid, name, uid = str(player.xuid), player.name, player.unique_id
        if xuid in self.working:
            return
        if not self.eco.charge(player, down):
            return player.send_message(f"§cYou need {money.exact(down)} for the down payment.")
        self.working.add(xuid)
        ref = uuid.uuid4().hex
        label = pl.label(plot)
        ui.say(player, "info", "Asking the bank...")

        def work():
            try:
                st, a = self.plugin._request("/api/plugin/biz", {"uuid": str(uid), "method": "POST", "path": "/api/bank/mortgage",
                                                                 "data": {"price": price, "down": down, "weeks": weeks, "plot": str(pid), "label": label, "ref": ref}})
                if st != 200 and not a.get("error"):
                    a = {"ok": False, "error": "The website didn't answer. Nothing was taken."}
            except Exception:
                a = {"ok": False, "error": "The website didn't answer. Nothing was taken."}
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.finish(xuid, name, uid, pid, price, down, ref, a))
        threading.Thread(target=work, daemon=True).start()

    def finish(self, xuid, name, uid, pid, price, down, ref, a):
        self.working.discard(xuid)
        p = next((x for x in self.plugin.server.online_players if str(x.xuid) == xuid), None)
        if not a.get("ok"):
            self.eco.add(xuid, name, down)   # nothing happened: the down payment comes back
            if p is not None:
                ui.say(p, "bad", a.get("error") or "The bank said no. Your down payment is back.")
            return
        ok = False
        if p is not None:
            now_price, kind, plot = self.what(p, pid)
            if now_price == price:
                if kind == "listing":
                    res = self.plugin.plotplus.buy(xuid, pid, price, paid=True)
                    ok = bool(res and res[0])
                else:
                    self.plots.claim(p, pid, paid=True)
                    ok = str((self.plots.plots.get(pid) or {}).get("owner")) == xuid
        if ok:
            self.by_plot[str(pid)] = {"id": a.get("id"), "xuid": xuid, "owed": a.get("total"), "foreclose": False, "bankName": a.get("lender"), "plot": str(pid)}
            if p is not None:
                p.send_message(f"§a§lMortgage approved.§r§a {a.get('lender') or 'The bank'} paid the rest. You'll pay §e{money.exact(int(a.get('weekly') or 0))}§a a week "
                               f"for {a.get('weeks')} weeks from your bank checking. §7See it in #Bank > Credit on galaxymc.us.")
            return
        # the plot couldn't change hands: undo the mortgage and give the down payment back
        self.eco.add(xuid, name, down)
        mid = a.get("id")

        def undo():
            try:
                self.plugin._request("/api/plugin/biz", {"uuid": str(uid), "method": "POST", "path": f"/api/bank/mortgage/{int(mid)}/cancel", "data": {"ref": ref}})
            except Exception as e:
                self.plugin.logger.warning(f"Mortgage #{mid}: couldn't cancel it ({e}).")
        threading.Thread(target=undo, daemon=True).start()
        if p is not None:
            ui.say(p, "bad", "Someone else got that plot first. The mortgage was cancelled and your down payment is back.")
