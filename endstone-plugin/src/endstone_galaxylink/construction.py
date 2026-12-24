"""Build jobs for construction companies in game: /business > Build jobs (and a construction company's own page).

The website decides everything about the job and the money (src/routes/construction.js and contracts.js), through the same
routes the Galaxy Business app uses (POST /api/plugin/biz, see business.py):

  a client posts a build with a budget  >  construction companies send plans  >  the client approves one, and the bank
  holds the whole price  >  the company finishes stage after stage, and each one is paid when the client approves it.

The game's own part is the building site. While a job runs on a plot, the hired company's team (the website sends the list
with the bank cards, see bank.py) may place and break blocks there. The crew is not a resident:
  - only while the client may build there too (the plot's owner, a roommate, or a town's permit), so a sold plot closes the site
  - no opening or breaking chests, fridges, item frames... unless the crew put them there during this job
  - no hoppers, pistons or minecarts, which could empty a chest from the outside
  - nothing with animals and armor stands, door locks, signs and the like (those ask plots.may_build, which leaves the crew out)
"""
import json

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

PATH = "/api/build"
BUILDER = "building"         # the industry of construction companies (public/js/build-math.js)
DAYS = (3, 7, 14, 30, 60)    # how long a client can give (build-math.js BUILD_DAYS)
MAX_STAGES = 6
KEEP_OUT = ("hopper", "piston", "minecart")   # what the crew can't place on a site
JOB = {"open": "Open for plans", "building": "Being built", "done": "Finished", "ended": "Ended", "closed": "Closed"}
PLAN = {"sent": "Waiting for an answer", "changes": "Changes asked", "approved": "Hired", "declined": "Turned down"}
STAGE = {"accepted": "§eBeing built", "next": "§8Up next", "submitted": "§6Ready to check", "done": "§aPaid", "disputed": "§cStaff are deciding",
         "refunded": "§7Refunded", "cancelled": "§7Refunded"}
ICON = "textures/ui/gsmp_mi_"


def spot(dim, x, y, z):
    return f"{dim}:{int(x)}:{int(y)}:{int(z)}"


def short(iso):
    """'2026-12-31T...' as 12/31."""
    try:
        return f"{int(str(iso)[5:7])}/{int(str(iso)[8:10])}"
    except ValueError:
        return "?"


def stage_names(text):
    """'Foundation, Walls and roof, Inside' as a list of names."""
    return [s.strip()[:40] for s in str(text or "").split(",") if s.strip()]


class Construction:
    def __init__(self, plugin):
        self.plugin = plugin
        self.sites = {}      # plot id (text) -> [{job, title, company, client, crew: set of xuids}]
        eco = plugin.economy
        self.load(eco.get_config("build_sites") or [])                          # the last known sites, for while the website is unreachable
        self.boxes = {str(k): int(v) for k, v in (eco.get_config("build_boxes") or {}).items()}   # spot -> job: containers the crew placed

    @property
    def biz(self):
        return self.plugin.business

    # ======================= the building site =======================
    def load(self, rows):
        self.sites = {}
        for r in rows if isinstance(rows, list) else []:
            try:
                site = {"job": int(r["job"]), "title": str(r.get("title") or "")[:80], "company": str(r.get("company") or "")[:40],
                        "client": str(r["client"]), "crew": {str(x) for x in r.get("crew") or []}}
                self.sites.setdefault(str(r["plot"]), []).append(site)
            except (AttributeError, KeyError, TypeError, ValueError):
                continue

    def update(self, rows):
        """The running jobs, from the website (bank.py). Saved only when something changed."""
        before = self.sites
        self.load(rows)
        if self.sites == before:
            return
        self.plugin.economy.set_config("build_sites", rows)
        running = {s["job"] for plot in self.sites.values() for s in plot}
        left = {k: j for k, j in self.boxes.items() if j in running}
        if left != self.boxes:
            self.boxes = left
            self.save_boxes()

    def save_boxes(self):
        self.plugin.economy.set_config("build_boxes", self.boxes)

    def client_may(self, plot, xuid):
        """The client can only let a crew in where they may build themselves."""
        if plot.get("owner") == xuid or xuid in (plot.get("roommates") or {}):
            return True
        towns = getattr(self.plugin, "towns", None)
        return towns is not None and towns.xuid_may_build(xuid, plot)

    def site_for(self, player, plot):
        """The running job that lets this player build in this plot, or None."""
        if plot is None or plot.get("kind") != "plot" or not plot.get("owner"):
            return None
        x = str(player.xuid)
        for s in self.sites.get(str(plot.get("id")), ()):
            if x in s["crew"] and self.client_may(plot, s["client"]):
                return s
        return None

    @staticmethod
    def is_box(block_type):
        """Blocks that hold things: everything the plot rules call a container, item frames and shelves."""
        from endstone_galaxylink.plots import CONTAINERS, HARMLESS
        t = str(block_type).split(":")[-1]
        return not any(k in t for k in HARMLESS) and (any(k in t for k in CONTAINERS) or t.endswith(("frame", "_shelf")))

    def crews_box(self, site, block):
        """This container was placed by the crew of this job (and isn't joined to one of the client's chests)."""
        t, dim = str(block.type), block.dimension
        if self.boxes.get(spot(dim.name, block.x, block.y, block.z)) != site["job"]:
            return t.endswith("fridge") and self.boxes.get(spot(dim.name, block.x, block.y - 1, block.z)) == site["job"]   # a Fridge's top half
        if "chest" not in t:
            return True
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            x, z = block.x + dx, block.z + dz
            if str(dim.get_block_at(x, block.y, z).type) == t and self.boxes.get(spot(dim.name, x, block.y, z)) != site["job"]:
                return False
        return True

    def may_touch(self, site, block):
        """Open, use or break this block as the crew."""
        return not self.is_box(block.type) or self.crews_box(site, block)

    def may_place(self, player, item_type):
        t = str(item_type).split(":")[-1]
        if any(k in t for k in KEEP_OUT):
            player.send_popup("§cCrews can't place hoppers, pistons or minecarts. Ask the client to do it.")
            return False
        return True

    def placed(self, site, block_type, dim, x, y, z):
        if self.is_box(block_type):
            self.boxes[spot(dim, x, y, z)] = site["job"]
            self.save_boxes()

    def on_broken(self, block):
        """After any break that was allowed: a container that's gone is forgotten."""
        if self.boxes and self.boxes.pop(spot(block.dimension.name, block.x, block.y, block.z), None) is not None:
            self.save_boxes()

    # ======================= Build jobs =======================
    def load_list(self, player, then):
        def got(p, d):
            if not self.biz.failed(p, d):
                then(p, d)
        self.biz.ask(player, "GET", f"{PATH}?lite=1", None, got)

    def open(self, player):
        self.load_list(player, self.menu)

    def menu(self, player, d):
        mine, work, jobs = d.get("mine") or [], d.get("work") or [], d.get("open") or []
        builders = [c for c in d.get("companies") or [] if c.get("builder")]
        others = [j for j in jobs if not j.get("mine")]
        form = ActionForm(title=ui.app_title("biz", "Build jobs", "build"), content=ui.page([
            ui.intro("Need something built? Post it with your budget. Construction companies send you plans, you approve one, and you pay stage by stage."),
            "" if builders or not others else "§7Want to take these jobs? Start a business in the Construction industry."]))
        form.add_button(ui.button("Post a build job", "You pay nothing until you approve a plan"), icon=ICON + "add", on_click=lambda p: self.post_form(p, d))
        for j in mine:
            form.add_button(ui.button(j["title"], self.line(j, client=True)), icon=ICON + "home", on_click=lambda p, i=j["id"]: self.job(p, i))
        for j in work:
            form.add_button(ui.button(j["title"], self.line(j)), icon=ICON + "bricks", on_click=lambda p, i=j["id"]: self.job(p, i))
        fresh = [j for j in others if not j.get("planned")]
        form.add_button(ui.button("Open jobs", f"{len(fresh)} waiting for a company"), icon=ICON + "search", on_click=lambda p: self.browse(p, fresh))
        ui.back(form, self.biz.open)
        player.send_form(form)

    @staticmethod
    def line(j, client=False):
        n, status = int(j.get("waiting") or 0), j.get("status")
        if client and n:
            what = f"§6{n} plan{'s' if n != 1 else ''} to answer§7" if status == "open" else "§6Stage to check§7"
        elif n and status == "open":
            what = "§6Client asked for changes§7"
        elif status == "open" and not client:
            what = "Plan sent"
        else:
            what = JOB.get(status, status)
        who = (j.get("builder") or {}).get("name") if client else (j.get("client") or {}).get("name")
        return f"{what} · {who or 'up to ' + money.fmt(int(j.get('budget') or 0))}"

    def browse(self, player, jobs):
        form = ActionForm(title=ui.app_title("biz", "Open jobs", "build"), content=ui.intro("Builds waiting for a construction company. The newest are first." if jobs else "No open build jobs right now. Check back soon."))
        for j in jobs[:40]:
            form.add_button(ui.button(j["title"], f"Up to {money.fmt(int(j['budget']))} · {j.get('days')} days · {(j.get('client') or {}).get('name', '?')}"),
                            icon=ICON + "bricks", on_click=lambda p, i=j["id"]: self.job(p, i))
        ui.back(form, self.open)
        player.send_form(form)

    # ---------- post a job ----------
    def post_form(self, player, d):
        plots, l = self.plugin.plots, player.location
        here = plots.at_player(player)
        here = here if here is not None and self.site_ok(player, here) else None
        spots = ([("plot", f"{plots.label(here)} (you're in it)", here)] if here else []) + [
            ("public", "A public place, right here", None), ("other", "Somewhere else", None)]
        rules, companies = d.get("rules") or {}, d.get("companies") or []
        days = [int(x) for x in rules.get("days") or DAYS]
        low, high = int(rules.get("min") or 5000), int(rules.get("max") or 100_000_000)
        dim, x, y, z = player.dimension.name, int(l.x // 1), int(l.y // 1), int(l.z // 1)

        def submit(p, data):
            try:
                title, details, budget, day, place, *payer = json.loads(data)
                kind, _, plot = spots[int(place)]
                cents = money.parse(str(budget).strip().lstrip("$"))
                who = companies[int(payer[0]) - 1]["id"] if payer and int(payer[0]) > 0 else None
                body = {"title": str(title or "").strip(), "description": str(details or "").strip(), "budget": cents, "days": days[int(day)], "place": kind, "company": who}
            except (TypeError, ValueError, IndexError, KeyError):
                return ui.say(p, "bad", "That didn't work. Try again.")
            if not cents or not low <= cents <= high:
                return ui.say(p, "bad", f"The budget must be between {money.fmt(low)} and {money.fmt(high)}.")
            if kind == "plot":
                body["plot"] = {"id": str(plot["id"]), "label": plots.label(plot)}
            if kind != "other":
                body["where"] = {"dim": dim, "x": x, "y": y, "z": z}
            self.biz.act(p, PATH, body, self.open)
        controls = [TextInput("What do you want built?", "e.g. A two-floor brick house", ""),
                    TextInput("Details: style, size, rooms, materials", "Two floors, a balcony, brick and dark oak", ""),
                    TextInput("Your budget. Companies can't ask for more than this.", "e.g. 1500", ""),
                    Dropdown("Finished within", [f"{n} days" for n in days], days.index(14) if 14 in days else 0),
                    Dropdown("Where? To build on your plot, stand in it first.", [s[1] for s in spots], 0)]
        if companies:
            controls.append(Dropdown("Who pays", ["Me (my checking account)", *[c["name"] for c in companies]], 0))
        player.send_form(ModalForm(title=ui.app_title("biz", "Post a build job", "build"), controls=controls, submit_button="Post it", on_submit=submit))

    def site_ok(self, player, plot):
        return plot.get("kind") == "plot" and bool(plot.get("owner")) and self.client_may(plot, str(player.xuid))

    # ---------- one job ----------
    def job(self, player, jid):
        def got(p, d):
            if not self.biz.failed(p, d):
                self.job_page(p, d)
        self.biz.ask(player, "GET", f"{PATH}/{int(jid)}", None, got)

    def job_page(self, player, d):
        j, can, stages, plans = d["job"], d.get("can") or {}, d.get("stages") or [], d.get("plans") or []
        jid, path = int(j["id"]), f"{PATH}/{int(j['id'])}"

        def again(p):
            self.job(p, jid)
        where = (j.get("plot") or {}).get("label") or j.get("placeNote") or j.get("placeName") or "?"
        rows = [ui.kv("Status", "§cOut of time" if d.get("late") else JOB.get(j["status"], j["status"])), ui.kv("Price" if j.get("price") else "Budget", money.fmt(int(j.get("price") or j["budget"]))),
                ui.kv("Where", where), ui.kv("Client", (j.get("client") or {}).get("name", "?"))]
        if j.get("builder"):
            rows.append(ui.kv("Company", j["builder"]["name"]))
        rows.append(ui.kv("Due", short(j.get("deadlineAt"))) if j["status"] == "building" else ui.kv("Time", f"{j.get('days')} days") if j["status"] == "open"
                    else ui.kv("Closed", short(j.get("closedAt"))))
        lines = [f"§7{j['description']}§r" if j.get("description") else "", "\n".join(rows)]
        if j.get("note") and j["status"] in ("ended", "closed"):
            lines.append(f"§7{j['note']}")
        paper = d.get("paper")
        if paper and not paper.get("ok"):
            lines.append(f"§6{paper['text']}")
        if stages:
            lines.append(ui.section("Stages") + "\n" + "\n".join(f"§f{s['name']}§r §7{money.fmt(int(s['cents']))}§r  {STAGE.get(s['status'], s['status'])}§r" for s in stages))
            cur = next((s for s in stages if s["status"] in ("accepted", "submitted")), None)
            if cur and cur["status"] == "submitted" and cur.get("note"):
                lines.append(f"§7{j['builder']['name']}: {cur['note']}")
            if cur and cur["status"] == "accepted" and cur.get("answer"):
                lines.append(f"§6Needs more work: {cur['answer']}")
        if j["status"] == "building" and (d.get("crew") or d.get("builder")):
            lines.append("§7Your team can build there until the job ends. Chests that aren't yours stay closed." if j.get("plot") else "")
        form = ActionForm(title=ui.app_title("biz", j["title"], "build"), content=ui.page(lines))
        cur = next((s for s in stages if s["status"] in ("accepted", "submitted")), None)
        if can.get("review") and cur:
            form.add_button(ui.button(f"§aApprove \"{cur['name']}\"", f"Pays {money.fmt(int(cur['cents']))} to the company"), icon=ICON + "check",
                            on_click=lambda p: self.biz.act(p, f"/api/bank/contracts/{int(cur['id'])}/review", {"approve": True}, again))
            form.add_button(ui.button("Needs more work", "Say what's missing"), icon=ICON + "edit", on_click=lambda p: self.words(
                p, "Needs more work", "What's missing?", "e.g. The roof has holes", "Send", lambda p2, t: self.biz.act(p2, f"/api/bank/contracts/{int(cur['id'])}/review", {"approve": False, "reason": t}, again)))
        if can.get("submit") and cur:
            form.add_button(ui.button(f"\"{cur['name']}\" is finished", f"The client checks it, then {money.fmt(int(cur['cents']))} is paid"), icon=ICON + "check", on_click=lambda p: self.words(
                p, "Finish a stage", "Anything the client should know? (you can leave this empty)", "e.g. Ready to look at", "Finished",
                lambda p2, t: self.biz.act(p2, f"/api/bank/contracts/{int(cur['id'])}/submit", {"note": t}, again), empty=True))
        for pl in plans:
            tag = PLAN.get(pl["status"], pl["status"])
            form.add_button(ui.button(pl["company"]["name"], f"{money.fmt(int(pl['price']))} · {pl['days']} days · {tag}"), icon=ICON + "notes",
                            on_click=lambda p, x=pl: self.plan_page(p, d, x))
        for c in d.get("companies") or [] if can.get("plan") else []:
            had = next((x for x in plans if x["company"]["id"] == c["id"]), None)
            if had and had["status"] not in ("sent", "changes"):
                continue
            form.add_button(ui.button("Change your plan" if had else "Send a plan", f"As {c['name']}"), icon=ICON + "write", on_click=lambda p, c=c, h=had: self.plan_form(p, d, c, h))
        place = self.place(j)
        if place is not None and j["status"] in ("open", "building"):
            form.add_button(ui.button("Take me there", "GPS"), icon=ICON + "map", on_click=lambda p: self.plugin.gps.go(p, place))
        if can.get("extend"):
            form.add_button(ui.button("Give more time", "1 to 30 more days"), icon=ICON + "timer", on_click=lambda p: self.words(
                p, "Give more time", "How many more days? (1 to 30)", "7", "Give", lambda p2, t: self.biz.act(p2, f"{path}/extend", {"days": int(t) if t.isdigit() else 0}, again), start="7"))
        if can.get("end"):
            form.add_button(ui.button("§cEnd the job", "Get back what isn't paid yet"), icon=ICON + "close", on_click=lambda p: self.sure(
                p, "End the job?", "The company ran out of time. What isn't paid yet goes back to you.", "End the job", lambda p2: self.biz.act(p2, f"{path}/end", {}, self.site_changed(again)), again))
        if can.get("problem"):
            form.add_button(ui.button("Report a problem", "Staff decide who gets this stage's money"), icon=ICON + "warning", on_click=lambda p: self.words(
                p, "Report a problem", "What's wrong? Staff read this and decide who gets the money for this stage.", "Say what happened", "Report", lambda p2, t: self.biz.act(p2, f"{path}/problem", {"reason": t}, again)))
        if can.get("leave"):
            form.add_button(ui.button("§cLeave the job", "The rest goes back to the client"), icon=ICON + "back", on_click=lambda p: self.sure(
                p, "Leave the job?", "You keep what's already paid. The rest goes back to the client, and your team can't build there any more.", "Leave", lambda p2: self.biz.act(p2, f"{path}/leave", {}, self.site_changed(again)), again))
        if can.get("cancel"):
            form.add_button(ui.button("§cTake it down", "Nobody was hired yet"), icon=ICON + "trash", on_click=lambda p: self.sure(
                p, "Take it down?", "The job closes and every plan is turned down.", "Take it down", lambda p2: self.biz.act(p2, f"{path}/cancel", {}, self.open), again))
        ui.back(form, self.open)
        player.send_form(form)

    def place(self, j):
        """Where the job is, for GPS, or None."""
        gps, plot = getattr(self.plugin, "gps", None), j.get("plot")
        if gps is None:
            return None
        if plot:
            p = next((x for x in self.plugin.plots.plots.values() if str(x.get("id")) == str(plot["id"])), None)
            if p is not None:
                return gps.plot_place(p)
        return gps.spot_place(j["title"], j["where"]) if j.get("where") else None

    # ---------- plans ----------
    def plan_page(self, player, d, pl):
        j = d["job"]
        path = f"{PATH}/{int(j['id'])}/plans/{int(pl['id'])}"

        def again(p):
            self.job(p, j["id"])
        about = ([f"{pl['stars']} of 5 stars"] if pl.get("stars") else []) + [f"{pl['done']} build{'s' if pl['done'] != 1 else ''} finished" if pl.get("done") else "First build here"]
        lines = [ui.intro(" · ".join(about)), f"§f{pl['text']}§r", "\n".join([ui.kv("Price", ui.money(int(pl["price"]))), ui.kv("Ready in", f"{pl['days']} days"), ui.kv("Status", PLAN.get(pl["status"], pl["status"]))]),
                 ui.section("Paid in stages") + "\n" + "\n".join(f"§f{s['name']}§r  §7{ui.money(int(s['cents']))}" for s in pl.get("stages") or [])]
        if pl.get("note") and pl["status"] == "changes":
            lines.append(f"§6Asked to change: {pl['note']}")
        if pl.get("images"):
            lines.append(f"§7This plan has {len(pl['images'])} picture{'s' if len(pl['images']) != 1 else ''}. See them on biz.galaxymc.us, under Jobs.")
        form = ActionForm(title=ui.app_title("biz", pl["company"]["name"], "build"), content=ui.page(lines))
        if d.get("client") and j["status"] == "open":
            if pl["status"] == "sent":
                form.add_button(ui.button("§aApprove this plan", f"The bank holds {ui.money(int(pl['price']))}"), icon=ICON + "check", on_click=lambda p: self.sure(
                    p, f"Hire {pl['company']['name']}?", f"{ui.money(int(pl['price']))} leaves your account now and the bank holds it. Each stage is paid when you approve it."
                    + (" Until the job ends, their team can build on this plot. They can't open your chests." if j.get("plot") else ""),
                    "Approve and hire", lambda p2: self.biz.act(p2, f"{path}/approve", {"version": pl["version"]}, self.site_changed(again)), again))
                form.add_button(ui.button("Ask for changes", "They send a new version"), icon=ICON + "edit", on_click=lambda p: self.words(
                    p, "Ask for changes", "What should they change?", "e.g. A bigger garden", "Ask", lambda p2, t: self.biz.act(p2, f"{path}/changes", {"note": t}, again)))
            if pl["status"] in ("sent", "changes"):
                form.add_button(ui.button("Turn down", "They can't send another"), icon=ICON + "close", on_click=lambda p: self.biz.act(p, f"{path}/decline", {}, again))
        elif j["status"] == "open" and pl["status"] in ("sent", "changes"):
            form.add_button(ui.button("Take the plan back"), icon=ICON + "trash", on_click=lambda p: self.biz.act(p, f"{path}/withdraw", {}, again))
        ui.back(form, again)
        player.send_form(form)

    def plan_form(self, player, d, c, had=None):
        j = d["job"]
        budget = int(j["budget"])
        names = ", ".join(s["name"] for s in had["stages"]) if had else "Foundation, Walls and roof, Inside and finish"

        def submit(p, data):
            try:
                text, price, days, stages = json.loads(data)
                cents = money.parse(str(price).strip().lstrip("$"))
                n = int(str(days).strip())
            except (TypeError, ValueError):
                return ui.say(p, "bad", "Write the price and the days as numbers.")
            if not cents or cents > budget:
                return ui.say(p, "bad", f"The price can be up to the budget: {ui.money(budget)}.")
            parts = stage_names(stages)
            if not 1 <= len(parts) <= MAX_STAGES:
                return ui.say(p, "bad", f"Write 1 to {MAX_STAGES} stages with commas between them.")
            body = {"company": c["id"], "text": str(text or "").strip(), "price": cents, "days": n, "stages": parts}
            if had and cents == int(had["price"]) and parts == [s["name"] for s in had["stages"]]:
                body["stages"] = had["stages"]   # same price and stages: keep the amounts that were set on the website
            self.biz.act(p, f"{PATH}/{int(j['id'])}/plans", body, lambda p2: self.job(p2, j["id"]))
        player.send_form(ModalForm(title=ui.app_title("biz", "Change your plan" if had else "Send a plan", "build"), submit_button="Send", on_submit=submit, controls=[
            TextInput((f"§6The client asked: {had['note']}§r\n" if had and had.get("note") else "") + "What will you build?", "Red brick walls, dark oak beams, big windows...", had["text"] if had else ""),
            TextInput(f"Your price (up to {ui.money(budget)})", "e.g. 1200", plain(had["price"]) if had else ""),
            TextInput("Days you need (1 to 60)", "7", str(had["days"] if had else min(7, int(j.get("days") or 7)))),
            TextInput("Stages, with commas. The price is split evenly over them (set your own amounts on biz.galaxymc.us).", "Foundation, Walls, Roof", names)]))

    # ---------- small forms ----------
    def site_changed(self, then):
        """After a company was hired or a job ended: ask the website for the sites right away (they're read once a minute)."""
        def done(p):
            self.plugin.bank.refresh_soon()
            then(p)
        return done

    @staticmethod
    def words(player, title, label, hint, button, done, start="", empty=False):
        def submit(p, data):
            try:
                text = str(json.loads(data)[0] or "").strip()
            except (TypeError, ValueError, IndexError):
                text = ""
            if not text and not empty:
                return ui.say(p, "warn", "Nothing was written, so nothing changed.")
            done(p, text)
        player.send_form(ModalForm(title=ui.app_title("biz", title, "build"), controls=[TextInput(label, hint, start)], submit_button=button, on_submit=submit))

    @staticmethod
    def sure(player, title, text, button, yes, no):
        form = ActionForm(title=ui.app_title("biz", title, "build"), content=ui.intro(text))
        form.add_button(ui.button(button), icon=ICON + "check", on_click=yes)
        ui.back(form, no)
        player.send_form(form)


def plain(cents):
    """Cents as a number to type: 1500 or 12.50."""
    return str(int(cents) // 100) if int(cents) % 100 == 0 else f"{int(cents) / 100:.2f}"
