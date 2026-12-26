#!/usr/bin/env bash
set -euo pipefail

BIN="${1:-dist/vessel}"
case "$BIN" in
  /*) ;;
  *) BIN="$PWD/$BIN" ;;
esac
if [ ! -x "$BIN" ]; then
  echo "e2e-linux: binary '$BIN' is not executable" >&2
  exit 1
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/vessel-e2e.XXXXXX")"
DB="$TMP/vessel.db"
INV="$TMP/inventory.json"
MANIFEST="$TMP/manifest.json"
STATE="$TMP/state"
SOCK="$TMP/daemon.sock"
DAEMON_PID=""
UI_PID=""

cleanup() {
  if [ -n "$UI_PID" ]; then kill "$UI_PID" 2>/dev/null || true; fi
  if [ -n "$DAEMON_PID" ] && kill -0 "$DAEMON_PID" 2>/dev/null; then
    kill "$DAEMON_PID" 2>/dev/null || true
    wait "$DAEMON_PID" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
  echo "e2e-linux: FAIL: $*" >&2
  if [ -f "$TMP/daemon.log" ]; then
    echo "--- daemon.log"
    cat "$TMP/daemon.log"
  fi
  exit 1
}

assert_contains() {
  local hay="$1" needle="$2" label="$3"
  case "$hay" in
    *"$needle"*) ;;
    *) fail "$label: expected '$needle' in output: $hay" ;;
  esac
}

V=("$BIN" --db "$DB")

start_daemon() { # PATH for the daemon
  rm -f "$SOCK"
  (
    umask 0077
    PATH="$1" exec "${V[@]}" --state-dir "$STATE" --socket "$SOCK" daemon >"$TMP/daemon.log" 2>&1
  ) &
  DAEMON_PID=$!
  for _ in $(seq 1 100); do
    if [ -S "$SOCK" ]; then return 0; fi
    sleep 0.05
  done
  fail "daemon did not create socket"
}
stop_daemon() {
  kill "$DAEMON_PID" 2>/dev/null || true
  wait "$DAEMON_PID" 2>/dev/null || true
  DAEMON_PID=""
}
mkdir -p "$STATE"

# 1. schema version, plan/apply with the memory provider, audit export
"${V[@]}" --inventory "$INV" server add hel-1 --ssh ssh-hel.example.net --arch arm64 >/dev/null
"${V[@]}" --inventory "$INV" zone add example.com --account acct-1 >/dev/null
cat > "$MANIFEST" <<'JSON'
{
  "version": 1,
  "project": "shop",
  "environment": "production",
  "destination": "hel-1",
  "workloads": [
    {
      "name": "api",
      "image": "ghcr.io/owner/api@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "port": 8080,
      "readiness": "/health",
      "routes": [{"host": "api.example.com", "exposure": "public"}]
    }
  ]
}
JSON
STATUS="$("${V[@]}" status)" || fail "status"
assert_contains "$STATUS" '"schema_version":3' "status schema version"
PLAN_OUT="$("${V[@]}" --inventory "$INV" plan --file "$MANIFEST")" || fail "plan"
PLAN_ID="$(printf '%s' "$PLAN_OUT" | sed -n 's/.*"plan_id":\([0-9][0-9]*\).*/\1/p')"
[ -n "$PLAN_ID" ] || fail "no plan_id in output: $PLAN_OUT"
APPLY_OUT="$("${V[@]}" apply --plan "$PLAN_ID")" || fail "apply"
assert_contains "$APPLY_OUT" '"generation":1' "apply generation"
AUDIT="$("${V[@]}" audit list)" || fail "audit list"
assert_contains "$AUDIT" '"action":"plan.create"' "audit plan.create"
assert_contains "$AUDIT" '"action":"apply"' "audit apply"

# 2. daemon over Unix socket + DB-free rpc bridge (same uid = administrator)
SELF_UID="$(id -u)"
"${V[@]}" principal add localadmin --role administrator --uid "$SELF_UID" >/dev/null
start_daemon "$PATH"
STATUS_RPC="$(printf '{"v":1,"id":"s1","op":"status"}\n' | "$BIN" rpc --socket "$SOCK")" || fail "rpc status"
assert_contains "$STATUS_RPC" '"ok":true' "rpc status ok"
assert_contains "$STATUS_RPC" '\"schema_version\":3' "rpc status schema"
AUDIT_RPC="$(printf '{"v":1,"id":"a1","op":"audit.list"}\n' | "$BIN" rpc --socket "$SOCK")" || fail "rpc audit"
assert_contains "$AUDIT_RPC" '\"action\":\"apply\"' "rpc audit apply"
BAD_RPC="$(printf 'not-json\n' | "$BIN" rpc --socket "$SOCK")" || fail "rpc malformed"
assert_contains "$BAD_RPC" '"ok":false' "rpc malformed ok"
assert_contains "$BAD_RPC" '"error_code":"bad_request"' "rpc malformed code"
stop_daemon

# 3. deploys run in the background: slow stand-in docker, instant stand-in curl for readiness
FAKE="$TMP/fake-bin"
mkdir -p "$FAKE"
cat > "$FAKE/docker" <<'SH'
#!/usr/bin/env bash
case "$*" in *pull*) sleep 3 ;; esac
SH
printf '#!/bin/sh\nexit 0\n' > "$FAKE/curl"
chmod +x "$FAKE/docker" "$FAKE/curl"
rpc() { printf '%s\n' "$1" | timeout 2 "$BIN" rpc --socket "$SOCK"; }
IMG="ghcr.io/owner/api@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
deploy_req() {
  printf '{"v":1,"id":"d","op":"deploy","payload":"{\\"server\\":\\"hel-1\\",\\"workload\\":\\"api\\",\\"image\\":\\"%s\\",\\"idempotency_key\\":\\"%s\\"}"}' "$IMG" "$1"
}
job_req() { printf '{"v":1,"id":"j","op":"job.get","payload":"{\\"id\\":%s}"}' "$1"; }
wait_job() { # id, text to wait for
  for _ in $(seq 1 100); do
    case "$(rpc "$(job_req "$1")")" in *"$2"*) return 0 ;; esac
    sleep 0.1
  done
  fail "job $1 never showed $2: $(rpc "$(job_req "$1")")"
}
start_daemon "$FAKE:$PATH"
QUEUED="$(rpc "$(deploy_req first)")" || fail "deploy did not answer within 2 s"
assert_contains "$QUEUED" '"ok":true' "queued deploy"
wait_job 1 '\"state\":\"running\"'
rpc '{"v":1,"id":"s","op":"status"}' >/dev/null || fail "status did not answer during a deploy"
wait_job 1 '\"state\":\"done\"'

# 4. a daemon that dies during a deploy ends the job at its next start
rpc "$(deploy_req second)" >/dev/null || fail "second deploy"
wait_job 2 '\"state\":\"running\"'
kill -9 "$DAEMON_PID"; wait "$DAEMON_PID" 2>/dev/null || true
start_daemon "$FAKE:$PATH"
CUT="$(rpc "$(job_req 2)")"
assert_contains "$CUT" '\"state\":\"failed\"' "interrupted job state"
assert_contains "$CUT" 'interrupted' "interrupted job reason"
PLACED="$(rpc '{"v":1,"id":"p","op":"placements.list"}')"
assert_contains "$PLACED" '\"active_release\":1,\"status\":\"interrupted\"' "interrupted placement"
rpc "$(deploy_req third)" >/dev/null || fail "third deploy"
wait_job 3 '\"state\":\"done\"'
assert_contains "$(rpc '{"v":1,"id":"p","op":"placements.list"}')" '\"status\":\"deployed\"' "placement after recovery"

# 5. the web page: reads with the token, nothing without it
UI_PORT="${UI_PORT:-17780}"
"$BIN" ui --socket "$SOCK" --port "$UI_PORT" >"$TMP/ui.log" 2>&1 &
UI_PID=$!
for _ in $(seq 1 100); do grep -q token= "$TMP/ui.log" && break; sleep 0.05; done
UI_TOKEN="$(sed -n 's/.*#token=\([0-9a-f]*\).*/\1/p' "$TMP/ui.log")"
[ "${#UI_TOKEN}" = 64 ] || fail "ui did not print its address: $(cat "$TMP/ui.log")"
UI="http://127.0.0.1:$UI_PORT"
ui_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$@"; }
[ "$(ui_code "$UI/")" = 200 ] || fail "ui page"
[ "$(ui_code "$UI/api/jobs")" = 401 ] || fail "ui must refuse a request without its token"
[ "$(ui_code -H "Authorization: Bearer $UI_TOKEN" -H 'Host: evil.example' "$UI/api/jobs")" = 421 ] || fail "ui must refuse a foreign host name"
JOBS="$(curl -fsS --max-time 5 -H "Authorization: Bearer $UI_TOKEN" "$UI/api/jobs")" || fail "ui jobs"
assert_contains "$JOBS" '"id":3' "ui jobs list"
HIST="$(curl -fsS --max-time 5 -H "Authorization: Bearer $UI_TOKEN" "$UI/api/history/hel-1/shop/production/api")" || fail "ui history"
assert_contains "$HIST" '"state":"active"' "ui history"
kill "$UI_PID" 2>/dev/null || true
wait "$UI_PID" 2>/dev/null || true
UI_PID=""

# 6. the MCP server: one process answers several requests, both with and without the initialize handshake
MCP_META='"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}'
mcp_call() { # id, tool, arguments
  printf '{"jsonrpc":"2.0","id":%s,"method":"tools/call","params":{%s,"name":"%s","arguments":%s}}\n' "$1" "$MCP_META" "$2" "$3"
}
MCP_OUT="$( {
  printf '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{%s}}\n' "$MCP_META"
  mcp_call 2 whoami '{}'
  mcp_call 3 deploy "{\"server\":\"hel-1\",\"environment\":\"production\",\"workload\":\"api\",\"image\":\"$IMG\",\"idempotency_key\":\"mcp\"}"
  mcp_call 4 get_job '{"id":99}'
} | timeout 10 "$BIN" mcp --socket "$SOCK")" || fail "mcp"
[ "$(printf '%s\n' "$MCP_OUT" | wc -l)" = 4 ] || fail "mcp must answer each request with one line: $MCP_OUT"
assert_contains "$MCP_OUT" '"supportedVersions":["2026-07-28"]' "mcp discover"
assert_contains "$MCP_OUT" '\"role\":\"administrator\"' "mcp whoami"
assert_contains "$MCP_OUT" '\"state\":\"queued\"' "mcp deploy"
assert_contains "$MCP_OUT" 'not_found: job 99' "mcp error"
wait_job 4 '\"state\":\"done\"'
MCP_OLD="$(printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"e2e","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"deploy","arguments":{}}}' \
  | timeout 10 "$BIN" mcp --read-only --socket "$SOCK")" || fail "mcp with initialize"
[ "$(printf '%s\n' "$MCP_OLD" | wc -l)" = 3 ] || fail "mcp must not answer a notification: $MCP_OLD"
assert_contains "$MCP_OLD" '"protocolVersion":"2025-06-18"' "mcp initialize"
assert_contains "$MCP_OLD" '"name":"list_placements"' "mcp tools"
assert_contains "$MCP_OLD" '--read-only' "mcp read-only"
case "$MCP_OLD" in *'"name":"deploy"'*) fail "mcp --read-only lists deploy" ;; esac
stop_daemon

# 7. SOPS decrypt hook with a stand-in sops binary (fixed argv, copies to --output)
SECRETS_BASE="$TMP/secrets-out"
SECRETS_SRC="$TMP/secrets-src"
mkdir -p "$SECRETS_SRC/shop/production" "$TMP/bin"
printf 'encrypted-db-url' > "$SECRETS_SRC/shop/production/DATABASE_URL.sops.yaml"
cat > "$TMP/bin/sops" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[ "$1" = "--decrypt" ] && [ "$2" = "--output" ]
dst="$3"
src="$4"
[ -f "$src" ]
cp "$src" "$dst"
SH
chmod +x "$TMP/bin/sops"
cat > "$TMP/secrets-manifest.json" <<'JSON'
{
  "version": 1,
  "project": "shop",
  "environment": "production",
  "destination": "hel-1",
  "workloads": [{"name": "api", "image": "nginx:1.25", "secrets": ["DATABASE_URL"]}]
}
JSON
SYNC_OUT="$(PATH="$TMP/bin:$PATH" "$BIN" secrets sync --file "$TMP/secrets-manifest.json" --source "$SECRETS_SRC" --base "$SECRETS_BASE")" || fail "secrets sync"
assert_contains "$SYNC_OUT" '"synced":["DATABASE_URL"]' "secrets sync result"
[ -f "$SECRETS_BASE/shop/production/DATABASE_URL" ] || fail "secret destination missing"
[ "$(cat "$SECRETS_BASE/shop/production/DATABASE_URL")" = "encrypted-db-url" ] || fail "secret destination content"

echo "e2e-linux: PASS"
