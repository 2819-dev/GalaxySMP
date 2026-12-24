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
#   - The "gsmp" command: gsmp cmd <command> | gsmp log | gsmp restart | gsmp update | gsmp status
#
# World backups are already made every night by the GalaxyLink plugin and kept on galaxymc.us,
# so restoring the old world is done from Control Panel > Server control > Backups.
#
# Safe to run again: it keeps the world, settings, plugins and the File Browser password.
set -euo pipefail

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
  debian-keyring debian-archive-keyring apt-transport-https gnupg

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
  *)       echo "gsmp cmd <command> | log | status | restart | stop | start | update [version]" ;;
esac
EOF
chmod 755 /usr/local/bin/gsmp

say "Installing File Browser ($FILES_DOMAIN)"
if ! command -v filebrowser >/dev/null; then
  curl -fsSL https://raw.githubusercontent.com/filebrowser/get/master/get.sh | bash
fi
FB_DB="$BASE/filebrowser.db"
FB_PASS_FILE=/root/galaxysmp-files-password.txt
if [ ! -f "$FB_DB" ]; then
  FB_PASS="$(tr -dc 'A-HJ-NP-Za-km-z2-9' < /dev/urandom | head -c 16)"
  filebrowser config init -d "$FB_DB" >/dev/null
  filebrowser config set -d "$FB_DB" --address 127.0.0.1 --port 8080 --root "$SERVER" --branding.name "GalaxySMP files" >/dev/null
  filebrowser users add owner "$FB_PASS" --perm.admin -d "$FB_DB" >/dev/null
  echo "$FB_PASS" > "$FB_PASS_FILE"; chmod 600 "$FB_PASS_FILE"
  chown "$SVC_USER:$SVC_USER" "$FB_DB"
fi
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
  Files login    : owner / $(cat "$FB_PASS_FILE" 2>/dev/null || echo "(unchanged, see $FB_PASS_FILE)")

  WRITE DOWN THE FILES PASSWORD NOW. It's also saved in $FB_PASS_FILE.

  The server is downloading Bedrock now (about a minute).
  Wait until the old server closes before you upload the GalaxyLink .whl
  into the "plugins" folder: both servers would report to galaxymc.us.
  Then restart with: gsmp restart
=====================================================================
EOF
