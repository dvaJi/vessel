#!/usr/bin/env bash
# Updates without a gap, with real containers and constant traffic.
# Needs Docker with Compose, curl and python3. Uses 127.0.0.1:$PORT and the two ports after it, and private ports
# from 20001, so do not run it on a server that already uses Vessel's proxy.
set -euo pipefail

BIN="$(readlink -f "${1:-dist/vessel}")"
PORT="${PORT:-18480}"
OTHER=$((PORT + 1))
V1="${V1:-traefik/whoami:v1.10.3}"
V2="${V2:-traefik/whoami:v1.11.0}"
BROKEN="${BROKEN:-alpine:3.22}" # has no web server: its shell ends at once
TMP="$(mktemp -d "${TMPDIR:-/tmp}/vessel-gapless.XXXXXX")"
STATE="$TMP/state"
SOCK="$TMP/daemon.sock"
V=("$BIN" --db "$TMP/vessel.db" --state-dir "$STATE")
DAEMON_PID=""
LOAD_PID=""

PROXY_PID=""

cleanup() {
  touch "$TMP/stop"
  [ -z "$DAEMON_PID" ] || kill "$DAEMON_PID" 2>/dev/null || true
  [ -z "$LOAD_PID" ] || wait "$LOAD_PID" 2>/dev/null || true
  [ -z "$PROXY_PID" ] || kill "$PROXY_PID" 2>/dev/null || true
  docker ps -aq --filter label=vessel.project=e2egap | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker network rm vessel-e2egap-staging >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
  echo "e2e-gapless: FAIL: $*" >&2
  docker ps -a >&2 || true
  [ ! -f "$TMP/proxy.log" ] || cat "$TMP/proxy.log" >&2
  [ ! -f "$TMP/daemon.log" ] || cat "$TMP/daemon.log" >&2
  exit 1
}
ok() { echo "ok: $*"; }

# Two clients open a connection per request, one keeps its connection. A request fails on a refused or
# cut connection and on any status other than 200. One case is counted apart: a kept connection that
# the server closes between two requests, after which every HTTP client sends the request again.
cat > "$TMP/load.py" <<'PY'
import http.client, os, sys, threading, time
port, stop, out = int(sys.argv[1]), sys.argv[2], sys.argv[3]
total, bad, lock, reopened = [0], [], threading.Lock(), [0]
def client(keep):
    conn = None
    while not os.path.exists(stop):
        try:
            reused = conn is not None
            conn = conn or http.client.HTTPConnection("127.0.0.1", port, timeout=10)
            conn.request("GET", "/health"); r = conn.getresponse(); r.read()
            err = None if r.status == 200 else "status %d" % r.status
        except Exception as e:
            err, r = repr(e), None
            conn.close(); conn = None
            if reused and isinstance(e, (http.client.RemoteDisconnected, BrokenPipeError, ConnectionResetError)):
                with lock: reopened[0] += 1
                continue
        if not keep or (r is not None and r.will_close):
            if conn: conn.close()
            conn = None
        with lock:
            total[0] += 1
            if err: bad.append("%.3f %s" % (time.time(), err))
        time.sleep(0.01)
ts = [threading.Thread(target=client, args=(k,)) for k in (False, False, True)]
[t.start() for t in ts]; [t.join() for t in ts]
with open(out, "w") as f: f.write("%d %d %d\n" % (total[0], len(bad), reopened[0]) + "\n".join(bad[:20]) + "\n")
PY
load_start() { rm -f "$TMP/stop"; python3 -I "$TMP/load.py" "$PORT" "$TMP/stop" "$TMP/load.txt" & LOAD_PID=$!; sleep 0.5; }
load_stop() { sleep 0.5; touch "$TMP/stop"; wait "$LOAD_PID"; LOAD_PID=""; read -r TOTAL BAD REOPENED < "$TMP/load.txt"; }
no_gap() {
  load_stop
  [ "$TOTAL" -gt 50 ] || fail "$1: only $TOTAL requests were sent"
  [ "$BAD" = 0 ] || fail "$1: $BAD of $TOTAL requests failed: $(sed -n '2,6p' "$TMP/load.txt")"
  ok "$1: $TOTAL requests, 0 failed, $REOPENED kept connections reopened"
}
deploy() { "${V[@]}" deploy web --server here --project e2egap --env staging --image "$1"; }
containers() { docker ps -a --filter label=vessel.project=e2egap --filter label=vessel.workload=web --format '{{.Names}}' | sort | tr '\n' ' '; }
serves() { [ "$(containers)" = "$1 " ] || fail "$2: expected only $1, found: $(containers)"; }
rpc() { printf '%s\n' "$1" | "$BIN" rpc --socket "$SOCK"; }
start_daemon() {
  rm -f "$SOCK"
  "${V[@]}" --socket "$SOCK" daemon >"$TMP/daemon.log" 2>&1 &
  DAEMON_PID=$!
  for _ in $(seq 1 600); do [ ! -S "$SOCK" ] || return 0; sleep 0.1; done
  fail "the daemon did not start"
}
wait_stage() { # job, text
  for _ in $(seq 1 900); do
    case "$("${V[@]}" job get "$1")" in *"$2"*) return 0 ;; *'"state":"failed"'*) break ;; esac
    sleep 0.1
  done
  fail "job $1 never showed $2: $("${V[@]}" job get "$1")"
}
rpc_deploy() { rpc "{\"v\":1,\"id\":\"d\",\"op\":\"deploy\",\"payload\":\"{\\\"server\\\":\\\"here\\\",\\\"project\\\":\\\"e2egap\\\",\\\"environment\\\":\\\"staging\\\",\\\"workload\\\":\\\"web\\\",\\\"image\\\":\\\"$1\\\"}\"}" | sed -n 's/.*\\"id\\":\([0-9]*\).*/\1/p'; }

"${V[@]}" --inventory "$TMP/inv.json" server add here --ssh localhost >/dev/null
"${V[@]}" --inventory "$TMP/inv.json" zone add example.com >/dev/null
cat > "$TMP/manifest.json" <<JSON
{"version":1,"project":"e2egap","environment":"staging","destination":"here","workloads":[
  {"name":"web","image":"$V1","port":80,"host_port":$PORT,"readiness":"/health","routes":[{"host":"web.example.com","exposure":"public"}]},
  {"name":"other","image":"$V1","port":80,"host_port":$OTHER,"readiness":"/health","routes":[{"host":"other.example.com","exposure":"public"}]},
  {"name":"inner","image":"$V1","port":80,"readiness":"/health"},
  {"name":"crash","image":"$BROKEN"}]}
JSON
PLAN="$("${V[@]}" --inventory "$TMP/inv.json" plan --file "$TMP/manifest.json" | sed -n 's/.*"plan_id":\([0-9]*\).*/\1/p')"
"${V[@]}" apply --plan "$PLAN" >/dev/null
"${V[@]}" principal add ci --role administrator --uid "$(id -u)" >/dev/null

# 1. Without the proxy: as before, Compose replaces the container.
deploy "$V1" >/dev/null || fail "first deploy"
serves vessel-e2egap-staging-web "deploy without the proxy"
"${V[@]}" deploy inner --server here --project e2egap --env staging --image "$V1" >/dev/null || fail "an internal workload with readiness must deploy"
if "${V[@]}" deploy crash --server here --project e2egap --env staging --image "$BROKEN" > "$TMP/crash.json"; then fail "a container that ends at once must not count as deployed: $(cat "$TMP/crash.json")"; fi
docker rm -f vessel-e2egap-staging-crash >/dev/null 2>&1 || true
ok "readiness of internal workloads, and a crash right after the start"

# 2. The first deploy with the proxy hands the port over: one short gap, which is measured.
if "${V[@]}" proxy enable >/dev/null; then fail "proxy enable must refuse without a running proxy"; fi
"$BIN" proxy run --state-dir "$STATE" >"$TMP/proxy.log" 2>&1 &
PROXY_PID=$!
for _ in $(seq 1 100); do grep -q 'proxy ready' "$TMP/proxy.log" && break; sleep 0.05; done
"${V[@]}" proxy enable >/dev/null || fail "proxy enable"
load_start
deploy "$V1" >/dev/null || fail "hand-over deploy"
load_stop
serves vessel-e2egap-staging-web-r4 "hand-over"
ok "hand-over: $BAD of $TOTAL requests failed (one short gap is expected here)"

# A second app behind the same proxy, and a third that wants the port of the first.
"${V[@]}" deploy other --server here --project e2egap --env staging --image "$V1" >/dev/null || fail "second app"
sed 's/"staging"/"qa"/; s/\.example\.com/-qa.example.com/g' "$TMP/manifest.json" > "$TMP/qa.json"
PLAN="$("${V[@]}" --inventory "$TMP/inv.json" plan --file "$TMP/qa.json" | sed -n 's/.*"plan_id":\([0-9]*\).*/\1/p')"
"${V[@]}" apply --plan "$PLAN" >/dev/null
if "${V[@]}" deploy web --server here --project e2egap --env qa --image "$V2" > "$TMP/qa.out"; then fail "an app took the port of another one"; fi
grep -q 'already serves' "$TMP/qa.out" || fail "port conflict: $(cat "$TMP/qa.out")"
serves vessel-e2egap-staging-web-r4 "port conflict"
ok "a port that another app serves is refused"

# 3. An update under load, with a request that is open across the switch, and a long one to the
# other app, which must not notice the update at all.
load_start
curl -s -o /dev/null -w '%{http_code}' --max-time 40 "http://127.0.0.1:$OTHER/?wait=16s" > "$TMP/long.txt" &
LONG=$!
( sleep 1; for _ in $(seq 1 12); do curl -s -o /dev/null -w '%{http_code}\n' --max-time 20 "http://127.0.0.1:$PORT/?wait=3s" & sleep 0.7; done; wait ) > "$TMP/slow.txt" &
SLOW=$!
deploy "$V2" >/dev/null || fail "update"
wait "$SLOW"
wait "$LONG" || true
[ "$(cat "$TMP/long.txt")" = 200 ] || fail "an update of one app cut a request to another: $(cat "$TMP/long.txt")"
ok "a 16 s request to another app survived the update"
no_gap "update"
[ "$(sort -u "$TMP/slow.txt")" = 200 ] || fail "a request open across the switch was cut: $(sort "$TMP/slow.txt" | uniq -c)"
serves vessel-e2egap-staging-web-r6 "update"
HEADERS="$(curl -s -H 'X-Forwarded-For: 203.0.113.9' -H 'X-Forwarded-Proto: https' "http://127.0.0.1:$PORT/")"
grep -qi '^X-Forwarded-For: 203.0.113.9[[:space:]]*$' <<<"$HEADERS" || fail "X-Forwarded-For changed: $HEADERS"
grep -qi '^X-Forwarded-Proto: https[[:space:]]*$' <<<"$HEADERS" || fail "X-Forwarded-Proto changed: $HEADERS"
ok "forwarding headers reach the app unchanged"

# 4. A release that never answers.
load_start
if deploy "$BROKEN" >/dev/null; then fail "a broken release was accepted"; fi
no_gap "broken release"
serves vessel-e2egap-staging-web-r6 "broken release"

# 5. Rollback.
load_start
"${V[@]}" rollback web --server here --project e2egap --env staging --to 4 >/dev/null || fail "rollback"
no_gap "rollback"
serves vessel-e2egap-staging-web-r4 "rollback"

# 6. The daemon dies while it drains, and again before the switch.
start_daemon
load_start
JOB="$(rpc_deploy "$V2")"
wait_stage "$JOB" '"stage":"drain"'
kill -9 "$DAEMON_PID"; wait "$DAEMON_PID" 2>/dev/null || true
start_daemon
wait_stage "$JOB" '"state":"done"'
serves vessel-e2egap-staging-web-r8 "crash while draining"
JOB="$(rpc_deploy "$BROKEN")"
wait_stage "$JOB" '"stage":"up"'
kill -9 "$DAEMON_PID"; wait "$DAEMON_PID" 2>/dev/null || true
start_daemon
no_gap "daemon killed twice"
serves vessel-e2egap-staging-web-r8 "crash before the switch"
case "$("${V[@]}" job get "$JOB")" in *interrupted*) ;; *) fail "the cut job is not marked" ;; esac
kill "$DAEMON_PID"; wait "$DAEMON_PID" 2>/dev/null || true; DAEMON_PID=""

# 7. Docker restarts: ports and routing come back without the daemon. A stopped app stays stopped.
answers() { curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$1/health" 2>/dev/null; }
AT=(--server here --project e2egap --env staging)
"${V[@]}" stop other "${AT[@]}" >/dev/null || fail "stop"
if answers "$OTHER"; then fail "a stopped app answers"; fi
if [ -n "${RESTART_DOCKER:-}" ]; then
  $RESTART_DOCKER
  BACK=""
  for _ in $(seq 1 60); do if curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/health"; then BACK=1; break; fi; sleep 1; done
  [ -n "$BACK" ] || fail "the app did not come back after a Docker restart"
  ok "back after a Docker restart, without the daemon"
fi
if answers "$OTHER"; then fail "a stopped app came back by itself"; fi
"${V[@]}" start other "${AT[@]}" >/dev/null || fail "start"
answers "$OTHER" || fail "a started app does not answer"
ok "stop and start behind the proxy"
load_start
"${V[@]}" remove other "${AT[@]}" > "$TMP/remove.json" || fail "remove: $(cat "$TMP/remove.json")"
no_gap "removing the app next to it"
if answers "$OTHER"; then fail "a removed app answers"; fi
[ -z "$(docker ps -aq --filter label=vessel.project=e2egap --filter label=vessel.workload=other)" ] || fail "a removed app has containers"
PLAN="$("${V[@]}" --inventory "$TMP/inv.json" plan --file "$TMP/manifest.json" | sed -n 's/.*"plan_id":\([0-9]*\).*/\1/p')"
"${V[@]}" apply --plan "$PLAN" >/dev/null || fail "apply after a removal"
"${V[@]}" deploy other "${AT[@]}" --image "$V1" >/dev/null || fail "an app that was removed can be made again"
answers "$OTHER" || fail "the app that was made again does not answer"
ok "a removed app is gone, and can be made again"

# Another port for an app that exists, and back with a rollback.
MOVED=$((PORT + 2))
apply() { PLAN="$("${V[@]}" --inventory "$TMP/inv.json" plan --file "$1" | sed -n 's/.*"plan_id":\([0-9]*\).*/\1/p')"; "${V[@]}" apply --plan "$PLAN" >/dev/null || fail "apply $1"; }
BEFORE="$("${V[@]}" deploy other "${AT[@]}" --image "$V1" | grep -o 'release\\*":[0-9]*' | head -n 1 | tr -dc 0-9)"
[ -n "$BEFORE" ] || fail "no release in the answer"
sed "s/\"host_port\":$OTHER/\"host_port\":$MOVED/" "$TMP/manifest.json" > "$TMP/moved.json"
apply "$TMP/moved.json"
answers "$OTHER" || fail "an apply alone moved the port"
"${V[@]}" deploy other "${AT[@]}" --image "$V1" >/dev/null || fail "deploy with another port"
answers "$MOVED" || fail "the app does not answer at its new port"
if answers "$OTHER"; then fail "the app still answers at its old port"; fi
"${V[@]}" rollback other "${AT[@]}" --to "$BEFORE" >/dev/null || fail "rollback to the old port"
answers "$OTHER" || fail "a rollback does not bring the old port back"
apply "$TMP/manifest.json"
ok "an app moves to another port, and back"

# 8. Off again.
"${V[@]}" proxy disable >/dev/null || fail "proxy disable"
deploy "$V1" >/dev/null || fail "deploy after disable"
serves vessel-e2egap-staging-web "after disable"
"${V[@]}" deploy other --server here --project e2egap --env staging --image "$V1" >/dev/null || fail "second app after disable"
case "$("${V[@]}" proxy status)" in *'"apps":[]'*) ;; *) fail "the proxy still has apps: $("${V[@]}" proxy status)" ;; esac
kill "$PROXY_PID"; wait "$PROXY_PID" 2>/dev/null || true; PROXY_PID=""
curl -fsS -o /dev/null "http://127.0.0.1:$PORT/health" || fail "the app does not answer without the proxy"
ok "proxy disabled and stopped"
"${V[@]}" stop web "${AT[@]}" >/dev/null || fail "stop without the proxy"
if answers "$PORT"; then fail "a stopped app answers without the proxy"; fi
"${V[@]}" start web "${AT[@]}" >/dev/null || fail "start without the proxy"
answers "$PORT" || fail "a started app does not answer without the proxy"
BEFORE="$("${V[@]}" deploy web "${AT[@]}" --image "$V1" | grep -o 'release\\*":[0-9]*' | head -n 1 | tr -dc 0-9)"
sed "s/\"host_port\":$PORT/\"host_port\":$MOVED/" "$TMP/manifest.json" > "$TMP/moved.json"
apply "$TMP/moved.json"
"${V[@]}" deploy web "${AT[@]}" --image "$V1" >/dev/null || fail "deploy with another port, without the proxy"
answers "$MOVED" || fail "no answer at the new port without the proxy"
"${V[@]}" rollback web "${AT[@]}" --to "$BEFORE" >/dev/null || fail "rollback to the old port without the proxy"
answers "$PORT" || fail "a rollback does not bring the old port back without the proxy"
"${V[@]}" remove web "${AT[@]}" >/dev/null || fail "remove without the proxy"
[ -z "$(containers)" ] || fail "a removed app has containers: $(containers)"
ok "stop, start and remove without the proxy"
echo "e2e-gapless: ALL OK"
