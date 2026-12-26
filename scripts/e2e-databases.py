#!/usr/bin/env python3
"""Databases and backups with real servers, real Restic and an S3 server.

    python3 scripts/e2e-databases.py dist/vessel sqlite|postgres|mysql|mongodb|valkey [restores|crashes]

Needs Docker with Compose and age. Creates a database, connects an app, backs up, restores, breaks restores
half way, thins out old backups, and in the end reads the backups from a second installation that has nothing
but the bucket and the password. For `sqlite` the database is a file of an app that keeps it open all the time.

`restores` does only the restores and the schedule, `crashes` only the rest. Without a part it does both.
"""
import atexit, json, os, re, shutil, signal, sqlite3, subprocess, sys, tempfile, threading, time

BIN, KIND = os.path.realpath(sys.argv[1]), sys.argv[2]
PART = sys.argv[3] if len(sys.argv) > 3 else ""
if PART not in ("", "restores", "crashes"):
    sys.exit(f"unknown part: {PART}")
RESTORES, CRASHES = PART != "crashes", PART != "restores"
RCLONE = "rclone/rclone:1.76.1@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134"
APP = "traefik/whoami:v1.11.0"
KEY, SECRET = "E2EACCESSKEY12345678", "e2e-secret-key-1234567890abcdef"
TMP = tempfile.mkdtemp(prefix="vessel-db.")
S3 = "vessel-e2edb-s3"
seen_args, stop = set(), threading.Event()
daemon = None


def sh(*argv, input=None, check=True, timeout=600):
    r = subprocess.run(argv, input=input, capture_output=True, text=True, timeout=timeout)
    if check and r.returncode:
        fail(f"{' '.join(argv)[:300]}: exit {r.returncode}\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}")
    return r


def fail(why):
    print(f"e2e-databases {KIND}: FAIL: {why}", file=sys.stderr)
    print(sh("docker", "ps", "-a", check=False).stdout, file=sys.stderr)
    for c in sh("docker", "ps", "-aq", "--filter", "label=vessel.workload", check=False).stdout.split():
        print(sh("docker", "logs", "--tail", "25", c, check=False).stderr[-2500:], file=sys.stderr)
    os._exit(1) if threading.current_thread() is not threading.main_thread() else sys.exit(1)


def ok(what):
    print(f"ok {time.strftime('%X')}: {what}", flush=True)


def cleanup():
    stop.set()
    if daemon and daemon.poll() is None:
        daemon.kill()
    for f in ("label=vessel.project=e2edb", "label=vessel.project=e2edb2", "label=vessel.job", f"name={S3}", "name=vessel-e2edb-holder"):
        for c in sh("docker", "ps", "-aq", "--filter", f, check=False).stdout.split():
            sh("docker", "rm", "-fv", c, check=False)
    vols = sh("docker", "volume", "ls", "-q", check=False).stdout.split()
    for v in vols:
        if v.startswith(("vessel-e2edb", "vessel-job-")):
            sh("docker", "volume", "rm", "-f", v, check=False)
    for n in ("vessel-e2edb-production", "vessel-e2edb2-production"):
        sh("docker", "network", "rm", n, check=False)
    shutil.rmtree(TMP, ignore_errors=True)


atexit.register(cleanup)


def watch_args():
    """Everything that any user of the host could read from the process list."""
    while not stop.is_set():
        for p in os.listdir("/proc"):
            if p.isdigit():
                try:
                    seen_args.add(open(f"/proc/{p}/cmdline").read().replace("\0", " "))
                except OSError:
                    pass
        time.sleep(0.02)


class Vessel:
    def __init__(self, name, alias, project):
        self.dir, self.alias, self.project = f"{TMP}/{name}", alias, project
        os.makedirs(self.dir)
        self.at = ["--server", alias, "--project", project]
        self("server", "add", alias, "--ssh", "localhost")
        self("zone", "add", "example.com")

    def __call__(self, *args, input=None, check=True):
        r = sh(BIN, "--db", f"{self.dir}/vessel.db", "--state-dir", f"{self.dir}/state", "--inventory", f"{self.dir}/inv.json", *args, input=input, check=check)
        out = json.loads(r.stdout)
        if "error" in out and not out.get("ok", True):
            fail(f"{' '.join(args)}: {out['error']}")
        return out

    def sql(self, text, *params):
        with sqlite3.connect(f"{self.dir}/vessel.db", timeout=30) as db:
            return db.execute(text, params).fetchall()

    def start(self):
        global daemon
        self("principal", "add", "admin", "--role", "administrator", "--uid", str(os.getuid()))
        daemon = subprocess.Popen([BIN, "--db", f"{self.dir}/vessel.db", "--state-dir", f"{self.dir}/state", "--socket", f"{self.dir}/sock", "daemon"], stdout=open(f"{self.dir}/daemon.log", "a"), stderr=subprocess.STDOUT)
        for _ in range(600):
            if sh(BIN, "rpc", "--socket", f"{self.dir}/sock", input='{"v":1,"op":"status"}\n', check=False).returncode == 0:
                return
            time.sleep(0.1)
        fail("the daemon does not answer")

    def rpc(self, op, want=True, **payload):
        r = json.loads(sh(BIN, "rpc", "--socket", f"{self.dir}/sock", input=json.dumps({"v": 1, "op": op, "payload": json.dumps(payload)}) + "\n").stdout)
        if r["ok"] != want:
            fail(f"{op} {payload}: {r}")
        return json.loads(r["result"]) if r["ok"] else r["error_message"]

    def wait(self, job, want="done"):
        for _ in range(1500):
            j = self.rpc("job.get", id=job["id"])
            if j["state"] in ("done", "failed"):
                if want and j["state"] != want:
                    fail(f"job should be {want}: {json.dumps(j, indent=1)}")
                return j, json.loads(j["result"])
            time.sleep(0.2)
        fail(f"job {job['id']} does not end")

    def place(self, workload):
        return dict(server=self.alias, project=self.project, workload=workload)

    def backup(self, workload):
        return self.wait(self.rpc("backup.run", **self.place(workload)))[1]["snapshot"]

    def restore(self, workload, snapshot, want="done", **more):
        return self.wait(self.rpc("restore", snapshot=snapshot, **self.place(workload), **more), want)

    def listed(self, workload, kind):
        return [b for b in self.rpc("backup.list")["backups"] if b["workload"] == workload and b["kind"] == kind]


def inside(v, workload, script, check=True):
    return sh("docker", "exec", "-i", f"vessel-{v.project}-production-{workload}", "sh", "-c", script, check=check).stdout.strip()


# For each kind: write a value, read it, make enough data for a restore to take a moment, and a client that
# uses an address as an app would.
Q = {
    "postgres": dict(
        run='psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        write="CREATE TABLE IF NOT EXISTS t(id int primary key, v text); INSERT INTO t VALUES (1, '{0}') ON CONFLICT (id) DO UPDATE SET v = excluded.v;",
        read="SELECT v FROM t WHERE id = 1",
        bulk="CREATE TABLE IF NOT EXISTS bulk AS SELECT g, md5(g::text) AS m, md5((g+1)::text) AS n FROM generate_series(1, 2000000) g; CREATE INDEX ON bulk(m);",
        client='psql -X -t -A "$URL" -c "SELECT v FROM t WHERE id = 1"'),
    "mysql": dict(
        run='MYSQL_PWD="$(cat /run/secrets/MYSQL_ROOT_PASSWORD)" mysql -N -B -h 127.0.0.1 -u root "$MYSQL_DATABASE"',
        write="CREATE TABLE IF NOT EXISTS t(id int primary key, v text); REPLACE INTO t VALUES (1, '{0}');",
        read="SELECT v FROM t WHERE id = 1",
        bulk="CREATE TABLE IF NOT EXISTS bulk(id int auto_increment primary key, m char(64)); SET SESSION cte_max_recursion_depth = 2000000; INSERT INTO bulk(m) WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 800000) SELECT SHA2(n, 256) FROM s; ALTER TABLE bulk ADD INDEX (m);",
        client=None),
    "mongodb": dict(
        run="""export P="$(cat /run/secrets/MONGO_PASSWORD)"
{ echo 'var db = new Mongo("mongodb://" + process.env.MONGO_INITDB_ROOT_USERNAME + ":" + process.env.P + "@127.0.0.1/?authSource=admin").getDB(process.env.MONGO_INITDB_DATABASE);'; cat; } > /tmp/q.js
mongosh --quiet --nodb /tmp/q.js""",
        write="db.t.replaceOne({{_id: 1}}, {{v: '{0}'}}, {{upsert: true}});",
        read="print((db.t.findOne({_id: 1}) || {}).v)",
        bulk="for (let i = 0; i < 60; i++) db.bulk.insertMany(Array.from({length: 10000}, (_, j) => ({a: i * 10000 + j, s: 'x'.repeat(200) + j}))); db.bulk.createIndex({s: 1});",
        client='mongosh --quiet "$URL" --eval "db.t.findOne({_id: 1}).v"'),
    "valkey": dict(
        run='export VALKEYCLI_AUTH="$(cat /run/secrets/VALKEY_PASSWORD)" REDISCLI_AUTH="$(cat /run/secrets/VALKEY_PASSWORD)"; valkey-cli',
        write="SET t {0}",
        read="GET t",
        bulk="EVAL \"for i = 1, 1500000 do redis.call('SET', 'bulk:' .. i, string.rep('x', 60) .. i) end\" 0",
        client='valkey-cli --no-auth-warning -u "$URL" GET t'),
    "sqlite": dict(
        run="""python3 -c '
import os, sqlite3, sys
c = sqlite3.connect(os.environ["DB"], isolation_level=None, timeout=30)
for s in sys.stdin.read().split(";"):
    for row in c.execute(s): print(*row)'""",
        write="CREATE TABLE IF NOT EXISTS t(id integer primary key, v text); REPLACE INTO t VALUES (1, '{0}')",
        read="SELECT v FROM t WHERE id = 1",
        bulk="CREATE TABLE IF NOT EXISTS bulk(id integer primary key, m text); INSERT INTO bulk(m) WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 500000) SELECT hex(randomblob(32)) FROM s",
        client=None),
}[KIND]
SQLITE = KIND == "sqlite"
PYTHON = "docker.io/library/python:3.14.11-alpine@sha256:9d944bbbe74e157fd2489f44c5217fdf29c5edde90a11f1a99626570ae0ce193"
# An app that is not root and holds its file open from start to end. The page `/write` also writes.
NOTES = """
import http.server, os, signal, sqlite3
db = os.environ["DB"]
os.makedirs(os.path.dirname(db), exist_ok=True)
for d in ("/data", os.path.dirname(db)): os.chown(d, 1000, 1000)
os.setgroups([]); os.setgid(1000); os.setuid(1000)
signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
c = sqlite3.connect(db, isolation_level=None, timeout=30)
c.execute("PRAGMA journal_mode = " + os.environ["MODE"])
class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/write": c.execute("INSERT INTO t(v) VALUES ('hit')")
        row = c.execute("SELECT v FROM t WHERE id = 1").fetchone() if self.path == "/write" else c.execute("SELECT count(*) FROM sqlite_master").fetchone()
        self.send_response(200); self.end_headers(); self.wfile.write(str(row and row[0]).encode())
http.server.HTTPServer(("", 8000), Page).serve_forever()
"""
PORTS = {"main": 18492, "other": 18493, "fresh": 18494}


def notes(v, name, mode="WAL"):
    """Deploys the app above. `other` differs in all it can: the place of its file and how SQLite keeps its log."""
    file = {"other": "deep/er/other.sqlite3"}.get(name, "notes.db")
    w = {"name": name, "image": PYTHON, "port": 8000, "host_port": PORTS[name], "readiness": "/", "volume": f"{name}-data", "sqlite": file,
         "command": ["python3", "-c", NOTES], "env": [{"name": "DB", "value": f"/data/{file}"}, {"name": "MODE", "value": mode}],
         "routes": [{"host": f"{name}.example.com", "exposure": "public"}]}
    path = f"{v.dir}/{name}.json"
    open(path, "w").write(json.dumps({"project": v.project, "destination": v.alias, "workloads": [w]}))
    v("apply", "--plan", str(v("plan", "--file", path)["plan_id"]))
    return {"job": v("deploy", name, *v.at, "--image", PYTHON)}


def page(name, value, why):
    """What the app itself sees, which must also be able to write."""
    got = sh("curl", "-fsS", "--retry", "10", "--retry-all-errors", f"http://127.0.0.1:{PORTS[name]}/write").stdout
    if got != value:
        fail(f"{why}: the app '{name}' has '{got}' and not '{value}'")


def create(v, name):
    return notes(v, name) if SQLITE else v("db", "create", KIND, name, *v.at, "--memory", "1g")


def q(v, workload, text, check=True):
    return sh("docker", "exec", "-i", *(["-u", "1000:1000"] if SQLITE else []), f"vessel-{v.project}-production-{workload}", "sh", "-c", Q["run"], input=text + "\n", check=check).stdout.strip()


def write(v, w, value):
    said = q(v, w, Q["write"].format(value))
    if KIND == "valkey" and said != "OK":  # Its client counts an error as a success.
        fail(f"'{w}' does not take '{value}': {said}")


def reads(v, w, value, why):
    got = ""
    for _ in range(40):
        got = q(v, w, Q["read"], check=False)
        if got == value:
            if SQLITE:
                page(w, value, why)
            return
        time.sleep(0.5)
    fail(f"{why}: '{w}' has '{got}' and not '{value}'")


HOLDER = "vessel-e2edb-holder"


def hold():
    """Another program that writes to the file of `main`. A restore waits for it for ten seconds and then gives
    up, so there is time to break it."""
    sh("docker", "run", "-d", "--name", HOLDER, "-u", "1000:1000", "-v", "vessel-e2edb-production-main-data:/data", PYTHON, "python3", "-c",
       "import sqlite3, time; c = sqlite3.connect('/data/notes.db', isolation_level=None, timeout=30); c.execute('BEGIN IMMEDIATE'); print('held', flush=True); time.sleep(900)")
    for _ in range(100):
        if "held" in sh("docker", "logs", HOLDER).stdout:
            return
        time.sleep(0.1)
    fail("the other program does not get the file")


def let_go():
    sh("docker", "rm", "-f", HOLDER)


def when_loading(what):
    """Runs `what` with the name of the container that loads a backup, as soon as it has begun."""
    for _ in range(12000):
        n = sh("docker", "ps", "--format", "{{.Names}}", "--filter", "name=-load").stdout.strip()
        if n:
            time.sleep(1.2)
            what(n)
            return
        time.sleep(0.05)
    fail("no container loads a backup")


threading.Thread(target=watch_args, daemon=True).start()
sh("docker", "volume", "create", "vessel-e2edb-s3")
sh("docker", "run", "--rm", "-v", "vessel-e2edb-s3:/data", "--entrypoint", "mkdir", RCLONE, "-p", "/data/backups")
sh("docker", "run", "-d", "--name", S3, "-v", "vessel-e2edb-s3:/data", "-e", f"RCLONE_AUTH_KEY=\"{KEY},{SECRET}\"", RCLONE, "serve", "s3", "--addr", ":8080", "/data")
seen_args.clear()  # The S3 server above gets its key from this test, not from Vessel.
ADDR = sh("docker", "inspect", "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", S3).stdout.strip()

v = Vessel("one", "here", "e2edb")
made = create(v, "main")
if made["job"]["state"] != "done" or not SQLITE and not made["new_key"].endswith("age.key"):
    fail(made)
if v("db", "list")["databases"][0]["kind"] != KIND:
    fail("db list")
passwords = [] if SQLITE else [inside(v, "main", f"cat /run/secrets/{n}") for n in inside(v, "main", "ls /run/secrets").split()]
if not SQLITE and not passwords or any(not re.fullmatch("[0-9a-f]{64}", p) for p in passwords) or len(set(passwords)) != len(passwords):
    fail("the passwords are not random")
write(v, "main", "first")
ok("a database is created, answers and stores data")

TARGET = ["backup", "target", "add", "s3", "--server", "here", "--endpoint", f"http://{ADDR}:8080", "--bucket", "backups", "--access-key", KEY]
if CRASHES:
    began = time.time()
    bad = v(*TARGET, input="wrong-secret-key-1234567890\n", check=False)
    if bad["job"]["state"] != "failed" or "signature" not in bad["job"]["result"] or time.time() - began > 100:
        fail(f"a wrong key: {time.time() - began:.0f}s {bad}")
    repo_password = bad["password"]
good = v(*TARGET, input=SECRET + "\n")
if not CRASHES:
    repo_password = good["password"]  # The first attempt makes it, whether it connects or not.
if good["job"]["state"] != "done" or CRASHES and good["password"] or len(repo_password) != 64:
    fail(good)
secrets = passwords + [SECRET, repo_password]
ok("a wrong key is reported soon, the right one connects" if CRASHES else "the right key connects")

# An app, and a second database that comes from a manifest with a password and names of its own.
spec = json.loads(v.sql("SELECT spec FROM workloads WHERE name = 'main'")[0][0])
if SQLITE:
    if RESTORES:
        if notes(v, "other", "DELETE")["job"]["state"] != "done":
            fail("the second app")
        write(v, "other", "of-the-other")
else:
    other = json.loads(json.dumps(spec).replace("main-data", "other-data"))
    other["name"] = "other"
    for e in other["env"]:
        if e["name"] in ("POSTGRES_DB", "MYSQL_DATABASE", "MONGO_INITDB_DATABASE"):
            e["value"] = "second_db"
    open(f"{TMP}/m.json", "w").write(json.dumps({"project": "e2edb", "destination": "here", "workloads": [other, {"name": "web", "image": APP, "port": 80, "host_port": 18491, "routes": [{"host": "web.example.com", "exposure": "public"}]}]}))
    v("apply", "--plan", str(v("plan", "--file", f"{TMP}/m.json")["plan_id"]))
if RESTORES and not SQLITE:
    for i, name in enumerate(other["secrets"]):
        v("secrets", "set", name, *v.at, "--workload", "other", input=f"otherpassword{i}x")
        secrets.append(f"otherpassword{i}x")
    if v("deploy", "other", *v.at, "--image", other["image"])["state"] != "done":
        fail("the second database")
    write(v, "other", "of-the-other")

v.start()
if CRASHES and not SQLITE:
    v.rpc("db.connect", server="here", project="e2edb", database="main", workload="web")
    v.rpc("db.connect", want=False, server="here", project="e2edb", database="main", workload="web")
    image = sh("docker", "image", "inspect", "--format", "{{index .RepoDigests 0}}", APP, check=False).stdout.strip()
    if not image:
        sh("docker", "pull", "-q", APP)
        image = sh("docker", "image", "inspect", "--format", "{{index .RepoDigests 0}}", APP).stdout.strip()
    v.wait(v.rpc("deploy", image=image, **v.place("web")))
    page = sh("curl", "-fsS", "--retry", "10", "--retry-all-errors", "http://127.0.0.1:18491/?env=true").stdout
    url = re.search(r"^DATABASE_URL=(\S+)", page, re.M)[1]
    if Q["client"]:
        got = sh("docker", "run", "--rm", "--network", "vessel-e2edb-production", "-e", f"URL={url}", "--entrypoint", "sh", spec["image"], "-c", Q["client"]).stdout.strip()
    else:
        user, pw, host, port, db = re.fullmatch(r"mysql://(.+):(.+)@(.+):(\d+)/(.+)", url).groups()
        got = sh("docker", "run", "--rm", "--network", "vessel-e2edb-production", "-e", f"MYSQL_PWD={pw}", "--entrypoint", "mysql", spec["image"], "-N", "-B", "-h", host, "-P", port, "-u", user, db, "-e", "SELECT v FROM t WHERE id = 1").stdout.strip()
    if got != "first":
        fail(f"the address of the app leads to '{got}'")
    seen_args.clear()  # The two clients above are this test's own.
    ok("an app reaches the database with the address it was given")

if RESTORES:
    first = v.backup("main")
    write(v, "main", "second")
    _, result = v.restore("main", first)
    reads(v, "main", "first", "after a restore")
    v.restore("main", result["snapshot"])
    reads(v, "main", "second", "after a restore of the safety backup")
    v.restore("other", first)
    reads(v, "other", "first", "after a restore into a database with another name")
    if v("deploy", "main", *v.at, "--image", spec["image"])["state"] != "done":
        fail("deploying a restored database again")
    reads(v, "main", "second", "after a new container")
    ok("restores work, also into another database, and survive a new container")

    for w in ("main", "other"):
        v.rpc("backup.plan", keep_daily=1, keep_weekly=0, keep_monthly=0, **v.place(w))
    for round in range(2):
        v.sql("UPDATE backup_plans SET next_run = 0")
        for _ in range(600):
            rows = v.sql("SELECT state, result FROM jobs WHERE principal = 'scheduler' ORDER BY id")
            if len(rows) == 2 * (round + 1) and all(r[0] in ("done", "failed") for r in rows):
                break
            time.sleep(0.2)
        if len(rows) != 2 * (round + 1) or any(r[0] != "done" for r in rows):
            fail(f"scheduled backups: {rows}")
    if len(v.listed("main", "scheduled")) != 1 or len(v.listed("other", "scheduled")) != 1 or len(v.listed("main", "manual")) != 1 or len(v.listed("main", "safety")) != 2 or len(v.listed("other", "safety")) != 1:
        fail(f"what is kept: {v.rpc('backup.list')}")
    v.restore("other", v.listed("other", "scheduled")[0]["snapshot"])
    for w in ("main", "other"):
        v.rpc("backup.plan", every="off", **v.place(w))  # Or the real hour could come during the rest of this test.
    ok("the schedule runs, and thins out only its own backups of each database")

if CRASHES:
    q(v, "main", Q["bulk"])
    write(v, "main", "big")
    big = v.backup("main")
    write(v, "main", "later")
    keeps = KIND in ("sqlite", "postgres", "valkey")
    if SQLITE:
        hold()
    job = v.rpc("restore", snapshot=big, **v.place("main"))
    v.rpc("deploy", want=False, image=spec["image"], **v.place("main"))
    when_loading(lambda n: sh("docker", "kill", n))
    j, result = v.wait(job, "failed")
    status = v.sql("SELECT status FROM placements WHERE workload = 'main'")[0][0]
    if keeps:
        if "keeps the data from before" not in result["error"] or status != "deployed":
            fail(f"{result} {status}")
        if SQLITE:
            let_go()
        reads(v, "main", "later", "after a restore that was killed")
        write(v, "main", "later")  # It must take writes again.
    else:
        if "incomplete" not in result["error"] or status != "interrupted" or not result["snapshot"]:
            fail(f"{result} {status}")
        v.restore("main", result["snapshot"], skip_safety=True)
        reads(v, "main", "later", "after the safety backup of a restore that was killed")
    if v.sql("SELECT status FROM placements WHERE workload = 'main'")[0][0] != "deployed":
        fail("the database must count as deployed again")
    ok("a restore that dies half way loses nothing")

    if SQLITE:
        hold()
        _, result = v.restore("main", big, "failed")
        if "another program uses the database" not in result["error"]:
            fail(f"a restore under another program: {result}")
    job = v.rpc("restore", snapshot=big, **v.place("main"))
    when_loading(lambda n: daemon.kill())
    daemon.wait()
    v.start()
    j, result = v.wait(job, "failed")
    if SQLITE:
        let_go()
        if "all of its data from before" not in result["error"] or v.sql("SELECT status FROM placements WHERE workload = 'main'")[0][0] != "deployed":
            fail(result)
    if keeps:
        reads(v, "main", "later", "after the daemon was killed in a restore")
        write(v, "main", "later")
    elif "may be incomplete" not in result["error"]:
        fail(result)
    v.restore("main", big, skip_safety=True)
    reads(v, "main", "big", "after another restore")
    left = sh("docker", "ps", "-aq", "--filter", "label=vessel.job").stdout + sh("docker", "volume", "ls", "-q", "--filter", "label=vessel.job").stdout
    if left.strip():
        fail(f"left behind: {left}")
    ok("a daemon that was killed in a restore cleans up and says so")

if RESTORES:
    volumes = lambda: sh("docker", "volume", "ls", "-q").stdout.split()
    write(v, "other", "to-keep")
    v.wait(v.rpc("app.stop", **v.place("other")))
    if "stopped" not in v.rpc("backup.run", want=False, **v.place("other")):
        fail("a stopped database must not be backed up")
    v.wait(v.rpc("app.start", **v.place("other")))
    reads(v, "other", "to-keep", "after a stop and a start")
    write(v, "other", "the-last-word")  # Right before the removal, which has to let the database write it down.
    v.wait(v.rpc("app.remove", **v.place("other")))
    if "vessel-e2edb-production-other-data" not in volumes() or v.sql("SELECT 1 FROM placements WHERE workload = 'other'"):
        fail("a removal keeps the volume and nothing else")
    if SQLITE:
        if notes(v, "other", "DELETE")["job"]["state"] != "done":
            fail("an app that was removed can be made again")
    else:
        v("apply", "--plan", str(v("plan", "--file", f"{TMP}/m.json")["plan_id"]))
        v.wait(v.rpc("deploy", image=other["image"], **v.place("other")))
    reads(v, "other", "the-last-word", "made again after a removal")
    v.wait(v.rpc("app.remove", delete_data=True, **v.place("other")))
    if "vessel-e2edb-production-other-data" in volumes() or v.sql("SELECT 1 FROM settings WHERE workload = 'other'"):
        fail("a removal with its data leaves none")
    reads(v, "main", "second", "after another database was removed")
    ok("stop, start and remove: the data stays unless it is asked to go")

if SQLITE:
    files = inside(v, "main", "cd /data && stat -c '%n %u:%g %a' *").split("\n")
    if any(" 1000:1000 " not in f or "vessel" in f for f in files):
        fail(f"files in the volume: {files}")
    v.rpc("db.connect", want=False, server="here", project="e2edb", database="main", workload="web")
else:
    v.rpc("settings.set", want=False, secret=True, values=[{"name": spec["secrets"][0], "value": "x"}], **v.place("main"))
    v.rpc("deploy", want=False, image=re.sub(r":\d+\.", ":99.", spec["image"]), **v.place("main"))
stop.set()
for a in seen_args:
    for s in secrets:
        if s in a:
            fail(f"a secret is in the process list: {a.replace(s, '<SECRET>')[:300]}")
for root, _, files in os.walk(v.dir):
    for f in files:
        try:
            data = open(f"{root}/{f}", "rb").read()
        except OSError:
            continue
        for s in secrets:
            if s.encode() in data:
                fail(f"a secret is readable in {root}/{f}")
ok("no password or key in the process list, the database, the logs or the state directory")
daemon.kill()
daemon.wait()

if CRASHES:
    two = Vessel("two", "there", "e2edb2")
    r = two("backup", "target", "add", "old", "--server", "there", "--endpoint", f"http://{ADDR}:8080", "--bucket", "backups", "--path", "vessel/here", "--access-key", KEY, input=f"{SECRET}\nnot-the-password\n", check=False)
    if "another password" not in r["job"]["result"]:
        fail(r)
    r = two("backup", "target", "add", "old", "--server", "there", "--endpoint", f"http://{ADDR}:8080", "--bucket", "backups", "--path", "vessel/here", "--access-key", KEY, input=f"{SECRET}\n{repo_password}\n")
    if big not in [b["snapshot"] for b in two("backup", "list")["backups"]]:
        fail("the second installation does not see the backups")
    create(two, "fresh")
    two("restore", big, "--into", "fresh", *two.at)
    reads(two, "fresh", "big", "on a second installation")
    ok("a new server restores with nothing but the bucket and the password")
print(f"e2e-databases {KIND} {PART or 'restores and crashes'}: ALL OK")
