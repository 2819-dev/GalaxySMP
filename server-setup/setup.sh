#!/usr/bin/env bash
# GalaxySMP server setup for a fresh Ubuntu 24.04 VPS (made for OVHcloud VPS, works on any x86-64 VPS).
#
# Run once, as root or with sudo:
#   curl -fsSL https://setup.galaxymc.us | sudo bash
#
# What it sets up:
#   - Endstone (Bedrock Dedicated Server + plugins) in /srv/galaxysmp, running all the time as the
#     "galaxysmp" service: it starts when the VPS boots and comes back by itself if it crashes or is stopped
#     from the website.
#   - Files and plugin/add-on installs go through https://galaxymc.us/console (its helper runs these gsmp tools).
#     The old File Browser + Caddy site (files.galaxymc.us) is only kept up to date where it's still installed.
#   - A firewall (SSH, Bedrock 19132/19133 UDP and TCP; web 80/443 only with the old file site), 2 GB of swap on small plans, automatic security updates.
#   - The "gsmp" command: gsmp cmd <command> | log | restart | update | status | import [--test] | check
#     (gsmp import copies the whole old BisectHosting server here over SFTP; gsmp check shows what arrived;
#      gsmp xbox sets up Xbox Broadcast so console players can join from the Friends tab)
#
# World backups are already made every night by the GalaxyLink plugin and kept on galaxymc.us,
# so restoring the old world is done from Control Panel > Server control > Backups.
#
# Safe to run again: it keeps the world, settings, plugins (and the old file site's password, where it still exists).
set -Eeuo pipefail
trap 'rc=$?; printf "\n\033[1;31mSetup stopped at line %s: %s (exit code %s).\nSend this to Claude. Running the same command again is safe.\033[0m\n" "$LINENO" "$BASH_COMMAND" "$rc" >&2' ERR

main() {
exec </dev/null   # nothing below may read the rest of this script from the pipe
FILES_DOMAIN="${FILES_DOMAIN:-files.galaxymc.us}"
ENDSTONE_VERSION="${ENDSTONE_VERSION:-0.11.18}"
BASE=/srv/galaxysmp
SERVER="$BASE/server"
SVC_USER=galaxysmp

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mSetup stopped: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run it with sudo (curl -fsSL https://setup.galaxymc.us | sudo bash)."
[ "$(uname -m)" = x86_64 ] || die "this VPS isn't x86-64. Bedrock servers and Endstone only run on Intel/AMD (x86-64) servers."
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "this script is for Ubuntu (24.04). This VPS runs ${PRETTY_NAME:-something else}."

export DEBIAN_FRONTEND=noninteractive

say "Updating Ubuntu and installing what the server needs (a few minutes)"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get -y -q install python3 python3-venv python3-pip curl ca-certificates unzip ufw unattended-upgrades \
  debian-keyring debian-archive-keyring apt-transport-https gnupg lftp rsync sqlite3

say "Turning on automatic security updates"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

# Small plans (4 GB) get 2 GB of swap so a busy moment doesn't crash the server.
if [ ! -f /swapfile ] && [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 7000000 ]; then
  say "Adding 2 GB of swap"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

say "Creating the galaxysmp user and folders"
id "$SVC_USER" >/dev/null 2>&1 || useradd --system --home "$BASE" --shell /usr/sbin/nologin "$SVC_USER"
mkdir -p "$SERVER/plugins"
touch "$BASE/console.in"

say "Installing Endstone $ENDSTONE_VERSION"
[ -x "$BASE/venv/bin/python" ] || python3 -m venv "$BASE/venv"
"$BASE/venv/bin/pip" install -q --upgrade pip
"$BASE/venv/bin/pip" install -q "endstone==$ENDSTONE_VERSION"

# First run only: our settings. Endstone adds every other setting with its defaults when it downloads the server.
if [ ! -f "$SERVER/server.properties" ]; then
  cat > "$SERVER/server.properties" <<'EOF'
server-name=GalaxySMP
gamemode=survival
difficulty=normal
allow-cheats=false
max-players=50
online-mode=true
allow-list=true
server-port=19132
server-portv6=19133
server-udp-ports=19132
transport=nethernet
level-name=GalaxySMP
view-distance=12
tick-distance=4
player-idle-timeout=0
default-player-permission-level=member
texturepack-required=true
content-log-file-enabled=true
EOF
fi
chown -R "$SVC_USER:$SVC_USER" "$BASE"

say "Creating the galaxysmp service"
# A server you stopped on purpose stays stopped (start it with: gsmp start).
KEEP_STOPPED=0
[ -f /etc/systemd/system/galaxysmp.service ] && ! systemctl is-active --quiet galaxysmp && KEEP_STOPPED=1
cat > /etc/systemd/system/galaxysmp.service <<EOF
[Unit]
Description=GalaxySMP (Endstone Bedrock server)
After=network-online.target
Wants=network-online.target

[Service]
User=$SVC_USER
Group=$SVC_USER
WorkingDirectory=$BASE
# Endstone itself is the main process, so a stop reaches it directly. Commands typed with "gsmp cmd" are added to
# console.in and fed to the server console.
ExecStart=/bin/bash -c 'exec $BASE/venv/bin/endstone -s $SERVER -y --no-interactive < <(tail -n0 -F $BASE/console.in 2>/dev/null)'
# A clean stop: Ctrl+C (SIGINT) makes Bedrock save the world and the plugins close their data before it exits.
KillSignal=SIGINT
TimeoutStopSec=120
KillMode=mixed
Restart=always
RestartSec=10
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
EOF

cat > /usr/local/bin/gsmp <<EOF
#!/usr/bin/env bash
# GalaxySMP server helper.
set -e
case "\${1:-}" in
  cmd)     shift; [ \$# -gt 0 ] || { echo "Usage: gsmp cmd <command>"; exit 1; }
           echo "\$*" | sudo -u $SVC_USER tee -a $BASE/console.in >/dev/null; sleep 1
           journalctl -u galaxysmp -n 5 --no-pager -o cat ;;
  log)     journalctl -u galaxysmp -f -o cat ;;
  restart) sudo systemctl restart galaxysmp && echo "Restarting. Watch it with: gsmp log" ;;
  stop)    sudo systemctl stop galaxysmp && echo "Stopped. Start it again with: gsmp start" ;;
  start)   sudo systemctl start galaxysmp && echo "Started. Watch it with: gsmp log" ;;
  status)  systemctl status galaxysmp --no-pager | head -5; free -h | head -2 ;;
  update)  v="\${2:-}"; sudo -u $SVC_USER $BASE/venv/bin/pip install -q --upgrade "endstone\${v:+==\$v}"
           echo "Endstone is now \$($BASE/venv/bin/endstone --version)."; sudo systemctl restart galaxysmp ;;
  import)  shift; sudo /usr/local/bin/gsmp-import "\$@" ;;
  check)   sudo /usr/local/bin/gsmp-check ;;
  xbox)    shift; sudo /usr/local/bin/gsmp-xbox "\$@" ;;
  addon)   shift; sudo /usr/local/bin/gsmp-addon "\$@" ;;
  dbfix)   sudo /usr/local/bin/gsmp-dbfix ;;
  dbcompare) shift; sudo /usr/local/bin/gsmp-dbcompare "\$@" ;;
  dbsave)  sudo -u $SVC_USER /usr/local/bin/gsmp-dbsave ;;
  dbrestore) shift; sudo /usr/local/bin/gsmp-dbrestore "\$@" ;;
  *)       echo "gsmp cmd <command> | log | status | restart | stop | start | update [version] | import [--test] | check | xbox [signin] | addon [file] | dbfix | dbcompare | dbsave | dbrestore [name]" ;;
esac
EOF
chmod 755 /usr/local/bin/gsmp

# gsmp import: copies the old server (BisectHosting) here over SFTP. gsmp check: shows what arrived.
cat > /usr/local/bin/gsmp-import <<'EOF'
#!/usr/bin/env bash
# Copies the whole old server folder from BisectHosting (SFTP) into this server, then starts it.
#   gsmp import --test   practice run while Bisect keeps running: everything except the plugin .whl files (so nothing
#                        reports to galaxymc.us). The world map comes from the newest nightly backup zip on Bisect,
#                        because a live world changes while it's copied; everything else is copied as it is.
#   gsmp import          the real move: only after the old server is STOPPED in the BisectHosting panel. Copies everything,
#                        checks nothing changed while copying and nothing is missing, and refuses to go live if it did.
# The copy is kept in /srv/galaxysmp/import, so running it again only downloads what changed.
# Comes over unchanged: the world (map, player inventories, game rules and experiments live in it), the plugin's data
# (economy.db with its -wal/-shm files: money, plots, homes, shops, auction house, cars... and its config), allowlist.json,
# permissions.json (operators), server.properties, endstone.toml, add-on packs, plugins.
# Changed on purpose in server.properties: the ports (19132/19133) and allow-list/online-mode on.
# Left out: the Bedrock program and Mojang's built-in packs (this server has its own, newer copies), logs, crash files,
# caches, the old OLDS and plugins.old folders.
set -uo pipefail
BASE=/srv/galaxysmp; SERVER="$BASE/server"; SVC_USER=galaxysmp
STAGE="$BASE/import"; BACKUPS="$BASE/import-backups"
TEST=0; [ "${1:-}" = --test ] && TEST=1
red() { printf '\n\033[1;31m%s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run it as: gsmp import"; exit 1; }
if [ $TEST = 0 ]; then
  echo "This is the REAL move. The old server must be STOPPED in the BisectHosting panel first,"
  echo "or both servers would report to galaxymc.us at the same time."
  read -r -p "Is the BisectHosting server stopped? (yes/no) " ok </dev/tty
  [ "$ok" = yes ] || { echo "Nothing was changed."; exit 1; }
fi
SAVED="$BASE/import-login"   # address and username only (never the password)
if [ -f "$SAVED" ]; then . "$SAVED"; echo "Bisect SFTP: $USERN @ $HOST:$PORT (delete $SAVED to type a different one)"
else
  echo "Find these in the BisectHosting panel under SFTP details (or Settings > SFTP)."
  read -r -p "SFTP address (e.g. sftp://xyz.bisecthosting.com:2022): " ADDR </dev/tty
  read -r -p "SFTP username: " USERN </dev/tty
  ADDR="${ADDR#sftp://}"; HOST="${ADDR%%:*}"; PORT=22; [ "$HOST" != "$ADDR" ] && PORT="${ADDR##*:}"
  printf 'HOST=%q\nPORT=%q\nUSERN=%q\n' "$HOST" "$PORT" "$USERN" > "$SAVED"; chmod 600 "$SAVED"
fi
read -r -s -p "SFTP password (it doesn't show while you type): " PASS </dev/tty; echo
# An earlier practice run kept its copy in import-<date>: reuse it so nothing is downloaded twice.
if [ ! -d "$STAGE" ]; then
  OLD="$(ls -dt "$BASE"/import-2* 2>/dev/null | head -1)"; [ -n "$OLD" ] && mv "$OLD" "$STAGE"
fi
mkdir -p "$STAGE" "$BACKUPS"
X="-x '(^|/)(behavior|resource)_packs/(vanilla|chemistry|experimental|editor|server_library|server_ui_library|server_editor_library)[^/]*/'"
X="$X -x '^(OLDS|plugins\.old|\.BHCache|\.sentry-native|premium_cache|cache|treatments|minecraftpe|backups|\?)/'"
X="$X -x '(^|/)([Ll]ogs|crash_reports|definitions|\.cache|\.local|\.venv|venv)/'"
X="$X -x '(^|/)bedrock_server[^/]*\$' -x '\.so(\.[0-9]+)*\$' -x '(^|/)(release-notes\.txt|bedrock_server_how_to\.html|\.console_history)\$'"
X="$X -x '(^|/)bedrock-server-[0-9.]+\.zip\$'"
[ $TEST = 1 ] && X="$X -x '(^|/)plugins/[^/]+\.whl\$'"
export LFTP_PASSWORD="$PASS"
OPEN="set sftp:auto-confirm yes; set net:max-retries 3; set net:timeout 30; set xfer:clobber on; open --env-password -u '$USERN' -p $PORT sftp://$HOST"
# --delete: files that no longer exist on Bisect are removed here too, so the copy matches Bisect exactly.
MIRROR="mirror --parallel=4 --delete --delete-excluded $X . '$STAGE'"
ok=0
for pass in 1 2 3; do
  echo "Copying from $HOST (pass $pass: only new or changed files)..."
  lftp -e "$OPEN; $MIRROR --verbose=1; bye" 2>&1 | grep -v -E "^(Transferring file|Making directory|Removing old)" | tee "$BASE/import-pass$pass.log"
  if ! grep -q -E "errors? detected" "$BASE/import-pass$pass.log" && ! grep -q -E "^mirror: (Access failed|Fatal|Login failed)" "$BASE/import-pass$pass.log"; then ok=1; break; fi
  grep -q "Login failed" "$BASE/import-pass$pass.log" && { unset LFTP_PASSWORD; red "Bisect didn't accept that login. Nothing was changed."; exit 1; }
  [ $TEST = 0 ] && echo "Some files didn't copy. Trying again..."
  [ $TEST = 1 ] && break   # practice: a live world always changes while it's copied; the map comes from the backup below
done
if [ $TEST = 0 ]; then
  [ $ok = 1 ] || { unset LFTP_PASSWORD; red "NOT DONE: some files still failed after 3 tries (see above). This server wasn't changed. Check that Bisect is stopped, then run gsmp import again."; exit 1; }
  echo "Checking that nothing changes on Bisect (20 seconds)..."
  sleep 20
  CHANGED="$(lftp -e "$OPEN; $MIRROR --dry-run; bye" 2>/dev/null | grep -c -E '^(get|rm|mkdir)' || true)"
  if [ "${CHANGED:-0}" != 0 ]; then unset LFTP_PASSWORD; red "NOT DONE: $CHANGED files changed on Bisect while copying, so it's still running. Press Stop in the BisectHosting panel, wait until it says offline, then run gsmp import again. This server wasn't changed."; exit 1; fi
fi
FOUND="$(find "$STAGE" -maxdepth 3 -name server.properties -printf '%d %p\n' | sort -n | head -1 | cut -d' ' -f2-)"
[ -n "$FOUND" ] || { unset LFTP_PASSWORD; red "NOT DONE: no server.properties came over, so this isn't the server folder. This server wasn't changed."; exit 1; }
ROOT="$(dirname "$FOUND")"
LEVEL="$(grep '^level-name=' "$ROOT/server.properties" | cut -d= -f2- | tr -d '\r')"
[ -f "$ROOT/worlds/$LEVEL/level.dat" ] || { unset LFTP_PASSWORD; red "NOT DONE: the world \"$LEVEL\" (level-name in server.properties) didn't come over. This server wasn't changed."; exit 1; }
if [ $TEST = 1 ]; then
  echo "Getting the newest nightly world backup from Bisect (a safe copy of the map)..."
  lftp -e "$OPEN; mirror --parallel=2 --delete -I '*.zip' -x '\.part\$' -x '^restore' backups '$BACKUPS'; bye" 2>&1 | grep -v -E "^(Transferring file|Making directory|Removing old)" || true
  ZIP="$(ls -t "$BACKUPS"/*.zip 2>/dev/null | head -1)"
  [ -n "$ZIP" ] || { unset LFTP_PASSWORD; red "NOT DONE: no nightly backup was found on Bisect, so a safe world copy isn't possible while it runs. Press \"Back up now\" in Control Panel > Server control > Backups, wait a few minutes, then run gsmp import --test again."; exit 1; }
  echo "Using $(basename "$ZIP") for the map."
fi
unset LFTP_PASSWORD
DB="$(find "$ROOT/plugins" -name economy.db 2>/dev/null | head -1)"
DBOK="missing"
if [ -n "$DB" ]; then
  T="$(mktemp -d)"; cp "$DB"* "$T"/ 2>/dev/null   # check a copy, so the -wal file is read but never changed
  DBOK="$(sqlite3 "$T/economy.db" 'PRAGMA integrity_check' 2>&1 | head -1)"; rm -rf -- "$T"
fi
if [ "$DBOK" != ok ]; then
  if [ $TEST = 0 ]; then red "NOT DONE: the plugin's economy.db (money, plots, shops) came over damaged or missing: $DBOK. This server wasn't changed. Run gsmp import again."; exit 1; fi
  echo "Note: economy.db didn't pass its check ($DBOK). That can happen on a live copy; the real move copies it again with Bisect stopped."
fi
echo "Stopping this server and putting the old server's files in place..."
systemctl stop galaxysmp
STAMP="$(date +%Y%m%d-%H%M)"
[ -f "$BASE/server-before-first-import.tgz" ] || tar -C "$BASE" -czf "$BASE/server-before-first-import.tgz" --exclude='server/bedrock_server' server 2>/dev/null || true
rsync -a --exclude='/worlds/' --exclude='/plugins/' "$ROOT"/ "$SERVER"/
mkdir -p "$SERVER/worlds" "$SERVER/plugins"
rsync -a --delete "$ROOT/plugins"/ "$SERVER/plugins"/   # exact copy: no leftover economy.db-wal/-shm from an earlier run
rsync -a --delete "$ROOT/worlds"/ "$SERVER/worlds"/      # the worlds match Bisect exactly (no leftover files)
if [ $TEST = 1 ]; then
  T="$(mktemp -d)"; unzip -q "$ZIP" -d "$T"
  SRC="$T/$LEVEL"; [ -d "$SRC/db" ] || SRC="$(dirname "$(find "$T" -maxdepth 3 -type d -name db | head -1)")"
  if [ -d "$SRC/db" ]; then
    rsync -a --delete "$SRC/db"/ "$SERVER/worlds/$LEVEL/db"/
    for f in level.dat level.dat_old levelname.txt; do [ -f "$SRC/$f" ] && cp -p "$SRC/$f" "$SERVER/worlds/$LEVEL/$f"; done
  else
    echo "Note: the backup zip had no map database in it; the live copy of the map is used instead."
  fi
  rm -rf -- "$T"
fi
P="$SERVER/server.properties"
# server-udp-ports holds the old host's own IP and port (Bisect: 165.217.128.16:1026); it must be this server's port.
for kv in server-port=19132 server-portv6=19133 server-udp-ports=19132 transport=nethernet allow-list=true online-mode=true; do
  k="${kv%%=*}"; if grep -q "^$k=" "$P"; then sed -i "s/^$k=.*/$kv/" "$P"; else echo "$kv" >> "$P"; fi
done
[ $TEST = 1 ] && find "$SERVER/plugins" -maxdepth 1 -name '*.whl' -delete   # practice: never run GalaxyLink here
chown -R "$SVC_USER:$SVC_USER" "$BASE"
systemctl start galaxysmp
echo
echo "Done ($STAMP). economy.db check: $DBOK."
[ $TEST = 1 ] && echo "Practice run: no plugin, so nothing reports to galaxymc.us. The real move copies everything again (only what changed)."
echo "Wait a minute, then run: gsmp check"
EOF
chmod 755 /usr/local/bin/gsmp-import

# gsmp xbox: Xbox Broadcast (MCXboxBroadcast), so console players can join from the Friends tab.
cat > /usr/local/bin/gsmp-xbox <<'EOF'
#!/usr/bin/env bash
# Sets up Xbox Broadcast and signs it in to an Xbox account (once). Players add that account as a friend
# and join GalaxySMP from the Friends tab (Xbox, PlayStation, Switch, phones). Running it again is safe.
#   gsmp xbox          set up / update, and sign in if needed
#   gsmp xbox signin   forget the account and sign in to a different one
set -uo pipefail
DIR=/srv/galaxysmp/xbox; SVC_USER=galaxysmp
[ "$(id -u)" = 0 ] || { echo "Run it as: gsmp xbox"; exit 1; }
if ! command -v java >/dev/null; then
  echo "Installing Java (a minute)..."
  DEBIAN_FRONTEND=noninteractive apt-get -y -q install openjdk-21-jre-headless >/dev/null || { echo "Java couldn't be installed."; exit 1; }
fi
mkdir -p "$DIR"
echo "Downloading the newest Xbox Broadcast..."
curl -fsSL -o "$DIR/MCXboxBroadcastStandalone.jar.new" https://github.com/MCXboxBroadcast/Broadcaster/releases/latest/download/MCXboxBroadcastStandalone.jar \
  && mv "$DIR/MCXboxBroadcastStandalone.jar.new" "$DIR/MCXboxBroadcastStandalone.jar" \
  || { [ -f "$DIR/MCXboxBroadcastStandalone.jar" ] || { echo "The download failed. Try again in a minute."; exit 1; }; echo "Download failed; keeping the copy already here."; }
if [ ! -f "$DIR/config.yml" ]; then
  MAXP="$(grep '^max-players=' /srv/galaxysmp/server/server.properties 2>/dev/null | cut -d= -f2 | tr -d '\r')"
  cat > "$DIR/config.yml" <<CFG
session:
  # This server's own Bedrock port: the broadcaster runs on the same machine.
  remote-address: 127.0.0.1
  remote-port: 19132
  update-interval: 30
  # Off: the broadcaster doesn't ping the game server for its player count (on Bisect that ping crashed the server).
  # The Friends tab then shows the fixed numbers below instead of the live count. Joining works the same.
  query-server: false
  config-fallback: true
  session-info:
    host-name: GalaxySMP
    world-name: GalaxySMP
    game-mode: Survival
    players: 0
    max-players: ${MAXP:-20}
  hide-old-sessions: true
  allow-ipv6: false
friend-sync:
  update-interval: 60
  auto-friend: true
  initial-invite: true
  expiry:
    # Keep everyone as a friend, even players who haven't joined in a while.
    enabled: false
    days: 15
    check: 1800
notifications:
  enabled: false
  webhook-url: ''
debug-mode: false
suppress-session-update-message: true
config-version: 9
CFG
fi
# existing setups: turn the server query off too (Hillel 2026-12-25: it's what stopped the crashes on Bisect)
sed -i 's/^\(  query-server:\) true/\1 false/' "$DIR/config.yml"
[ "${1:-}" = signin ] && rm -rf -- "$DIR/cache"
chown -R "$SVC_USER:$SVC_USER" "$DIR"
cat > /etc/systemd/system/galaxysmp-xbox.service <<UNIT
[Unit]
Description=GalaxySMP Xbox Broadcast (join from the Friends tab)
After=network-online.target galaxysmp.service
Wants=network-online.target

[Service]
User=$SVC_USER
Group=$SVC_USER
WorkingDirectory=$DIR
ExecStart=/usr/bin/java -Xms64m -Xmx256m -jar $DIR/MCXboxBroadcastStandalone.jar
Restart=always
RestartSec=30

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable galaxysmp-xbox >/dev/null 2>&1
MARK="$(date '+%Y-%m-%d %H:%M:%S')"
systemctl restart galaxysmp-xbox
echo "Starting Xbox Broadcast..."
shown=0
for i in $(seq 1 300); do   # up to 10 minutes for the sign-in
  LOG="$(journalctl -u galaxysmp-xbox --since "$MARK" -o cat --no-pager 2>/dev/null)"
  if echo "$LOG" | grep -q "Creation of Xbox LIVE session was successful"; then
    WHO="$(echo "$LOG" | grep -o 'Successfully authenticated as .*' | tail -1 | sed 's/Successfully authenticated as //')"
    echo
    echo "====================================================================="
    echo "  Xbox Broadcast is on${WHO:+, signed in as: $WHO}"
    echo "  Players add that account as a friend on Xbox, then join GalaxySMP"
    echo "  from the Friends tab in Minecraft. It starts by itself after a reboot."
    echo "====================================================================="
    exit 0
  fi
  if [ $shown = 0 ] && echo "$LOG" | grep -q "To sign in"; then
    LINE="$(echo "$LOG" | grep -o 'To sign in.*' | tail -1)"
    URL="$(echo "$LINE" | grep -oE 'https?://[^ ]+' | head -1)"; CODE="$(echo "$LINE" | grep -oE 'code [A-Z0-9-]+' | tail -1 | cut -d' ' -f2)"
    echo
    echo "====================================================================="
    echo "  Sign in to the Xbox account the server should use:"
    echo "  1. Open ${URL:-https://www.microsoft.com/link} on your phone or computer"
    echo "  2. Enter the code: ${CODE:-(see the line below)}"
    echo "  3. Sign in with that account's email and PASSWORD (not a code or app sign-in)"
    [ -z "$CODE" ] && echo "  $LINE"
    echo "  Waiting for you to finish (up to 10 minutes)..."
    echo "====================================================================="
    shown=1
  fi
  if echo "$LOG" | grep -q "Re-auth still failed\|invalid_grant"; then
    echo "Microsoft refused the sign-in. Run: gsmp xbox signin   and sign in with email and password."; exit 1
  fi
  sleep 2
done
echo "Xbox Broadcast hasn't finished starting yet. Check it with: journalctl -u galaxysmp-xbox -n 30"
exit 1
EOF
chmod 755 /usr/local/bin/gsmp-xbox

# gsmp addon: installs a GalaxySMP .mcaddon (new version of the blocks / icons packs) into the world.
cat > /usr/local/bin/gsmp-addon <<'EOF'
#!/usr/bin/env bash
# Installs an add-on: upload the .mcaddon (or .mcpack) in galaxymc.us/console > Install (or Files, top folder), then run: gsmp addon
# Each pack replaces the older copy of the same pack (same id), the world is told to load the new version,
# and the server restarts. Players download the new pack automatically when they join.
set -uo pipefail
S=/srv/galaxysmp/server; SVC_USER=galaxysmp
[ "$(id -u)" = 0 ] || { echo "Run it as: gsmp addon"; exit 1; }
FILE="${1:-$(ls -t "$S"/*.mcaddon "$S"/*.mcpack "$S"/BDS-Addons/*.mcaddon 2>/dev/null | head -1)}"
[ -f "$FILE" ] || { echo "No .mcaddon found. Upload it in galaxymc.us/console > Install (or Files, top folder), then run gsmp addon again."; exit 1; }
LEVEL="$(grep '^level-name=' "$S/server.properties" | cut -d= -f2- | tr -d '\r')"
echo "Installing $(basename "$FILE") into the world \"$LEVEL\"..."
systemctl stop galaxysmp
python3 - "$FILE" "$S" "$LEVEL" <<'PY'
import json, re, shutil, sys, tempfile, zipfile
from pathlib import Path
src, server, level = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
world = server / "worlds" / level

def packs_in(z, tmp):
    """Every pack in an .mcaddon/.mcpack: (folder with manifest.json, manifest)."""
    z.extractall(tmp)
    for inner in list(Path(tmp).rglob("*.mcpack")):
        d = inner.with_suffix(""); zipfile.ZipFile(inner).extractall(d)
    seen = set()
    for m in Path(tmp).rglob("manifest.json"):
        if m.parent in seen:
            continue
        seen.add(m.parent)
        try:
            yield m.parent, json.loads(m.read_text("utf-8-sig"))
        except Exception as e:
            print(f"  skipped {m.parent.name}: manifest.json can't be read ({e})")

def kind(man):
    types = {mod.get("type") for mod in man.get("modules", [])}
    return "resource" if "resources" in types else "behavior"

def uuid_of(folder):
    try:
        return json.loads((folder / "manifest.json").read_text("utf-8-sig"))["header"]["uuid"]
    except Exception:
        return None

done = 0
with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(src) as z:
    for folder, man in packs_in(z, tmp):
        h = man["header"]; uid, ver, name = h["uuid"], h["version"], h.get("name", "pack")
        k = kind(man)
        roots = [world / f"{k}_packs", server / f"{k}_packs"]
        target = next((d for r in roots if r.is_dir() for d in r.iterdir() if d.is_dir() and uuid_of(d) == uid), None)
        if target is None:
            safe = re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_") or "pack"
            target = world / f"{k}_packs" / f"{safe}_{uid[:8]}"
        if target.exists():
            shutil.rmtree(target)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(folder, target)
        lst = world / f"world_{k}_packs.json"
        try:
            entries = json.loads(lst.read_text("utf-8")) if lst.exists() else []
        except Exception:
            entries = []
        for e in entries:
            if e.get("pack_id") == uid:
                e["version"] = ver
                break
        else:
            entries.append({"pack_id": uid, "version": ver})
        lst.write_text(json.dumps(entries, indent=2), "utf-8")
        print(f"  {name} {'.'.join(map(str, ver))} ({k} pack) -> {target.relative_to(server)}")
        done += 1
if not done:
    sys.exit("No packs were found in that file.")
PY
rc=$?
chown -R "$SVC_USER:$SVC_USER" "$S/worlds" "$S/resource_packs" "$S/behavior_packs" 2>/dev/null
systemctl start galaxysmp
[ $rc = 0 ] && echo "Done. The server is starting with the new packs." || echo "The add-on wasn't installed (see above). The server was started again unchanged."
EOF
chmod 755 /usr/local/bin/gsmp-addon

# gsmp dbfix: repairs the plugin's economy.db (money, plots, homes, shops...) if its check fails.
cat > /usr/local/bin/gsmp-dbfix <<'EOF'
#!/usr/bin/env bash
# 1. stops the server cleanly, 2. saves the current economy.db (+ -wal/-shm) to /srv/galaxysmp/db-backup-<date>,
# 3. rebuilds a clean database from it (sqlite3 .recover), 4. compares it with the copy made at the move,
# 5. puts the repaired one in place only if it passes, otherwise the move copy (asks first), 6. starts the server.
set -uo pipefail
BASE=/srv/galaxysmp; S="$BASE/server"; SVC_USER=galaxysmp
[ "$(id -u)" = 0 ] || { echo "Run it as: gsmp dbfix"; exit 1; }
DB="$(find "$S/plugins" -name economy.db 2>/dev/null | head -1)"
[ -n "$DB" ] || { echo "economy.db wasn't found."; exit 1; }
MOVE="$(find "$BASE/import/plugins" -name economy.db 2>/dev/null | head -1)"
STAMP="$(date +%Y%m%d-%H%M%S)"; BK="$BASE/db-backup-$STAMP"; mkdir -p "$BK"
TABLES="config balances plots homes ah cars police_fines pets pet_book mail post_mail shop_chests warps orders trades player_stats"
counts() { for t in $TABLES; do printf '%s=%s ' "$t" "$(sqlite3 "$1" "SELECT COUNT(*) FROM $t" 2>/dev/null || echo -)"; done; }
echo "1. Stopping the server (it saves first)..."
systemctl stop galaxysmp
for i in $(seq 1 60); do pgrep -u "$SVC_USER" -x bedrock_server >/dev/null || break; sleep 1; done
echo "2. Saving the current files to $BK"
cp -a "$DB"* "$BK"/
echo "3. Checking and repairing (on the saved copy)..."
WORK="$BK/work"; mkdir -p "$WORK"; cp -a "$DB"* "$WORK"/
echo "   Problems found:"; sqlite3 "$WORK/economy.db" 'PRAGMA integrity_check' 2>&1 | head -8 | sed 's/^/     /'
sqlite3 "$WORK/economy.db" ".recover" 2>/dev/null | sqlite3 "$BK/recovered.db" >/dev/null 2>&1
if ! sqlite3 "$BK/recovered.db" 'SELECT 1 FROM balances LIMIT 1' >/dev/null 2>&1; then
  # Ubuntu's sqlite3 can't always .recover: rebuild from a dump instead (every row that can still be read)
  rm -f -- "$BK/recovered.db"
  sqlite3 "$WORK/economy.db" ".dump" 2>/dev/null | sqlite3 "$BK/recovered.db" >/dev/null 2>&1
fi
REC="$(sqlite3 "$BK/recovered.db" 'PRAGMA integrity_check' 2>&1 | head -1)"
echo "   Repaired copy check: $REC"
echo "4. Rows (current / repaired / copy from the move):"
echo "   now:      $(counts "$WORK/economy.db")"
echo "   repaired: $(counts "$BK/recovered.db")"
if [ -n "$MOVE" ]; then T="$(mktemp -d)"; cp -a "$MOVE"* "$T"/; echo "   move:     $(counts "$T/economy.db")"; echo "   (move copy check: $(sqlite3 "$T/economy.db" 'PRAGMA integrity_check' 2>&1 | head -1))"; rm -rf -- "$T"; fi
USE=""
if [ "$REC" = ok ] && [ "$(sqlite3 "$BK/recovered.db" 'SELECT COUNT(*) FROM balances' 2>/dev/null || echo 0)" -gt 0 ]; then
  USE="$BK/recovered.db"; echo "5. Using the repaired database (keeps everything since the move)."
elif [ -n "$MOVE" ]; then
  read -r -p "5. The repair didn't work. Use the copy from the move instead? Changes since the move are lost. (yes/no) " ok </dev/tty
  [ "$ok" = yes ] && { T2="$BK/move"; mkdir -p "$T2"; cp -a "$MOVE"* "$T2"/; sqlite3 "$T2/economy.db" 'PRAGMA wal_checkpoint(TRUNCATE)' >/dev/null; USE="$T2/economy.db"; }
fi
if [ -z "$USE" ]; then echo "Nothing was changed. The server is starting again with the same file. Send this output to Claude."; systemctl start galaxysmp; exit 1; fi
rm -f -- "$DB-wal" "$DB-shm"
cp "$USE" "$DB"
chown "$SVC_USER:$SVC_USER" "$DB"
echo "   In place: $(sqlite3 "file:$DB?mode=ro" 'PRAGMA integrity_check' 2>&1 | head -1)"
systemctl start galaxysmp
echo "Done. The old files are kept in $BK. Send this output to Claude."
EOF
chmod 755 /usr/local/bin/gsmp-dbfix

# Hourly copies of economy.db (money, plots, homes, shops...): the nightly plugin backup saves only the world.
# Uses SQLite's own backup (safe while the server runs), checks every copy, and never lets a bad copy push out good ones.
mkdir -p "$BASE/db-hourly"; chown "$SVC_USER:$SVC_USER" "$BASE/db-hourly"
cat > /usr/local/bin/gsmp-dbsave <<'EOF'
#!/usr/bin/env bash
# Runs as the server's user (so SQLite never leaves root-owned files next to economy.db).
# Keeps: the 48 newest good hourly copies, plus the first good copy of each day for 14 days. Bad copies go to bad/ (newest 5).
set -uo pipefail
BASE=/srv/galaxysmp; S="$BASE/server"; D="$BASE/db-hourly"
mkdir -p "$D/hourly" "$D/daily" "$D/bad"
DB="$(find "$S/plugins" -name economy.db 2>/dev/null | head -1)"
[ -n "$DB" ] || { echo "economy.db wasn't found"; exit 0; }
STAMP="$(date +%Y%m%d-%H%M%S)"; DAY="${STAMP%%-*}"
TMP="$D/.saving-$STAMP.db"; rm -f -- "$TMP"
if ! sqlite3 "$DB" ".timeout 20000" ".backup '$TMP'" 2>"$D/.err"; then
  echo "WARNING: economy.db could not be copied: $(head -c 300 "$D/.err"). Older good copies are untouched. Run: gsmp check"; rm -f -- "$TMP"; exit 1
fi
CHECK="$(sqlite3 "$TMP" 'PRAGMA integrity_check' 2>&1 | head -1)"
BAL="$(sqlite3 "$TMP" 'SELECT COUNT(*) FROM balances' 2>/dev/null || echo 0)"
if [ "$CHECK" != ok ] || [ "${BAL:-0}" -lt 1 ]; then
  mv -- "$TMP" "$D/bad/economy-$STAMP.db"
  ls -1t "$D/bad"/economy-*.db 2>/dev/null | tail -n +6 | xargs -r rm -f --
  echo "WARNING: economy.db failed its check ($CHECK, balances=$BAL). Kept in $D/bad. Older good copies are untouched. Run: gsmp check"
  exit 1
fi
mv -- "$TMP" "$D/hourly/economy-$STAMP.db"
[ -e "$D/daily/economy-$DAY.db" ] || cp -- "$D/hourly/economy-$STAMP.db" "$D/daily/economy-$DAY.db"
ls -1t "$D/hourly"/economy-*.db | tail -n +49 | xargs -r rm -f --
ls -1t "$D/daily"/economy-*.db | tail -n +15 | xargs -r rm -f --
echo "economy.db saved: $D/hourly/economy-$STAMP.db (check ok, balances=$BAL)"
EOF
chmod 755 /usr/local/bin/gsmp-dbsave
cat > /etc/systemd/system/galaxysmp-dbsave.service <<UNIT
[Unit]
Description=GalaxySMP hourly copy of economy.db
[Service]
Type=oneshot
User=$SVC_USER
Nice=10
ExecStart=/usr/local/bin/gsmp-dbsave
UNIT
cat > /etc/systemd/system/galaxysmp-dbsave.timer <<UNIT
[Unit]
Description=GalaxySMP hourly copy of economy.db
[Timer]
OnCalendar=hourly
RandomizedDelaySec=120
Persistent=true
[Install]
WantedBy=timers.target
UNIT

# gsmp dbrestore: lists the saved copies, or puts one back (the current file is saved first).
cat > /usr/local/bin/gsmp-dbrestore <<'EOF'
#!/usr/bin/env bash
set -uo pipefail
BASE=/srv/galaxysmp; S="$BASE/server"; D="$BASE/db-hourly"; SVC_USER=galaxysmp
[ "$(id -u)" = 0 ] || { echo "Run it as: gsmp dbrestore"; exit 1; }
counts() { for t in balances plots homes ah cars; do printf '%s=%s ' "$t" "$(sqlite3 "file:$1?mode=ro" "SELECT COUNT(*) FROM $t" 2>/dev/null || echo -)"; done; }
if [ -z "${1:-}" ]; then
  echo "Saved copies of economy.db (newest first). Restore one with: gsmp dbrestore <name>"
  for f in $(ls -1t "$D/hourly"/economy-*.db "$D/daily"/economy-*.db 2>/dev/null); do
    printf '  %-32s %s\n' "$(basename "$(dirname "$f")")/$(basename "$f")" "$(counts "$f")"
  done
  exit 0
fi
F="$1"; [ -f "$F" ] || F="$D/$1"; [ -f "$F" ] || F="$D/hourly/$1"
[ -f "$F" ] || { echo "Not found: $1 (run gsmp dbrestore to see the list)"; exit 1; }
C="$(mktemp -d)"; cp -a "$F"* "$C"/ 2>/dev/null; FCHK="$(sqlite3 "$C/$(basename "$F")" 'PRAGMA integrity_check' 2>&1 | head -1)"; rm -rf -- "$C"
[ "$FCHK" = ok ] || { echo "That copy doesn't pass its check. Pick another."; exit 1; }
DB="$(find "$S/plugins" -name economy.db 2>/dev/null | head -1)"
[ -n "$DB" ] || DB="$S/plugins/galaxylink/economy.db"
echo "Restore $F"
echo "  that copy: $(counts "$F")"
[ -f "$DB" ] && echo "  now:       $(counts "$DB")"
read -r -p "Everything since that copy is lost (the current file is saved first). Restore it? (yes/no) " ok </dev/tty
[ "$ok" = yes ] || { echo "Nothing was changed."; exit 0; }
systemctl stop galaxysmp
for i in $(seq 1 60); do pgrep -u "$SVC_USER" -x bedrock_server >/dev/null || break; sleep 1; done
BK="$BASE/db-backup-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$BK"; cp -a "$DB"* "$BK"/ 2>/dev/null
rm -f -- "$DB-wal" "$DB-shm"
R="$(mktemp -d)"; cp -a "$F"* "$R"/ 2>/dev/null; sqlite3 "$R/$(basename "$F")" ".backup '$R/restore.db'" || { echo "Couldn't read that copy. Nothing else changed; starting the server."; systemctl start galaxysmp; exit 1; }
cp -- "$R/restore.db" "$DB"; rm -rf -- "$R"; chown "$SVC_USER:$SVC_USER" "$DB"
echo "In place: $(sqlite3 "file:$DB?mode=ro" 'PRAGMA integrity_check' 2>&1 | head -1). The old file is kept in $BK."
systemctl start galaxysmp && echo "Server started."
EOF
chmod 755 /usr/local/bin/gsmp-dbrestore

# gsmp dbcompare: read-only. Compares the live economy.db with the clean copy made at the move, table by table and row by row.
# Prints only counts, column names and which side is newer: no money amounts, names or other values.
cat > /usr/local/bin/gsmp-dbcompare <<'EOF'
#!/usr/bin/env bash
set -uo pipefail
BASE=/srv/galaxysmp; S="$BASE/server"; SVC_USER=galaxysmp
[ "$(id -u)" = 0 ] || { echo "Run it as: gsmp dbcompare"; exit 1; }
LIVE="$(find "$S/plugins" -name economy.db 2>/dev/null | head -1)"
MOVE="${1:-$(find "$BASE/import/plugins" -name economy.db 2>/dev/null | head -1)}"
[ -n "$LIVE" ] && [ -f "$MOVE" ] || { echo "Need both the live economy.db and the move copy ($MOVE)."; exit 1; }
T="$(mktemp -d)"; chown "$SVC_USER" "$T"; trap 'rm -rf -- "$T"' EXIT
# consistent snapshots, without touching the originals
sudo -u "$SVC_USER" sqlite3 "$LIVE" ".timeout 20000" ".backup '$T/live.db'" || { echo "Couldn't read the live economy.db"; exit 1; }
mkdir "$T/m"; cp -a "$MOVE"* "$T/m"/; sqlite3 "$T/m/economy.db" ".backup '$T/move.db'"
python3 - "$T/live.db" "$T/move.db" <<'PY'
import sqlite3, sys
live, move = sqlite3.connect(sys.argv[1]), sqlite3.connect(sys.argv[2])
for name, db in (("live", live), ("move copy", move)):
    print(f"{name:10}: integrity {db.execute('PRAGMA integrity_check').fetchone()[0]}")
TIME = ("updated", "updated_at", "ts", "time", "at", "created", "created_at", "last", "last_seen", "modified", "when_ts")
tabs = lambda db: {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
lt, mt = tabs(live), tabs(move)
if lt - mt: print("Tables only on the live server (new since the move):", ", ".join(sorted(lt - mt)))
if mt - lt: print("TABLES MISSING on the live server:", ", ".join(sorted(mt - lt)))
older_total = 0
print(f"\n{'table':22} {'same':>6} {'added':>6} {'GONE':>6} {'changed':>8}  {'newer':>6} {'OLDER':>6}  columns changed")
for t in sorted(lt & mt):
    cols = [r[1] for r in move.execute(f'PRAGMA table_info("{t}")')]
    lcols = [r[1] for r in live.execute(f'PRAGMA table_info("{t}")')]
    common = [c for c in cols if c in lcols]
    q = ", ".join(f'"{c}"' for c in common)
    # match rows by their primary key (row numbers can change when a database is rebuilt); no key: whole-row match
    pk = [r[1] for r in sorted(move.execute(f'PRAGMA table_info("{t}")'), key=lambda r: r[5]) if r[5] and r[1] in common]
    idx = [common.index(c) for c in pk]
    def rows(db):
        out = {}
        for r in db.execute(f'SELECT {q} FROM "{t}"'):
            k = tuple(r[i] for i in idx) if idx else r
            while k in out and not idx: k = k + (None,)
            out[k] = r
        return out
    try:
        L, M = rows(live), rows(move)
    except sqlite3.Error as e:
        print(f"{t:22} couldn't read: {e}"); continue
    same = added = gone = changed = newer = older = 0; ccols = set(); gone_ids = []; older_ids = []
    tcol = next((common.index(c) for c in TIME if c in common), None)
    for k, mv in M.items():
        lv = L.get(k)
        if lv is None: gone += 1; gone_ids.append(k); continue
        if lv == mv: same += 1; continue
        changed += 1
        ccols.update(common[i] for i in range(len(common)) if lv[i] != mv[i])
        if tcol is not None:
            try:
                a, b = float(lv[tcol] or 0), float(mv[tcol] or 0)
                if a > b: newer += 1
                elif a < b: older += 1; older_ids.append(k)
            except (TypeError, ValueError): pass
    added = len(set(L) - set(M))
    older_total += older
    if gone or added or changed:
        nt = "" if tcol is not None else "  (no time column)"
        print(f"{t:22} {same:6} {added:6} {gone:6} {changed:8}  {newer:6} {older:6}  {', '.join(sorted(ccols))}{nt}")
print("\nTables not listed are identical to the move copy.")
print("added/changed with 'newer' = normal play since the move. GONE or OLDER rows = possibly rolled back: send this to Claude.")
PY
EOF
chmod 755 /usr/local/bin/gsmp-dbcompare

cat > /usr/local/bin/gsmp-check <<'EOF'
#!/usr/bin/env bash
# What's on this server now: compare the numbers with the old server / the website.
S=/srv/galaxysmp/server
lvl="$(grep '^level-name=' "$S/server.properties" | cut -d= -f2-)"
echo "Server running : $(systemctl is-active galaxysmp)"
echo "World          : worlds/$lvl  ($(du -sh "$S/worlds/$lvl" 2>/dev/null | cut -f1 || echo MISSING))"
echo "Allowlist      : $(python3 -c "import json;print(len(json.load(open('$S/allowlist.json'))))" 2>/dev/null || echo 0) players"
echo "Operators      : $(python3 -c "import json;print(sum(1 for p in json.load(open('$S/permissions.json')) if p.get('permission')=='operator'))" 2>/dev/null || echo 0)"
echo "Plugins        : $(ls "$S/plugins"/*.whl 2>/dev/null | xargs -rn1 basename | tr '\n' ' ')"
db="$(find "$S/plugins" -name economy.db 2>/dev/null | head -1)"
if [ -n "$db" ]; then
  for t in balances plots homes shop_chests ah warps cars; do
    printf '%-15s: %s\n' "$t" "$(sqlite3 "file:$db?mode=ro" "SELECT COUNT(*) FROM $t" 2>/dev/null || echo '-')"
  done
else
  echo "economy.db     : MISSING (money, plots and shops would start empty)"
fi
echo "Network        : $(grep -E '^(server-port|server-udp-ports|transport)=' "$S/server.properties" | tr '\n' ' ')"
[ -n "$db" ] && echo "economy.db     : $(sudo -u galaxysmp sqlite3 "$db" 'PRAGMA integrity_check' 2>&1 | head -3 | tr '\n' ' ')"
since="$(systemctl show galaxysmp -p ActiveEnterTimestamp --value)"
bad="$(journalctl -u galaxysmp --since "${since:-today}" --no-pager -o cat 2>/dev/null | grep -ci 'malformed\|DatabaseError\|Error occurred when enabling')"
echo "DB errors      : $bad since the last start${bad:+$( [ "$bad" != 0 ] && echo '  <- send gsmp log output to Claude')}"
echo "Settings       : $(grep -E '^(gamemode|difficulty|max-players|level-name)=' "$S/server.properties" | tr '\n' ' ')"
echo "economy copies : $(ls -1 /srv/galaxysmp/db-hourly/hourly/economy-*.db 2>/dev/null | wc -l) hourly, newest $(ls -1t /srv/galaxysmp/db-hourly/hourly/economy-*.db 2>/dev/null | head -1 | xargs -r basename)$( [ -n "$(ls /srv/galaxysmp/db-hourly/bad 2>/dev/null)" ] && echo '  (some copies FAILED their check: tell Claude)')"
EOF
chmod 755 /usr/local/bin/gsmp-check

# The old file manager (File Browser + Caddy at files.galaxymc.us) is kept only where it's already installed, as a fallback
# until "Remove the old site" is pressed in galaxymc.us/console. New servers and removed ones never get it back:
# files and add-ons go through galaxymc.us/console > Files and Install.
OLD_SITE=0; [ -f /etc/systemd/system/galaxysmp-files.service ] && OLD_SITE=1
FB_NEW=0; FB_PASS_FILE=/root/galaxysmp-files-password.txt
if [ "$OLD_SITE" = 1 ]; then
say "Installing File Browser ($FILES_DOMAIN)"
if ! command -v filebrowser >/dev/null; then
  curl -fsSL https://raw.githubusercontent.com/filebrowser/get/master/get.sh | bash
fi
FB_DB="$BASE/filebrowser.db"
systemctl stop galaxysmp-files 2>/dev/null || true   # File Browser locks its database while it runs
if [ ! -f "$FB_DB" ]; then
  filebrowser config init -d "$FB_DB" >/dev/null 2>&1
  filebrowser config set -d "$FB_DB" --address 127.0.0.1 --port 8080 --root "$SERVER" --branding.name "GalaxySMP files" >/dev/null 2>&1
fi
if [ ! -s "$FB_PASS_FILE" ]; then
  FB_NEW=1
  FB_PASS="$(python3 -c 'import secrets; a="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"; print("".join(secrets.choice(a) for _ in range(16)))')"
  if filebrowser users find owner -d "$FB_DB" >/dev/null 2>&1; then
    filebrowser users update owner --password "$FB_PASS" -d "$FB_DB" >/dev/null 2>&1
  else
    filebrowser users add owner "$FB_PASS" --perm.admin -d "$FB_DB" >/dev/null 2>&1
  fi
  echo "$FB_PASS" > "$FB_PASS_FILE"; chmod 600 "$FB_PASS_FILE"
fi
chown "$SVC_USER:$SVC_USER" "$FB_DB"
cat > /etc/systemd/system/galaxysmp-files.service <<EOF
[Unit]
Description=GalaxySMP File Browser
After=network.target

[Service]
User=$SVC_USER
Group=$SVC_USER
ExecStart=$(command -v filebrowser) -d $FB_DB
Restart=always

[Install]
WantedBy=multi-user.target
EOF

say "Installing Caddy (HTTPS for $FILES_DOMAIN)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q && apt-get -y -q install caddy
fi
cat > /etc/caddy/Caddyfile <<EOF
$FILES_DOMAIN {
	request_body {
		max_size 2GB
	}
	reverse_proxy 127.0.0.1:8080
}
EOF

fi

say "Opening the firewall for SSH, the website files and Bedrock"
ufw allow OpenSSH >/dev/null
if [ "$OLD_SITE" = 1 ]; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi
ufw allow 19132/udp >/dev/null
ufw allow 19133/udp >/dev/null
# Bedrock 1.26+ (NetherNet) does its first handshake over TCP on the same port: without these, joins fail with "Terracotta".
ufw allow 19132/tcp >/dev/null
ufw allow 19133/tcp >/dev/null
ufw --force enable >/dev/null

say "Starting everything"
systemctl daemon-reload
if [ "$OLD_SITE" = 1 ]; then
  systemctl enable --now galaxysmp-files >/dev/null
  systemctl enable caddy >/dev/null && systemctl restart caddy
fi
systemctl enable --now galaxysmp-dbsave.timer >/dev/null
systemctl start --no-block galaxysmp-dbsave.service || true   # first copy right away
# Older setups stopped the server the hard way: stop a running one cleanly (Ctrl+C) before it restarts with the new service.
if pgrep -u "$SVC_USER" -x bedrock_server >/dev/null; then
  pkill -INT -u "$SVC_USER" -f "$BASE/venv/bin/endstone" || true
  for i in $(seq 1 90); do pgrep -u "$SVC_USER" -x bedrock_server >/dev/null || break; sleep 1; done
fi
if [ "$KEEP_STOPPED" = 1 ]; then
  systemctl enable galaxysmp >/dev/null; echo "The game server was stopped, so it stays stopped. Start it with: gsmp start"
else
  systemctl enable galaxysmp >/dev/null && systemctl restart galaxysmp
fi

IP="$(curl -fsS4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
FILES_LOGIN=""
if [ "$OLD_SITE" = 0 ]; then :
elif [ "$FB_NEW" = 1 ]; then
  FILES_LOGIN="owner / $(cat "$FB_PASS_FILE")
  WRITE DOWN THE FILES PASSWORD NOW. It's only shown this once (also saved in $FB_PASS_FILE)."
else
  FILES_LOGIN="owner / (unchanged; it's in $FB_PASS_FILE: sudo cat $FB_PASS_FILE)"
fi
if ls "$SERVER/plugins"/endstone_galaxylink-*.whl >/dev/null 2>&1; then
  NEXT="GalaxyLink: $(ls "$SERVER/plugins"/endstone_galaxylink-*.whl | xargs -n1 basename | tr '\n' ' ')
  To update it: galaxymc.us/console > Install (or Files: upload the new .whl to "plugins", delete the old one, restart)
  Check everything with: gsmp check (or the console's Check button)"
else
  NEXT="The server is downloading Bedrock now (about a minute).
  Wait until the old server closes before you upload the GalaxyLink .whl
  (galaxymc.us/console > Install): both servers would report to galaxymc.us."
fi
cat <<EOF

=====================================================================
  GalaxySMP setup is done.

  Server address : $IP   port 19132   (play.galaxymc.us)
  Console        : https://galaxymc.us/console   (Files, Install, Check)
$( [ -n "$FILES_LOGIN" ] && printf '  Old file site  : https://%s   login %s\n' "$FILES_DOMAIN" "$FILES_LOGIN")

  $NEXT
=====================================================================
EOF
}

main "$@"
