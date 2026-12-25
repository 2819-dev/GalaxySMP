#!/usr/bin/env python3
"""GalaxySMP console helper.

Runs on the game server's machine as its own service (galaxysmp-console), separate from the game, so the console page
(galaxymc.us/console) keeps working while the game server is stopped or has crashed. It opens an outgoing connection to
the website: no port is opened here.

It is NOT a remote shell. The website can only ask for the actions in ACTIONS below, and every value is checked here
again. The only free text is a Minecraft server command, which is written to the game's console as one line.
"""
import asyncio, collections, hashlib, json, os, re, secrets, shlex, shutil, stat, subprocess, sys, tempfile, time, urllib.error, urllib.request, zipfile
from pathlib import Path

VERSION = 4
SITE = os.environ.get("GSMP_SITE", "https://galaxymc.us")
BASE = Path(os.environ.get("GSMP_BASE", "/srv/galaxysmp"))
SERVER = BASE / "server"
CONFIG = Path(os.environ.get("GSMP_CONSOLE_CONFIG", "/etc/galaxysmp-console.json"))
WORK = Path(os.environ.get("GSMP_CONSOLE_WORK", "/var/lib/galaxysmp-console"))
SVC_USER = "galaxysmp"
GAME, XBOX = "galaxysmp", "galaxysmp-xbox"
UA = f"GalaxySMP-Console/{VERSION}"
MAX_FILE = 95 * 1024 * 1024
PART, FILE_MAX = 32 * 1024 * 1024, 2 * 1024 ** 3
FILES_UNIT = Path(os.environ.get("GSMP_UNITS", "/etc/systemd/system")) / "galaxysmp-files.service"

# Caddy is only removed when it serves nothing but files.galaxymc.us. SSH and the Minecraft ports aren't touched.
OLD_FILES = """
systemctl disable --now galaxysmp-files 2>/dev/null
rm -f /etc/systemd/system/galaxysmp-files.service /srv/galaxysmp/filebrowser.db /root/galaxysmp-files-password.txt
rm -f "$(command -v filebrowser || echo /usr/local/bin/filebrowser)"
systemctl daemon-reload
echo "The old Files program is removed."
if [ -f /etc/caddy/Caddyfile ] && [ "$(grep -cE '^[^[:space:]#}].*[{]' /etc/caddy/Caddyfile)" = 1 ] && grep -q '^files.galaxymc.us [{]' /etc/caddy/Caddyfile; then
  systemctl disable --now caddy 2>/dev/null
  DEBIAN_FRONTEND=noninteractive apt-get -y -q purge caddy >/dev/null 2>&1 </dev/null
  rm -f /etc/apt/sources.list.d/caddy-stable.list /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  ufw delete allow 80/tcp >/dev/null 2>&1; ufw delete allow 443/tcp >/dev/null 2>&1
  echo "Its web server is removed and its ports are closed."
fi
true
"""


def old_files():
    return FILES_UNIT.exists()

ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-Z\\-_]")
CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
COPY = re.compile(r"(hourly/economy-\d{8}-\d{6}|daily/economy-\d{8})\.db")
WHEEL = re.compile(r"([A-Za-z0-9_.]+)-([A-Za-z0-9_.!+]+)(-\d[A-Za-z0-9_.]*)?-[A-Za-z0-9_.]+-[A-Za-z0-9_.]+-[A-Za-z0-9_.]+\.whl")


class Refused(Exception):
    """A request that can't be done, with a message for the page."""


def clean(text, limit=2000):
    return CONTROL.sub("", ANSI.sub("", text)).rstrip()[:limit]


def run(*args, timeout=20):
    try:
        return subprocess.run(args, capture_output=True, text=True, errors="replace", timeout=timeout).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return ""


def as_server(*args, **kw):
    """Runs a command as the game's own user, so files stay theirs (and this root process never follows their links)."""
    return subprocess.run(["runuser", "-u", SVC_USER, "--", *args], capture_output=True, text=True, timeout=60, **kw)


def dist(name):
    return re.sub(r"[-_.]+", "-", name).lower()


# ---------- the state of the machine ----------
_cpu = None


def cpu_percent():
    global _cpu
    try:
        v = [int(x) for x in Path("/proc/stat").read_text().split("\n", 1)[0].split()[1:9]]
    except (OSError, ValueError):
        return None
    now, last = (sum(v), v[3] + v[4]), _cpu
    _cpu = now
    if not last or now[0] <= last[0]:
        return None
    return round(100 * (1 - (now[1] - last[1]) / (now[0] - last[0])))


def unit(name):
    out = run("systemctl", "show", name, "-p", "LoadState,ActiveState,SubState,ActiveEnterTimestampMonotonic,MemoryCurrent")
    p = dict(line.split("=", 1) for line in out.splitlines() if "=" in line)
    since = int(p.get("ActiveEnterTimestampMonotonic") or 0) / 1e6
    active = p.get("ActiveState", "unknown")
    mem = p.get("MemoryCurrent", "")
    return {"exists": p.get("LoadState") == "loaded", "state": active, "sub": p.get("SubState", ""),
            "uptime": max(0, int(time.monotonic() - since)) if active == "active" and since else None,
            "memory": int(mem) if mem.isdigit() and active == "active" else None}


def machine():
    mem = {}
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            k, v = line.split(":", 1)
            mem[k] = int(v.split()[0]) * 1024
    except (OSError, ValueError):
        pass
    disk = shutil.disk_usage(BASE)
    return {"cpu": cpu_percent(), "memTotal": mem.get("MemTotal"), "memUsed": mem.get("MemTotal", 0) - mem.get("MemAvailable", 0),
            "diskTotal": disk.total, "diskUsed": disk.used}


def economy_copies():
    out = []
    for kind in ("hourly", "daily"):
        for f in (BASE / "db-hourly" / kind).glob("economy-*.db"):
            name = f"{kind}/{f.name}"
            if COPY.fullmatch(name):
                st = f.stat()
                out.append({"name": name, "at": int(st.st_mtime * 1000), "size": st.st_size})
    return sorted(out, key=lambda c: -c["at"])


def packs():
    """The add-on packs the world loads, with their versions."""
    out = []
    for f in (SERVER / "worlds").glob("*/*_packs/*/manifest.json"):
        try:
            h = json.loads(f.read_text("utf-8-sig"))["header"]
            out.append({"name": clean(str(h.get("name", f.parent.name)), 80), "version": ".".join(str(v) for v in h["version"]), "world": f.parents[2].name})
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return sorted(out, key=lambda p: p["name"])[:40]


def xbox_query():
    """Does Xbox Broadcast ask the game server for its player count? (It should be off: it crashed the old server.)"""
    try:
        m = re.search(r"^\s*query-server:\s*(true|false)", (BASE / "xbox" / "config.yml").read_text(), re.M)
        return m.group(1) == "true" if m else None
    except OSError:
        return None


def world_copies():
    """The nightly world copies GalaxyLink keeps on this server."""
    out = [{"name": f.name, "at": int(f.stat().st_mtime * 1000), "size": f.stat().st_size} for f in (SERVER / "backups").glob("*.zip") if not f.name.startswith("restore")]
    return sorted(out, key=lambda x: -x["at"])[:5]


def details():
    """Things that change rarely (read every 30 seconds while someone is watching)."""
    endstone = next(iter((BASE / "venv").glob("lib/python*/site-packages/endstone-*.dist-info")), None)
    return {"plugins": [{"name": f.name, "size": f.stat().st_size, "at": int(f.stat().st_mtime * 1000)} for f in sorted((SERVER / "plugins").glob("*.whl"))],
            "oldPlugins": [f.name for f in sorted((BASE / "plugins-old").glob("*.whl"), key=lambda f: -f.stat().st_mtime) if not (SERVER / "plugins" / f.name).exists()][:6],
            "copies": economy_copies(), "badCopies": len(list((BASE / "db-hourly" / "bad").glob("*.db"))),
            "worldCopies": world_copies(), "packs": packs(), "xboxQuery": xbox_query(), "oldFiles": old_files(), "endstone": endstone.name[len("endstone-"):-len(".dist-info")] if endstone else None}


# ---------- jobs: one at a time for the game server, and one for the Xbox sign-in ----------
class Job:
    def __init__(self, kind, title):
        self.id, self.kind, self.title = os.urandom(6).hex(), kind, title
        self.state, self.lines, self.note, self.link, self.code = "running", [], "", None, None
        self.cancelable, self.cancel, self.file = False, asyncio.Event(), None
        self.at = int(time.time() * 1000)

    def out(self):
        return {"id": self.id, "kind": self.kind, "title": self.title, "state": self.state, "lines": self.lines[-200:], "note": self.note,
                "link": self.link, "code": self.code, "cancelable": self.cancelable, "file": self.file, "at": self.at}


# ---------- files ----------
# Everything here runs in a separate process as the game's own user ("agent.py fs"), never as root, and only inside the
# server folder: no "..", and nothing that goes through a link.
TEXT_MAX = 400_000
TRASH_DAYS = 7
IN_USE = re.compile(r"worlds/[^/]+/(db(/.*)?|level\.dat.*)|(.*/)?[^/]+\.db(-wal|-shm|-journal)?|bedrock_server[^/]*")


def fs_path(rel, exists=True):
    rel = str(rel or "").strip("/")
    parts = rel.split("/") if rel else []
    if any(p in ("", ".", "..") or len(p.encode()) > 255 or CONTROL.search(p) for p in parts):
        raise Refused("That name can't be used.")
    root = SERVER.resolve()
    path = root.joinpath(*parts)
    here = path if exists else path.parent
    if here.resolve() != here or path.is_symlink():
        raise Refused("That's a link to somewhere else, so it can't be opened here.")
    if exists and not path.exists():
        raise Refused("That isn't there any more. Refresh the list.")
    if not exists and not path.parent.is_dir():
        raise Refused("That folder doesn't exist.")
    return path


def fs_rel(path):
    return path.relative_to(SERVER.resolve()).as_posix()


def fs_in_use(path):
    """Is this (or anything inside it) a file the running game writes to?"""
    if IN_USE.fullmatch(fs_rel(path)):
        return True
    if path.is_dir():
        for d, dirs, files in os.walk(path):
            if any(IN_USE.fullmatch(fs_rel(Path(d) / n)) for n in dirs + files):
                return True
    return False


def fs_guard(a, *paths):
    if a.get("on") and any(p != SERVER.resolve() and fs_in_use(p) for p in paths):
        raise Refused("The running server is using this, so changing it now would damage it. Stop the server first.")


def fs_read(path):
    with open(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        st = os.fstat(f.fileno())
        if not stat.S_ISREG(st.st_mode):
            raise Refused("That isn't a file.")
        if st.st_size > TEXT_MAX:
            raise Refused("That file is too big to edit here. Download it instead.")
        return f.read(TEXT_MAX + 1)


def fs_place(tmp, path):
    if path.exists():
        shutil.copymode(path, tmp)
    else:
        os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def fs_trash(path):
    """Moves something to the trash, where it can be put back for a week."""
    slot = BASE / "trash" / f"{int(time.time())}-{os.urandom(4).hex()}"
    slot.mkdir(parents=True, mode=0o700)
    (slot / "info.json").write_text(json.dumps({"path": fs_rel(path), "at": int(time.time() * 1000), "dir": path.is_dir()}))
    os.rename(path, slot / "item")


def fs_trash_list():
    out = []
    for info in (BASE / "trash").glob("*/info.json"):
        try:
            d = json.loads(info.read_text())
        except (OSError, ValueError):
            continue
        if time.time() * 1000 - d["at"] > TRASH_DAYS * 86400e3:
            shutil.rmtree(info.parent, ignore_errors=True)
        else:
            out.append({"id": info.parent.name, **d})
    return sorted(out, key=lambda d: -d["at"])


def fs_list(a):
    path = fs_path(a.get("path"))
    if not path.is_dir():
        raise Refused("That isn't a folder.")
    items = []
    for e in os.scandir(path):
        try:
            st = e.stat(follow_symlinks=False)
        except OSError:
            continue
        items.append({"name": e.name, "dir": e.is_dir(follow_symlinks=False), "link": e.is_symlink(), "size": st.st_size, "at": int(st.st_mtime * 1000)})
    items.sort(key=lambda i: (not i["dir"], i["name"].lower()))
    return {"path": fs_rel(path) if path != SERVER.resolve() else "", "items": items[:1500], "more": max(0, len(items) - 1500), "trash": fs_trash_list()[:50]}


def fs_open(a):
    path = fs_path(a.get("path"))
    data = fs_read(path)
    try:
        if b"\0" in data:
            raise ValueError
        text = data.decode("utf-8")
    except ValueError:
        raise Refused("That isn't a text file, so it can't be edited here. Download it instead.")
    return {"text": text, "hash": hashlib.sha256(data).hexdigest(), "inUse": fs_in_use(path)}


def fs_write(a):
    data = str(a.get("text") if a.get("text") is not None else "").encode()
    if len(data) > TEXT_MAX:
        raise Refused("That's too much text to save here.")
    new = a.get("new") is True
    path = fs_path(a.get("path"), exists=not new)
    if new and path.exists():
        raise Refused("There's already something with that name.")
    fs_guard(a, path)
    if not new and hashlib.sha256(fs_read(path)).hexdigest() != a.get("hash"):
        raise Refused("This file changed on the server after you opened it. Copy your changes, then open it again.")
    tmp = path.with_name(f".{os.urandom(6).hex()}.part")
    try:
        with open(tmp, "xb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        fs_place(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return {"hash": hashlib.sha256(data).hexdigest()}


def fs_mkdir(a):
    path = fs_path(a.get("path"), exists=False)
    if path.exists():
        raise Refused("There's already something with that name.")
    path.mkdir()
    return {}


def fs_move(a):
    path, to = fs_path(a.get("path")), fs_path(a.get("to"), exists=False)
    if path == SERVER.resolve():
        raise Refused("That can't be moved.")
    if to.exists():
        raise Refused("There's already something with that name.")
    if path in to.parents:
        raise Refused("A folder can't be moved into itself.")
    fs_guard(a, path, to)
    os.rename(path, to)
    return {}


def fs_delete(a):
    path = fs_path(a.get("path"))
    if path == SERVER.resolve():
        raise Refused("That can't be deleted.")
    fs_guard(a, path)
    fs_trash(path)
    return {}


def fs_restore(a):
    slot = BASE / "trash" / str(a.get("id") or "-")
    if not re.fullmatch(r"\d+-[0-9a-f]{8}", str(a.get("id"))) or not (slot / "info.json").is_file():
        raise Refused("That isn't in the trash any more.")
    rel = json.loads((slot / "info.json").read_text())["path"]
    path = fs_path(rel, exists=False)
    if path.exists():
        raise Refused(f"There's already something at {rel}. Rename or delete that first.")
    fs_guard(a, path)
    os.rename(slot / "item", path)
    shutil.rmtree(slot, ignore_errors=True)
    return {"path": rel}


def fs_put(a, stream):
    """Saves an upload that arrives on stdin. It only replaces the old file once it's complete."""
    size = int(a.get("size") or 0)
    path = fs_path(a.get("path"), exists=False)
    if path.is_dir():
        raise Refused("There's a folder with that name.")
    if path.exists() and a.get("replace") is not True:
        raise Refused("There's already a file with that name.")
    fs_guard(a, path)
    if shutil.disk_usage(path.parent).free < size + 500 * 1024 * 1024:
        raise Refused("There isn't enough free disk space for that file.")
    tmp = path.with_name(f".{os.urandom(6).hex()}.part")
    try:
        got = 0
        with open(tmp, "xb") as f:
            while chunk := stream.read(1 << 20):
                got += len(chunk)
                f.write(chunk)
            f.flush()
            os.fsync(f.fileno())
        if got != size:
            raise Refused("The file didn't arrive complete. Try again.")
        fs_place(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return {}


def fs_cat(a):
    """Checks a file for a download and sends it to stdout."""
    path = fs_path(a.get("path"))
    with open(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
            raise Refused("That isn't a file.")
        shutil.copyfileobj(f, sys.stdout.buffer, 1 << 20)


FS = {"file_list": fs_list, "file_open": fs_open, "file_write": fs_write, "file_mkdir": fs_mkdir, "file_move": fs_move,
      "file_delete": fs_delete, "file_restore": fs_restore}


def fs_main():
    """agent.py fs: one request (a line of JSON) on stdin, the answer as JSON on stdout (or the file itself, for a download)."""
    a = json.loads(sys.stdin.buffer.readline())
    try:
        if a["do"] == "cat":
            return fs_cat(a)
        r = fs_put(a, sys.stdin.buffer) if a["do"] == "put" else FS[a["do"]](a)
        print(json.dumps({"ok": True, **r}))
    except Refused as e:
        print(json.dumps({"ok": False, "message": str(e)}), file=sys.stderr if a["do"] == "cat" else sys.stdout)
        sys.exit(3)
    except OSError as e:
        why = "The game's user isn't allowed to change that." if isinstance(e, PermissionError) else f"That didn't work ({e.strerror or 'the disk has a problem'})."
        print(json.dumps({"ok": False, "message": why}), file=sys.stderr if a["do"] == "cat" else sys.stdout)
        sys.exit(3)


FS_CMD = ["runuser", "-u", SVC_USER, "--", sys.executable, "-I", os.path.abspath(__file__), "fs"]


def fs_ask(a):
    r = subprocess.run(FS_CMD, input=json.dumps(a).encode() + b"\n", capture_output=True, timeout=60, cwd="/")
    try:
        d = json.loads(r.stdout)
    except ValueError:
        print("files:", r.stderr.decode("utf-8", "replace")[-500:], flush=True)
        raise Refused("That didn't work on the server.")
    if not d.pop("ok"):
        raise Refused(d["message"])
    return d


class Cancelled(Refused):
    pass


class Agent:
    def __init__(self, token):
        self.token, self.ws = token, None
        self.lines, self.fresh, self.seq = collections.deque(maxlen=1500), [], 0
        self.watchers, self.ready, self.jobs = 0, True, {}
        self.detail, self.detail_at, self.last_state = {}, 0, None
        self.wake, self.tasks = asyncio.Event(), set()

    async def send(self, msg):
        if self.ws:
            try:
                await self.ws.send(json.dumps(msg))
            except Exception:
                pass

    # ----- log -----
    def add_line(self, at, text):
        self.seq += 1
        line = [self.seq, at, text]
        self.lines.append(line)
        if self.watchers and self.ws:
            self.fresh.append(line)
            if len(self.fresh) > 1500:
                del self.fresh[:-1500]
        if "Server started." in text:
            self.ready = True
        elif text.startswith(("Started galaxysmp.service", "Starting galaxysmp.service")):
            self.ready = False

    async def follow_log(self):
        cursor = None
        while True:
            args = ["journalctl", "-u", GAME, "-f", "-o", "json", "--output-fields=MESSAGE"]
            args += [f"--after-cursor={cursor}"] if cursor else ["-n", "800"]
            try:
                p = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, limit=1 << 22)
                try:
                    async for raw in p.stdout:
                        try:
                            e = json.loads(raw)
                        except ValueError:
                            continue
                        cursor = e.get("__CURSOR", cursor)
                        m = e.get("MESSAGE")
                        if isinstance(m, list):      # journald writes lines with colour codes as bytes
                            m = bytes(m).decode("utf-8", "replace") if all(isinstance(b, int) for b in m) else " ".join(map(str, m))
                        for part in str(m or "").splitlines():
                            part = clean(part)
                            if part:
                                self.add_line(int(e.get("__REALTIME_TIMESTAMP", 0)) // 1000, part)
                finally:
                    if p.returncode is None:
                        p.kill()
            except (OSError, ValueError) as err:
                print("log:", err, flush=True)
            await asyncio.sleep(3)

    async def flush_log(self):
        while True:
            await asyncio.sleep(0.3)
            if self.fresh:
                part, self.fresh = self.fresh, []
                await self.send({"type": "log", "lines": part})

    # ----- status -----
    async def status(self, full=False):
        def read():
            if full or time.monotonic() - self.detail_at > 30:
                try:
                    self.detail, self.detail_at = details(), time.monotonic()
                except OSError as e:
                    print("details:", e, flush=True)
            return unit(GAME), unit(XBOX), machine()
        game, xbox, mach = await asyncio.to_thread(read)
        game["ready"] = game["state"] == "active" and (self.ready or (game["uptime"] or 0) > 180)
        return {"type": "status", "version": VERSION, "game": game, "xbox": xbox, "machine": mach, **self.detail}

    async def watch_status(self):
        while True:
            if self.watchers and self.ws:
                await self.send(await self.status())
            try:
                await asyncio.wait_for(self.wake.wait(), 4)
            except asyncio.TimeoutError:
                pass
            self.wake.clear()

    async def send_job(self, job):
        await self.send({"type": "job", "job": job.out()})

    # ----- running a job -----
    def begin(self, lane, kind, title, work):
        cur = self.jobs.get(lane)
        if cur and cur.state == "running":
            raise Refused(f"Wait until this is done: {cur.title}.")
        job = self.jobs[lane] = Job(kind, title)

        async def go():
            await self.send_job(job)
            try:
                await work(job)
                job.state = "done"
            except Cancelled as e:
                job.state, job.note = "cancelled", str(e)
            except Refused as e:
                job.state, job.note = "failed", str(e)
            except Exception as e:
                job.state, job.note = "failed", f"Something went wrong: {e}"
                print("job:", kind, repr(e), flush=True)
            job.cancelable = False
            await self.send(await self.status(full=True))
            await self.send_job(job)
        job.task = asyncio.create_task(go())
        return job.id

    async def tool(self, job, *args, answer=None, timeout=1800, on_line=None, env=None):
        """Runs one of the server's own tools. Its output goes to a file, so it finishes even if this helper restarts."""
        log = WORK / f"job-{job.id}.log"
        for old in sorted(WORK.glob("job-*.log"), key=lambda f: f.stat().st_mtime)[:-20]:
            old.unlink(missing_ok=True)
        if answer is not None:       # these tools ask on the terminal: give them one, with the answer typed in
            args = ("script", "-qec", shlex.join(args), "/dev/null")
        env = {**os.environ, "HOME": "/root", "TERM": "dumb", **(env or {})}
        with open(log, "wb") as out:
            p = await asyncio.create_subprocess_exec(*args, stdout=out, stderr=subprocess.STDOUT, env=env, start_new_session=True,
                                                     stdin=asyncio.subprocess.PIPE if answer is not None else asyncio.subprocess.DEVNULL)
        if answer is not None:
            p.stdin.write(answer.encode() + b"\n")
            await p.stdin.drain()
        pos, rest, end = 0, "", time.monotonic() + timeout
        while True:
            finished = p.returncode is not None
            with open(log, "rb") as f:
                f.seek(pos)
                data = f.read()
            pos += len(data)
            rest += data.decode("utf-8", "replace").replace("\r\n", "\n")
            *whole, rest = rest.split("\n")
            if finished and rest:
                whole, rest = [*whole, rest], ""
            new = [c for c in (clean(x.split("\r")[-1], 500) for x in whole) if c and not (answer and c == answer)]     # not the typed answer itself
            if new:
                job.lines = (job.lines + new)[-400:]
                for x in new:
                    if on_line:
                        on_line(x)
                await self.send_job(job)
            if finished:
                if p.stdin:
                    p.stdin.close()
                return p.returncode
            if time.monotonic() > end:
                raise Refused("It's taking too long. It may still finish: check the log.")
            try:
                await asyncio.wait_for(asyncio.shield(p.wait()), 0.5)
            except asyncio.TimeoutError:
                pass

    def say(self, job, text):
        job.lines.append(text)

    async def systemctl(self, what, name=GAME):
        p = await asyncio.create_subprocess_exec("systemctl", what, name, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        out, _ = await p.communicate()
        if p.returncode:
            raise Refused(clean(out.decode("utf-8", "replace"), 400) or f"systemctl {what} didn't work.")

    async def running(self):
        return (await asyncio.to_thread(unit, GAME))["state"] == "active"

    async def came_up(self, job):
        """After a start: make sure it is really up, and didn't just crash again."""
        self.say(job, "Starting. This takes about a minute.")
        await self.send_job(job)
        end = time.monotonic() + 180
        while time.monotonic() < end:
            await asyncio.sleep(2)
            u = await asyncio.to_thread(unit, GAME)
            if u["state"] == "active" and self.ready:
                return self.say(job, "The server is up.")
            if u["state"] == "failed":
                raise Refused("The server didn't start. The log shows why.")
            if job.kind == "start" and u["state"] == "inactive":
                raise Refused("The server stopped again. The log shows why.")
        if not await self.running():
            raise Refused("The server keeps stopping. The log shows why.")
        self.say(job, "The server is on, but it hasn't said it's ready yet. Check the log.")

    def command(self, line):
        r = as_server("tee", "-a", str(BASE / "console.in"), input=line + "\n")
        if r.returncode:
            raise Refused("The command couldn't be passed to the server.")

    async def countdown(self, job, seconds, what):
        """Warns players in chat; can be cancelled until it's over."""
        if not seconds or not await self.running():
            return
        job.cancelable = True
        for left in [s for s in (300, 120, 60, 30, 10, 5) if s <= seconds]:
            text = f"{left // 60} minute{'s' if left > 60 else ''}" if left >= 60 else f"{left} seconds"
            await asyncio.to_thread(self.command, f"say The server {what} in {text}.")
            self.say(job, f"Told players: {text} left.")
            await self.send_job(job)
            after = next((s for s in (120, 60, 30, 10, 5, 0) if s < left), 0)
            try:
                await asyncio.wait_for(job.cancel.wait(), left - after)
                await asyncio.to_thread(self.command, f"say Never mind: the server isn't {'restarting' if what == 'restarts' else 'stopping'}.")
                raise Cancelled("The server keeps running.")
            except asyncio.TimeoutError:
                pass
        job.cancelable = False

    async def restart(self, job):
        self.say(job, "Saving and stopping the server.")
        await self.send_job(job)
        self.ready = False
        await self.systemctl("restart")
        await self.came_up(job)

    async def fetch(self, a):
        """Downloads an uploaded file from the website into a private folder."""
        fid, name = str(a.get("file") or ""), str(a.get("name") or "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{20,64}", fid):
            raise Refused("That upload can't be found.")
        folder = Path(tempfile.mkdtemp(prefix="upload-", dir=WORK))
        path = folder / name

        def get():
            req = urllib.request.Request(f"{SITE}/api/plugin/console/file?id={fid}", headers={"Authorization": f"Bearer {self.token}", "User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
                size = 0
                while chunk := r.read(1 << 20):
                    size += len(chunk)
                    if size > MAX_FILE:
                        raise Refused("That file is too big.")
                    f.write(chunk)
                want = r.headers.get("Content-Length")
                if want and int(want) != size:
                    raise Refused("The file didn't arrive complete. Try again.")
        try:
            await asyncio.to_thread(get)
        except (urllib.error.URLError, OSError) as e:
            shutil.rmtree(folder, ignore_errors=True)
            raise Refused(f"The file couldn't be downloaded from the website ({e}).")
        except Refused:
            shutil.rmtree(folder, ignore_errors=True)
            raise
        return path

    # ----- the actions -----
    async def do_cmd(self, a):
        line = clean(str(a.get("text") or "").replace("\n", " "), 500).strip().lstrip("/").strip()
        if not line:
            raise Refused("Type a command first.")
        if line.lower() == "stop":
            raise Refused("Use the Stop button: a typed stop starts again by itself after 10 seconds.")
        if not await self.running():
            raise Refused("The server is off, so it can't take commands.")
        await asyncio.to_thread(self.command, line)

    async def do_start(self, a):
        async def work(job):
            self.ready = False
            await self.systemctl("start")
            await self.came_up(job)
        if await self.running():
            raise Refused("The server is already on.")
        return self.begin("game", "start", "Starting the server", work)

    async def do_restart(self, a):
        warn = a.get("warn") if a.get("warn") in (0, 60, 300) else 60

        async def work(job):
            await self.countdown(job, warn, "restarts")
            await self.restart(job)
        return self.begin("game", "restart", "Restarting the server", work)

    async def do_stop(self, a):
        warn = a.get("warn") if a.get("warn") in (0, 60, 300) else 60

        async def work(job):
            await self.countdown(job, warn, "stops")
            self.say(job, "Saving and stopping the server.")
            await self.send_job(job)
            await self.systemctl("stop")
            self.say(job, "The server is off. It stays off until you start it.")
        return self.begin("game", "stop", "Stopping the server", work)

    async def do_cancel(self, a):
        job = self.jobs.get("game")
        if not job or job.state != "running" or not job.cancelable:
            raise Refused("It's too late to cancel that.")
        job.cancel.set()

    async def do_check(self, a):
        async def work(job):
            await self.tool(job, "/usr/local/bin/gsmp-check", timeout=600)
        return self.begin("game", "check", "Checking the server", work)

    def swap_plugin(self, src, name):
        """Puts a plugin in place; older versions of the same plugin move to plugins-old."""
        plugins, old = SERVER / "plugins", BASE / "plugins-old"
        want = dist(WHEEL.fullmatch(name).group(1))
        as_server("mkdir", "-p", str(old))
        part = plugins / f".{name}.part"
        with open(src, "rb") as f:
            r = subprocess.run(["runuser", "-u", SVC_USER, "--", "tee", str(part)], stdin=f, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
        if r.returncode:
            as_server("rm", "-f", str(part))
            raise Refused("The plugin couldn't be saved. Is the disk full?")
        moved = []
        for f in plugins.glob("*.whl"):
            m = WHEEL.fullmatch(f.name)
            if m and dist(m.group(1)) == want:
                if f.name != name:
                    moved.append(f.name)
                as_server("mv", "-f", str(f), str(old / f.name))
                as_server("touch", str(old / f.name))
        r = as_server("mv", "-f", str(part), str(plugins / name))
        if r.returncode:
            raise Refused("The plugin couldn't be put in place.")
        return moved

    async def do_plugin(self, a):
        name = str(a.get("name") or "")
        m = WHEEL.fullmatch(name)
        if not m or not dist(m.group(1)).startswith("endstone-"):
            raise Refused("That isn't an Endstone plugin. The file name starts with endstone_ and ends with .whl.")

        async def work(job):
            path = await self.fetch(a)
            try:
                try:
                    with zipfile.ZipFile(path) as z:
                        if z.testzip() or not any(n.endswith(".dist-info/METADATA") for n in z.namelist()):
                            raise zipfile.BadZipFile
                except zipfile.BadZipFile:
                    raise Refused("That file is damaged. Upload it again. Nothing was changed.")
                moved = await asyncio.to_thread(self.swap_plugin, path, name)
            finally:
                shutil.rmtree(path.parent, ignore_errors=True)
            self.say(job, f"Installed {name}." + (f" The old version ({', '.join(moved)}) is kept." if moved else ""))
            if await self.running():
                await self.restart(job)
            else:
                self.say(job, "The server is off. The plugin loads when you start it.")
        return self.begin("game", "plugin", "Installing the plugin", work)

    async def do_plugin_back(self, a):
        name = str(a.get("name") or "")
        if not WHEEL.fullmatch(name) or name not in {f.name for f in (BASE / "plugins-old").glob("*.whl")}:
            raise Refused("That older version isn't there any more.")

        async def work(job):
            folder = Path(tempfile.mkdtemp(prefix="upload-", dir=WORK))
            try:
                with open(folder / name, "wb") as f:
                    f.write(subprocess.run(["runuser", "-u", SVC_USER, "--", "cat", str(BASE / "plugins-old" / name)], capture_output=True, check=True).stdout)
                await asyncio.to_thread(self.swap_plugin, folder / name, name)
            finally:
                shutil.rmtree(folder, ignore_errors=True)
            self.say(job, f"{name} is back in place.")
            if await self.running():
                await self.restart(job)
        return self.begin("game", "plugin", "Putting the older plugin back", work)

    async def do_addon(self, a):
        name = str(a.get("name") or "")
        if not re.fullmatch(r"[A-Za-z0-9 _.()+-]{1,100}\.(mcaddon|mcpack)", name) or name.startswith((".", "-")):
            raise Refused("Choose a .mcaddon or .mcpack file.")

        async def work(job):
            path = await self.fetch(a)
            try:
                if not zipfile.is_zipfile(path):
                    raise Refused("That file is damaged. Upload it again. Nothing was changed.")
                was_on = await self.running()
                self.ready = False
                await self.tool(job, "/usr/local/bin/gsmp-addon", str(path), timeout=600)
                if not any(x.startswith("Done.") for x in job.lines):
                    raise Refused("The add-on wasn't installed. The details are below.")
                if was_on:
                    await self.came_up(job)
                else:
                    await self.systemctl("stop")      # it was off before, so it stays off
                    self.say(job, "The server was off, so it's off again.")
            finally:
                shutil.rmtree(path.parent, ignore_errors=True)
        return self.begin("game", "addon", "Installing the add-on", work)

    async def do_db_save(self, a):
        async def work(job):
            if await self.tool(job, "runuser", "-u", SVC_USER, "--", "/usr/local/bin/gsmp-dbsave", timeout=300):
                raise Refused("The copy didn't pass its check. Your older copies are untouched.")
        return self.begin("game", "db_save", "Saving a copy of the economy", work)

    async def do_db_restore(self, a):
        name = str(a.get("name") or "")
        if not COPY.fullmatch(name) or not (BASE / "db-hourly" / name).is_file():
            raise Refused("That copy isn't there any more.")

        async def work(job):
            self.ready = False
            await self.tool(job, "/usr/local/bin/gsmp-dbrestore", name, answer="yes", timeout=600)
            if not any("Server started." in x for x in job.lines):
                raise Refused("The copy wasn't put back. The details are below.")
            await self.came_up(job)
        return self.begin("game", "db_restore", "Putting an economy copy back", work)

    async def do_db_fix(self, a):
        async def work(job):
            self.ready = False
            # "no": if the repair fails it offers the old copy from the move, which would undo a lot
            await self.tool(job, "/usr/local/bin/gsmp-dbfix", answer="no", timeout=1200)
            if not any(x.startswith("Done.") for x in job.lines):
                raise Refused("It couldn't be repaired, so nothing was changed. Put back a saved copy instead.")
            await self.came_up(job)
        return self.begin("game", "db_fix", "Repairing the economy file", work)

    async def do_endstone(self, a):
        async def work(job):
            self.say(job, "Downloading the newest version.")
            await self.send_job(job)
            self.ready = False
            if await self.tool(job, "/usr/local/bin/gsmp", "update", timeout=900):
                raise Refused("The update didn't work. The details are below.")
            await self.came_up(job)
        return self.begin("game", "endstone", "Updating Endstone and Minecraft", work)

    async def do_tools(self, a):
        """The same setup script as the first install (safe to run again). It restarts the game server."""
        async def work(job):
            # keep the Endstone version that's here now (the script would otherwise go back to its own)
            v = (await asyncio.to_thread(details))["endstone"] or ""
            env = {"ENDSTONE_VERSION": v} if re.fullmatch(r"\d+(\.\d+){1,3}", v) else None
            if await self.tool(job, "bash", "-c", "set -euo pipefail; f=$(mktemp); curl -fsSL https://setup.galaxymc.us -o \"$f\"; bash \"$f\"; rm -f \"$f\"", env=env):
                raise Refused("The update stopped before the end. The details are below.")
        return self.begin("game", "tools", "Updating the server tools", work)

    async def do_xbox(self, a):
        fresh = a.get("fresh") is True

        async def work(job):
            def look(line):
                if m := re.search(r"https://(www\.)?microsoft\.com/\S+|https://login\.live\.com/\S+", line):
                    job.link = m.group(0).rstrip(".,")[:300]
                if m := re.search(r"code:?\s+([A-Z0-9-]{6,12})\b", line):
                    job.code = m.group(1)
            code = await self.tool(job, "/usr/local/bin/gsmp-xbox", *(["signin"] if fresh else []), timeout=900, on_line=look)
            job.link = job.code = None
            if code:
                raise Refused("Xbox Broadcast isn't signed in. Try again, and use the account's email and password.")
        return self.begin("xbox", "xbox", "Setting up Xbox Broadcast", work)

    async def do_xbox_power(self, a):
        on = a.get("on") is True

        async def work(job):
            if not unit(XBOX)["exists"]:
                raise Refused("Set up Xbox Broadcast first.")
            await self.systemctl("enable" if on else "disable", XBOX)
            await self.systemctl("start" if on else "stop", XBOX)
            self.say(job, "Xbox Broadcast is on." if on else "Xbox Broadcast is off.")
        return self.begin("xbox", "xbox_power", "Turning Xbox Broadcast " + ("on" if on else "off"), work)

    async def do_xbox_quiet(self, a):
        async def work(job):
            conf = BASE / "xbox" / "config.yml"
            if not conf.is_file():
                raise Refused("Set up Xbox Broadcast first.")
            text = conf.read_text()
            new = re.sub(r"^(\s*query-server:\s*)true\b", r"\g<1>false", text, flags=re.M)
            if new != text:
                conf.write_text(new)         # the same file, so its owner and rights stay
                if unit(XBOX)["state"] == "active":
                    await self.systemctl("restart", XBOX)
            self.say(job, "Xbox Broadcast doesn't ask the game server for its player count any more.")
        return self.begin("xbox", "xbox_quiet", "Fixing the Xbox Broadcast setting", work)

    async def do_self_update(self, a):
        if any(j.state == "running" for j in self.jobs.values()):
            raise Refused("Wait until the current job is done.")
        # in its own unit, because the installer restarts this service
        subprocess.Popen(["systemd-run", "--collect", "--unit=galaxysmp-console-update", "bash", "-c",
                          f"set -euo pipefail; f=$(mktemp); curl -fsSL https://galaxymc.us/console/install -o \"$f\"; bash \"$f\"; rm -f \"$f\""], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # ----- files -----
    async def file_args(self, a, do):
        """The game counts as on while it's running, starting or being worked on (so nothing changes under it)."""
        game = self.jobs.get("game")
        on = (await asyncio.to_thread(unit, GAME))["state"] not in ("inactive", "failed") or bool(game and game.state == "running")
        return {**{k: a.get(k) for k in ("path", "to", "text", "hash", "new", "id", "size", "replace")}, "do": do, "on": on}

    def file_action(do):
        async def go(self, a):
            return await asyncio.to_thread(fs_ask, await self.file_args(a, do))
        return go

    def request(self, method, path, data=None):
        return urllib.request.Request(SITE + path, data=data, method=method, headers={
            "Authorization": f"Bearer {self.token}", "User-Agent": UA, "Content-Type": "application/octet-stream"})

    async def do_file_put(self, a):
        fid, parts, size = str(a.get("file") or ""), a.get("parts"), a.get("size")
        if not re.fullmatch(r"[A-Za-z0-9_-]{20,64}", fid) or not isinstance(parts, int) or not 1 <= parts <= 200 or not isinstance(size, int):
            raise Refused("That upload can't be found.")
        args = await self.file_args(a, "put")

        def move(job, loop):
            p = subprocess.Popen(FS_CMD, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd="/")
            try:
                p.stdin.write(json.dumps(args).encode() + b"\n")
                for n in range(parts):
                    with urllib.request.urlopen(self.request("GET", f"/api/plugin/console/file?id={fid}&part={n}"), timeout=120) as r:
                        while chunk := r.read(1 << 20):
                            p.stdin.write(chunk)
                    if parts > 1:
                        job.lines = [f"{round(100 * (n + 1) / parts)}% saved on the server."]
                        asyncio.run_coroutine_threadsafe(self.send_job(job), loop)
            except BrokenPipeError:
                pass                                     # it was refused: the reason is on stdout
            except (urllib.error.URLError, OSError) as e:
                p.communicate(timeout=60)                # it arrives too short, so the old file stays as it is
                raise Refused(f"The file couldn't be fetched from the website ({e}).")
            try:
                out, err = p.communicate(timeout=300)
            except BrokenPipeError:
                out, err = p.stdout.read(), b""
            try:
                d = json.loads(out)
            except ValueError:
                print("files:", err.decode("utf-8", "replace")[-500:], flush=True)
                raise Refused("The file couldn't be saved.")
            if not d["ok"]:
                raise Refused(d["message"])

        async def work(job):
            await asyncio.to_thread(move, job, asyncio.get_running_loop())
            try:
                await asyncio.to_thread(lambda: urllib.request.urlopen(self.request("DELETE", f"/api/plugin/console/file?id={fid}"), timeout=60).close())
            except OSError:
                pass                                     # the website clears it later by itself
            job.lines = [f"{a.get('path')} is saved."]
        return self.begin("files", "file_put", "Uploading a file", work)

    async def do_file_get(self, a):
        args = await self.file_args(a, "cat")
        fid = secrets.token_urlsafe(24)
        name = str(a.get("path") or "").rsplit("/", 1)[-1]

        def move(job, loop):
            with tempfile.TemporaryFile() as err:
                p = subprocess.Popen(FS_CMD, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=err, cwd="/")
                p.stdin.write(json.dumps(args).encode() + b"\n")
                p.stdin.close()
                n = total = 0
                try:
                    while True:
                        chunk = p.stdout.read(PART)
                        if not chunk and n:
                            break
                        if not chunk and p.wait():
                            break
                        total += len(chunk)
                        if total > FILE_MAX:
                            raise Refused("That file is too big to download here (2 GB at most).")
                        with urllib.request.urlopen(self.request("PUT", f"/api/plugin/console/file?id={fid}&part={n}", chunk), timeout=300):
                            pass
                        n += 1
                        if len(chunk) < PART:
                            break
                        job.lines = [f"{total >> 20} MB ready."]
                        asyncio.run_coroutine_threadsafe(self.send_job(job), loop)
                except (urllib.error.URLError, OSError) as e:
                    raise Refused(f"The file couldn't be sent to the website ({e}).")
                finally:
                    p.stdout.close()
                    if p.poll() is None:
                        try:
                            p.wait(5)
                        except subprocess.TimeoutExpired:
                            p.kill()
                    p.wait()
                if p.returncode:
                    err.seek(0)
                    try:
                        raise Refused(json.loads(err.read())["message"])
                    except ValueError:
                        raise Refused("The file couldn't be read.")
            return n

        async def work(job):
            parts = await asyncio.to_thread(move, job, asyncio.get_running_loop())
            job.lines, job.file = [], {"id": fid, "name": name, "parts": parts}
        return self.begin("files", "file_get", f"Getting {name[:80]}", work)

    async def do_old_files_remove(self, a):
        """Removes File Browser (files.galaxymc.us) and the web server that was only there for it. Your files stay."""
        async def work(job):
            await self.tool(job, "bash", "-c", OLD_FILES, timeout=600)
            if old_files():
                raise Refused("The old Files site is still there. The details are below.")
        return self.begin("game", "old_files", "Removing the old Files site", work)

    ACTIONS = {"cmd": do_cmd, "start": do_start, "restart": do_restart, "stop": do_stop, "cancel": do_cancel, "check": do_check,
               "plugin": do_plugin, "plugin_back": do_plugin_back, "addon": do_addon, "db_save": do_db_save, "db_restore": do_db_restore,
               "db_fix": do_db_fix, "endstone": do_endstone, "tools": do_tools, "xbox": do_xbox, "xbox_power": do_xbox_power, "xbox_quiet": do_xbox_quiet, "self_update": do_self_update,
               "file_put": do_file_put, "file_get": do_file_get, "old_files_remove": do_old_files_remove}

    # ----- the connection to the website -----
    async def handle(self, msg):
        kind = msg.get("type")
        if kind == "watch":
            self.watchers = int(msg.get("n") or 0)
            if not self.watchers:
                self.fresh = []
            self.wake.set()
        elif kind == "snapshot":
            lines, size = [], 0
            for line in reversed(self.lines):      # the newest lines, within one message
                size += len(line[2]) + 40
                if len(lines) >= 800 or size > 600_000:
                    break
                lines.append(line)
            await self.send({"type": "snapshot", "to": msg.get("to"), "lines": lines[::-1],
                             "status": await self.status(), "jobs": [j.out() for j in self.jobs.values()]})
        elif kind == "do":
            reply = {"type": "reply", "id": msg.get("id"), "ok": True}
            try:
                action = self.ACTIONS.get(msg.get("action"))
                if not action:
                    raise Refused("This server's helper doesn't know that button yet. Update the helper first.")
                args = msg.get("args")
                r = await action(self, args if isinstance(args, dict) else {})
                reply["data" if isinstance(r, dict) else "job"] = r
            except Refused as e:
                reply.update(ok=False, message=str(e))
            except Exception as e:
                print("action:", msg.get("action"), repr(e), flush=True)
                reply.update(ok=False, message="Something went wrong on the server.")
            await self.send(reply)
            self.wake.set()

    async def connect(self):
        import websockets
        url = SITE.replace("http", "ws", 1) + "/api/plugin/console/ws"
        wait = 2
        while True:
            try:
                async with websockets.connect(url, extra_headers={"Authorization": f"Bearer {self.token}", "User-Agent": UA},
                                              max_size=1 << 22, ping_interval=25, ping_timeout=25, open_timeout=20) as ws:
                    print("connected to", SITE, flush=True)
                    self.ws, wait = ws, 2
                    await self.send({"type": "hello", "version": VERSION})
                    async for raw in ws:
                        try:
                            msg = json.loads(raw)
                        except ValueError:
                            continue
                        if isinstance(msg, dict):
                            t = asyncio.create_task(self.handle(msg))
                            self.tasks.add(t)
                            t.add_done_callback(self.tasks.discard)
            except Exception as e:
                status = getattr(e, "status_code", None)
                if status == 401:
                    print("The website doesn't know this server (it was unlinked). Get a new command at galaxymc.us/console.", flush=True)
                    wait = 300
                else:
                    print("connection:", repr(e)[:200], flush=True)
            self.ws, self.watchers, self.fresh = None, 0, []
            await asyncio.sleep(wait)
            wait = min(wait * 2, 60) if wait < 300 else wait

    async def main(self):
        cpu_percent()
        await asyncio.gather(self.follow_log(), self.flush_log(), self.watch_status(), self.connect())


Agent.ACTIONS.update({k: Agent.file_action(k) for k in FS})


def pair(code):
    req = urllib.request.Request(f"{SITE}/api/plugin/console/pair", data=json.dumps({"code": code}).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            token = json.load(r)["token"]
    except urllib.error.HTTPError as e:
        try:
            sys.exit(json.load(e).get("error") or str(e))
        except ValueError:
            sys.exit(f"The website answered {e.code}. Try again in a minute.")
    fd = os.open(CONFIG, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({"token": token}, f)


if __name__ == "__main__":
    if sys.argv[1:] == ["fs"]:
        fs_main()
    elif len(sys.argv) == 3 and sys.argv[1] == "pair":
        pair(sys.argv[2])
    else:
        WORK.mkdir(parents=True, exist_ok=True)
        for left in WORK.glob("upload-*"):
            shutil.rmtree(left, ignore_errors=True)
        asyncio.run(Agent(json.loads(CONFIG.read_text())["token"]).main())
