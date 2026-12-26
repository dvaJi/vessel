#!/usr/bin/env bash
# Deploys the ready-made apps with real Docker, by running the steps `vessel app new` prints, and
# checks that each one works. Needs root (it writes /etc/vessel/secrets), Docker, curl, openssl, python3.
#   sudo bash scripts/e2e-apps.sh dist/vessel [APP...]
# E2E_PORT sets the first port, so that two runs can share a machine.
set -euo pipefail

BIN="$(realpath "${1:-dist/vessel}")"
shift || true
APPS=("$@")
[ ${#APPS[@]} -gt 0 ] || APPS=(n8n uptime-kuma umami grafana vaultwarden forgejo)

# Everything this script creates carries a project name that starts with this.
PREFIX="e2eapps$RANDOM"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/vessel-apps.XXXXXX")"
JAR="$TMP/cookies"
# The login every new Umami starts with, from its documentation. Not a secret.
UMAMI_USER=admin
UMAMI_DEFAULT=umami
# Only for the Forgejo container of this run.
FORGEJO_PASS="T1!$(openssl rand -hex 16)"
cd "$TMP"

cleanup() {
  for app in "${APPS[@]}"; do
    local net="vessel-$PREFIX-$app-production"
    docker ps -aq --filter "label=vessel.project=$PREFIX-$app" | xargs -r docker rm -f >/dev/null 2>&1 || true
    docker volume ls -q --filter "name=^$net-" | xargs -r docker volume rm >/dev/null 2>&1 || true
    docker network rm "$net" >/dev/null 2>&1 || true
    rm -rf "/etc/vessel/secrets/$PREFIX-$app"
  done
  rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
  echo "e2e-apps: FAIL: $*" >&2
  docker ps -a --filter "label=vessel.project=$PROJECT" --format '{{.Names}}: {{.Status}}' >&2 || true
  for c in $(docker ps -aq --filter "label=vessel.project=$PROJECT"); do docker logs --tail 40 "$c" >&2 2>&1 || true; done
  exit 1
}
json() { python3 -c 'import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))' "$1"; }
status() { curl -s -o "$TMP/body" -w '%{http_code}' --max-time 10 "$@"; }
expect() { # wanted status, what it shows, curl arguments
  local want="$1" what="$2" got
  shift 2
  got="$(status "$@")" || true
  [ "$got" = "$want" ] || fail "$PROJECT: $what: wanted $want, got $got: $(head -c 400 "$TMP/body")"
  echo "  ok: $what"
}
secret() { cat "/etc/vessel/secrets/$PROJECT/production/$1"; }

works() { # APP URL
  case "$1" in
    n8n)
      expect 200 "web page" "$2/"
      expect 200 "settings" "$2/rest/settings"
      grep -q "https://$1.example.com/" "$TMP/body" || fail "n8n does not use the public address"
      ;;
    uptime-kuma)
      expect 200 "goes straight to its own setup" "$2/api/entry-page"
      expect 200 "web page" "$2/dashboard"
      ;;
    umami)
      expect 200 "tracking script" "$2/script.js"
      expect 200 "sign in, through its database" -H 'content-type: application/json' -d "{\"username\":\"$UMAMI_USER\",\"password\":\"$UMAMI_DEFAULT\"}" "$2/api/auth/login"
      ;;
    grafana)
      expect 200 "admin password from the secret" -u "admin:$(secret GRAFANA_ADMIN_PASSWORD)" "$2/api/org"
      expect 401 "default password refused" -u admin:admin "$2/api/org"
      ;;
    vaultwarden)
      expect 200 "web page" "$2/"
      rm -f "$JAR"
      expect 401 "wrong admin token refused" --data-urlencode "token=wrong" "$2/admin"
      expect 200 "admin token from the secret" -c "$JAR" --data-urlencode "token=$(secret ADMIN_TOKEN)" "$2/admin"
      sed -i 's/\tTRUE\t\([0-9]\)/\tFALSE\t\1/' "$JAR" # the cookie is for HTTPS only
      expect 200 "invite" -b "$JAR" -H 'content-type: application/json' -d '{"email":"someone@example.com"}' "$2/admin/invite"
      ;;
    forgejo)
      expect 200 "web page" "$2/"
      expect 403 "sign-up closed" -d "user_name=eve&email=eve@example.com&password=$FORGEJO_PASS&retype=$FORGEJO_PASS" "$2/user/sign_up"
      docker exec "vessel-$PROJECT-production-forgejo" forgejo admin user create --admin --username owner --email owner@example.com --password "$FORGEJO_PASS" >/dev/null || fail "cannot create the admin"
      expect 201 "create a repository" -u "owner:$FORGEJO_PASS" -H 'content-type: application/json' -d '{"name":"demo","auto_init":true}' "$2/api/v1/user/repos"
      expect 200 "git over HTTP" "$2/owner/demo.git/info/refs?service=git-upload-pack"
      ;;
  esac
}

ln -s "$BIN" "$TMP/vessel"
export PATH="$TMP:$PATH"
arch="$(docker version --format '{{.Server.Arch}}')"
vessel server add hel-1 --ssh hel-1.example.net --arch "$arch" >/dev/null
vessel zone add example.com >/dev/null

port="${E2E_PORT:-18080}"
for app in "${APPS[@]}"; do
  PROJECT="$PREFIX-$app"
  port=$((port + 1))
  echo "== $app"
  vessel app new "$app" --server hel-1 --host "$app.example.com" --exposure public --project "$PROJECT" --port "$port" >"$TMP/new.json"
  json '"\n".join(d["steps"])' <"$TMP/new.json" >"$TMP/steps"
  plan=""
  while IFS= read -r step <&3; do
    case "$step" in
      "vessel plan "*) plan="$(bash -c "$step" | json 'd["plan_id"]')" || fail "plan" ;;
      "vessel apply "*) vessel apply --plan "$plan" >/dev/null || fail "apply" ;; # memory provider: no Cloudflare here
      "docker exec "*) ;; # works() does this one with a known password
      *)
        out="$(bash -c "$step" 2>&1)" || fail "$step: $out"
        ;;
    esac
  done 3<"$TMP/steps"
  works "$app" "http://127.0.0.1:$port"
  # The file that Vessel would back up has to be the one that the app uses.
  for file in $(json '" ".join("/".join([w["mount_path"], w["sqlite"]]) for w in d["manifest"]["workloads"] if w.get("sqlite"))' <"$TMP/new.json"); do
    [ "$(docker exec "vessel-$PROJECT-production-$app" head -c 15 "$file")" = "SQLite format 3" ] || fail "$app has no SQLite file at $file"
    echo "  ok: keeps its data in $file"
  done

  # Data and settings must survive a second deploy, which recreates the containers.
  grep '^vessel deploy' "$TMP/steps" | while IFS= read -r step; do bash -c "$step" >"$TMP/again.json" || fail "second deploy: $(cat "$TMP/again.json")"; done
  case "$app" in
    grafana | umami | uptime-kuma | n8n) works "$app" "http://127.0.0.1:$port" ;;
    vaultwarden)
      rm -f "$JAR"
      expect 200 "admin token after a second deploy" -c "$JAR" --data-urlencode "token=$(secret ADMIN_TOKEN)" "http://127.0.0.1:$port/admin"
      sed -i 's/\tTRUE\t\([0-9]\)/\tFALSE\t\1/' "$JAR"
      expect 200 "the invited user is still there" -b "$JAR" "http://127.0.0.1:$port/admin/users/by-mail/someone@example.com"
      ;;
    forgejo) expect 200 "the repository is still there" "http://127.0.0.1:$port/api/v1/repos/owner/demo" ;;
  esac
  docker ps -aq --filter "label=vessel.project=$PROJECT" | xargs -r docker rm -f >/dev/null
done
echo "e2e-apps: all passed (${APPS[*]})"
