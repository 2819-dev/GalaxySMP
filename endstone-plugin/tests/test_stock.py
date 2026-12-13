"""Stock market payments (website asks the server to take money). Run from endstone-plugin/:  PYTHONPATH=src python3 tests/test_stock.py"""
import sys
import tempfile
import types
from pathlib import Path

from endstone_galaxylink.economy import Economy

fails = 0
def ok(c, label):
    global fails
    fails += 0 if c else 1
    print(("PASS " if c else "FAIL ") + label)

sent = []
voice = types.SimpleNamespace(send_json=lambda m: sent.append(m))
told = []
player = types.SimpleNamespace(xuid="123", name="Ann", is_op=False, send_message=lambda t: told.append(t))
plugin = types.SimpleNamespace(
    data_folder=Path(tempfile.mkdtemp()), _voice=voice, logger=types.SimpleNamespace(info=lambda *a: None, warning=lambda *a: None),
    server=types.SimpleNamespace(online_players=[player]))
eco = Economy(plugin)
eco.set("123", "Ann", 50_000)

def ask(**kw):
    sent.clear()
    eco.stock_from_website({"type": "stock", "op": "debit", "req": "r1", **kw})
    return sent[-1]

a = ask(xuid="123", cents=20_000, note="Bought 5 GLXY")
ok(a["ok"] and a["req"] == "r1" and eco.get("123") == 30_000, "takes the money and answers yes")
ok(any("Stock market" in t for t in told), "tells the player")
a = ask(xuid="123", cents=40_000)
ok(not a["ok"] and eco.get("123") == 30_000 and "enough money" in a["message"], "refuses when they can't afford it and takes nothing")
for bad in (dict(xuid="123", cents=0), dict(xuid="123", cents=-5), dict(xuid="abc", cents=100), dict(xuid="", cents=100)):
    ok(not ask(**bad)["ok"], f"rejects {bad}")
sent.clear()
eco.stock_from_website({"type": "stock", "op": "credit", "req": "r2", "xuid": "123", "cents": 100})
ok(not sent[-1]["ok"] and eco.get("123") == 30_000, "only 'debit' is allowed (payouts use the rewards queue)")
a = ask(xuid="999", cents=100)
ok(not a["ok"], "an unknown player has nothing to take")
print(f"\n{fails} failed")
sys.exit(1 if fails else 0)
