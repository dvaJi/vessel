#!/usr/bin/env python3
"""What the server and its apps use, and the messages about problems, with real Docker and a chat stand-in.

    python3 scripts/e2e-monitor.py dist/vessel

Needs Docker with Compose, curl and age. The daemon looks once a minute and once when it starts, so this
restarts it instead of waiting.
"""
import atexit, ctypes, http.server, json, os, re, shutil, subprocess, sys, tempfile, threading, time

BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else "dist/vessel")
TMP = tempfile.mkdtemp(prefix="vessel-mon.")
DB, STATE, SOCK = f"{TMP}/v.db", f"{TMP}/state", f"{TMP}/d.sock"
IMAGE = "traefik/whoami:v1.11.0"
SECRET, PROJECT = "very-secret-path-123", "e2emon"
APP = f"local/{PROJECT}/staging/web"
got, seen_args, stop = [], set(), threading.Event()
answer, daemon = 200, None


def check(what, good, detail=""):
    if not good:
        print(f"e2e-monitor: FAIL: {what}: {detail}", file=sys.stderr)
        sys.exit(1)
    print(f"ok: {what}", flush=True)


def run(*argv, **kw):
    return subprocess.run(argv, capture_output=True, text=True, timeout=120, **kw)


def vessel(*args, stdin="", want=0):
    r = run(BIN, "--db", DB, *args, "--state-dir", STATE, input=stdin)
    if r.returncode != want:
        check(f"vessel {' '.join(args)}", False, f"exit {r.returncode}: {r.stdout} {r.stderr}")
    return json.loads(r.stdout)


class Chat(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        if answer == 200:
            got.append((self.path, json.loads(body)))
        self.send_response(answer)
        self.end_headers()

    def log_message(self, *_):
        pass


def watch_args():
    while not stop.is_set():
        for p in filter(str.isdigit, os.listdir("/proc")):
            try:
                seen_args.add(open(f"/proc/{p}/cmdline").read())
            except OSError:
                pass
        time.sleep(0.01)


def halt():
    global daemon
    if daemon:
        daemon.kill()
        daemon.wait()
        daemon = None


def small_pages():
    """PR_SET_THP_DISABLE. With huge pages a few bytes can count as 2 MB, and whether they are on differs between systems."""
    ctypes.CDLL(None).prctl(41, 1, 0, 0, 0)


def look():
    """Starts the daemon anew, and waits until it has measured once more and dealt with what it found."""
    global daemon
    halt()
    before = vessel("usage")["host"]["at"]
    daemon = subprocess.Popen([BIN, "--db", DB, "daemon", "--socket", SOCK, "--state-dir", STATE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=small_pages)
    for _ in range(100):
        if vessel("usage")["host"]["at"] > before:
            break
        time.sleep(0.2)
    else:
        check("the daemon measures when it starts", False)
    time.sleep(4)  # docker stats takes two seconds, and the messages go last
    return vessel("usage")


def clean():
    stop.set()
    halt()
    ids = run("docker", "ps", "-aq", "--filter", f"label=vessel.project={PROJECT}").stdout.split()
    if ids:
        run("docker", "unpause", *ids)
        run("docker", "rm", "-f", *ids)
    run("docker", "network", "rm", f"vessel-{PROJECT}-staging")
    shutil.rmtree(TMP, ignore_errors=True)


def main():
    global answer
    atexit.register(clean)
    chat = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Chat)
    threading.Thread(target=chat.serve_forever, daemon=True).start()
    threading.Thread(target=watch_args, daemon=True).start()
    os.makedirs(STATE)
    manifest, inventory = f"{TMP}/m.json", f"{TMP}/i.json"
    json.dump({"project": PROJECT, "environment": "staging", "destination": "local", "workloads": [{"name": "web", "image": IMAGE, "port": 80, "host_port": 18099, "memory": "64m"}]}, open(manifest, "w"))
    json.dump({"servers": [{"alias": "local", "ssh": "localhost"}]}, open(inventory, "w"))
    plan = vessel("plan", "--file", manifest, "--inventory", inventory)
    vessel("apply", "--plan", str(plan["plan_id"]))
    vessel("deploy", "web", "--server", "local", "--project", PROJECT, "--env", "staging", "--image", IMAGE)
    started = time.time()

    l = vessel("alerts", "set", "team", "--kind", "slack", stdin=f"http://127.0.0.1:{chat.server_port}/{SECRET}\n")
    check("a channel is stored without showing its address", l["channels"][0]["name"] == "team" and SECRET not in json.dumps(l) and SECRET.encode() not in open(DB, "rb").read(), l)
    check("a test message arrives", vessel("alerts", "test", "team")["delivered"] and got.pop()[1]["text"].endswith("Test: alerts from Vessel arrive here"))

    time.sleep(max(0, started + 62 - time.time()))
    look()
    u = look()
    h, a = u["host"], u["apps"][0]
    check("the server is measured", h["cores"] == os.cpu_count() and h["memory_total"] > h["memory"] > 2**20 and h["disk_total"] > h["disk"] > 0 and 0 <= h["cpu"] <= h["cores"] * 1000, h)
    check("the app is measured, with its limit", a["workload"] == "web" and 2**18 < a["memory"] < 2**26 and a["max_memory"] == 2**26, a)
    # Its own memory, without the program's code. Every thread that keeps some of its own shows up here.
    own = int(re.search(r"RssAnon:\s+(\d+)", open(f"/proc/{daemon.pid}/status").read())[1]) / 1024
    check(f"the daemon stays small ({own:.1f} MB of its own)", own < 8, own)
    check("nothing is wrong", not u["problems"] and not got, (u["problems"], got))

    box = run("docker", "ps", "-q", "--filter", f"label=vessel.project={PROJECT}").stdout.strip()
    run("docker", "pause", box)
    look()
    check("one look alone tells nobody", not got, got)
    answer = 500
    u = look()
    waiting = vessel("alerts", "list")["channels"][0]
    check("a chat service that fails is no loss", waiting["waiting"] == 1 and "HTTP 500" in waiting["error"] and not got, waiting)
    answer = 200
    look()
    check("the app that is down is told once", [(p, "Problem: " + APP in b["text"]) for p, b in got] == [(f"/{SECRET}", True)] and [p["key"] for p in u["problems"]] == [f"app:{APP}"], (got, u["problems"]))
    run("docker", "unpause", box)
    u = look()
    check("and once when it is over", len(got) == 2 and "Solved: " + APP in got[1][1]["text"] and not u["problems"], (got, u["problems"]))
    check("no process ever showed the address", not [x for x in seen_args if SECRET in x] and len(seen_args) > 20)
    print("e2e-monitor: PASS")


main()
