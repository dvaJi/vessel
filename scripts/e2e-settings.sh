#!/usr/bin/env bash
# Variables and secrets with real containers and the real `age`.
# Needs Docker with Compose, age, curl and python3. Uses 127.0.0.1:$PORT.
set -euo pipefail

BIN="$(readlink -f "${1:-dist/vessel}")"
PORT="${PORT:-18490}"
IMAGE="${IMAGE:-traefik/whoami:v1.11.0}" # shows its environment on /?env=true
TMP="$(mktemp -d "${TMPDIR:-/tmp}/vessel-settings.XXXXXX")"
SOCK="$TMP/daemon.sock"
V=("$BIN" --db "$TMP/vessel.db" --state-dir "$TMP/state")
AT=(--server here --project e2eset --env staging)
DAEMON_PID=""

cleanup() {
  [ -z "$DAEMON_PID" ] || kill "$DAEMON_PID" 2>/dev/null || true
  docker ps -aq --filter label=vessel.project=e2eset | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker network rm vessel-e2eset-staging >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT
fail() { echo "e2e-settings: FAIL: $*" >&2; [ ! -f "$TMP/out" ] || cat "$TMP/out" >&2; exit 1; }
ok() { echo "ok: $*"; }
deploy() { "${V[@]}" deploy web "${AT[@]}" --image "$IMAGE" > "$TMP/out"; }
rollback() { "${V[@]}" rollback web "${AT[@]}" --to "$1" > "$TMP/out"; }
# Fails unless the page shows exactly this, also when it goes over several lines. Waits for an app that
# was just brought back.
shows() { curl -fsS --retry 10 --retry-delay 1 --retry-all-errors "http://127.0.0.1:$PORT/?env=true" > "$TMP/page"; python3 -I -c 'import sys; sys.exit(sys.argv[2] not in open(sys.argv[1]).read())' "$TMP/page" "$1" || fail "the container does not have: ${1%%=*} ($2)"; }
file_is() { docker cp "vessel-e2eset-staging-web:/run/secrets/$1" - | python3 -I -c 'import sys,tarfile; t=tarfile.open(fileobj=sys.stdin.buffer,mode="r|"); m=t.next(); sys.exit(t.extractfile(m).read().decode()!=sys.argv[1])' "$2" || fail "/run/secrets/$1 is not what was set"; }
rpc() { printf '{"v":1,"id":"x","op":"%s","payload":%s}\n' "$1" "$(python3 -I -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$2")" | "$BIN" rpc --socket "$SOCK"; }

"${V[@]}" --inventory "$TMP/inv.json" server add here --ssh localhost >/dev/null
"${V[@]}" --inventory "$TMP/inv.json" zone add example.com >/dev/null
cat > "$TMP/manifest.json" <<JSON
{"version":1,"project":"e2eset","environment":"staging","destination":"here","workloads":[
  {"name":"web","image":"$IMAGE","port":80,"host_port":$PORT,"readiness":"/health","secrets":["CERT"],"routes":[{"host":"web.example.com","exposure":"public"}]}]}
JSON
PLAN="$("${V[@]}" --inventory "$TMP/inv.json" plan --file "$TMP/manifest.json" | sed -n 's/.*"plan_id":\([0-9]*\).*/\1/p')"
"${V[@]}" apply --plan "$PLAN" >/dev/null

# Values with everything that a shell, YAML or Compose could change.
PLAIN='5$ "x" ${HOME} $$ #y \n: '"'q'"
SECRET='hunter2-$PATH "${HOME}" $$ '"'q'"' \ ü'
CERT=$'-----BEGIN hunter2-----\nline $2\n-----END-----'
"${V[@]}" vars set "PLAIN=$PLAIN" LEVEL=all "${AT[@]}" > "$TMP/out" || fail "vars set"
"${V[@]}" vars set LEVEL=own "${AT[@]}" --workload web > "$TMP/out" || fail "vars set for one workload"
printf '%s\n' "$SECRET" | "${V[@]}" secrets set DB_URL "${AT[@]}" > "$TMP/out" || fail "secrets set"
grep -q '"new_key":"[^"]*age.key"' "$TMP/out" || fail "the first secret must say where the new key is"
[ "$(stat -c %a "$TMP/state/keys/age.key")" = 600 ] || fail "the key can be read by others"
printf 'export CERT="%s"\nPATH=hunter2-path\n' "$CERT" | "${V[@]}" secrets import --file - "${AT[@]}" > "$TMP/out" || fail "secrets import"
deploy || fail "deploy"
shows "PLAIN=$PLAIN" "variable"; shows "LEVEL=own" "own value"; shows "DB_URL=$SECRET" "secret"; shows "PATH=hunter2-path" "a secret named PATH"
file_is CERT "$CERT"
ok "values arrive exactly, as variables, secrets and files"

"${V[@]}" vars list "${AT[@]}" > "$TMP/list"; "${V[@]}" audit list > "$TMP/audit"; "${V[@]}" logs web "${AT[@]}" > "$TMP/logs"
if grep -rl hunter2 "$TMP/state" "$TMP"/vessel.db* "$TMP/list" "$TMP/audit" "$TMP/logs"; then fail "a secret is readable in the files above"; fi
grep -q DB_URL "$TMP/audit" || fail "the audit trail must name the secret"
ok "no secret in the database, the state directory, lists, logs or the audit trail"

"${V[@]}" vars set LEVEL=next "${AT[@]}" --workload web > "$TMP/out"
grep -q '"redeploy_needed":\[{"workload":"web","release":1,"names":\["LEVEL"\]}\]' "$TMP/out" || fail "a change must ask for a new deploy"
printf 'hunter2-new' | "${V[@]}" secrets set DB_URL "${AT[@]}" >/dev/null
shows "LEVEL=own" "a change must wait for the next deploy"
deploy || fail "second deploy"
shows "LEVEL=next" "new variable"; shows "DB_URL=hunter2-new" "new secret"
rollback 1 || fail "rollback"
shows "LEVEL=own" "variable after a rollback"; shows "DB_URL=hunter2-new" "secret after a rollback"
ok "a rollback restores variables and keeps today's secrets"

# Without the proxy the old container is gone when the new one fails, so it has to be made again.
# On port 81 the app starts but does not answer where it should.
printf 'hunter2-wrong' | "${V[@]}" secrets set DB_URL "${AT[@]}" >/dev/null
"${V[@]}" vars set WHOAMI_PORT_NUMBER=81 "${AT[@]}" >/dev/null
if deploy; then fail "a deploy that does not answer must fail"; fi
grep -q '"stage":"readiness"' "$TMP/out" || fail "expected the stage 'readiness'"
shows "DB_URL=hunter2-new" "the old secret after a deploy with a wrong one failed"
"${V[@]}" secrets unset DB_URL "${AT[@]}" >/dev/null
if deploy; then fail "a deploy that does not answer must fail"; fi
shows "DB_URL=hunter2-new" "the old secret after a deploy without it failed"
"${V[@]}" vars unset WHOAMI_PORT_NUMBER "${AT[@]}" >/dev/null
ok "a failed deploy brings the old release back with the secrets it had"

if rollback 2; then fail "a release must not start without a secret it needs"; fi
grep -q '"stage":"secrets"' "$TMP/out" || fail "expected the stage 'secrets'"
shows "LEVEL=own" "a refused rollback must not touch what serves"
mv "$TMP/state/keys/age.key" "$TMP/away"
if deploy; then fail "a deploy without the key must fail"; fi
shows "LEVEL=own" "a deploy without the key must not touch what serves"
mv "$TMP/away" "$TMP/state/keys/age.key"
deploy || fail "deploy after unset"
if grep -q DB_URL <(curl -fsS "http://127.0.0.1:$PORT/?env=true"); then fail "a removed secret is still there"; fi
ok "a missing secret or key stops a deploy before anything changes"

# An agent over RPC, which starts the job in the daemon's worker.
"${V[@]}" principal add bot --role deployment_agent --uid "$(id -u)" >/dev/null
"${V[@]}" --socket "$SOCK" daemon > "$TMP/daemon.log" 2>&1 & DAEMON_PID=$!
for _ in $(seq 1 100); do [ ! -S "$SOCK" ] || break; sleep 0.1; done
PLACE='"server":"here","project":"e2eset"'
rpc settings.set "{$PLACE,\"environment\":\"staging\",\"secret\":true,\"dotenv\":\"DB_URL=hunter2-bot\"}" > "$TMP/out"; grep -q '"ok":true' "$TMP/out" || fail "an agent sets a secret in staging"
rpc settings.set "{$PLACE,\"environment\":\"production\",\"secret\":true,\"dotenv\":\"DB_URL=x\"}" > "$TMP/out"; grep -q '"error_code":"forbidden"' "$TMP/out" || fail "an agent must not set secrets in production"
rpc settings.list "{$PLACE,\"environment\":\"staging\"}" > "$TMP/out"; grep -q DB_URL "$TMP/out" || fail "an agent sees the names"
if grep -q hunter2 "$TMP/out"; then fail "an agent can read a secret"; fi
rpc deploy "{$PLACE,\"environment\":\"staging\",\"workload\":\"web\",\"image\":\"$IMAGE\"}" > "$TMP/out"
JOB="$(sed -n 's/.*\\"id\\":\([0-9]*\).*/\1/p' "$TMP/out")"
for _ in $(seq 1 300); do "${V[@]}" job get "$JOB" > "$TMP/out"; if grep -qE '"state":"(done|failed)"' "$TMP/out"; then break; fi; sleep 0.2; done
grep -q '"state":"done"' "$TMP/out" || fail "the agent's deploy"
shows "DB_URL=hunter2-bot" "secret from an agent"
ok "an agent sets secrets outside production, deploys, and never reads one"
echo "e2e-settings: ALL OK"
