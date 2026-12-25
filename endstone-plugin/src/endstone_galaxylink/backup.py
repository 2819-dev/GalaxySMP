"""Nightly world backups.

Every night (4 AM New York time), and when staff press "Back up now" on the website:
  1. "save hold" pauses Minecraft's disk writes (the game keeps running), then "save query" lists the exact files
     and sizes that make up a consistent copy of the world.
  2. Those files are zipped (in a background thread, at a low priority) into backups/<world>-<date>.zip, then "save resume".
     "save resume" is ALWAYS sent afterwards, whatever goes wrong (an error, a timeout, the plugin stopping), and a
     watchdog lets go of the world after 10 minutes at the latest: a world that stays "held" never writes to disk.
  3. The last 3 zips stay on the server (and never more than MAX_TOTAL_MB, or while the disk is nearly full); the newest
     is uploaded to the website's private storage, which also keeps 3.

Restoring (server console > Backups > Restore): the plugin downloads that backup and the world is
swapped on the next server start, before Minecraft opens it (the current world is kept as <world>-before-restore-<date>,
the 2 newest of those are kept). The swap only happens when the world isn't open (its LevelDB lock is free), so a
running world is never touched, and the old world is only moved away once the new one is completely unpacked.
"""

import json
import os
import re
import shutil
import threading
import time
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

from endstone_galaxylink import settings
from endstone_galaxylink.safety import message_text   # command replies can be Translatable objects, not text

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/New_York")
except Exception:   # no time zone data: UTC
    TZ = None

AGENT = "GalaxyLink-Endstone"  # Cloudflare refuses Python's own name (403, error 1010)
KEEP = 3
KEEP_OLD_WORLDS = 2            # "<world>-before-restore-<date>" copies of replaced worlds
HOUR = 4                       # 4 AM New York time
PART = 16 * 1024 * 1024        # upload part size
PENDING = "restore_pending.json"
MB = 1024 * 1024
MAX_POLLS = 120                # "save query" is asked once a second (after the first 2 seconds) for this long
HOLD_LIMIT = 600               # seconds: the world is never left held longer than this
MAX_TOTAL_MB = 6000            # all backups together on the server
LOW_FREE_MB = 1500             # below this much free disk, older backups are deleted (the newest always stays)
MIN_FREE_MB = 300              # a backup/restore needs this much free disk on top of its own size
COPY_CHUNK = 1024 * 1024


def world_folder():
    from endstone_galaxylink.ranktags import level_folder
    return level_folder()


def backup_dir():
    d = Path.cwd() / "backups"
    d.mkdir(exist_ok=True)
    return d


def parse_query(text):
    """'Data saved. Files are now ready to be copied. World/db/000005.ldb:1234, World/level.dat:5678' -> [(path, size)].
    None while Minecraft isn't ready yet. Ready means the sentence is there, or the list contains the world's level.dat."""
    body = text.split("copied.", 1)[-1] if "copied." in text else text
    files, seen = [], set()
    for m in re.finditer(r"([^,\n]+?):(\d+)(?=,|\s*$)", body, re.M):
        path = m.group(1).strip()
        if path and path not in seen:   # the same list can come twice (translated text and raw parameters)
            seen.add(path)
            files.append((path, int(m.group(2))))
    if "ready to be copied" in text.lower() or any(p.endswith("level.dat") for p, _ in files):
        return files
    return None


_LOG_PREFIX = re.compile(r"^\s*\[[^\]]*\]\s*(?:\[[^\]]*\]:?\s*)?", re.M)


def log_size():
    try:
        return (Path.cwd() / "logs" / "latest.log").stat().st_size
    except Exception:
        return None


def log_since(mark):
    """What the server printed to its console log after byte `mark`, with the "[time level]" in front of each line removed."""
    try:
        with open(Path.cwd() / "logs" / "latest.log", "rb") as f:
            f.seek(mark)
            data = f.read(2_000_000)
        return _LOG_PREFIX.sub("", data.decode("utf-8", "replace"))
    except Exception:
        return ""


def world_is_open(folder):
    """True if Minecraft has the world open (its LevelDB LOCK file is locked)."""
    lock = Path(folder) / "db" / "LOCK"
    if not lock.exists():
        return False
    try:
        import fcntl
        with open(lock, "a") as f:
            try:
                fcntl.lockf(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                fcntl.lockf(f, fcntl.LOCK_UN)
                return False
            except OSError:
                return True
    except Exception:
        return True   # can't tell: play it safe


def free_mb(path):
    try:
        return shutil.disk_usage(path).free // MB
    except Exception:
        return None


def prune(logger=None, keep_zips=KEEP):
    """Keeps the backup folder small: the newest KEEP zips (fewer if they add up to more than MAX_TOTAL_MB or the disk is
    nearly full; the newest always stays), no half-written zips, no used-up restore.zip, and only the newest few
    "-before-restore-" copies of replaced worlds. Safe to run in a background thread (only touches files)."""
    try:
        folder = backup_dir()
        for part in folder.glob("*.part"):      # a backup that was cut off while zipping
            try:
                part.unlink()
            except Exception:
                pass
        zips = sorted((z for z in folder.glob("*.zip") if not z.name.startswith("restore")), key=lambda p: p.stat().st_mtime, reverse=True)
        for old in zips[keep_zips:]:
            try:
                old.unlink()
            except Exception:
                pass
        keep = zips[:keep_zips]
        while len(keep) > 1:
            total = sum(z.stat().st_size for z in keep) // MB
            free = free_mb(folder)
            if total <= MAX_TOTAL_MB and (free is None or free >= LOW_FREE_MB):
                break
            gone = keep.pop()
            if logger:
                logger.warning(f"[Backups] Deleting the older backup {gone.name} to free disk space ({total} MB of backups, {free} MB free).")
            try:
                gone.unlink()
            except Exception:
                pass
        used = folder / "restore.zip"           # only needed until it has been swapped in
        if used.exists() and not (folder / PENDING).exists():
            used.unlink()
        world = world_folder()
        olds = sorted(world.parent.glob(f"{world.name}-before-restore-*"), key=lambda p: p.stat().st_mtime, reverse=True)
        for old in olds[KEEP_OLD_WORLDS:]:
            if logger:
                logger.info(f"[Backups] Deleting the old replaced world {old.name}.")
            shutil.rmtree(old, ignore_errors=True)
    except Exception as e:
        if logger:
            logger.warning(f"[Backups] Clean-up failed: {e}")


def apply_pending_restore(logger):
    """Called from on_load (before the world opens): swap in a downloaded backup."""
    tmp = None
    try:
        pend = backup_dir() / PENDING
        if not pend.exists():
            return
        info = json.loads(pend.read_text("utf-8"))
        zpath = Path(info["zip"])
        world = world_folder()
        if world_is_open(world):
            logger.warning("[Backups] A restore is waiting, but the world is already open. It will be applied on the next start.")
            return
        if not zpath.exists():
            logger.warning("[Backups] The restore file is missing; restore cancelled.")
            pend.unlink()
            return
        tries = int(info.get("tries") or 0) + 1
        if tries > 3:   # it keeps failing: stop trying (every try unpacks the whole world)
            logger.error("[Backups] The restore failed 3 times; it was cancelled. The current world was not touched.")
            pend.unlink()
            return
        info["tries"] = tries
        pend.write_text(json.dumps(info), "utf-8")
        stamp = datetime.now().strftime("%Y%m%d-%H%M")
        tmp = world.with_name(world.name + "-restoring")
        if tmp.exists():
            shutil.rmtree(tmp)
        with zipfile.ZipFile(zpath) as z:
            need = sum(i.file_size for i in z.infolist()) // MB
            free = free_mb(world.parent)
            if free is not None and free < need + MIN_FREE_MB:
                logger.error(f"[Backups] Not enough disk space to restore ({need} MB needed, {free} MB free). "
                             "The current world was not touched; free some space and restart.")
                return
            z.extractall(tmp)   # unpack FIRST: if this fails (disk full) the current world is still where it was
        # the zip holds "<world name>/..." (as save query lists it)
        inner = [p for p in tmp.iterdir() if p.is_dir()]
        src = inner[0] if len(inner) == 1 and not (tmp / "db").exists() else tmp
        if world.exists():
            world.rename(world.with_name(f"{world.name}-before-restore-{stamp}"))
        src.rename(world) if src is not tmp else tmp.rename(world)
        if tmp.exists():
            shutil.rmtree(tmp, ignore_errors=True)
        pend.unlink()
        if zpath.name == "restore.zip":   # unpacked and in place: the zip is only dead weight now
            try:
                zpath.unlink()
            except Exception:
                pass
        logger.info(f"[Backups] World restored from {zpath.name}. The old world was kept as {world.name}-before-restore-{stamp}.")
    except Exception as e:
        logger.error(f"[Backups] Restore failed: {e}")
        if tmp is not None:
            shutil.rmtree(tmp, ignore_errors=True)


class Backups:
    def __init__(self, plugin):
        self.plugin = plugin
        self.busy = False
        self.status = plugin.economy.get_config("backup_status") or {}
        self._tries = 0
        self._held = False       # "save hold" was sent and "save resume" has not been
        self._gen = 0            # which backup run is current (a late answer from an abandoned run is ignored)
        self._started = 0.0
        self._last_reply = ""
        self._mark = None        # position in the console log when "save query" was last asked of the console

    # ---------- schedule ----------
    def tick(self):
        """Every minute: is it time for tonight's backup? (and: is a backup holding the world for too long?)"""
        if self._held and time.time() - self._started > HOLD_LIMIT:
            self._abort("The backup took too long, so the world was released")
            return
        now = datetime.now(TZ) if TZ else datetime.utcnow()
        today = now.strftime("%Y-%m-%d")
        if now.hour == HOUR and not self.busy:
            if self.status.get("day") != today:
                self.start("nightly")
            elif (self.status.get("state") == "failed" and getattr(self, "_retried", None) != today
                  and time.time() - float(self.status.get("at") or 0) > 900):
                self._retried = today   # one more try tonight (a cut-off or full-disk night shouldn't mean no backup)
                self.start("nightly retry")

    def stopping(self):
        """The plugin is being disabled (server stop or reload): never leave the world held."""
        try:
            self._resume()
        except Exception:
            pass

    def save_status(self, **kw):
        self.status.update(kw)
        self.plugin.economy.set_config("backup_status", self.status)

    # ---------- making a backup ----------
    def run_cmd(self, cmd, capture=False):
        server = self.plugin.server
        if not capture:
            return server.dispatch_command(server.command_sender, cmd)
        from endstone.command import CommandSenderWrapper
        out = []

        def add(m):
            out.append(message_text(server, m))
        sender = CommandSenderWrapper(server.command_sender, on_message=add, on_error=add)
        server.dispatch_command(sender, cmd)
        return "\n".join(out)

    def _resume(self):
        """"save resume", exactly once per "save hold" (no-op when the world isn't held)."""
        if not self._held:
            return
        self._held = False
        try:
            reply = self.run_cmd("save resume", capture=True)
            self.plugin.logger.info(f"[Backups] save resume: {reply.strip()[:120]!r} (the world was held for {round(time.time() - self._started)} s)")
        except Exception as e:
            try:   # the captured way failed: plain console command
                self.run_cmd("save resume")
            except Exception as e2:
                self.plugin.logger.error(f"[Backups] COULD NOT send 'save resume' ({e}; {e2}). Type 'save resume' in the console!")

    def _abort(self, why):
        """Gives the world back and ends this run as failed."""
        self._resume()
        self._gen += 1   # a zip thread that is still running finds out it's too late
        self.busy = False
        reply = self._last_reply.strip()[:200]
        self.save_status(state="failed", error=why)
        self.plugin.logger.error(f"[Backups] {why}; backup skipped." + (f" Last reply to 'save query': {reply!r}" if reply else ""))

    def start(self, why="manual"):
        if self.busy:
            return False
        self.busy = True
        self.why = why
        self._tries = 0
        self._gen += 1
        gen = self._gen
        self._started = time.time()
        self._last_reply = ""
        self._mark = None
        self.plugin.logger.info(f"[Backups] Starting a backup ({why}).")
        try:
            self.save_status(day=(datetime.now(TZ) if TZ else datetime.utcnow()).strftime("%Y-%m-%d"), state="saving", at=time.time())
            self._held = True   # set before sending, so that whatever happens next "save resume" is sent
            reply = self.run_cmd("save hold", capture=True)
            self.plugin.logger.info(f"[Backups] save hold: {reply.strip()[:120]!r}")
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self._poll(gen), delay=40)
        except Exception as e:
            self._abort(f"Couldn't start the backup ({type(e).__name__}: {e})")
            return False
        return True

    def _poll(self, gen):
        if gen != self._gen or not self.busy:
            return   # an old run
        try:
            self._tries += 1
            out = self.run_cmd("save query", capture=True)
            if not out.strip() and self._tries >= 3:
                # Nothing at all came back through the capture (the reply went to the console instead): ask the console and
                # read the answer back from the log on the next round (the log is written a moment later).
                out = self._query_via_log()
            self._last_reply = out
            files = parse_query(out)
            if files is None:
                if self._tries > MAX_POLLS:
                    return self._abort("Minecraft didn't get the files ready")
                self.plugin.server.scheduler.run_task(self.plugin, lambda: self._poll(gen), delay=20)
                return
            if not files:
                return self._abort("Minecraft listed no files")
            self.plugin.logger.info(f"[Backups] The world is ready to be copied ({len(files)} files, {sum(n for _, n in files) // MB} MB). Zipping.")
            threading.Thread(target=self._zip, args=(files, gen), name="backup-zip", daemon=True).start()
        except Exception as e:
            self._abort(f"The backup failed ({type(e).__name__}: {e})")

    def _query_via_log(self):
        if self._mark is not None:
            text = log_since(self._mark)
            self._mark = None
            if text.strip():
                return text
        self._mark = log_size()
        if self._mark is not None:
            self.plugin.server.dispatch_command(self.plugin.server.command_sender, "save query")
        return ""

    def _zip(self, files, gen):
        try:   # this thread only (Linux threads have their own priority): the game's own threads come first
            os.setpriority(os.PRIO_PROCESS, threading.get_native_id(), 10)
        except Exception:
            pass
        worlds = Path.cwd() / "worlds"
        name = world_folder().name
        stamp = datetime.now(TZ).strftime("%Y-%m-%d_%H-%M") if TZ else datetime.utcnow().strftime("%Y-%m-%d_%H-%M")
        zpath = backup_dir() / f"{name.replace(' ', '_')}-{stamp}.zip"
        part = zpath.with_name(zpath.name + ".part")   # only a finished zip gets its real name
        ok, err = True, ""
        try:
            prune(self.plugin.logger, keep_zips=KEEP - 1)   # room first: the new zip makes it KEEP again
            total = sum(n for _, n in files)
            free = free_mb(backup_dir())
            if free is not None and free < total // MB + MIN_FREE_MB:
                raise OSError(f"not enough disk space ({free} MB free, up to {total // MB} MB needed)")
            with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as z:   # level 1: the database files are compressed already
                for rel, size in files:
                    if gen != self._gen:
                        raise RuntimeError("the backup was abandoned")   # the world was released: the files may have changed
                    src = worlds / rel
                    if not src.exists():
                        continue
                    with open(src, "rb") as f, z.open(rel, "w", force_zip64=size >= (1 << 30)) as dest:
                        left = size   # only the part Minecraft says is complete
                        while left > 0:
                            data = f.read(min(COPY_CHUNK, left))
                            if not data:
                                break
                            dest.write(data)
                            left -= len(data)
                            time.sleep(0.002)   # a breath for the game's threads
            part.replace(zpath)
        except Exception as e:
            ok, err = False, f"{type(e).__name__}: {e}"
            self.plugin.logger.error(f"[Backups] Zipping failed: {err}")
            try:
                part.unlink()
            except Exception:
                pass
        try:
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self._after_zip(gen, ok, zpath, err))
        except Exception:
            pass   # the plugin is stopping (on_disable lets go of the world)

    def _after_zip(self, gen, ok, zpath, err=""):
        self._resume()   # always: the world is free again (a no-op if the watchdog already did it)
        if gen != self._gen:   # this run was abandoned (watchdog): its zip isn't a consistent copy
            try:
                zpath.unlink()
            except Exception:
                pass
            return
        if not ok:
            self.busy = False
            return self.save_status(state="failed", error=f"Zipping the world failed ({err})"[:200])
        threading.Thread(target=prune, args=(self.plugin.logger,), name="backup-prune", daemon=True).start()   # keep the newest few
        size = zpath.stat().st_size
        self.save_status(state="uploading", file=zpath.name, size=size)
        self.plugin.logger.info(f"[Backups] Saved {zpath.name} ({size // MB} MB). Uploading a copy to the website.")
        threading.Thread(target=self._upload, args=(zpath,), daemon=True).start()

    # ---------- website copy ----------
    def _http(self, method, path, data=None, headers=None, timeout=120):
        req = urllib.request.Request(settings.WEBSITE + path, data=data, method=method,
                                     headers={"Authorization": f"Bearer {settings.SECRET}", "User-Agent": AGENT, **(headers or {})})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()

    def _upload(self, zpath):
        try:
            size = zpath.stat().st_size
            start = json.loads(self._http("POST", "/api/plugin/backup/start", json.dumps({"name": zpath.name, "size": size}).encode(),
                                          {"Content-Type": "application/json"}))
            key, upload = start["key"], start["uploadId"]
            parts = []
            with open(zpath, "rb") as f:
                n = 1
                while True:
                    chunk = f.read(PART)
                    if not chunk:
                        break
                    q = f"?key={urllib.parse.quote(key)}&uploadId={urllib.parse.quote(upload)}&part={n}"
                    res = json.loads(self._http("PUT", "/api/plugin/backup/part" + q, chunk, {"Content-Type": "application/octet-stream"}, timeout=600))
                    parts.append({"partNumber": n, "etag": res["etag"]})
                    n += 1
            self._http("POST", "/api/plugin/backup/complete", json.dumps({"key": key, "uploadId": upload, "parts": parts, "size": size}).encode(),
                       {"Content-Type": "application/json"})
            done = dict(state="done", uploaded=True, finished=time.time(), error=None)
            self.plugin.logger.info(f"[Backups] {zpath.name} is safe on the website too.")
        except Exception as e:
            done = dict(state="done", uploaded=False, finished=time.time(), error=f"Upload failed: {e}")
            self.plugin.logger.warning(f"[Backups] Upload to the website failed: {e} (the copy on the server is fine).")
        self.plugin.server.scheduler.run_task(self.plugin, lambda: self._finish(done))

    def _finish(self, done):
        self.busy = False
        self.save_status(**done)

    # ---------- restore (from the website) ----------
    def restore(self, key, by=""):
        """Downloads a backup; it's swapped in on the next server start."""
        if self.busy:
            return
        self.busy = True
        self.plugin.logger.info(f"[Backups] Downloading backup {key} for a restore (asked by {by or 'staff'}).")
        threading.Thread(target=self._download, args=(key, by), daemon=True).start()

    def _download(self, key, by):
        dest = backup_dir() / "restore.zip"
        try:
            req = urllib.request.Request(settings.WEBSITE + "/api/plugin/backup/download?key=" + urllib.parse.quote(key),
                                         headers={"Authorization": f"Bearer {settings.SECRET}", "User-Agent": AGENT})
            with urllib.request.urlopen(req, timeout=600) as r:
                try:   # the download must fit on the disk (a full disk gets the whole server killed by the host)
                    size = int(r.headers.get("Content-Length") or 0) // MB
                except ValueError:
                    size = 0
                free = free_mb(backup_dir())
                if free is not None and free < size * 2 + MIN_FREE_MB:   # the zip, and then the unpacked world next to it
                    raise OSError(f"not enough disk space ({free} MB free, the backup is {size} MB)")
                with open(dest, "wb") as f:
                    shutil.copyfileobj(r, f, 1024 * 1024)
            with zipfile.ZipFile(dest) as z:
                bad = z.testzip()
                if bad:
                    raise ValueError(f"damaged file in the backup: {bad}")
            (backup_dir() / PENDING).write_text(json.dumps({"zip": str(dest), "key": key, "by": by, "at": time.time()}), "utf-8")
            msg = "§a[Backups] The backup is ready. It will be put back the next time the server restarts."
            self.plugin.logger.info("[Backups] Restore ready: it will be applied on the next server start.")
            self.plugin.server.scheduler.run_task(self.plugin, lambda: self._restore_ready(msg))
        except Exception as e:
            self.plugin.logger.error(f"[Backups] Download for restore failed: {e}")
            try:
                dest.unlink()   # a half-downloaded file would only fill the disk
            except Exception:
                pass
            self.plugin.server.scheduler.run_task(self.plugin, lambda: setattr(self, "busy", False))

    def _restore_ready(self, msg):
        self.busy = False
        self.save_status(restore_pending=True)
        for p in self.plugin.server.online_players:
            if p.is_op:
                p.send_message(msg)

