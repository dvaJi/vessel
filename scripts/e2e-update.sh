#!/usr/bin/env bash
# `vessel update` with real systemd services and a release server on this machine. Needs root, and a machine
# without Vessel: it uses the documented paths. "New versions" are scripts that run the binary under test.
set -euo pipefail

BIN="$(readlink -f "${1:-dist/vessel}")"
EXE=/usr/local/bin/vessel
LIB=/var/lib/vessel
DB="$LIB/vessel.db"
[ "$(id -u)" = 0 ] || { echo "e2e-update: run this as root" >&2; exit 1; }
for f in "$EXE" "$LIB" /etc/systemd/system/vessel.service /etc/systemd/system/vessel-update.service; do
  [ ! -e "$f" ] || { echo "e2e-update: $f is there already; use another machine" >&2; exit 1; }
done
case "$(uname -m)" in x86_64) ARCH=x64 ;; *) ARCH=arm64 ;; esac

TMP="$(mktemp -d)"
chmod 755 "$TMP"
install -m 0755 "$BIN" "$TMP/real"
SERVER_PID=""
cleanup() {
  # One by one: with a unit that is not there, systemctl does nothing for the others either.
  for u in vessel-update.timer vessel-update.service vessel.service vessel-proxy.service; do systemctl disable --now "$u" >/dev/null 2>&1 || true; done
  rm -rf /etc/systemd/system/vessel.service /etc/systemd/system/vessel-proxy.service /etc/systemd/system/vessel-update.{service,timer,service.d}
  systemctl daemon-reload
  [ -z "$SERVER_PID" ] || kill "$SERVER_PID" 2>/dev/null || true
  rm -rf "$TMP" "$LIB" "$EXE" "$EXE.old"
}
trap cleanup EXIT

fail() { echo "e2e-update: FAIL: $*" >&2; journalctl -u vessel -u vessel-update -n 30 --no-pager >&2 || true; exit 1; }
has() { case "$1" in *"$2"*) ;; *) fail "$3: expected '$2' in: $1" ;; esac; }
up() { systemctl is-active --quiet vessel.service || fail "$1: the daemon does not run"; }
same() { cmp -s "$EXE" "$TMP/real" || fail "$1: the binary was changed"; }
reset() { rm -f "$EXE"; install -m 0755 "$TMP/real" "$EXE"; systemctl reset-failed vessel; systemctl restart vessel; }

SCHEMA="$("$BIN" version | sed 's/.*"schema_version":\([0-9]*\).*/\1/')"
release() { # VERSION SCHEMA what `daemon` does first
  local d="$TMP/www/download/v$1"
  mkdir -p "$d"
  cat > "$d/vessel-linux-$ARCH" <<SCRIPT
#!/bin/sh
[ "\$1" != version ] || { echo '{"version":"$1","schema_version":$2}'; exit 0; }
case " \$* " in *" daemon "*) $3 ;; esac
exec "$TMP/real" "\$@"
SCRIPT
  tar -czf "$d/vessel-linux-$ARCH.tar.gz" --owner=1001 --group=1001 -C "$d" "vessel-linux-$ARCH"
  (cd "$d" && sha256sum ./*.tar.gz | sed 's#\./##' > SHA256SUMS.txt)
}
release 99.0.0 "$SCHEMA" ":"
release 99.0.1 "$SCHEMA" "exit 1"
release 99.0.2 1 ":"
release 99.0.3 "$SCHEMA" ":"
echo "0000000000000000000000000000000000000000000000000000000000000000  vessel-linux-$ARCH.tar.gz" > "$TMP/www/download/v99.0.3/SHA256SUMS.txt"
cat > "$TMP/server.py" <<'PY'
import http.server, sys
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/latest":
            self.send_response(302); self.send_header("Location", "/tag/v99.0.0"); self.end_headers()
        elif self.path.startswith("/tag/"):
            self.send_response(200); self.send_header("Content-Length", "0"); self.end_headers()
        else: super().do_GET()
    def log_message(self, *a): pass
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), lambda *a: H(*a, directory=sys.argv[1]))
open(sys.argv[2], "w").write(str(s.server_address[1])); s.serve_forever()
PY
python3 "$TMP/server.py" "$TMP/www" "$TMP/port" & SERVER_PID=$!
for _ in $(seq 50); do [ -s "$TMP/port" ] && break; sleep 0.1; done
export VESSEL_RELEASES_URL="http://127.0.0.1:$(cat "$TMP/port")"

install -m 0755 "$TMP/real" "$EXE"
mkdir -p "$LIB/state"
chown -R daemon:daemon "$LIB"
unit() { printf '[Service]\nUser=daemon\nUMask=0007\nRuntimeDirectory=%s\nExecStart=%s\nRestart=on-failure\n' "$1" "$2" > "/etc/systemd/system/$1.service"; }
unit vessel "$EXE --db $DB daemon --socket /run/vessel/daemon.sock --state-dir $LIB/state"
unit vessel-proxy "$EXE proxy run --state-dir $LIB/state"
systemctl daemon-reload
systemctl start vessel vessel-proxy
sleep 2
up "start"

echo "== check"
out="$("$EXE" update --check)"
has "$out" '"latest":"99.0.0"' "check"; has "$out" '"update_available":true' "check"; same "check"

echo "== releases that are refused"
out="$("$EXE" update --restart --to v99.0.3 || true)"; has "$out" "published SHA-256" "wrong sum"; same "wrong sum"
out="$("$EXE" update --restart --to v99.0.2 || true)"; has "$out" '"unsupported"' "older schema"; same "older schema"
out="$("$EXE" update --restart --to v98.0.0 || true)"; has "$out" "cannot download" "no such release"; same "no such release"

echo "== not while a job runs"
job() { python3 -c 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1],timeout=5); c.execute(sys.argv[2]); c.commit()' "$DB" "$1"; }
job "INSERT INTO jobs(principal,role,kind,target,state) VALUES('ann','administrator','deploy','t','running')"
out="$("$EXE" update --restart || true)"; has "$out" "unfinished job" "busy"; same "busy"
job "DELETE FROM jobs"

echo "== update and restart"
proxy_pid="$(systemctl show vessel-proxy -p MainPID --value)"
out="$("$EXE" update --restart || true)"
has "$out" '"updated":true' "update"; has "$out" '"restarted":["vessel.service"]' "update"; has "$out" '"needs_restart":["vessel-proxy.service"]' "update"
up "update"
has "$("$EXE" version)" '"99.0.0"' "update"
[ "$(stat -c '%U %a' "$EXE")" = "root 755" ] || fail "owner of the binary: $(stat -c '%U %a' "$EXE")"
[ "$(stat -c '%U %a' "$DB.before-update")" = "daemon 600" ] || fail "owner of the copy: $(stat -c '%U %a' "$DB.before-update")"
[ "$(systemctl show vessel-proxy -p MainPID --value)" = "$proxy_pid" ] || fail "the proxy was restarted"
python3 -c 'import sqlite3,sys; assert sqlite3.connect(sys.argv[1]).execute("PRAGMA integrity_check").fetchone()[0]=="ok"' "$DB.before-update" || fail "the copy of the database is damaged"
cmp -s "$EXE.old" "$TMP/real" || fail "the old binary was not kept"
[ -z "$(ls -A /usr/local/bin | grep vessel-update || true)" ] || fail "temporary files were left"

echo "== a version that does not start"
reset
out="$("$EXE" update --restart --to v99.0.1 || true)"
has "$out" "is back and runs" "roll back"; same "roll back"; up "roll back"

echo "== every day"
has "$("$EXE" update auto status)" '"off"' "auto"
has "$("$EXE" update auto on)" '"on"' "auto"
has "$("$EXE" update auto status)" '"on"' "auto"
systemctl is-active --quiet vessel-update.timer || fail "the timer does not run"
mkdir -p /etc/systemd/system/vessel-update.service.d
printf '[Service]\nEnvironment=VESSEL_RELEASES_URL=%s\n' "$VESSEL_RELEASES_URL" > /etc/systemd/system/vessel-update.service.d/test.conf
systemctl daemon-reload
systemctl start vessel-update.service || fail "the timer's service failed"
has "$("$EXE" version)" '"99.0.0"' "auto"; up "auto"
reset
has "$("$EXE" update auto off)" '"off"' "auto"
[ ! -e /etc/systemd/system/vessel-update.timer ] || fail "the timer was left"

echo "== the real release page"
unset VESSEL_RELEASES_URL
has "$("$EXE" update --check)" '"latest":' "GitHub"
# The first release with a panel, from before `vessel version`: a full download, then a refusal.
out="$("$EXE" update --to v0.1.0 || true)"; has "$out" "too old for this command" "GitHub"; same "GitHub"
echo "e2e-update: ALL OK"
