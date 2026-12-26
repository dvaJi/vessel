#!/usr/bin/env bash
# Host-path proof on a disposable Linux box: sshd forced command -> `vessel rpc` bridge ->
# daemon socket peer-uid identity lookup for two distinct OS users (administrator and observer).
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "e2e-sshd: must run as root (e.g. sudo bash scripts/e2e-sshd.sh dist/vessel)" >&2
  exit 1
fi

BIN="${1:-dist/vessel}"
case "$BIN" in
  /*) ;;
  *) BIN="$(cd "$(dirname "$BIN")" && pwd)/$(basename "$BIN")" ;;
esac
if [ ! -x "$BIN" ]; then
  echo "e2e-sshd: binary '$BIN' is not executable" >&2
  exit 1
fi

SSHD_BIN="$(command -v sshd || true)"
if [ -z "$SSHD_BIN" ] && [ -x /usr/sbin/sshd ]; then SSHD_BIN=/usr/sbin/sshd; fi
if [ -z "$SSHD_BIN" ]; then
  echo "e2e-sshd: sshd is not installed" >&2
  exit 1
fi

PORT="${VESSEL_E2E_SSHD_PORT:-2222}"
TMP="$(mktemp -d /tmp/vessel-sshd-e2e.XXXXXX)"
chmod 0755 "$TMP"
# sshd users may not be able to traverse the checkout directory (e.g. /home/runner on CI),
# so run/forced-command from a world-executable copy inside the temp dir.
RUNBIN="$TMP/vessel-bin"
cp "$BIN" "$RUNBIN"
chmod 0755 "$RUNBIN"
DB="$TMP/vessel.db"
STATE="$TMP/state"
SOCK="$TMP/daemon.sock"
USERS=(vesseladmin vesselobserver)
DAEMON_PID=""

cleanup() {
  if [ -n "$DAEMON_PID" ] && kill -0 "$DAEMON_PID" 2>/dev/null; then
    kill "$DAEMON_PID" 2>/dev/null || true
    wait "$DAEMON_PID" 2>/dev/null || true
  fi
  if [ -f "$TMP/sshd.pid" ]; then
    kill "$(cat "$TMP/sshd.pid")" 2>/dev/null || true
  fi
  for u in "${USERS[@]}"; do
    userdel "$u" 2>/dev/null || true
  done
  rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
  echo "e2e-sshd: FAIL: $*" >&2
  for f in "$TMP/daemon.log" "$TMP/sshd.log"; do
    if [ -f "$f" ]; then echo "--- $f"; cat "$f"; fi
  done
  exit 1
}

assert_contains() {
  local hay="$1" needle="$2" label="$3"
  case "$hay" in
    *"$needle"*) ;;
    *) fail "$label: expected '$needle' in output: $hay" ;;
  esac
}

mkdir -p "$STATE" /run/sshd
chmod 0755 /run/sshd

for u in "${USERS[@]}"; do
  id -u "$u" >/dev/null 2>&1 && { userdel "$u" 2>/dev/null || true; }
  useradd -m -d "$TMP/home-$u" -s /bin/bash "$u"
  usermod -p '*' "$u"
done

"$RUNBIN" --db "$DB" status >/dev/null
U1="$(id -u vesseladmin)"
U2="$(id -u vesselobserver)"
"$RUNBIN" --db "$DB" principal add vesseladmin --role administrator --uid "$U1" >/dev/null
"$RUNBIN" --db "$DB" principal add vesselobserver --role observer --uid "$U2" >/dev/null

ssh-keygen -q -t ed25519 -N '' -f "$TMP/host_key"
ssh-keygen -q -t ed25519 -N '' -f "$TMP/client_key"
ssh-keygen -q -t ed25519 -N '' -f "$TMP/mcp_key"
PUB="$(cat "$TMP/client_key.pub")"
for u in "${USERS[@]}"; do
  home="$TMP/home-$u"
  mkdir -p "$home/.ssh"
  chmod 700 "$home/.ssh"
  printf 'command="%s rpc --socket %s",no-port-forwarding,no-X11-forwarding,no-pty,no-user-rc %s\n' "$RUNBIN" "$SOCK" "$PUB" > "$home/.ssh/authorized_keys"
  printf 'command="%s mcp --socket %s",no-port-forwarding,no-X11-forwarding,no-pty,no-user-rc %s\n' "$RUNBIN" "$SOCK" "$(cat "$TMP/mcp_key.pub")" >> "$home/.ssh/authorized_keys"
  chmod 600 "$home/.ssh/authorized_keys"
  chown -R "$u":"$u" "$home/.ssh"
done

(
  umask 0077
  exec "$RUNBIN" --db "$DB" --state-dir "$STATE" --socket "$SOCK" daemon >"$TMP/daemon.log" 2>&1
) &
DAEMON_PID=$!
for _ in $(seq 1 100); do
  if [ -S "$SOCK" ]; then break; fi
  sleep 0.05
done
[ -S "$SOCK" ] || fail "daemon did not create socket"
# Disposable-box only: open the socket so distinct OS uids can reach it; identity is the peer uid.
chmod 0666 "$SOCK"

cat > "$TMP/sshd_config" <<EOF
Port $PORT
ListenAddress 127.0.0.1
HostKey $TMP/host_key
PidFile $TMP/sshd.pid
AuthorizedKeysFile .ssh/authorized_keys
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
UsePAM no
PermitRootLogin no
StrictModes no
AllowUsers vesseladmin vesselobserver
LogLevel ERROR
EOF
"$SSHD_BIN" -t -f "$TMP/sshd_config" || fail "sshd config rejected"
"$SSHD_BIN" -f "$TMP/sshd_config" -E "$TMP/sshd.log"
for _ in $(seq 1 100); do
  if [ -f "$TMP/sshd.pid" ]; then break; fi
  sleep 0.05
done
sleep 0.2

run_ssh() { # user, payload, key
  local user="$1" payload="$2" key="${3:-client_key}"
  printf '%s\n' "$payload" | ssh -i "$TMP/$key" -o IdentitiesOnly=yes \
    -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o BatchMode=yes \
    -o LogLevel=ERROR -o ConnectTimeout=10 -p "$PORT" "$user@127.0.0.1" ignored
}

ADMIN_OUT="$(run_ssh vesseladmin '{"v":1,"id":"s1","op":"status"}')" || fail "admin ssh status failed"
assert_contains "$ADMIN_OUT" '"ok":true' "admin status ok"
assert_contains "$ADMIN_OUT" '\"schema_version\":3' "admin status schema"

OBS_ADMIN="$(run_ssh vesselobserver '{"v":1,"id":"a1","op":"audit.list"}')" || fail "observer ssh audit failed"
assert_contains "$OBS_ADMIN" '"ok":false' "observer audit denied"
assert_contains "$OBS_ADMIN" '"error_code":"forbidden"' "observer audit forbidden"

OBS_DEPLOY="$(run_ssh vesselobserver '{"v":1,"id":"d1","op":"deploy","payload":"{}"}')" || fail "observer ssh deploy failed"
assert_contains "$OBS_DEPLOY" '"ok":false' "observer deploy denied"
assert_contains "$OBS_DEPLOY" '"error_code":"forbidden"' "observer deploy forbidden"

# The MCP server behind its own forced command: an observer sees no tool that changes something, and cannot call one.
MCP_META='"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}'
OBS_MCP="$(run_ssh vesselobserver "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\",\"params\":{$MCP_META}}
{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{$MCP_META,\"name\":\"apply_plan\",\"arguments\":{\"plan_id\":1}}}" mcp_key)" || fail "observer mcp"
assert_contains "$OBS_MCP" '"name":"list_placements"' "observer mcp tools"
case "$OBS_MCP" in *'"readOnlyHint":false'*) fail "observer mcp lists a tool that changes something" ;; esac
assert_contains "$OBS_MCP" "forbidden: role 'observer' cannot apply plans" "observer mcp denied"

echo "e2e-sshd: PASS"
