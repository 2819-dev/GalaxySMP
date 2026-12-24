"""The school: short courses that unlock jobs (2.151.0).

    /school     the courses, your licenses, and (staff) granting and taking licenses. Also /licenses.
    Courses     Police Academy (Police license: needed to be made a Police Officer or Police Chief), Law School (Law degree:
                needed to be made a Judge), Flight School (Pilot license: unlocks the Pilot job in /jobs) and Driving School
                (Driving certificate: needed before the DMV gives a driver's license).
                A course is a few short lessons, then a test of 5 questions picked from the course's pool. 4 right is a pass.
                The fee is paid once, when you enroll, and covers retakes. A failed test can be taken again after 10 minutes.
                Fees go to the government's account (bank.government_income), like fines.
    The school  a Shop NPC with "School" switched on (staff: /shopnpc, then tap it and tick "Opens: School").
                Lessons and tests happen within 16 blocks of one. Until the first School NPC exists, they work anywhere.
                Your licenses can be seen anywhere. Staff can do everything anywhere.
    Staff       /school grant <player> <course>, /school revoke <player> <course> (course: police, fire, law, flight, driving),
                or /school > Licenses (staff). Taking a Police license or Law degree also takes the police or judge role.
                People who were already officers, chiefs or judges when this shipped got their license automatically.
"""

import json
import math
import random
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

ICON = "textures/ui/gsmp_mi_library"
LICENSE_ICON = "textures/ui/gsmp_mi_license"
SCHOOL_RANGE = 16          # blocks from a School NPC where lessons and tests work
QUESTIONS = 5              # questions in a test
PASS_MARK = 4              # right answers needed to pass
RETRY_WAIT = 600           # seconds before a failed test can be taken again
PICK = "Pick an answer"

# key -> course. Each question is (question, right answer, wrong answers...). Answers are shown in a random order.
COURSES = {
    "police": {
        "name": "Police Academy", "license": "Police license", "fee": 25000, "icon": "textures/ui/gsmp_mi_shield",
        "unlocks": "Police Officer and Police Chief",
        "about": "Learn how fines, arrests and the Wanted Board work, and what officers may and may not do.",
        "lessons": [
            ("The job", "Police officers keep GalaxySMP fair. They can fine players and arrest them, but only for a real reason. "
                        "The Police Chief hires officers, and staff appoint chiefs and judges.\n\n"
                        "To use your officer tools, type §f/police§7, or crouch and tap a player near you."),
            ("Fines", "A fine always needs a reason the player can read. The player has a few days to pay it with /police, "
                      "or to contest it in court.\n\nIf a fine isn't paid in time, it is taken from their money when possible. "
                      "If they can't pay, they go on the §fWanted Board§7 until they do.\n\nFines go to the government's account, never to the officer."),
            ("Arrests and jail", "An arrest sends the player to a jail cell for some minutes. Jail time only counts while they're online, "
                                 "so leaving doesn't help them.\n\nAfter an arrest, a prisoner can pay bail to get out early. "
                                 "There is no bail for a sentence a judge gave."),
            ("Fair play", "Officers must stay fair: never fine or arrest a friend's rival, someone who annoyed you, or anyone without a crime.\n\n"
                          "Anyone can take a fine to court, and a judge can cancel it. An officer who abuses the job can lose the badge "
                          "and their Police license."),
        ],
        "questions": [
            ("What must every fine have?", "A reason the player can read", "A witness", "A photo", "Nothing"),
            ("Where does the money from a fine go?", "The government's account", "The officer who gave it", "The Police Chief", "It disappears"),
            ("A player thinks a fine is unfair. What can they do?", "Contest it in court", "Nothing at all", "Fine the officer back", "Ask for a new officer"),
            ("When does jail time count down?", "Only while the prisoner is online", "All the time", "Only at night", "Only on weekends"),
            ("Who hires new police officers?", "The Police Chief (or staff)", "Any officer", "The mayor", "Anyone with money"),
            ("What happens to a player who doesn't pay a fine in time?", "It's taken from their money, or they go on the Wanted Board",
             "Nothing", "They are banned", "The fine is cancelled"),
            ("Can a prisoner pay bail after a judge sentenced them?", "No, a judge's sentence has no bail", "Yes, always", "Only with a card", "Only on Sundays"),
            ("An officer fines players they don't like. What can happen?", "They can lose their badge and their license", "Nothing",
             "They get a raise", "They become a judge"),
        ],
    },
    "law": {
        "name": "Law School", "license": "Law degree", "fee": 50000, "icon": "textures/ui/gsmp_mi_gavel",
        "unlocks": "Judge",
        "about": "Learn how cases reach the court and how a judge hears both sides and makes a fair ruling.",
        "lessons": [
            ("The court", "Anyone can take another player to court with §f/court§7. There are three kinds of cases: a crime, "
                          "money someone owes, and a contested fine.\n\nJudges see open cases on the docket and rule from the Judge's Bench."),
            ("Hearing a case", "Both sides can give statements, for example at a Witness Stand. Read every statement before you decide, "
                               "and ask questions if something isn't clear.\n\nA judge never rules on a case they are part of, or one about a close friend."),
            ("Rulings", "A judge can find a player guilty or not guilty. A ruling can order a fine, jail time, or a payment to the other side. "
                        "A contested fine can be kept or cancelled.\n\nEvery ruling is public, so explain it in plain words."),
        ],
        "questions": [
            ("What should a judge do before ruling?", "Read both sides' statements", "Flip a coin", "Ask the richest player", "Nothing"),
            ("Which case may a judge NOT rule on?", "A case they or a close friend are part of", "A money claim", "A contested fine", "A crime"),
            ("What can a ruling order?", "A fine, jail time or a payment to the other side", "A ban from the server", "A new rank", "Free money from the server"),
            ("Who can see rulings?", "Everyone: rulings are public", "Only the judge", "Only staff", "Nobody"),
            ("Which command takes a player to court?", "/court", "/police", "/sue", "/judge"),
            ("A player contests a fine. What can the judge do?", "Keep the fine or cancel it", "Double it for the officer", "Nothing", "Ban the officer"),
            ("How should a ruling be written?", "In plain words that explain the decision", "In secret", "As short as possible, no reason", "In capital letters"),
        ],
    },
    "flight": {
        "name": "Flight School", "license": "Pilot license", "fee": 40000, "icon": "textures/ui/gsmp_mi_orbit",
        "unlocks": "the Pilot job in /jobs",
        "about": "Learn to fly an elytra safely, then earn money as a Pilot for every block you fly.",
        "lessons": [
            ("Taking off", "Wear an elytra in the chestplate slot. Jump, then jump again in the air to start gliding.\n\n"
                           "A firework rocket used while gliding pushes you forward and up. Rockets with a firework star explode, so don't use those."),
            ("Flying safely", "Hitting a wall or the ground fast hurts, the faster the more. Look up a little to slow down before you land, "
                              "and land in open space.\n\nCheck your elytra before a long flight: it wears out, and a broken one stops gliding. "
                              "Mend it with phantom membranes at an anvil, or with Mending."),
            ("Working as a Pilot", "With a Pilot license you can pick §fPilot§7 in §f/jobs§7. Pilots earn for the distance they glide with an elytra.\n\n"
                                   "Flights in minigames and races don't count, and the daily job limit is the same as every other job."),
        ],
        "questions": [
            ("Where do you wear an elytra?", "In the chestplate slot", "In your hand", "On your head", "In the offhand"),
            ("How do you start gliding?", "Jump, then jump again in the air", "Crouch twice", "Type /fly", "Eat a rocket"),
            ("What does a firework rocket do while gliding?", "Pushes you forward and up", "Makes you land", "Repairs the elytra", "Nothing"),
            ("How should you land?", "Slow down by looking up a little, in open space", "Dive straight down", "Fly into a wall", "Stop gliding high up"),
            ("How can you mend an elytra?", "Phantom membranes at an anvil, or Mending", "Water", "Leave it in a chest", "It never breaks"),
            ("Do flights in races and minigames pay Pilots?", "No", "Yes, double", "Only in Bedwars", "Only on weekends"),
            ("What happens when you hit a wall fast?", "You get hurt", "Nothing", "You bounce up", "You get money"),
        ],
    },
    "driving": {
        "name": "Driving School", "license": "Driving certificate", "fee": 0, "icon": "textures/ui/gsmp_mi_car",
        "unlocks": "a driver's license at the DMV",
        "about": "The rules of the road. Pass it, then get your driver's license at the DMV.",
        "lessons": [
            ("Before you drive", "Every driver needs a driver's license, even in their own car. Passengers don't. "
                                 "You can drive a car you own, or one whose owner gave you a key.\n\n"
                                 "Pass this course, then get your license at the §fDMV§7."),
            ("On the road", "Drive at a safe speed near players and builds, and never drive into people on purpose. "
                            "Staff can suspend a license for reckless driving.\n\nCars use fuel: fill up at a gas station."),
            ("After a crash", "A crash doesn't hurt you, but the car won't start until it's fixed. Call a tow truck in §f/car§7 to take it "
                              "to the DMV, then repair it there.\n\nInsurance pays for most of the tow and the repair."),
        ],
        "questions": [
            ("Who needs a driver's license?", "Every driver, even in their own car", "Only passengers", "Nobody", "Only new players"),
            ("What happens after a crash?", "The car won't start until it's repaired at the DMV", "You die", "The car disappears", "Nothing"),
            ("How does a crashed car get to the DMV?", "Call a tow truck in /car", "Push it", "Type /dmv tow", "It walks there"),
            ("What does insurance do?", "Pays for most of the tow and the repair", "Makes the car faster", "Lets you drive without a license", "Nothing"),
            ("What can happen if you drive recklessly?", "Staff can suspend your license", "You get a reward", "Nothing", "Your car gets faster"),
            ("Where do you fill up a car?", "At a gas station", "In a lake", "At the bank", "Cars never need fuel"),
            ("Whose car can you drive?", "Your own, or one you were given a key to", "Anyone's", "Only staff cars", "None"),
        ],
    },
    "fire": {
        "name": "Fire Academy", "license": "Firefighter certificate", "fee": 25000, "icon": "textures/ui/gsmp_mi_flame",
        "unlocks": "firefighter shifts at a fire station",
        "about": "Learn how to use a fire hose and work a call with your crew.",
        "lessons": [
            ("On duty", "Tap a §fGear Locker§7 at a fire station to start a shift. You get a Fire Hose. When there's a fire, everyone on duty gets "
                        "an alert and directions.\n\nEnd your shift at the locker too."),
            ("The hose", "Hold the hose, aim at the bottom of the flames and press use. Keep pressing to keep spraying.\n\n"
                         "The hose needs water: stay near a §fFire Hydrant§7 or a §fFire Truck§7. Crouch and use the hose for your shift menu."),
            ("The Fire Truck", "Call the truck at the station. You need a driver's license to drive it, but not to ride along.\n\n"
                               "Its tank empties while you spray. Park by a hydrant to fill it up. Drive carefully: the siren doesn't move walls."),
            ("Safe fires", "Fires on GalaxySMP are small. They never spread, damage a building or hurt anyone.\n\n"
                           "They only start while firefighters are on duty, in buildings with a §fFire Alarm§7. Leave the building the way you found it."),
        ],
        "questions": [
            ("Where do you start a shift?", "At a Gear Locker in a fire station", "At the bank", "At the DMV", "Anywhere at night"),
            ("Where should you aim the hose?", "At the bottom of the flames", "At the sky", "At other players", "Behind you"),
            ("What does a hose need to work?", "A hydrant or a Fire Truck close by", "Lava", "A full moon", "Nothing"),
            ("How do you fill up a Fire Truck's water?", "Park it by a hydrant or at the station", "Drive into a lake", "Buy fuel", "Wait for rain"),
            ("When can a fire start in a building?", "While firefighters are on duty, if it has a Fire Alarm", "Any time, anywhere", "Only at night", "When someone sleeps"),
            ("Do these fires damage buildings?", "No, never", "Yes, always", "Only wood", "Only on weekends"),
            ("Who may drive the Fire Truck?", "A firefighter on duty with a driver's license", "Anyone", "Only the mayor", "Nobody"),
        ],
    },
}
ORDER = ["police", "fire", "law", "flight", "driving"]


def number_for(course, taken):
    prefix = {"police": "POL", "fire": "FIR", "law": "LAW", "flight": "PIL", "driving": "DRV"}.get(course, "LIC")
    for _ in range(1000):
        n = f"{prefix}-{random.randrange(10000, 100000)}"
        if n not in taken:
            return n
    return f"{prefix}-{len(taken) + 100000}"


def make_test(course, rng=random):
    """A test: QUESTIONS questions from the pool, each with its answers in a random order. Returns [(question, [answers], right)]."""
    pool = list(COURSES[course]["questions"])
    rng.shuffle(pool)
    out = []
    for q in pool[:QUESTIONS]:
        answers = list(q[1:])
        rng.shuffle(answers)
        out.append((q[0], answers, q[1]))
    return out


def grade(test, picks):
    """How many answers are right. picks are dropdown indexes (0 is "Pick an answer")."""
    right = 0
    for (q, answers, correct), pick in zip(test, picks):
        try:
            pick = int(pick)
        except (TypeError, ValueError):
            continue
        if 1 <= pick <= len(answers) and answers[pick - 1] == correct:
            right += 1
    return right


class School:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.db = plugin.economy.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS school (xuid TEXT, course TEXT, data TEXT, PRIMARY KEY (xuid, course));
        """)
        self.db.commit()
        self.rows = {}    # (xuid, course) -> record
        for x, c, d in self.db.execute("SELECT xuid, course, data FROM school").fetchall():
            try:
                self.rows[(x, c)] = json.loads(d)
            except ValueError:
                pass
        self.tests = {}   # xuid -> (course, test, when it was handed out)
        self.seed()

    # ---------- storage ----------
    def save(self, xuid, course):
        rec = self.rows.get((xuid, course))
        if rec is None:
            self.db.execute("DELETE FROM school WHERE xuid = ? AND course = ?", (xuid, course))
        else:
            self.db.execute("INSERT OR REPLACE INTO school (xuid, course, data) VALUES (?, ?, ?)", (xuid, course, json.dumps(rec)))
        self.db.commit()

    def seed(self):
        """Once: people who were already officers, chiefs or judges keep their job, so they get the license for it."""
        if self.eco.get_config("school_seeded"):
            return
        roles = self.eco.get_config("police_roles") or {}
        for x, r in roles.items():
            course = "law" if r.get("role") == "judge" else "police" if r.get("role") in ("officer", "chief") else None
            if course and not self.has(x, course):
                self.give(x, r.get("name", ""), course, by="Already on the job")
        self.eco.set_config("school_seeded", True)

    # ---------- licenses ----------
    def record(self, xuid, course):
        return self.rows.get((str(xuid), course))

    def has(self, xuid, course):
        rec = self.record(xuid, course)
        return bool(rec and rec.get("status") == "passed")

    def licenses_of(self, xuid):
        return [c for c in ORDER if self.has(xuid, c)]

    def license_names(self, xuid):
        return [COURSES[c]["license"] for c in self.licenses_of(xuid)]

    def give(self, xuid, name, course, by=None, score=None):
        xuid = str(xuid)
        taken = {r.get("number") for r in self.rows.values()}
        rec = self.rows.get((xuid, course)) or {}
        rec.update({"name": name or rec.get("name", ""), "status": "passed", "number": rec.get("number") or number_for(course, taken),
                    "issued": time.time()})
        if by:
            rec["by"] = by
        if score is not None:
            rec["score"] = score
        self.rows[(xuid, course)] = rec
        self.save(xuid, course)
        return rec

    def take(self, xuid, course):
        """Takes a license (staff). The job it unlocks goes too."""
        xuid = str(xuid)
        rec = self.rows.pop((xuid, course), None)
        self.save(xuid, course)
        police = getattr(self.plugin, "police", None)
        if police is not None:
            role = police.role(xuid)
            if (course == "police" and role in ("officer", "chief")) or (course == "law" and role == "judge"):
                police.set_role(xuid, (rec or {}).get("name", ""), None)
        if course == "fire" and getattr(self.plugin, "fire", None) is not None and police is not None:
            p = police.online(xuid)
            if p is not None:
                self.plugin.fire.end_shift(p, quiet=True)
        jobs = getattr(self.plugin, "jobs", None)
        if course == "flight" and jobs is not None:
            info = jobs.data.get(xuid)
            if info and info.get("job") == "pilot":
                info.update({"job": None, "xp": 0})
                jobs.save()
        return rec

    # ---------- where ----------
    def schools(self):
        npcs = getattr(self.plugin, "npcs", None)
        if npcs is None:
            return []
        return [rec for rec in npcs.npcs.values() if "school" in rec.get("actions", [])]

    def at_school(self, player):
        if player.is_op:
            return True
        places = self.schools()
        if not places:
            return True     # no school built yet: courses work anywhere
        try:
            l, dim = player.location, player.dimension.name
            return any(rec.get("dim") == dim and math.dist((l.x, l.z), (rec["x"], rec["z"])) <= SCHOOL_RANGE for rec in places)
        except Exception:
            return False

    def busy(self, player):
        police = getattr(self.plugin, "police", None)
        try:
            return bool(police is not None and police.busy(player))
        except Exception:
            return False

    # ---------- /school ----------
    def command(self, sender, args=None):
        args = list(args or [])
        if args and args[0].lower() in ("grant", "give", "revoke", "take"):
            if not getattr(sender, "is_op", False):
                return sender.send_message("§cOnly staff can change licenses.")
            if len(args) < 3 or args[-1].lower() not in COURSES:
                return sender.send_message("§7/school grant|revoke <player> " + "|".join(ORDER))
            return self.staff_change(sender, " ".join(args[1:-1]), args[-1].lower(), args[0].lower() in ("grant", "give"))
        if not hasattr(sender, "xuid"):
            return sender.send_message("§7/school grant|revoke <player> " + "|".join(ORDER))
        self.open(sender)

    def staff_change(self, sender, name, course, grant):
        police = getattr(self.plugin, "police", None)
        found = police.known(name) if police is not None else None
        if not found:
            return ui.say(sender, "bad", f"{name} hasn't been on the server.")
        x, real = found
        lic = COURSES[course]["license"]
        if grant:
            if self.has(x, course):
                return ui.say(sender, "info", f"{real} already has a {lic}.")
            self.give(x, real, course, by=getattr(sender, "name", "Staff"))
            self.tell(x, real, f"§aStaff gave you a §l{lic}§r§a. §7It unlocks {COURSES[course]['unlocks']}.")
            return ui.say(sender, "good", f"{real} now has a {lic}.")
        if not self.has(x, course):
            return ui.say(sender, "info", f"{real} has no {lic}.")
        self.take(x, course)
        self.tell(x, real, f"§cStaff took your {lic}.")
        return ui.say(sender, "good", f"Took {real}'s {lic}.")

    def tell(self, xuid, name, text):
        police = getattr(self.plugin, "police", None)
        if police is not None:
            police.tell(xuid, name, text, subject="GalaxySMP School")

    def status_line(self, xuid, course):
        rec = self.record(xuid, course)
        c = COURSES[course]
        if rec and rec.get("status") == "passed":
            return "§aPassed", f"You have a {c['license']}"
        if rec:
            read = min(rec.get("lesson", 0), len(c["lessons"]))
            if read < len(c["lessons"]):
                return "", f"Lesson {read + 1} of {len(c['lessons'])} · unlocks {c['unlocks']}"
            return "§e", "Ready for the test"
        return "", f"{money.fmt(c['fee']) if c['fee'] else 'Free'} · unlocks {c['unlocks']}"

    def open(self, player):
        x = str(player.xuid)
        mine = self.license_names(x)
        here = self.at_school(player)
        lines = [ui.intro("Short courses that unlock jobs. Read a few lessons, pass a short test and get your license."),
                 ui.kv("Your licenses", ", ".join(mine) if mine else "None yet")]
        if not here:
            lines.append("§7You can look around from here. Visit the school to take a lesson or a test.")
        form = ActionForm(title=ui.title("School", "info"), content=ui.page(lines))
        for key in ORDER:
            c = COURSES[key]
            colour, sub = self.status_line(x, key)
            form.add_button(ui.button(c["name"], sub, colour), icon=c["icon"], on_click=lambda p, k=key: self.course_page(p, k))
        if mine:
            form.add_button(ui.button("My licenses", ", ".join(mine)), icon=LICENSE_ICON, on_click=self.my_licenses)
        if player.is_op:
            n = sum(1 for r in self.rows.values() if r.get("status") == "passed")
            form.add_button(ui.button("Licenses (staff)", f"{n} issued · grant or take one"), icon="textures/ui/gsmp_mi_shield", on_click=self.staff_page)
        ui.close(form)
        player.send_form(form)

    def course_page(self, player, course):
        c = COURSES[course]
        x = str(player.xuid)
        rec = self.record(x, course)
        lines = [ui.intro(c["about"]), ui.kv("Unlocks", c["unlocks"]) + "\n" + ui.kv("Fee", money.fmt(c["fee"]) if c["fee"] else "Free")
                 + "\n" + ui.kv("Lessons", len(c["lessons"])) + "\n" + ui.kv("Test", f"{QUESTIONS} questions, {PASS_MARK} right to pass")]
        form = ActionForm(title=ui.title(c["name"], "info"), content="")
        if rec and rec.get("status") == "passed":
            lines.append(self.card(rec, course))
            form.add_button(ui.button("Read the lessons again"), icon="textures/ui/gsmp_mi_guide", on_click=lambda p: self.lesson(p, course, 0, review=True))
        elif rec:
            read = min(rec.get("lesson", 0), len(c["lessons"]))
            if read < len(c["lessons"]):
                form.add_button(ui.button(f"Lesson {read + 1}: {c['lessons'][read][0]}", "Continue the course", "§a"), icon="textures/ui/gsmp_mi_guide",
                                on_click=lambda p: self.lesson(p, course, read))
            else:
                wait = RETRY_WAIT - (time.time() - rec.get("last_fail", 0))
                if wait > 0:
                    lines.append(f"§7You can take the test again in {ui.countdown(wait)}. Read the lessons again while you wait.")
                    form.add_button(ui.button("Take the test", f"Again in {ui.countdown(wait)}"), icon="textures/ui/gsmp_mi_timer",
                                    on_click=lambda p: self.course_page(p, course))
                else:
                    form.add_button(ui.button("Take the test", f"{QUESTIONS} questions · {PASS_MARK} right to pass", "§a"), icon="textures/ui/gsmp_mi_check",
                                    on_click=lambda p: self.start_test(p, course))
                form.add_button(ui.button("Read the lessons again"), icon="textures/ui/gsmp_mi_guide", on_click=lambda p: self.lesson(p, course, 0, review=True))
            if rec.get("tries"):
                best = f"{rec.get('best', 0)}/{QUESTIONS}"
                lines.append(ui.kv("Tests taken", rec["tries"]) + "\n" + ui.kv("Best score", best))
        else:
            label = f"Enroll · {money.fmt(c['fee'])}" if c["fee"] else "Enroll · Free"
            form.add_button(ui.button(label, "Retakes are free", "§a"), icon=ICON, on_click=lambda p: self.enroll(p, course))
        form.content = ui.page(lines)
        ui.back(form, self.open)
        player.send_form(form)

    def card(self, rec, course):
        issued = time.strftime("%d %b %Y", time.gmtime(rec.get("issued", 0)))
        return "\n".join([f"§l§f{COURSES[course]['license'].upper()}§r", ui.kv("Name", rec.get("name", "")), ui.kv("No.", rec.get("number", "")),
                          ui.kv("Issued", issued), ui.kv("Unlocks", COURSES[course]["unlocks"])])

    def my_licenses(self, player):
        x = str(player.xuid)
        cards = [self.card(self.record(x, c), c) for c in self.licenses_of(x)]
        form = ActionForm(title=ui.title("My licenses", "info"), content=ui.page(cards or [ui.intro("You don't have a license yet.")]))
        ui.back(form, self.open)
        player.send_form(form)

    def enroll(self, player, course):
        c = COURSES[course]
        x = str(player.xuid)
        if self.record(x, course):
            return self.course_page(player, course)
        if not self.at_school(player):
            return ui.say(player, "info", "Visit the school to enroll. Talk to the teacher there.")
        if c["fee"] and not self.eco.charge(player, c["fee"], f"School: {c['name']}"):
            return ui.say(player, "bad", f"{c['name']} costs {money.fmt(c['fee'])}.")
        if c["fee"] and not player.is_op:
            bank = getattr(self.plugin, "bank", None)
            if bank is not None:
                try:
                    bank.government_income(c["fee"], f"School fee: {c['name']} ({player.name})", "school")
                except Exception:
                    pass
        self.rows[(x, course)] = {"name": player.name, "status": "enrolled", "lesson": 0, "paid": c["fee"], "enrolled": time.time(), "tries": 0}
        self.save(x, course)
        ui.say(player, "good", f"You're enrolled in {c['name']}. Read the lessons, then take the test.")
        self.lesson(player, course, 0)

    def lesson(self, player, course, i, review=False):
        c = COURSES[course]
        if not self.at_school(player):
            return ui.say(player, "info", "Lessons happen at the school. Talk to the teacher there.")
        x = str(player.xuid)
        rec = self.record(x, course)
        if rec is None:
            return self.course_page(player, course)
        i = max(0, min(i, len(c["lessons"]) - 1))
        head, text = c["lessons"][i]
        form = ActionForm(title=ui.title(c["name"], "info"), content=ui.page([ui.intro(f"Lesson {i + 1} of {len(c['lessons'])}"), f"§l§f{head}§r", f"§7{text}"]))
        if rec.get("status") != "passed" and rec.get("lesson", 0) < i + 1:
            rec["lesson"] = i + 1      # this lesson counts as read
            self.save(x, course)
            prog = getattr(self.plugin, "progress", None)
            if prog is not None:
                prog.did(player, "school")
        if i + 1 < len(c["lessons"]):
            form.add_button(ui.button("Next lesson", c["lessons"][i + 1][0], "§a"), icon="textures/ui/gsmp_mi_next",
                            on_click=lambda p: self.lesson(p, course, i + 1, review))
        elif rec.get("status") != "passed":
            form.add_button(ui.button("Take the test", f"{QUESTIONS} questions · {PASS_MARK} right to pass", "§a"), icon="textures/ui/gsmp_mi_check",
                            on_click=lambda p: self.start_test(p, course))
        ui.back(form, lambda p: self.course_page(p, course), "Back to the course")
        player.send_form(form)

    def start_test(self, player, course):
        c = COURSES[course]
        x = str(player.xuid)
        rec = self.record(x, course)
        if rec is None or rec.get("status") == "passed":
            return self.course_page(player, course)
        if rec.get("lesson", 0) < len(c["lessons"]):
            return ui.say(player, "info", "Read every lesson before the test.")
        if not self.at_school(player):
            return ui.say(player, "info", "Tests happen at the school. Talk to the teacher there.")
        if self.busy(player):
            return ui.say(player, "bad", "You can't take a test right now.")
        wait = RETRY_WAIT - (time.time() - rec.get("last_fail", 0))
        if wait > 0:
            return ui.say(player, "info", f"You can take the test again in {ui.countdown(wait)}.")
        test = make_test(course)
        self.tests[x] = (course, test, time.time())

        def submit(p, data):
            try:
                picks = json.loads(data)
            except (TypeError, ValueError):
                return
            self.finish_test(p, course, picks)
        controls = [Dropdown(f"§f{n + 1}. {q}", [PICK] + answers, 0) for n, (q, answers, _) in enumerate(test)]
        player.send_form(ModalForm(title=ui.title(f"{c['name']}: test", "info"), controls=controls, submit_button="Hand it in", on_submit=submit))

    def finish_test(self, player, course, picks):
        x = str(player.xuid)
        held = self.tests.pop(x, None)
        if not held or held[0] != course:
            return
        c = COURSES[course]
        rec = self.record(x, course)
        if rec is None or rec.get("status") == "passed":
            return
        picks = list(picks or [])
        if sum(1 for v in picks if str(v) not in ("0", "None")) < len(held[1]):
            ui.say(player, "warn", "Some questions had no answer. They count as wrong.")
        score = grade(held[1], picks)
        rec["tries"] = rec.get("tries", 0) + 1
        rec["best"] = max(rec.get("best", 0), score)
        if score >= PASS_MARK:
            rec = self.give(x, player.name, course, score=score)
            player.send_message(f"§a§lYou passed!§r §f{score}/{QUESTIONS}. Here's your {c['license']}, §b{rec['number']}§f. "
                                f"§7It unlocks {c['unlocks']}.")
            self.celebrate(player, f"§b{c['license']}", f"§f{score}/{QUESTIONS} · No. {rec['number']}")
            self.after_pass(player, course)
        else:
            rec["last_fail"] = time.time()
            self.save(x, course)
            ui.say(player, "bad", f"Not this time: {score}/{QUESTIONS} (you need {PASS_MARK}). Read the lessons again and retry in "
                                  f"{ui.countdown(RETRY_WAIT)}. Retakes are free.")
        self.course_page(player, course)

    def after_pass(self, player, course):
        tip = {"police": "Ask the Police Chief or staff to make you an officer.",
               "law": "Ask staff to make you a Judge.",
               "fire": "Tap a Gear Locker at a fire station to start your first shift.",
               "flight": "Open /jobs and pick Pilot to earn money flying.",
               "driving": "Now get your driver's license at the DMV."}.get(course)
        if tip:
            ui.say(player, "info", tip)

    def celebrate(self, player, top, sub):
        try:
            from endstone_galaxylink.announcements import show_title
            show_title(self.plugin, player, top, sub, 5, 50, 15)
        except Exception:
            pass
        try:
            from endstone_galaxylink import fx
            fx.reward(self.plugin, player)
        except Exception:
            pass

    # ---------- staff ----------
    def staff_page(self, player):
        if not player.is_op:
            return
        rows = sorted(((x, c, r) for (x, c), r in self.rows.items() if r.get("status") == "passed"), key=lambda t: -t[2].get("issued", 0))
        form = ActionForm(title=ui.title("Licenses (staff)", "staff"), content=ui.page([
            ui.intro("Everyone with a license. Tap one to take it. Taking a Police license or Law degree also takes the police or judge role."),
            ui.kv("Issued", len(rows))]))
        form.add_button(ui.button("Give a license", "Skip the course for someone"), icon="textures/ui/gsmp_mi_add", on_click=self.grant_form)
        for x, c, r in rows[:60]:
            form.add_button(ui.button(r.get("name", "?"), f"{COURSES[c]['license']} · {r.get('number', '')}"), icon=COURSES[c]["icon"],
                            on_click=lambda p, x=x, c=c: self.confirm_take(p, x, c))
        ui.back(form, self.open)
        player.send_form(form)

    def confirm_take(self, player, x, course):
        rec = self.record(x, course)
        if not rec:
            return self.staff_page(player)
        lic = COURSES[course]["license"]
        form = ActionForm(title=ui.title(f"Take {rec.get('name')}'s license?", "staff"), content=ui.page([self.card(rec, course),
                          f"§7They lose {COURSES[course]['unlocks']} and have to pass the course again."]))
        form.add_button(ui.button(f"Take the {lic}", "", "§c"), icon="textures/ui/gsmp_mi_trash",
                        on_click=lambda p: (self.staff_change(p, rec.get("name", ""), course, False), self.staff_page(p)))
        ui.back(form, self.staff_page)
        player.send_form(form)

    def grant_form(self, player):
        others = [p.name for p in self.plugin.server.online_players]

        def submit(p, data):
            try:
                v = json.loads(data)
                i, typed, course = int(v[0]), str(v[1] or "").strip()[:32], ORDER[int(v[2])]
            except (ValueError, IndexError, TypeError):
                return
            name = typed or (others[i] if i < len(others) else "")
            if not name:
                return ui.say(p, "bad", "Pick a player, or type the name of one who has been here.")
            self.staff_change(p, name, course, True)
            self.staff_page(p)
        player.send_form(ModalForm(title=ui.title("Give a license", "staff"), controls=[
            Dropdown("Player", others + ["Someone offline (type below)"], 0), TextInput("Or type their name", "Gamertag", ""),
            Dropdown("License", [COURSES[c]["license"] for c in ORDER], 0)], submit_button="Give", on_submit=submit))
