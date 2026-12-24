"""/business: Galaxy Business in game (2.114).

The same companies as Galaxy Business on galaxymc.us (biz.galaxymc.us): every page and action is asked from the website
(POST /api/plugin/biz), which runs its own Business route for the player, so the rules, limits, fees and money checks are
exactly the website's. The player must have linked their account.

Pages:
  Business          your companies (with what needs you), start one, browse the market
  Company           price, your shares and role; buy or sell shares; jobs; the team; applications; pay wages; invite
  Team              employees with title and wage; the Founder hires, changes a wage or title, or lets someone go
The bigger tools (invoices, the store, gigs, analytics) stay on biz.galaxymc.us.
"""
import json
import threading

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui
from endstone_galaxylink.safety import alive

WEB = "biz.galaxymc.us"
INDUSTRIES = [("other", "Other"), ("mining", "Mining"), ("farming", "Farming"), ("building", "Construction"), ("retail", "Retail"),
              ("food", "Food and restaurants"), ("tech", "Technology"), ("gaming", "Gaming"), ("finance", "Finance"),
              ("mall", "Mall"), ("factory", "Manufacturing"), ("hotel", "Hotels"), ("entertainment", "Entertainment"),
              ("fuel", "Gas stations"), ("insurance", "Insurance")]
SEED_MIN, SEED_MAX = 40_000, 5_000_000          # $400 to $50,000 to start a company (public/js/stock-math.js)
MAX_WAGE = 500_000                              # $5,000 per payday
ROLE = {"founder": "Founder", "cofounder": "Co-Founder", "employee": "Employee", "shareholder": "Shareholder"}


# The kinds of companies (public/js/entity-math.js): key, name, filing fee, does the government approve it first, one line
ENTITIES = [("sole", "Sole proprietorship", 10_000, False, "Just you and up to 2 employees. Starts right away."),
            ("llc", "LLC", 50_000, True, "A real company with members you invite. The government approves it first."),
            ("corp", "Corporation", 200_000, True, "Sells shares to everyone on the stock market. The government approves it first.")]
KIND = {k: name for k, name, *_ in ENTITIES}


def pct(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return ""
    colour = "§a+" if x > 0.0005 else "§c" if x < -0.0005 else "§7"
    return f"{colour}{x * 100:.1f}%§r"


def whole(text, low=1, high=10_000):
    try:
        n = int(str(text).strip().replace(",", ""))
    except (TypeError, ValueError):
        return None
    return n if low <= n <= high else None


class Business:
    def __init__(self, plugin):
        self.plugin = plugin
        self.last_get = {}   # player uuid -> the last page they asked the website for (for "Try again")

    # ---------- the website ----------
    def ask(self, player, method, path, data, done, busy=True, place=None):
        """Runs a Business route for this player on a background thread; done(p, answer) runs on the main thread with a
        fresh player object (skipped if they left). answer is the website's JSON: {ok, ...} or {ok: False, error}."""
        uid = player.unique_id
        if method == "GET":   # so a "Try again" button can ask again
            self.last_get[str(uid)] = (method, path, data, done, place)
        if busy:
            ui.say(player, "info", "Loading...")

        def work():
            try:
                body = {"uuid": str(uid), "method": method, "path": path, "data": data or {}}
                if place:   # where they stand: an ATM or a bank branch (bank.py)
                    body["place"] = place
                status, answer = self.plugin._request("/api/plugin/biz", body)
                if status != 200 and not answer.get("error"):
                    answer = {"ok": False, "error": "The website didn't answer. Try again in a moment."}
            except Exception:
                answer = {"ok": False, "error": "The website didn't answer. Try again in a moment."}

            def back():
                p = alive(self.plugin, uid)
                if p is not None:
                    done(p, answer)
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=work, daemon=True).start()

    def failed(self, player, answer):
        """Shows the website's error. True if there was one. 2.192: not linked, or the website didn't answer, gets a page
        (in the phone) with what to do, instead of a chat line and a closed phone."""
        if answer.get("ok", True) and answer.get("linked") is not False:
            return False
        err = str(answer.get("error") or "")
        if answer.get("linked") is False or "link your account" in err.lower():
            self.problem(player, "link")
        elif "didn't answer" in err or "try again in a moment" in err.lower():
            self.problem(player, "offline", err)
        else:
            ui.say(player, "bad", err or "That didn't work. Try again.")
        return True

    def problem(self, player, kind, text=""):
        """A page for when an app can't open: link your account first, or the website isn't answering."""
        link = kind == "link"
        form = ActionForm(title=ui.app_title("phone", "Link account" if link else "No connection"),
                          content="It takes a minute" if link else "The website didn't answer")
        page = ui.Page(form)
        if link:
            page.card(["§fThis app needs your", "§fgalaxymc.us account.", "§7Link it once, with a phone", "§7or a computer."])
            welcome = getattr(self.plugin, "welcome", None)
            if welcome is not None:
                phone = getattr(self.plugin, "phone", None)
                page.primary("Link my account", lambda p: welcome.open_link(p, back=phone.home if phone is not None else None))
        else:
            page.card(["§fThe website didn't answer.", "§7It may be busy or restarting.", "§7Try again in a moment."])
            last = self.last_get.get(str(player.unique_id))
            if last is not None:
                method, path, data, done, place = last
                page.primary("Try again", lambda p: self.ask(p, method, path, data, done, place=place))
        phone = getattr(self.plugin, "phone", None)
        if phone is not None:
            page.row("Phone home", "textures/ui/gsmp_mi_phone", phone.home)
        player.send_form(form)

    def act(self, player, path, data, then=None):
        """A POST that changes something: says the result, then opens `then(p)` (usually the page it came from)."""
        def done(p, answer):
            if self.failed(p, answer):
                return
            ui.say(p, "good", answer.get("message") or "Done.")
            if then:
                then(p)
        self.ask(player, "POST", path, data, done)

    # ---------- /business ----------
    def command(self, player, args):
        if args and str(args[0]).lower() == "build":   # from Search: Build jobs
            return self.plugin.construction.open(player)
        self.open(player)

    def open(self, player):
        self.ask(player, "GET", "/api/stocks", None, self.home)

    def home(self, player, data):
        if self.failed(player, data):
            return
        me, rules = data.get("me") or {}, data.get("rules") or {}
        companies = data.get("companies") or []
        mine = [c for c in companies if c.get("role")]
        invited = [c for c in companies if c.get("invited") and not c.get("role")]
        port = data.get("portfolio") or {}
        # 2.189: laid out like the Companies page of biz.galaxymc.us
        form = ActionForm(title=ui.app_title("biz", "Companies", "money"), content="Your companies, jobs and shares")
        page = ui.Page(form)
        hero = ["§l§fMy business", f"§7Balance  §f§l{money.fmt(int(me.get('balance') or 0))}"]
        if port.get("positions"):
            pnl = int(port.get("pnl") or 0)
            hero.append(f"§7Shares  §f§l{money.fmt(int(port.get('value') or 0))}§r {'§a+' if pnl >= 0 else '§c'}{money.fmt(pnl)}")
        todo = sum(int((c.get("todo") or {}).get("applications") or 0) for c in mine)
        if todo:
            hero.append(f"§c●§r §f§l{todo} applicant{'s' if todo != 1 else ''}")
        page.hero(hero)
        limit, have = rules.get("maxCompanies"), int(rules.get("companies") or 0)
        can_start = limit is None or have < int(limit)
        others = [c for c in companies if not c.get("role")]
        ind = getattr(self.plugin, "industry", None)
        build = getattr(self.plugin, "construction", None)
        signs = getattr(self.plugin, "logosigns", None)
        if can_start and mine:   # with no company yet, the big Start button below is the only one
            page.quick("Start", "plus", self.found_form)
        if ind is not None:
            page.quick("Jobs", "briefcase", ind.find_job)
        page.quick("Browse", "search", lambda p: self.browse(p, others))
        if build is not None:
            page.quick("Build", "house", build.open)
        page.section("My companies")
        if mine:
            page.card(rows=[(ui.button(f"{c['name']} ({c['ticker']})", self.badge(c)), "textures/ui/gsmp_mi_coins",
                             lambda p, cid=c["id"]: self.company(p, cid)) for c in mine])
        else:
            page.card(lines=["§7You don't run or work at a company yet. Start one, or find a job."])
        if can_start:
            room = "" if limit is None else f" ({have} of {limit} used)"
            page.primary(f"+ Start a company{room}", self.found_form)
        more = []
        regs = getattr(self.plugin, "registers", None)
        if regs is not None:
            carry, orders = regs.courier_orders(player.xuid), regs.customer_orders(player.xuid)
            if carry or orders:
                bits = ([f"{len(carry)} to hand over"] if carry else []) + ([f"{len(orders)} on the way to you"] if orders else [])
                more.append((ui.button("Deliveries", " · ".join(bits)), "textures/ui/gsmp_mi_send", lambda p: regs.my_orders(p, back=self.open)))
        fashion = getattr(self.plugin, "fashion", None)
        if fashion is not None and mine:
            more.append((ui.button("Seasonal Fashion", f"Stock the {fashion.name()} collection"), "textures/ui/gsmp_mi_shirt", fashion.stock_start))
        if invited:
            more.append((ui.button("Invites", f"{len(invited)} compan{'ies' if len(invited) != 1 else 'y'} invited you"), "textures/ui/gsmp_mi_users",
                         lambda p: self.browse(p, others)))
        if more:
            page.section("More")
            page.card(rows=more)
        tabs = [("home", "Home", "building", self.open), ("browse", "Browse", "search", lambda p: self.browse(p, others))]
        if ind is not None:
            tabs.insert(1, ("jobs", "Jobs", "briefcase", ind.find_job))
        if build is not None:
            tabs.append(("build", "Build", "house", build.open))
        if signs is not None:
            tabs.append(("signs", "Logos", "file-text", signs.shop))
        ui.close(form)
        page.tabs(tabs[:5], "home")
        player.send_form(form)

    @staticmethod
    def badge(c):
        bits = [ROLE.get(c.get("role"), "")]
        if c.get("role") == "employee" and c.get("title"):
            bits = [c["title"]]
        todo = c.get("todo") or {}
        if todo.get("applications"):
            bits.append(f"§6{todo['applications']} applicant{'s' if todo['applications'] != 1 else ''}§8")
        if todo.get("payday"):
            bits.append("§6payday ready§8")
        if not todo:
            bits.append(f"{money.fmt(int(c.get('price') or 0))}/share")
        return " · ".join(b for b in bits if b)

    def browse(self, player, others):
        others = sorted(others, key=lambda c: (not c.get("invited"), -float(c.get("marketCap") or 0)))
        form = ActionForm(title=ui.app_title("biz", "Browse businesses", "money"),
                          content=ui.intro("The biggest companies first. Tap one to see its jobs or buy shares." if others else "No other companies yet. Start the first one!"))
        for c in others[:40]:
            sub = ("§6Invited you§8 · " if c.get("invited") else "") + f"{money.fmt(int(c.get('price') or 0))} {pct(c.get('change24'))}§8 · by {c.get('owner', '?')}"
            form.add_button(ui.button(f"{c['name']} ({c['ticker']})", sub), on_click=lambda p, cid=c["id"]: self.company(p, cid))
        ui.back(form, self.open)
        player.send_form(form)

    # ---------- one company ----------
    def company(self, player, cid):
        def got_list(p, data):
            if self.failed(p, data):
                return
            c = next((x for x in data.get("companies") or [] if int(x.get("id", 0)) == int(cid)), None)
            if c is None:
                return ui.say(p, "bad", "That company isn't on the market any more.")
            self.ask(p, "GET", f"/api/stocks/{cid}/business", None, lambda p2, biz: self.company_page(p2, c, biz, data), busy=False)
        self.ask(player, "GET", "/api/stocks", None, got_list)

    def company_page(self, player, c, biz, market):
        if self.failed(player, biz):
            return
        cid, role = int(c["id"]), c.get("role")
        lead = role in ("founder", "cofounder")
        held = c.get("held") or {}
        jobs = biz.get("jobs") or []
        apps = biz.get("applications") or []
        team = biz.get("team") or []
        lines = [ui.intro(c.get("description") or f"A {'shop' if c.get('kind') == 'shop' else 'company'} run by {c.get('owner', '?')}.")]
        entity = c.get("entity")
        rows = ([ui.kv("Kind", KIND[entity] + (f" · No. {c['entityNumber']}" if c.get("entityNumber") else ""))] if entity in KIND else []) + [ui.kv("Share price", f"{money.fmt(int(c.get('price') or 0))}  {pct(c.get('change24'))}"),
                ui.kv("Company value", money.fmt(int(c.get("marketCap") or 0))),
                ui.kv("Team", f"{len(team) + 1} (Founder {biz.get('founder') or c.get('owner', '?')})")]
        if role:
            rows.insert(0, ui.kv("You are", c.get("title") if role == "employee" and c.get("title") else ROLE.get(role, role)))
        if held.get("shares"):
            rows.append(ui.kv("Your shares", f"{held['shares']}  worth {money.fmt(int(held.get('value') or 0))}"))
        lines.append("\n".join(rows))
        form = ActionForm(title=ui.app_title("biz", f"{c['name']} ({c['ticker']})", "money"), content=ui.page(lines))
        if lead:
            form.add_button(ui.button("Team", f"{len(team)} employee{'s' if len(team) != 1 else ''} · hire, wages"), icon="textures/ui/gsmp_mi_users",
                            on_click=lambda p: self.team(p, c))
        if role == "founder":
            ready = (c.get("todo") or {}).get("payday")
            form.add_button(ui.button("§6Pay wages" if ready else "Wages", "Payday is ready" if ready else "Payday and automatic payday"),
                            icon="textures/ui/gsmp_mi_coins", on_click=lambda p: self.payroll(p, c))
        ind = getattr(self.plugin, "industry", None)
        build = getattr(self.plugin, "construction", None)
        if build is not None and role and c.get("industry") == "building":
            form.add_button(ui.button("Build jobs", "Open jobs, your plans and stages"), icon="textures/ui/gsmp_mi_bricks", on_click=build.open)
        if ind is not None and role in ("founder", "cofounder", "employee"):
            form.add_button(ui.button("Goods", "Warehouse, factories, wholesale"), icon="textures/ui/gsmp_mi_build", on_click=lambda p: ind.goods(p, c))
        if ind is not None and lead:
            form.add_button(ui.button("Licenses", "Business licenses and permits"), icon="textures/ui/gsmp_mi_license", on_click=lambda p: ind.licenses(p, c))
            form.add_button(ui.button("Locations", "Branches and franchises"), icon="textures/ui/gsmp_mi_map", on_click=lambda p: ind.locations(p, c))
        if ind is not None and not role and biz.get("franchiseOpen"):
            form.add_button(ui.button("Open a franchise", "Run your own company under this brand"), icon="textures/ui/gsmp_mi_business", on_click=lambda p: ind.open_franchise(p, c))
        regs = getattr(self.plugin, "registers", None)
        if regs is not None and regs.delivery_goods(cid):
            form.add_button(ui.button("Order for delivery", "A courier brings it to you"), icon="textures/ui/gsmp_mi_send",
                            on_click=lambda p: regs.order_menu(p, cid, back=lambda p2: self.company(p2, cid)))
        gov = getattr(self.plugin, "gov", None)
        if lead and entity and gov is not None:
            form.add_button(ui.button("Reports and taxes", "§cSales are stopped: file now" if c.get("salesStopped") else "What it files with the government"), icon="textures/ui/gsmp_mi_gavel",
                            on_click=lambda p: gov.company(p, cid))
        if apps:
            form.add_button(ui.button(f"Applications ({len(apps)})", "Hire or decline"), icon="textures/ui/gsmp_mi_mail", on_click=lambda p: self.applications(p, c, apps))
        if jobs and biz.get("canApply"):
            form.add_button(ui.button(f"Jobs ({len(jobs)})", "Apply to work here"), icon="textures/ui/gsmp_mi_write", on_click=lambda p: self.jobs(p, c, jobs))
        if entity != "sole" and (entity != "llc" or role or c.get("invited")):   # only a corporation sells shares to everyone
            form.add_button(ui.button("Buy shares", f"About {money.fmt(int(c.get('price') or 0))} each, plus 2%"), icon="textures/ui/gsmp_mi_add",
                            on_click=lambda p: self.trade_form(p, c, "buy"))
        if held.get("shares"):
            form.add_button(ui.button("Sell shares", f"You have {held['shares']}"), icon="textures/ui/gsmp_mi_trash", on_click=lambda p: self.trade_form(p, c, "sell"))
        if lead and entity != "sole" and (c.get("visibility") == "private" or entity == "llc"):
            form.add_button(ui.button("Invite a player", "Invited people can own a share"), icon="textures/ui/gsmp_mi_invite",
                            on_click=lambda p: self.invite_form(p, c))
        if (market.get("me") or {}).get("canStaff"):
            form.add_button(ui.button("Settings (staff)", f"{'Shop' if c.get('kind') == 'shop' else 'Company'} · {'private' if c.get('visibility') == 'private' else 'public'} · no fees"),
                            icon="textures/ui/gsmp_mi_settings", on_click=lambda p: self.staff_settings(p, c))
        ui.back(form, self.open)
        player.send_form(form)

    def trade_form(self, player, c, side):
        cid = int(c["id"])
        have = int((c.get("held") or {}).get("shares") or 0)
        most = have if side == "sell" else int(c.get("maxBuy") or 100)
        if most < 1:
            return ui.say(player, "warn", "No shares can be bought right now.")

        def submit(p, data):
            try:
                k = whole(json.loads(data)[0], 1, most)
            except (ValueError, IndexError):
                return
            if k is None:
                return ui.say(p, "bad", f"Type a number from 1 to {most}.")
            self.act(p, f"/api/stocks/{cid}/{side}", {"shares": k}, lambda p2: self.company(p2, cid))
        verb = "Buy" if side == "buy" else "Sell"
        hint = (f"About {money.fmt(int(c.get('price') or 0))} a share, plus a 2% fee. The price rises as you buy." if side == "buy"
                else f"You have {have}. The price falls a little as you sell, and there's a 2% fee.")
        player.send_form(ModalForm(title=ui.app_title("biz", f"{verb} {c['ticker']} shares", "money"),
                                   controls=[TextInput(f"{hint}\n\nHow many shares? (1 to {most})", "e.g. 10", "")],
                                   submit_button=verb, on_submit=submit, on_close=lambda p: self.company(p, cid)))

    def jobs(self, player, c, jobs):
        cid = int(c["id"])
        form = ActionForm(title=ui.app_title("biz", f"Jobs at {c['name']}", "money"), content=ui.intro("Tap a job to apply. The Founder decides."))
        for j in jobs:
            if j.get("applied"):
                sub = f"You applied · {j['applied']}"
            else:
                sub = (f"{money.fmt(int(j.get('wage') or 0))} per payday" if j.get("wage") else "No wage set") + (f" · {j['description']}" if j.get("description") else "")
            form.add_button(ui.button(j["title"], sub), on_click=lambda p, j=j: self.apply_form(p, c, j) if not j.get("applied") else ui.say(p, "info", "You already applied for this job."))
        ui.back(form, lambda p: self.company(p, cid))
        player.send_form(form)

    def apply_form(self, player, c, job):
        cid = int(c["id"])
        ind = getattr(self.plugin, "industry", None)
        if ind is not None:   # the job's short form (its questions), then the message
            return ind.apply_form(player, cid, job)

        def submit(p, data):
            try:
                msg = str(json.loads(data)[0] or "").strip()[:140]
            except (ValueError, IndexError):
                return
            self.act(p, f"/api/stocks/{cid}/jobs/apply", {"id": job["id"], "message": msg}, lambda p2: self.company(p2, cid))
        player.send_form(ModalForm(title=ui.app_title("biz", f"Apply: {job['title']}", "money"),
                                   controls=[TextInput("A short message for the Founder (optional)", "e.g. I mine every day and have a farm", "")],
                                   submit_button="Apply", on_submit=submit))

    def applications(self, player, c, apps):
        cid = int(c["id"])
        form = ActionForm(title=ui.app_title("biz", "Applications", "money"), content=ui.intro(f"{len(apps)} waiting for {c['name']}."))
        for a in apps:
            form.add_button(ui.button(a["name"], f"{a.get('job', '')}" + (f" · {a['message']}" if a.get("message") else "")),
                            on_click=lambda p, a=a: self.application(p, c, a))
        ui.back(form, lambda p: self.company(p, cid))
        player.send_form(form)

    def application(self, player, c, a):
        cid = int(c["id"])
        text = [ui.intro(f"{a['name']} wants to work as {a.get('job', 'an employee')}.")]
        if a.get("message"):
            text.append(f"§f\"{a['message']}\"")
        for x in a.get("answers") or []:
            text.append(f"§7{x.get('q', '')}§r\n§f{x.get('a', '')}")
        form = ActionForm(title=ui.app_title("biz", a["name"], "money"), content=ui.page(text))
        form.add_button(ui.button("§aHire", f"As {a.get('job', 'an employee')}"), icon="textures/ui/gsmp_mi_check",
                        on_click=lambda p: self.act(p, f"/api/stocks/{cid}/applications/decide", {"id": a["id"], "accept": True}, lambda p2: self.company(p2, cid)))
        form.add_button(ui.button("§cDecline"), icon="textures/ui/gsmp_mi_close",
                        on_click=lambda p: self.act(p, f"/api/stocks/{cid}/applications/decide", {"id": a["id"], "accept": False}, lambda p2: self.company(p2, cid)))
        ui.back(form, lambda p: self.company(p, cid))
        player.send_form(form)

    def payroll(self, player, c):
        cid = int(c["id"])

        def got(p, m):
            if self.failed(p, m):
                return
            staff = [e for e in m.get("employees") or [] if int(e.get("wage") or 0) > 0]
            total = sum(int(e["wage"]) for e in staff)
            auto = bool((m.get("payroll") or {}).get("auto"))
            lines = [ui.intro("Wages come out of your own balance. Payday can run once a day"
                              + (", and runs by itself (automatic payday is on)." if auto else ". Turn on automatic payday to pay wages by themselves every day."))]
            lines.append("\n".join(ui.kv(e["name"], money.fmt(int(e["wage"]))) for e in staff) or "§7Nobody has a wage yet.")
            lines.append(ui.kv("Total", money.fmt(total)))
            form = ActionForm(title=ui.app_title("biz", "Pay wages", "money"), content=ui.page(lines))
            if total:
                form.add_button(ui.button(f"§aPay {money.fmt(total)}", f"To {len(staff)} employee{'s' if len(staff) != 1 else ''}"), icon="textures/ui/gsmp_mi_check",
                                on_click=lambda p2: self.act(p2, f"/api/stocks/{cid}/payroll", {}, lambda p3: self.company(p3, cid)))
            form.add_button(ui.button("Turn off automatic payday" if auto else "Turn on automatic payday",
                                      "Wages pay by themselves every day" if not auto else "Run payday yourself"),
                            icon="textures/ui/gsmp_mi_timer", on_click=lambda p2: self.act(p2, f"/api/stocks/{cid}/autopay", {"on": not auto}, lambda p3: self.payroll(p3, c)))
            ui.back(form, lambda p2: self.company(p2, cid))
            p.send_form(form)
        self.ask(player, "GET", f"/api/stocks/{cid}/manage", None, got)

    def invite_form(self, player, c):
        cid = int(c["id"])

        def submit(p, data):
            try:
                name = str(json.loads(data)[0] or "").strip()[:32]
            except (ValueError, IndexError):
                return
            if not name:
                return
            self.act(p, f"/api/stocks/{cid}/invites", {"name": name}, lambda p2: self.company(p2, cid))
        player.send_form(ModalForm(title=ui.app_title("biz", "Invite a player", "money"),
                                   controls=[TextInput("Their gamertag (they must have joined GalaxySMP before)", "Gamertag", "")],
                                   submit_button="Invite", on_submit=submit))

    # ---------- the team ----------
    def team(self, player, c):
        cid = int(c["id"])

        def got(p, m):
            if self.failed(p, m):
                return
            emps = m.get("employees") or []
            founder = bool(m.get("isFounder"))
            limits = m.get("limits") or {}
            pay = sum(int(e.get("wage") or 0) for e in emps)
            lines = [ui.intro("The Founder hires people and sets their wages." if not founder else "Tap someone to change their job or wage."),
                     "\n".join([ui.kv("Employees", f"{len(emps)} of {limits.get('employees', '?')}"), ui.kv("Wages per payday", money.fmt(pay))])]
            form = ActionForm(title=ui.app_title("biz", f"{c['name']} team", "money"), content=ui.page(lines))
            if founder:
                form.add_button(ui.button("Hire a player", "Give them a job title and a wage"), icon="textures/ui/gsmp_mi_add",
                                on_click=lambda p2: self.employee_form(p2, c, None))
            for e in emps:
                sub = f"{e.get('title') or 'Employee'} · " + (f"{money.fmt(int(e['wage']))} per payday" if e.get("wage") else "no wage")
                form.add_button(ui.button(e["name"], sub), on_click=(lambda p2, e=e: self.employee(p2, c, e)) if founder else None)
            ui.back(form, lambda p2: self.company(p2, cid))
            p.send_form(form)
        self.ask(player, "GET", f"/api/stocks/{cid}/manage", None, got)

    def employee(self, player, c, e):
        form = ActionForm(title=ui.app_title("biz", e["name"], "money"),
                          content=ui.page([ui.intro(f"Works at {c['name']}."), "\n".join([ui.kv("Job", e.get("title") or "Employee"),
                                                                                         ui.kv("Wage", money.fmt(int(e.get("wage") or 0)) + " per payday")])]))
        form.add_button(ui.button("Change job or wage"), icon="textures/ui/gsmp_mi_edit", on_click=lambda p: self.employee_form(p, c, e))
        form.add_button(ui.button("§cLet them go"), icon="textures/ui/gsmp_mi_trash", on_click=lambda p: self.fire_confirm(p, c, e))
        ui.back(form, lambda p: self.team(p, c))
        player.send_form(form)

    def fire_confirm(self, player, c, e):
        cid = int(c["id"])
        form = ActionForm(title=ui.app_title("biz", "§cLet " + e["name"] + " go?"), content=ui.intro(f"They stop working at {c['name']} and get no more wages."))
        form.add_button("§c§lYes, let them go", icon="textures/ui/gsmp_mi_trash",
                        on_click=lambda p: self.act(p, f"/api/stocks/{cid}/employees/remove", {"name": e["name"]}, lambda p2: self.team(p2, c)))
        ui.back(form, lambda p: self.employee(p, c, e), "No, keep them")
        player.send_form(form)

    def employee_form(self, player, c, e):
        cid = int(c["id"])

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            name = e["name"] if e else str(v[0] or "").strip()[:32]
            title, wage_text = (v[0], v[1]) if e else (v[1], v[2])
            wage = 0 if not str(wage_text or "").strip() or str(wage_text).strip() == "0" else money.parse(wage_text)
            if not name:
                return ui.say(p, "bad", "Type their gamertag.")
            if wage is None or wage > MAX_WAGE:
                return ui.say(p, "bad", f"A wage is a number like 250 or 1.5k, up to {money.fmt(MAX_WAGE)}.")
            self.act(p, f"/api/stocks/{cid}/employees", {"name": name, "title": str(title or "Employee").strip()[:24] or "Employee", "wage": wage},
                     lambda p2: self.team(p2, c))
        controls = [] if e else [TextInput("Gamertag (they must have joined GalaxySMP before)", "Gamertag", "")]
        controls += [TextInput("Job title (shop jobs: Cashier, Stocker, Security, Delivery)", "e.g. Cashier", (e or {}).get("title") or ""),
                     TextInput(f"Wage per payday in $ (0 to {money.fmt(MAX_WAGE)}). You pay it when you run payday.", "e.g. 250",
                               str(int((e or {}).get("wage") or 0) // 100) if e else "")]
        player.send_form(ModalForm(title=ui.app_title("biz", f"Change {e['name']}" if e else "Hire a player", "money"), controls=controls,
                                   submit_button="Save" if e else "Hire", on_submit=submit))

    # ---------- staff: any company's settings ----------
    KINDS = [("company", "Company"), ("shop", "Shop")]
    VISIBILITY = [("public", "Public: anyone can see it and buy shares"), ("private", "Private: only members and invited people")]

    def staff_settings(self, player, c):
        """Staff (and the owner) change any company's name, type, visibility, industry and description, with no filing fees.
        The website checks the rank; the owners see "Staff" in their company log."""
        def at(pairs, key, default):
            keys = [k for k, _ in pairs]
            return keys.index(key) if key in keys else keys.index(default)

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            pick = lambda pairs, i: pairs[int(i or 0)][0] if 0 <= int(i or 0) < len(pairs) else pairs[0][0]
            body = {"ticker": c["ticker"], "name": str(v[0] or "").strip() or c["name"], "kind": pick(self.KINDS, v[1]),
                    "visibility": pick(self.VISIBILITY, v[2]), "industry": pick(INDUSTRIES, v[3]), "description": str(v[4] or "").strip()}
            self.act(p, "/api/biz/admin/company", body, lambda p2: self.company(p2, c["id"]))
        player.send_form(ModalForm(title=ui.app_title("biz", f"{c['name']} settings", "money"), controls=[
            TextInput("Name", "3 to 28 characters", c.get("name") or ""),
            Dropdown("Type", [l for _, l in self.KINDS], at(self.KINDS, c.get("kind"), "company")),
            Dropdown("Visibility", [l for _, l in self.VISIBILITY], at(self.VISIBILITY, c.get("visibility"), "public")),
            Dropdown("Industry", [l for _, l in INDUSTRIES], at(INDUSTRIES, c.get("industry"), "other")),
            TextInput("Description", "Up to 200 characters", c.get("description") or ""),
        ], submit_button="Save", on_submit=submit))

    # ---------- starting a company ----------
    def found_form(self, player):
        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            entity = ENTITIES[max(0, min(len(ENTITIES) - 1, int(v.pop(0) or 0)))][0]
            name, ticker = str(v[0] or "").strip()[:28], str(v[1] or "").strip().upper()
            seed = money.parse(v[4])
            if len(name) < 3:
                return ui.say(p, "bad", "The name needs at least 3 characters.")
            if not (3 <= len(ticker) <= 5 and ticker.isalpha() and ticker.isascii()):
                return ui.say(p, "bad", "The ticker is 3 to 5 letters, like GLXY.")
            if seed is None or not (SEED_MIN <= seed <= SEED_MAX):
                return ui.say(p, "bad", f"Put in between {money.fmt(SEED_MIN)} and {money.fmt(SEED_MAX)} to start.")
            plan = {"entity": entity, "name": name, "ticker": ticker, "kind": "shop" if int(v[2] or 0) == 1 else "company",
                    "industry": INDUSTRIES[max(0, min(len(INDUSTRIES) - 1, int(v[3] or 0)))][0], "seed": seed,
                    "visibility": "private" if int(v[5] or 0) == 1 else "public", "description": str(v[6] or "").strip()[:200]}
            self.found_confirm(p, plan)
        player.send_form(ModalForm(title=ui.app_title("biz", "Start a business", "money"), controls=[
            Dropdown("Kind of company\n" + "\n".join(f"§f{n}§7: {about}§r" for _, n, _, _, about in ENTITIES), [f"{n} ({money.fmt(f)})" for _, n, f, _, _ in ENTITIES], 0),
            TextInput("Name (3 to 28 characters)", "e.g. Diamond Diggers", ""),
            TextInput("Short code: 3 to 5 letters", "e.g. DIGS", ""),
            Dropdown("What is it?", ["A company", "A shop"], 0),
            Dropdown("Industry", [label for _, label in INDUSTRIES], 0),
            TextInput(f"Starting money ({money.fmt(SEED_MIN)} to {money.fmt(SEED_MAX)}). It goes into the company and sets the share price.", "e.g. 2k", ""),
            Dropdown("Who can see it?", ["Everyone (public)", "Only people I invite (private)"], 0),
            TextInput("Short description (optional)", "What does your business do?", ""),
        ], submit_button="Next", on_submit=submit))

    def found_confirm(self, player, plan):
        _, kind, fee, waits, _ = next(e for e in ENTITIES if e[0] == plan["entity"])
        lines = [ui.intro("Check the details. The money comes out of your balance."),
                 "\n".join([ui.kv("Name", f"{plan['name']} ({plan['ticker']})"), ui.kv("Kind", kind), ui.kv("Type", "Shop" if plan["kind"] == "shop" else "Company"),
                            ui.kv("Industry", dict(INDUSTRIES)[plan["industry"]]), ui.kv("Visible to", "Everyone" if plan["visibility"] == "public" else "Invited people"),
                            ui.kv("Starting money", money.fmt(plan["seed"])), ui.kv("Filing fee", money.fmt(fee)), ui.kv("You pay", money.fmt(plan["seed"] + fee))]),
                 "§7Your money is held until the government answers. You get all of it back if they say no." if waits else "§7It opens right away. Every 30 days it files a report and its income tax."]
        form = ActionForm(title=ui.app_title("biz", "Start a business", "money"), content=ui.page(lines))
        form.add_button(ui.button(f"§a{'Send it' if waits else 'Start it'} for {money.fmt(plan['seed'] + fee)}"), icon="textures/ui/gsmp_mi_check",
                        on_click=lambda p: self.act(p, "/api/stocks", plan, self.open))
        ui.back(form, self.found_form, "Change something")
        player.send_form(form)
