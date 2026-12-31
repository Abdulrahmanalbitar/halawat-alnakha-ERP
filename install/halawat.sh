#!/bin/sh
# The company's server on a machine of its own with Ubuntu or Debian.
#
#   sudo sh halawat.sh install erp.example.com [code]
#
# installs it with a certificate for that address, which has to point to this machine. The code is for the first set-up, 12 letters
# or digits at least. Without one the server makes its own and prints it at the end. After that this file is a command:
#
#   sudo halawat update             brings the newest version, and goes back by itself if that one does not start. The manager can
#                                   ask for it on the screen as well: Settings, then Safety
#   sudo halawat back               goes back to the version before
#   sudo halawat status             which version runs, and since when
#   sudo halawat log                what the server said lately
#   sudo halawat copies [where]     where a closed copy goes each night: a folder, or an address that takes files with PUT. An
#                                   address can be given on the screen as well
#   sudo halawat password <login>   a new first password, when nobody can enter any more
#   sudo halawat code-off <login>   takes the second step off an account whose phone is lost
#   sudo halawat open <copy>        starts from a closed copy, on a new machine. It asks for the key
set -eu
umask 022

PLACE=/opt/halawat
DATA=/var/lib/halawat
SETTINGS=/etc/halawat.env
UNITS=/etc/systemd/system
PORT=8080
# Where the program comes from. A machine that was installed from another place stays with it
HOME_OF_IT=https://abdulrahmanalbitar.github.io/halawat-alnakha-ERP/server/halawat-server.tar.gz
SOURCE=${SOURCE:-$(sed -n 's/^SOURCE=//p' "$SETTINGS" 2>/dev/null || true)}
SOURCE=${SOURCE:-$HOME_OF_IT}

fail() {
  echo "$*" >&2
  exit 1
}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# One at a time: the manager on the screen, and somebody on the machine itself
alone() {
  mkdir -p "$PLACE"
  exec 9> "$PLACE/lock"
  flock -n 9 || fail 'Something else is being changed on this machine right now. Try again in a minute.'
}

# One setting of the server. An empty one is taken away
setting() {
  (
    umask 077
    { grep -v "^$1=" "$SETTINGS" 2>/dev/null || true; [ -z "$2" ] || echo "$1=$2"; } > "$SETTINGS.new"
  )
  mv "$SETTINGS.new" "$SETTINGS"
}

# On the first day nobody is there to say it again, so a line that breaks does not end it
fetch() { curl -fsSL --retry 9 --retry-all-errors --retry-max-time 300 "$@"; }

# Brings the newest version into a folder of its own, with the exact Node it was tested on
bring() {
  case $SOURCE in
    https://*) fetch "$SOURCE" -o "$work/server.tar.gz" && fetch "$SOURCE.sha256" -o "$work/sum" ;;
    *) cp "$SOURCE" "$work/server.tar.gz" && cp "$SOURCE.sha256" "$work/sum" ;;
  esac
  [ "$(sha256sum < "$work/server.tar.gz" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$work/sum")" ] ||
    fail 'The program did not arrive whole. Try again.'
  mkdir "$work/new"
  tar -xzf "$work/server.tar.gz" -C "$work/new" --no-same-owner
  version=$(cat "$work/new/VERSION")
  case $version in '' | .* | *[!A-Za-z0-9.-]*) fail 'This is not the program.' ;; esac

  # shellcheck disable=SC2034 # x64 and arm64 are read by their names
  read -r node x64 arm64 < "$work/new/NODE"
  case $(uname -m) in
    x86_64) arch=x64 sum=$x64 ;;
    aarch64 | arm64) arch=arm64 sum=$arm64 ;;
    *) fail 'This machine is neither x64 nor arm64.' ;;
  esac
  if [ ! -x "$PLACE/node-$node/node" ]; then
    fetch "https://nodejs.org/dist/$node/node-$node-linux-$arch.tar.xz" -o "$work/node.tar.xz"
    echo "$sum  $work/node.tar.xz" | sha256sum -c --quiet - || fail 'Node did not arrive whole. Try again.'
    mkdir -p "$PLACE/node-$node.new"
    tar -xJf "$work/node.tar.xz" -C "$PLACE/node-$node.new" --no-same-owner --strip-components=2 "node-$node-linux-$arch/bin/node"
    mv "$PLACE/node-$node.new" "$PLACE/node-$node"
  fi

  mkdir -p "$PLACE/versions"
  [ -d "$PLACE/versions/$version" ] || mv "$work/new" "$PLACE/versions/$version"
  chmod 755 "$PLACE/versions/$version"
  ln -sfn "../../node-$node/node" "$PLACE/versions/$version/node"
}

start() {
  systemctl reset-failed halawat 2>/dev/null || true # counts its falls from here
  systemctl start halawat
}

# Waits for the server's first answer: a minute, or until it has fallen three times
answers() {
  n=0
  until [ "$(curl -fsS -m 2 --noproxy 127.0.0.1 "http://127.0.0.1:$PORT/api/health" 2>/dev/null)" = ok ]; do
    n=$((n + 1))
    [ $n -lt 60 ] && [ "$(systemctl show -p NRestarts --value halawat)" -lt 3 ] || return 1
    sleep 1
  done
}

# Puts a version to work. When it does not answer within a minute, the one before it goes on with the books as they were
use() {
  old=$(readlink "$PLACE/current" 2>/dev/null || true)
  systemctl stop halawat 2>/dev/null || true
  rm -rf "$DATA/before"
  if [ -f "$DATA/company.db" ]; then
    mkdir -m 700 "$DATA/before"
    cp -p "$DATA"/company.db* "$DATA/before/"
  fi
  ln -sfn "versions/$1" "$PLACE/current"
  start
  if answers; then
    [ -z "$old" ] || [ "$old" = "versions/$1" ] || echo "$old" > "$PLACE/previous"
    install -m 755 "$PLACE/versions/$1/halawat.sh" /usr/local/sbin/halawat.new
    mv /usr/local/sbin/halawat.new /usr/local/sbin/halawat
    return
  fi
  journalctl -u halawat -n 15 --no-pager >&2
  systemctl stop halawat
  if [ -z "$old" ] || [ "$old" = "versions/$1" ]; then fail 'The system did not start. The lines above say why.'; fi
  if [ -d "$DATA/before" ]; then
    rm -f "$DATA"/company.db*
    cp -p "$DATA/before"/* "$DATA/"
  fi
  ln -sfn "$old" "$PLACE/current"
  if [ -f "$work/halawat.service" ]; then
    cp "$work"/halawat*.* "$UNITS/"
    systemctl daemon-reload
  fi
  start
  answers || fail 'Neither the new version nor the one before it starts. The books are untouched.'
  echo "back $1" > "$PLACE/update"
  fail "Version $1 did not start, so ${old#versions/} works on. Nothing was lost."
}

# The program may write into its own folder and nowhere else, and holds no right on the machine
units() {
  cp "$UNITS"/halawat*.* "$work/" 2>/dev/null || true
  cat > "$UNITS/halawat.service" << END
[Unit]
Description=Halawat Alnakha ERP
After=network-online.target
Wants=network-online.target

[Service]
User=halawat
Group=halawat
EnvironmentFile=$SETTINGS
Environment=DATA=$DATA UPDATES=${SOURCE%/*}/VERSION
ExecStart=$PLACE/current/node $PLACE/current/server.mjs
Restart=always
RestartSec=5
TimeoutStopSec=30
StateDirectory=halawat
StateDirectoryMode=0700
UMask=0077
CapabilityBoundingSet=
AmbientCapabilities=
NoNewPrivileges=yes
LockPersonality=yes
PrivateDevices=yes
PrivateTmp=yes
ProtectClock=yes
ProtectControlGroups=yes
ProtectHome=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectProc=invisible
ProtectSystem=strict
RemoveIPC=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
END
  # It cannot change itself either. When the manager wants the newest version it leaves a mark, and the machine brings that version
  cat > "$UNITS/halawat-update.path" << END
[Unit]
Description=The manager's wish for the newest Halawat Alnakha ERP

[Path]
PathExists=$DATA/update

[Install]
WantedBy=multi-user.target
END
  cat > "$UNITS/halawat-update.service" << END
[Unit]
Description=Brings the newest Halawat Alnakha ERP

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/halawat asked
END
  systemctl daemon-reload
  systemctl enable -q halawat halawat-update.path
}

# Caddy stands in front: it gets the certificate, renews it, and lets nothing through that is not encrypted
front() {
  if ! command -v caddy > /dev/null; then
    apt_get install -yq debian-keyring debian-archive-keyring apt-transport-https gnupg
    fetch https://dl.cloudsmith.io/public/caddy/stable/gpg.key -o "$work/caddy.key"
    gpg --homedir "$work" --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg "$work/caddy.key"
    fetch https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt -o /etc/apt/sources.list.d/caddy-stable.list
    chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
    lists
    apt_get install -yq caddy
  fi
  printf '%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$1" "$PORT" > /etc/caddy/halawat.caddy
  # What came with the package is an example. Anything else belongs to somebody and stays
  if [ ! -f /etc/caddy/Caddyfile ] || grep -q 'The Caddyfile is an easy way to configure' /etc/caddy/Caddyfile; then
    echo 'import halawat.caddy' > /etc/caddy/Caddyfile
  elif ! grep -q '^import halawat.caddy' /etc/caddy/Caddyfile; then
    printf '\nimport halawat.caddy\n' >> /etc/caddy/Caddyfile
  fi
  caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile > "$work/caddy" 2>&1 || fail "$(cat "$work/caddy")"
  systemctl enable -q caddy
  systemctl reload-or-restart caddy
}

# The machines of some hosts come with their own doors closed
doors() {
  if command -v ufw > /dev/null && ufw status | grep -q 'Status: active'; then
    ufw allow 80/tcp > /dev/null
    ufw allow 443/tcp > /dev/null
    return
  fi
  for t in iptables ip6tables; do
    command -v $t > /dev/null && $t -S INPUT 2>/dev/null | grep -Eq 'REJECT|DROP' || continue
    for p in 80 443; do
      $t -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || $t -I INPUT -p tcp --dport $p -j ACCEPT
    done
  done
  if command -v netfilter-persistent > /dev/null; then netfilter-persistent save > /dev/null 2>&1 || true; fi
}

apt_get() { DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=600 "$@"; }
# On its first day a new machine is busy with its own updates, and lets nobody else near the lists meanwhile
lists() {
  n=0
  until apt_get update -q; do
    n=$((n + 1))
    [ $n -lt 40 ] || fail 'The lists of programs do not arrive. Is this machine on the internet?'
    sleep 15
  done
}

# Nobody looks after the machine day by day, so it brings what makes it safer by itself each night, and starts again when one of
# these updates needs that: at 04:30 in Riyadh, where the clock of the machine shows 01:30
care() {
  apt_get install -yq unattended-upgrades
  cat > /etc/apt/apt.conf.d/52halawat << 'END'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Origins-Pattern { "site=dl.cloudsmith.io"; };
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "01:30";
DPkg::Options { "--force-confdef"; "--force-confold"; };
END
}

# Runs one of the server's own commands while it stands still, as the account it runs under
still() {
  systemctl stop halawat
  runuser -u halawat -- env DATA="$DATA" "$PLACE/current/node" "$PLACE/current/server.mjs" "$@" || true
  start
}
installed() { [ -L "$PLACE/current" ] || fail 'The system is not installed here yet.'; }

command=${1:-help}
[ $# -eq 0 ] || shift
[ "$command" = help ] || [ "$(id -u)" = 0 ] || fail 'Say it with sudo in front.'
case $command in
  install)
    site=${1:-}
    case $site in '' | *[!a-z0-9.-]*) fail 'Say the address of the system, such as: sudo sh halawat.sh install erp.example.com' ;; esac
    case ${2:-} in *CODE*) fail 'Put a code of your own in the place of the last word.' ;; esac
    [ -d /run/systemd/system ] && command -v apt-get > /dev/null || fail 'This needs a machine with Ubuntu or Debian.'
    alone
    lists
    apt_get install -yq ca-certificates curl libatomic1 xz-utils # Node needs the third
    id halawat > /dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin halawat
    setting PORT "$PORT"
    setting SITE "https://$site"
    [ -z "${2:-}" ] || setting CODE "$2"
    [ "$SOURCE" = "$HOME_OF_IT" ] || setting SOURCE "$SOURCE"
    bring
    units
    use "$version"
    systemctl start halawat-update.path
    front "$site"
    doors
    care
    echo
    echo "Ready: https://$site"
    journalctl -u halawat -n 30 --no-pager -o cat | grep '^Code for the first set-up' | tail -1 || true
    ;;
  update)
    installed
    alone
    bring
    if [ "$(readlink "$PLACE/current")" = "versions/$version" ]; then
      echo "This is the newest version already: $version"
      exit 0
    fi
    # The unit is part of the program, so it comes with it
    sh "$PLACE/versions/$version/halawat.sh" take "$version"
    ;;
  take)
    installed
    units
    use "$1"
    systemctl start halawat-update.path
    echo "Now at version $1"
    # The last three stay, with the Node of each
    for v in $(ls -1t "$PLACE/versions" | tail -n +4); do
      case "versions/$v" in "$(readlink "$PLACE/current")" | "$(cat "$PLACE/previous" 2>/dev/null)") ;; *) rm -rf "$PLACE/versions/$v" ;; esac
    done
    ;;
  asked)
    installed
    rm -f "$DATA/update"
    echo busy > "$PLACE/update"
    if sh "$0" update; then
      echo ok > "$PLACE/update"
    elif [ "$(cat "$PLACE/update")" = busy ]; then
      echo lost > "$PLACE/update"
    fi
    ;;
  back)
    installed
    alone
    old=$(cat "$PLACE/previous" 2>/dev/null || true)
    [ -n "$old" ] && [ -d "$PLACE/$old" ] || fail 'There is no version before this one.'
    sh "$PLACE/$old/halawat.sh" take "${old#versions/}"
    ;;
  status)
    installed
    echo "Version $(readlink "$PLACE/current" | cut -d/ -f2)"
    systemctl status halawat --no-pager -n 0 || true
    df -h "$DATA" | tail -1
    ;;
  log) journalctl -u halawat -n 60 --no-pager ;;
  copies)
    installed
    if [ $# -eq 0 ]; then
      grep '^COPIES=' "$SETTINGS" || echo 'No closed copy leaves this machine yet.'
      exit 0
    fi
    more=/etc/systemd/system/halawat.service.d
    case $1 in
      https://*) rm -f "$more/copies.conf" ;;
      /*)
        install -d -m 700 -o halawat -g halawat "$1"
        mkdir -p "$more"
        printf '[Service]\nReadWritePaths=%s\n' "$1" > "$more/copies.conf"
        ;;
      *) fail 'Say a folder, from / on, or an address, from https:// on.' ;;
    esac
    setting COPIES "$1"
    systemctl daemon-reload
    systemctl stop halawat
    start
    answers || fail 'The system did not start again. See: sudo halawat log'
    echo 'The first copy goes there now, and one more each night. Settings, then Safety, shows whether it arrived.'
    ;;
  password | code-off)
    installed
    still "$command" "${1:-}"
    ;;
  open)
    installed
    [ -f "${1:-}" ] || fail 'Say which copy to open.'
    printf 'Key of the copies: '
    read -r KEY
    export KEY
    "$PLACE/current/node" "$PLACE/current/server.mjs" open "$1" "$work/company.db" > /dev/null || exit 1
    systemctl stop halawat
    if [ -f "$DATA/company.db" ]; then
      aside=$DATA/set-aside-$(date +%Y%m%d-%H%M%S)
      mkdir -m 700 "$aside"
      mv "$DATA"/company.db* "$aside/"
      echo "What was here before is in $aside"
    fi
    install -m 600 -o halawat -g halawat "$work/company.db" "$DATA/company.db"
    start
    answers || fail 'The system did not start again. See: sudo halawat log'
    echo 'The books are open. Everyone enters as before.'
    ;;
  *) sed -n '2,/^set -eu/{/^#/s/^# \{0,1\}//p;}' "$0" ;;
esac
