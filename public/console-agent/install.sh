#!/usr/bin/env bash
# Links this server to the console page at https://galaxymc.us/console (or updates the helper, when run without a code).
#   curl -fsSL https://console.galaxymc.us/install | sudo bash -s -- CODE
# Installs one small service (galaxysmp-console) that connects out to the website. It opens no port, doesn't touch the
# game server and doesn't restart it. Safe to run again.
set -Eeuo pipefail
main() {
  CODE="${1:-}"
  CONF=/etc/galaxysmp-console.json
  DIR=/usr/local/lib/galaxysmp-console
  die() { printf '\n\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }
  [ "$(id -u)" = 0 ] || die "Copy the whole command from the console page, with sudo in it."
  [ -d /srv/galaxysmp/server ] && [ -x /usr/local/bin/gsmp ] || die "GalaxySMP isn't set up on this machine. Run this on the game server."
  [ -n "$CODE" ] || [ -s "$CONF" ] || die "The code is missing. Copy the whole command from https://galaxymc.us/console"
  export DEBIAN_FRONTEND=noninteractive
  if ! /usr/bin/python3 -c 'import websockets' 2>/dev/null; then
    echo "Installing what the console needs..."
    apt-get update -q >/dev/null && apt-get -y -q install python3-websockets >/dev/null </dev/null || die "Installing python3-websockets didn't work. Try again in a minute."
  fi
  TMP="$(mktemp)"
  curl -fsSL https://console.galaxymc.us/agent.py -o "$TMP" || die "The download didn't work. Try again in a minute."
  /usr/bin/python3 -c 'import sys; compile(open(sys.argv[1]).read(), "agent.py", "exec")' "$TMP" || die "The download was incomplete. Try again."
  mkdir -p "$DIR"
  install -o root -g root -m 755 "$TMP" "$DIR/agent.py"; rm -f "$TMP"
  if [ -n "$CODE" ]; then /usr/bin/python3 "$DIR/agent.py" pair "$CODE" || die "The server wasn't linked. Get a new command at https://galaxymc.us/console"; fi
  cat > /etc/systemd/system/galaxysmp-console.service <<UNIT
[Unit]
Description=GalaxySMP console helper (galaxymc.us/console)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/python3 $DIR/agent.py
Restart=always
RestartSec=5
# A tool that is still running (installing, restoring) finishes even if this helper restarts.
KillMode=process
StateDirectory=galaxysmp-console
StateDirectoryMode=0700

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable galaxysmp-console >/dev/null 2>&1
  systemctl restart galaxysmp-console
  printf '\n\033[1;32mDone. Go back to https://galaxymc.us/console: your server shows up there now.\033[0m\nYou can close this window.\n'
}
main "$@"
