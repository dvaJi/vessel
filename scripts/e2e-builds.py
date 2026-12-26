#!/usr/bin/env python3
"""Builds from GitHub.

    python3 scripts/e2e-builds.py dist/vessel app
    REPO=owner/name BRANCH=main COMMIT=sha GITHUB_TOKEN=... python3 scripts/e2e-builds.py dist/vessel dockerfile|interrupted|railpack|preview

`preview` also takes PR=number, an open pull request with COMMIT as its newest one; without it that part is skipped.
`app` needs age and openssl: it is a GitHub App against a stand-in for GitHub that checks every signature.
The others need age and Docker with Compose and Buildx, and build the apps in scripts/fixtures/build from
the real GitHub. `interrupted` builds with the Dockerfile too, and then ends builds before they are done.
"""
import atexit, base64, hashlib, http.server, json, os, shutil, sqlite3, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request

BIN, MODE = os.path.realpath(sys.argv[1]), sys.argv[2]
TMP = tempfile.mkdtemp(prefix="vessel-build.")
DIR = f"{TMP}/v"
SECRET, RUNTIME = "npm-secret-1234567890", "runtime-secret-1234567890"
AT = dict(server="local", project="e2ebuild")
seen_args, stop = set(), threading.Event()
daemon = proxy = None


def sh(*argv, input=None, check=True, timeout=900):
    r = subprocess.run(argv, input=input, capture_output=True, text=True, timeout=timeout)
    if check and r.returncode:
        fail(f"{' '.join(argv)[:300]}: exit {r.returncode}\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}")
    return r


def fail(why):
    print(f"e2e-builds {MODE}: FAIL: {why}", file=sys.stderr)
    sys.exit(1)


def ok(what):
    print(f"ok {time.strftime('%X')}: {what}", flush=True)


def check(what, good, detail=""):
    if not good:
        fail(f"{what}: {detail}")


def cleanup():
    stop.set()
    for p in (daemon, proxy):
        if p and p.poll() is None:
            p.kill()
    if MODE != "app":
        for c in sh("docker", "ps", "-aq", "--filter", "label=vessel.project=e2ebuild", check=False).stdout.split():
            sh("docker", "rm", "-fv", c, check=False)
        env = {**os.environ, "BUILDX_CONFIG": f"{DIR}/state/buildx"}
        for b in builders():
            subprocess.run(["docker", "buildx", "rm", b.removeprefix("buildx_buildkit_").removesuffix("0")], env=env, capture_output=True)
        for i in sh("docker", "image", "ls", "-q", "vessel.local/build", check=False).stdout.split():
            sh("docker", "image", "rm", "-f", i, check=False)
        sh("docker", "network", "rm", "vessel-e2ebuild-production", "vessel-e2ebuild-preview", check=False)
    shutil.rmtree(TMP, ignore_errors=True)


def builders():
    return sh("docker", "ps", "-a", "--filter", "name=buildx_buildkit_vessel-", "--format", "{{.Names}}", check=False).stdout.split()


def watch_args():
    """Everything that any user of the host could read from the process list."""
    while not stop.is_set():
        for p in os.listdir("/proc"):
            if p.isdigit():
                try:
                    seen_args.add(open(f"/proc/{p}/cmdline").read().replace("\0", " "))
                except OSError:
                    pass
        time.sleep(0.01)


def vessel(*args, input=None, want=0):
    r = sh(BIN, "--db", f"{DIR}/vessel.db", "--state-dir", f"{DIR}/state", "--inventory", f"{DIR}/inv.json", *args, input=input, check=False)
    if r.returncode != want:
        fail(f"{' '.join(args)}: exit {r.returncode}, not {want}\n{r.stdout[-3000:]}\n{r.stderr[-1000:]}")
    return json.loads(r.stdout)


def sql(text, *params):
    db = sqlite3.connect(f"{DIR}/vessel.db", timeout=30)
    with db:
        rows = db.execute(text, params).fetchall()
    db.close()
    return rows


def start():
    os.makedirs(DIR)
    vessel("server", "add", "local", "--ssh", "localhost")
    vessel("principal", "add", "admin", "--role", "administrator", "--uid", str(os.getuid()))
    run_daemon()


def run_daemon():
    global daemon
    daemon = subprocess.Popen([BIN, "--db", f"{DIR}/vessel.db", "--state-dir", f"{DIR}/state", "--socket", f"{DIR}/sock", "daemon"], stdout=open(f"{DIR}/daemon.log", "a"), stderr=subprocess.STDOUT)
    for _ in range(300):
        if sh(BIN, "rpc", "--socket", f"{DIR}/sock", input='{"v":1,"op":"status"}\n', check=False).returncode == 0:
            return
        time.sleep(0.1)
    fail("the daemon does not answer")


def rpc(op, want=True, **payload):
    r = json.loads(sh(BIN, "rpc", "--socket", f"{DIR}/sock", input=json.dumps({"v": 1, "op": op, "payload": json.dumps(payload)}) + "\n").stdout)
    if r["ok"] != want:
        fail(f"{op}: {r}")
    return json.loads(r["result"]) if r["ok"] else r["error_message"]


def wait(job, want="done"):
    for _ in range(3000):
        j = rpc("job.get", id=job["id"])
        if j["state"] in ("done", "failed"):
            if j["state"] != want:
                log = rpc("build.log", job=job["id"])["text"] if j["kind"] == "build" else ""
                fail(f"job should be {want}: {json.dumps(j, indent=1)}\n{log[-4000:]}")
            return j
        time.sleep(0.2)
    fail(f"job {job['id']} does not end")


def nothing_leaked(*secrets):
    stop.set()
    for s in secrets:
        for a in seen_args:
            check("a secret is in the process list", s not in a, a[:200].replace(s, "***"))
        for root, _, files in os.walk(DIR):
            for f in files:
                path = f"{root}/{f}"
                if os.path.isfile(path):
                    check("a secret is in a file", s.encode() not in open(path, "rb").read(), path)
    ok("no secret in the process list or in Vessel's files")


# ---- a GitHub App


class GitHub(http.server.BaseHTTPRequestHandler):
    """Answers like GitHub, and refuses what GitHub would refuse."""
    count = {}

    def log_message(self, *a):
        pass

    def say(self, status, body):
        data = body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def signed(self):
        token = (self.headers.get("authorization") or "").removeprefix("Bearer ")
        try:
            head, claims, sig = token.split(".")
            pad = lambda x: base64.urlsafe_b64decode(x + "=" * (-len(x) % 4))
            c = json.loads(pad(claims))
            open(f"{TMP}/sig", "wb").write(pad(sig))
            r = subprocess.run(["openssl", "dgst", "-sha256", "-verify", f"{TMP}/pub.pem", "-signature", f"{TMP}/sig"], input=f"{head}.{claims}".encode(), capture_output=True)
            return r.returncode == 0 and json.loads(pad(head))["alg"] == "RS256" and c["iss"] == "42" and c["iat"] <= time.time() < c["exp"] <= time.time() + 600
        except ValueError:
            return False

    def go(self):
        path, method = self.path.split("?")[0], self.command
        GitHub.count[path] = GitHub.count.get(path, 0) + 1
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        if not self.headers.get("user-agent"):
            return self.say(403, {"message": "no user agent"})
        if path == "/app-manifests/good-code/conversions" and method == "POST":
            return self.say(201, {"id": 42, "slug": "vessel-e2e", "pem": open(f"{TMP}/key.pem").read(), "webhook_secret": None, "client_secret": "x", "owner": {"login": "ann"}})
        if path == "/app" or path.startswith("/app/") or path.endswith("/installation"):
            if not self.signed():
                return self.say(401, {"message": "A JSON web token could not be decoded"})
            if path == "/app":
                return self.say(200, {"id": 42, "slug": "vessel-e2e"})
            if path == "/app/installations":
                return self.say(200, [{"id": 7, "account": {"login": "ann", "type": "User"}, "suspended_at": None}])
            if path == "/app/installations/7/access_tokens" and json.loads(body)["permissions"] == {"pull_requests": "read", "metadata": "read"}:
                # An App from before previews. It still has to get its other tokens.
                return self.say(422, {"message": "The permissions requested are not granted to this installation."})
            if path == "/app/installations/7/access_tokens" and json.loads(body)["permissions"] == {"contents": "read", "metadata": "read"}:
                return self.say(201, {"token": "ghs_installation_token_1", "expires_at": "2030-01-01T00:00:00Z"})
            if path == "/repos/ann/shop/installation":
                return self.say(200, {"id": 7, "account": {"login": "ann"}})
            return self.say(404, {"message": "Not Found"})
        if self.headers.get("authorization") != "Bearer ghs_installation_token_1":
            return self.say(401, {"message": "Bad credentials"})
        if path == "/installation/repositories":
            return self.say(200, {"total_count": 1, "repositories": [{"full_name": "ann/shop", "private": True, "default_branch": "trunk", "description": None}]})
        if path == "/repos/ann/shop/branches":
            return self.say(200, [{"name": "trunk", "commit": {"sha": "a" * 40}}, {"name": "feat/x"}])
        self.say(404, {"message": "Not Found"})

    do_GET = do_POST = go


def github_app():
    sh("openssl", "genrsa", "-traditional", "-out", f"{TMP}/key.pem", "2048")
    sh("openssl", "rsa", "-in", f"{TMP}/key.pem", "-pubout", "-out", f"{TMP}/pub.pem")
    line = open(f"{TMP}/key.pem").read().split("\n")[3]
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), GitHub)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    api = f"http://127.0.0.1:{server.server_port}"
    check("a server without a connection says so", "not connected" in rpc("github.repos", want=False))
    check("a used code is refused", "GitHub" in rpc("github.app", want=False, code="bad-code", api=api))
    s = rpc("github.app", code="good-code", api=api)
    check("the App is connected", s["kind"] == "app" and s["accounts"] == ["ann"] and not s["error"] and s["install_url"].endswith("/apps/vessel-e2e/installations/new"), s)
    ok("a code from GitHub becomes the App, whose signature is good")
    check("repositories", rpc("github.repos")["repos"] == [{"full_name": "ann/shop", "private": True, "default_branch": "trunk"}])
    before = GitHub.count["/app/installations/7/access_tokens"]
    for _ in range(3):
        check("branches", rpc("github.branches", repo="ann/shop")["branches"] == ["trunk", "feat/x"])
    check("a token is used more than once", GitHub.count["/app/installations/7/access_tokens"] == before + 1, GitHub.count)
    check("a repository without the App", "installations/new" in rpc("github.branches", want=False, repo="ann/secret"))
    ok("repositories and branches, with one short-lived token")
    vessel("zone", "add", "example.com")
    add_app({"name": "web", "port": 8080, "git": {"repo": "ann/shop", "branch": "trunk", "previews": {"host": "pr-{pr}.example.com"}}})
    until("previews were looked for", lambda: rpc("preview.list", workload="web", **AT)["checked_at"], 90)
    e = rpc("preview.list", workload="web", **AT)["error"]
    check("an App without the right to read pull requests says so", "Pull requests: read" in e, e)
    check("and still reads code", rpc("github.branches", repo="ann/shop")["branches"] == ["trunk", "feat/x"])
    ok("an App without the new permission keeps building, and says what previews need")
    vessel("github", "disconnect")
    check("nothing is left", sql("SELECT count(*) FROM meta WHERE key LIKE 'github.%' AND value != ''")[0][0] == 0)
    s = vessel("github", "connect", "--app-id", "42", "--api", api, input=open(f"{TMP}/key.pem").read())
    check("the App with its key", s["name"] == "vessel-e2e" and s["accounts"] == ["ann"], s)
    sh("openssl", "genrsa", "-traditional", "-out", f"{TMP}/other.pem", "2048")
    vessel("github", "connect", "--app-id", "42", "--api", api, input=open(f"{TMP}/other.pem").read(), want=2)
    check("a wrong key changes nothing", vessel("github", "status")["name"] == "vessel-e2e")
    server.shutdown()
    server.server_close()
    check("GitHub is away", "cannot be reached" in vessel("github", "status")["error"])
    ok("the App by its key; a wrong key and an unreachable GitHub are said")
    nothing_leaked(line, "ghs_installation_token_1")


# ---- real builds


def page():
    # An app without an address gets a private port.
    ports = sh("docker", "ps", "--filter", "label=vessel.project=e2ebuild", "--filter", "label=vessel.workload=web", "--format", "{{.Ports}}").stdout.split("->")[0].strip()
    check("the app has a port on this machine only", ports.startswith("127.0.0.1:"), ports)
    text = urllib.request.urlopen(f"http://{ports}/", timeout=10).read().decode()
    return dict(l.split("=", 1) for l in text.splitlines() if "=" in l)


def add_app(*workloads):
    json.dump({"project": "e2ebuild", "destination": "local", "workloads": list(workloads)}, open(f"{TMP}/m.json", "w"))
    vessel("apply", "--plan", str(vessel("plan", "--file", f"{TMP}/m.json")["plan_id"]))


def app(name, directory, **more):
    return {"name": name, "port": 8080, "readiness": "/", "git": {"repo": os.environ["REPO"], "branch": os.environ["BRANCH"], "path": f"scripts/fixtures/build/{directory}", **more}}


def real(kind):
    token, commit = os.environ["GITHUB_TOKEN"], os.environ["COMMIT"]
    web = app("web", {"dockerfile": "dockerfile", "railpack": "node"}[kind])
    add_app(web, app("hungry", "hungry"), app("slow", "slow"))
    s = vessel("github", "connect", input=token)
    check("connected", s["kind"] == "token" and not s["error"], s)
    at = ["--server", "local", "--project", "e2ebuild", "--workload", "web"]
    vessel("vars", "set", "GREETING=hello, you", "--build", *at)
    vessel("secrets", "set", "NPM_TOKEN", "--build", *at, input=SECRET)
    vessel("secrets", "set", "RUNTIME_ONLY", *at, input=RUNTIME)
    ok("connected, with values for the build and for the app")

    job = rpc("build", workload="web", commit=commit, **AT)
    # Meanwhile the daemon answers, and shows what the build says.
    live = ""
    while rpc("job.get", id=job["id"])["state"] in ("queued", "running"):
        live = rpc("build.log", job=job["id"])["text"] or live
        check("the log hides the secrets while the build runs", SECRET not in live and token not in live)
        time.sleep(0.3)
    done = wait(job)
    check("there was a log to follow", "#1" in live, live)
    first = rpc("build.list", workload="web", **AT)["builds"][0]["build"]
    check("the build is recorded", first["commit_id"] == commit and first["builder"] == kind and first["image_id"].startswith("sha256:"), first)
    wait({"id": first["deploy_job"]})
    p = page()
    check("values for the build", p["greeting"] == "hello, you" and p["secret"] == hashlib.sha256(SECRET.encode()).hexdigest(), p)
    check("values for the app", p["runtime"] == RUNTIME, p)
    check("GitHub's token is out of reach, and build secrets are not in the app", p.get("github", "hidden") == "hidden" and p.get("build-secret-at-runtime", "hidden") == "hidden", p)
    log = rpc("build.log", job=job["id"])["text"]
    if kind == "dockerfile":
        check("the build printed its secret and the log hides it", "the build prints " in log and SECRET not in log, log[-3000:])
    history = sh("docker", "history", "--no-trunc", first["image"]).stdout + sh("docker", "image", "inspect", first["image"]).stdout
    check("the image tells no secret", SECRET not in history and token not in history and RUNTIME not in history)
    # Everything the container can read, not only what the image says about itself.
    files = subprocess.run(["docker", "export", *sh("docker", "ps", "-q", "--filter", "label=vessel.project=e2ebuild", "--filter", "label=vessel.workload=web").stdout.split()], capture_output=True, timeout=120)
    check("the files of the app can be read", files.returncode == 0 and len(files.stdout) > 100_000, files.stderr)
    check("the files of the app tell no secret", not any(s.encode() in files.stdout for s in (SECRET, token)))
    check("nothing of the repository is left", os.listdir(f"{DIR}/state/builds") == [f"{job['id']}.log"], os.listdir(f"{DIR}/state/builds"))
    limits = json.loads(sh("docker", "inspect", *builders()).stdout)[0]["HostConfig"]
    check("the builder has its limits", limits["Memory"] == limits["MemorySwap"] == 2 << 30 and limits["CpuShares"] == 512, limits)
    ok(f"built with {kind} and running: {done['output'].strip().splitlines()[-2]}")

    if MODE == "dockerfile":
        more(web, first, commit)
    if MODE == "interrupted":
        ending(commit)
    nothing_leaked(token, SECRET)


def more(web, first, commit):
    # A commit that GitHub has, but that is not part of the branch: the last one of a pull request.
    foreign = foreign_commit()
    if foreign:
        j = wait(rpc("build", workload="web", commit=foreign, **AT), "failed")
        check("a commit outside the branch", "is not part of the branch" in j["result"], j)
        ok("a commit outside the branch is refused")
    else:
        print("SKIPPED: no commit outside the branch to test with", flush=True)

    vessel("builds", "limits", "--memory", "512m")
    hungry = rpc("build", workload="hungry", commit=commit, **AT)
    while rpc("job.get", id=hungry["id"])["state"] in ("queued", "running"):
        time.sleep(0.2)
    limits = json.loads(sh("docker", "inspect", *builders()).stdout)[0]["HostConfig"]
    check("the new limit counts", limits["Memory"] == limits["MemorySwap"] == 512 << 20, limits)
    j = wait(hungry, "failed")
    check("a hungry build ends", "needs more memory than its limit of 512m" in j["result"], j)
    check("the app did not notice", page()["greeting"] == "hello, you")
    ok("a build that wants too much memory ends alone")

    # As if the branch had moved since the last look.
    rpc("build.auto", workload="web", auto=True, **AT)
    sql("INSERT OR REPLACE INTO git_watch(server, project, environment, workload, source, head, checked_at, error) VALUES('local', 'e2ebuild', 'production', 'web', ?, ?, 0, '')", f"{web['git']['repo']}@{web['git']['branch']}", "0" * 40)
    for _ in range(400):
        b = rpc("build.list", workload="web", **AT)["builds"][0]
        if b["principal"] == "github":
            break
        time.sleep(0.25)
    check("a new commit starts a build", b["principal"] == "github", b)
    rpc("build.auto", workload="web", auto=False, **AT)
    wait({"id": b["build"]["job"]})
    second = rpc("build.list", workload="web", **AT)["builds"][0]["build"]
    wait({"id": second["deploy_job"]})
    ok("a new commit is built and deployed without being asked")

    releases = vessel("history", "web", "--server", "local", "--project", "e2ebuild")["releases"]
    old = next(r["id"] for r in releases if r["image"] == first["image"])
    new = next(r["id"] for r in releases if r["image"] == second["image"])
    vessel("rollback", "web", "--server", "local", "--project", "e2ebuild", "--to", str(old))
    check("the first build runs again", page()["greeting"] == "hello, you" and first["image"] in sh("docker", "ps", "--format", "{{.Image}}").stdout)
    sh("docker", "image", "rm", second["image"])
    r = vessel("rollback", "web", "--server", "local", "--project", "e2ebuild", "--to", str(new), want=1)
    j = vessel("job", "get", str(r["job_id"]))
    check("an image that is gone", "build that commit again" in j["result"], j)
    check("the app still runs", page()["greeting"] == "hello, you")
    ok("rollback, and a rollback to an image that is gone")

    r = vessel("build", "web", "--server", "local", "--project", "e2ebuild", "--commit", commit[:12], "--no-cache")
    check("the command line builds and deploys", r["build"]["state"] == r["deploy"]["state"] == "done" and page()["greeting"] == "hello, you", r)
    ok("the same from the command line")


def sleeping():
    """Whether the step of the slow build runs, in whatever container."""
    for p in os.listdir("/proc"):
        if p.isdigit():
            try:
                if open(f"/proc/{p}/cmdline").read().split("\0")[:2] == ["sleep", "35971"]:
                    return True
            except OSError:
                pass
    return False


def until(what, good, seconds):
    for _ in range(seconds * 5):
        if good():
            return
        time.sleep(0.2)
    fail(f"{what}: not after {seconds} seconds")


def ending(commit):
    vessel("builds", "limits", "--memory", "2g", "--minutes", "1")
    job = rpc("build", workload="slow", commit=commit, **AT)
    until("the slow build runs", sleeping, 120)
    daemon.kill()
    daemon.wait()
    run_daemon()
    check("a build that the daemon left behind", "interrupted" in wait(job, "failed")["result"])
    until("nothing of it runs", lambda: not sleeping(), 15)
    check("its files are gone", str(job["id"]) not in os.listdir(f"{DIR}/state/builds"))
    ok("a build ends when the daemon is killed")

    job = rpc("build", workload="slow", commit=commit, **AT)
    until("the next build runs", sleeping, 120)
    check("a build that takes too long", "longer than allowed" in wait(job, "failed")["result"])
    until("nothing of it runs", lambda: not sleeping(), 15)
    check("the app did not notice", page()["greeting"] == "hello, you")
    ok("the next build works, and one that takes too long ends")


def previews():
    """Previews of pull requests. This very pull request is one."""
    global proxy
    token, pr, commit, port = os.environ["GITHUB_TOKEN"], int(os.environ.get("PR") or 0), os.environ["COMMIT"], 18099
    proxy = subprocess.Popen([BIN, "proxy", "run", "--state-dir", f"{DIR}/state"], stdout=open(f"{DIR}/proxy.log", "a"), stderr=subprocess.STDOUT)
    until("the proxy runs", lambda: os.path.exists(f"{DIR}/state/proxy/control.sock"), 10)
    vessel("proxy", "enable")
    vessel("zone", "add", "example.com")
    add_app(app("web", "dockerfile", previews={"host": "pr-{pr}-e2e.example.com", "exposure": "public", "port": port, "limit": 20}))
    production = "production-secret-1234567890"
    for environment, build, run in (("production", production, production), ("preview", SECRET, RUNTIME)):
        at = ["--server", "local", "--project", "e2ebuild", "--workload", "web", "--env", environment]
        vessel("secrets", "set", "NPM_TOKEN", "--build", *at, input=build)
        vessel("secrets", "set", "RUNTIME_ONLY", *at, input=run)
    # A pull request that ended long ago, as if it had been open at the last look.
    sql("INSERT INTO previews(server, project, environment, workload, pr, name, host, exposure, repo, title, author, fork, head, built, state, updated_at) VALUES('local', 'e2ebuild', 'production', 'web', 11, 'web-pr-11', 'pr-11-e2e.example.com', 'public', ?, '', '', 0, ?, ?, 'open', 0)", os.environ["REPO"], "0" * 40, "0" * 40)
    vessel("github", "connect", input=token)
    listed = lambda: {p["preview"]["pr"]: p for p in rpc("preview.list", workload="web", **AT)["previews"]}
    until("the closed pull request is noticed", lambda: 11 not in listed() and rpc("preview.list", workload="web", **AT)["checked_at"], 150)
    check("GitHub was asked", not rpc("preview.list", workload="web", **AT)["error"], rpc("preview.list", workload="web", **AT))
    ok("the preview of a closed pull request goes")
    if not pr:
        print("SKIPPED: this run belongs to no pull request", flush=True)
        return nothing_leaked(token, SECRET, RUNTIME, production)

    def get(host):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/", headers={"Host": host}), timeout=10) as r:
                return r.status, dict(l.split("=", 1) for l in r.read().decode().splitlines() if "=" in l)
        except urllib.error.HTTPError as e:
            return e.code, {}

    def settled():
        p = listed().get(pr)
        if p and p["status"] == "failed":
            fail(f"the preview: {p}\n{rpc('build.log', job=p['build'])['text'][-3000:]}")
        return p and p["status"] == "running"
    until("this pull request has a preview", settled, 300)
    p, (status, said) = listed()[pr], get(f"pr-{pr}-e2e.example.com")
    check("it is this commit", p["preview"]["head"] == p["preview"]["built"] == commit, p)
    check("the preview answers at its address, with values of its own", status == 200 and said["runtime"] == RUNTIME and said["secret"] == hashlib.sha256(SECRET.encode()).hexdigest(), said)
    check("another address leads nowhere", get("pr-0-e2e.example.com")[0] == 404)
    of = ["--filter", "label=vessel.environment=preview", "--filter", f"label=vessel.workload=web-pr-{pr}"]
    c = json.loads(sh("docker", "inspect", *sh("docker", "ps", "-q", *of).stdout.split()).stdout)[0]
    check("nothing of production is in it", production not in json.dumps(c) and list(c["NetworkSettings"]["Networks"]) == ["vessel-e2ebuild-preview"] and c["HostConfig"]["Memory"] == 512 << 20, c)
    ok("this pull request runs at an address of its own")

    rpc("preview.remove", workload="web", pr=pr, **AT)
    until("it is removed", lambda: listed()[pr]["status"] == "stopped", 150)
    check("nothing of it is left", not sh("docker", "ps", "-aq", *of).stdout and c["Config"]["Image"] not in sh("docker", "image", "ls", "--format", "{{.Repository}}:{{.Tag}}").stdout)
    try:
        gone = get(f"pr-{pr}-e2e.example.com")[0]
    except OSError:
        gone = 0  # Nobody listens any more after the last one.
    check("its address leads nowhere", gone in (0, 404), gone)
    ok("a preview is removed with everything it had")
    nothing_leaked(token, SECRET, RUNTIME, production)


def foreign_commit():
    req = urllib.request.Request(f"https://api.github.com/repos/{os.environ['REPO']}/pulls/11", headers={"authorization": f"Bearer {os.environ['GITHUB_TOKEN']}", "user-agent": "vessel-e2e"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=20))["head"]["sha"]
    except OSError:
        return ""


atexit.register(cleanup)
threading.Thread(target=watch_args, daemon=True).start()
start()
if MODE == "app": github_app()
elif MODE == "preview": previews()
else: real("railpack" if MODE == "railpack" else "dockerfile")
print(f"e2e-builds {MODE}: PASS")
