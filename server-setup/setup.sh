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
#   - File Browser at https://files.galaxymc.us (behind Caddy, which gets the HTTPS certificate) so the
#     owner can upload the GalaxyLink plugin and edit files from a phone, like the BisectHosting file manager.
#   - A firewall (SSH, web, Bedrock UDP 19132/19133), 2 GB of swap on small plans, automatic security updates.
#   - The "gsmp" command: gsmp cmd <command> | log | restart | update | status | import [--test] | check
#     (gsmp import copies the whole old BisectHosting server here over SFTP; gsmp check shows what arrived)
#
# World backups are already made every night by the GalaxyLink plugin and kept on galaxymc.us,
# so restoring the old world is done from Control Panel > Server control > Backups.
#
# Safe to run again: it keeps the world, settings, plugins and the File Browser password.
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
cat > /etc/systemd/system/galaxysmp.service <<EOF
[Unit]
Description=GalaxySMP (Endstone Bedrock server)
After=network-online.target
Wants=network-online.target

[Service]
User=$SVC_USER
Group=$SVC_USER
WorkingDirectory=$BASE
# Commands typed with "gsmp cmd" are added to console.in and reach the server console.
ExecStart=/bin/sh -c 'tail -n0 -F $BASE/console.in 2>/dev/null | $BASE/venv/bin/endstone -s $SERVER -y --no-interactive'
# A clean stop: "stop" saves the world first.
ExecStop=/bin/sh -c 'echo stop >> $BASE/console.in; for i in \$\$(seq 1 60); do kill -0 \${MAINPID} 2>/dev/null || exit 0; pgrep -u $SVC_USER -x bedrock_server >/dev/null || exit 0; sleep 1; done'
TimeoutStopSec=90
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
  *)       echo "gsmp cmd <command> | log | status | restart | stop | start | update [version] | import [--test] | check" ;;
esac
EOF
chmod 755 /usr/local/bin/gsmp

# gsmp import: copies the old server (BisectHosting) here over SFTP. gsmp check: shows what arrived.
cat > /usr/local/bin/gsmp-import <<'EOF'
#!/usr/bin/env bash
# Copies the whole old server folder from BisectHosting (SFTP) into this server, then starts it.
#   gsmp import --test   practice run: everything except the plugin .whl files, so nothing reports to galaxymc.us
#   gsmp import          the real move: run it only after the old server is STOPPED in the BisectHosting panel
# Comes over unchanged: the world (map, player inventories, game rules and experiments live in level.dat), the plugin's
# data folder (economy.db: money, plots, homes, shops, auction house, cars... and its config), allowlist.json,
# permissions.json (operators), server.properties, endstone.toml, add-on packs, plugins.
# Changed on purpose in server.properties: the ports (19132/19133, Bisect used its own port) and allow-list/online-mode on.
# Left out: the Bedrock program and Mojang's own packs (this server has its own, newer copies), logs, old backup zips.
set -euo pipefail
BASE=/srv/galaxysmp; SERVER="$BASE/server"; SVC_USER=galaxysmp
TEST=0; [ "${1:-}" = --test ] && TEST=1
[ "$(id -u)" = 0 ] || { echo "Run it as: gsmp import"; exit 1; }
if [ $TEST = 0 ]; then
  echo "This is the REAL move. The old server must be STOPPED in the BisectHosting panel first,"
  echo "or both servers would report to galaxymc.us at the same time."
  read -r -p "Is the BisectHosting server stopped? (yes/no) " ok </dev/tty
  [ "$ok" = yes ] || { echo "Nothing was changed."; exit 1; }
fi
echo "Find these in the BisectHosting panel under SFTP details (or Settings > SFTP)."
read -r -p "SFTP address (e.g. sftp://xyz.bisecthosting.com:2022): " ADDR </dev/tty
read -r -p "SFTP username: " USERN </dev/tty
read -r -s -p "SFTP password (it doesn't show while you type): " PASS </dev/tty; echo
ADDR="${ADDR#sftp://}"; HOST="${ADDR%%:*}"; PORT=22; [ "$HOST" != "$ADDR" ] && PORT="${ADDR##*:}"
STAMP="$(date +%Y%m%d-%H%M)"; STAGE="$BASE/import-$STAMP"; mkdir -p "$STAGE"
X="-x '(^|/)(behavior|resource)_packs/(vanilla|chemistry|experimental|editor)[^/]*/'"
X="$X -x '(^|/)(definitions|backups|logs|crash_reports|\.cache|\.local|\.venv|venv)/'"
X="$X -x '(^|/)bedrock_server[^/]*\$' -x '\.so(\.[0-9]+)*\$' -x '(^|/)(release-notes\.txt|bedrock_server_how_to\.html)\$'"
[ $TEST = 1 ] && X="$X -x '(^|/)plugins/[^/]+\.whl\$'"
echo "Copying from $HOST (a big world can take 10+ minutes)..."
export LFTP_PASSWORD="$PASS"
lftp -e "set sftp:auto-confirm yes; set net:max-retries 3; set net:timeout 30; open --env-password -u '$USERN' -p $PORT sftp://$HOST; mirror --parallel=4 --verbose=1 $X . '$STAGE'; bye"
unset LFTP_PASSWORD
FOUND="$(find "$STAGE" -maxdepth 3 -name server.properties -printf '%d %p\n' | sort -n | head -1 | cut -d' ' -f2-)"
[ -n "$FOUND" ] || { echo "No server.properties came over, so this isn't the server folder. Nothing was changed. (Copy kept in $STAGE)"; exit 1; }
ROOT="$(dirname "$FOUND")"
[ -d "$ROOT/worlds" ] || { echo "No worlds folder came over. Nothing was changed. (Copy kept in $STAGE)"; exit 1; }
echo "Stopping this server and putting the old server's files in place..."
systemctl stop galaxysmp
tar -C "$BASE" -czf "$BASE/server-before-import-$STAMP.tgz" --exclude='server/bedrock_server' server 2>/dev/null || true
rsync -a "$ROOT"/ "$SERVER"/
P="$SERVER/server.properties"
for kv in server-port=19132 server-portv6=19133 allow-list=true online-mode=true; do
  k="${kv%%=*}"; if grep -q "^$k=" "$P"; then sed -i "s/^$k=.*/$kv/" "$P"; else echo "$kv" >> "$P"; fi
done
chown -R "$SVC_USER:$SVC_USER" "$BASE"
systemctl start galaxysmp
echo; echo "Done. The copy is also kept in $STAGE."
[ $TEST = 1 ] && echo "Practice run: no plugin, so nothing reports to galaxymc.us. The real move later copies everything again."
echo "Wait a minute, then run: gsmp check"
EOF
chmod 755 /usr/local/bin/gsmp-import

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
echo "Settings       : $(grep -E '^(gamemode|difficulty|max-players|level-name)=' "$S/server.properties" | tr '\n' ' ')"
EOF
chmod 755 /usr/local/bin/gsmp-check

say "Installing File Browser ($FILES_DOMAIN)"
if ! command -v filebrowser >/dev/null; then
  curl -fsSL https://raw.githubusercontent.com/filebrowser/get/master/get.sh | bash
fi
FB_DB="$BASE/filebrowser.db"
FB_PASS_FILE=/root/galaxysmp-files-password.txt
systemctl stop galaxysmp-files 2>/dev/null || true   # File Browser locks its database while it runs
if [ ! -f "$FB_DB" ]; then
  filebrowser config init -d "$FB_DB" >/dev/null 2>&1
  filebrowser config set -d "$FB_DB" --address 127.0.0.1 --port 8080 --root "$SERVER" --branding.name "GalaxySMP files" >/dev/null 2>&1
fi
if [ ! -s "$FB_PASS_FILE" ]; then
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

say "Opening the firewall for SSH, the website files and Bedrock"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 19132/udp >/dev/null
ufw allow 19133/udp >/dev/null
ufw --force enable >/dev/null

say "Starting everything"
systemctl daemon-reload
systemctl enable --now galaxysmp-files >/dev/null
systemctl enable caddy >/dev/null && systemctl restart caddy
systemctl enable galaxysmp >/dev/null && systemctl restart galaxysmp

IP="$(curl -fsS4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
cat <<EOF

=====================================================================
  GalaxySMP setup is done.

  Server address : $IP   port 19132   (play.galaxymc.us once the DNS is set)
  Files          : https://$FILES_DOMAIN   (http://$IP is NOT used)
  Files login    : owner / $(cat "$FB_PASS_FILE")

  WRITE DOWN THE FILES PASSWORD NOW. It's also saved in $FB_PASS_FILE.

  The server is downloading Bedrock now (about a minute).
  Wait until the old server closes before you upload the GalaxyLink .whl
  into the "plugins" folder: both servers would report to galaxymc.us.
  Then restart with: gsmp restart
=====================================================================
EOF
}

main "$@"
