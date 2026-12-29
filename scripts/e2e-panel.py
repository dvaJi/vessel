#!/usr/bin/env python3
"""The web panel over HTTP, with two servers: one on this machine and one behind a real sshd whose key may
only run `vessel rpc`. Needs Docker with Compose, OpenSSH (client and server), age and curl. No root.

usage: python3 scripts/e2e-panel.py dist/vessel [--keep]   (--keep leaves everything running until Enter)
"""
import concurrent.futures, getpass, json, os, pathlib, re, shutil, signal, socket, subprocess, sys, tempfile, time, urllib.error, urllib.request

BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else "dist/vessel")
IMAGE = os.environ.get("IMAGE", "traefik/whoami:v1.11.0")
TMP = pathlib.Path(tempfile.mkdtemp(prefix="vpanel-", dir="/tmp"))  # short: Unix sockets allow about 100 characters
PROJECT = "e2epanel"
procs = []


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def fail(what):
    print("e2e-panel: FAIL:", what, file=sys.stderr)
    for log in TMP.glob("*.log"):
        print(f"--- {log.name}\n{log.read_text()[-3000:]}", file=sys.stderr)
    raise SystemExit(1)


def ok(what):
    print("ok:", what)


def expect(cond, what):
    if not cond:
        fail(what)


def start(name, *cmd, **kw):
    p = subprocess.Popen(cmd, stdout=open(TMP / f"{name}.log", "a"), stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True, **kw)
    procs.append(p)
    return p


def wait_for(what, cond, seconds=20):
    end = time.time() + seconds
    while time.time() < end:
        if cond():
            return
        time.sleep(0.05)
    fail(f"{what} did not happen in {seconds} s")


def vessel(*args, **kw):
    r = subprocess.run([BIN, *args], capture_output=True, text=True, timeout=60, **kw)
    expect(r.returncode == 0, f"vessel {' '.join(args)}: {r.stdout}{r.stderr}")
    return json.loads(r.stdout)


PORT = free_port()
URL = f"http://127.0.0.1:{PORT}"


def api(action, body=None, token="", headers=None, want=200):
    req = urllib.request.Request(f"{URL}/api/{action}", json.dumps(body or {}).encode(), {"Content-Type": "application/json", "Authorization": f"Bearer {token or '-'}", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            status, data = r.status, json.load(r)
    except urllib.error.HTTPError as e:
        status, data = e.code, json.load(e)
    expect(status == want, f"{action} {body}: expected {want}, got {status} {data}")
    return data


def call(token, server, op, payload=None, confirm="", want=200):
    return api("call", {"server": server, "op": op, "payload": json.dumps(payload) if payload else "", "confirm": confirm}, token, want=want)


def open_link(link, password):
    return api("accept", {"link": link.split("#link=")[1], "password": password})["token"]


def job(token, server, job_id):
    end = time.time() + 180
    while time.time() < end:
        j = call(token, server, "job.get", {"id": job_id})
        if j["state"] in ("done", "failed"):
            return j
        time.sleep(0.2)
    fail(f"job {job_id} on {server} never ended")


def daemon(name):
    d = TMP / name
    d.mkdir(mode=0o700)
    vessel("--db", str(d / "vessel.db"), "principal", "add", "panel", "--role", "panel", "--uid", str(os.getuid()))
    start(name, BIN, "--db", str(d / "vessel.db"), "--state-dir", str(d / "state"), "--socket", str(d / "s"), "daemon")
    wait_for(f"daemon {name}", (d / "s").exists)
    return d


def sshd(authorized):
    d = TMP / "sshd"
    d.mkdir(mode=0o700)
    subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(d / "host")], check=True)
    (d / "authorized").write_text(authorized)
    port = free_port()
    (d / "config").write_text(f"Port {port}\nListenAddress 127.0.0.1\nHostKey {d}/host\nPidFile {d}/pid\nAuthorizedKeysFile {d}/authorized\n"
                              "PasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM no\nStrictModes no\n")
    exe = shutil.which("sshd") or "/usr/sbin/sshd"
    start("sshd", exe, "-D", "-e", "-f", str(d / "config"))
    wait_for("sshd", lambda: "listening" in (TMP / "sshd.log").read_text())
    finger = subprocess.run(["ssh-keygen", "-lf", str(d / "host.pub")], capture_output=True, text=True, check=True).stdout.split()[1]
    return d, port, finger


def create(token, server, environment, host_port, confirm=""):
    where = {"server": server, "project": PROJECT, "environment": environment}
    manifest = {"version": 1, "project": PROJECT, "environment": environment, "destination": server, "workloads": [
        {"name": "web", "image": EXACT, "port": 80, "host_port": host_port, "readiness": "/health", "routes": [{"host": f"{server}-{environment}.example.com", "exposure": "public"}]}]}
    plan = api("plan", {"server": server, "manifest": manifest}, token)
    expect(plan["actions"], "a plan has actions")
    call(token, server, "apply", {"plan_id": plan["plan_id"]})
    return where


def main():
    global EXACT
    subprocess.run(["docker", "pull", "-q", IMAGE], check=True, stdout=subprocess.DEVNULL)
    EXACT = subprocess.run(["docker", "image", "inspect", "--format", "{{index .RepoDigests 0}}", IMAGE], capture_output=True, text=True, check=True).stdout.strip()

    here, there = daemon("here"), daemon("there")
    panel_dir = TMP / "panel"
    P = ["panel", "--dir", str(panel_dir), "--port", str(PORT), "--socket", str(here / "s")]
    start("panel", BIN, *P[:1], "run", *P[1:])
    wait_for("the panel", lambda: '"ok":true' in (TMP / "panel.log").read_text())
    if shutil.which("node"):
        # A name that is declared twice would leave the page empty, and nothing else here would notice.
        js = urllib.request.urlopen(f"{URL}/panel.js", timeout=10).read()
        (TMP / "panel.mjs").write_bytes(js)
        r = subprocess.run(["node", "--check", TMP / "panel.mjs"], capture_output=True, text=True)
        expect(r.returncode == 0, f"the script of the page: {r.stderr}")
        ok("the script of the page is valid")
    expect((panel_dir.stat().st_mode & 0o777) == 0o700, "the panel's directory is private")
    expect(((panel_dir / "id_ed25519").stat().st_mode & 0o777) == 0o600, "the panel's key is private")

    # The page needs no sign-in, everything else does.
    with urllib.request.urlopen(URL) as r:
        policy = r.headers["Content-Security-Policy"]
        expect("default-src 'none'" in policy and policy.endswith("form-action https://github.com"), f"the page has a strict policy: {policy}")
    for action in ("me", "call", "servers", "people", "plan", "events"):
        api(action, want=401)
    api("hello", headers={"Host": "evil.example"}, want=421)
    api("hello", headers={"Cf-Connecting-Ip": "203.0.113.9"}, want=403)
    api("hello", headers={"Origin": "https://evil.example"}, want=403)

    link = vessel("panel", "user", "add", "alice", "--role", "administrator", "--dir", str(panel_dir))["link"]
    expect(link.startswith(URL + "/#link="), f"the link has the panel's address: {link}")
    alice = open_link(link, "correct horse battery")
    api("accept", {"link": link.split("#link=")[1], "password": "correct horse battery"}, want=403)
    expect(api("login", {"name": "alice", "password": "correct horse battery"})["token"] != alice, "every sign-in is a session of its own")
    api("login", {"name": "alice", "password": "wrong horse battery"}, want=403)
    dan = open_link(api("person.add", {"name": "dan", "role": "deployment_agent"}, alice)["link"], "another good password")
    eve = open_link(api("person.add", {"name": "eve", "role": "observer"}, alice)["link"], "a third good password")
    ok("people sign in with a password that they chose through a one-time link")

    # A server on this machine and one over SSH.
    api("server.add", {"name": "here"}, alice)
    line = api("servers", {}, alice)["authorized_line"]
    expect(line.startswith('restrict,command="/usr/local/bin/vessel rpc --socket /run/vessel/daemon.sock" ssh-ed25519 '), f"the line for authorized_keys: {line}")
    plain = line.split('" ', 1)[1]
    d, ssh_port, finger = sshd(plain + "\n")
    remote = {"name": "there", "host": "127.0.0.1", "port": ssh_port, "user": getpass.getuser()}
    seen = api("server.scan", remote, alice)
    expect(seen["fingerprint"] == finger, f"fingerprint {seen} is not {finger}")
    remote["host_key"] = seen["host_key"]
    said = api("server.add", remote, alice, want=409)["message"]
    expect("opens a shell" in said, f"a key with a shell must be refused: {said}")
    (d / "authorized").write_text(line.replace("/usr/local/bin/vessel", BIN).replace("/run/vessel/daemon.sock", str(there / "s")) + "\n")
    api("server.add", remote, alice)
    expect(call(alice, "there", "whoami") == {"name": "panel/alice", "role": "administrator"}, "the other server hears who asks")
    ok("a server over SSH needs a confirmed host key and a login that only runs `vessel rpc`")

    api("zone.set", {"name": "example.com", "account": "", "zone_id": ""}, alice)
    ports = {}
    for server in ("here", "there"):
        ports[server] = free_port()
        where = create(alice, server, "staging", ports[server])
        j = job(dan, server, call(dan, server, "deploy", {**where, "workload": "web", "image": EXACT, "idempotency_key": server})["id"])
        expect(j["state"] == "done" and j["principal"] == "panel/dan", f"deploy on {server}: {j}")
        urllib.request.urlopen(f"http://127.0.0.1:{ports[server]}/health", timeout=5)
        if server == "here":
            # Both servers are one Docker here, so the names would clash.
            info = call(eve, server, "app.get", {**where, "workload": "web"})
            expect([c["state"] for c in info["containers"]] == ["running"], f"live state: {info}")
            r = call(dan, server, "settings.set", {**where, "secret": True, "values": [{"name": "TOKEN", "value": "hunter2-panel"}]})
            expect(r["changed"] == ["TOKEN"], f"secret: {r}")
            expect("hunter2" not in json.dumps(call(alice, server, "settings.list", where)), "a secret cannot be read back")
            j = job(dan, server, call(dan, server, "deploy", {**where, "workload": "web", "image": EXACT})["id"])
            expect(j["state"] == "done", f"second deploy: {j}")
            logs = call(dan, server, "app.logs", {**where, "workload": "web", "lines": 50})
            expect("Starting up" in logs["text"] and "hunter2" not in logs["text"], f"logs: {logs}")
            j = job(dan, server, call(dan, server, "app.restart", {**where, "workload": "web"})["id"])
            expect(j["state"] == "done", f"restart: {j}")
            history = call(eve, server, "history", {**where, "workload": "web"})["releases"]
            old = min(r["id"] for r in history)
            steps = call(dan, server, "rollback", {**where, "workload": "web", "to_release": old, "dry_run": True})
            expect(steps["dry_run"] and steps["steps"], f"rollback preview: {steps}")
            j = job(dan, server, call(dan, server, "rollback", {**where, "workload": "web", "to_release": old})["job_id"])
            expect(j["state"] == "done", f"rollback: {j}")

            app = {**where, "workload": "web"}
            call(eve, server, "app.stop", app, want=403)
            j = job(dan, server, call(dan, server, "app.stop", app)["id"])
            expect(j["state"] == "done", f"stop: {j}")
            info = call(eve, server, "app.get", app)
            expect(info["placement"]["status"] == "stopped" and all(c["state"] != "running" for c in info["containers"]), f"stopped: {info}")
            expect("stopped" in call(dan, server, "app.restart", app, want=409)["message"], "a stopped app is not restarted")
            j = job(dan, server, call(dan, server, "app.start", app)["id"])
            expect(j["state"] == "done", f"start: {j}")
            urllib.request.urlopen(f"http://127.0.0.1:{ports[server]}/health", timeout=5)

            call(dan, server, "app.remove", app, confirm="web", want=403)
            call(alice, server, "app.remove", app, want=400)
            j = job(alice, server, call(alice, server, "app.remove", {**app, "delete_data": True}, confirm="web")["id"])
            expect(j["state"] == "done", f"remove: {j}")
            expect(not call(eve, server, "placements.list")["placements"], "a removed app is not listed")
            expect(not call(eve, server, "routes.list")["routes"], "a removed app has no address")
            call(eve, server, "app.get", app, want=404)
            remove_containers()
    ok("deploy, secrets, logs, restart, rollback, stop, start and remove work here; deploy works over SSH")

    # Production.
    remove_containers()
    where = create(alice, "here", "production", free_port())
    deploy = {**where, "workload": "web", "image": EXACT}
    call(alice, "here", "deploy", deploy, want=400)
    call(alice, "here", "deploy", deploy, confirm="wrong", want=400)
    call(dan, "here", "deploy", deploy, confirm="web", want=403)
    call(dan, "here", "app.logs", {**where, "workload": "web"}, want=403)
    call(eve, "here", "deploy", {**deploy, "environment": "staging"}, want=403)
    call(dan, "here", "audit.list", want=403)
    j = job(alice, "here", call(alice, "here", "deploy", deploy, confirm="web")["id"])
    expect(j["state"] == "done", f"production deploy: {j}")
    audit = call(alice, "here", "audit.list", {"limit": 5})["events"]
    expect(audit[0]["principal"] == "panel/alice" and audit[0]["action"] == "deploy", f"audit: {audit[0]}")
    ok("only administrators deploy to production, only with the name typed, and the server logs who")

    # Databases: scripts/e2e-databases.py runs them; here it is about who may do what.
    new = {"server": "here", "destination": "here", "kind": "postgres", "name": "db", "project": PROJECT}
    api("db.create", new, alice, want=400)
    api("db.create", {**new, "environment": "staging"}, dan, want=403)
    back = {**where, "workload": "web", "snapshot": "0" * 12}
    call(alice, "here", "restore", {**back, "environment": "staging"}, want=400)
    call(dan, "here", "restore", {**back, "environment": "staging"}, confirm="web", want=403)
    call(dan, "here", "backup.target.set", {"server": "here", "name": "x", "bucket": "buck"}, want=403)
    expect(call(eve, "here", "backup.list") == {"backups": [], "plans": []}, "a viewer sees the list of backups")
    ok("only administrators create databases, name buckets and restore, each with the name typed")

    # Builds: scripts/e2e-builds.py runs them; here it is about who may do what.
    app = {**where, "workload": "web"}
    call(alice, "here", "build", app, want=400)
    call(alice, "here", "build.auto", {**app, "auto": True}, want=400)
    expect("not built from a repository" in call(alice, "here", "build", app, confirm="web", want=400)["message"], "an app from an image is not built")
    call(dan, "here", "build", app, confirm="web", want=403)
    call(eve, "here", "build", {**app, "environment": "staging"}, want=403)
    for op in ("github.repos", "github.token", "github.app", "github.disconnect", "builder.set"):
        call(dan, "here", op, {"token": "x"}, want=403)
    expect(call(eve, "here", "github.status")["kind"] == "", "a viewer sees whether GitHub is connected")
    call(dan, "here", "preview.approve", {**app, "pr": 1, "commit": "0" * 40}, want=403)
    call(eve, "here", "preview.approve", {**app, "pr": 1, "commit": "0" * 40}, want=403)
    call(dan, "here", "preview.remove", {**app, "pr": 1}, want=404)
    expect(call(eve, "here", "preview.list", app)["previews"] == [], "a viewer sees previews")
    ok("only administrators allow the code of forks")
    ok("builds need the same rights as deploys, and only administrators connect GitHub")

    # One server is down: the others still answer, at once.
    os.killpg(next(p for p in procs if "sshd" in p.args[0]).pid, signal.SIGTERM)
    subprocess.run(["pkill", "-u", str(os.getuid()), "-f", f"ssh: {panel_dir}/"], check=False)
    with socket.create_server(("127.0.0.1", ssh_port), reuse_port=False) as mute:  # accepts and says nothing
        with concurrent.futures.ThreadPoolExecutor(40) as ex:
            # As many as several open tabs send, and more than the panel has workers.
            slow = [ex.submit(call, alice, "there", "status", None, "", 502) for _ in range(40)]
            time.sleep(0.3)
            t = time.time()
            for _ in range(5):
                call(alice, "here", "status")
            took = time.time() - t
            expect(took < 2 and not all(f.done() for f in slow), f"five requests took {took:.1f} s beside a silent server")
            said = [f.result(timeout=40)["message"] for f in slow]
        mute.close()
    expect(all("there" in m for m in said), f"what is wrong with the silent server: {said}")
    ok(f"a silent server delays nobody else (5 requests in {took * 1000:.0f} ms)")

    api("person.role", {"name": "dan", "role": "observer"}, alice)
    call(dan, "here", "deploy", {**deploy, "environment": "staging"}, want=403)
    api("person.remove", {"name": "eve"}, alice)
    api("me", {}, eve, want=401)
    api("person.remove", {"name": "alice"}, alice, want=409)
    stored = b"".join(f.read_bytes() for f in panel_dir.glob("panel.db*"))
    for secret in (alice, dan, "correct horse battery", link.split("#link=")[1]):
        expect(secret.encode() not in stored, "a password, session or link is stored readable")
    ok("a changed role and a removed person count at once; the database holds no usable sign-in")
    if "--keep" in sys.argv:
        print(json.dumps({"url": URL, "name": "alice", "password": "correct horse battery"}), flush=True)
        sys.stdin.readline()
    print("e2e-panel: ALL OK")


def remove_containers():
    ids = subprocess.run(["docker", "ps", "-aq", "--filter", f"label=vessel.project={PROJECT}"], capture_output=True, text=True).stdout.split()
    if ids:
        subprocess.run(["docker", "rm", "-f", *ids], stdout=subprocess.DEVNULL)


signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))  # `timeout` and `pkill` must not skip the cleanup
try:
    main()
finally:
    subprocess.run(["pkill", "-u", str(os.getuid()), "-f", f"ssh: {TMP}/"], check=False)
    for p in procs:
        try:
            os.killpg(p.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    remove_containers()
    for e in ("staging", "production"):
        subprocess.run(["docker", "network", "rm", f"vessel-{PROJECT}-{e}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    shutil.rmtree(TMP, ignore_errors=True)
