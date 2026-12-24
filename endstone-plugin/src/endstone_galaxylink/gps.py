"""GPS: an app on the phone (and /gps) that shows the way to an address or place.

Pick a place, or type an address ("123 Galaxy Ave"), a shop, a warp or a street. While a trip is on, a line above the hotbar
shows an arrow, how far it is and what comes next ("then right onto Main St"), and a few sparks point along the way. The way
follows the streets (streets.py) when they go there, and is a straight line otherwise. It is worked out again every two
seconds from where you are, so there's nothing to get lost from. GPS never teleports anyone.
"""

import heapq
import json
import math
import time

from endstone.form import ActionForm, ModalForm, TextInput

from endstone_galaxylink import ui
from endstone_galaxylink.streets import full_name, gap, nearest_on, path_of, words_of
from endstone_galaxylink.safety import online_ids

ARRIVE = 5                 # blocks
ON_STREET = 64             # a street this close to you or the place can be part of the way
CROSSING = 24              # two signs this close are at the same corner
OFF_ROAD = 1.6             # walking off the street counts as this much longer, so the way keeps to streets when it makes sense
ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"]
ICON = {"gps": "textures/ui/gsmp_mi_map", "go": "textures/ui/gsmp_mi_target", "stop": "textures/ui/gsmp_mi_close", "search": "textures/ui/gsmp_mi_search",
        "home": "textures/ui/gsmp_mi_home", "chat": "textures/ui/gsmp_mi_chat", "shop": "textures/ui/gsmp_mi_store", "add": "textures/ui/gsmp_mi_add",
        "street": "textures/ui/gsmp_mi_move", "warp": "textures/ui/gsmp_mi_warp", "place": "textures/ui/gsmp_mi_star", "down": "textures/ui/gsmp_mi_trash"}


# ---------------------------------------------------------------- finding the way
def find_way(streets, start, goal):
    """[(street name or None, x, z)]: where to walk to, one step per street; the last one is the goal."""
    direct = math.dist(start, goal)
    pts, edges = [start, goal], {0: [(1, direct * OFF_ROAD, None)], 1: []}

    def node(p):
        pts.append(p)
        edges[len(pts) - 1] = []
        return len(pts) - 1

    def link(a, b, name, cost):
        edges[a].append((b, cost, name))
        edges[b].append((a, cost, name))
    signs = []
    for s in streets:
        path, name = path_of(s), full_name(s["name"], s["sfx"])
        on = [(i, node(p)) for i, p in enumerate(path)]
        signs += [n for _, n in on[1:-1]]
        for me in (0, 1):
            d, x, z, i = nearest_on(path, *pts[me])
            if d <= ON_STREET:
                n = node((x, z))
                on.append((i + 1e-6 + math.dist((x, z), path[i]) / max(1e-6, math.dist(path[i], path[i + 1])) * 0.99, n))
                link(me, n, None, d * OFF_ROAD)
        on.sort()
        for (_, a), (_, b) in zip(on, on[1:]):
            link(a, b, name, math.dist(pts[a], pts[b]))
    for i, a in enumerate(signs):
        for b in signs[i + 1:]:
            d = math.dist(pts[a], pts[b])
            if d <= CROSSING:
                link(a, b, None, d)
    best, came, heap = {0: 0.0}, {}, [(0.0, 0)]
    while heap:
        d, a = heapq.heappop(heap)
        if a == 1:
            break
        if d > best[a]:
            continue
        for b, cost, name in edges[a]:
            if d + cost < best.get(b, 1e18):
                best[b], came[b] = d + cost, (a, name)
                heapq.heappush(heap, (d + cost, b))
    steps, at = [], 1
    while at:
        a, name = came[at]
        steps.append((name, *pts[at]))
        at = a
    steps.reverse()
    out = []
    for name, x, z in steps:       # one step per street; crossing a corner isn't a step of its own
        if out and (out[-1][0] == name or (name is None and math.dist(out[-1][1:], (x, z)) <= CROSSING and (x, z) != tuple(goal))):
            out[-1] = (out[-1][0], x, z)
        else:
            out.append((name, x, z))
    while len(out) > 1 and math.dist(start, out[0][1:]) < (10 if out[0][0] is None else 4):   # already as good as on the street
        out.pop(0)
    return out


def bearing(a, b):
    """The yaw that looks from a to b (Minecraft: 0 south, 90 west)."""
    return math.degrees(math.atan2(-(b[0] - a[0]), b[1] - a[1]))


def turn(frm, to):
    """-180..180: how far to turn from one yaw to another (to the right is more than 0)."""
    return (to - frm + 180) % 360 - 180


def arrow(yaw, a, b):
    return ARROWS[round(turn(yaw, bearing(a, b)) / 45) % 8]


def next_text(start, way):
    """What comes after the step you're on: 'then right onto Main St'."""
    if len(way) < 2:
        return ""
    here, after = way[0], way[1]
    t = turn(bearing(start, here[1:]), bearing(here[1:], after[1:]))
    side = "right" if t > 35 else "left" if t < -35 else ""
    if after[0] is None:
        return f"then turn {side}" if side else "then straight on"
    return f"then {side} onto {after[0]}" if side else f"then along {after[0]}"


class Gps:
    def __init__(self, plugin):
        self.plugin = plugin
        self.eco = plugin.economy
        self.trips = {}          # player -> {"label", "dim", "x", "z", "y", "box", "apt", "way", "at"}
        self.recent = {}         # player -> [(label, place)] (until the server restarts)
        self.count = 0

    @property
    def streets(self):
        return self.plugin.streets

    # ---------- /gps ----------
    def command(self, player, args=None):
        if not hasattr(player, "send_form"):
            return player.send_message("Players only.")
        text = " ".join(args or []).strip()
        if text.lower() in ("stop", "off", "end", "cancel"):
            return self.stop(player)
        phone = self.plugin.phone
        if not (phone.has_phone(player) or player.is_op):
            ui.say(player, "info", "GPS is an app on the phone.")
            return phone.shop(player)
        if text:
            return self.search(player, text)
        self.home(player)

    def here(self, player):
        """'Near 120 Galaxy Ave', 'On Main St' or ''."""
        st, l, dim = self.streets, player.location, player.dimension.name
        plot = self.plugin.plots.at_player(player)
        mine = st.of_plot(plot) if plot else None
        if mine:
            aid = st.by_plot[plot["id"]]
            if not st.adr[aid].get("unlisted") or st.mine(player, aid):
                return f"At {mine}"
        near = st.near_streets(dim, l.x, l.z, 32)
        return f"On {full_name(near[0][1]['name'], near[0][1]['sfx'])}" if near else ""

    def home(self, player):
        st, uid = self.streets, str(player.unique_id)
        trip = self.trips.get(uid)
        rows = [ui.intro("Type an address or pick a place, and GPS shows the way.")]
        where = self.here(player)
        if where:
            rows.append(ui.kv("You are", where))
        if trip:
            rows.append(ui.kv("Going to", trip["label"]))
        form = ActionForm(title=ui.app_title("gps", "GPS", "home"), content=ui.page(rows))
        if trip:
            form.add_button(ui.button("Stop", f"End the trip to {trip['label']}"), icon=ICON["stop"], on_click=self.stop)
        form.add_button(ui.button("Type an address", "Or a shop, place or street"), icon=ICON["search"], on_click=self.search_form)
        s = st.shared
        if s and time.time() - s[2] < 900 and s[0] in st.adr and st.spot(s[0]):
            form.add_button(ui.button(st.text(s[0]), f"{s[1]} wrote it in chat"), icon=ICON["chat"], on_click=lambda p, i=s[0]: self.to_address(p, i))
        form.add_button(ui.button("My places", "Your plots, homes and recent trips"), icon=ICON["home"], on_click=self.my_places)
        form.add_button(ui.button("Shops and places", "Shops, landmarks, warps and spawn"), icon=ICON["shop"], on_click=self.places)
        form.add_button(ui.button("Streets", f"{len(st.streets)} street{'s' if len(st.streets) != 1 else ''} on the map"), icon=ICON["street"], on_click=self.street_list)
        form.add_button(ui.button("Add or change an address", "For where you're standing"), icon=ICON["add"], on_click=st.here_form)
        ui.back(form, self.plugin.phone.home, "Home")
        player.send_form(form)

    # ---------- picking a place ----------
    def search_form(self, player):
        def submit(p, data):
            try:
                text = str(json.loads(data)[0]).replace("§", "").strip()[:80]
            except (ValueError, IndexError, TypeError):
                text = ""
            self.search(p, text) if text else self.home(p)
        player.send_form(ModalForm(title=ui.app_title("gps", "Where to?", "home"), controls=[TextInput("Address, shop, place or street", "e.g. 123 Galaxy Ave", "")],
                                   submit_button="Find", on_submit=submit, on_close=self.home))

    def everything(self, player):
        """[(name, what it is, icon, place)] of all the places GPS may show this player."""
        st, plots, out = self.streets, self.plugin.plots, []
        for aid, a in st.adr.items():
            if a.get("plot") is None and a["key"] in st.streets and a.get("label") and (st.listed(aid) or st.mine(player, aid)):
                out.append((a["label"], st.text(aid), ICON["place"], self.address_place(aid)))
        for p in plots.plots.values():
            if p.get("status") not in (None, "ready") or not (p.get("kind") == "area" or (p.get("owner") and (p.get("shop") or p.get("public")))):
                continue
            aid = st.by_plot.get(p["id"])
            hidden = aid is not None and st.adr[aid].get("unlisted")
            address = None if hidden else st.of_plot(p)
            out.append((plots.label(p), address or ("Landmark" if p.get("kind") == "area" else "Shop" if p.get("shop") else f"{p.get('owner_name', 'A player')}'s plot"),
                        ICON["place"] if p.get("kind") == "area" else ICON["shop"], self.plot_place(p)))
        warps = getattr(self.plugin, "warps", None)
        for w in warps.all() if warps else []:
            out.append((w["name"], f"Warp by {w['ownerName']}", ICON["warp"], self.spot_place(w["name"], w["spot"])))
        spawn = self.eco.get_config("spawn")
        if spawn:
            out.append(("Spawn", "Where everyone starts", ICON["place"], self.spot_place("Spawn", spawn)))
        return out

    def search(self, player, text):
        st = self.streets
        ids = st.lookup(player, text)
        rows = [(st.text(i), st.label(i) or "Address", ICON["go"], self.address_place(i)) for i in ids if st.spot(i)]
        if not rows:
            want = " ".join(words_of(text))
            if want:
                rows = [r for r in self.everything(player) + self.own(player) if want in " ".join(words_of(r[0]))]
                rows += [(name, "Street", ICON["street"], self.street_place(s, player)) for s in st.streets.values()
                         if want in " ".join(words_of(name := full_name(s["name"], s["sfx"]))) or want in s["key"]]
                rows.sort(key=lambda r: (" ".join(words_of(r[0])) != want, len(r[0])))
        if len(rows) == 1:
            return self.go(player, rows[0][3])
        if not rows:
            form = ActionForm(title=ui.app_title("gps", "Nothing found", "home"), content=ui.intro(f"GPS doesn't know \"{ui.clip(text, 40)}\". Check the house number and the street name."))
            form.add_button(ui.button("Try again", "Type another address"), icon=ICON["search"], on_click=self.search_form)
            ui.back(form, self.home, "GPS")
            return player.send_form(form)
        self.pick(player, "Which one?", rows)

    def pick(self, player, title, rows, empty="Nothing here yet."):
        dim, l = player.dimension.name, player.location
        far = lambda r: math.dist((l.x, l.z), (r[3]["x"], r[3]["z"])) if r[3]["dim"] == dim else 1e9
        rows = sorted(rows, key=far) if title != "Which one?" else rows
        form = ActionForm(title=ui.app_title("gps", title, "home"), content=ui.intro("Closest first." if rows and title != "Which one?" else "" if rows else empty, divider=False))
        for r in rows[:40]:
            d = far(r)
            form.add_button(ui.button(r[0], f"{int(d):,} blocks · {r[1]}" if d < 1e9 else f"{r[3]['dim']} · {r[1]}"), icon=r[2], on_click=lambda p, place=r[3]: self.go(p, place))
        ui.back(form, self.home, "GPS")
        player.send_form(form)

    def own(self, player):
        st, out = self.streets, []
        for p in self.plugin.plots.plots.values():
            if p.get("owner") == str(player.xuid) or str(player.xuid) in (p.get("roommates") or {}):
                out.append((self.plugin.plots.label(p), st.of_plot(p) or f"Your {self.plugin.plots.kind_word(p)}", ICON["home"], self.plot_place(p)))
        for i, a in st.adr.items():
            if a.get("plot") is None and a.get("owner") == str(player.xuid) and a["key"] in st.streets:
                out.append((a.get("label") or st.text(i), st.text(i), ICON["home"], self.address_place(i)))
        try:
            rows = self.eco.db.execute("SELECT name, data FROM homes WHERE xuid = ? ORDER BY name", (str(player.xuid),)).fetchall()
        except Exception:
            rows = []
        for name, data in rows:
            out.append((f"Home: {name}", "Set with /sethome", ICON["home"], self.spot_place(name, json.loads(data))))
        return out

    def my_places(self, player):
        rows = self.own(player)
        seen = {(r[3]["x"], r[3]["z"]) for r in rows}
        rows += [(p["label"], "Recent trip", ICON["go"], p) for p in self.recent.get(str(player.unique_id), []) if (p["x"], p["z"]) not in seen]
        self.pick(player, "My places", rows, "No places yet. Claim a plot, or save a home with /sethome.")

    def places(self, player):
        self.pick(player, "Shops and places", self.everything(player))

    def street_list(self, player):
        rows = [(full_name(s["name"], s["sfx"]), "Street", ICON["street"], self.street_place(s, player)) for s in self.streets.streets.values()]
        self.pick(player, "Streets", rows, "No streets yet.")

    # ---------- places ----------
    def address_place(self, aid):
        at = self.streets.spot(aid) or {"dim": "?", "x": 0, "y": 0, "z": 0, "box": None}
        return {"label": self.streets.text(aid), "aid": aid, **at}

    def plot_place(self, p):
        return {"label": self.plugin.plots.label(p), "dim": p["dim"], "x": (p["x1"] + p["x2"] + 1) / 2, "y": p["bottom"] if p.get("apt") else p.get("y0", 64),
                "z": (p["z1"] + p["z2"] + 1) / 2, "box": p}

    @staticmethod
    def spot_place(label, spot):
        return {"label": label, "dim": spot["dim"], "x": spot["x"], "y": spot["y"], "z": spot["z"], "box": None}

    def street_place(self, s, player):
        l = player.location
        _, x, z, _ = nearest_on(path_of(s) if player.dimension.name == s["dim"] else s["pts"] * 2, l.x, l.z)
        return {"label": full_name(s["name"], s["sfx"]), "dim": s["dim"], "x": x, "y": None, "z": z, "box": None}

    # ---------- a trip ----------
    def to_address(self, player, aid):
        st = self.streets
        if aid not in st.adr or st.spot(aid) is None or (st.adr[aid].get("unlisted") and not st.mine(player, aid) and not player.is_op):
            return ui.say(player, "bad", "That address isn't there any more.")
        self.go(player, self.address_place(aid))

    def go(self, player, place):
        uid = str(player.unique_id)
        if place["dim"] != player.dimension.name:
            ui.say(player, "warn", f"{place['label']} is in the {place['dim']}. GPS starts when you get there.")
        elif self.arrived(player, place):
            return ui.say(player, "good", f"You're already at {place['label']}.")
        else:
            l = player.location
            ui.say(player, "good", f"Going to §f{place['label']}§a, {int(math.dist((l.x, l.z), (place['x'], place['z']))):,} blocks away. §7Type §f/gps stop§7 to end the trip.")
        self.trips[uid] = {**place, "way": None, "at": 0}
        old = [p for p in self.recent.get(uid, []) if p["label"] != place["label"]]
        self.recent[uid] = [place, *old][:6]
        self.sound(player, "random.orb", 1.4)

    def stop(self, player):
        trip = self.trips.pop(str(player.unique_id), None)
        ui.say(player, "info", f"The trip to {trip['label']} is over." if trip else "GPS isn't running. Open it on your phone, or type /gps and an address.")

    @staticmethod
    def sound(player, name, pitch):
        try:
            player.play_sound(player.location, name, 0.5, pitch)
        except Exception:
            pass

    @staticmethod
    def arrived(player, place):
        l = player.location
        return gap(place["box"], l.x, l.z) <= 2 if place.get("box") else math.dist((l.x, l.z), (place["x"], place["z"])) <= ARRIVE

    def tick(self):
        """Every half second: the line above the hotbar, for everyone on a trip."""
        if not self.trips:
            return
        self.count += 1
        if self.count % 60 == 0:
            on = online_ids(self.plugin)
            self.trips = {u: t for u, t in self.trips.items() if u in on}
        now = time.time()
        for p in self.plugin.server.online_players:
            uid = str(p.unique_id)
            t = self.trips.get(uid)
            if t is None:
                continue
            if p.dimension.name != t["dim"]:
                if self.count % 6 == 0:
                    p.send_tip(f"§7GPS: go to the {t['dim']} first")
                continue
            if self.arrived(p, t):
                del self.trips[uid]
                apt = t.get("box") and t["box"].get("apt")
                up = (t["y"] - p.location.y) if apt else 0
                ui.say(p, "good", f"You've arrived at §f{t['label']}§a." + (f" Go {'up' if up > 0 else 'down'} {abs(int(up))} blocks to its floor." if abs(up) > 3 else ""))
                if t.get("hint"):
                    ui.say(p, "info", t["hint"])
                p.send_tip("§aYou've arrived")
                self.sound(p, "random.levelup", 1.2)
                continue
            l = p.location
            me = (l.x, l.z)
            if t["way"] is None or now - t["at"] >= 2:
                t["at"] = now
                t["way"] = find_way([s for s in self.streets.streets.values() if s["dim"] == t["dim"]], me, (t["x"], t["z"]))
            way = t["way"]
            while len(way) > 1 and math.dist(me, way[0][1:]) < 4:
                way.pop(0)
            left = math.dist(me, way[0][1:]) + sum(math.dist(a[1:], b[1:]) for a, b in zip(way, way[1:]))
            more = next_text(me, way)
            if uid in getattr(getattr(self.plugin, "fire", None), "spraying", ()):
                continue      # the Fire Hose is showing its own line right now
            p.send_tip(f"§a§l{arrow(l.yaw, me, way[0][1:])}§r §f{int(math.dist(me, way[0][1:])):,} blocks"
                       + (f" §7on §f{way[0][0]}" if way[0][0] else "") + (f"§7, {more}" if more else "")
                       + f"\n§7{ui.clip(t['label'], 40)} · {int(left):,} blocks left")
            if self.count % 2 == 0:
                self.sparks(p, me, way[0][1:])

    @staticmethod
    def sparks(p, me, to):
        d = math.dist(me, to)
        for step in (3, 5, 7):
            if step < d:
                k = step / d
                try:
                    p.spawn_particle("minecraft:blue_flame_particle", me[0] + (to[0] - me[0]) * k, p.location.y + 0.4, me[1] + (to[1] - me[1]) * k)
                except Exception:
                    return

    def on_quit(self, player):
        self.trips.pop(str(player.unique_id), None)
        self.recent.pop(str(player.unique_id), None)
