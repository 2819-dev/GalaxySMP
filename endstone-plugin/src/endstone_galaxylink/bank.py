"""/bank: the bank in game (2.130), plus what the bank needs from the game server (2.138: several cards, ATMs, branches).

The bank lives on the website (galaxymc.us #Bank): checking and savings at the player's bank (Galaxy Bank, the server's
own, or a bank the owner founded), cards, loans and the credit score, company accounts, contracts and property tax. The
/bank menu asks the website for every page and action (through /api/plugin/biz, like /business), so the rules are
exactly the website's.

Cards in game
    Every card a player has is a real item (paper named after the card, its bank, network and number on it). While
    one is in their inventory, purchases (/shop, shop chests, Cash Registers, anything that uses Economy.charge) are
    paid with it: first, or only when their cash runs short (their choice per card). With several cards, the main
    card pays first. We keep each online player's cards and what each can spend (from the website), take purchases
    from it right away, and send the charges to the website in the background (each with a reference, so a retry
    never counts twice).
ATMs and bank branches
    The ATM (galaxysmp:atm) and the Bank Counter (galaxysmp:bank_counter) are blocks with no crafting recipe: staff
    place them (Creative inventory, or /give @s galaxysmp:atm). Tapping one opens the bank there. Staff, or whoever runs
    a bank, link it to that bank. Once the world has one, cash goes in and out of the bank only at an ATM or a counter
    (the website enforces it; we tell it where the player is). Another bank's ATM charges its fee.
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
PLACES = "bank_places"
CARD_ITEM = "minecraft:paper"
CARD_MARK = "§8galaxysmp card:"
ATM = "galaxysmp:atm"
COUNTER = "galaxysmp:bank_counter"
FLUSH_TICKS = 200          # send waiting charges and company sales every 10 seconds
REFRESH_SECONDS = 60       # re-read online card holders' spending power every minute
PLACES_SECONDS = 300       # tell the website where the ATMs and counters are (and drop broken ones) every 5 minutes
PLACE_SECONDS = 180        # a menu opened at an ATM counts as "at the ATM" for 3 minutes
ICON = "textures/ui/gsmp_mi_coins"
WEB = "galaxymc.us #Bank"
KIND_NAMES = {"combo": "Bank Card", "debit": "Debit", "credit": "Credit", "charge": "Charge", "prepaid": "Prepaid", "business": "Business"}


def parse_amount(text):
    return money.parse(text)


def place_key(block):
    return f"{block.dimension.name}:{block.x}:{block.y}:{block.z}"


def hex_code(color):
    """The nearest chat colour code for a card's colour (for its name in game)."""
    try:
        r, g, b = int(color[1:3], 16), int(color[3:5], 16), int(color[5:7], 16)
    except (TypeError, ValueError, IndexError):
        return "§b"
    codes = {"§0": (0, 0, 0), "§1": (0, 0, 170), "§2": (0, 170, 0), "§3": (0, 170, 170), "§4": (170, 0, 0), "§5": (170, 0, 170), "§6": (255, 170, 0),
             "§7": (170, 170, 170), "§8": (85, 85, 85), "§9": (85, 85, 255), "§a": (85, 255, 85), "§b": (85, 255, 255), "§c": (255, 85, 85),
             "§d": (255, 85, 255), "§e": (255, 255, 85), "§f": (255, 255, 255), "§g": (221, 214, 5)}
    code = min(codes, key=lambda k: sum((a - b) ** 2 for a, b in zip(codes[k], (r, g, b))))
    return "§9" if code in ("§0", "§1", "§8") else code   # keep it readable on the dark tooltip


class Bank:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        box = self.eco.get_config(OUTBOX) or {}
        self.charges = list(box.get("charges") or [])
        self.deposits = list(box.get("deposits") or [])
        self.places = dict(self.eco.get_config(PLACES) or {})   # "dim:x:y:z" -> {kind, bank, bank_name}
        self.unbanked = set()      # companies with no bank account: they can't take money (the website says which)
        self.licenses_required = False   # business licenses (Galaxy Business > Licenses): the website says if they're needed
        self.licenses = {}         # company id -> set of license kinds in force (factory, gas_station, insurance, ...)
        self.vendors = []          # street vendor permits in force today: [{company, xuids, dim, x, z, ends}]
        self.cards = {}            # xuid -> [{id, last4, available, mode, frozen, label, kind, color, bank, network, primary}]
        self.at = {}               # player uuid -> (place, time): the ATM or counter their menu was opened at
        self.last_tap = {}
        self.busy = False
        self.refreshed = 0.0
        self.places_sent = 0.0
        self.places_dirty = True
        self._ticks = 0
        self.lock = threading.Lock()

    def save(self):
        self.eco.set_config(OUTBOX, {"charges": self.charges[-2000:], "deposits": self.deposits[-5000:]})

    def save_places(self):
        self.eco.set_config(PLACES, self.places)
        self.places_dirty = True

    # ---------- cards ----------
    def held(self, player):
        """The player's cards that are in their inventory (main card first), frozen ones left out."""
        mine = [c for c in self.cards.get(str(player.xuid), []) if not c.get("frozen")]
        if not mine:
            return []
        marks = set()
        try:
            inv = player.inventory
            for i in range(36):
                it = inv.get_item(i)
                if it is None or money.item_id(it) != CARD_ITEM:
                    continue
                meta = it.item_meta
                if meta.has_lore:
                    for line in meta.lore:
                        line = str(line)
                        if line.startswith(f"{CARD_MARK}{player.xuid}:"):
                            marks.add(line.rsplit(":", 1)[-1])
        except Exception:
            return []
        return sorted([c for c in mine if c["last4"] in marks], key=lambda c: not c.get("primary"))

    def holding(self, player, last4):
        return any(c["last4"] == last4 for c in self.held(player)) or self._has_item(player, last4)

    def _has_item(self, player, last4):
        mark = f"{CARD_MARK}{player.xuid}:{last4}"
        try:
            inv = player.inventory
            for i in range(36):
                it = inv.get_item(i)
                if it is not None and money.item_id(it) == CARD_ITEM and it.item_meta.has_lore and any(mark == str(l) for l in it.item_meta.lore):
                    return True
        except Exception:
            pass
        return False

    def wants_first(self, player):
        h = self.held(player)
        return bool(h and h[0].get("mode") != "backup")

    def card_pay(self, player, cents, what="Purchase in game"):
        """Pays with a card the player carries (main card first) that can cover the whole amount. True if one paid."""
        if cents <= 0:
            return False
        for c in self.held(player):
            if c.get("available", 0) < cents:
                continue
            c["available"] -= cents
            self.charges.append({"ref": uuid.uuid4().hex, "xuid": str(player.xuid), "last4": c["last4"], "cents": int(cents), "merchant": str(what)[:80], "at": time.time()})
            self.save()
            ui.say(player, "info", f"Paid {money.exact(cents)} with your {c.get('label') or 'card'} ••{c['last4']}.")
            return True
        return False

    def give_card(self, player, card):
        """Puts a card in the player's inventory (taking away their card items that no longer work)."""
        from endstone.inventory import ItemStack
        if isinstance(card, str):   # (older callers pass just the number)
            card = {"last4": card, "label": "Bank Card", "bank": "Bank", "kind": "combo", "color": "#2457eb"}
        live = {c["last4"] for c in self.cards.get(str(player.xuid), [])} | {card["last4"]}
        try:
            inv = player.inventory
            for i in range(36):
                it = inv.get_item(i)
                if it is None or money.item_id(it) != CARD_ITEM:
                    continue
                meta = it.item_meta
                if not meta.has_lore:
                    continue
                for line in meta.lore:
                    line = str(line)
                    if line.startswith(f"{CARD_MARK}{player.xuid}:") and (line.rsplit(":", 1)[-1] not in live or line.rsplit(":", 1)[-1] == card["last4"]):
                        inv.set_item(i, None)
                        break
        except Exception:
            pass
        stack = ItemStack(CARD_ITEM, 1)
        meta = stack.item_meta
        meta.display_name = f"{hex_code(card.get('color'))}§l{card.get('label') or 'Card'}"
        bank = card.get("bank") or "Bank"
        net = f" · {card['network']}" if card.get("network") else ""
        meta.lore = [f"§f•••• •••• •••• {card['last4']}", f"§7{bank} · {KIND_NAMES.get(card.get('kind'), 'Card')}{net}", f"§7{player.name}",
                     "§7Keep it in your inventory to pay with it.", f"{CARD_MARK}{player.xuid}:{card['last4']}"]
        stack.set_item_meta(meta)
        money.give(player, stack)

    # ---------- company sales ----------
    def banked(self, company):
        """A business only takes money once its account is at a bank (#Bank > Business)."""
        try:
            return int(company) not in self.unbanked
        except (TypeError, ValueError):
            return True

    def licensed(self, company, kind):
        """Does this company hold a business license of this kind (Galaxy Business > Licenses)? Always yes while staff have
        licenses switched off. No company at all never has one."""
        if not self.licenses_required:
            return True
        try:
            return kind in self.licenses.get(int(company), set())
        except (TypeError, ValueError):
            return False

    def vendor_permit(self, xuid, dim=None, x=None, z=None, near=64):
        """A street vendor permit in force today for a company this player runs (or their own permit). With a place on
        the permit, only within `near` blocks of it. Returns the permit or None."""
        for v in self.vendors:
            if str(xuid) not in [str(q) for q in v.get("xuids") or []]:
                continue
            if v.get("x") is not None and x is not None:
                if v.get("dim") and dim and str(v["dim"]).lower() not in str(dim).lower():
                    continue
                if abs(int(v["x"]) - int(x)) > near or abs(int(v["z"]) - int(z)) > near:
                    continue
            return v
        return None

    def company_sale(self, company, cents, memo, owner, owner_name):
        """A sale for a company: goes to its bank account (through the website)."""
        if cents <= 0:
            return
        self.deposits.append({"ref": uuid.uuid4().hex, "company": int(company), "cents": int(cents), "memo": str(memo)[:120],
                              "owner": str(owner), "owner_name": str(owner_name or "")[:32], "at": time.time()})
        self.save()

    def government_income(self, cents, memo, agency=None, player=None):
        """Money for the government (police fines, bail, court fees): into its bank account through the website.
        `agency` is the job it was for ("dmv", "police", "courts"...): the agency that does it gets the money, when there is one.
        `player` is who paid; operators never pay, so nothing is sent for them.
        When the server has no government yet, the website takes it out of the economy."""
        if cents <= 0 or (player is not None and player.is_op):
            return
        self.deposits.append({"ref": uuid.uuid4().hex, "company": "government", "agency": agency, "cents": int(cents), "memo": str(memo)[:120],
                              "owner": "", "owner_name": "", "at": time.time()})
        self.save()

    # ---------- ATMs and counters ----------
    def on_interact(self, event):
        """Tapping an ATM or a Bank Counter opens the bank there. Runs before the plot rules. True when handled."""
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        t = str(event.block.type)
        if t not in (ATM, COUNTER):
            return False
        event.is_cancelled = True
        p = event.player
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.7:
            return True
        self.last_tap[str(p.unique_id)] = now
        key = place_key(event.block)
        kind = "atm" if t == ATM else "branch"
        pl = self.places.get(key)
        if not pl or pl.get("kind") != kind:
            pl = {"kind": kind, "bank": None, "bank_name": ""}
            self.places[key] = pl
            self.save_places()
        self.at[str(p.unique_id)] = ({"kind": kind, "bank": pl.get("bank"), "key": key, "name": pl.get("bank_name") or ""}, now)
        if kind == "atm":
            self.ask(p, "GET", "/api/bank", None, self.atm_home)
        else:
            self.ask(p, "GET", "/api/bank", None, self.home)
        return True

    def place_of(self, player):
        v = self.at.get(str(player.unique_id))
        if not v or time.time() - v[1] > PLACE_SECONDS:
            return None
        return v[0]

    def check_places(self):
        """Drops ATMs and counters that were broken (main thread). True if any went."""
        gone = []
        online = []
        for p in self.plugin.server.online_players:
            try:
                online.append((p.dimension.name, p.location.x, p.location.z))
            except Exception:
                continue
        for key, pl in list(self.places.items()):
            try:
                dim, x, y, z = key.rsplit(":", 3)
                x, y, z = int(x), int(y), int(z)
                # only where a player is near, so the chunk is loaded (an unloaded block can read as air)
                if not any(d == dim and abs(px - x) < 48 and abs(pz - z) < 48 for d, px, pz in online):
                    continue
                t = str(self.plugin.server.level.get_dimension(dim).get_block_at(x, y, z).type)
                if t not in (ATM, COUNTER):
                    gone.append(key)
            except Exception:
                continue   # not loaded right now: keep it
        for k in gone:
            self.places.pop(k, None)
        if gone:
            self.save_places()
        return bool(gone)

    # ---------- talking to the website (in the background) ----------
    def tick(self):
        self._ticks += 1
        if self.busy:
            return
        need_refresh = time.time() - self.refreshed > REFRESH_SECONDS
        need_places = self.places_dirty or time.time() - self.places_sent > PLACES_SECONDS
        if not (self.charges or self.deposits or need_refresh or need_places):
            return
        if need_places:
            self.check_places()
        charges, deposits = list(self.charges[:200]), list(self.deposits[:200])
        xuids = [str(p.xuid) for p in self.plugin.server.online_players] if need_refresh else []
        places = None
        if need_places:
            places = []
            for key, pl in self.places.items():
                try:
                    dim, x, y, z = key.rsplit(":", 3)
                    places.append({"key": key, "kind": pl.get("kind", "atm"), "bank": pl.get("bank"), "dim": dim, "x": int(x), "y": int(y), "z": int(z)})
                except ValueError:
                    continue
        self.busy = True

        def work():
            out = {"charged": [], "deposited": [], "rejected": [], "cards": None, "places": False}
            try:
                if charges:
                    st, a = self.plugin._request("/api/plugin/bank/card-charges", {"charges": [{k: c.get(k) for k in ("ref", "xuid", "last4", "cents", "merchant")} for c in charges]})
                    if st == 200:
                        out["charged"] = a.get("done") or []
                if deposits:
                    st, a = self.plugin._request("/api/plugin/bank/deposits", {"deposits": [{k: d.get(k) for k in ("ref", "company", "agency", "cents", "memo")} for d in deposits]})
                    if st == 200:
                        out["deposited"] = a.get("done") or []
                        out["rejected"] = a.get("rejected") or []
                if xuids:
                    st, a = self.plugin._request("/api/plugin/bank/cards", {"xuids": xuids})
                    if st == 200:
                        lists = a.get("lists")
                        if lists is None:   # (a website from before 2.138: one card each)
                            lists = {x: [{**c, "primary": True}] for x, c in (a.get("cards") or {}).items()}
                        out["cards"] = lists
                        if a.get("unbanked") is not None:
                            out["unbanked"] = a.get("unbanked")
                        if a.get("government") is not None:
                            out["government"] = a.get("government")
                        if a.get("sites") is not None:
                            out["sites"] = a.get("sites")
                        if a.get("licenses") is not None:
                            out["licenses"] = {"required": bool(a.get("licensesRequired")), "map": a.get("licenses") or {}, "vendors": a.get("vendors") or []}
                if places is not None:
                    st, a = self.plugin._request("/api/plugin/bank/places", {"places": places})
                    out["places"] = st == 200
            except Exception as e:
                self.plugin.logger.warning(f"Bank: couldn't reach the website ({e}). Will try again.")

            def back():
                self.busy = False
                self.apply(out, bool(xuids))
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=work, daemon=True).start()

    def apply(self, out, refreshed):
        done = set(out["charged"])
        if done:
            self.charges = [c for c in self.charges if c["ref"] not in done]
        if out.get("unbanked") is not None:
            self.unbanked = {int(x) for x in out["unbanked"] if str(x).isdigit()}
        if out.get("government") is not None and getattr(self.plugin, "gov", None) is not None:
            self.plugin.gov.update(out["government"])   # the laws in force and the agencies (gov.py)
        if out.get("sites") is not None and getattr(self.plugin, "construction", None) is not None:
            self.plugin.construction.update(out["sites"])   # who may build on which plot because they were hired (construction.py)
        if out.get("licenses") is not None:
            lic = out["licenses"]
            self.licenses_required = lic["required"]
            self.licenses = {int(k): set(v or []) for k, v in lic["map"].items() if str(k).isdigit()}
            self.vendors = [v for v in lic["vendors"] if isinstance(v, dict)]
        rejected = set(out["rejected"])
        for d in self.deposits:
            if d["ref"] in rejected and d.get("owner"):   # the company is gone: the money goes to the owner's balance
                self.eco.add(d["owner"], d.get("owner_name") or None, d["cents"])
        gone = set(out["deposited"]) | rejected
        if gone:
            self.deposits = [d for d in self.deposits if d["ref"] not in gone]
        if done or gone:
            self.save()
        if out["cards"] is not None:
            pending = {}
            for c in self.charges:
                k = (c["xuid"], c.get("last4"))
                pending[k] = pending.get(k, 0) + c["cents"]
            self.cards = {x: [{**c, "available": max(0, int(c.get("available") or 0) - pending.get((x, c.get("last4")), 0))} for c in cs]
                          for x, cs in out["cards"].items()}
        if refreshed:
            self.refreshed = time.time()
        if out.get("places"):
            self.places_sent = time.time()
            self.places_dirty = False

    def refresh_soon(self):
        self.refreshed = 0.0

    def on_quit(self, player):
        self.at.pop(str(player.unique_id), None)
        self.last_tap.pop(str(player.unique_id), None)

    # ---------- the /bank menu ----------
    def ask(self, player, method, path, data, done):
        self.plugin.business.ask(player, method, path, data, done, place=self.place_of(player))

    def failed(self, player, answer):
        return self.plugin.business.failed(player, answer)

    def act(self, player, path, data, then=None):
        def done(p, answer):
            if self.failed(p, answer):
                return
            if answer.get("message"):
                ui.say(p, "good", answer["message"])
            first = getattr(self.plugin, "newplayer", None)
            if path == "/api/bank/deposit" and first is not None:
                first.did(p, "bank")   # First Steps
            self.refresh_soon()
            (then or self.open)(p) if then is not False else None
        self.ask(player, "POST", path, data, done)

    def command(self, player, args=None):
        if not hasattr(player, "xuid"):
            return player.send_message("Only players can use /bank.")
        self.at.pop(str(player.unique_id), None)   # /bank is online banking: not at an ATM
        self.open(player)

    def open(self, player):
        pl = self.place_of(player)
        self.ask(player, "GET", "/api/bank", None, self.atm_home if pl and pl["kind"] == "atm" else self.home)

    def home(self, player, d):
        if self.failed(player, d):
            return
        if not d.get("linked"):
            return ui.say(player, "warn", "Link your account first: open /menu and pick Link Account.")
        a, s = d["accounts"], d["score"]
        pl = self.place_of(player)
        bank = d.get("bank") or {"name": "Bank"}
        cash_here = d["settings"].get("cashHere", True)
        title = f"{pl['name'] or 'Bank'} branch" if pl and pl["kind"] == "branch" else bank["name"]
        lines = [ui.intro(title),
                 "\n".join([ui.kv("Checking", money.exact(a["checking"]["balance"])), ui.kv("Savings", money.exact(a["savings"]["balance"])),
                            ui.kv("Cash", self.eco.balance_text(player)), ui.kv("Credit score", f"{s['score']} ({s['band']})")])]
        cards = d.get("cards") or ([d["card"]] if d.get("card") else [])
        if cards:
            c = cards[0]
            lines.append(ui.kv("Main card", f"{c.get('label', 'Card')} ••{c['last4']} · {money.exact(c['available'])} to spend" + (" · frozen" if c["frozen"] else "")))
        if not cash_here:
            lines.append("§7Cash goes in and out at an ATM or a bank branch.")
        open_tax = [b for b in d["taxes"]["bills"] if b["status"] in ("due", "overdue")]
        if open_tax:
            lines.append(f"§eProperty tax due: {money.exact(sum(b['cents'] - b['paid'] for b in open_tax))}")
        if pl and pl["kind"] == "branch":
            form = ActionForm(title=ui.title("Bank"), content=ui.page(lines))   # a branch is a place in the world, not the phone
            self.branch_buttons(form, player, d, pl, cards, cash_here, open_tax)
            ui.close(form)
        else:
            form = self.home_page(player, d, cards, cash_here, open_tax)
        player.send_form(form)

    # ---------- 2.189: the app pages, laid out like bank.galaxymc.us ----------
    TABS = (("home", "Home", "house"), ("card", "Cards", "credit-card"), ("loans", "Credit", "trending-up"),
            ("business", "Business", "briefcase"), ("more", "More", "settings"))

    def tab_bar(self, page, current):
        go = {"home": self.open, "card": lambda p: self.fetch(p, self.cards_page), "loans": lambda p: self.fetch(p, self.loans_page),
              "business": lambda p: self.fetch(p, self.companies_page), "more": lambda p: self.fetch(p, self.more_page)}
        page.tabs([(k, n, g, go[k]) for k, n, g in self.TABS], current)

    def fetch(self, player, show):
        self.ask(player, "GET", "/api/bank", None, lambda p, d: None if self.failed(p, d) else show(p, d))

    KINDS = {"deposit": "Deposit", "withdraw": "Withdrawal", "transfer": "Move", "sent": "Sent", "received": "Received",
             "card": "Card purchase", "card payment": "Card payment", "loan": "Loan", "loan payment": "Loan payment",
             "interest": "Interest", "property tax": "Property tax", "sale": "Sale", "payroll": "Payroll", "contract": "Contract"}

    def home_page(self, player, d, cards, cash_here, open_tax):
        a, s = d["accounts"], d["score"]
        bank = d.get("bank") or {"name": "Galaxy Bank"}
        form = ActionForm(title=ui.app_title("bank", "Home"), content="Your money and what's due")
        page = ui.Page(form)
        total = a["checking"]["balance"] + a["savings"]["balance"]
        page.hero([f"§l{bank['name'].upper()}§r\n§7Total in the bank",
                   f"§7Checking  §f§l{money.exact(a['checking']['balance'])}",
                   f"§7Savings  §f§l{money.exact(a['savings']['balance'])}",
                   f"§7Cash in game  §f§l{self.eco.balance_text(player)}"], big=f"§l{money.exact(total)}")
        if cash_here:
            page.quick("Deposit", "arrow-down-to-line", lambda p: self.money_form(p, "deposit", d))
            page.quick("Withdraw", "arrow-up-from-line", lambda p: self.money_form(p, "withdraw", d))
        page.quick("Send", "send", lambda p: self.send_form(p, d))
        page.quick("Cards", "credit-card", lambda p: self.cards_page(p, d))
        if not cash_here:
            page.quick("Credit", "trending-up", lambda p: self.loans_page(p, d))
        page.card(rows=[(f"§7Credit score\n§f§l{s['score']}§r§7  {s['band']}",
                         "textures/ui/gsmp_mi_star", lambda p: self.loans_page(p, d))])
        c = cards[0] if cards else None
        page.card(rows=[(f"§7Main card\n§f§l•••• {c['last4']}" if c else "§7Cards\n§f§lNo card yet",
                         "textures/ui/gsmp_mi_tag", lambda p: self.cards_page(p, d))])
        due = sum(b["cents"] - b["paid"] for b in open_tax)
        daily = sum(l["daily"] for l in d["loans"] if l["status"] == "active" and l["kind"] == "personal")
        page.card(rows=[("§7Due soon\n" + (f"§f§l{money.exact(due)}§r§7  tax" if due else
                                             f"§f§l{money.exact(daily)}/day" if daily else "§f§lNothing due"),
                         "textures/ui/gsmp_mi_check", lambda p: self.tax_page(p, d) if open_tax else self.loans_page(p, d))])
        acts = (d.get("activity") or [])[:5]
        if acts:
            page.section("Recent activity")
            lines = []
            for t in acts:
                sign = "+" if t["cents"] >= 0 else "-"
                memo = f" §7· {ui.clip(t['memo'], 18)}" if t.get("memo") else ""
                lines.append(f"§f{self.KINDS.get(t['kind'], str(t['kind']).capitalize())}{memo}\n{'§a' if t['cents'] >= 0 else '§f'}"
                             f"{sign}{money.exact(abs(t['cents']))}")
            page.card(lines=lines)
        page.line(f"§7Your account number is {a['checking'].get('number', '')}. Bank money is safe when you're offline.")
        self.tab_bar(page, "home")
        return form

    def more_page(self, player, d):
        form = ActionForm(title=ui.app_title("bank", "More"), content="Contracts, property tax and your bank")
        page = ui.Page(form)
        bills = d["taxes"]["bills"]
        open_tax = [b for b in bills if b["status"] in ("due", "overdue")]
        page.card(rows=[(ui.button("Contracts", "Paid jobs from companies"), "textures/ui/gsmp_mi_write", self.contracts),
                        (ui.button("Property tax", f"{len(open_tax)} to pay" if open_tax else "All paid"), "textures/ui/gsmp_mi_home",
                         lambda p: self.tax_page(p, d))])
        self.tab_bar(page, "more")
        player.send_form(form)

    def branch_buttons(self, form, player, d, pl, cards, cash_here, open_tax):
        bank = d.get("bank") or {"name": "Bank"}
        if cash_here:
            form.add_button(ui.button("Deposit cash", "From your cash into the bank"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.money_form(p, "deposit", d))
            form.add_button(ui.button("Withdraw cash", "From the bank to your cash"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p: self.money_form(p, "withdraw", d))
        form.add_button(ui.button("Send money", "To a player or a company"), icon="textures/ui/gsmp_mi_send", on_click=lambda p: self.send_form(p, d))
        form.add_button(ui.button("Cards", f"{len(cards)} card{'s' if len(cards) != 1 else ''}" if cards else "Pay in game with your bank money"), icon="textures/ui/gsmp_mi_tag", on_click=lambda p: self.cards_page(p, d))
        loans = [l for l in d["loans"] if l["status"] != "paid" and l["kind"] == "personal"]
        form.add_button(ui.button("Loans", f"{len(loans)} open" if loans else f"Borrow up to {money.exact(d['offers']['loan'])}"), icon="textures/ui/gsmp_mi_up", on_click=lambda p: self.loans_page(p, d))
        if pl.get("bank") and bank.get("id") != pl["bank"]:
            form.add_button(ui.button(f"Bank with {pl['name'] or 'this bank'}", "Move your checking and savings here"), icon="textures/ui/gsmp_mi_home",
                            on_click=lambda p: self.switch_confirm(p, pl))
        if open_tax or d["taxes"]["bills"]:
            form.add_button(ui.button("Property tax", f"{len(open_tax)} to pay" if open_tax else "All paid"), icon="textures/ui/gsmp_mi_home", on_click=lambda p: self.tax_page(p, d))
        if d.get("companies"):
            form.add_button(ui.button("Company accounts", f"{len(d['companies'])} compan{'ies' if len(d['companies']) != 1 else 'y'}"), icon="textures/ui/gsmp_mi_users", on_click=lambda p: self.companies_page(p, d))
        form.add_button(ui.button("Contracts", "Paid jobs from companies"), icon="textures/ui/gsmp_mi_write", on_click=self.contracts)
        self.place_admin_button(form, player, pl)

    def switch_confirm(self, player, pl):
        form = ActionForm(title=ui.app_title("bank", "Change bank?"), content=ui.page([
            ui.intro(f"Bank with {pl['name'] or 'this bank'}"),
            "Your checking and savings move here. Your money and account numbers stay the same. Personal loans must be paid off first."]))
        form.add_button(ui.button("Move my accounts"), icon="textures/ui/gsmp_mi_check", on_click=lambda p: self.act(p, "/api/bank/switch", {"bank": pl["bank"]}))
        ui.back(form, self.open, "Cancel")
        player.send_form(form)

    # ---------- the ATM ----------
    def atm_home(self, player, d):
        if self.failed(player, d):
            return
        if not d.get("linked"):
            return ui.say(player, "warn", "Link your account first: open /menu and pick Link Account.")
        pl = self.place_of(player) or {"kind": "atm", "name": ""}
        a = d["accounts"]
        bank = d.get("bank") or {}
        lines = [ui.intro(f"{pl['name']} ATM" if pl.get("name") else "ATM"),
                 "\n".join([ui.kv("Checking", money.exact(a["checking"]["balance"])), ui.kv("Savings", money.exact(a["savings"]["balance"])),
                            ui.kv("Cash", self.eco.balance_text(player))])]
        if pl.get("bank") and bank.get("id") != pl.get("bank"):
            lines.append("§7This ATM belongs to another bank, so it may charge a fee to take cash out.")
        form = ActionForm(title=ui.title("ATM"), content=ui.page(lines))
        form.add_button(ui.button("Withdraw cash", "From your bank to your cash"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p: self.money_form(p, "withdraw", d))
        form.add_button(ui.button("Deposit cash", "From your cash into the bank"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.money_form(p, "deposit", d))
        for amt in (10_000, 50_000):
            form.add_button(ui.button(f"Quick {money.exact(amt)}", "Withdraw from checking"), icon="textures/ui/gsmp_mi_coins",
                            on_click=lambda p, amt=amt: self.act(p, "/api/bank/withdraw", {"amount": amt, "from": "checking"}, self.open))
        form.add_button(ui.button("Send money", "To a player or a company"), icon="textures/ui/gsmp_mi_send", on_click=lambda p: self.send_form(p, d))
        form.add_button(ui.button("Cards", "Pay, load or get your card"), icon="textures/ui/gsmp_mi_tag", on_click=lambda p: self.cards_page(p, d))
        self.place_admin_button(form, player, pl)
        ui.close(form)
        player.send_form(form)

    def place_admin_button(self, form, player, pl):
        """Staff, and people who run a bank, can link this ATM or counter to a bank."""
        if not pl.get("key"):
            return
        form.add_button(ui.button("Link to a bank", f"Now: {pl.get('name') or 'no bank'}"), icon="textures/ui/gsmp_mi_settings",
                        on_click=lambda p: self.ask(p, "GET", "/api/bank/institutions", None, lambda p2, x: self.link_page(p2, x, pl)))

    def link_page(self, player, x, pl):
        if self.failed(player, x):
            return
        banks = [b for b in x.get("banks", []) if player.is_op or b.get("runs")]
        if not banks:
            return ui.say(player, "warn", "Only staff, or someone who runs a bank, can link this.")
        what = "ATM" if pl["kind"] == "atm" else "counter"
        form = ActionForm(title=ui.title("Link to a bank"), content=ui.page([ui.intro(f"Whose {what} is this?"),
                                                                            "§7Its bank's customers use it free. Other banks' customers pay that bank's ATM fee."]))
        for b in banks:
            form.add_button(ui.button(b["name"], f"ATM fee {money.exact(b.get('atmFee') or 0)}"), icon="textures/ui/gsmp_mi_home",
                            on_click=lambda p, b=b: self.link(p, pl, b["id"], b["name"]))
        if player.is_op:
            form.add_button(ui.button("No bank", "Anyone uses it free"), icon="textures/ui/gsmp_mi_close", on_click=lambda p: self.link(p, pl, None, ""))
        ui.back(form, self.open)
        player.send_form(form)

    def link(self, player, pl, bank, name):
        cur = self.places.get(pl["key"])
        if cur is None:
            return ui.say(player, "bad", "That ATM is gone.")
        cur["bank"], cur["bank_name"] = bank, name
        self.save_places()
        self.at[str(player.unique_id)] = ({**pl, "bank": bank, "name": name}, time.time())
        ui.say(player, "good", f"Linked to {name}." if bank else "Not linked to a bank any more.")
        self.open(player)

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
        player.send_form(ModalForm(title=ui.title("Deposit cash" if kind == "deposit" else "Withdraw cash"), controls=[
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
        player.send_form(ModalForm(title=ui.app_title("bank", "Send money"), controls=[
            TextInput("To (a gamertag, or $TICKER for a company)", "Steve or $GLXY"),
            TextInput(f"Amount (from checking: {money.exact(d['accounts']['checking']['balance'])})", "e.g. 250"),
            TextInput("Note (optional)", "Rent for December")], submit_button="Send", on_submit=submit))

    # ---------- cards ----------
    def cards_page(self, player, d):
        cards = d.get("cards") or ([d["card"]] if d.get("card") else [])
        form = ActionForm(title=ui.app_title("bank", "Cards"), content="Pay in game with the cards in your wallet")
        page = ui.Page(form)
        bank = (d.get("bank") or {}).get("name") or "Galaxy Bank"
        if cards:   # the main card, drawn like the card picture in the app
            c = cards[0]
            page.hero([f"§l{bank.upper()}", f"§f••••  §l{c['last4']}", f"§7{str(c.get('label', 'Card')).upper()}" + ("  §c· FROZEN" if c["frozen"] else ""),
                       f"§7Can spend  §f§l{money.exact(c['available'])}"])
            page.quick("Open", "credit-card", lambda p, c=c: self.card_page(p, c, d))
        if d["settings"].get("cardsOn", True) and len(cards) < 6:
            page.quick("New card", "plus", lambda p: self.ask(p, "GET", "/api/bank/institutions", None, lambda p2, x: self.new_card_page(p2, x, d)))
        if cards:
            page.section("Your cards")
            page.card(rows=[(ui.button(f"{c.get('label', 'Card')} ••{c['last4']}", f"{money.exact(c['available'])} to spend" + (" · frozen" if c["frozen"] else "")
                                       + (" · main" if c.get("primary") else "")), "textures/ui/gsmp_mi_tag", lambda p, c=c: self.card_page(p, c, d)) for c in cards])
        page.line("§7Keep a card in your inventory and buy as usual: shops, shop chests and Cash Registers. Your main card pays first.")
        self.tab_bar(page, "card")
        player.send_form(form)

    def new_card_page(self, player, x, d):
        if self.failed(player, x):
            return
        cards = d.get("cards") or []
        bank = d.get("bank") or {}
        opts = []
        if not bank.get("id") and not any(c.get("kind") == "combo" for c in cards):
            opts.append(("galaxy", "Bank Card", f"Checking, then {money.exact(d['offers']['card'])} credit · free"))
        for b in x.get("banks", []):
            for p in b.get("products", []):
                if not p.get("active") or p["kind"] == "business" or (p["kind"] == "debit" and bank.get("id") != b["id"]) or d["score"]["score"] < p["minScore"]:
                    continue
                if p.get("inviteOnly") and not p.get("invited"):
                    continue
                perks = ["invited" if p.get("inviteOnly") else "", f"{p['cashbackBp'] / 100:g}% back" if p["cashbackBp"] else "", f"{money.exact(p['weeklyFee'])}/week" if p["weeklyFee"] else "free"]
                opts.append((str(p["id"]), p["name"], f"{b['name']} · {p['kindName']}" + (f" · {p['network']['name']}" if p.get("network") else "") + " · " + " · ".join(x for x in perks if x)))
        form = ActionForm(title=ui.app_title("bank", "Get a card"), content=ui.page([ui.intro("Pick a card"),
                                                                        "§7Business cards are on galaxymc.us #Bank. A weekly fee comes from your checking."]))
        for val, name, sub in opts:
            form.add_button(ui.button(name, sub), icon="textures/ui/gsmp_mi_tag", on_click=lambda p, val=val: self.open_card(p, val))
        if not opts:
            form.add_button(ui.button("Nothing to get right now", "Check #Bank on the website"), icon="textures/ui/gsmp_mi_refresh", on_click=self.open)
        ui.back(form, lambda p: self.cards_page(p, d))
        player.send_form(form)

    def open_card(self, player, product):
        def opened(p, answer):
            if self.failed(p, answer):
                return
            ui.say(p, "good", answer.get("message") or "Card ready.")
            if answer.get("last4"):
                # we know its look once the list refreshes; give it now with what we have
                self.refresh_soon()
                self.ask(p, "GET", "/api/bank", None, lambda p2, d2: self._give_new(p2, d2, answer["last4"]))
        self.ask(player, "POST", "/api/bank/card", {"action": "open", "product": product}, opened)

    def _give_new(self, player, d, last4):
        if self.failed(player, d):
            return
        card = next((c for c in d.get("cards") or [] if c["last4"] == last4), None)
        if card:
            self.cards[str(player.xuid)] = [{**c, "primary": c.get("primary")} for c in d.get("cards") or []]
            self.give_card(player, card)
            ui.say(player, "good", f"Your {card['label']} is in your inventory.")

    def card_page(self, player, c, d):
        lines = [ui.intro(f"{c.get('label', 'Card')} ••{c['last4']}" + (" · frozen" if c["frozen"] else "")),
                 "\n".join(x for x in [ui.kv("Bank", c.get("bank") or "Bank"), ui.kv("Type", c.get("kindName") or KIND_NAMES.get(c.get("kind"), "Card")),
                                       ui.kv("Can spend", money.exact(c["available"])),
                                       ui.kv("Owed", money.exact(c["owed"])) if c.get("owed") or c.get("kind") in ("combo", "credit", "charge") else "",
                                       ui.kv("Spending power" if c.get("kind") == "charge" else "Credit limit", money.exact(c["limit"])) if c.get("limit") else "",
                                       ui.kv("Daily limit", f"{money.exact(c.get('spentToday') or 0)} of {money.exact(c['dailyLimit'])} used") if c.get("dailyLimit") is not None else "",
                                       ui.kv("On the card", money.exact(c.get("balance", 0))) if c.get("kind") == "prepaid" else ""] if x)]
        if c.get("dueAt"):
            lines.append(ui.kv("Statement due", f"{money.exact(max(0, c['statement'] - c['statementPaid']))} (minimum {money.exact(c['minimum'])})"))
        lines.append("§7Pays " + ("only when your cash runs short." if c["mode"] == "backup" else "first, before your cash."))
        form = ActionForm(title=ui.app_title("bank", "Card"), content=ui.page(lines))
        back = lambda p: self.ask(p, "GET", "/api/bank", None, lambda p2, d2: self.cards_page(p2, d2))
        held = self._has_item(player, c["last4"])
        form.add_button(ui.button("Get the updated card" if held else "Get this card", "Swap it for one with its latest name and look" if held else "Put it in your inventory"),
                        icon="textures/ui/gsmp_mi_tag",
                        on_click=lambda p: (self.give_card(p, c), self.refresh_soon(), ui.say(p, "good", f"Your {c.get('label', 'card')} is in your inventory.")))
        if c.get("owed", 0) > 0:
            form.add_button(ui.button("Pay card", f"{money.exact(c['owed'])} owed"), icon="textures/ui/gsmp_mi_coins", on_click=lambda p: self.pay_card_form(p, c))
        if c.get("kind") == "prepaid":
            form.add_button(ui.button("Load money", "From your checking"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.load_form(p, c))
        if not c.get("primary"):
            form.add_button(ui.button("Make main card", "It pays first"), icon="textures/ui/gsmp_mi_check",
                            on_click=lambda p: self.act(p, "/api/bank/card", {"action": "primary", "card": c["id"]}, back))
        other = "backup" if c["mode"] != "backup" else "first"
        form.add_button(ui.button("Pay first" if other == "first" else "Pay only when cash is short", "Change when the card pays"), icon="textures/ui/gsmp_mi_settings",
                        on_click=lambda p: self.act(p, "/api/bank/card", {"action": "mode", "card": c["id"], "mode": other}, back))
        form.add_button(ui.button("Unfreeze" if c["frozen"] else "Freeze card", "Stop it paying for anything" if not c["frozen"] else "Let it pay again"),
                        icon="textures/ui/gsmp_mi_unlock" if c["frozen"] else "textures/ui/gsmp_mi_lock",
                        on_click=lambda p: self.act(p, "/api/bank/card", {"action": "unfreeze" if c["frozen"] else "freeze", "card": c["id"]}, back))
        ui.back(form, back)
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
            body = {"card": c["id"], "amount": cents} if cents else {"card": c["id"]}
            self.act(p, "/api/bank/card/pay", body)
        player.send_form(ModalForm(title=ui.app_title("bank", "Pay card"), controls=[TextInput(f"Amount (empty pays all {money.exact(c['owed'])}, from checking)", "")],
                                   submit_button="Pay", on_submit=submit))

    def load_form(self, player, c):
        def submit(p, data):
            try:
                cents = parse_amount(json.loads(data)[0])
            except (TypeError, ValueError, IndexError):
                return
            if not cents:
                return ui.say(p, "bad", "Type an amount.")
            self.act(p, "/api/bank/card", {"action": "load", "card": c["id"], "amount": cents})
        player.send_form(ModalForm(title=ui.app_title("bank", "Load money"), controls=[TextInput("Amount (from checking)", "e.g. 1k")], submit_button="Load", on_submit=submit))

    # ---------- loans ----------
    def loans_page(self, player, d):
        o, sc = d["offers"], d["score"]
        loans = [l for l in d["loans"] if l["kind"] in ("personal", "mortgage") and not l.get("foreclosed")]
        form = ActionForm(title=ui.app_title("bank", "Credit"), content="Your credit score, and loans to borrow and pay back")
        page = ui.Page(form)
        page.hero(["§7Credit score", f"§f{sc['band']}  §7· you can borrow §f§l{money.exact(o['loan'])}§r§7 at {o['rateBp'] / 100:g}% a week",
                   f"§7Card limit  §f§l{money.exact(o.get('card', 0))}"], big=f"§l{sc['score']}")
        if d["settings"]["loansOn"] and o["loan"] > 0:
            page.quick("Borrow", "plus", lambda p: self.loan_form(p, d))
        rows, lines = [], []
        for l in loans:
            mort = l["kind"] == "mortgage"
            state = ("paid off" if l["status"] == "paid" else "in default" if l["status"] == "defaulted"
                     else f"{money.exact(l.get('weekly') or 0)} a week" if mort else f"{money.exact(l['daily'])} a day")
            what = f"Mortgage #{l['id']} ({l.get('plotLabel') or 'plot'})" if mort else f"Loan #{l['id']}"
            if l["status"] != "paid":
                rows.append((ui.button(f"Pay {what}", f"{money.exact(l['owed'])} left · {state}"), "textures/ui/gsmp_mi_coins",
                             lambda p, l=l: self.act(p, f"/api/bank/loans/{l['id']}/pay", {})))
            else:
                lines.append(f"§f{what}  §7paid off")
        if rows or lines:
            page.section("Your loans")
            page.card(lines=lines, rows=rows)
        page.line("§7Mortgages: stand in a plot that's for sale (or an apartment with a price) and use §f/plot buy§7.")
        self.tab_bar(page, "loans")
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
            form = ActionForm(title=ui.app_title("bank", "Take this loan?"), content=ui.page([
                ui.kv("You get", money.exact(cents)), ui.kv("You pay back", money.exact(total)),
                ui.kv("Each day", f"about {money.exact(-(-total // days))} for {days} days"),
                "§7Payments are taken from your checking (then savings) every day. A missed payment adds a late fee and lowers your credit score."]))
            form.add_button(ui.button("Take the loan"), icon="textures/ui/gsmp_mi_check", on_click=lambda p2: self.act(p2, "/api/bank/loans", {"amount": cents, "days": days}))
            ui.back(form, lambda p2: self.loans_page(p2, d), "Cancel")
            p.send_form(form)
        player.send_form(ModalForm(title=ui.app_title("bank", "Take a loan"), controls=[
            TextInput(f"How much? (up to {money.exact(o['loan'])})", "e.g. 2k"), Dropdown("For how long?", [f"{t} days" for t in terms], 0)],
            submit_button="Next", on_submit=submit))

    # ---------- property tax ----------
    def tax_page(self, player, d):
        t = d["taxes"]
        s = d["settings"]
        lines = [ui.intro("Property tax"), f"§7Plots bigger than {s['taxFreeArea']:,} blocks pay {money.exact(s['taxRate'])} a week for each block over that, from your bank each Monday."]
        for b in t["bills"][:6]:
            lines.append(ui.kv(f"Week of {str(b['week'])[:10]}", f"{money.exact(b['cents'])} · {b['status']}"))
        form = ActionForm(title=ui.app_title("bank", "Property tax"), content=ui.page(lines))
        for b in t["bills"]:
            if b["status"] in ("due", "overdue"):
                form.add_button(ui.button(f"Pay {money.exact(b['cents'] - b['paid'])}", f"Week of {str(b['week'])[:10]}"), icon="textures/ui/gsmp_mi_coins",
                                on_click=lambda p, b=b: self.act(p, f"/api/bank/taxes/{b['id']}/pay", {}))
        ui.back(form, self.open)
        player.send_form(form)

    # ---------- company accounts ----------
    def companies_page(self, player, d):
        form = ActionForm(title=ui.app_title("bank", "Business banking"), content="The accounts of the companies you run")
        page = ui.Page(form)
        cos = d.get("companies") or []
        if cos:
            page.hero(["§7Total in your companies", f"§7{len(cos)} compan{'ies' if len(cos) != 1 else 'y'}"],
                      big=f"§l{money.exact(sum(c['balance'] for c in cos))}")
            page.section("Companies")
            page.card(rows=[(ui.button(c["name"], f"{money.exact(c['balance'])} · ${c['ticker']}"), "textures/ui/gsmp_mi_users",
                             lambda p, c=c: self.ask(p, "GET", f"/api/bank/company/{c['id']}", None, lambda p2, x: self.company_page(p2, x, d)))
                            for c in cos])
        else:
            page.card(lines=["§fYou don't run a company yet.", "§7Start one in Biz. Its sales, invoices and payroll go through its own account here."])
        self.tab_bar(page, "business")
        player.send_form(form)

    def company_bank_page(self, player, x, again):
        co = x["company"]
        form = ActionForm(title=ui.app_title("bank", "Business bank"), content=ui.page([ui.intro(f"Where {co['name']} banks"),
                                                                        "§7The account moves there with its money and number."]))
        for b in x.get("banks") or []:
            sub = "Main bank" if b.get("primary") else "Bank"
            if x.get("bank") and x["bank"]["id"] == b["id"]:
                sub = "Its bank now"
            form.add_button(ui.button(b["name"], sub), icon="textures/ui/gsmp_mi_coins",
                            on_click=lambda p, b=b: self.act(p, f"/api/bank/company/{co['id']}/bank", {"bank": b["id"]}, again))
        ui.back(form, again)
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
        banked = x.get("banked", True) or co.get("institution")
        if not banked:
            lines.append("§cNo bank yet: this business can't take any money (sales, invoices, payments) until it opens an account at a bank.")
        elif x.get("bank"):
            lines.append(ui.kv("Bank", x["bank"]["name"]))
        lines.append("§7Business loans and profit sharing: galaxymc.us #Bank > Business.")
        form = ActionForm(title=ui.app_title("bank", co["name"]), content=ui.page(lines))
        cid = co["id"]
        again = lambda p: self.ask(p, "GET", f"/api/bank/company/{cid}", None, lambda p2, y: self.company_page(p2, y, d))
        if co.get("founder") and not co.get("institution") and x.get("banks"):
            form.add_button(ui.button("Choose a bank" if not banked else "Change bank", "Where the business account is"), icon="textures/ui/gsmp_mi_coins",
                            on_click=lambda p: self.company_bank_page(p, x, again))
        if banked:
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
        player.send_form(ModalForm(title=ui.app_title("bank", "Add money" if direction == "in" else "Take out"),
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
        form = ActionForm(title=ui.app_title("bank", "Contracts"), content=ui.page([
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
        form = ActionForm(title=ui.app_title("bank", c["title"][:40]), content=ui.page(lines))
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
        player.send_form(ModalForm(title=ui.app_title("bank", "Mark finished"), controls=[TextInput("Note for the company (optional)", "Where it is")],
                                   submit_button="Send", on_submit=submit))

    def reject_form(self, player, cid):
        def submit(p, data):
            try:
                reason = str(json.loads(data)[0] or "")[:300]
            except (TypeError, ValueError, IndexError):
                return
            self.act(p, f"/api/bank/contracts/{cid}/review", {"approve": False, "reason": reason}, self.contracts)
        player.send_form(ModalForm(title=ui.app_title("bank", "Needs more work"), controls=[TextInput("What still needs doing", "The roof isn't finished")],
                                   submit_button="Send back", on_submit=submit))
