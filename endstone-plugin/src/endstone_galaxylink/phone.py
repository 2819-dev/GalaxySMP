"""Phones (2.145): the Phone item (galaxysmp:phone) and its apps.

Use the Phone (or type /phone) to open the home screen:
  Community  the website's channels: read the newest messages (unread counts like the website) and write in them
             (through /api/phone/community, run as the player by /api/plugin/biz: the website's filter, spam limits, slow
             mode, mutes and posting rights all apply; #Chat messages also show in game chat as usual)
  Biz        Galaxy Business (/business)
  Bank       online banking (/bank; cash in and out still needs an ATM or a branch where the world has them)
  GPS        the way to an address, shop or place (gps.py)
  Delivery   order from any shop that delivers; a Delivery employee brings it (registers.py), and your orders
  Camera     take a real photo of what you're looking at (camera.py), keep up to 30 in the Gallery, print one as a map item
             (it can be framed or given away) or share it in a Community channel
  Notes      your own notes (up to 50), kept on the server
2.191: everyone has a phone, free, locked in the last hotbar slot (where the Menu compass was), and the home screen has an
app for most things on the server (Main Menu, Jobs, Cars, Homes, Shop, Mail, Friends, Quests, Pets...: see Phone.APPS).
Photos and notes belong to the player, not to the phone.
"""

import base64
import threading
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import camera, mapdraw, money, ui

PHONE_ITEM = "galaxysmp:phone"
MAX_PHOTOS = 30
MAX_NOTES = 50
NOTE_MAX = 1500
SHOT_BUDGET = 0.006            # seconds of photo drawing per tick, for all photos together
PHOTO_MARK = "§0§8galaxy-photo:"
ICON = {"community": "textures/ui/gsmp_mi_chat", "biz": "textures/ui/gsmp_mi_business", "bank": "textures/ui/gsmp_mi_wallet",
        "gps": "textures/ui/gsmp_mi_map", "delivery": "textures/ui/gsmp_mi_send", "camera": "textures/ui/gsmp_mi_camera", "notes": "textures/ui/gsmp_mi_notes",
        "photo": "textures/ui/gsmp_mi_image", "phone": "textures/ui/gsmp_mi_phone"}
DIM_NAMES = {"overworld": "Overworld", "nether": "Nether", "theend": "The End", "the_end": "The End"}

try:
    import numpy as np
    from endstone.map import MapRenderer
except Exception:   # older Endstone: photos can't be printed
    np = MapRenderer = None


if MapRenderer is not None:
    class _PhotoRenderer(MapRenderer):
        """Draws one photo on its own map (the same picture for everyone)."""

        def __init__(self, pixels):
            super().__init__(False)
            self.img = np.frombuffer(pixels, dtype=np.uint8).reshape(camera.SIZE, camera.SIZE, 3).copy()
            self.calls = 0

        def render(self, view, canvas, player):
            if self.calls % 200 == 0:
                try:
                    mapdraw.draw(canvas, self.img)
                except Exception:
                    pass
            self.calls += 1


def clean(text, n):
    return str(text or "").replace("§", "").strip()[:n]


def when(ts, now=None):
    """'just now', '5m ago', '3h ago', '2d ago'."""
    s = max(0, int((now or time.time()) - float(ts or 0)))
    if s < 60:
        return "just now"
    if s < 3600:
        return f"{s // 60}m ago"
    if s < 86400:
        return f"{s // 3600}h ago"
    return f"{s // 86400}d ago"


def message_lines(messages, width=220):
    """A channel's messages as phone text: name in colour, then what they said."""
    out = []
    for m in messages:
        who = m.get("from") or "Player"
        colour = "§e" if m.get("bot") else "§a" if m.get("game") else "§b"
        reply = f"§8↪ {m['replyTo']} §r" if m.get("replyTo") else ""
        out.append(f"{reply}{colour}§l{who}§r§7: §f{ui.clip(m.get('text') or '', width)}")
    return "\n".join(out)


class Phone:
    def __init__(self, plugin):
        self.plugin = plugin
        ui.HOME = self.home   # "Phone home" in every app (ui.close)
        self.eco = plugin.economy
        self.db = self.eco.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS phone_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT NOT NULL, title TEXT, body TEXT, updated REAL);
            CREATE INDEX IF NOT EXISTS phone_notes_xuid ON phone_notes(xuid);
            CREATE TABLE IF NOT EXISTS phone_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, xuid TEXT NOT NULL, place TEXT, taken REAL,
                data BLOB NOT NULL, map_id INTEGER, deleted INTEGER DEFAULT 0);
            CREATE INDEX IF NOT EXISTS phone_photos_xuid ON phone_photos(xuid, deleted);
        """)
        self.db.commit()
        self.shots = {}        # player uuid text -> {"shot", "dim", "uid", "place", "at"}
        self.renderers = {}    # photo id -> renderer (kept so it isn't garbage collected)
        self.last_use = {}

    # ---------- the item ----------
    def make_item(self):
        from endstone.inventory import ItemStack
        return ItemStack(PHONE_ITEM, 1)

    def has_phone(self, player):
        try:
            inv = player.inventory
            for i in range(inv.size):
                s = inv.get_item(i)
                if s is not None and money.item_id(s) == PHONE_ITEM:
                    return True
        except Exception:
            pass
        return False

    def on_use(self, event):
        """Using the Phone opens it. True when handled."""
        try:
            item = event.item
            if item is None or money.item_id(item) != PHONE_ITEM:
                return False
        except Exception:
            return False
        event.is_cancelled = True
        p = event.player
        now = time.time()
        if now - self.last_use.get(str(p.unique_id), 0) < 0.6:
            return True
        self.last_use[str(p.unique_id)] = now
        self.home(p)
        return True

    def command(self, sender, args=None):
        if not hasattr(sender, "send_form"):
            return sender.send_message("Only players have phones.")
        if not self.has_phone(sender):
            self.give(sender)
        self.home(sender)

    def give(self, player):
        """Everyone has a phone (2.191): it lives in the last hotbar slot, where the menu compass used to be."""
        welcome = getattr(self.plugin, "welcome", None)
        if welcome is not None:
            welcome.give_compass(player)

    # ---------- the home screen ----------
    # (app, name, how it opens). An app opens like Search would open it (the same command handler), so it behaves the
    # same everywhere; staff apps only show for staff.
    APPS = [
        ("search", "Search", "@search"), ("menu", "Main Menu", "@menu"), ("community", "Community", "@community"),
        ("biz", "Biz", "@biz"), ("bank", "Bank", "@bank"), ("gov", "Government", "government"),
        ("gps", "GPS", "gps"), ("jobs", "Jobs", "jobs"), ("cars", "Cars", "car"),
        ("homes", "Homes", "@homes"), ("plot", "My Plot", "plot"), ("shop", "Shop", "shop"),
        ("delivery", "Delivery", "@delivery"), ("mail", "Mail", "@mail"), ("friends", "Friends", "@friends"),
        ("quests", "Quests", "quests"), ("pets", "Pets", "pet"), ("events", "Events", "events"),
        ("games", "Minigames", "minigames"), ("news", "News", "paper"), ("profile", "Profile", "stats"),
        ("camera", "Camera", "@camera"), ("notes", "Notes", "@notes"), ("help", "Help", "guide"),
        ("staff", "Staff", "mod"),
    ]
    ROWS = "123456789abcdef"   # the home screen rows (3 icons each), as hidden markers the phone reads

    def apps_for(self, player):
        """The apps on this player's home screen, in order: [(app, name, on_click)]."""
        regs = getattr(self.plugin, "registers", None)
        try:
            orders = len(regs.customer_orders(player.xuid)) + len(regs.courier_orders(player.xuid)) if regs is not None else 0
        except Exception:
            orders = 0
        mail = getattr(self.plugin, "mail", None)
        try:
            unread = int(mail.unread(player) or 0) if mail is not None else 0
        except Exception:
            unread = 0
        special = {
            "@search": lambda p: self.plugin.finder.open(p, back=self.home),
            "@menu": lambda p: self.plugin.welcome.open_menu(p),
            "@community": self.community, "@biz": self.biz, "@bank": self.bank, "@delivery": self.delivery,
            "@camera": self.camera_app, "@notes": self.notes,
            "@mail": lambda p: self.plugin.welcome.open_page(p, "mail", back=self.home),
            "@friends": lambda p: self.plugin.welcome.open_page(p, "social", back=self.home),
            "@homes": lambda p: self.plugin.welcome.open_page(p, "play", back=self.home),   # its Homes tab: go home, set or delete one
        }
        need = {"@search": "finder", "@menu": "welcome", "@mail": "welcome", "@friends": "welcome", "@homes": "welcome"}
        finder = getattr(self.plugin, "finder", None)
        out = []
        first = getattr(self.plugin, "newplayer", None)
        if first is not None and first.active(player):
            out.append(("start", "First Steps", first.open))
        for app, name, how in self.APPS:
            if how.startswith("@"):
                if need.get(how) and getattr(self.plugin, need[how], None) is None:
                    continue
                fn = special[how]
            else:
                if finder is None or not finder.allowed(player, (how,)):
                    continue
                fn = lambda p, how=how: finder.run(p, (how, []))
            if app == "delivery" and orders:
                name = f"Delivery {orders}"
            if app == "mail" and unread:
                name = f"Mail {unread}"
            out.append((app, name, fn))
        return out

    @staticmethod
    def clock():
        """The time on the phone: US Eastern time (most players), not the server's clock (UTC on most hosts)."""
        try:
            from datetime import datetime
            from zoneinfo import ZoneInfo
            return datetime.now(ZoneInfo("America/New_York")).strftime("%-I:%M")
        except Exception:
            return time.strftime("%H:%M")

    def home(self, player):
        # 2.191: a real home screen: the clock, then every app as an icon, 3 to a row. Each icon says which row it's on
        # (a hidden marker), and the title says which rows there are, so the phone draws them without a grid.
        apps = self.apps_for(player)[:len(self.ROWS) * 3]
        rows = [self.ROWS[i // 3] for i in range(len(apps))]
        title = ui.app_title("home", self.clock()) + "".join(f"{ui.ROW}{r}" for r in dict.fromkeys(rows))
        form = ActionForm(title=title, content=f"§7{player.name}  ·  §f{self.eco.balance_text(player)}")
        for (app, name, fn), r in zip(apps, rows):
            form.add_button(f"{name}{ui.ROW}{r}", icon=ui.APP_TILE.format(app), on_click=fn)
        player.send_form(form)

    def biz(self, player):
        self.plugin.business.open(player)

    def bank(self, player):
        self.plugin.bank.command(player)

    # ---------- Community ----------
    def ask(self, player, method, path, data, done, busy=False):
        self.plugin.business.ask(player, method, path, data, done, busy=busy)

    def failed(self, player, answer):
        return self.plugin.business.failed(player, answer)   # not linked / no answer: a page with what to do

    def community(self, player):
        def show(p, d):
            if self.failed(p, d):
                return
            chans = d.get("channels") or []
            total = sum(int(c.get("unread") or 0) for c in chans)
            form = ActionForm(title=ui.app_title("community", "Community", "social"), content=ui.page([
                ui.intro(f"{total} new message{'s' if total != 1 else ''}." if total else "You're all caught up.")]))
            for c in chans[:40]:
                n, m = int(c.get("unread") or 0), int(c.get("mentions") or 0)
                sub = (f"§e{m} mention{'s' if m != 1 else ''}§7 · " if m else "") + (f"{n}{'+' if n >= 100 else ''} new" if n else (c.get("topic") or c.get("category") or ""))
                label = f"#{c.get('name')}" + (" §b•" if n else "")
                form.add_button(ui.button(label, sub), icon=ICON["community"], on_click=lambda p2, cid=c["id"]: self.channel(p2, cid))
            ui.back(form, self.home, "Home")
            p.send_form(form)
        self.ask(player, "GET", "/api/phone/community", None, show, busy=True)

    def channel(self, player, cid):
        def show(p, d):
            if self.failed(p, d):
                return
            ch = d.get("channel") or {}
            msgs = d.get("messages") or []
            form = ActionForm(title=ui.app_title("community", f"#{ch.get('name', 'channel')}", "social"),
                              content=message_lines(msgs) if msgs else ui.intro("No messages yet. Say hi!", divider=False))
            if ch.get("canPost"):
                form.add_button(ui.button("Write a message", f"To #{ch.get('name')}"), icon="textures/ui/gsmp_mi_write",
                                on_click=lambda p2: self.write(p2, cid, ch.get("name")))
            form.add_button(ui.button("Refresh", "Newest messages"), icon="textures/ui/gsmp_mi_refresh", on_click=lambda p2: self.channel(p2, cid))
            ui.back(form, self.community, "Channels")
            p.send_form(form)
        self.ask(player, "GET", f"/api/phone/community/{int(cid)}", None, show)

    def write(self, player, cid, name, draft=""):
        def submit(p, data):
            text = clean(self.first(data), 500)
            if not text:
                return self.channel(p, cid)

            def done(p2, d):
                if d.get("ok", True):
                    try:
                        p2.play_sound(p2.location, "random.pop", 0.5, 1.6)
                    except Exception:
                        pass
                    return self.channel(p2, cid)
                err = str(d.get("error") or "")
                if d.get("linked") is False or "link your account" in err.lower() or "didn't answer" in err:
                    return self.failed(p2, d)   # its own page
                ui.say(p2, "bad", err or "That wasn't sent.")
                self.write(p2, cid, name, text)   # 2.192: the message is still there to fix, not lost
            self.ask(p, "POST", f"/api/phone/community/{int(cid)}/send", {"text": text}, done)
        player.send_form(ModalForm(title=ui.app_title("community", f"#{name}", "social"), controls=[TextInput("Message", "Write something...", draft)],
                                   submit_button="Send", on_submit=submit, on_close=lambda p: self.channel(p, cid)))

    @staticmethod
    def first(data):
        import json
        try:
            vals = json.loads(data) if isinstance(data, str) else data
            return vals[0] if vals else ""
        except Exception:
            return ""

    @staticmethod
    def values(data):
        import json
        try:
            return json.loads(data) if isinstance(data, str) else list(data or [])
        except Exception:
            return []

    # ---------- Delivery ----------
    def delivery(self, player):
        regs = getattr(self.plugin, "registers", None)
        if regs is None:
            return ui.say(player, "bad", "Delivery isn't available right now.")
        regs.expire()
        shops = {}
        for k, r in regs.regs.items():
            if r.get("delivery") and r.get("company") and regs.products(r):
                shops.setdefault(str(r["company"]), r.get("company_name") or f"{r.get('owner_name', 'A player')}'s shop")
        carry, mine = regs.courier_orders(player.xuid), regs.customer_orders(player.xuid)
        form = ActionForm(title=ui.app_title("delivery", "Delivery", "shop"), content=ui.page([ui.intro(
            "Order from a shop and a Delivery worker brings it to you, wherever you are." if shops else
            "No shops deliver right now. Shops turn on delivery at their Cash Register."), ui.kv("Your balance", self.eco.balance_text(player))]))
        if carry or mine:
            bits = ([f"{len(carry)} to hand over"] if carry else []) + ([f"{len(mine)} on the way to you"] if mine else [])
            form.add_button(ui.button("My orders", " · ".join(bits)), icon=ICON["delivery"], on_click=lambda p: regs.my_orders(p, back=self.delivery))
        for cid, name in sorted(shops.items(), key=lambda t: t[1].lower())[:40]:
            n = len(regs.delivery_goods(cid))
            form.add_button(ui.button(name, f"{n} thing{'s' if n != 1 else ''} to order"), icon="textures/ui/gsmp_mi_store",
                            on_click=lambda p, cid=cid: regs.order_menu(p, cid, back=self.delivery))
        ui.back(form, self.home, "Home")
        player.send_form(form)

    # ---------- Notes ----------
    def note_rows(self, xuid):
        return self.db.execute("SELECT id, title, body, updated FROM phone_notes WHERE xuid = ? ORDER BY updated DESC LIMIT ?",
                               (str(xuid), MAX_NOTES)).fetchall()

    def notes(self, player):
        rows = self.note_rows(player.xuid)
        form = ActionForm(title=ui.app_title("notes", "Notes", "info"), content=ui.intro(
            f"{len(rows)} note{'s' if len(rows) != 1 else ''}. Only you can see them." if rows else "No notes yet. Only you can see your notes."))
        if len(rows) < MAX_NOTES:
            form.add_button(ui.button("New note", "Write something down"), icon="textures/ui/gsmp_mi_add", on_click=lambda p: self.edit_note(p, None))
        for nid, title, body, updated in rows:
            form.add_button(ui.button(title or "Note", f"{when(updated)} · {ui.clip((body or '').replace(chr(10), ' '), 30)}"), icon=ICON["notes"],
                            on_click=lambda p, nid=nid: self.note(p, nid))
        ui.back(form, self.home, "Home")
        player.send_form(form)

    def get_note(self, xuid, nid):
        return self.db.execute("SELECT id, title, body, updated FROM phone_notes WHERE id = ? AND xuid = ?", (int(nid), str(xuid))).fetchone()

    def note(self, player, nid):
        n = self.get_note(player.xuid, nid)
        if not n:
            return self.notes(player)
        form = ActionForm(title=ui.app_title("notes", n[1] or "Note", "info"), content=ui.page([f"§f{n[2] or ''}", f"§8Edited {when(n[3])}"]))
        form.add_button(ui.button("Edit", "Change the title or the note"), icon="textures/ui/gsmp_mi_edit", on_click=lambda p: self.edit_note(p, nid))
        form.add_button(ui.button("Delete", "Throw this note away"), icon="textures/ui/gsmp_mi_trash", on_click=lambda p: self.delete_note(p, nid))
        ui.back(form, self.notes, "Notes")
        player.send_form(form)

    def edit_note(self, player, nid):
        n = self.get_note(player.xuid, nid) if nid else None

        def submit(p, data):
            vals = self.values(data)
            title = clean(vals[0] if vals else "", 40)
            body = str(vals[1] if len(vals) > 1 else "").replace("§", "").replace("\\n", "\n").strip()[:NOTE_MAX]
            if not body and not title:
                return self.notes(p)
            title = title or ui.clip(body.split("\n")[0], 30)
            now = time.time()
            if n:
                self.db.execute("UPDATE phone_notes SET title = ?, body = ?, updated = ? WHERE id = ? AND xuid = ?", (title, body, now, n[0], str(p.xuid)))
                new_id = n[0]
            else:
                count = self.db.execute("SELECT count(*) FROM phone_notes WHERE xuid = ?", (str(p.xuid),)).fetchone()[0]
                if count >= MAX_NOTES:
                    return ui.say(p, "warn", f"You have {MAX_NOTES} notes. Delete one first.")
                new_id = self.db.execute("INSERT INTO phone_notes (xuid, title, body, updated) VALUES (?, ?, ?, ?)",
                                         (str(p.xuid), title, body, now)).lastrowid
            self.db.commit()
            ui.say(p, "good", "Note saved.")
            self.note(p, new_id)
        player.send_form(ModalForm(title=ui.app_title("notes", "Edit note" if n else "New note", "info"), controls=[
            TextInput("Title", "e.g. Shopping list", (n[1] or "") if n else ""),
            TextInput(f"Note (up to {NOTE_MAX} letters; \\n starts a new line)", "Write here...", (n[2] or "").replace("\n", "\\n") if n else "")],
            submit_button="Save", on_submit=submit, on_close=lambda p: self.note(p, nid) if n else self.notes(p)))

    def delete_note(self, player, nid):
        form = ActionForm(title=ui.app_title("notes", "Delete this note?", "info"), content=ui.intro("It can't be brought back.", divider=False))

        def go(p):
            self.db.execute("DELETE FROM phone_notes WHERE id = ? AND xuid = ?", (int(nid), str(p.xuid)))
            self.db.commit()
            ui.say(p, "info", "Note deleted.")
            self.notes(p)
        form.add_button(ui.button("Delete", "For good"), icon="textures/ui/gsmp_mi_trash", on_click=go)
        ui.back(form, lambda p: self.note(p, nid), "Keep it")
        player.send_form(form)

    # ---------- Camera ----------
    def photo_count(self, xuid):
        return self.db.execute("SELECT count(*) FROM phone_photos WHERE xuid = ? AND deleted = 0", (str(xuid),)).fetchone()[0]

    def camera_app(self, player):
        n = self.photo_count(player.xuid)
        busy = str(player.unique_id) in self.shots
        form = ActionForm(title=ui.app_title("camera", "Camera", "info"), content=ui.page([ui.intro(
            "Look at what you want in the photo, then tap Take a photo. Stand still for a few seconds while it's taken."),
            ui.kv("Gallery", f"{n} of {MAX_PHOTOS} photos")]))
        if not busy:
            form.add_button(ui.button("Take a photo", "Of what you're looking at"), icon=ICON["camera"], on_click=self.take)
        else:
            form.add_button(ui.button("Taking a photo...", "Hold still"), icon=ICON["camera"], on_click=self.camera_app)
        if n:
            form.add_button(ui.button("Gallery", "See, print and share your photos"), icon=ICON["photo"], on_click=self.gallery)
        ui.back(form, self.home, "Home")
        player.send_form(form)

    def place_of(self, player):
        l = player.location
        try:
            dim = DIM_NAMES.get(player.dimension.name.lower().replace(" ", ""), player.dimension.name)
        except Exception:
            dim = "Overworld"
        where = ""
        try:
            plots = getattr(self.plugin, "plots", None)
            hit = plots.at_player(player) if plots is not None else None
            if hit and hit.get("name"):
                where = f"{hit['name']}, "
        except Exception:
            where = ""
        return f"{where}{dim} {int(l.x)}, {int(l.y)}, {int(l.z)}"

    def take(self, player):
        uid = str(player.unique_id)
        if uid in self.shots:
            return ui.say(player, "info", "Your phone is still taking the last photo.")
        if self.photo_count(player.xuid) >= MAX_PHOTOS:
            return ui.say(player, "warn", f"Your Gallery is full ({MAX_PHOTOS} photos). Delete one first.")
        l = player.location
        dim = player.dimension
        try:
            tod = int(getattr(self.plugin.server.level, "time", 6000))
        except Exception:
            tod = 6000
        dname = str(getattr(dim, "name", "overworld"))
        night = "overworld" in dname.lower().replace(" ", "") and 13800 <= tod % 24000 < 22200

        def read(x, y, z, dim=dim):
            if (x >> 4, z >> 4) not in self._loaded:
                return None
            try:
                return str(dim.get_block_at(x, y, z).type)
            except Exception:
                return None
        shot = camera.Shot(read, (l.x, l.y + 1.62, l.z), l.yaw, l.pitch, sky=camera.sky_colors(dname, tod), night=night)
        self.shots[uid] = {"shot": shot, "dim": dim, "uid": player.unique_id, "xuid": str(player.xuid), "place": self.place_of(player),
                           "at": time.time()}
        try:
            player.play_sound(player.location, "random.click", 0.8, 1.6)
        except Exception:
            pass
        ui.say(player, "info", "Taking a photo... hold still.")

    _loaded = set()

    def tick(self):
        """Every tick: draw a little of each photo being taken."""
        if not self.shots:
            return
        from endstone_galaxylink.safety import alive, loaded_chunks
        per = SHOT_BUDGET / len(self.shots)
        for key, job in list(self.shots.items()):
            p = alive(self.plugin, job["uid"])
            if p is None or time.time() - job["at"] > 120:
                self.shots.pop(key, None)
                continue
            try:
                self._loaded = loaded_chunks(job["dim"], max_age=0.0)
                done = job["shot"].step(per)
            except Exception as e:
                self.plugin.logger.warning(f"Phone camera: {e}")
                self.shots.pop(key, None)
                ui.say(p, "bad", "The photo didn't work. Try again.")
                continue
            finally:
                self._loaded = set()
            if not done:
                pct = int(job["shot"].progress() * 100)
                if pct % 10 == 0:
                    try:
                        p.send_tip(f"§fTaking a photo... §b{pct}%")
                    except Exception:
                        pass
                continue
            self.shots.pop(key, None)
            pid = self.db.execute("INSERT INTO phone_photos (xuid, place, taken, data) VALUES (?, ?, ?, ?)",
                                  (job["xuid"], job["place"], time.time(), camera.pack(job["shot"].pixels))).lastrowid
            self.db.commit()
            try:
                p.play_sound(p.location, "random.orb", 0.5, 1.8)
                p.send_tip("§aPhoto saved to your Gallery")
            except Exception:
                pass
            self.photo(p, pid)

    def get_photo(self, xuid, pid):
        return self.db.execute("SELECT id, place, taken, data, map_id FROM phone_photos WHERE id = ? AND xuid = ? AND deleted = 0",
                               (int(pid), str(xuid))).fetchone()

    def gallery(self, player):
        rows = self.db.execute("SELECT id, place, taken FROM phone_photos WHERE xuid = ? AND deleted = 0 ORDER BY taken DESC LIMIT ?",
                               (str(player.xuid), MAX_PHOTOS)).fetchall()
        form = ActionForm(title=ui.app_title("camera", "Gallery", "info"), content=ui.intro(
            f"{len(rows)} of {MAX_PHOTOS} photos. Print one to hold it, frame it or give it away." if rows else "No photos yet."))
        for pid, place, taken in rows:
            form.add_button(ui.button(f"Photo {pid}", f"{when(taken)} · {place or ''}"), icon=ICON["photo"], on_click=lambda p, pid=pid: self.photo(p, pid))
        ui.back(form, self.camera_app, "Camera")
        player.send_form(form)

    def photo(self, player, pid):
        row = self.get_photo(player.xuid, pid)
        if not row:
            return self.gallery(player)
        form = ActionForm(title=ui.app_title("camera", f"Photo {pid}", "info"), content=ui.page([ui.kv("Taken", when(row[2])), ui.kv("Where", row[1] or "?"),
                                                                                   "§7Print it to see it: hold the printed photo, or put it in an item frame."]))
        if MapRenderer is not None:
            form.add_button(ui.button("Print", "A photo you can hold, frame or give away"), icon=ICON["photo"], on_click=lambda p: self.print_photo(p, pid))
        form.add_button(ui.button("Share in Community", "Post it in a channel on the website"), icon=ICON["community"],
                        on_click=lambda p: self.share(p, pid))
        form.add_button(ui.button("Delete", "Printed copies keep working"), icon="textures/ui/gsmp_mi_trash", on_click=lambda p: self.delete_photo(p, pid))
        ui.back(form, self.gallery, "Gallery")
        player.send_form(form)

    def delete_photo(self, player, pid):
        form = ActionForm(title=ui.app_title("camera", "Delete this photo?", "info"), content=ui.intro("It leaves your Gallery. Printed copies keep working.", divider=False))

        def go(p):
            self.db.execute("UPDATE phone_photos SET deleted = 1 WHERE id = ? AND xuid = ?", (int(pid), str(p.xuid)))
            self.db.execute("DELETE FROM phone_photos WHERE id = ? AND xuid = ? AND map_id IS NULL", (int(pid), str(p.xuid)))
            self.db.commit()
            ui.say(p, "info", "Photo deleted.")
            self.gallery(p)
        form.add_button(ui.button("Delete", "Take it out of the Gallery"), icon="textures/ui/gsmp_mi_trash", on_click=go)
        ui.back(form, lambda p: self.photo(p, pid), "Keep it")
        player.send_form(form)

    # printing: each printed photo has its own map, which keeps its picture after a restart (setup() draws it again)
    def attach(self, view, pid, data):
        for r in list(view.renderers):
            view.remove_renderer(r)
        rend = _PhotoRenderer(camera.unpack(data))
        view.add_renderer(rend)
        try:
            view.locked = True
            view.is_unlimited_tracking = False
        except Exception:
            pass
        self.renderers[pid] = rend

    def setup(self):
        """A few seconds after start: draw every printed photo on its map again."""
        if MapRenderer is None:
            return
        for pid, map_id, data in self.db.execute("SELECT id, map_id, data FROM phone_photos WHERE map_id IS NOT NULL").fetchall():
            try:
                v = self.plugin.server.get_map(int(map_id))
                if v is not None:
                    self.attach(v, pid, data)
            except Exception as e:
                self.plugin.logger.warning(f"Phone photo {pid}: {e}")

    def print_photo(self, player, pid):
        row = self.get_photo(player.xuid, pid)
        if not row or MapRenderer is None:
            return
        from endstone.inventory import ItemStack
        server = self.plugin.server
        try:
            view = server.get_map(int(row[4])) if row[4] is not None else None
            if view is None:
                view = server.create_map(server.level.get_dimension("Overworld"))
                self.db.execute("UPDATE phone_photos SET map_id = ? WHERE id = ?", (int(view.id), int(pid)))
                self.db.commit()
            if pid not in self.renderers:
                self.attach(view, pid, row[3])
            stack = ItemStack("minecraft:filled_map", 1)
            meta = stack.item_meta
            meta.map_view = view
            meta.display_name = f"§r§fPhoto §7by {player.name}"
            meta.lore = [f"§7{row[1] or ''}", f"§7{time.strftime('%b %d, %Y', time.localtime(row[2]))}", f"{PHOTO_MARK}{pid}"]
            stack.set_item_meta(meta)
            money.give(player, stack)
        except Exception as e:
            self.plugin.logger.warning(f"Phone print: {e}")
            return ui.say(player, "bad", "The photo couldn't be printed. Try again.")
        ui.say(player, "good", "Printed! Hold it to see it, or put it in an item frame.")

    def share(self, player, pid):
        row = self.get_photo(player.xuid, pid)
        if not row:
            return

        def pick(p, d):
            if self.failed(p, d):
                return
            chans = [c for c in (d.get("channels") or []) if c.get("canPost")]
            if not chans:
                return ui.say(p, "warn", "There's no channel you can post in.")
            default = next((i for i, c in enumerate(chans) if c.get("slug") == "chat"), 0)

            def submit(p2, data):
                vals = self.values(data)
                try:
                    c = chans[int(vals[0])]
                except (ValueError, IndexError, TypeError):
                    return
                caption = clean(vals[1] if len(vals) > 1 else "", 300)
                self.upload(p2, pid, c, caption)
            p.send_form(ModalForm(title=ui.app_title("community", "Share photo", "social"), controls=[
                Dropdown("Channel", [f"#{c['name']}" for c in chans], default),
                TextInput("Caption (optional)", "Say something about it", "")],
                submit_button="Share", on_submit=submit, on_close=lambda p2: self.photo(p2, pid)))
        self.ask(player, "GET", "/api/phone/community", None, pick, busy=True)

    def upload(self, player, pid, channel, caption):
        row = self.get_photo(player.xuid, pid)
        if not row:
            return
        ui.say(player, "info", "Sharing your photo...")
        raw = row[3]

        def work():
            try:
                png = camera.photo_png(camera.unpack(raw))
                data = {"channelId": int(channel["id"]), "caption": caption,
                        "image": {"mime": "image/png", "data": base64.b64encode(png).decode(), "width": camera.SIZE * 2, "height": camera.SIZE * 2}}
            except Exception:
                data = None

            def back():
                from endstone_galaxylink.safety import alive
                p = alive(self.plugin, player.unique_id)
                if p is None or data is None:
                    return

                def done(p2, d):
                    if not self.failed(p2, d):
                        ui.say(p2, "good", d.get("message") or "Shared!")
                self.ask(p, "POST", "/api/phone/photo", data, done)
            self.plugin.server.scheduler.run_task(self.plugin, back)
        threading.Thread(target=work, daemon=True).start()

    def on_quit(self, player):
        self.shots.pop(str(player.unique_id), None)
        self.last_use.pop(str(player.unique_id), None)
