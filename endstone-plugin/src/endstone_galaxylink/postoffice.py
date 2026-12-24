"""Post Office: letters and parcels between players, picked up at a Mailbox.

Mailboxes
  A Mailbox is a block (galaxysmp:mailbox, blocks pack). Staff place them in Post Offices: it has no crafting recipe
  (Creative inventory, or /give @s galaxysmp:mailbox). Any Mailbox works. Tapping one opens the Post Office.

Sending
  Letter   to any player who has joined the server before (online or not): a subject and a message.
  Parcel   up to 3 stacks from your inventory, with a short note. The items leave your inventory right away and wait
           at the Post Office until the player picks them up. Until then, the sender can take a parcel back (Sent).
  Up to SEND_PER_DAY letters and parcels a day per player. Muted players can't send letters. Words the chat filter
  blocks are scrambled. Plot tools and legendary gear can't be posted (the same rule as trades).

Receiving
  The recipient hears about it right away if they're online, when they next join if not, and on galaxymc.us
  (a notification, if their account is linked). Everything waits in their Inbox at any Mailbox:
  letters can be read (and kept as a paper note), parcels are picked up when there's room in the inventory.
"""

import json
import time

from endstone.form import ActionForm, Dropdown, ModalForm, TextInput

from endstone_galaxylink import money, ui

MAILBOX = "galaxysmp:mailbox"
PARCEL_STACKS = 3        # stacks in one parcel
SEND_PER_DAY = 20        # letters + parcels a player can send each day
SUBJECT_MAX = 40
BODY_MAX = 400
NOTE_MAX = 120
INBOX_SHOWN = 30


def clean_text(text, n):
    """One line of player text: no colour codes, no line breaks, at most n characters."""
    text = str(text or "").replace("§", "").replace("\r", " ").replace("\n", " ").strip()
    return text[:n]


def wrap(text, width=38):
    """Splits a letter into short lines for a paper note's lore."""
    words, lines, cur = str(text).split(), [], ""
    for w in words:
        if cur and len(cur) + 1 + len(w) > width:
            lines.append(cur)
            cur = w
        else:
            cur = (cur + " " + w).strip()
    if cur:
        lines.append(cur)
    return lines


def ago(t, now=None):
    m = int(((now or time.time()) - t) // 60)
    if m < 2:
        return "just now"
    if m < 60:
        return f"{m} min ago"
    if m < 1440:
        return f"{m // 60} h ago"
    return f"{m // 1440} d ago"


class PostOffice:
    def __init__(self, plugin, db=None):
        self.plugin = plugin
        self.db = db if db is not None else plugin.economy.db
        self.last_tap = {}
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS post_mail (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                to_xuid TEXT NOT NULL, to_name TEXT, from_xuid TEXT, from_name TEXT,
                kind TEXT NOT NULL,          -- letter | parcel
                subject TEXT, body TEXT,
                items TEXT,                  -- parcels: JSON list of item snapshots
                label TEXT,                  -- parcels: "3x Diamond, 16x Oak Log"
                sent REAL, read REAL,
                status TEXT NOT NULL DEFAULT 'waiting'   -- waiting (in the inbox), done (read / picked up), returned
            );
            CREATE INDEX IF NOT EXISTS post_mail_to ON post_mail (to_xuid, status);
            CREATE INDEX IF NOT EXISTS post_mail_from ON post_mail (from_xuid, sent);
        """)
        self.db.commit()

    def in_use(self):
        """Has anyone ever sent something? Then there is a Mailbox somewhere (daily quests ask)."""
        return self.db.execute("SELECT 1 FROM post_mail LIMIT 1").fetchone() is not None

    # ---------- storage (plain data, easy to test) ----------
    def find_player(self, name):
        """(xuid, name) of a player who has joined before, by gamertag (any case, a leading dot is ignored)."""
        low = str(name or "").strip().lstrip(".").lower()
        if not low:
            return None
        for p in self.plugin.server.online_players:
            if p.name.lower() == low:
                return str(p.xuid), p.name
        row = self.db.execute("SELECT xuid, name FROM balances WHERE lower(name) = ? ORDER BY updated DESC LIMIT 1", (low,)).fetchone()
        return (str(row[0]), row[1]) if row else None

    def sent_today(self, xuid, now=None):
        now = now or time.time()
        return self.db.execute("SELECT count(*) FROM post_mail WHERE from_xuid = ? AND sent > ?", (str(xuid), now - 86400)).fetchone()[0]

    def post(self, kind, from_xuid, from_name, to_xuid, to_name, subject="", body="", items=None, label=""):
        cur = self.db.execute("INSERT INTO post_mail (to_xuid, to_name, from_xuid, from_name, kind, subject, body, items, label, sent) "
                              "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                              (str(to_xuid), to_name, str(from_xuid), from_name, kind, subject, body,
                               json.dumps(items) if items is not None else None, label, time.time()))
        self.db.commit()
        return cur.lastrowid

    def inbox(self, xuid):
        rows = self.db.execute("SELECT id, kind, from_name, subject, body, label, sent, read FROM post_mail "
                               "WHERE to_xuid = ? AND status = 'waiting' ORDER BY sent DESC LIMIT ?", (str(xuid), INBOX_SHOWN)).fetchall()
        return [dict(zip(("id", "kind", "from", "subject", "body", "label", "sent", "read"), r)) for r in rows]

    def waiting(self, xuid):
        """(new letters, parcels) waiting for this player."""
        r = self.db.execute("SELECT sum(kind = 'letter' AND read IS NULL), sum(kind = 'parcel') FROM post_mail "
                            "WHERE to_xuid = ? AND status = 'waiting'", (str(xuid),)).fetchone()
        return int(r[0] or 0), int(r[1] or 0)

    def sent_list(self, xuid):
        rows = self.db.execute("SELECT id, kind, to_name, subject, label, sent, status FROM post_mail "
                               "WHERE from_xuid = ? ORDER BY sent DESC LIMIT 20", (str(xuid),)).fetchall()
        return [dict(zip(("id", "kind", "to", "subject", "label", "sent", "status"), r)) for r in rows]

    def get(self, mid):
        r = self.db.execute("SELECT id, kind, to_xuid, to_name, from_xuid, from_name, subject, body, items, label, sent, read, status "
                            "FROM post_mail WHERE id = ?", (int(mid),)).fetchone()
        if not r:
            return None
        return dict(zip(("id", "kind", "to_xuid", "to_name", "from_xuid", "from_name", "subject", "body", "items", "label", "sent",
                         "read", "status"), r))

    def mark(self, mid, status=None, read=False):
        if read:
            self.db.execute("UPDATE post_mail SET read = coalesce(read, ?) WHERE id = ?", (time.time(), int(mid)))
        if status:
            self.db.execute("UPDATE post_mail SET status = ? WHERE id = ?", (status, int(mid)))
        self.db.commit()

    # ---------- the block ----------
    def on_interact(self, event):
        """Tapping a Mailbox opens the Post Office. Runs before the plot rules (anyone may use one). True when handled."""
        from endstone.event import PlayerInteractEvent
        if event.action != PlayerInteractEvent.Action.RIGHT_CLICK_BLOCK or not getattr(event, "has_block", False):
            return False
        if str(event.block.type) != MAILBOX:
            return False
        event.is_cancelled = True
        p = event.player
        now = time.time()
        if now - self.last_tap.get(str(p.unique_id), 0) >= 0.7:
            self.last_tap[str(p.unique_id)] = now
            self.menu(p)
        return True

    def on_quit(self, player):
        self.last_tap.pop(str(player.unique_id), None)

    def on_join(self, player):
        letters, parcels = self.waiting(player.xuid)
        if letters or parcels:
            player.send_message(f"§b✉ Post Office: §f{self.count_text(letters, parcels)}§b waiting for you. "
                                "§7Pick up your mail at any Mailbox.")

    @staticmethod
    def count_text(letters, parcels):
        parts = []
        if letters:
            parts.append(f"{letters} new letter{'s' if letters != 1 else ''}")
        if parcels:
            parts.append(f"{parcels} parcel{'s' if parcels != 1 else ''}")
        return " and ".join(parts) or "nothing"

    # ---------- menus ----------
    def menu(self, player):
        letters, parcels = self.waiting(player.xuid)
        form = ActionForm(title=ui.title("Post Office", "social"),
                          content=ui.intro("Send letters and items to any player, even when they're offline. "
                                           "Your mail waits here, at every Mailbox."))
        form.add_button(ui.button("Inbox", self.count_text(letters, parcels) + (" waiting" if letters or parcels else "")),
                        icon="textures/ui/gsmp_mi_mail", on_click=self.inbox_menu)
        form.add_button(ui.button("Write a letter", "A message to any player"), icon="textures/ui/gsmp_mi_write",
                        on_click=lambda p: self.write(p))
        form.add_button(ui.button("Send a parcel", f"Up to {PARCEL_STACKS} items from your inventory"), icon="textures/ui/gsmp_mi_gift",
                        on_click=lambda p: self.parcel(p))
        form.add_button(ui.button("Sent", "What you posted, and parcels not picked up yet"), icon="textures/ui/gsmp_mi_send",
                        on_click=self.sent_menu)
        ui.close(form)
        player.send_form(form)

    def inbox_menu(self, player):
        mail = self.inbox(player.xuid)
        form = ActionForm(title=ui.title("Inbox", "social"),
                          content=ui.intro(f"{len(mail)} waiting" if mail else "No mail right now. Letters and parcels sent to you arrive here."))
        ui.back(form, self.menu)
        for m in mail:
            if m["kind"] == "parcel":
                label = ui.button(f"Parcel from {m['from']}", m["label"] or "Items")
                icon = "textures/ui/gsmp_mi_gift"
            else:
                label = ui.button(("§b● §f" if not m["read"] else "") + (m["subject"] or f"Letter from {m['from']}"),
                                  f"From {m['from']} · {ago(m['sent'])}")
                icon = "textures/ui/gsmp_mi_mail"
            form.add_button(label, icon=icon, on_click=lambda p, mid=m["id"]: self.open(p, mid))
        player.send_form(form)

    def open(self, player, mid):
        m = self.get(mid)
        if not m or m["to_xuid"] != str(player.xuid) or m["status"] != "waiting":
            return self.inbox_menu(player)
        if m["kind"] == "letter":
            self.mark(mid, read=True)
            body = ui.page([f"§7From §f{m['from_name']}§7 · {ago(m['sent'])}", f"§f{m['body']}"])
            form = ActionForm(title=ui.title(m["subject"] or "Letter", "social"), content=body)
            ui.back(form, self.inbox_menu, "Inbox")
            form.add_button(ui.button("Reply", f"Write back to {m['from_name']}"), icon="textures/ui/gsmp_mi_write",
                            on_click=lambda p: self.write(p, m["from_name"], ("Re: " + (m["subject"] or ""))[:SUBJECT_MAX]))
            form.add_button(ui.button("Keep as a paper note", "Into your inventory"), icon="textures/ui/gsmp_mi_items",
                            on_click=lambda p: self.keep(p, mid))
            form.add_button(ui.button("Delete", "Remove it from your inbox"), icon="textures/ui/gsmp_mi_trash",
                            on_click=lambda p: (self.mark(mid, "done"), self.inbox_menu(p)))
        else:
            body = ui.page([f"§7From §f{m['from_name']}§7 · {ago(m['sent'])}", ui.kv("Inside", m["label"] or "Items"),
                            f"§f{m['body']}" if m["body"] else ""])
            form = ActionForm(title=ui.title("Parcel", "social"), content=body)
            ui.back(form, self.inbox_menu, "Inbox")
            form.add_button(ui.button("Pick it up", "Into your inventory"), icon="textures/ui/gsmp_mi_gift",
                            on_click=lambda p: self.pick_up(p, mid))
        player.send_form(form)

    def keep(self, player, mid):
        m = self.get(mid)
        if not m or m["to_xuid"] != str(player.xuid):
            return
        try:
            from endstone.inventory import ItemStack
            stack = ItemStack("minecraft:paper", 1)
            meta = stack.item_meta
            meta.display_name = f"§fLetter from {m['from_name']}"
            meta.lore = ([f"§l{m['subject']}"] if m["subject"] else []) + [f"§7{l}" for l in wrap(m["body"])][:12]
            stack.set_item_meta(meta)
            money.give(player, stack)
        except Exception as e:
            self.plugin.logger.warning(f"Post Office paper note failed: {e}")
            return ui.say(player, "bad", "That didn't work. Try again.")
        self.mark(mid, "done")
        ui.say(player, "good", "The letter is in your inventory.")

    @staticmethod
    def free_slots(player):
        inv = player.inventory
        return sum(1 for i in range(36) if inv.get_item(i) is None)

    def pick_up(self, player, mid):
        m = self.get(mid)
        if not m or m["to_xuid"] != str(player.xuid) or m["status"] != "waiting" or m["kind"] != "parcel":
            return ui.say(player, "info", "That parcel isn't here any more.")
        snaps = json.loads(m["items"] or "[]")
        if self.free_slots(player) < len(snaps):
            return ui.say(player, "warn", f"Make room first: this parcel needs {len(snaps)} empty inventory slot{'s' if len(snaps) != 1 else ''}.")
        self.mark(mid, "done", read=True)   # marked before the items are given, so it can never be picked up twice
        money.give(player, [money.rebuild(s) for s in snaps])
        ui.say(player, "good", f"Picked up: {m['label']}. From {m['from_name']}.")
        sender = self.online(m["from_xuid"])
        if sender is not None:
            sender.send_message(f"§7{player.name} picked up your parcel ({m['label']}).")

    def online(self, xuid):
        return next((p for p in self.plugin.server.online_players if str(p.xuid) == str(xuid)), None)

    def sent_menu(self, player):
        rows = self.sent_list(player.xuid)
        lines = []
        form = ActionForm(title=ui.title("Sent", "social"), content="")
        ui.back(form, self.menu)
        for r in rows:
            what = f"Parcel ({r['label']})" if r["kind"] == "parcel" else (r["subject"] or "Letter")
            state = {"waiting": "waiting", "done": "delivered", "returned": "taken back"}.get(r["status"], r["status"])
            lines.append(f"§f{ui.clip(what, 34)} §7to {r['to']} · {ago(r['sent'])} · {state}")
            if r["kind"] == "parcel" and r["status"] == "waiting":
                form.add_button(ui.button(f"Take back parcel to {r['to']}", r["label"]), icon="textures/ui/gsmp_mi_back",
                                on_click=lambda p, mid=r["id"]: self.take_back(p, mid))
        form.content = "\n".join(lines) if lines else ui.intro("You haven't sent anything yet.")
        player.send_form(form)

    def take_back(self, player, mid):
        m = self.get(mid)
        if not m or m["from_xuid"] != str(player.xuid) or m["status"] != "waiting" or m["kind"] != "parcel":
            return ui.say(player, "info", "That parcel was already picked up.")
        snaps = json.loads(m["items"] or "[]")
        if self.free_slots(player) < len(snaps):
            return ui.say(player, "warn", f"Make room first: you need {len(snaps)} empty inventory slot{'s' if len(snaps) != 1 else ''}.")
        self.mark(mid, "returned")
        money.give(player, [money.rebuild(s) for s in snaps])
        ui.say(player, "good", f"Parcel taken back: {m['label']}.")

    # ---------- sending ----------
    def can_send(self, player):
        mod = getattr(self.plugin, "moderation", None)
        if mod is not None:
            try:
                if mod.muted(player):
                    ui.say(player, "bad", "You're muted, so you can't send mail right now.")
                    return False
            except Exception:
                pass
        if not player.is_op and self.sent_today(player.xuid) >= SEND_PER_DAY:
            ui.say(player, "warn", f"You've sent {SEND_PER_DAY} letters and parcels today. Try again tomorrow.")
            return False
        return True

    def filtered(self, player, text):
        cf = getattr(self.plugin, "chatfilter", None)
        if cf is None or player.is_op:
            return text
        try:
            return cf.clean(text)
        except Exception:
            return text

    def recipient(self, player, name):
        found = self.find_player(name)
        if found is None:
            ui.say(player, "bad", f"Nobody called \"{name}\" has joined GalaxySMP yet. Check the spelling.")
            return None
        if found[0] == str(player.xuid):
            ui.say(player, "warn", "You can't send mail to yourself.")
            return None
        return found

    def write(self, player, to="", subject=""):
        if not self.can_send(player):
            return

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            name, subj, body = clean_text(v[0], 32), clean_text(v[1], SUBJECT_MAX), clean_text(v[2], BODY_MAX)
            if not name or not body:
                return ui.say(p, "warn", "A letter needs a player and a message.")
            if not self.can_send(p):
                return
            found = self.recipient(p, name)
            if found is None:
                return
            self.deliver(p, "letter", found, self.filtered(p, subj), self.filtered(p, body))
        player.send_form(ModalForm(title=ui.title("Write a letter", "social"), controls=[
            TextInput("To (their gamertag)", "e.g. Steve", to),
            TextInput("Subject", "Hello!", subject),
            TextInput(f"Message (up to {BODY_MAX} characters)", "Write your letter here", ""),
        ], submit_button="Send", on_submit=submit, on_close=lambda p: self.menu(p)))

    def postable(self, stack):
        trades = getattr(self.plugin, "trades", None)
        if stack is None or not stack.amount:
            return False
        return trades.tradable(stack) if trades is not None else True

    def parcel(self, player, to=""):
        if not self.can_send(player):
            return
        for name in ("bedwars", "pvp"):
            mg = getattr(self.plugin, name, None)
            try:
                if mg is not None and mg.playing(player):
                    return ui.say(player, "warn", "You can't post items during a game.")
            except Exception:
                pass
        bc = getattr(self.plugin, "buildcontest", None)
        if bc is not None and bc.building(player):
            return ui.say(player, "warn", "You can't post items during a Build Contest.")
        inv = player.inventory
        slots = [(i, inv.get_item(i)) for i in range(min(inv.size, 36))]
        slots = [(i, s) for i, s in slots if self.postable(s)]
        if not slots:
            return ui.say(player, "warn", "You have nothing in your inventory that can be posted.")
        names = ["Nothing"] + [f"{s.amount}x {money.item_label(s)}" for _, s in slots]
        expect = {i: (money.item_id(s), s.amount) for i, s in slots}

        def submit(p, data):
            try:
                v = json.loads(data)
            except ValueError:
                return
            name, note = clean_text(v[0], 32), clean_text(v[-1], NOTE_MAX)
            picks = []
            for k in v[1:1 + PARCEL_STACKS]:
                k = int(k or 0)
                if k > 0 and slots[k - 1][0] not in picks:
                    picks.append(slots[k - 1][0])
            if not name or not picks:
                return ui.say(p, "warn", "A parcel needs a player and at least one item.")
            if not self.can_send(p):
                return
            found = self.recipient(p, name)
            if found is None:
                return
            inv2 = p.inventory
            snaps, labels = [], []
            for slot in picks:   # check everything first: nothing is taken unless every item is still where it was
                s = inv2.get_item(slot)
                if not self.postable(s) or (money.item_id(s), s.amount) != expect[slot]:
                    return ui.say(p, "warn", "Your inventory changed. Open the parcel again.")
            for slot in picks:
                s = inv2.get_item(slot)
                snaps.append(money.snapshot(s))
                labels.append(f"{s.amount}x {money.item_label(s)}")
                inv2.set_item(slot, None)
            self.deliver(p, "parcel", found, "", self.filtered(p, note), snaps, ", ".join(labels))
        controls = [TextInput("To (their gamertag)", "e.g. Steve", to)]
        controls += [Dropdown(f"Item {n}", names, 0) for n in range(1, PARCEL_STACKS + 1)]
        controls.append(TextInput(f"Note (optional, up to {NOTE_MAX} characters)", "Happy birthday!", ""))
        player.send_form(ModalForm(title=ui.title("Send a parcel", "social"), controls=controls, submit_button="Send",
                                   on_submit=submit, on_close=lambda p: self.menu(p)))

    def deliver(self, sender, kind, to, subject, body, snaps=None, label=""):
        to_xuid, to_name = to
        self.post(kind, sender.xuid, sender.name, to_xuid, to_name, subject, body, snaps, label)
        prog = getattr(self.plugin, "progress", None)
        if prog is not None:
            prog.did(sender, "mail")
        what = "letter" if kind == "letter" else f"parcel ({label})"
        ui.say(sender, "good", f"Your {what} is on its way to {to_name}. It waits at the Post Office until they pick it up.")
        target = self.online(to_xuid)
        if target is not None:
            target.send_message(f"§b✉ {'A parcel' if kind == 'parcel' else 'A letter'} from §f{sender.name}§b arrived. "
                                "§7Pick it up at any Mailbox.")
        self.notify_website(to_xuid, sender.name, kind)

    def notify_website(self, xuid, from_name, kind):
        import threading

        def run():
            try:
                self.plugin._request("/api/plugin/post-notify", {"xuid": str(xuid), "from": from_name, "kind": kind})
            except Exception:
                pass
        threading.Thread(target=run, daemon=True).start()
