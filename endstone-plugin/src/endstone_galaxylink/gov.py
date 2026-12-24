"""The government in game (2.164): /government (or /gov), and NPCs with the "Government" action.

Everything is decided by the website (src/routes/government.js), through the same routes the Government app
uses (POST /api/plugin/biz, see business.py):

  Agencies    what each one does, ask for a paper (a person there approves it), GPS to its office.
  Laws        the laws in force, and voting on new ones.
  Petitions   start one, sign one, read the answers.
  My papers   what you asked for, with the numbers that prove they're real. Check a paper: type a number.
  My ID       your ID, license, cars and fines (the Government app shows the same).
  Companies   file a company's report and income tax; officials approve new companies.
  Jobs        apply for an agency's open jobs.
  At work     people who work at an agency answer requests; its director can open or close it, set the office where they stand,
              hire people and pay them; officials open new agencies and write laws.

The website also sends the open agencies and the laws with the bank's card refresh (bank.py): `info`. Police pick a law from it
when they write a fine, and an NPC named like an agency opens that agency.
"""
import json
import re

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

ICON = "textures/ui/gsmp_mi_"
API = "/api/government"
STATUS = {"pending": "§6waiting§r", "approved": "§aapproved§r", "denied": "§cdenied§r", "expired": "§7expired§r", "revoked": "§ctaken back§r",
          "withdrawn": "§7withdrawn§r", "accepted": "§aaccepted§r", "declined": "§cdeclined§r", "open": "§6open§r", "valid": "§avalid§r"}
STANDING = {"ok": "§aIn good standing§r", "open": "§6Filing open§r", "due": "§6Filing due§r", "late": "§cLate§r", "stopped": "§cSales stopped§r"}
# the same kinds as AGENCY_KINDS in public/js/gov-math.js: (key, what it does, a name)
KINDS = [("dmv", "Motor vehicles (DMV)", "Department of Motor Vehicles"), ("police", "Police", "Police Department"), ("fire", "Fire department", "Fire Department"),
         ("courts", "Courts", "Supreme Court"), ("school", "Education", "Department of Education"),
         ("airport", "Aviation", "Aviation Authority"), ("licensing", "Business licensing", "Business Bureau"),
         ("utilities", "Power and water", "Power and Water Department"), ("housing", "Housing", "Housing Department"),
         ("works", "Public works", "Department of Public Works"), ("parks", "Parks", "Parks Department"),
         ("custom", "Something else", "")]
CATEGORIES = [("traffic", "Traffic"), ("safety", "Safety"), ("property", "Property"), ("business", "Business"), ("public", "Public places"), ("other", "Other")]
VOTE_DAYS = (1, 2, 3, 5, 7)


def plain(text):
    """A name without colours or symbols, for matching an NPC with an agency."""
    return re.sub(r"[^a-z0-9]+", " ", re.sub(r"§.", "", str(text)).lower()).strip()


def values(data, n):
    """What was typed in a form, or None when it's broken."""
    try:
        v = json.loads(data)
    except (TypeError, ValueError):
        return None
    return v if isinstance(v, list) and len(v) >= n else None


def cents_of(text):
    """'$1,250.50' -> 125050; empty is 0; None when it isn't money."""
    t = str(text or "").replace("$", "").replace(",", "").strip()
    if not t:
        return 0
    try:
        c = round(float(t) * 100)
    except (ValueError, OverflowError):
        return None
    return c if c >= 0 else None


def penalty(law):
    parts = [f"{money.fmt(law['fine'])} fine" if law.get("fine") else "", f"{law['jail']} min in jail" if law.get("jail") else ""]
    return " and ".join(p for p in parts if p)


def time_left(iso_end):
    from endstone_galaxylink.industry import mins_left
    return mins_left(iso_end)


class Government:
    def __init__(self, plugin):
        self.plugin = plugin
        self.info = {"name": "", "laws": [], "agencies": []}   # from the website, refreshed with the bank cards

    @property
    def biz(self):
        return self.plugin.business

    def update(self, info):
        if isinstance(info, dict):
            self.info = {"name": str(info.get("name") or ""), "laws": [x for x in info.get("laws") or [] if isinstance(x, dict)],
                         "agencies": [x for x in info.get("agencies") or [] if isinstance(x, dict)]}

    def laws(self):
        """The laws an officer can pick in a fine."""
        return self.info["laws"]

    def load(self, player, path, then):
        def got(p, d):
            if not self.biz.failed(p, d):
                then(p, d)
        self.biz.ask(player, "GET", path, None, got)

    # ---------- /government ----------
    def command(self, player, args=None):
        self.open(player)

    def open(self, player):
        self.load(player, API, self.home)

    def open_named(self, player, name):
        """An NPC: straight to the agency it's named after, or the main page."""
        want = plain(name)
        hit = next((a for a in self.info["agencies"] if want and plain(a.get("name")) == want), None)
        if hit:
            self.agency(player, hit["id"])
        else:
            self.open(player)

    def home(self, player, d):
        g = d.get("government")
        if not g:
            return ui.empty_page(self.plugin, player, "gov", "Government", "Agencies, laws, petitions and your papers",
                                 ["§fThere's no government yet.", "§7When staff start one, its agencies, laws and votes show up here."])
        me = d.get("me") or {}
        powers = me.get("powers") or []
        laws = d.get("laws") or []
        voting = [x for x in laws if x.get("status") == "voting"]
        to_vote = sum(1 for x in voting if x.get("myVote") is None)
        waiting = sum(int(a.get("waiting") or 0) for a in d.get("agencies") or [])
        tax = d.get("taxes") or {}
        lines = [ui.intro(g.get("slogan") or "Agencies, laws, petitions and your papers."),
                 "\n".join([ui.kv("President", g.get("president") or "-"), ui.kv("Budget", money.fmt(g.get("balance") or 0)),
                            ui.kv("Sales tax", f"{(tax.get('sales') or 0) / 100:g}%")] + ([ui.kv("You", me["title"])] if me.get("title") else []))]
        notices = d.get("notices") or []
        if notices:
            lines.append(ui.section("Notices") + "\n" + "\n".join(f"§f§l{n['title']}§r §7{n['body'][:160]}" for n in notices[:3]))
        form = ActionForm(title=ui.app_title("gov", g["name"]), content=ui.page(lines))
        form.add_button(ui.button("Agencies", f"{len(d.get('agencies') or [])} open" + (f" · {waiting} waiting for you" if waiting else "")), icon=ICON + "business", on_click=lambda p: self.agencies(p, d))
        form.add_button(ui.button("Laws", f"{to_vote} to vote on" if to_vote else f"{sum(1 for x in laws if x.get('status') == 'active')} in force"), icon=ICON + "gavel", on_click=lambda p: self.law_list(p, d))
        form.add_button(ui.button("Petitions", "Ask for something, sign others"), icon=ICON + "write", on_click=lambda p: self.petitions(p, d))
        form.add_button(ui.button("My ID", "ID, license, cars and fines"), icon=ICON + "license", on_click=self.my_id)
        form.add_button(ui.button("My companies", "Reports, taxes and new companies"), icon=ICON + "business", on_click=self.companies)
        form.add_button(ui.button("My papers", f"{len(d.get('requests') or [])}"), icon=ICON + "license", on_click=lambda p: self.papers(p, d))
        form.add_button(ui.button("Check a paper", "Is it real?"), icon=ICON + "search", on_click=self.check_form)
        if "petitions" in powers:
            form.add_button(ui.button("Post a notice", "Everyone sees it"), icon=ICON + "edit", on_click=self.notice_form)
        ui.close(form)
        player.send_form(form)

    # ---------- agencies ----------
    def agencies(self, player, d):
        rows = d.get("agencies") or []
        form = ActionForm(title=ui.app_title("gov", "Agencies"), content=ui.intro("Tap one to ask for a paper or find its office." if rows else "No agencies are open yet."))
        for a in rows[:40]:
            sub = f"{a['waiting']} waiting for you" if a.get("waiting") else ("Open" if a.get("open") else "Closed") + (f" · {a['hours']}" if a.get("hours") else "")
            form.add_button(ui.button(a["name"], sub), on_click=lambda p, i=a["id"]: self.agency(p, i))
        if "agencies" in ((d.get("me") or {}).get("powers") or []):
            taken = {a.get("kind") for a in rows}
            form.add_button(ui.button("Open a new agency", "DMV, police, courts, anything"), icon=ICON + "add", on_click=lambda p: self.create_form(p, taken))
        ui.back(form, self.open)
        player.send_form(form)

    def create_form(self, player, taken=()):
        kinds = [k for k in KINDS if k[0] == "custom" or k[0] not in taken]

        def submit(p, data):
            v = values(data, 2)
            if v is None:
                return
            key, _, example = kinds[int(v[0])]
            name = str(v[1]).strip() or example
            if not name:
                return ui.say(p, "bad", "Type a name.")
            self.biz.act(p, f"{API}/agencies", {"kind": key, "name": name}, self.open)
        player.send_form(ModalForm(title=ui.app_title("gov", "Open a new agency"), controls=[
            Dropdown("What does it do?", [k[1] for k in kinds], 0),
            TextInput("Name (empty: the usual name)", "Department of Motor Vehicles", "")], submit_button="Open it", on_submit=submit))

    def agency(self, player, aid):
        self.load(player, f"{API}/agencies/{int(aid)}", self.agency_page)

    def agency_page(self, player, d):
        a, role = d["agency"], d.get("role")
        aid = a["id"]
        rows = [ui.kv("Right now", "Open" if a.get("open") else "Closed")]
        for label, key in (("Hours", "hours"), ("Where", "place"), ("Director", "head")):
            if a.get(key):
                rows.append(ui.kv(label, a[key]))
        if role:
            rows.append(ui.kv("Its account", money.fmt(a.get("balance") or 0)))
        lines = [ui.intro(a.get("description") or a.get("kindName") or ""), "\n".join(rows)]
        notices = d.get("notices") or []
        if notices:
            lines.append(ui.section("Notices") + "\n" + "\n".join(f"§f§l{n['title']}§r §7{n['body'][:160]}" for n in notices[:3]))
        form = ActionForm(title=ui.app_title("gov", a["name"]), content=ui.page(lines))
        if role:
            wait = [r for r in d.get("requests") or [] if r.get("status") == "pending"]
            form.add_button(ui.button("Answer requests", f"{len(wait)} waiting"), icon=ICON + "check", on_click=lambda p: self.inbox(p, a, wait))
        for s in (d.get("services") or [])[:12]:
            form.add_button(ui.button(s["name"], money.fmt(s["fee"]) if s.get("fee") else "Free"), icon=ICON + "license", on_click=lambda p, s=s: self.apply_form(p, a, s))
        jobs, staff = d.get("jobs") or [], d.get("staff") or {}
        if not role:
            for j in jobs[:6]:
                said = {"pending": "§6You applied§r", "accepted": "§aYou're hired§r", "declined": "§7Not this time§r"}.get(j.get("applied"))
                form.add_button(ui.button(f"Job: {j['title']}", said or self.a_day(j.get("wage"))), icon=ICON + "users",
                                on_click=(lambda p: self.agency(p, aid)) if said else (lambda p, j=j: self.job_form(p, a, j)))
        o = a.get("office")
        if o:
            form.add_button(ui.button("Take me there", "GPS to the office"), icon=ICON + "map",
                            on_click=lambda p: self.plugin.gps.go(p, {"label": a["name"], "dim": o["dim"], "x": o["x"], "y": o["y"], "z": o["z"], "box": None}))
        if role == "lead":
            asked = len(staff.get("applications") or [])
            form.add_button(ui.button("Team", f"§6{asked} applied for a job§r" if asked else f"{len(staff.get('people') or [])} people, {self.a_day((staff.get('payday') or {}).get('total'))}"), icon=ICON + "users",
                            on_click=lambda p: self.team_page(p, a, staff))
            form.add_button(ui.button("Close for now" if a.get("open") else "Open", "Stop taking requests" if a.get("open") else "Take requests again"), icon=ICON + ("lock" if a.get("open") else "unlock"),
                            on_click=lambda p: self.biz.act(p, f"{API}/agencies/{aid}", {"open": not a.get("open")}, lambda q: self.agency(q, aid)))
            form.add_button(ui.button("The office is here", "Where you stand now"), icon=ICON + "move", on_click=lambda p: self.set_office(p, aid))
            form.add_button(ui.button("Post a notice", "Everyone sees it"), icon=ICON + "edit", on_click=lambda p: self.notice_form(p, aid))
        ui.back(form, self.open)
        player.send_form(form)

    # ---------- jobs and the team ----------
    @staticmethod
    def a_day(cents):
        return f"{money.fmt(int(cents))} a day" if cents else "Not paid"

    def job_form(self, player, a, j):
        asks = [str(q) for q in j.get("questions") or []][:3]

        def submit(p, data):
            v = values(data, len(asks) + 1)
            if v is not None:
                v = [str(x or "").strip() for x in v[-(len(asks) + 1):]]
                self.biz.act(p, f"{API}/jobs/{j['id']}/apply", {"answers": v[:-1], "message": v[-1]}, lambda q: self.agency(q, a["id"]))
        about = f"{j.get('about') or j['title']}\n§7{self.a_day(j.get('wage'))} · {a['name']} answers you§r\n\n"
        labels = [*asks, "Why you? (optional)"]
        player.send_form(ModalForm(title=ui.app_title("gov", j["title"]), controls=[TextInput((about if i == 0 else "") + t, "", "") for i, t in enumerate(labels)],
                                   submit_button="Apply", on_submit=submit, on_close=lambda p: self.agency(p, a["id"])))

    def team_page(self, player, a, staff):
        pay, people = staff.get("payday") or {}, staff.get("people") or []
        form = ActionForm(title=ui.app_title("gov", "Team"), content=ui.page([ui.intro("Tap someone to change their job or let them go. Pay comes from the agency's account."),
            "\n".join([ui.kv("Its account", money.fmt(a.get("balance") or 0)), ui.kv("Payday costs", money.fmt(pay.get("total") or 0)), ui.kv("Automatic payday", "On" if pay.get("auto") else "Off")])]))
        for x in (staff.get("applications") or [])[:20]:
            form.add_button(ui.button(f"§6{x['name']}: {x['job']}", "Applied. Tap to answer"), icon=ICON + "mail", on_click=lambda p, x=x: self.applicant_form(p, a, x))
        form.add_button(ui.button("Hire someone", "By gamertag"), icon=ICON + "add", on_click=lambda p: self.person_form(p, a))
        if pay.get("total"):
            form.add_button(ui.button("Pay everyone now", "Once a day"), icon=ICON + "coins", on_click=lambda p: self.biz.act(p, f"{API}/agencies/{a['id']}/payday", {}, lambda q: self.agency(q, a["id"])))
            form.add_button(ui.button("Automatic payday", "Turn it off" if pay.get("auto") else "Turn it on"), icon=ICON + "check",
                            on_click=lambda p: self.biz.act(p, f"{API}/agencies/{a['id']}/payday", {"auto": not pay.get("auto")}, lambda q: self.agency(q, a["id"])))
        for x in people[:40]:
            form.add_button(ui.button(x["name"], f"{x['title']} · {self.a_day(x.get('wage'))}"), on_click=lambda p, x=x: self.person_form(p, a, x))
        ui.back(form, lambda p: self.agency(p, a["id"]))
        player.send_form(form)

    def applicant_form(self, player, a, x):
        def submit(p, data):
            v = values(data, 2)
            if v is not None:
                self.biz.act(p, f"{API}/applications/{x['id']}", {"action": ("approve", "deny")[int(v[-2])], "answer": str(v[-1] or "").strip()}, lambda q: self.agency(q, a["id"]))
        said = "\n".join([f"§7{q.get('q')}§r {q.get('a')}" for q in x.get("answers") or []] + ([f"§7Why:§r {x['message']}"] if x.get("message") else [])) or "§7No message§r"
        player.send_form(ModalForm(title=ui.app_title("gov", x["name"]), controls=[Dropdown(f"§l{x['name']}§r wants to be {x['job']} ({self.a_day(x.get('wage'))}).\n{said}\n\nYour answer", ["Hire", "Say no"], 0),
            TextInput("Message to them", "Optional", "")], submit_button="Send", on_submit=submit, on_close=lambda p: self.agency(p, a["id"])))

    def person_form(self, player, a, x=None):
        def submit(p, data):
            v = values(data, 3)
            if v is None:
                return
            wage = cents_of(v[-1])
            name = x["name"] if x else str(v[0]).strip()
            if x and int(v[0]) == 1:
                return self.biz.act(p, f"{API}/agencies/{a['id']}/team/remove", {"name": name}, lambda q: self.agency(q, a["id"]))
            if not name or wage is None:
                return ui.say(p, "bad", "Type a gamertag and a pay like 50.")
            self.biz.act(p, f"{API}/agencies/{a['id']}/team", {"name": name, "title": str(v[1]).strip(), "wage": wage}, lambda q: self.agency(q, a["id"]))
        player.send_form(ModalForm(title=ui.app_title("gov", x["name"] if x else "Hire someone"), controls=[
            Dropdown("What do you want to do?", ["Change their job", "Let them go"], 0) if x else TextInput("Gamertag", "Steve", ""),
            TextInput("Title", "Clerk", x["title"] if x else ""), TextInput("Pay a day ($0 to $5,000)", "50", f"{(x.get('wage') or 0) / 100:g}" if x else "")],
            submit_button="Save" if x else "Hire", on_submit=submit, on_close=lambda p: self.agency(p, a["id"])))

    def set_office(self, player, aid):
        l = player.location
        self.biz.act(player, f"{API}/agencies/{aid}", {"office": {"dim": player.dimension.name, "x": int(l.x // 1), "y": int(l.y // 1), "z": int(l.z // 1)}}, lambda p: self.agency(p, aid))

    def apply_form(self, player, a, s):
        def submit(p, data):
            v = values(data, 1)
            if v is not None:
                self.biz.act(p, f"{API}/services/{s['id']}/apply", {"note": str(v[-1] or "").strip()}, self.open)
        fee = f"{money.fmt(s['fee'])}, back if they say no" if s.get("fee") else "free"
        valid = f"valid for {s['days']} days" if s.get("days") else "doesn't expire"
        player.send_form(ModalForm(title=ui.app_title("gov", s["name"]), controls=[TextInput(f"{s.get('about') or s['name']}\n§7{fee} · {valid} · a person at {a['name']} approves it§r\n\nMessage", "Anything they should know", "")],
                                   submit_button="Send", on_submit=submit, on_close=lambda p: self.agency(p, a["id"])))

    def inbox(self, player, a, rows):
        form = ActionForm(title=ui.app_title("gov", "Answer requests"), content=ui.intro("Oldest last. Fees of denied requests go back." if rows else "Nothing is waiting."))
        for r in rows[:40]:
            form.add_button(ui.button(f"{r['name']}: {r['service']}", (r.get("note") or "No message")[:60]), on_click=lambda p, r=r: self.answer_form(p, a, r))
        ui.back(form, lambda p: self.agency(p, a["id"]))
        player.send_form(form)

    def answer_form(self, player, a, r):
        def submit(p, data):
            v = values(data, 2)
            if v is None:
                return
            self.biz.act(p, f"{API}/requests/{r['id']}", {"action": ("approve", "deny")[int(v[-2])], "answer": str(v[-1] or "").strip()}, lambda q: self.agency(q, a["id"]))
        player.send_form(ModalForm(title=ui.app_title("gov", r["service"]), controls=[
            Dropdown(f"§l{r['name']}§r asks for {r['service']}.\n§7{r.get('note') or 'No message'}§r\n\nYour answer", ["Approve", "Deny"], 0),
            TextInput("Message to them", "Tell them why if you deny it", "")], submit_button="Send", on_submit=submit, on_close=lambda p: self.agency(p, a["id"])))

    # ---------- papers ----------
    def papers(self, player, d):
        rows = d.get("requests") or []
        out = [f"§f§l{r['service']}§r {STATUS.get(r['status'], r['status'])}\n§7{r.get('agency') or ''}" + (f" · §b{r['number']}§7" if r.get("number") else "")
               + (f"\n§7Answer: {r['answer']}" if r.get("answer") else "") for r in rows[:15]]
        form = ActionForm(title=ui.app_title("gov", "My papers"), content=ui.page([ui.intro("Show the number to prove a paper is real." if rows else "You haven't asked for any papers. Open an agency to see what it offers."), *out]))
        for r in [r for r in rows if r.get("status") == "pending"][:5]:
            form.add_button(ui.button(f"Withdraw: {r['service']}", "Your fee comes back"), icon=ICON + "close",
                            on_click=lambda p, r=r: self.biz.act(p, f"{API}/requests/{r['id']}", {"action": "withdraw"}, self.open))
        ui.back(form, self.open)
        player.send_form(form)

    # ---------- my ID and records ----------
    def my_id(self, player):
        def show(p, d):
            i, r = d.get("id"), d.get("record") or {}
            lic, cars, fines = r.get("license"), r.get("cars") or [], r.get("fines") or []
            lines = ["\n".join([ui.kv("Name", d.get("name") or p.name), ui.kv("ID", f"No. {i['number']}{'' if i.get('status') == 'valid' else ' §c(cancelled)'}" if i else "§7None. Get one at the DMV."),
                                ui.kv("Driver's license", (f"No. {lic['number']}" + ("" if lic.get("status") == "valid" else " §c(suspended)")) if lic else "§7None")])]
            if cars:
                lines.append(ui.section("Cars") + "\n" + "\n".join(f"§f{c.get('name')} §7{c.get('plate')}" for c in cars[:15]))
            if fines:
                lines.append(ui.section("Fines to pay") + "\n" + "\n".join(f"§f{money.fmt(int(f.get('cents') or 0))} §7{f.get('reason')}" for f in fines) + "\n§7Pay them with /police.")
            form = ActionForm(title=ui.app_title("gov", "My ID"), content=ui.page(lines))
            ui.back(form, self.open)
            p.send_form(form)
        self.load(player, f"{API}/me", show)

    # ---------- companies: what they file, and new ones to approve ----------
    def companies(self, player):
        self.load(player, f"{API}/business", self.companies_page)

    def companies_page(self, player, d):
        rows = d.get("companies") or []
        waiting = [f for f in (d.get("desk") or {}).get("waiting") or [] if not f.get("mine") or (d.get("desk") or {}).get("boss")]
        mine = [f for f in d.get("filings") or [] if f.get("status") == "pending"]
        form = ActionForm(title=ui.app_title("gov", "Companies"), content=ui.intro("Every company files a report and its income tax every 30 days."))
        if waiting:
            form.add_button(ui.button(f"§6New companies ({len(waiting)})", "Waiting for your answer"), icon=ICON + "mail", on_click=lambda p: self.filings(p, waiting))
        for c in rows[:30]:
            form.add_button(ui.button(f"{c['name']} ({c['ticker']})", STANDING.get(c.get("standing"), STANDING["ok"])), icon=ICON + "business", on_click=lambda p, i=c["id"]: self.company(p, i))
        for f in mine[:5]:
            form.add_button(ui.button(f"{f['company']} ({f['ticker']})", "Waiting for the government"), icon=ICON + "mail", on_click=lambda p, f=f: self.withdraw(p, f))
        form.add_button(ui.button("Start a company", "Sole proprietorship, LLC or corporation"), icon=ICON + "add", on_click=self.biz.found_form)
        ui.back(form, self.open)
        player.send_form(form)

    def withdraw(self, player, f):
        form = ActionForm(title=ui.app_title("gov", f["company"]), content=ui.intro("The government hasn't answered yet. If you withdraw it, all of your money comes back."))
        form.add_button(ui.button("Withdraw it"), icon=ICON + "close", on_click=lambda p: self.biz.act(p, f"{API}/filings/{f['id']}", {"action": "withdraw"}, self.companies))
        ui.back(form, self.companies)
        player.send_form(form)

    def company(self, player, cid):
        self.load(player, f"{API}/business/{int(cid)}", self.company_page)

    def company_page(self, player, d):
        c, rep, tax, i = d["company"], d["report"], d["tax"], int(d["company"]["id"])
        lines = [ui.kv("Kind", c.get("entityName") or "") + "\n" + ui.kv("No.", c.get("number") or "") + "\n" + ui.kv("Standing", STANDING.get(c.get("standing"), STANDING["ok"])),
                 ui.section("Report") + "\n" + self.due_line(rep), ui.section("Income tax") + "\n" + self.due_line(tax)]
        form = ActionForm(title=ui.app_title("gov", c["name"]), content=ui.page(lines))
        if d.get("canFile") and rep.get("state") != "ok":
            form.add_button(ui.button(f"File the report · {money.fmt(rep['total'])}", "Confirms who runs it and what it does"), icon=ICON + "write",
                            on_click=lambda p: self.biz.act(p, f"{API}/business/{i}/report", {}, lambda q: self.company(q, i)))
        if d.get("canFile") and tax.get("state") != "ok":
            form.add_button(ui.button(f"File the tax return · {money.fmt(tax['total'])}", "It's filled in already"), icon=ICON + "coins", on_click=lambda p: self.tax_page(p, d))
        ui.back(form, self.companies)
        player.send_form(form)

    def due_line(self, x):
        day = str(x.get("due") or "")[:10]
        if x.get("state") == "ok":
            return f"§aUp to date§r §7(next due {day})"
        return f"§f{money.fmt(x['total'])} §7due {day}" + (f", with a {money.fmt(x['late'])} late fee" if x.get("late") else "")

    def tax_page(self, player, d):
        t, i = d["tax"], int(d["company"]["id"])
        lines = [ui.intro("Your income tax return, filled in from the company's account."),
                 "\n".join([ui.kv("Sales and other income", money.fmt(t["income"])), ui.kv("Wages, rent and other costs", money.fmt(t["costs"])), ui.kv("Profit", money.fmt(t["profit"])),
                            ui.kv("Tax", money.fmt(t["tax"]))] + ([ui.kv("Late fee", money.fmt(t["late"]))] if t.get("late") else []) + [ui.kv("To pay", money.fmt(t["total"]))])]
        form = ActionForm(title=ui.app_title("gov", "Income tax"), content=ui.page(lines))
        form.add_button(ui.button(f"§aFile and pay {money.fmt(t['total'])}"), icon=ICON + "check",
                        on_click=lambda p: self.biz.act(p, f"{API}/business/{i}/tax", {"expect": t["total"]}, lambda q: self.company(q, i)))
        ui.back(form, lambda p: self.company(p, i))
        player.send_form(form)

    def filings(self, player, rows):
        form = ActionForm(title=ui.app_title("gov", "New companies"), content=ui.intro("Tap one to answer. Money of denied ones goes back."))
        for f in rows[:40]:
            form.add_button(ui.button(f"{f['company']} ({f['ticker']})", f"{f.get('entityName') or ''} · {f['by']}"), on_click=lambda p, f=f: self.filing_form(p, f))
        ui.back(form, self.companies)
        player.send_form(form)

    def filing_form(self, player, f):
        def submit(p, data):
            v = values(data, 2)
            if v is None:
                return
            self.biz.act(p, f"{API}/filings/{f['id']}", {"action": ("approve", "deny")[int(v[-2])], "answer": str(v[-1] or "").strip()}, self.companies)
        what = "wants to change it to" if f.get("kind") == "convert" else "wants to start it as"
        player.send_form(ModalForm(title=ui.app_title("gov", f["company"]), controls=[
            Dropdown(f"§l{f['by']}§r {what}: {f.get('entityName')}.\n§7{(f.get('data') or {}).get('description') or 'No description'}§r\n\nYour answer", ["Approve", "Deny"], 0),
            TextInput("Message to them", "Tell them why if you deny it", "")], submit_button="Send", on_submit=submit, on_close=self.companies))

    def check_form(self, player):
        def submit(p, data):
            v = values(data, 1)
            number = str(v[0] or "").strip().upper() if v else ""
            if not re.fullmatch(r"[A-Z]{3,5}-\d{1,12}", number):
                return ui.say(p, "bad", "Paper numbers look like DMV-00012.")

            def show(q, a):
                doc = a["document"]
                form = ActionForm(title=ui.app_title("gov", doc["number"]), content=ui.page([ui.intro(f"{doc['service']} from {doc['agency']}"), "\n".join([
                    ui.kv("Belongs to", doc["name"]), f"§7Status  {STATUS.get(doc['status'], doc['status'])}", ui.kv("Valid until", doc.get("expires") or "it doesn't expire")])]))
                ui.back(form, self.open)
                q.send_form(form)
            self.load(p, f"{API}/documents/{number}", show)
        player.send_form(ModalForm(title=ui.app_title("gov", "Check a paper"), controls=[TextInput("Paper number", "DMV-00012", "")], submit_button="Check", on_submit=submit))

    # ---------- laws ----------
    def law_list(self, player, d):
        laws = [x for x in d.get("laws") or [] if x.get("status") in ("voting", "active")]
        form = ActionForm(title=ui.app_title("gov", "Laws"), content=ui.intro("Officials write laws, players vote on them." if laws else "There are no laws yet."))
        for x in laws[:60]:
            sub = ("Vote now" if x.get("myVote") is None else "You voted") + f" · {time_left(x['endsAt'])} left" if x["status"] == "voting" else x.get("categoryName") or ""
            form.add_button(ui.button(x["title"], sub), on_click=lambda p, x=x: self.law_page(p, d, x))
        if "laws" in ((d.get("me") or {}).get("powers") or []):
            form.add_button(ui.button("Write a law", "Players vote on it"), icon=ICON + "add", on_click=self.law_form)
        ui.back(form, self.open)
        player.send_form(form)

    def law_page(self, player, d, x):
        lines = [ui.intro(f"{x.get('categoryName') or 'Law'} · by {x.get('by') or 'the government'}"), f"§f{x['body']}"]
        if penalty(x):
            lines.append(ui.kv("Breaking it", penalty(x)))
        voting = x["status"] == "voting"
        if voting:
            lines.append(f"§a{x['yes']} yes§7 · §c{x['no']} no§7 · {time_left(x['endsAt'])} left")
        form = ActionForm(title=ui.app_title("gov", x["title"]), content=ui.page(lines))
        if voting:
            for yes, label, icon in ((True, "Vote yes", "check"), (False, "Vote no", "close")):
                form.add_button(ui.button(label, "Your vote now" if x.get("myVote") is yes else ""), icon=ICON + icon,
                                on_click=lambda p, yes=yes: self.biz.act(p, f"{API}/laws/{x['id']}/vote", {"yes": yes}, self.open))
        ui.back(form, lambda p: self.law_list(p, d))
        player.send_form(form)

    def law_form(self, player):
        def submit(p, data):
            v = values(data, 6)
            if v is None:
                return
            fine = cents_of(v[3])
            jail = str(v[4]).strip() or "0"
            if fine is None or not jail.isdigit():
                return ui.say(p, "bad", "The fine is an amount like 250, and jail is a number of minutes.")
            self.biz.act(p, f"{API}/laws", {"title": str(v[0]).strip(), "body": str(v[1]).strip(), "category": CATEGORIES[int(v[2])][0], "fine": fine, "jail": int(jail),
                                            "mode": "vote", "days": VOTE_DAYS[int(v[5])]}, self.open)
        player.send_form(ModalForm(title=ui.app_title("gov", "Write a law"), controls=[
            TextInput("Title", "No racing in town", ""), TextInput("The law", "Say what is and isn't allowed", ""), Dropdown("About", [c[1] for c in CATEGORIES], 0),
            TextInput("Fine (empty: none)", "250", ""), TextInput("Jail, in minutes", "0", "0"),
            Dropdown("How long players vote", [f"{n} day{'s' if n != 1 else ''}" for n in VOTE_DAYS], 1)], submit_button="Start the vote", on_submit=submit))

    # ---------- petitions and notices ----------
    def petitions(self, player, d):
        rows = d.get("petitions") or []
        form = ActionForm(title=ui.app_title("gov", "Petitions"), content=ui.intro("Ask the government for something and collect signatures. It answers in public."))
        if not any(x.get("mine") and x.get("status") == "open" for x in rows):
            form.add_button(ui.button("Start a petition", "One at a time"), icon=ICON + "add", on_click=self.petition_form)
        for x in rows[:40]:
            sub = f"{x['signs']} signature{'s' if x['signs'] != 1 else ''}" + (" · signed" if x.get("signed") else "") if x["status"] == "open" else x["status"].capitalize()
            form.add_button(ui.button(x["title"], sub), on_click=lambda p, x=x: self.petition_page(p, d, x))
        ui.back(form, self.open)
        player.send_form(form)

    def petition_page(self, player, d, x):
        lines = [ui.intro(f"by {x['by']} · {x['signs']} signature{'s' if x['signs'] != 1 else ''}"), f"§f{x['body']}"]
        if x.get("answer"):
            lines.append(f"{STATUS.get(x['status'], '')} §7{x.get('answeredBy') or ''}: §f{x['answer']}")
        form = ActionForm(title=ui.app_title("gov", x["title"]), content=ui.page(lines))
        path = f"{API}/petitions/{x['id']}"
        if x["status"] == "open":
            if not x.get("mine"):
                form.add_button(ui.button("Take my name off" if x.get("signed") else "Sign it"), icon=ICON + ("close" if x.get("signed") else "write"),
                                on_click=lambda p: self.biz.act(p, path, {"action": "unsign" if x.get("signed") else "sign"}, self.open))
            if "petitions" in ((d.get("me") or {}).get("powers") or []):
                form.add_button(ui.button("Answer it", "Accept or decline"), icon=ICON + "check", on_click=lambda p: self.petition_answer(p, x))
        ui.back(form, lambda p: self.petitions(p, d))
        player.send_form(form)

    def petition_answer(self, player, x):
        def submit(p, data):
            v = values(data, 2)
            if v is not None:
                self.biz.act(p, f"{API}/petitions/{x['id']}", {"action": ("accept", "decline")[int(v[0])], "answer": str(v[1]).strip()}, self.open)
        player.send_form(ModalForm(title=ui.app_title("gov", "Answer the petition"), controls=[Dropdown("Answer", ["Accept", "Decline"], 0), TextInput("Why (everyone can read it)", "", "")],
                                   submit_button="Answer", on_submit=submit))

    def petition_form(self, player):
        def submit(p, data):
            v = values(data, 2)
            if v is not None:
                self.biz.act(p, f"{API}/petitions", {"title": str(v[0]).strip(), "body": str(v[1]).strip()}, self.open)
        player.send_form(ModalForm(title=ui.app_title("gov", "Start a petition"), controls=[TextInput("What do you want?", "A bridge to the harbor", ""), TextInput("Why?", "", "")],
                                   submit_button="Start it", on_submit=submit))

    def notice_form(self, player, aid=None):
        def submit(p, data):
            v = values(data, 2)
            if v is not None:
                body = {"title": str(v[0]).strip(), "body": str(v[1]).strip()}
                if aid:
                    body["agency"] = aid
                self.biz.act(p, f"{API}/notices", body, (lambda q: self.agency(q, aid)) if aid else self.open)
        player.send_form(ModalForm(title=ui.app_title("gov", "Post a notice"), controls=[TextInput("Title", "Closed on Friday", ""), TextInput("Notice", "", "")], submit_button="Post it", on_submit=submit))
