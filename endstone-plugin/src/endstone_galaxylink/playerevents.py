"""Player events in game: /events (concerts, parties, shows and meetups that players host, with tickets paid by card).

Events are made on galaxymc.us (Community > #Events > Player events); the website keeps the tickets and the money
(src/routes/playerevents.js). In game:
  /events               upcoming events: tap one to see it and get a ticket (paid with your main card)
  Go to the venue       ticket holders (and the host) teleport there from 15 minutes before the start until the end
  Host tools            the host sets the venue to where they stand, and checks guests in at the door
"""

import time

from endstone.form import ActionForm

from endstone_galaxylink import ui
from endstone_galaxylink.webcall import call, error_of, where

ICON = "textures/ui/gsmp_mi_music"
ICON_TICKET = "textures/ui/gsmp_mi_tag"
ICON_GO = "textures/ui/gsmp_mi_warp"
ICON_HOST = "textures/ui/gsmp_mi_settings"
ICON_PEOPLE = "textures/ui/gsmp_mi_users"
ICON_CHECK = "textures/ui/gsmp_mi_check"


def when_text(start, end, now=None):
    """'Live now, until 9:30 PM ET' / 'Starts in 2h 5m' / 'Starts in 3 days'."""
    now = time.time() if now is None else now
    if start <= now < end:
        return f"Live now · ends in {ui.countdown(end - now)}"
    left = start - now
    if left >= 2 * 86400:
        return f"Starts in {int(left // 86400)} days"
    return f"Starts in {ui.countdown(left)}"


def event_text(e, now=None):
    """The page for one event."""
    price = ui.money(e.get("price") or 0) if e.get("price") else "Free"
    seats = f"{e.get('sold', 0)}/{e['capacity']}" if e.get("capacity") else str(e.get("sold", 0))
    lines = [ui.intro(f"{e.get('kind') or 'Event'} by {e.get('host')}"),
             f"§l§f{e.get('title')}§r",
             ui.kv("When", when_text(e.get("start") or 0, e.get("end") or 0, now)),
             ui.kv("Where", e.get("place") or "Ask the host"),
             ui.kv("Ticket", price),
             ui.kv("Tickets taken", seats)]
    t = e.get("ticket")
    if t:
        lines.append(f"§aYou have a ticket: §f{t.get('code')}§a{' · checked in' if t.get('checkedIn') else ''}")
    if e.get("about"):
        lines.append("§7" + str(e["about"]).replace("§", "")[:600])
    return ui.page(lines)


class PlayerEvents:
    def __init__(self, plugin):
        self.plugin = plugin

    def _call(self, player, body, then):
        call(self.plugin, player, "/api/plugin/events", {"xuid": str(player.xuid), "name": player.name, **body}, then)

    def command(self, sender, args=None):
        if hasattr(sender, "send_form"):
            self.open(sender)

    def open(self, player):
        def show(p, status, data):
            if status != 200 or not data.get("ok"):
                return ui.say(p, "bad", error_of(status, data, "Events couldn't be fetched right now. Try again soon."))
            self.list_page(p, data)
        self._call(player, {"action": "list"}, show)

    def list_page(self, player, data):
        events = data.get("events") or []
        now = time.time()
        intro = "Concerts, parties and shows hosted by players. Tickets are paid with your card." if events else \
            "Nothing planned right now. Host your own on galaxymc.us (Community > Events > Player events)."
        form = ActionForm(title=ui.title("Events", "play"), content=ui.intro(intro))
        for e in events[:30]:
            tag = "§aLIVE  " if e.get("live") else ""
            mark = " · §ayour ticket" if e.get("ticket") else " · §byou host" if e.get("mine") else ""
            price = ui.money(e["price"]) if e.get("price") else "Free"
            form.add_button(ui.button(f"{tag}§r§l{ui.clip(e.get('title'), 30)}", f"{when_text(e.get('start') or 0, e.get('end') or 0, now)} · {price}{mark}"),
                            icon=ICON, on_click=lambda p, e=e: self.event_page(p, e, data))
        ui.close(form)
        player.send_form(form)

    def event_page(self, player, e, data):
        form = ActionForm(title=ui.title(ui.clip(e.get("title") or "Event", 30), "play"), content=event_text(e))
        if e.get("spot"):
            form.add_button(ui.button("Go to the venue", e.get("place") or "Teleport there"), icon=ICON_GO, on_click=lambda p: self.go(p, e))
        if not e.get("ticket") and not e.get("mine") and not e.get("soldOut"):
            price = e.get("price") or 0
            form.add_button(ui.button(f"Get a ticket · {ui.money(price)}" if price else "Get a free ticket",
                                      "Paid with your main card" if price else "You're on the guest list"),
                            icon=ICON_TICKET, on_click=lambda p: self.buy(p, e, data))
        if e.get("mine"):
            form.add_button(ui.button("Set venue here", "Ticket holders teleport to where you stand"), icon=ICON_HOST, on_click=lambda p: self.set_spot(p, e))
            form.add_button(ui.button("Guests", "Check people in at the door"), icon=ICON_PEOPLE, on_click=lambda p: self.guests(p, e))
        ui.back(form, lambda p: self.list_page(p, data))
        player.send_form(form)

    def buy(self, player, e, data):
        if (e.get("price") or 0) and not data.get("hasCard"):
            return ui.say(player, "warn", "Tickets are paid by card, and you don't have one yet. Get one with /bank (Cards).")

        def done(p, status, d):
            if status == 200 and d.get("ok"):
                ui.say(p, "good", d.get("message") or "You have a ticket!")
                self.open(p)
            else:
                ui.say(p, "bad", error_of(status, d))
        self._call(player, {"action": "buy", "eventId": e.get("id")}, done)

    def go(self, player, e):
        spot = dict(e.get("spot") or {})
        if not spot:
            return
        end = e.get("end") or 0
        if time.time() >= end:
            return ui.say(player, "warn", "That event is over.")
        tp = getattr(self.plugin, "teleports", None)
        if tp is None:
            return
        spot.setdefault("dim", "Overworld")
        tp.go(player, lambda: spot, e.get("title") or "the event")

    def set_spot(self, player, e):
        def done(p, status, d):
            ui.say(p, "good" if status == 200 and d.get("ok") else "bad", d.get("message") if status == 200 else error_of(status, d))
        self._call(player, {"action": "spot", "eventId": e.get("id"), "spot": where(player), "op": bool(player.is_op)}, done)

    def guests(self, player, e):
        def show(p, status, d):
            if status != 200 or not d.get("ok"):
                return ui.say(p, "bad", error_of(status, d))
            rows = d.get("guests") or []
            online = {str(x.xuid) for x in self.plugin.server.online_players}
            inside = sum(1 for g in rows if g.get("checkedIn"))
            form = ActionForm(title=ui.title("Guests", "play"),
                              content=ui.intro(f"{len(rows)} ticket{'s' if len(rows) != 1 else ''} · {inside} checked in. Tap someone who's here to check them in."))
            for g in sorted(rows, key=lambda g: (g.get("checkedIn"), str(g.get("xuid")) not in online, g.get("name") or ""))[:60]:
                here = str(g.get("xuid")) in online
                sub = "Checked in" if g.get("checkedIn") else ("Online now · tap to check in" if here else "Not online")
                form.add_button(ui.button(g.get("name") or "Guest", sub, "§a" if g.get("checkedIn") else ""), icon=ICON_CHECK,
                                on_click=(lambda pp, g=g: self.check_in(pp, e, g)) if not g.get("checkedIn") else (lambda pp: self.guests(pp, e)))
            ui.back(form, lambda pp: self.open(pp))
            p.send_form(form)
        self._call(player, {"action": "guests", "eventId": e.get("id"), "op": bool(player.is_op)}, show)

    def check_in(self, player, e, g):
        def done(p, status, d):
            ui.say(p, "good" if status == 200 and d.get("ok") else "bad", d.get("message") if status == 200 else error_of(status, d))
            self.guests(p, e)
        self._call(player, {"action": "checkin", "eventId": e.get("id"), "guest": g.get("xuid"), "op": bool(player.is_op)}, done)
