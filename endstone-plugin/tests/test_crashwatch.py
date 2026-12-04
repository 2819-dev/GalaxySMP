import json, sys, tempfile, time, types
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
from endstone_galaxylink import crashwatch as C

class Srv:
    online_players = []
    def __getattr__(self, n): return None
class Log:
    def __getattr__(self, n): return lambda *a, **k: None
class P:
    data_folder = tempfile.mkdtemp()
    server = Srv(); logger = Log()
p = P()
cw = C.CrashWatch(p)
def note(): return json.loads(cw.file.read_text())["doing"]
cw.beat(force=True)
assert note() == "starting up"
cw.mark("drawing the website map"); assert note() == "drawing the website map", note()
cw.mark("idle"); assert note() == "idle", note()          # finished task is not blamed
# per-tick task: start, idle, start, idle ... the note must show the task while it is running
cw.mark("a plot job"); assert note() == "a plot job"
cw.mark("idle")      # within 1 s of the previous idle write -> skipped, note still says the task
cw.mark("a plot job"); assert note() == "a plot job"
time.sleep(1.05)
cw.mark("idle"); assert note() == "idle", note()
cw.mark("a plot job"); assert note() == "a plot job", note()   # task restarts after an idle note
# a periodic heartbeat that wrote "idle" must not make the next start get skipped
cw.mark("idle"); cw.beat(force=True); cw.mark("a plot job"); assert note() == "a plot job", note()
print("crashwatch note ok")
