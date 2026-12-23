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

cleanup() {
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
assert_contains "$STATUS" '"schema_version":1' "status schema version"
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
(
  umask 0077
  exec "${V[@]}" --state-dir "$STATE" --socket "$SOCK" daemon >"$TMP/daemon.log" 2>&1
) &
DAEMON_PID=$!
for _ in $(seq 1 100); do
  if [ -S "$SOCK" ]; then break; fi
  sleep 0.05
done
[ -S "$SOCK" ] || fail "daemon did not create socket"
STATUS_RPC="$(printf '{"v":1,"id":"s1","op":"status"}\n' | "$BIN" rpc --socket "$SOCK")" || fail "rpc status"
assert_contains "$STATUS_RPC" '"ok":true' "rpc status ok"
assert_contains "$STATUS_RPC" '\"schema_version\":1' "rpc status schema"
AUDIT_RPC="$(printf '{"v":1,"id":"a1","op":"audit.list"}\n' | "$BIN" rpc --socket "$SOCK")" || fail "rpc audit"
assert_contains "$AUDIT_RPC" '\"action\":\"apply\"' "rpc audit apply"
BAD_RPC="$(printf 'not-json\n' | "$BIN" rpc --socket "$SOCK")" || fail "rpc malformed"
assert_contains "$BAD_RPC" '"ok":false' "rpc malformed ok"
assert_contains "$BAD_RPC" '"error_code":"bad_request"' "rpc malformed code"
kill "$DAEMON_PID" 2>/dev/null || true
wait "$DAEMON_PID" 2>/dev/null || true
DAEMON_PID=""

# 3. SOPS decrypt hook with a stand-in sops binary (fixed argv, copies to --output)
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
