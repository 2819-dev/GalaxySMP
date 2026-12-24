"""Police and courts (2.142).

Roles      Staff appoint Police Officers, a Police Chief and Judges (/police setup > People). The chief can hire and fire
           officers too. Staff can do everything an officer or a judge can.
Police     Officers fine players near them (up to the fine limit) and arrest them (jail, up to the jail limit). They read
           crime reports from the Police Desk, look up a player's record, release prisoners and send a case to court.
           Officers open and close Cell Doors. Crouch and tap a player for the police actions on them.
Fines      A fine is due in a few days (Rules). Pay it with /police (cash or card) or contest it in court. When it is
           overdue it is taken from the player's cash once they have enough; until then they are on the Wanted Board.
           Fines and bail go to the government's bank account (galaxymc.us #Bank), like property tax.
Tickets    Parking, speeding and other driving tickets are fines with a `kind` and the car's plate (Police.ticket): the
           same paying, contesting, due dates and Wanted Board. Officers and cameras both write them that way.
Jail       A prisoner is put on a free Jail Bunk near the officer and can't walk more than a few blocks from it, use
           teleport commands or leave by dying: they're put back. Time only counts while they are online. Bail (when
           the Rules allow it) gets them out early. At the end they're let out where they were arrested.
Courts     Anyone can file a case against a player (a crime, or a money claim), or contest a fine. Players give
           statements at a Witness Stand. Judges see the docket at the Judge's Bench (or /court), call the court to
           order, and rule: guilty or not, with a fine, jail time and money paid to the other side. A judge can't rule on
           a case they are part of. Rulings are public (/court > Court records).
Furniture  Police Desk, Jail Bunk, Cell Door, Wanted Board, Police Barrier, Judge's Bench, Witness Stand, Court Bench
           (resource-pack/draw_police.py). No recipe: staff get them in /police setup > Get furniture. Placing a desk,
           bunk, door, board, bench or stand registers it here; tapping one registers it too (for ones placed before).
"""
import json
import math
import re
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

ICON = "textures/ui/gsmp_mi_shield"
COURT_ICON = "textures/ui/gsmp_mi_gavel"
JAIL_ICON = "textures/ui/gsmp_mi_lock"
FINE_ICON = "textures/ui/gsmp_mi_coins"
WANTED_ICON = "textures/ui/gsmp_mi_warning"
WRITE_ICON = "textures/ui/gsmp_mi_write"
SEARCH_ICON = "textures/ui/gsmp_mi_search"
USERS_ICON = "textures/ui/gsmp_mi_users"
SETTINGS_ICON = "textures/ui/gsmp_mi_settings"
CHECK_ICON = "textures/ui/gsmp_mi_check"
CLOSE_ICON = "textures/ui/gsmp_mi_close"

DESK, BUNK, DOOR, BOARD = "galaxysmp:police_desk", "galaxysmp:jail_bunk", "galaxysmp:cell_door", "galaxysmp:wanted_board"
BENCH, STAND, BARRIER, PEW = "galaxysmp:judge_bench", "galaxysmp:witness_stand", "galaxysmp:police_barrier", "galaxysmp:court_bench"
KINDS = {DESK: "desk", BUNK: "cell", DOOR: "door", BOARD: "board", BENCH: "bench", STAND: "stand"}
KIND_NAMES = {"desk": "Police Desks", "cell": "Jail cells (bunks)", "door": "Cell Doors", "board": "Wanted Boards",
              "bench": "Judge's Benches", "stand": "Witness Stands"}
FURNITURE = [(DESK, "Police Desk", "Pay fines, report a crime, officers' tools"), (BUNK, "Jail Bunk", "One per cell: prisoners are put here"),
             (DOOR, "Cell Door", "Only police open it. Stack two"), (BOARD, "Wanted Board", "Shows who is wanted"),
             (BARRIER, "Police Barrier", "Decoration"), (BENCH, "Judge's Bench", "The court: docket and rulings"),
             (STAND, "Witness Stand", "Give a statement in a case"), (PEW, "Court Bench", "Decoration: the public gallery"),
             ("galaxysmp:parking_meter", "Parking Meter", "City parking by a street: tap it to set it up"),
             ("galaxysmp:parking_station", "Parking Pay Station", "Runs a city garage or parking lot"),
             ("galaxysmp:no_parking_sign", "No Parking Sign", "Cars near it can be ticketed and towed")]

ROLES = {"officer": "Police Officer", "chief": "Police Chief", "judge": "Judge"}
DEFAULTS = {"max_fine": 500000, "max_jail": 30, "pay_days": 3, "bail_per_minute": 10000, "filing_fee": 0,
            "court_max_fine": 2500000, "court_max_jail": 60,
            "parking_fine": 2500, "no_parking_fine": 5000, "blocking_fine": 7500, "tow_fee": 10000,
            "speeding": 2500}
RULE_LABELS = [("max_fine", "Biggest fine an officer can give ($)", "money"), ("max_jail", "Longest arrest (minutes)", "int"),
               ("pay_days", "Days to pay a fine", "int"), ("bail_per_minute", "Bail per minute left ($, 0 = no bail)", "money"),
               ("filing_fee", "Fee to file a court case ($)", "money"), ("court_max_fine", "Biggest fine a judge can give ($)", "money"),
               ("court_max_jail", "Longest jail sentence a judge can give (minutes)", "int"),
               ("parking_fine", "Ticket: parked without paying ($)", "money"), ("no_parking_fine", "Ticket: no parking zone ($)", "money"),
               ("blocking_fine", "Ticket: blocking the way ($)", "money"), ("tow_fee", "Fee for a towed car ($)", "money"),
               ("speeding", "Speeding ticket ($, 0 = none; double from 20 km/h over the limit, triple from 30)", "money")]
FINE_RANGE = 16          # officers fine players this close (staff: anywhere)
ARREST_RANGE = 6         # ...and arrest players this close
CELL_RADIUS = 5          # a prisoner further than this from their bunk is put back
ORDER_RANGE = 32         # "court is in session" reaches players this close to the bench
MAX_OPEN_CASES = 3       # open cases one player can have filed
MAX_STATEMENTS = 30
ALLOWED_IN_JAIL = {"police", "fines", "cop", "court", "courts", "judge", "msg", "tell", "w", "r", "reply", "dm", "msgweb", "support",
                   "helpme", "report", "guide", "help", "rules", "money", "bal", "balance", "afk", "p", "pc", "tc", "town", "whois", "profile"}


def parse_money(text):
    """'250', '$1,000', '2.5k' -> cents; '0' or blank -> 0; None when it isn't an amount."""
    if str(text or "").strip().lstrip("$").strip() in ("", "0", "0.0", "0.00"):
        return 0
    try:
        v = money.parse(text)
    except Exception:
        return None
    return v if v is not None and v >= 0 else None


def parse_int(text):
    try:
        v = int(float(str(text).strip()))
    except (TypeError, ValueError):
        return None
    return v if v >= 0 else None


def mins(m):
    m = max(0, int(math.ceil(m)))
    if m < 60:
        return f"{m} min"
    return f"{m // 60} h {m % 60} min" if m % 60 else f"{m // 60} h"


def day(t):
    return time.strftime("%d %b %Y", time.gmtime(t or 0))


def clean(text, n):
    return " ".join(str(text or "").replace("§", "").split())[:n]


def place_key(dim, x, y, z):
    return f"{dim}:{int(x)}:{int(y)}:{int(z)}"


def split_key(key):
    dim, x, y, z = key.rsplit(":", 3)
    return dim, int(x), int(y), int(z)


class Store:
    """Fines, jail time, crime reports and court cases (sqlite, in economy.db). Plain data: no game objects."""

    def __init__(self, db):
        self.db = db
        db.executescript("""
            CREATE TABLE IF NOT EXISTS police_fines (
                id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT NOT NULL, name TEXT, by_xuid TEXT, by_name TEXT,
                cents INTEGER NOT NULL, reason TEXT, at REAL, due REAL,
                status TEXT NOT NULL DEFAULT 'due',     -- due | overdue | contested | paid | cancelled
                payee TEXT NOT NULL DEFAULT 'government', payee_name TEXT, case_id INTEGER, paid_at REAL);
            CREATE INDEX IF NOT EXISTS police_fines_who ON police_fines (xuid, status);
            CREATE TABLE IF NOT EXISTS police_jail (
                id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT NOT NULL, name TEXT, by_xuid TEXT, by_name TEXT,
                minutes INTEGER NOT NULL, left REAL NOT NULL, reason TEXT, at REAL,
                status TEXT NOT NULL DEFAULT 'waiting',  -- waiting (a court sentence, starts when they're online) | serving | done | released | bailed
                cell TEXT, back TEXT, case_id INTEGER, ended REAL);
            CREATE INDEX IF NOT EXISTS police_jail_who ON police_jail (xuid, status);
            CREATE TABLE IF NOT EXISTS police_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT, name TEXT, suspect_xuid TEXT, suspect_name TEXT, what TEXT,
                place TEXT, at REAL, status TEXT NOT NULL DEFAULT 'open', handled_by TEXT, outcome TEXT);
            CREATE TABLE IF NOT EXISTS court_cases (
                id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,   -- case | claim | contest
                plaintiff_xuid TEXT, plaintiff_name TEXT, defendant_xuid TEXT, defendant_name TEXT, text TEXT,
                claim_cents INTEGER DEFAULT 0, fine_id INTEGER, status TEXT NOT NULL DEFAULT 'open',
                judge_xuid TEXT, judge_name TEXT, verdict TEXT, ruling TEXT, at REAL, ruled_at REAL, statements TEXT DEFAULT '[]');
            CREATE INDEX IF NOT EXISTS court_cases_status ON court_cases (status);
        """)
        have = {row[1] for row in db.execute("PRAGMA table_info(police_fines)").fetchall()}
        for col, sort in (("kind", "TEXT NOT NULL DEFAULT 'fine'"), ("plate", "TEXT")):   # fine | parking | speeding | ...
            if col not in have:
                db.execute(f"ALTER TABLE police_fines ADD COLUMN {col} {sort}")
        db.commit()

    def _rows(self, sql, args=(), one=False):
        cur = self.db.execute(sql, args)
        cols = [c[0] for c in cur.description]
        rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        return (rows[0] if rows else None) if one else rows

    # ---------- fines ----------
    def add_fine(self, xuid, name, by_xuid, by_name, cents, reason, days, payee="government", payee_name=None, case_id=None, now=None,
                 kind="fine", plate=None):
        now = now or time.time()
        cur = self.db.execute("INSERT INTO police_fines (xuid, name, by_xuid, by_name, cents, reason, at, due, payee, payee_name, case_id, kind, plate) "
                              "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                              (str(xuid), name, str(by_xuid or ""), by_name, int(cents), reason, now, now + days * 86400, str(payee), payee_name, case_id,
                               kind, plate))
        self.db.commit()
        return cur.lastrowid

    def fine(self, fid):
        return self._rows("SELECT * FROM police_fines WHERE id = ?", (int(fid),), one=True)

    def open_fines(self, xuid):
        return self._rows("SELECT * FROM police_fines WHERE xuid = ? AND status IN ('due', 'overdue', 'contested') ORDER BY due", (str(xuid),))

    def set_fine(self, fid, status, **extra):
        sets = ", ".join(["status = ?"] + [f"{k} = ?" for k in extra])
        self.db.execute(f"UPDATE police_fines SET {sets} WHERE id = ?", (status, *extra.values(), int(fid)))
        self.db.commit()

    def owed_now(self, now=None):
        """Fines past their due date that aren't paid yet."""
        return self._rows("SELECT * FROM police_fines WHERE status IN ('due', 'overdue') AND due <= ? ORDER BY due", (now or time.time(),))

    # ---------- jail ----------
    def add_jail(self, xuid, name, by_xuid, by_name, minutes, reason, status="serving", cell=None, back=None, case_id=None, now=None):
        cur = self.db.execute("INSERT INTO police_jail (xuid, name, by_xuid, by_name, minutes, left, reason, at, status, cell, back, case_id) "
                              "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                              (str(xuid), name, str(by_xuid or ""), by_name, int(minutes), float(minutes) * 60, reason, now or time.time(),
                               status, cell, json.dumps(back) if back else None, case_id))
        self.db.commit()
        return cur.lastrowid

    def jail_of(self, xuid, statuses=("serving",)):
        marks = ",".join("?" * len(statuses))
        return self._rows(f"SELECT * FROM police_jail WHERE xuid = ? AND status IN ({marks}) ORDER BY id LIMIT 1", (str(xuid), *statuses), one=True)

    def serving(self):
        return self._rows("SELECT * FROM police_jail WHERE status = 'serving' ORDER BY id")

    def set_jail(self, jid, **fields):
        sets = ", ".join(f"{k} = ?" for k in fields)
        self.db.execute(f"UPDATE police_jail SET {sets} WHERE id = ?", (*fields.values(), int(jid)))
        self.db.commit()

    # ---------- crime reports ----------
    def add_report(self, xuid, name, suspect_xuid, suspect_name, what, place, now=None):
        cur = self.db.execute("INSERT INTO police_reports (xuid, name, suspect_xuid, suspect_name, what, place, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                              (str(xuid), name, suspect_xuid, suspect_name, what, place, now or time.time()))
        self.db.commit()
        return cur.lastrowid

    def reports(self, status="open"):
        return self._rows("SELECT * FROM police_reports WHERE status = ? ORDER BY id DESC LIMIT 40", (status,))

    def report(self, rid):
        return self._rows("SELECT * FROM police_reports WHERE id = ?", (int(rid),), one=True)

    def close_report(self, rid, by, outcome):
        self.db.execute("UPDATE police_reports SET status = 'closed', handled_by = ?, outcome = ? WHERE id = ?", (by, outcome, int(rid)))
        self.db.commit()

    # ---------- court ----------
    def add_case(self, kind, p_xuid, p_name, d_xuid, d_name, text, claim_cents=0, fine_id=None, now=None):
        cur = self.db.execute("INSERT INTO court_cases (kind, plaintiff_xuid, plaintiff_name, defendant_xuid, defendant_name, text, claim_cents, fine_id, at) "
                              "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                              (kind, str(p_xuid or ""), p_name, str(d_xuid), d_name, text, int(claim_cents or 0), fine_id, now or time.time()))
        self.db.commit()
        return cur.lastrowid

    def case(self, cid):
        c = self._rows("SELECT * FROM court_cases WHERE id = ?", (int(cid),), one=True)
        if c:
            c["statements"] = json.loads(c.get("statements") or "[]")
        return c

    def docket(self):
        return self._rows("SELECT * FROM court_cases WHERE status = 'open' ORDER BY id LIMIT 60")

    def cases_of(self, xuid, open_only=False):
        q = "SELECT * FROM court_cases WHERE (plaintiff_xuid = ? OR defendant_xuid = ?)" + (" AND status = 'open'" if open_only else "") + " ORDER BY id DESC LIMIT 30"
        return self._rows(q, (str(xuid), str(xuid)))

    def filed_open(self, xuid):
        return self.db.execute("SELECT count(*) FROM court_cases WHERE plaintiff_xuid = ? AND status = 'open'", (str(xuid),)).fetchone()[0]

    def add_statement(self, cid, name, role, text, now=None):
        c = self.case(cid)
        if not c or c["status"] != "open" or len(c["statements"]) >= MAX_STATEMENTS:
            return False
        c["statements"].append({"name": name, "role": role, "text": text, "at": now or time.time()})
        self.db.execute("UPDATE court_cases SET statements = ? WHERE id = ?", (json.dumps(c["statements"]), int(cid)))
        self.db.commit()
        return True

    def close_case(self, cid, judge_xuid, judge_name, verdict, ruling, now=None):
        self.db.execute("UPDATE court_cases SET status = 'closed', judge_xuid = ?, judge_name = ?, verdict = ?, ruling = ?, ruled_at = ? WHERE id = ?",
                        (str(judge_xuid), judge_name, verdict, ruling, now or time.time(), int(cid)))
        self.db.commit()

    def rulings(self, xuid=None):
        if xuid:
            return self._rows("SELECT * FROM court_cases WHERE status = 'closed' AND (defendant_xuid = ? OR plaintiff_xuid = ?) ORDER BY ruled_at DESC LIMIT 20",
                              (str(xuid), str(xuid)))
        return self._rows("SELECT * FROM court_cases WHERE status = 'closed' ORDER BY ruled_at DESC LIMIT 20")

    # ---------- a player's record ----------
    def record(self, xuid):
        x = str(xuid)
        f = self.db.execute("SELECT count(*), coalesce(sum(cents), 0) FROM police_fines WHERE xuid = ? AND status <> 'cancelled' AND payee = 'government'", (x,)).fetchone()
        owed = self.db.execute("SELECT coalesce(sum(cents), 0) FROM police_fines WHERE xuid = ? AND status IN ('due', 'overdue', 'contested')", (x,)).fetchone()[0]
        j = self.db.execute("SELECT count(*), coalesce(sum(minutes), 0) FROM police_jail WHERE xuid = ?", (x,)).fetchone()
        guilty = self.db.execute("SELECT count(*) FROM court_cases WHERE defendant_xuid = ? AND verdict = 'guilty'", (x,)).fetchone()[0]
        return {"fines": f[0], "fined": f[1], "owed": owed, "arrests": j[0], "jail_minutes": j[1], "guilty": guilty}

    def wanted(self, now=None):
        """Players with overdue fines, or a court sentence they haven't started yet."""
        out = {}
        for r in self._rows("SELECT xuid, name, sum(cents) AS cents FROM police_fines WHERE status = 'overdue' GROUP BY xuid"):
            out[r["xuid"]] = {"name": r["name"], "cents": r["cents"], "minutes": 0}
        for r in self._rows("SELECT xuid, name, sum(minutes) AS minutes FROM police_jail WHERE status = 'waiting' GROUP BY xuid"):
            out.setdefault(r["xuid"], {"name": r["name"], "cents": 0, "minutes": 0})["minutes"] = r["minutes"]
        return out


class Police:
    def __init__(self, plugin, db=None):
        self.plugin = plugin
        self.eco = plugin.economy
        self.store = Store(db if db is not None else self.eco.db)
        self.roles = dict(self.eco.get_config("police_roles") or {})     # xuid -> {name, role, badge, since}
        self.rules = {**DEFAULTS, **(self.eco.get_config("police_rules") or {})}
        self.places = dict(self.eco.get_config("police_places") or {})   # "dim:x:y:z" -> kind
        self.jailed = {}        # xuid -> jail row, for prisoners who are online
        self.last_tap = {}
        self._last = time.time()
        self._minute = 0.0

    # ---------- roles ----------
    def is_staff(self, p):
        if getattr(p, "is_op", False):
            return True
        mod = getattr(self.plugin, "moderation", None)
        try:
            return bool(mod and mod.is_staff(p))
        except Exception:
            return False

    def role(self, xuid):
        r = self.roles.get(str(xuid))
        return r.get("role") if r else None

    def is_officer(self, p):
        return self.role(p.xuid) in ("officer", "chief") or self.is_staff(p)

    def is_chief(self, p):
        return self.role(p.xuid) == "chief" or self.is_staff(p)

    def is_judge(self, p):
        return self.role(p.xuid) == "judge" or self.is_staff(p)

    def title_of(self, p):
        r = self.role(p.xuid)
        if r:
            return ROLES[r]
        return "Staff" if self.is_staff(p) else ""

    def set_role(self, xuid, name, role):
        if role is None:
            self.roles.pop(str(xuid), None)
        else:
            badge = (self.roles.get(str(xuid)) or {}).get("badge") or str(1000 + len(self.roles) + 1)
            self.roles[str(xuid)] = {"name": name, "role": role, "badge": badge, "since": time.time()}
        self.eco.set_config("police_roles", self.roles)

    def needs_license(self, xuid, role):
        """None when they may take the role, else why not: officers and chiefs need a Police license, judges a Law degree (the school)."""
        school = getattr(self.plugin, "school", None)
        if school is None or role is None:
            return None
        course = "law" if role == "judge" else "police"
        if school.has(xuid, course):
            return None
        from endstone_galaxylink.school import COURSES
        return (f"They need a {COURSES[course]['license']} first: {COURSES[course]['name']} at the school (/school). "
                f"Staff can give one with /school grant <player> {course}.")

    def save_rules(self):
        self.eco.set_config("police_rules", {k: self.rules[k] for k in DEFAULTS})

    def save_places(self):
        self.eco.set_config("police_places", self.places)

    # ---------- helpers ----------
    def online(self, xuid):
        for p in self.plugin.server.online_players:
            if str(p.xuid) == str(xuid):
                return p
        return None

    def known(self, name):
        mod = getattr(self.plugin, "moderation", None)
        if mod is not None:
            return mod.known(name)
        p = self.plugin.server.get_player(name)
        return (str(p.xuid), p.name) if p else None

    def tell(self, xuid, name, text, subject="GalaxySMP Police", toast=None):
        """A message now if they're online, a letter in their Post Office mailbox if not. Always also in the website bell."""
        self.notify_website(xuid, text, subject, toast)
        p = self.online(xuid)
        if p is not None:
            p.send_message(text)
            if toast:
                try:
                    p.send_toast(toast[0], toast[1])
                except Exception:
                    pass
            return
        po = getattr(self.plugin, "postoffice", None)
        if po is not None:
            try:
                po.post("letter", "", subject, str(xuid), name, subject, text.replace("§l", "").replace("§r", ""))
            except Exception:
                pass

    def notify_website(self, xuid, text, subject, toast=None):
        """The "Police & court" notification on galaxymc.us (the bell, and a phone notification if they allow it)."""
        if not xuid or str(xuid).startswith("bank:"):
            return
        import threading
        kind = "court" if "Court" in subject else "police"
        title = re.sub(r"§.", "", toast[0]) if toast else subject
        body = {"xuid": str(xuid), "kind": kind, "title": title, "text": re.sub(r"§.", "", text)}
        request = getattr(self.plugin, "_request", None)
        if request is None:
            return

        def run():
            try:
                request("/api/plugin/post-notify", body)
            except Exception:
                pass
        threading.Thread(target=run, daemon=True).start()

    def near(self, a, b, r):
        try:
            if a.dimension.name != b.dimension.name:
                return False
            la, lb = a.location, b.location
            return (la.x - lb.x) ** 2 + (la.y - lb.y) ** 2 + (la.z - lb.z) ** 2 <= r * r
        except Exception:
            return False

    def busy(self, p):
        """In a minigame (Bedwars, PvP, Spleef, a dungeon): police can't take them away from it."""
        for name in ("bedwars", "pvp", "arcade", "dungeons"):
            mod = getattr(self.plugin, name, None)
            try:
                if mod is not None and mod.playing(p):
                    return True
            except Exception:
                continue
        return False

    def to_government(self, cents, memo, agency="police", player=None):
        bank = getattr(self.plugin, "bank", None)
        if bank is not None and cents > 0:
            try:
                bank.government_income(cents, memo, agency, player)
            except Exception:
                pass

    def ticket(self, xuid, name, kind, cents, reason, by=None, plate=None, who=None):
        """Writes a ticket: a fine with a kind ("parking", "speeding"...) and the car's plate. Returns its number.
        `by` is the officer (a player), or None for a camera or anything else that writes tickets by itself.
        `who` says it differently (a garage that had a car towed)."""
        named = who
        who = who or f"Officer {by.name}" if by is not None else "Traffic enforcement"
        fid = self.store.add_fine(xuid, name, by.xuid if by is not None else "", by.name if by is not None and not named else who, cents, reason,
                                  self.rules["pay_days"], kind=kind, plate=plate)
        label = f"{kind.replace('_', ' ')} ticket"
        self.tell(xuid, name, f"§c§lYou got a {label}§r §7from {who}: §f{money.fmt(cents)}§7 ({reason})" + (f" for §f{plate}§7" if plate else "")
                  + f". Pay within {self.rules['pay_days']} days or contest it in court: §f/police",
                  toast=(f"§c{label.capitalize()}", f"{money.fmt(cents)}: {reason}"))
        p = self.online(xuid)
        if p is not None:
            self.sound(p, "note.bass", 0.7)
        return fid

    def pay_out(self, fine, cents):
        """Money from a paid fine goes where it's owed: the government, or the player a judge said to pay."""
        if fine["payee"] == "government":
            self.to_government(cents, f"Fine #{fine['id']}: {fine.get('reason') or ''}"[:120], "courts" if fine.get("case_id") else "police")
        else:
            self.eco.add(fine["payee"], fine.get("payee_name"), cents)
            self.tell(fine["payee"], fine.get("payee_name") or "", f"§a{fine['name']} paid you {money.fmt(cents)} as the court ordered (case #{fine.get('case_id')}).",
                      subject="GalaxySMP Court")

    def sound(self, p, name, pitch=1.0):
        try:
            p.play_sound(p.location, name, 1.0, pitch)
        except Exception:
            pass

    # ---------- the world: furniture ----------
    def on_place(self, event):
        if event.is_cancelled:
            return
        try:
            b = event.block_placed_state
            t = str(b.type)
        except Exception:
            return
        if t in KINDS:
            self.places[place_key(b.dimension.name, b.x, b.y, b.z)] = KINDS[t]
            self.save_places()
            if t in (BUNK, DESK, BENCH):
                ui.say(event.player, "info", {BUNK: "Jail cell set up: prisoners are put on this bunk.",
                                              DESK: "Police Desk set up: tap it for the police station.",
                                              BENCH: "Judge's Bench set up: tap it for the court."}[t])

    def on_break(self, event):
        try:
            b = event.block
            if str(b.type) in KINDS:
                self.places.pop(place_key(b.dimension.name, b.x, b.y, b.z), None)
                self.save_places()
        except Exception:
            pass

    def on_interact(self, event):
        """Police and court furniture. Runs before the plot rules (so officers can open Cell Doors anywhere). True when handled."""
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        b = event.block
        t = str(b.type)
        if t not in KINDS:
            return False
        p = event.player
        if t == BUNK and p.is_sneaking and not self.jailed.get(str(p.xuid)) and event.has_item:
            return False    # staff placing something on a bunk
        event.is_cancelled = True
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.6:
            return True
        self.last_tap[str(p.unique_id)] = now
        key = place_key(b.dimension.name, b.x, b.y, b.z)
        if self.places.get(key) != KINDS[t]:
            self.places[key] = KINDS[t]
            self.save_places()
        if t == DOOR:
            self.door(p, b)
        elif t == DESK:
            self.station(p)
        elif t == BUNK:
            self.bunk(p, key)
        elif t == BOARD:
            self.wanted_page(p)
        elif t == BENCH:
            self.court(p, bench=key)
        elif t == STAND:
            self.stand(p)
        return True

    def door(self, p, b):
        if not self.is_officer(p):
            self.sound(p, "random.door_close", 0.6)
            return ui.say(p, "warn", "The cell door is locked. Only police officers can open it.")
        if self.jailed.get(str(p.xuid)):
            return ui.say(p, "bad", "Nice try.")
        try:
            st = dict(b.data.block_states)
            opened = not bool(st.get("galaxysmp:open"))
            server = self.plugin.server
            for dy in (0, 1, -1):     # a door is usually two Cell Doors stacked: both swing together
                other = b if dy == 0 else b.dimension.get_block_at(b.x, b.y + dy, b.z)
                if str(other.type) != DOOR:
                    continue
                s = dict(other.data.block_states)
                s["galaxysmp:open"] = opened
                other.set_data(server.create_block_data(DOOR, s))
            self.sound(p, "random.door_open" if opened else "random.door_close", 0.7)
        except Exception as e:
            self.plugin.logger.warning(f"Cell door: {e}")

    def bunk(self, p, key):
        row = self.jailed.get(str(p.xuid))
        if row:
            return self.jail_page(p)
        lines = [ui.intro("A jail cell. Prisoners are put on a free bunk near the officer who arrested them.")]
        who = [r for r in self.jailed.values() if r.get("cell") == key]
        lines.append(ui.kv("Prisoner", ", ".join(r["name"] for r in who) if who else "Empty"))
        form = ActionForm(title=ui.app_title("police", "Jail cell", "staff"), content=ui.page(lines))
        if self.is_officer(p):
            form.add_button(ui.button("Prisoners", f"{len(self.jailed)} in jail now"), icon=JAIL_ICON, on_click=self.prisoners)
        ui.close(form)
        p.send_form(form)

    def cells(self):
        out = []
        for key, kind in self.places.items():
            if kind == "cell":
                try:
                    out.append((key,) + split_key(key))
                except ValueError:
                    continue
        return out

    def pick_cell(self, near_player=None):
        """A free jail bunk: the nearest one to the officer (same world), else any free one, else the nearest at all."""
        cells = self.cells()
        if not cells:
            return None
        taken = {r.get("cell") for r in self.jailed.values()}
        dim, x, z = None, 0.0, 0.0
        if near_player is not None:
            try:
                dim, x, z = near_player.dimension.name, near_player.location.x, near_player.location.z
            except Exception:
                pass

        def dist(c):
            return (0 if c[1] == dim else 1, (c[2] - x) ** 2 + (c[4] - z) ** 2)
        free = [c for c in cells if c[0] not in taken]
        return sorted(free or cells, key=dist)[0][0]

    def send_to(self, p, key):
        from endstone.level import Location
        try:
            dim, x, y, z = split_key(key)
            p.teleport(Location(self.plugin.server.level.get_dimension(dim), x + 0.5, y + 1.0, z + 0.5))
        except Exception as e:
            self.plugin.logger.warning(f"Jail teleport: {e}")

    # ---------- jail ----------
    def jail(self, target, minutes, reason, by_xuid, by_name, near=None, row=None):
        """Puts an online player in jail (a new arrest, or a court sentence that was waiting). False if there is no cell."""
        key = self.pick_cell(near or target)
        if key is None:
            return False
        try:
            l = target.location
            back = {"dim": target.dimension.name, "x": l.x, "y": l.y, "z": l.z}
        except Exception:
            back = None
        if row is None:
            jid = self.store.add_jail(target.xuid, target.name, by_xuid, by_name, minutes, reason, cell=key, back=back)
        else:
            jid = row["id"]
            self.store.set_jail(jid, status="serving", cell=key, back=json.dumps(back) if back else None)
        self.jailed[str(target.xuid)] = self.store._rows("SELECT * FROM police_jail WHERE id = ?", (jid,), one=True)
        self.send_to(target, key)
        bail = self.bail_for(self.jailed[str(target.xuid)])
        target.send_message(f"§c§lYou're in jail§r §7for §f{mins(minutes)}§7 ({reason}). Time only counts while you're online."
                            + (f" §7Bail: §f{money.fmt(bail)}§7 (/police)." if bail else ""))
        try:
            target.send_title("§cIN JAIL", f"§f{mins(minutes)}", 10, 60, 10)
        except Exception:
            pass
        self.sound(target, "random.anvil_land", 0.8)
        return True

    def bail_for(self, row):
        if not row or row.get("case_id"):
            return 0     # court sentences have no bail
        return int(self.rules["bail_per_minute"] * math.ceil(row["left"] / 60))

    def release(self, xuid, status="done", by=None):
        row = self.jailed.pop(str(xuid), None) or self.store.jail_of(xuid)
        if not row:
            return False
        self.store.set_jail(row["id"], status=status, left=0 if status == "done" else row["left"], ended=time.time())
        p = self.online(xuid)
        if p is not None:
            back = json.loads(row["back"]) if row.get("back") else None
            if back:
                from endstone.level import Location
                try:
                    p.teleport(Location(self.plugin.server.level.get_dimension(back["dim"]), back["x"], back["y"], back["z"]))
                except Exception:
                    pass
            msg = {"done": "§aYou served your time. You're free to go.", "bailed": "§aBail paid. You're free to go.",
                   "released": f"§aYou were released{' by ' + by if by else ''}. You're free to go."}[status]
            p.send_message(msg)
            self.sound(p, "random.levelup", 1.2)
        return True

    def tick(self):
        """Every second: prisoners' time, keeping them in their cell, court sentences that start, overdue fines."""
        now = time.time()
        dt = min(5.0, max(0.0, now - self._last))
        self._last = now
        for xuid, row in list(self.jailed.items()):
            p = self.online(xuid)
            if p is None:
                self.store.set_jail(row["id"], left=row["left"])
                self.jailed.pop(xuid, None)
                continue
            row["left"] -= dt
            if row["left"] <= 0:
                self.release(xuid, "done")
                continue
            key = row.get("cell")
            if key and key not in self.places:      # the bunk was removed: move them to another one
                key = self.pick_cell(p)
                if key is None:
                    self.release(xuid, "released", "the jail (no cells left)")
                    continue
                row["cell"] = key
                self.store.set_jail(row["id"], cell=key)
            try:
                dim, x, y, z = split_key(key)
                l = p.location
                if p.dimension.name != dim or (l.x - x - 0.5) ** 2 + (l.z - z - 0.5) ** 2 > CELL_RADIUS ** 2 or abs(l.y - y) > CELL_RADIUS:
                    self.send_to(p, key)
                    ui.say(p, "warn", f"You're in jail for {mins(row['left'] / 60)} more.")
            except Exception:
                pass
            if int(row["left"]) % 30 == 0:
                self.store.set_jail(row["id"], left=row["left"])
            try:
                p.send_tip(f"§cJail §f{mins(row['left'] / 60)} left")
            except Exception:
                pass
        if now - self._minute >= 60:
            self._minute = now
            self.collect(now)
            for p in self.plugin.server.online_players:
                if str(p.xuid) not in self.jailed:
                    self.start_waiting(p)

    def start_waiting(self, p):
        """A court sentence waiting for this player starts now (they're online), if they're not in a minigame."""
        row = self.store.jail_of(p.xuid, ("serving", "waiting"))
        if not row or self.busy(p):
            return
        if row["status"] == "serving":
            self.jailed[str(p.xuid)] = row
            self.send_to(p, row["cell"]) if row.get("cell") in self.places else self.jail(p, row["minutes"], row["reason"], row["by_xuid"], row["by_name"], row=row)
            ui.say(p, "warn", f"You're still in jail: {mins(row['left'] / 60)} left.")
            return
        if not self.jail(p, row["minutes"], row["reason"], row["by_xuid"], row["by_name"], row=row):
            return    # no cells yet: it waits
        self.jailed[str(p.xuid)]["left"] = row["left"]

    def collect(self, now=None):
        """Overdue fines: taken from the player's cash once they have enough. Until then they're 'overdue' (wanted)."""
        for f in self.store.owed_now(now):
            if self.eco.take(f["xuid"], f["cents"]):
                self.store.set_fine(f["id"], "paid", paid_at=now or time.time())
                self.pay_out(f, f["cents"])
                self.tell(f["xuid"], f["name"], f"§eYour overdue fine #{f['id']} ({money.fmt(f['cents'])}) was taken from your money.")
            elif f["status"] == "due":
                self.store.set_fine(f["id"], "overdue")
                self.tell(f["xuid"], f["name"], f"§cYour fine #{f['id']} ({money.fmt(f['cents'])}) is overdue. You're on the Wanted Board until it's paid. §7/police",
                          toast=("§cFine overdue", money.fmt(f["cents"])))

    def on_join(self, player):
        fines = self.store.open_fines(player.xuid)
        if fines:
            total = sum(f["cents"] for f in fines if f["status"] != "contested")
            if total:
                player.send_message(f"§eYou have {len(fines)} unpaid fine{'s' if len(fines) != 1 else ''} ({money.fmt(total)}). §7/police to pay or contest.")
        self.start_waiting(player)

    def on_quit(self, player):
        row = self.jailed.pop(str(player.xuid), None)
        if row:
            self.store.set_jail(row["id"], left=row["left"])
        self.last_tap.pop(str(player.unique_id), None)

    def on_respawn(self, player):
        row = self.jailed.get(str(player.xuid))
        if row and row.get("cell"):
            from endstone_galaxylink.safety import later
            later(self.plugin, player, lambda p: self.send_to(p, row["cell"]), 5)

    def on_command(self, event):
        """No teleporting out of jail: only chat, help and the police/court commands work."""
        if str(event.player.xuid) not in self.jailed:
            return False
        name = event.command.lstrip("/").split(" ")[0].lower().split(":")[-1]
        if name in ALLOWED_IN_JAIL:
            return False
        event.is_cancelled = True
        ui.say(event.player, "bad", "You can't use that in jail. §7/police to see your time or pay bail.")
        return True

    def on_interact_actor(self, event):
        """An officer crouching and tapping a player gets the police actions on them."""
        p = event.player
        if not p.is_sneaking or not (self.role(p.xuid) in ("officer", "chief")):
            return False
        aid = getattr(event.actor, "unique_id", None)
        target = next((x for x in self.plugin.server.online_players if aid is not None and x.unique_id == aid), None)
        if target is None or target.unique_id == p.unique_id:
            return False
        event.is_cancelled = True
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) < 0.8:
            return True
        self.last_tap[str(p.unique_id)] = now
        self.suspect_page(p, str(target.xuid), target.name)
        return True

    # ---------- /police ----------
    def command(self, player, args=None):
        if not hasattr(player, "xuid"):
            return player.send_message("Only players can use /police.")
        sub = (args[0].lower() if args else "")
        if sub == "setup":
            return self.setup(player)
        self.station(player)

    def station(self, player):
        x = str(player.xuid)
        fines = self.store.open_fines(x)
        owed = sum(f["cents"] for f in fines if f["status"] != "contested")
        title = self.title_of(player)
        lines = [ui.intro("GalaxySMP Police: fines, jail, crime reports and the Wanted Board.")]
        if title:
            lines.append(ui.kv("You are", title + (f" · badge #{self.roles[x]['badge']}" if x in self.roles else "")))
        form = ActionForm(title=ui.app_title("police", "Police", "staff"), content=ui.page(lines))
        if x in self.jailed:
            form.add_button(ui.button("You're in jail", f"{mins(self.jailed[x]['left'] / 60)} left"), icon=JAIL_ICON, on_click=self.jail_page)
        uni = getattr(self.plugin, "uniforms", None)
        if uni is not None and self.role(x) in ("officer", "chief"):
            on = uni.on_shift(player)
            form.add_button(ui.button("End my shift" if on else "Start my shift", "Take off the uniform" if on else "Put on the police uniform"),
                            icon="textures/ui/gsmp_mi_shirt", on_click=lambda p: uni.end(p, "Shift over. Your own clothes are back.") if uni.on_shift(p) else uni.start(p, "police"))
        form.add_button(ui.button("My fines", f"{len(fines)} unpaid · {money.fmt(owed)}" if fines else "Nothing to pay"), icon=FINE_ICON, on_click=self.my_fines)
        parking = getattr(self.plugin, "parking", None)
        for cid in (parking.impounded(x) if parking is not None else []):
            form.add_button(ui.button("Get your car back", f"{parking.cars.cars[cid]['plate']} is in the impound", "§e"), icon="textures/ui/gsmp_mi_truck",
                            on_click=lambda p, c=cid: parking.impound_page(p, c))
        form.add_button(ui.button("Report a crime", "The police will look into it"), icon=WRITE_ICON, on_click=self.report_form)
        form.add_button(ui.button("Wanted Board", f"{len(self.store.wanted())} wanted"), icon=WANTED_ICON, on_click=self.wanted_page)
        form.add_button(ui.button("My record", "Fines, arrests and court rulings"), icon=SEARCH_ICON,
                        on_click=lambda p: self.record_page(p, str(p.xuid), p.name, self.station))
        if self.is_officer(player):
            form.add_button(ui.button("Officer tools", f"{len(self.store.reports())} open reports · {len(self.jailed)} in jail"), icon=ICON, on_click=self.officer)
        if self.is_chief(player) and not self.is_staff(player):
            form.add_button(ui.button("Officers (chief)", "Hire and fire officers"), icon=USERS_ICON, on_click=self.people)
        if self.is_staff(player):
            form.add_button(ui.button("Setup (staff)", "People, rules, furniture, places"), icon=SETTINGS_ICON, on_click=self.setup)
        form.add_button(ui.button("Court", "File a case, your cases, rulings"), icon=COURT_ICON, on_click=lambda p: self.court(p))
        ui.close(form)
        player.send_form(form)

    def jail_page(self, player):
        row = self.jailed.get(str(player.xuid))
        if not row:
            return self.station(player)
        bail = self.bail_for(row)
        lines = [ui.intro("You can't leave your cell until your time is up. Time only counts while you're online."),
                 ui.kv("Time left", mins(row["left"] / 60)) + "\n" + ui.kv("Reason", row.get("reason") or "-") + "\n" + ui.kv("By", row.get("by_name") or "-"),
                 ui.kv("Bail", money.fmt(bail)) if bail else ("§7A court sentence has no bail." if row.get("case_id") else "§7No bail right now.")]
        form = ActionForm(title=ui.app_title("police", "Jail", "staff"), content=ui.page(lines))
        if bail:
            form.add_button(ui.button(f"Pay bail · {money.fmt(bail)}", "Get out now", "§a"), icon=FINE_ICON, on_click=self.pay_bail)
        ui.back(form, self.station)
        player.send_form(form)

    def pay_bail(self, player):
        row = self.jailed.get(str(player.xuid))
        bail = self.bail_for(row)
        if not bail:
            return
        if not self.eco.charge(player, bail, "Bail"):
            return ui.say(player, "bad", f"You need {money.fmt(bail)} for bail.")
        self.to_government(bail, f"Bail for {player.name}", "police", player)
        self.release(player.xuid, "bailed")

    # ---------- fines (the player) ----------
    def my_fines(self, player):
        fines = self.store.open_fines(player.xuid)
        form = ActionForm(title=ui.app_title("police", "My fines", "money"), content=ui.intro(
            f"Pay a fine before its due date, or contest it in court. Overdue fines are taken from your money and put you on the Wanted Board."
            if fines else "You have no fines. Keep it that way."))
        for f in fines:
            state = {"due": f"due {day(f['due'])}", "overdue": "§cOVERDUE", "contested": "in court"}[f["status"]]
            form.add_button(ui.button(f"#{f['id']} · {money.fmt(f['cents'])}", f"{f.get('reason') or ''} · {state}"), icon=FINE_ICON,
                            on_click=lambda p, fid=f["id"]: self.fine_page(p, fid))
        ui.back(form, self.station)
        player.send_form(form)

    def fine_page(self, player, fid):
        f = self.store.fine(fid)
        if not f or f["xuid"] != str(player.xuid):
            return
        to = "the government" if f["payee"] == "government" else f.get("payee_name") or "a player"
        ticket = f.get("kind") not in (None, "fine")
        lines = [ui.intro(f"{f['kind'].replace('_', ' ').capitalize()} ticket #{f['id']}" if ticket else f"Fine #{f['id']}"),
                 "\n".join(([ui.kv("Car", f["plate"])] if f.get("plate") else []) + [ui.kv("Amount", money.fmt(f["cents"])), ui.kv("Reason", f.get("reason") or "-"), ui.kv("Given by", f.get("by_name") or "-"),
                            ui.kv("Given", day(f["at"])), ui.kv("Due", day(f["due"])), ui.kv("Paid to", to), ui.kv("Status", f["status"].title())])]
        form = ActionForm(title=ui.app_title("police", "Fine", "money"), content=ui.page(lines))
        if f["status"] in ("due", "overdue"):
            form.add_button(ui.button(f"Pay · {money.fmt(f['cents'])}", "Cash or your card", "§a"), icon=CHECK_ICON, on_click=lambda p: self.pay_fine(p, fid))
            if not f.get("case_id"):
                form.add_button(ui.button("Contest it in court", "A judge decides"), icon=COURT_ICON, on_click=lambda p: self.contest_form(p, fid))
        ui.back(form, self.my_fines)
        player.send_form(form)

    def pay_fine(self, player, fid):
        f = self.store.fine(fid)
        if not f or f["xuid"] != str(player.xuid) or f["status"] not in ("due", "overdue"):
            return
        if not self.eco.charge(player, f["cents"], f"Fine #{fid}"):
            return ui.say(player, "bad", f"You need {money.fmt(f['cents'])} to pay this fine.")
        self.store.set_fine(fid, "paid", paid_at=time.time())
        self.pay_out(f, f["cents"])
        ui.say(player, "good", f"Fine #{fid} paid ({money.fmt(f['cents'])}).")
        self.my_fines(player)

    def contest_form(self, player, fid):
        def submit(p, data):
            try:
                why = clean(json.loads(data)[0], 300)
            except (ValueError, IndexError, TypeError):
                return
            f = self.store.fine(fid)
            if not f or f["status"] not in ("due", "overdue") or f.get("case_id"):
                return
            if not why:
                return ui.say(p, "bad", "Say why the fine is wrong.")
            cid = self.store.add_case("contest", p.xuid, p.name, f["by_xuid"] or "", f.get("by_name") or "Police",
                                      f"Contesting fine #{fid} ({money.fmt(f['cents'])}, {f.get('reason')}): {why}", f["cents"], fid)
            # the player who contests is the plaintiff here; the officer is the other side
            self.store.set_fine(fid, "contested", case_id=cid)
            ui.say(p, "good", f"Case #{cid} filed. The fine is on hold until a judge rules.")
            self.judges_hear(f"§b[Court] §f{p.name}§7 contests fine #{fid}. Case #{cid} is on the docket.")
        player.send_form(ModalForm(title=ui.app_title("police", "Contest a fine", "money"), controls=[TextInput("Why is this fine wrong?", "e.g. I wasn't speeding, my friend was driving", "")],
                                   submit_button="File in court", on_submit=submit))

    # ---------- crime reports ----------
    def report_form(self, player):
        others = [p.name for p in self.plugin.server.online_players if p.unique_id != player.unique_id]
        names = others + ["Someone else (type below)", "I don't know who"]

        def submit(p, data):
            try:
                v = json.loads(data)
                i, typed, what = int(v[0]), clean(v[1], 32), clean(v[2], 300)
            except (ValueError, IndexError, TypeError):
                return
            if not what:
                return ui.say(p, "bad", "Say what happened.")
            suspect = None
            if i < len(others):
                suspect = self.known(others[i])
            elif i == len(others) and typed:
                suspect = self.known(typed)
                if suspect is None:
                    return ui.say(p, "bad", f"No player called {typed} has been here.")
            l = p.location
            place = f"{p.dimension.name} {int(l.x)} {int(l.y)} {int(l.z)}"
            rid = self.store.add_report(p.xuid, p.name, suspect[0] if suspect else None, suspect[1] if suspect else None, what, place)
            ui.say(p, "good", f"Report #{rid} sent to the police. Thank you.")
            for o in self.plugin.server.online_players:
                if self.role(o.xuid) in ("officer", "chief"):
                    o.send_message(f"§9[Police] §fNew crime report #{rid}§7 from {p.name}" + (f" about {suspect[1]}" if suspect else "") + f": {what[:80]}")
        player.send_form(ModalForm(title=ui.app_title("police", "Report a crime", "staff"), controls=[
            Dropdown("Who did it?", names, 0 if others else len(names) - 1),
            TextInput("Their name (only if they're not in the list)", "Gamertag", ""),
            TextInput("What happened, and where?", "e.g. They stole from my shop at the Shop District", "")],
            submit_button="Send to the police", on_submit=submit))

    # ---------- Wanted Board ----------
    def wanted_page(self, player):
        w = self.store.wanted()
        lines = [ui.intro("Players with overdue fines or a court sentence to serve. Officers can bring them in.")]
        rows = []
        for x, v in sorted(w.items(), key=lambda kv: -(kv[1]["cents"] or 0)):
            bits = []
            if v["cents"]:
                bits.append(f"{money.fmt(v['cents'])} in fines")
            if v["minutes"]:
                bits.append(f"{mins(v['minutes'])} jail")
            rows.append(f"§c■ §f§l{v['name']}§r §7{' · '.join(bits)}" + (" §a(online)" if self.online(x) else ""))
        lines.append("\n".join(rows) if rows else "§7Nobody is wanted right now.")
        form = ActionForm(title=ui.app_title("police", "Wanted", "staff"), content=ui.page(lines))
        if self.is_officer(player):
            for x, v in list(w.items())[:20]:
                form.add_button(ui.button(v["name"], "Police actions"), icon=WANTED_ICON, on_click=lambda p, x=x, n=v["name"]: self.suspect_page(p, x, n))
        ui.close(form)
        player.send_form(form)

    # ---------- a player's record ----------
    def record_page(self, player, xuid, name, back=None):
        r = self.store.record(xuid)
        rulings = self.store.rulings(xuid)
        lines = [ui.intro(f"{name}'s record"),
                 "\n".join([ui.kv("Fines", f"{r['fines']} ({money.fmt(r['fined'])})"), ui.kv("Unpaid now", money.fmt(r["owed"])),
                            ui.kv("Times in jail", f"{r['arrests']} ({mins(r['jail_minutes'])})"), ui.kv("Found guilty", r["guilty"])])]
        if rulings:
            lines.append("\n".join(f"§7#{c['id']} §f{c['plaintiff_name']} v. {c['defendant_name']}§7: {self.verdict_text(c)}" for c in rulings[:6]))
        form = ActionForm(title=ui.app_title("police", "Record", "staff"), content=ui.page(lines))
        ui.back(form, back or self.station)
        player.send_form(form)

    # ---------- officers ----------
    def officer(self, player):
        if not self.is_officer(player):
            return
        reports = self.store.reports()
        lines = [ui.intro(f"Fine up to {money.fmt(self.rules['max_fine'])}, arrest for up to {mins(self.rules['max_jail'])}. "
                          "Crouch and tap a player or a parked car for the same actions.")]
        form = ActionForm(title=ui.app_title("police", "Officer tools", "staff"), content=ui.page(lines))
        form.add_button(ui.button("Fine or arrest a player", f"Players within {FINE_RANGE} blocks"), icon=FINE_ICON, on_click=self.pick_suspect)
        parking = getattr(self.plugin, "parking", None)
        if parking is not None:
            form.add_button(ui.button("Parked cars", "Write parking tickets, tow a car"), icon="textures/ui/gsmp_mi_car", on_click=parking.officer_cars)
        form.add_button(ui.button("Crime reports", f"{len(reports)} open"), icon=WRITE_ICON, on_click=self.reports_page)
        form.add_button(ui.button("Prisoners", f"{len(self.jailed)} in jail now"), icon=JAIL_ICON, on_click=self.prisoners)
        form.add_button(ui.button("Look up a player", "Their record, fines and rulings"), icon=SEARCH_ICON, on_click=self.lookup_form)
        form.add_button(ui.button("Wanted Board", f"{len(self.store.wanted())} wanted"), icon=WANTED_ICON, on_click=self.wanted_page)
        ui.back(form, self.station)
        player.send_form(form)

    def pick_suspect(self, player):
        staff = self.is_staff(player)
        near = [p for p in self.plugin.server.online_players if p.unique_id != player.unique_id and (staff or self.near(player, p, FINE_RANGE))]
        form = ActionForm(title=ui.app_title("police", "Pick a player", "staff"), content=ui.intro(
            "Everyone online (staff)." if staff else f"Players within {FINE_RANGE} blocks of you." if near else f"Nobody is within {FINE_RANGE} blocks of you."))
        for p in near[:30]:
            form.add_button(ui.button(p.name, "Fine, arrest, record"), icon=USERS_ICON, on_click=lambda o, x=str(p.xuid), n=p.name: self.suspect_page(o, x, n))
        ui.back(form, self.officer)
        player.send_form(form)

    def suspect_page(self, player, xuid, name):
        if not self.is_officer(player):
            return
        r = self.store.record(xuid)
        target = self.online(xuid)
        lines = [ui.intro(f"{name}" + (" · online" if target else " · offline")),
                 "\n".join([ui.kv("Unpaid fines", money.fmt(r["owed"])), ui.kv("Times in jail", r["arrests"]), ui.kv("Found guilty", r["guilty"])])]
        if xuid in self.jailed:
            lines.append(f"§cIn jail: {mins(self.jailed[xuid]['left'] / 60)} left.")
        form = ActionForm(title=ui.app_title("police", "Police actions", "staff"), content=ui.page(lines))
        if target is not None:
            form.add_button(ui.button("Give a fine", f"Up to {money.fmt(self.rules['max_fine'])}"), icon=FINE_ICON, on_click=lambda p: self.fine_form(p, xuid, name))
            if xuid in self.jailed:
                form.add_button(ui.button("Release from jail", "Let them go now"), icon=JAIL_ICON, on_click=lambda p: self.do_release(p, xuid))
            else:
                form.add_button(ui.button("Arrest", f"Jail, up to {mins(self.rules['max_jail'])}"), icon=JAIL_ICON, on_click=lambda p: self.arrest_form(p, xuid, name))
        form.add_button(ui.button("Send to court", "File a case against them"), icon=COURT_ICON, on_click=lambda p: self.file_form(p, (xuid, name), as_police=True))
        form.add_button(ui.button("Record", "Fines, jail and rulings"), icon=SEARCH_ICON, on_click=lambda p: self.record_page(p, xuid, name, self.officer))
        cards = getattr(self.plugin, "cards", None)
        if target is not None and cards is not None:
            form.add_button(ui.button("Profile", "Their player card"), icon=USERS_ICON, on_click=lambda p: cards.show(p, self.online(xuid)) if self.online(xuid) else None)
        ui.back(form, self.officer)
        player.send_form(form)

    def can_act(self, officer, target, rng):
        if target is None:
            return "They're not online."
        if target.unique_id == officer.unique_id:
            return "You can't do that to yourself."
        if self.is_staff(target) and not self.is_staff(officer):
            return "Officers can't fine or arrest staff."
        if not self.is_staff(officer) and not self.near(officer, target, rng):
            return f"They need to be within {rng} blocks of you."
        return None

    def fine_form(self, player, xuid, name):
        gov = getattr(self.plugin, "gov", None)
        laws = [x for x in (gov.laws() if gov is not None else [])][:60]   # the government's laws in force (gov.py)

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            law = None
            if laws:
                pick = int(v.pop(0) or 0)
                law = laws[pick - 1] if 0 < pick <= len(laws) else None
            cents, reason = parse_money(v[0]), clean(v[1], 120)
            if law:   # the law says how much, unless the officer typed another amount
                cents = cents or min(int(law.get("fine") or 0), int(self.rules["max_fine"]))
                reason = clean(f"{law['title']}{': ' + reason if reason else ''}", 120)
            target = self.online(xuid)
            why = self.can_act(p, target, FINE_RANGE)
            if why:
                return ui.say(p, "bad", why)
            if not cents or cents <= 0:
                return ui.say(p, "bad", "Type an amount, like 250.")
            if cents > self.rules["max_fine"] and not self.is_staff(p):
                return ui.say(p, "bad", f"Officers can fine up to {money.fmt(self.rules['max_fine'])}. Send bigger cases to court.")
            if not reason:
                return ui.say(p, "bad", "Give a reason.")
            fid = self.store.add_fine(xuid, target.name, p.xuid, p.name, cents, reason, self.rules["pay_days"])
            ui.say(p, "good", f"Fine #{fid}: {money.fmt(cents)} to {target.name}.")
            target.send_message(f"§c§lYou got a fine§r §7from Officer {p.name}: §f{money.fmt(cents)}§7 ({reason}). "
                                f"Pay within {self.rules['pay_days']} days or contest it in court: §f/police")
            try:
                target.send_toast("§cYou got a fine", f"{money.fmt(cents)}: {reason}")
            except Exception:
                pass
            self.sound(target, "note.bass", 0.7)
        by_law = [Dropdown("Which law?", ["None, I'll type a reason"] + [f"{x['title']} ({money.fmt(x['fine'])})" if x.get("fine") else str(x["title"]) for x in laws], 0)] if laws else []
        player.send_form(ModalForm(title=ui.app_title("police", f"Fine {name}", "staff"), controls=by_law + [
            TextInput(f"Amount (up to {money.fmt(self.rules['max_fine'])}{', empty: what the law says' if laws else ''})", "e.g. 250", ""),
            TextInput("Reason" + (" (optional with a law)" if laws else ""), "e.g. Speeding in spawn", "")], submit_button="Give fine", on_submit=submit))

    def arrest_form(self, player, xuid, name):
        top = max(1, int(self.rules["max_jail"])) if not self.is_staff(player) else max(int(self.rules["max_jail"]), int(self.rules["court_max_jail"]))
        choices = [m for m in (2, 5, 10, 15, 20, 30, 45, 60, 90, 120) if m <= top] or [top]

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            minutes, reason = choices[int(v[0])], clean(v[1], 120)
            target = self.online(xuid)
            why = self.can_act(p, target, ARREST_RANGE)
            if why:
                return ui.say(p, "bad", why)
            if str(target.xuid) in self.jailed:
                return ui.say(p, "bad", f"{target.name} is already in jail.")
            if self.busy(target):
                return ui.say(p, "bad", f"{target.name} is in a minigame right now.")
            if not reason:
                return ui.say(p, "bad", "Give a reason.")
            if not self.jail(target, minutes, reason, p.xuid, p.name, near=p):
                return ui.say(p, "bad", "There are no jail cells yet. Staff: place a Jail Bunk in each cell (/police setup).")
            ui.say(p, "good", f"{target.name} is in jail for {mins(minutes)}.")
            for o in self.plugin.server.online_players:
                if o.unique_id != p.unique_id and self.near(o, p, 24):
                    o.send_message(f"§9[Police] §f{target.name}§7 was arrested by Officer {p.name}.")
        player.send_form(ModalForm(title=ui.app_title("police", f"Arrest {name}", "staff"), controls=[
            Dropdown("How long?", [mins(m) for m in choices], min(2, len(choices) - 1)),
            TextInput("Reason", "e.g. Stealing from a shop", "")], submit_button="Arrest", on_submit=submit))

    def do_release(self, player, xuid):
        if self.is_officer(player) and self.release(xuid, "released", f"Officer {player.name}"):
            ui.say(player, "good", "Released.")

    def prisoners(self, player):
        form = ActionForm(title=ui.app_title("police", "Prisoners", "staff"), content=ui.intro(
            "Prisoners online now." if self.jailed else "Nobody is in jail right now."))
        for x, r in list(self.jailed.items()):
            form.add_button(ui.button(r["name"], f"{mins(r['left'] / 60)} left · {r.get('reason') or ''}"), icon=JAIL_ICON,
                            on_click=lambda p, x=x, n=r["name"]: self.suspect_page(p, x, n))
        ui.back(form, self.officer)
        player.send_form(form)

    def lookup_form(self, player, then=None):
        def submit(p, data):
            try:
                name = clean(json.loads(data)[0], 32)
            except (ValueError, IndexError, TypeError):
                return
            found = self.known(name)
            if not found:
                return ui.say(p, "bad", f"No player called {name} has been here.")
            (then or (lambda o, x, n: self.suspect_page(o, x, n) if self.is_officer(o) else self.record_page(o, x, n)))(p, found[0], found[1])
        player.send_form(ModalForm(title=ui.app_title("police", "Look up a player", "staff"), controls=[TextInput("Gamertag", "Steve", "")],
                                   submit_button="Look up", on_submit=submit))

    def reports_page(self, player):
        reports = self.store.reports()
        form = ActionForm(title=ui.app_title("police", "Crime reports", "staff"), content=ui.intro(
            "Reports made at the Police Desk or with /police." if reports else "No open reports."))
        for r in reports:
            form.add_button(ui.button(f"#{r['id']} · {r.get('suspect_name') or 'Unknown'}", r["what"]), icon=WRITE_ICON,
                            on_click=lambda p, rid=r["id"]: self.report_page(p, rid))
        ui.back(form, self.officer)
        player.send_form(form)

    def report_page(self, player, rid):
        r = self.store.report(rid)
        if not r or not self.is_officer(player):
            return
        lines = [ui.intro(f"Crime report #{rid} · {day(r['at'])}"),
                 "\n".join([ui.kv("From", r["name"]), ui.kv("Suspect", r.get("suspect_name") or "Unknown"), ui.kv("Where", r.get("place") or "-")]),
                 f"§f{r['what']}"]
        form = ActionForm(title=ui.app_title("police", "Crime report", "staff"), content=ui.page(lines))
        if r.get("suspect_xuid"):
            form.add_button(ui.button("Police actions on the suspect", r["suspect_name"]), icon=ICON,
                            on_click=lambda p: self.suspect_page(p, r["suspect_xuid"], r["suspect_name"]))
            form.add_button(ui.button("Send to court", "A judge decides"), icon=COURT_ICON,
                            on_click=lambda p: self.file_form(p, (r["suspect_xuid"], r["suspect_name"]), as_police=True, text=r["what"], report=rid))
        form.add_button(ui.button("Close: handled", "Fined, arrested or sorted out"), icon=CHECK_ICON, on_click=lambda p: self.close_report(p, rid, "handled"))
        form.add_button(ui.button("Close: no action", "Not a crime, or no proof"), icon=CLOSE_ICON, on_click=lambda p: self.close_report(p, rid, "no action"))
        ui.back(form, self.reports_page)
        player.send_form(form)

    def close_report(self, player, rid, outcome):
        r = self.store.report(rid)
        if not r:
            return
        self.store.close_report(rid, player.name, outcome)
        self.tell(r["xuid"], r["name"], f"§9[Police] §7Your crime report #{rid} was closed by Officer {player.name}: {outcome}.")
        self.reports_page(player)

    # ---------- court ----------
    def judges_hear(self, text):
        for o in self.plugin.server.online_players:
            if self.role(o.xuid) == "judge":
                o.send_message(text)

    @staticmethod
    def verdict_text(c):
        if c["kind"] == "contest":
            return {"guilty": "fine stands", "not_guilty": "fine cancelled"}.get(c.get("verdict"), "open")
        return {"guilty": "guilty" if c["kind"] == "case" else "for the plaintiff", "not_guilty": "not guilty" if c["kind"] == "case" else "dismissed"}.get(c.get("verdict"), "open")

    def court(self, player, bench=None):
        if not hasattr(player, "xuid"):
            return player.send_message("Only players can use /court.")
        mine = self.store.cases_of(player.xuid, open_only=True)
        lines = [ui.intro("GalaxySMP Court: file a case against a player, contest a fine, give a statement at a Witness Stand. Judges rule.")]
        if self.role(player.xuid) == "judge":
            lines.append(ui.kv("You are", "Judge"))
        form = ActionForm(title=ui.app_title("police", "Court", "staff"), content=ui.page(lines))
        if self.is_judge(player):
            docket = [c for c in self.store.docket() if str(player.xuid) not in (c["plaintiff_xuid"], c["defendant_xuid"])]
            form.add_button(ui.button("Docket", f"{len(docket)} case{'s' if len(docket) != 1 else ''} waiting for a judge"), icon=COURT_ICON,
                            on_click=lambda p: self.docket_page(p, bench))
        form.add_button(ui.button("File a case", "A crime, or money someone owes you" + (f" · fee {money.fmt(self.rules['filing_fee'])}" if self.rules["filing_fee"] else "")),
                        icon=WRITE_ICON, on_click=lambda p: self.file_form(p))
        form.add_button(ui.button("My cases", f"{len(mine)} open"), icon=USERS_ICON, on_click=self.my_cases)
        form.add_button(ui.button("Court records", "Recent rulings, or look up a player"), icon=SEARCH_ICON, on_click=self.records_page)
        form.add_button(ui.button("Police", "Fines, reports, the Wanted Board"), icon=ICON, on_click=self.station)
        ui.close(form)
        player.send_form(form)

    def court_command(self, player, args=None):
        self.court(player)

    def file_form(self, player, who=None, as_police=False, text="", report=None):
        others = [p.name for p in self.plugin.server.online_players if p.unique_id != player.unique_id]
        kinds = ["A crime (they broke a rule or the law)", "Money they owe me"]

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            if who is None:
                i, typed = int(v[0]), clean(v[1], 32)
                v = v[2:]
                target = self.known(others[i]) if i < len(others) and not typed else self.known(typed)
                if target is None:
                    return ui.say(p, "bad", "Pick a player, or type the name of one who has been here.")
            else:
                target = who
            kind = "claim" if (not as_police and int(v[0]) == 1) else "case"
            desc = clean(v[1] if not as_police else v[0], 400)
            claim = parse_money(v[2]) if kind == "claim" and len(v) > 2 else 0
            if target[0] == str(p.xuid):
                return ui.say(p, "bad", "You can't take yourself to court.")
            if not desc:
                return ui.say(p, "bad", "Say what happened.")
            if kind == "claim" and not claim:
                return ui.say(p, "bad", "Type how much they owe you.")
            if self.store.filed_open(p.xuid) >= MAX_OPEN_CASES and not self.is_officer(p):
                return ui.say(p, "bad", f"You have {MAX_OPEN_CASES} open cases already. Wait for a ruling first.")
            fee = 0 if as_police else int(self.rules["filing_fee"])
            if fee and not self.eco.charge(p, fee, "Court filing fee"):
                return ui.say(p, "bad", f"Filing a case costs {money.fmt(fee)}.")
            if fee:
                self.to_government(fee, f"Court filing fee from {p.name}", "courts", p)
            plaintiff = f"Police ({p.name})" if as_police else p.name
            cid = self.store.add_case(kind, p.xuid, plaintiff, target[0], target[1], desc, claim or 0)
            if report:
                self.store.close_report(report, p.name, f"sent to court (case #{cid})")
            ui.say(p, "good", f"Case #{cid} filed: {plaintiff} v. {target[1]}. A judge will rule. Give statements at a Witness Stand.")
            self.tell(target[0], target[1], f"§b[Court] §fYou're being taken to court§7 by {plaintiff} (case #{cid}): {desc[:120]}. "
                                            "Tell your side at a Witness Stand. §f/court", subject="GalaxySMP Court", toast=("§bCourt case", f"#{cid} {plaintiff}"))
            self.judges_hear(f"§b[Court] §fNew case #{cid}: {plaintiff} v. {target[1]}§7. /court to see the docket.")

        controls = []
        if who is None:
            controls += [Dropdown("Against who?", others + ["Someone else (type below)"], 0 if others else len(others)),
                         TextInput("Their name (if they're not in the list)", "Gamertag", "")]
        if not as_police:
            controls += [Dropdown("What is it about?", kinds, 0)]
        controls += [TextInput("What happened?", "e.g. They griefed my house on Dec 20", text)]
        if not as_police:
            controls += [TextInput("Money they owe you ($, for money cases)", "e.g. 500", "")]
        title = f"Court case against {who[1]}" if who else "File a case"
        player.send_form(ModalForm(title=ui.app_title("police", title, "staff"), controls=controls, submit_button="File case", on_submit=submit))

    def my_cases(self, player):
        cases = self.store.cases_of(player.xuid)
        form = ActionForm(title=ui.app_title("police", "My cases", "staff"), content=ui.intro("Cases you filed or that were filed against you." if cases else "You have no court cases."))
        for c in cases:
            state = "open" if c["status"] == "open" else self.verdict_text(c)
            form.add_button(ui.button(f"#{c['id']} {c['plaintiff_name']} v. {c['defendant_name']}", state), icon=COURT_ICON,
                            on_click=lambda p, cid=c["id"]: self.case_page(p, cid))
        ui.back(form, lambda p: self.court(p))
        player.send_form(form)

    def records_page(self, player):
        rulings = self.store.rulings()
        form = ActionForm(title=ui.app_title("police", "Court records", "staff"), content=ui.intro("Recent rulings. Court records are public." if rulings else "No rulings yet."))
        form.add_button(ui.button("Look up a player", "Their rulings and record"), icon=SEARCH_ICON,
                        on_click=lambda p: self.lookup_form(p, lambda o, x, n: self.record_page(o, x, n, self.records_page)))
        for c in rulings:
            form.add_button(ui.button(f"#{c['id']} {c['plaintiff_name']} v. {c['defendant_name']}", f"{self.verdict_text(c)} · Judge {c.get('judge_name')}"),
                            icon=COURT_ICON, on_click=lambda p, cid=c["id"]: self.case_page(p, cid))
        ui.back(form, lambda p: self.court(p))
        player.send_form(form)

    def case_lines(self, c):
        kind = {"case": "Crime", "claim": f"Money claim · {money.fmt(c['claim_cents'])}", "contest": "Contested fine"}[c["kind"]]
        lines = [ui.intro(f"Case #{c['id']} · {kind} · filed {day(c['at'])}"),
                 "\n".join([ui.kv("Plaintiff", c["plaintiff_name"]), ui.kv("Defendant", c["defendant_name"]),
                            ui.kv("Status", "Open" if c["status"] == "open" else f"Closed: {self.verdict_text(c)}")]),
                 f"§f{c.get('text') or ''}"]
        if c["statements"]:
            lines.append(ui.section("Statements") + "\n" + "\n".join(f"§7{s['name']} ({s['role']}): §f{s['text']}" for s in c["statements"][-8:]))
        if c["status"] == "closed":
            lines.append(ui.section("Ruling") + f"\n§7Judge {c.get('judge_name')}, {day(c.get('ruled_at'))}: §f{c.get('ruling') or ''}")
        return lines

    def case_page(self, player, cid, bench=None):
        c = self.store.case(cid)
        if not c:
            return
        form = ActionForm(title=ui.app_title("police", f"Case #{cid}", "staff"), content=ui.page(self.case_lines(c)))
        party = str(player.xuid) in (c["plaintiff_xuid"], c["defendant_xuid"])
        if c["status"] == "open":
            if party:
                form.add_button(ui.button("Give a statement", "Your side of the story"), icon=WRITE_ICON, on_click=lambda p: self.statement_form(p, cid))
            if self.is_judge(player) and not party:
                form.add_button(ui.button("Call the court to order", "Tell everyone nearby the hearing starts"), icon=COURT_ICON,
                                on_click=lambda p: self.call_to_order(p, cid))
                form.add_button(ui.button("Summon the parties", "Ask both sides to come to court"), icon=USERS_ICON, on_click=lambda p: self.summon(p, cid))
                form.add_button(ui.button("Rule", "Your decision closes the case", "§a"), icon=CHECK_ICON, on_click=lambda p: self.rule_form(p, cid))
                d = self.store.record(c["defendant_xuid"])
                form.add_button(ui.button("Defendant's record", f"{d['guilty']} guilty · {d['arrests']} in jail"), icon=SEARCH_ICON,
                                on_click=lambda p: self.record_page(p, c["defendant_xuid"], c["defendant_name"], lambda o: self.case_page(o, cid)))
        ui.back(form, lambda p: self.court(p))
        player.send_form(form)

    def docket_page(self, player, bench=None):
        if not self.is_judge(player):
            return
        docket = [c for c in self.store.docket() if str(player.xuid) not in (c["plaintiff_xuid"], c["defendant_xuid"])]
        form = ActionForm(title=ui.app_title("police", "Docket", "staff"), content=ui.intro("Open cases, oldest first. You can't rule on a case you're part of." if docket else "No cases waiting."))
        for c in docket:
            kind = {"case": "crime", "claim": money.fmt(c["claim_cents"]), "contest": "contested fine"}[c["kind"]]
            form.add_button(ui.button(f"#{c['id']} {c['plaintiff_name']} v. {c['defendant_name']}", f"{kind} · {len(json.loads(c['statements'] or '[]'))} statements"),
                            icon=COURT_ICON, on_click=lambda p, cid=c["id"]: self.case_page(p, cid, bench))
        ui.back(form, lambda p: self.court(p))
        player.send_form(form)

    def call_to_order(self, player, cid):
        c = self.store.case(cid)
        if not c or not self.is_judge(player):
            return
        for o in self.plugin.server.online_players:
            if self.near(o, player, ORDER_RANGE):
                o.send_message(f"§6§l[Court]§r §fAll rise. Court is in session: case #{cid}, {c['plaintiff_name']} v. {c['defendant_name']}. Judge {player.name} presiding.")
                self.sound(o, "random.anvil_land", 1.6)
                try:
                    o.send_title("§6Court is in session", f"§fCase #{cid}", 10, 50, 10)
                except Exception:
                    pass

    def summon(self, player, cid):
        c = self.store.case(cid)
        if not c:
            return
        l = player.location
        where = f"{int(l.x)} {int(l.y)} {int(l.z)}"
        for x, n in ((c["plaintiff_xuid"], c["plaintiff_name"]), (c["defendant_xuid"], c["defendant_name"])):
            if x:
                self.tell(x, n, f"§6[Court] §fJudge {player.name} calls you to court for case #{cid}§7 (the courthouse, near {where}).",
                          subject="GalaxySMP Court", toast=("§6Called to court", f"Case #{cid}"))
        ui.say(player, "good", "Both sides were told to come to court.")

    def stand(self, player):
        mine = self.store.cases_of(player.xuid, open_only=True)
        form = ActionForm(title=ui.app_title("police", "Witness Stand", "staff"), content=ui.intro(
            "Tell the court what happened. Pick your case, or give a statement as a witness in any open case."))
        for c in mine:
            form.add_button(ui.button(f"#{c['id']} {c['plaintiff_name']} v. {c['defendant_name']}", "Your case"), icon=WRITE_ICON,
                            on_click=lambda p, cid=c["id"]: self.statement_form(p, cid))
        form.add_button(ui.button("Another case (witness)", "Type the case number"), icon=USERS_ICON, on_click=lambda p: self.statement_form(p, None))
        ui.close(form)
        player.send_form(form)

    def statement_form(self, player, cid):
        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            n = cid if cid is not None else parse_int(str(v[0]).lstrip("#"))
            text = clean(v[-1], 300)
            c = self.store.case(n) if n else None
            if not c or c["status"] != "open":
                return ui.say(p, "bad", "That case isn't open.")
            if not text:
                return
            x = str(p.xuid)
            role = "plaintiff" if x == c["plaintiff_xuid"] else "defendant" if x == c["defendant_xuid"] else "witness"
            if not self.store.add_statement(n, p.name, role, text):
                return ui.say(p, "bad", "This case has all the statements it can take.")
            ui.say(p, "good", f"Statement added to case #{n}.")
        controls = ([] if cid is not None else [TextInput("Case number", "e.g. 12", "")]) + [TextInput("Your statement", "What you saw or what happened", "")]
        player.send_form(ModalForm(title=ui.app_title("police", "Statement", "staff"), controls=controls, submit_button="Give statement", on_submit=submit))

    def rule_form(self, player, cid):
        c = self.store.case(cid)
        if not c or c["status"] != "open" or not self.is_judge(player):
            return
        if str(player.xuid) in (c["plaintiff_xuid"], c["defendant_xuid"]):
            return ui.say(player, "bad", "You can't rule on a case you're part of.")
        contest = c["kind"] == "contest"
        verdicts = ["The fine stands", "Cancel the fine"] if contest else (["Guilty", "Not guilty"] if c["kind"] == "case" else ["For the plaintiff (they're owed)", "Dismissed"])
        max_fine, max_jail = int(self.rules["court_max_fine"]), int(self.rules["court_max_jail"])

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            c2 = self.store.case(cid)
            if not c2 or c2["status"] != "open":
                return ui.say(p, "bad", "This case is already closed.")
            guilty = int(v[0]) == 0
            ruling = clean(v[-1], 300)
            fine = jail = pay = 0
            if not contest and guilty:
                fine, jail, pay = parse_money(v[1]) or 0, parse_int(v[2]) or 0, parse_money(v[3]) or 0
                if fine > max_fine or jail > max_jail:
                    return ui.say(p, "bad", f"A judge can fine up to {money.fmt(max_fine)} and jail up to {mins(max_jail)}.")
                if pay > max(max_fine, c2["claim_cents"] or 0):
                    return ui.say(p, "bad", f"The payment can be up to {money.fmt(max(max_fine, c2['claim_cents'] or 0))}.")
            if not ruling:
                return ui.say(p, "bad", "Write a short ruling (why).")
            self.apply_ruling(p, c2, guilty, fine, jail, pay, ruling)
        controls = [Dropdown("Verdict", verdicts, 0)]
        if not contest:
            controls += [TextInput(f"Fine to the government ($, up to {money.fmt(max_fine)}, if guilty)", "0", ""),
                         TextInput(f"Jail (minutes, up to {max_jail}, if guilty)", "0", ""),
                         TextInput("Pay the plaintiff ($, if guilty)", money.exact(c["claim_cents"]).lstrip("$") if c["claim_cents"] else "0", "")]
        controls += [TextInput("Ruling (why)", "e.g. The statements and the block log show they did it.", "")]
        player.send_form(ModalForm(title=ui.app_title("police", f"Rule on #{cid}", "staff"), controls=controls, submit_button="Rule", on_submit=submit))

    def apply_ruling(self, judge, c, guilty, fine, jail, pay, ruling):
        """Closes a case and carries out the ruling (fines are due in the usual days, jail starts when they're online)."""
        cid = c["id"]
        jname = judge.name
        self.store.close_case(cid, judge.xuid, jname, "guilty" if guilty else "not_guilty", ruling)
        d_x, d_n = c["defendant_xuid"], c["defendant_name"]
        days = self.rules["pay_days"]
        parts = []
        if c["kind"] == "contest":
            f = self.store.fine(c["fine_id"]) if c.get("fine_id") else None
            if f and f["status"] == "contested":
                if guilty:
                    self.store.set_fine(f["id"], "due", due=time.time() + days * 86400)
                    parts.append(f"fine #{f['id']} stands, due in {days} days")
                else:
                    self.store.set_fine(f["id"], "cancelled")
                    parts.append(f"fine #{f['id']} is cancelled")
            msg = f"§b[Court] §fCase #{cid}: {', '.join(parts) or 'closed'}.§7 Judge {jname}: {ruling}"
            self.tell(c["plaintiff_xuid"], c["plaintiff_name"], msg, subject="GalaxySMP Court")
            if f and f.get("by_xuid"):
                self.tell(f["by_xuid"], f.get("by_name") or "", msg, subject="GalaxySMP Court")
            ui.say(judge, "good", f"Case #{cid} closed.")
            return
        if guilty:
            if fine:
                self.store.add_fine(d_x, d_n, judge.xuid, f"Judge {jname}", fine, f"Court case #{cid}", days, case_id=cid)
                parts.append(f"a {money.fmt(fine)} fine")
            if pay:
                self.store.add_fine(d_x, d_n, judge.xuid, f"Judge {jname}", pay, f"Pay {c['plaintiff_name']} (case #{cid})", days,
                                    payee=c["plaintiff_xuid"], payee_name=c["plaintiff_name"], case_id=cid)
                parts.append(f"{money.fmt(pay)} to {c['plaintiff_name']}")
            if jail:
                self.store.add_jail(d_x, d_n, judge.xuid, f"Judge {jname}", jail, f"Court case #{cid}", status="waiting", case_id=cid)
                parts.append(f"{mins(jail)} in jail")
        verdict = self.verdict_text({**c, "verdict": "guilty" if guilty else "not_guilty"})
        msg = f"§b[Court] §fCase #{cid} ({c['plaintiff_name']} v. {d_n}): {verdict}" + (f" · {', '.join(parts)}" if parts else "") + f".§7 Judge {jname}: {ruling}"
        for x, n in ((c["plaintiff_xuid"], c["plaintiff_name"]), (d_x, d_n)):
            if x:
                self.tell(x, n, msg, subject="GalaxySMP Court", toast=("§bCourt ruling", f"Case #{cid}: {verdict}"))
        target = self.online(d_x)
        if jail and target is not None and str(d_x) not in self.jailed:
            self.start_waiting(target)
        ui.say(judge, "good", f"Case #{cid} closed: {verdict}.")

    # ---------- setup (staff) ----------
    def setup(self, player):
        if not self.is_staff(player):
            return ui.say(player, "bad", "Only staff can set up the police and courts.")
        counts = {k: 0 for k in KIND_NAMES}
        for kind in self.places.values():
            counts[kind] = counts.get(kind, 0) + 1
        people = {r: sum(1 for v in self.roles.values() if v.get("role") == r) for r in ROLES}
        lines = [ui.intro("You build the police stations and courthouses; this is where you staff and furnish them."),
                 "§7Steps: 1. Get furniture and place it in your buildings (a Jail Bunk in every cell, Cell Doors on the cells, a Police Desk "
                 "at the front, a Judge's Bench and a Witness Stand in the courtroom). 2. Appoint officers, a chief and judges. 3. Check the rules."]
        form = ActionForm(title=ui.app_title("police", "Police and courts setup", "staff"), content=ui.page(lines))
        form.add_button(ui.button("People", f"{people['officer']} officers · {people['chief']} chief · {people['judge']} judges"), icon=USERS_ICON, on_click=self.people)
        form.add_button(ui.button("Rules", f"Fines up to {money.fmt(self.rules['max_fine'])} · jail up to {mins(self.rules['max_jail'])}"), icon=SETTINGS_ICON, on_click=self.rules_form)
        form.add_button(ui.button("Get furniture", "No recipe: only staff hand it out"), icon="textures/ui/gsmp_mi_items", on_click=self.furniture)
        form.add_button(ui.button("Places", f"{counts['cell']} cells · {counts['desk']} desks · {counts['bench']} benches"), icon="textures/ui/gsmp_mi_map", on_click=self.places_page)
        ui.back(form, self.station)
        player.send_form(form)

    def people(self, player):
        staff = self.is_staff(player)
        if not self.is_chief(player):
            return
        form = ActionForm(title=ui.app_title("police", "People", "staff"), content=ui.intro(
            "Officers fine and arrest; the chief also hires and fires officers; judges rule on court cases." if staff else "Hire and fire police officers."))
        form.add_button(ui.button("Appoint someone", "Officer" + (", chief or judge" if staff else "")), icon="textures/ui/gsmp_mi_invite", on_click=self.appoint_form)
        for x, r in sorted(self.roles.items(), key=lambda kv: (list(ROLES).index(kv[1]["role"]), kv[1]["name"].lower())):
            if not staff and r["role"] != "officer":
                continue
            form.add_button(ui.button(r["name"], f"{ROLES[r['role']]} · badge #{r.get('badge')} · since {day(r.get('since'))}"), icon=ICON,
                            on_click=lambda p, x=x: self.person_page(p, x))
        ui.back(form, self.setup if staff else self.station)
        player.send_form(form)

    def appoint_form(self, player):
        staff = self.is_staff(player)
        roles = list(ROLES) if staff else ["officer"]
        others = [p.name for p in self.plugin.server.online_players]

        def submit(p, data):
            try:
                v = json.loads(data)
                i, typed, role = int(v[0]), clean(v[1], 32), roles[int(v[2])]
            except (ValueError, IndexError, TypeError):
                return
            found = self.known(typed) if typed else (self.known(others[i]) if i < len(others) else None)
            if not found:
                return ui.say(p, "bad", "Pick a player, or type the name of one who has been here.")
            if not self.is_staff(p) and self.role(found[0]) in ("chief", "judge"):
                return ui.say(p, "bad", "Only staff can change a chief or a judge.")
            why = self.needs_license(found[0], role)
            if why:
                return ui.say(p, "bad", f"{found[1]} can't be a {ROLES[role]} yet. {why}")
            self.set_role(found[0], found[1], role)
            ui.say(p, "good", f"{found[1]} is now a {ROLES[role]}.")
            self.tell(found[0], found[1], f"§9[Police] §fYou're now a {ROLES[role]}§7 (badge #{self.roles[found[0]]['badge']}). "
                                          + ("Type /court to see the docket." if role == "judge" else "Type /police for your officer tools."),
                      toast=(f"§9{ROLES[role]}", "Welcome to the team"))
            self.people(p)
        player.send_form(ModalForm(title=ui.app_title("police", "Appoint", "staff"), controls=[
            Dropdown("Player", others + ["Someone offline (type below)"], 0), TextInput("Or type their name", "Gamertag", ""),
            Dropdown("Role", [ROLES[r] for r in roles], 0)], submit_button="Appoint", on_submit=submit))

    def person_page(self, player, xuid):
        r = self.roles.get(xuid)
        if not r:
            return self.people(player)
        if not self.is_staff(player) and r["role"] != "officer":
            return
        form = ActionForm(title=ui.app_title("police", r["name"], "staff"), content=ui.page([ui.intro(ROLES[r["role"]]), ui.kv("Badge", f"#{r.get('badge')}") + "\n" + ui.kv("Since", day(r.get("since")))]))
        if self.is_staff(player):
            for role in ROLES:
                if role != r["role"]:
                    form.add_button(ui.button(f"Make {ROLES[role]}"), icon=ICON, on_click=lambda p, role=role: self.change_role(p, xuid, r["name"], role))
        form.add_button(ui.button("Remove from the role", "They go back to a normal player", "§c"), icon=CLOSE_ICON,
                        on_click=lambda p: (self.set_role(xuid, r["name"], None), ui.say(p, "good", f"{r['name']} is no longer {ROLES[r['role']]}."), self.people(p)))
        ui.back(form, self.people)
        player.send_form(form)

    def change_role(self, player, xuid, name, role):
        why = self.needs_license(xuid, role)
        if why:
            ui.say(player, "bad", f"{name} can't be a {ROLES[role]} yet. {why}")
        else:
            self.set_role(xuid, name, role)
        self.person_page(player, xuid)

    def rules_form(self, player):
        if not self.is_staff(player):
            return

        def shown(k, how):
            return money.exact(self.rules[k]).lstrip("$").replace(",", "") if how == "money" else str(self.rules[k])

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            bad = []
            for (k, label, how), raw in zip(RULE_LABELS, v):
                val = parse_money(raw) if how == "money" else parse_int(raw)
                if val is None:
                    bad.append(label)
                    continue
                if k == "pay_days":
                    val = max(1, min(30, val))
                if k in ("max_jail", "court_max_jail"):
                    val = max(1, min(24 * 60, val))
                self.rules[k] = val
            self.save_rules()
            ui.say(p, "warn" if bad else "good", ("Saved, except: " + ", ".join(bad)) if bad else "Rules saved.")
            self.setup(p)
        player.send_form(ModalForm(title=ui.app_title("police", "Rules", "staff"), controls=[TextInput(label, "", shown(k, how)) for k, label, how in RULE_LABELS],
                                   submit_button="Save", on_submit=submit))

    def furniture(self, player):
        if not self.is_staff(player):
            return
        form = ActionForm(title=ui.app_title("police", "Get furniture", "staff"), content=ui.intro("These can't be crafted. Tap one to get 4 (or 1 desk, bench or stand)."))
        for ident, name, about in FURNITURE:
            n = 1 if ident in (DESK, BENCH, STAND) else 4
            form.add_button(ui.button(f"{name} x{n}", about), icon="textures/ui/gsmp_mi_items", on_click=lambda p, i=ident, n=n: self.give(p, i, n))
        ui.back(form, self.setup)
        player.send_form(form)

    def give(self, player, ident, n):
        try:
            from endstone.inventory import ItemStack
            money.give(player, ItemStack(ident, n))
            ui.say(player, "good", "In your inventory.")
        except Exception as e:
            ui.say(player, "bad", f"Couldn't give it ({e}). Is the GalaxySMP add-on up to date?")
        self.furniture(player)

    def places_page(self, player):
        if not self.is_staff(player):
            return
        lines = [ui.intro("Furniture the server knows about. Placing or tapping one adds it; breaking one removes it.")]
        by = {}
        for key, kind in self.places.items():
            by.setdefault(kind, []).append(key)
        for kind, label in KIND_NAMES.items():
            keys = by.get(kind, [])
            lines.append(ui.kv(label, len(keys)) + ("\n§7" + "\n§7".join(k.replace(":", " ") for k in keys[:6]) if keys else ""))
        form = ActionForm(title=ui.app_title("police", "Places", "staff"), content=ui.page(lines))
        form.add_button(ui.button("Forget broken ones", "Checks the places near players"), icon="textures/ui/gsmp_mi_refresh", on_click=self.check_places)
        ui.back(form, self.setup)
        player.send_form(form)

    def check_places(self, player):
        gone = 0
        online = [(p.dimension.name, p.location.x, p.location.z) for p in self.plugin.server.online_players]
        for key in list(self.places):
            try:
                dim, x, y, z = split_key(key)
                if not any(d == dim and abs(px - x) < 48 and abs(pz - z) < 48 for d, px, pz in online):
                    continue
                if str(self.plugin.server.level.get_dimension(dim).get_block_at(x, y, z).type) not in KINDS:
                    self.places.pop(key)
                    gone += 1
            except Exception:
                continue
        self.save_places()
        ui.say(player, "good", f"Forgot {gone} broken place{'s' if gone != 1 else ''} (only places near a player can be checked).")
        self.places_page(player)
