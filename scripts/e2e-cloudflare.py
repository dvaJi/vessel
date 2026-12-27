#!/usr/bin/env python3
"""The connection to Cloudflare, against a stand-in for its API that keeps tunnels, rules and records.

    python3 scripts/e2e-cloudflare.py dist/vessel

Needs Docker, curl and age. cloudflared is the real one. Its key is made up, so it never gets a connection:
what is checked is how it runs, not that visitors arrive.
"""
import atexit, base64, http.server, json, os, re, shutil, subprocess, sys, tempfile, threading, time, urllib.parse

BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else "dist/vessel")
TMP = tempfile.mkdtemp(prefix="vessel-cf.")
DB, STATE, SOCK = f"{TMP}/v.db", f"{TMP}/state", f"{TMP}/d.sock"
TOKEN, ID = "cf-api-token-1234567890", "11111111-aaaa-bbbb-cccc-222222222222"
KEY = base64.b64encode(json.dumps({"a": "a" * 32, "t": ID, "s": base64.b64encode(b"tunnel-secret-0123456789-0123456").decode()}).encode()).decode()
seen_args, stop = set(), threading.Event()
daemon = None


def fail(why):
    print(f"e2e-cloudflare: FAIL: {why}", file=sys.stderr)
    sys.exit(1)


def check(what, good, detail=""):
    if not good:
        fail(f"{what}: {detail}")
    print(f"ok: {what}", flush=True)


def run(*argv, input=None):
    return subprocess.run(argv, input=input, capture_output=True, text=True, timeout=200)


def vessel(*args, input="", want=0):
    r = run(BIN, "--db", DB, *args, "--state-dir", STATE, input=input)
    if r.returncode != want:
        fail(f"vessel {' '.join(args)}: exit {r.returncode}, not {want}\n{r.stdout}\n{r.stderr}")
    return json.loads(r.stdout)


def rpc(op, **payload):
    r = run(BIN, "rpc", "--socket", SOCK, input=json.dumps({"v": 1, "id": "e2e", "op": op, "payload": json.dumps(payload)}) + "\n")
    a = json.loads(r.stdout)
    return json.loads(a["result"]) if a["ok"] else fail(f"{op}: {a['error_code']}: {a['error_message']}")


def cleanup():
    stop.set()
    if daemon:
        daemon.kill()
    run("docker", "rm", "-f", "vessel-tunnel")
    shutil.rmtree(TMP, ignore_errors=True)


class Cloudflare(http.server.BaseHTTPRequestHandler):
    tunnel, config, records, writes = None, None, {}, []

    def log_message(self, *_):
        pass

    def say(self, result, status=200, error=None):
        body = json.dumps({"success": status == 200, "errors": [error] if error else [], "messages": [], "result": result}).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def go(self):
        C, url = Cloudflare, urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(url.query))
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or "null")
        at, base = (self.command, url.path), "/accounts/acc1/cfd_tunnel"
        if self.command != "GET":
            C.writes.append(f"{self.command} {url.path}")
        if self.headers.get("Authorization") != f"Bearer {TOKEN}":
            return self.say(None, 403, {"code": 9109, "message": "Invalid access token"})
        if at == ("GET", "/zones"):
            return self.say([{"id": "zone1", "name": "example.com", "status": "active", "account": {"id": "acc1", "name": "E2E"}, "plan": {"price": 0}}])
        if at == ("GET", base):
            return self.say([C.tunnel] if C.tunnel and C.tunnel["name"] == q.get("name") else [])
        if at == ("POST", base):
            C.tunnel = {"id": ID, "name": body["name"], "config_src": body["config_src"], "deleted_at": None, "connections": [], "status": "inactive"}
            return self.say(C.tunnel)
        if url.path.startswith(f"{base}/{ID}") and not C.tunnel:
            return self.say(None, 404, {"code": 1003, "message": "Tunnel not found"})
        if at == ("GET", f"{base}/{ID}"):
            return self.say(C.tunnel)
        if at == ("DELETE", f"{base}/{ID}"):
            C.tunnel = None
            return self.say({})
        if at == ("GET", f"{base}/{ID}/token"):
            return self.say(KEY)
        if url.path == f"{base}/{ID}/configurations":
            if self.command == "PUT":
                rules = body["config"]["ingress"]
                if not rules or rules[-1].get("hostname"):
                    return self.say(None, 400, {"code": 1056, "message": "Bad Configuration: The last ingress rule must match all URLs"})
                C.config = body["config"]
            return self.say({"tunnel_id": ID, "version": len(C.writes), "config": C.config, "source": "cloudflare"})
        if at == ("GET", "/zones/zone1/dns_records"):
            return self.say([r for r in C.records.values() if r["name"] == q["name"] and r["type"] == q["type"]])
        if at == ("POST", "/zones/zone1/dns_records"):
            if any(r["name"] == body["name"] for r in C.records.values()):
                return self.say(None, 400, {"code": 81053, "message": "An A, AAAA, or CNAME record with that host already exists."})
            r = {"id": f"rec{len(C.writes)}", **body}
            C.records[r["id"]] = r
            return self.say(r)
        if self.command == "DELETE" and url.path.rsplit("/", 1)[1] in C.records:
            return self.say({"id": C.records.pop(url.path.rsplit("/", 1)[1])["id"]})
        self.say(None, 404, {"code": 7003, "message": f"no route {self.path}"})

    do_GET = do_POST = do_PUT = do_DELETE = go


def watch_args():
    while not stop.is_set():
        for p in filter(str.isdigit, os.listdir("/proc")):
            try:
                seen_args.add(open(f"/proc/{p}/cmdline").read())
            except OSError:
                pass
        time.sleep(0.01)


def put(port, *hosts):
    """Plans and applies through the daemon, with an inventory that has no Cloudflare ids and no domain."""
    app = {"name": "web", "image": "nginx@sha256:" + "0" * 64, "port": 80, "host_port": port, "routes": [{"host": h, "exposure": "public"} for h in hosts]}
    plan = rpc("plan.create", manifest={"project": "e2ecf", "destination": "local", "workloads": [app]}, inventory={"servers": [{"alias": "local", "ssh": "localhost"}]})
    return rpc("apply", plan_id=plan["plan_id"])


def main():
    global daemon
    atexit.register(cleanup)
    threading.Thread(target=watch_args, daemon=True).start()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Cloudflare)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    api = f"http://127.0.0.1:{server.server_port}"
    C = Cloudflare

    r = vessel("cloudflare", "connect", "--server", "local", "--api", api, input="wrong-token\n", want=2)
    check("a wrong token says what Cloudflare says, and makes nothing", "Invalid access token" in r["error"]["message"] and not C.writes, r)

    s = vessel("cloudflare", "connect", "--server", "local", "--api", api, input=TOKEN + "\n", want=1)
    check("one token makes the tunnel and finds the domain", s["connected"] and s["tunnel_name"] == "vessel-local" and s["domains"] == ["example.com"], s)
    check("without a real tunnel it says that cloudflared is not connected", "not connected" in s["error"], s)
    box = json.loads(run("docker", "inspect", "vessel-tunnel").stdout)[0]
    check("cloudflared runs as this user, without rights", box["Config"]["User"] == f"{os.getuid()}:{os.getgid()}" and box["HostConfig"]["ReadonlyRootfs"] and box["HostConfig"]["CapDrop"] == ["ALL"], box["Config"])
    check("its key is a private file and not in the container's description", KEY not in json.dumps(box) and oct(os.stat(f"{STATE}/tunnel/key").st_mode)[-3:] == "600")
    out = run("docker", "logs", "vessel-tunnel")
    log = out.stdout + out.stderr
    check("cloudflared took the key", ID in log and "not valid" not in log, log[-1500:])
    check("it listens on this machine only", "127.0.0.1:20240" in log and not re.search(r"metrics server on (0\.0\.0\.0|\[::\])", log), log[-1500:])

    daemon = subprocess.Popen([BIN, "--db", DB, "daemon", "--socket", SOCK, "--state-dir", STATE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    vessel("principal", "add", "e2e", "--role", "administrator", "--uid", str(os.getuid()))
    for _ in range(100):
        if os.path.exists(SOCK):
            break
        time.sleep(0.05)
    put(8081, "shop.example.com")
    want = lambda port: [{"hostname": "shop.example.com", "service": f"http://127.0.0.1:{port}"}, {"service": "http_status:404"}]
    check("an address needs only its name", C.config["ingress"] == want(8081) and [(r["name"], r["content"], r["proxied"]) for r in C.records.values()] == [("shop.example.com", f"{ID}.cfargotunnel.com", True)], C.config)
    C.config["ingress"][0]["originRequest"] = {"connectTimeout": 7}
    put(8082, "shop.example.com")
    check("a new port changes the rule, and keeps what was set at Cloudflare", C.config["ingress"][0] == {**want(8082)[0], "originRequest": {"connectTimeout": 7}} and len(C.records) == 1, C.config)
    r = vessel("cloudflare", "disconnect", want=2)
    check("no disconnecting while an address needs it", "shop.example.com" in r["error"]["message"], r)
    put(8082)
    check("an address goes with its rule and record", C.config["ingress"] == [{"service": "http_status:404"}] and not C.records, C.config)
    s = rpc("cloudflare.disconnect")
    left = run("docker", "ps", "-aq", "--filter", "name=vessel-tunnel").stdout
    check("disconnecting removes tunnel, container and key", not s["connected"] and not s["error"] and C.tunnel is None and not left and not os.path.exists(f"{STATE}/tunnel"), s)
    check("no process ever showed the token or the key", not [a for a in seen_args if TOKEN in a or KEY in a] and len(seen_args) > 20)
    print("e2e-cloudflare: PASS")


main()
