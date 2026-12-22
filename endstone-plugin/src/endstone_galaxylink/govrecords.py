"""Government records: what the Government app shows about a player's licenses, cars and fines.

The game keeps these records (cars.py, school.py, police.py). Once a minute this sends the ones that changed to the website
(POST /api/plugin/gov/records) and gets back what DMV staff decided there: suspend, restore or revoke a driver's license.
Only in-game details are sent: license numbers, plates, fines. Never where a player is.
"""
import hashlib
import json
import threading
import time

EVERY = 60          # seconds between two calls
BATCH = 100         # players in one call
FINES = 10          # open fines listed for one player


class Clerk:
    """Stands in for a command sender when the website changes a license."""

    def __init__(self, name):
        self.name, self.said = name, ""

    def send_message(self, text):
        self.said = str(text)


class Records:
    def __init__(self, plugin):
        self.plugin = plugin
        self.sent = {}       # xuid -> fingerprint of what the website has (empty after a restart: everything is sent again)
        self.done = []       # ids of decisions carried out, told to the website in the next call
        self.busy = False
        self.last = 0.0

    # ---------- what the game knows ----------
    def people(self):
        p = self.plugin
        out = set(p.cars.licenses) | {c["xuid"] for c in p.cars.cars.values()} | {x for x, _ in p.school.rows}
        db = p.police.store.db
        out |= {r[0] for r in db.execute("SELECT DISTINCT xuid FROM police_fines UNION SELECT DISTINCT xuid FROM police_jail").fetchall()}
        return {str(x) for x in out if str(x).isdigit()} | set(self.sent)

    def snapshot(self, xuid, wanted):
        from endstone_galaxylink.cars import COLORS, car_name
        p = self.plugin
        lic = p.cars.license(xuid)
        cars = []
        for cid in p.cars.mine(xuid):
            c = p.cars.cars[cid]
            plan, pol = p.cars.policy(c)
            cars.append({"id": cid, "name": car_name(c), "color": COLORS[c["color"]] if 0 <= c["color"] < len(COLORS) else "", "plate": c["plate"],
                         "bought": int(c.get("bought") or 0), "broken": bool(c.get("broken")), "atDmv": bool(c.get("at_dmv")),
                         "insurance": {"plan": plan["name"], "until": int(pol.get("paid_until") or 0)} if plan else None})
        store = p.police.store
        rec = store.record(xuid)
        fines = [{"id": f["id"], "cents": f["cents"], "reason": f.get("reason") or "", "due": int(f.get("due") or 0), "status": f["status"]} for f in store.open_fines(xuid)[:FINES]]
        return {"license": {"number": lic["number"], "status": lic.get("status") or "valid", "issued": int(lic.get("issued") or 0)} if lic else None,
                "cars": cars, "school": p.school.license_names(xuid), "fines": fines,
                "police": {"owed": rec["owed"], "fines": rec["fines"], "arrests": rec["arrests"], "wanted": xuid in wanted}}

    def changed(self):
        """[(xuid, fingerprint, record)] of up to BATCH players whose record isn't what the website has."""
        wanted, out = self.plugin.police.store.wanted(), []
        for xuid in sorted(self.people()):
            data = self.snapshot(xuid, wanted)
            mark = hashlib.md5(json.dumps(data, sort_keys=True).encode()).hexdigest()
            if self.sent.get(xuid) != mark:
                out.append((xuid, mark, data))
                if len(out) >= BATCH:
                    break
        return out

    # ---------- the website ----------
    def tick(self):
        if self.busy or time.time() - self.last < EVERY:
            return
        self.busy, self.last = True, time.time()
        try:
            rows, done = self.changed(), list(self.done)
        except Exception:
            self.busy = False
            raise

        def work():
            try:
                status, answer = self.plugin._request("/api/plugin/gov/records", {"players": [{"xuid": x, "data": d} for x, _, d in rows], "done": done})
            except Exception:
                status, answer = 0, {}
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self.back(status, answer, rows, done))
        threading.Thread(target=work, daemon=True).start()

    def back(self, status, answer, rows, done):
        self.busy = False
        if status != 200:
            return
        self.sent.update({x: mark for x, mark, _ in rows})
        self.done = [i for i in self.done if i not in done]
        if len(rows) >= BATCH:
            self.last = 0.0      # more to send: go again at the next tick
        for a in answer.get("actions") or []:
            if a.get("id") in self.done:
                continue
            self.carry_out(a)
            self.done.append(a.get("id"))
            self.last = 0.0

    def carry_out(self, a):
        cars, action = self.plugin.cars, a.get("action")
        lic = cars.license(str(a.get("xuid") or ""))
        if lic is None or action not in ("suspend", "restore", "revoke"):
            return
        cars.set_license(Clerk(str(a.get("by") or "The DMV")), lic["name"], action)
