"""Search (2.174): one place in the GalaxySMP Menu (and the phone) that finds any feature, so nobody has to remember
commands like /farmers or /bounty. Type a word ("bank", "car", "fish", "job"), tap a result, and it opens.

Every result opens the feature the same way its command would (it runs the plugin's own command handler), so a
feature behaves exactly the same from here. Features whose commands were taken out of the command list (MENU_ONLY:
fewer commands, more roleplay) still open from here for everyone. Staff tools only show for staff.

Plain data and text in, plain text out where possible, so the search itself is easy to test (see tests/test_finder.py).
"""
import json
import types

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import ui

I = lambda n: f"textures/ui/gsmp_mi_{n}"

# (command, args, name, what it is, search words, icon, group). The command is what the result runs.
FEATURES = [
    # getting around
    ("spawn", [], "Spawn", "Go back to spawn", "spawn hub center start", I("home"), "Getting around"),
    ("homes", [], "My homes", "Teleport home, add or remove homes", "home homes house base sethome delhome teleport", I("home"), "Getting around"),
    ("warp", [], "Warps", "Visit places players made", "warp warps visit places shops builds", I("warp"), "Getting around"),
    ("back", [], "Go back", "Back to where you died or last teleported from", "back death died return", I("back"), "Getting around"),
    ("rtp", [], "Random spot in the wild", "Teleport somewhere new to explore", "rtp wild random explore teleport", I("map"), "Getting around"),
    ("tpa", [], "Teleport to a player", "Ask to teleport to someone", "tpa teleport player friend visit", I("users"), "Getting around"),
    ("gps", [], "GPS", "Directions to an address, shop or place", "gps directions address map navigate find street", I("map"), "Getting around"),
    ("map", [], "Server map", "The map item (same as galaxymc.us/map)", "map world", I("map"), "Getting around"),
    ("car", [], "My cars", "Bring your car, put it away, lock it, keys", "car cars vehicle drive truck keys", I("car"), "Getting around"),
    ("car", ["parking"], "Find parking", "Garages and meters near you", "parking park garage meter space spot", I("map"), "Getting around"),
    ("dmv", [], "DMV", "Driver's license, buy a car, registration", "dmv license driving car buy registration id", I("license"), "Getting around"),
    ("airport", [], "Airport", "Book a flight", "airport flight fly plane travel", I("plane"), "Getting around"),
    # money and work
    ("money", [], "My money", "Your cash and how to send it", "money cash balance wallet coins", I("coins"), "Money and work"),
    ("pay", [], "Pay a player", "Send money to someone", "pay send money give transfer", I("send"), "Money and work"),
    ("baltop", [], "Richest players", "The money leaderboard", "baltop richest top money leaderboard", I("trophy"), "Money and work"),
    ("bank", [], "Bank", "Accounts, cards, loans and contracts", "bank account card loan savings deposit atm", I("wallet"), "Money and work"),
    ("jobs", [], "Jobs", "Pick a job and earn while you play", "job jobs work earn miner farmer hunter builder", I("business"), "Money and work"),
    ("business", [], "My business", "Start a company, hire, pay wages, shares", "business company biz shares stocks hire employees", I("business"), "Money and work"),
    ("business", ["build"], "Build jobs", "Hire a construction company, or be one", "build builder construction company house contractor hire builders", I("bricks"), "Money and work"),
    ("shop", [], "Shop", "Buy and sell items", "shop buy sell store items", I("store"), "Money and work"),
    ("sell", [], "Sell items", "Sell what you're carrying", "sell items inventory", I("coins"), "Money and work"),
    ("ah", [], "Auction House", "Buy from players, sell your items", "ah auction market buy sell", I("tag"), "Money and work"),
    ("trade", [], "Trade offers", "Item trades offered to you", "trade trades offer swap", I("items"), "Money and work"),
    ("farmers", [], "Farmers Market", "Sell crops or buy them", "farmers market crops farm wheat sell food", I("wheat"), "Money and work"),
    ("restaurant", [], "Restaurants", "Order food or run your restaurant", "restaurant food eat order kitchen cook", I("apple"), "Money and work"),
    ("bounty", [], "Bounties", "Get items brought to you for a reward", "bounty bounties reward request items", I("target"), "Money and work"),
    ("plan", [], "My membership", "Your Galaxy+ / Pro+ plan", "plan membership subscription galaxy+ pro+ rank", I("crown"), "Money and work"),
    # city life
    ("government", [], "Government", "Agencies, papers, laws, petitions", "government gov agency laws vote petition mayor president tax", I("gavel"), "City life"),
    ("police", [], "Police", "Fines and tickets, a towed car, report a crime", "police crime fine ticket tow towed impound jail wanted cop report", I("shield"), "City life"),
    ("court", [], "Court", "File a case, contest a fine", "court judge case lawyer fine contest", I("gavel"), "City life"),
    ("school", [], "School", "Courses that unlock jobs", "school course class learn license police judge pilot", I("guide"), "City life"),
    ("plot", [], "My plot", "Claim, manage, sell or rent plots", "plot land claim house property rent", I("build"), "City life"),
    ("hotel", [], "Hotels", "Your room, and hotels with free rooms", "hotel hotels room night key card motel resort stay check in", I("bed"), "City life"),
    ("elevator", [], "Elevators", "The Elevator Tool", "elevator lift floor", I("up"), "City life"),
    ("paper", [], "Newspaper", "The Galaxy Gazette, today's paper", "paper newspaper gazette news", I("write"), "City life"),
    ("phone", [], "Phone", "Your phone and its apps", "phone apps camera notes delivery", I("phone"), "City life"),
    # friends and fun
    ("party", [], "Party", "Invite friends and play together", "party group friends invite", I("party"), "Friends and fun"),
    ("dm", [], "Messages", "Send a direct message", "dm message chat mail whisper", I("mail"), "Friends and fun"),
    ("call", [], "Voice call", "Call a friend", "call voice talk", I("unmute"), "Friends and fun"),
    ("club", [], "Clubs", "Your clubs and their hangout", "club clubs group hangout", I("users"), "Friends and fun"),
    ("town", [], "Town", "Your town and its chat", "town city neighbors", I("castle"), "Friends and fun"),
    ("events", [], "Events", "Concerts, parties and shows, with tickets", "events concert party show ticket", I("fireworks"), "Friends and fun"),
    ("league", [], "Sports leagues", "Standings and next matches", "league sports team match score", I("trophy"), "Friends and fun"),
    ("pet", [], "Pets", "Your pets", "pet pets penguin bunny blub dumpling animal", I("heart"), "Friends and fun"),
    ("minigames", [], "Minigames", "Host, join or watch minigames", "minigames games play bedwars spleef", I("games"), "Friends and fun"),
    ("bedwars", [], "Bedwars", "Play Bedwars", "bedwars bed wars", I("bed"), "Friends and fun"),
    ("pvp", [], "PvP", "Free-for-all, duels, ranked", "pvp fight duel ranked arena", I("swords"), "Friends and fun"),
    ("dungeon", [], "Dungeons", "Co-op dungeons with your party", "dungeon dungeons coop boss", I("castle"), "Friends and fun"),
    ("raid", [], "Raids", "Join a boss raid", "raid boss", I("sword"), "Friends and fun"),
    ("parkour", [], "Parkour", "Courses and records", "parkour jump course race", I("follow"), "Friends and fun"),
    ("fishing", [], "Fishing tournament", "Standings or when the next one starts", "fishing fish tournament contest", I("fish"), "Friends and fun"),
    ("merchant", [], "Traveling Merchant", "Rare items while it's in town", "merchant trader rare", I("store"), "Friends and fun"),
    ("worldevent", [], "World event", "What's happening right now", "world event happening now", I("star"), "Friends and fun"),
    ("winter", [], "Winter event", "Daily gifts and the Winter Shop", "winter snow christmas gift snowball", I("snowflake"), "Friends and fun"),
    ("holiday", [], "Holiday event", "Holiday gifts and games", "holiday gift chanukah hanukkah", I("gift"), "Friends and fun"),
    # you
    ("daily", [], "Daily reward", "Claim today's reward", "daily reward free gift streak", I("gift"), "You"),
    ("quests", [], "Today's quests", "3 new goals every day", "quests quest goals tasks daily", I("check"), "You"),
    ("achievements", [], "Achievements", "Milestones and rewards", "achievements milestones badges", I("trophy"), "You"),
    ("stats", [], "My stats", "Your playtime, kills, blocks and more", "stats statistics playtime", I("tip"), "You"),
    ("skills", [], "Skills", "Mining, Farming, Cooking, Driving, Fishing", "skills level mining farming cooking driving", I("star"), "You"),
    ("goal", [], "Server goal", "The goal everyone works on together", "goal server community progress", I("target"), "You"),
    ("cosmetics", [], "Cosmetics", "Particle trails and join effects", "cosmetics trail particles effects", I("skins"), "You"),
    ("fashion", [], "Fashion", "Seasonal outfits", "fashion clothes outfit wear", I("shirt"), "You"),
    ("link", [], "Link my account", "Connect to galaxymc.us", "link website account connect", I("invite"), "You"),
    ("afk", [], "Away (AFK)", "Mark yourself away or back", "afk away", I("timer"), "You"),
    # help
    ("guide", [], "Help & rules", "Server info, rules and commands", "help guide rules info commands", I("guide"), "Help"),
    ("support", [], "Ask staff for help", "Your message goes to the staff team", "support staff help admin question problem", I("users"), "Help"),
    ("report", [], "Report a player", "Someone breaking the rules", "report rule breaker grief cheat hack", I("warning"), "Help"),
    # staff
    ("mod", [], "Moderation panel", "Warn, mute, kick, ban, reports", "mod moderation ban kick mute warn reports", I("shield"), "Staff"),
    ("announcement", [], "Announcements", "Announce something to everyone", "announcement announce broadcast", I("write"), "Staff"),
    ("shift", ["status"], "Staff shift", "On, break, back, off", "shift staff duty", I("timer"), "Staff"),
    ("inspect", [], "Block inspector", "Who placed or broke blocks", "inspect blocks grief log", I("search"), "Staff"),
    ("ranks", [], "Ranks", "Manage ranks", "ranks rank roles permissions", I("crown"), "Staff"),
    ("plotaxe", [], "Plot Axe", "Make plots and protected areas", "plotaxe plot axe protect area", I("build"), "Staff"),
    ("editor", [], "Editor", "Fill, copy, move and undo blocks, build roads", "editor edit worldedit fill replace copy paste move undo road build wand", I("blocks"), "Staff"),
    ("street", [], "Roads and streets", "Road Builder and street signs", "road street sign builder lanes", I("car"), "Staff"),
    ("shopnpc", [], "Shop NPC", "Place a shop NPC here", "npc shopnpc desk", I("store"), "Staff"),
]
GROUPS = ["Getting around", "Money and work", "City life", "Friends and fun", "You", "Help", "Staff"]
POPULAR = ["homes", "bank", "jobs", "car", "gps", "shop", "daily", "government"]
# Commands taken out of the command list (fewer commands to remember): they open from Search and the menus instead.
# Their permission default is "op" in plugin.py, so players don't see them when typing /, but Search opens them for everyone.
MENU_ONLY = {"baltop", "plan", "homes", "delhome", "goal", "achievements", "stats", "quests", "skills", "cosmetics", "hotel"}


def words(text):
    return [w for w in "".join(c.lower() if c.isalnum() or c == "+" else " " for c in str(text)).split() if w]


def score(feature, query):
    """How well a feature matches what was typed: 0 is no match. Every typed word has to match something."""
    cmd, _a, name, desc, kw, _i, group = feature
    q = words(query)
    if not q:
        return 0
    name_w, kw_w, desc_w = words(name), words(kw) + [cmd], words(desc + " " + group)
    total = 0
    for w in q:
        best = 0
        for pool, exact, start in ((name_w, 10, 6), (kw_w, 8, 5), (desc_w, 3, 2)):
            for x in pool:
                if x == w:
                    best = max(best, exact)
                elif x.startswith(w) and len(w) >= 2:
                    best = max(best, start)
                elif len(w) >= 4 and w in x:
                    best = max(best, start - 1)
        if not best:
            return 0
        total += best
    return total


def search(query, features=FEATURES, limit=12):
    hits = [(score(f, query), i, f) for i, f in enumerate(features)]
    hits = [h for h in hits if h[0] > 0]
    hits.sort(key=lambda h: (-h[0], h[1]))
    return [h[2] for h in hits[:limit]]


class Finder:
    def __init__(self, plugin):
        self.plugin = plugin
        self.before = {}   # player id -> what to do before a result opens (leave the Main Menu)

    # ---------- what this player can see ----------
    def extra(self):
        """Features from other parts of the plugin that aren't a command (opened by a function)."""
        out = []
        if getattr(self.plugin, "uniforms", None) is not None:
            out.append(("@work", [], "Work shift", "Start or end a shift in your work uniform", "work shift uniform duty clock in out police chef cashier firefighter",
                        I("shirt"), "Money and work"))
        np = getattr(self.plugin, "newplayer", None)
        if np is not None:
            out.append(("@firststeps", [], "First Steps", "A short guide: ID, job, bank account, home", "start new tutorial guide begin first steps help",
                        I("guide"), "Help"))
        if getattr(self.plugin, "fire", None) is not None:
            out.append(("@fire", [], "Fire department", "Work as a firefighter, get an extinguisher", "fire firefighter department truck hose station alarm hydrant extinguisher job",
                        I("flame"), "City life"))
        return out

    def allowed(self, player, feature):
        cmd = feature[0]
        if cmd.startswith("@"):
            return True
        cmds = getattr(self.plugin, "commands", None) or {}
        c = cmds.get(cmd)
        if c is None:
            return False
        if cmd in MENU_ONLY:
            return True
        perm = (c.get("permissions") or [None])[0]
        try:
            return not perm or player.has_permission(perm)
        except Exception:
            return False

    def features(self, player):
        return [f for f in FEATURES + self.extra() if self.allowed(player, f)]

    # ---------- opening a feature ----------
    # these commands need a name, an amount or a code: a short form asks for it first
    ASKS = {"pay": ("Pay a player", ["player", ("Amount", "e.g. 250 or 2.5k")], "Pay"),
            "tpa": ("Teleport to a player", ["player"], "Send request"),
            "tpahere": ("Bring a player to you", ["player"], "Send request"),
            "call": ("Voice call", ["player"], "Call"),
            "dm": ("Send a message", [("To (player name)", "e.g. Steve"), ("Message", "Hi!")], "Send"),
            "link": ("Link my account", [("Your code from galaxymc.us (Community > Link)", "e.g. 4F7KQ2")], "Link")}

    def others(self, player):
        try:
            return sorted((p.name for p in self.plugin.server.online_players if p.unique_id != player.unique_id), key=str.lower)
        except Exception:
            return []

    def ask_then_run(self, player, cmd):
        title, fields, verb = self.ASKS[cmd]
        names = self.others(player)
        controls = []
        for f in fields:
            if f == "player":
                if not names:
                    return ui.say(player, "info", "Nobody else is online right now.")
                controls.append(Dropdown("Player", names, 0))
            else:
                controls.append(TextInput(f[0], f[1], ""))

        def submit(p, data):
            try:
                vals = json.loads(data)
            except (ValueError, TypeError):
                return
            args = []
            for f, v in zip(fields, vals):
                if f == "player":
                    try:
                        args.append(names[int(v)])
                    except (ValueError, IndexError, TypeError):
                        return
                else:
                    args.append(str(v or "").strip())
            if any(not a for a in args):
                return ui.say(p, "bad", "Please fill in every box.")
            if cmd == "dm":
                args = [args[0], args[1]]
            self.plugin.on_command(p, types.SimpleNamespace(name=cmd), args)
        player.send_form(ModalForm(title=ui.title(title), controls=controls, submit_button=verb, on_submit=submit))

    def run(self, player, feature):
        cmd, args = feature[0], list(feature[1])
        if cmd == "@work":
            return self.plugin.uniforms.menu(player)
        if cmd == "@firststeps":
            return self.plugin.newplayer.open(player)
        if cmd == "@fire":
            return self.plugin.fire.station(player)
        if cmd in self.ASKS and not args:
            return self.ask_then_run(player, cmd)
        try:
            self.plugin.on_command(player, types.SimpleNamespace(name=cmd), args)
        except Exception as e:
            self.plugin.logger.warning(f"Search: opening {cmd} failed: {e}")
            ui.say(player, "bad", "Sorry, that didn't open. Please tell staff.")

    # ---------- the menus ----------
    def row(self, form, f):
        form.add_button(ui.button(f[2], f[3]), icon=f[5], on_click=lambda p, f=f: self.pick(p, f))

    def pick(self, player, f):
        """A result was tapped. Opened from the Main Menu: leave the menu first, then open it a moment later."""
        before = self.before.pop(str(player.unique_id), None)
        if before is None:
            return self.run(player, f)
        before(player)
        from endstone_galaxylink.safety import later
        later(self.plugin, player, lambda p: self.run(p, f), 2)

    def open(self, player, back=None, before=None):
        """The Search page: a search box, popular things and every group of features."""
        if before is not None:
            self.before[str(player.unique_id)] = before
        feats = self.features(player)
        by = {f[0]: f for f in reversed(feats)}   # the first one of a command: "My cars", not "Find parking"
        form = ActionForm(title=ui.title("Search"), content=ui.intro("Find anything on GalaxySMP. Tap Search and type a word, like bank, car or fish."))
        form.add_button(ui.button("Search", "Type what you're looking for"), icon=I("search"), on_click=lambda p: self.ask(p, back))
        for key in POPULAR:
            if key in by:
                self.row(form, by[key])
        for g in GROUPS:
            n = sum(1 for f in feats if f[6] == g)
            if n:
                form.add_button(ui.button(g, f"{n} thing{'s' if n != 1 else ''}"), icon=I("menu"), on_click=lambda p, g=g: self.group(p, g, back))
        if back is not None:
            ui.back(form, back)
            form.on_close = back
        else:
            ui.close(form)
        player.send_form(form)

    def ask(self, player, back=None, last=""):
        def submit(p, data):
            try:
                q = str(json.loads(data)[0] or "").strip()
            except (ValueError, IndexError, TypeError):
                q = ""
            if not q:
                return self.open(p, back)
            self.results(p, q, back)
        player.send_form(ModalForm(title=ui.title("Search"), controls=[TextInput("What are you looking for?", "e.g. bank, car, job, fish", last)],
                                   submit_button="Search", on_submit=submit, on_close=lambda p: self.open(p, back)))

    def results(self, player, query, back=None):
        hits = search(query, self.features(player))
        if hits:
            intro = ui.intro(f"{len(hits)} result{'s' if len(hits) != 1 else ''} for \"{ui.clip(query, 30)}\"")
        else:
            intro = ui.intro(f"Nothing found for \"{ui.clip(query, 30)}\". Try another word, or browse the groups.")
        form = ActionForm(title=ui.title("Search"), content=intro)
        for f in hits:
            self.row(form, f)
        form.add_button(ui.button("Search again", "Type another word"), icon=I("search"), on_click=lambda p: self.ask(p, back, query))
        ui.back(form, lambda p: self.open(p, back))
        if back is not None:
            form.on_close = lambda p: self.open(p, back)
        player.send_form(form)

    def group(self, player, g, back=None):
        form = ActionForm(title=ui.title(g), content="")
        for f in self.features(player):
            if f[6] == g:
                self.row(form, f)
        ui.back(form, lambda p: self.open(p, back))
        if back is not None:
            form.on_close = lambda p: self.open(p, back)
        player.send_form(form)
