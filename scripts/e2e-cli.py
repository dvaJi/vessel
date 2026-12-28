#!/usr/bin/env python3
"""Short commands over SSH: a server that is set up by hand, `vessel access`, and a person who logs in.

    sudo python3 scripts/e2e-cli.py dist/vessel

Needs root on a machine without Vessel, Docker with Compose, age, sshd and ssh. Leaves the machine as it was.
"""
import atexit, json, os, pty, pwd, secrets, select, shutil, subprocess, sys, tempfile, time

BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else "dist/vessel")
EXE, HOME, RUN = "/usr/local/bin/vessel", "/var/lib/vessel", "/run/vessel"
DB, SOCK, PORT = f"{HOME}/vessel.db", f"{RUN}/daemon.sock", 2223
IMAGE = "traefik/whoami:v1.11.0"
REGISTRY, REGISTRY_IMAGE, DB_IMAGE = "localhost:5055", "registry:2.8.3", "postgres:17.5-alpine"
COMPOSE = """
name: e2ecli
services:
  web:
    image: ${REGISTRY}/shop/web:${TAG:-1}
    ports: ["18099:80"]
  client:
    image: postgres:17.5-alpine
    command: sh -c 'until psql "$$DATABASE_URL" -tc "select 6*7"; do sleep 1; done; exec sleep 9999'
    environment:
      DATABASE_URL: postgres://shop:${DB_PASSWORD}@db:5432/shop
    depends_on: {db: {condition: service_healthy}}
  db:
    image: postgres:17.5-alpine
    environment:
      - POSTGRES_USER=shop
      - POSTGRES_PASSWORD=${DB_PASSWORD}
    volumes: ["pg:/var/lib/postgresql/data"]
volumes: {pg: }
"""
TMP = tempfile.mkdtemp(prefix="vessel-cli.")
CFG = f"{TMP}/ann/.config/vessel/logins.json"
daemon = sshd = None


def run(*argv, **kw):
    return subprocess.run(argv, capture_output=True, text=True, timeout=120, **kw)


def check(what, good, detail=""):
    if not good:
        print(f"e2e-cli: FAIL: {what}: {detail}", file=sys.stderr)
        sys.exit(1)
    print(f"ok: {what}", flush=True)


def must(*argv, **kw):
    r = run(*argv, **kw)
    check(" ".join(argv[:4]), r.returncode == 0, f"{r.stdout} {r.stderr}") if r.returncode else None
    return r.stdout


def cli(*args, want=0, stdin="", who="ann"):
    """As a person on their own computer: their own home, keys and nothing of Vessel's."""
    env = {"PATH": f"{TMP}/bin:/usr/bin:/bin", "HOME": f"{TMP}/{who}"}
    r = run(EXE, *args, env=env, input=stdin, cwd=TMP)
    check("vessel " + " ".join(args), False, f"exit {r.returncode}, wanted {want}: {r.stdout} {r.stderr}") if r.returncode != want else None
    return r.stdout


def values():
    """The variables of the app that runs."""
    box = must("docker", "ps", "-q", "--filter", "label=vessel.project=e2ecli").split()
    return json.loads(must("docker", "inspect", "-f", "{{json .Config.Env}}", *box)) if len(box) == 1 else [f"{len(box)} containers"]


def newest(kind, by):
    return str([j for j in json.loads(cli("jobs", "--json"))["jobs"] if j["kind"] == kind and j["principal"] == by][0]["id"])


def box2():
    return must("docker", "ps", "-q", "--filter", "label=vessel.workload=box", "--filter", "label=vessel.project=e2ecli").strip()


def typed(lines, until, seconds=20):
    """`vessel terminal box` in a real terminal: types `lines` and returns what appears up to `until`."""
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(TMP)
        os.execve(EXE, [EXE, "terminal", "box"], {"PATH": f"{TMP}/bin:/usr/bin:/bin", "HOME": f"{TMP}/ann", "TERM": "xterm"})
    out, end, sent = b"", time.time() + seconds, False
    while time.time() < end and until not in out:
        if select.select([fd], [], [], 0.2)[0]:
            try:
                out += os.read(fd, 65536)
            except OSError:
                break
        if not sent and (b"# " in out or b"$ " in out):
            sent = True
            os.write(fd, lines)
    os.close(fd)
    os.waitpid(pid, 0)
    return out.decode(errors="replace")


def clean():
    for p in (daemon, sshd):
        if p:
            p.kill()
            p.wait()
    for n in ("ann", "bob"):
        run(EXE, "access", "remove", n)
        run("userdel", f"vessel-u-{n}")
        shutil.rmtree(f"/var/lib/vessel-u-{n}", ignore_errors=True)
    run("docker", "rm", "-fv", "e2ecli-registry")
    run("docker", "image", "rm", f"{REGISTRY}/shop/web:1")
    ids = run("docker", "ps", "-aq", "--filter", "label=vessel.project=e2ecli").stdout.split()
    if ids:
        run("docker", "rm", "-f", *ids)
    left = run("docker", "ps", "-aq", "--filter", "label=vessel.task").stdout.split()
    if left:
        run("docker", "rm", "-f", *left)
    run("docker", "volume", "rm", "vessel-e2ecli-staging-data", "vessel-e2ecli-staging-pg")
    run("docker", "network", "rm", "vessel-e2ecli-staging")
    run("userdel", "vessel")
    for d in (HOME, RUN, TMP):
        shutil.rmtree(d, ignore_errors=True)
    if os.path.exists(EXE):
        os.remove(EXE)


def compose_and_registry():
    """A Compose file with a database, a client of it and an image that only a login may download."""
    word, db_word, auth = secrets.token_hex(12), secrets.token_hex(12), f"{TMP}/auth"
    os.makedirs(auth)
    # The registry takes bcrypt only.
    line = must("perl", "-e", 'print "ci:", crypt($ENV{W}, q($2b$05$) . "abcdefghijklmnopqrstuu")', env={**os.environ, "W": word})
    must("docker", "create", "--name", "e2ecli-registry", "-p", f"127.0.0.1:{REGISTRY[-4:]}:5000", "-e", "REGISTRY_AUTH=htpasswd", "-e", "REGISTRY_AUTH_HTPASSWD_REALM=e2e", "-e", "REGISTRY_AUTH_HTPASSWD_PATH=/users", REGISTRY_IMAGE)
    with open(f"{auth}/users", "w") as f:
        f.write(line + "\n")
    must("docker", "cp", f"{auth}/users", "e2ecli-registry:/users")
    must("docker", "start", "e2ecli-registry")
    mine = ("docker", "--config", f"{TMP}/docker")
    for _ in range(20):
        if run(*mine, "login", "-u", "ci", "--password-stdin", REGISTRY, input=word).returncode == 0:
            break
        time.sleep(0.5)
    must("docker", "tag", IMAGE, f"{REGISTRY}/shop/web:1")
    must(*mine, "push", "-q", f"{REGISTRY}/shop/web:1")
    must("docker", "image", "rm", f"{REGISTRY}/shop/web:1")
    os.makedirs(f"{TMP}/shop")
    with open(f"{TMP}/shop/compose.yaml", "w") as f:
        f.write(COMPOSE)
    with open(f"{TMP}/shop/.env", "w") as f:
        f.write(f"REGISTRY={REGISTRY}\nDB_PASSWORD={db_word}\n")

    up = ("up", "shop/compose.yaml", "--env", "staging", "--server", "box")
    out = cli(*up, want=2)
    check("a private image needs a login", f"cannot find '{REGISTRY}/shop/web:1'" in out, out)
    out = cli("registry", "add", REGISTRY, "ci", want=2, stdin="wrong")
    check("a wrong password is refused and kept nowhere", "does not accept" in out and "wrong" not in out and "no logins" in cli("registry", "list"), out)
    cli("registry", "add", REGISTRY, "ci", want=2, stdin=word, who="bob")
    out = cli("registry", "add", REGISTRY, "ci", stdin=word + "\n")
    check("a login is kept", REGISTRY in out and "ci" in out and word not in out, out)
    out = cli(*up)
    check("a Compose file is deployed in its order", out.index("db@") < out.index("client@") and db_word not in out and "DATABASE_URL is set" in out, out)
    box = {n: must("docker", "ps", "-q", "--filter", "label=vessel.project=e2ecli", "--filter", f"label=vessel.workload={n}").strip() for n in ("web", "client", "db")}
    check("all of it runs", all(box.values()), box)
    for _ in range(30):
        said = must("docker", "logs", box["client"])
        if "42" in said:
            break
        time.sleep(1)
    check("the client reaches the database with the password from .env", "42" in said, said)
    check("the tag became an exact image", "/shop/web:1@sha256:" in must("docker", "inspect", "-f", "{{.Config.Image}}", box["web"]))
    seen = must("docker", "inspect", box["db"])
    check("the database has its password from a file", db_word not in seen and "POSTGRES_PASSWORD_FILE=" in seen)
    everything = "".join(open(os.path.join(d, n), errors="replace").read() for d, _, names in os.walk(HOME) for n in names)
    check("no password is on the disk in the open", word not in everything and db_word not in everything and "auths" not in everything)
    check("Docker's login is gone", not [n for n in (os.listdir(f"{HOME}/state/keys/registry") if os.path.exists(f"{HOME}/state/keys/registry") else [])])
    out = cli(*up)
    check("a second time changes nothing", out.count("nothing to deploy") == 3 and "stays as it was" in out, out)
    for n in ("web", "client", "db"):
        cli("remove", n, "--yes", "--delete-data")
    out = cli("registry", "remove", REGISTRY)
    check("a login can be removed", "no logins" in out, out)


def main():
    global daemon, sshd
    if os.geteuid() or os.path.exists(EXE) or os.path.exists(HOME):
        print("e2e-cli: needs root, and a machine without Vessel", file=sys.stderr)
        sys.exit(1)
    atexit.register(clean)
    shutil.copy(BIN, EXE)
    os.chmod(EXE, 0o755)
    must("useradd", "--system", "--user-group", "--no-create-home", "--home-dir", HOME, "--shell", "/usr/sbin/nologin", "vessel")
    for d, mode in ((HOME, "700"), (f"{HOME}/state", "700"), (RUN, "750")):
        must("install", "-d", "-o", "vessel", "-g", "vessel", "-m", mode, d)
    gid = str(os.stat("/var/run/docker.sock").st_gid)
    daemon = subprocess.Popen(["setpriv", "--reuid", "vessel", "--regid", "vessel", "--groups", gid, "sh", "-c", f"umask 007; exec {EXE} --db {DB} daemon --socket {SOCK} --state-dir {HOME}/state"], cwd=HOME, env={**os.environ, "HOME": HOME}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.makedirs(f"{TMP}/bin")
    os.chmod(TMP, 0o755)
    must("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", f"{TMP}/host")
    with open(f"{TMP}/sshd.conf", "w") as f:
        f.write(f"Port {PORT}\nListenAddress 127.0.0.1\nHostKey {TMP}/host\nPidFile none\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM no\nStrictModes yes\nLogLevel ERROR\n")
    os.makedirs("/run/sshd", exist_ok=True)
    sshd = subprocess.Popen([shutil.which("sshd") or "/usr/sbin/sshd", "-D", "-f", f"{TMP}/sshd.conf"], stderr=subprocess.DEVNULL)
    # ssh reads the home from the user, not from HOME, so each person gets a wrapper with their own files.
    with open(f"{TMP}/bin/ssh", "w") as f:
        f.write(f'#!/bin/sh\nexec /usr/bin/ssh -F /dev/null -i "$HOME/key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$HOME/known" "$@"\n')
    os.chmod(f"{TMP}/bin/ssh", 0o755)
    for n in ("ann", "bob"):
        os.makedirs(f"{TMP}/{n}")
        must("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", f"{n}@home", "-f", f"{TMP}/{n}/key")
    for _ in range(100):
        if os.path.exists(SOCK):
            break
        time.sleep(0.05)

    key = lambda n: open(f"{TMP}/{n}/key.pub").read()
    r = run(EXE, "access", "add", "ann", "--role", "administrator", input=open(f"{TMP}/ann/key").read())
    check("a private key is refused", r.returncode == 2 and "private key" in r.stdout, r.stdout)
    r = json.loads(must(EXE, "access", "add", "ann", "--role", "deployment_agent", input=key("ann")))
    must(EXE, "access", "add", "bob", "--role", "observer", input=key("bob"))
    r = json.loads(must(EXE, "access", "add", "ann", "--role", "administrator", input=key("ann")))
    people = {p["name"]: p["role"] for p in json.loads(must(EXE, "access", "list"))["people"]}
    check("people are let in, and a second time changes the role", people == {"ann": "administrator", "bob": "observer"} and r["user"] == "vessel-u-ann", people)
    must("setpriv", "--reuid", "vessel", "--regid", "vessel", "--clear-groups", EXE, "--db", DB, "principal", "add", "ci", "--role", "production_ci", "--uid", "4242")
    r2 = run(EXE, "access", "add", "ci", "--role", "observer", input=key("bob"))
    check("a name that something else has is refused", r2.returncode == 2 and "taken" in r2.stdout, r2.stdout)
    who = pwd.getpwnam("vessel-u-ann")
    auth = f"{who.pw_dir}/.ssh/authorized_keys"
    check("the key file belongs to root", os.stat(auth).st_uid == 0 and open(auth).read().startswith("restrict,command="))
    sh = run(f"{TMP}/bin/ssh", "-p", str(PORT), "vessel-u-ann@127.0.0.1", "id; echo open", env={"HOME": f"{TMP}/ann", "PATH": "/usr/bin:/bin"}, input="")
    check("the key opens no shell", "open" not in sh.stdout and "uid=" not in sh.stdout, sh.stdout)

    check("without a login it says how", "vessel login" in cli("ps", want=2))
    out = cli("login", "box", "vessel-u-ann@127.0.0.1", "--port", str(PORT))
    check("logging in", "logged in to box as ann (administrator)" in out, out)
    cli("login", "box", "vessel-u-bob@127.0.0.1", "--port", str(PORT), who="bob")
    check("no secret in the file", set(json.load(open(CFG))["logins"][0]) == {"name", "ssh", "port", "socket"})
    check("nothing there yet", "no apps yet" in cli("ps"))

    app = {"name": "web", "image": IMAGE, "port": 80, "env": [{"name": "SIZE", "value": "small"}]}
    write = lambda: json.dump({"project": "e2ecli", "environment": "staging", "destination": "box", "workloads": [app]}, open(f"{TMP}/shop.json", "w"))
    write()
    out = cli("up", "shop.json", "--dry-run")
    check("a dry run changes nothing", "place on box" in out and "no apps yet" in cli("ps"), out)
    out = cli("up", "shop.json")
    check("up deploys", "deploy of box/e2ecli/staging/web: done" in out and "SIZE=small" in values(), out)
    out = cli("up", "shop.json")
    check("up again has nothing to do", "web: nothing to deploy" in out and "deploying" not in out, out)
    app["env"][0]["value"] = "large"
    write()
    out = cli("up", "shop.json")
    check("up with a change deploys it", "web: done" in out and "SIZE=large" in values(), out)
    out = cli("ps")
    check("ps shows it", "web" in out and "staging" in out and "deployed" in out, out)
    check("env set", "vessel deploy e2ecli/web@staging" in cli("env", "set", "web", "COLOR=red=blue"))
    cli("env", "secret", "web", "TOKEN", stdin="hidden-value\n")
    out = cli("env", "web")
    check("env shows variables, and secrets only by name", "red=blue" in out and "TOKEN" in out and "hidden-value" not in out, out)
    cli("deploy", "web")
    env = values()
    check("deploy without an image brings the new values", "COLOR=red=blue" in env and "TOKEN=hidden-value" in env, env)
    out = cli("history", "web")
    check("history", out.count("#") == 3 and "(runs)" in out.splitlines()[1], out)
    out = cli("rollback", "web")
    check("rollback goes to the one before", "going back to release #2" in out and "rollback of box/e2ecli/staging/web: done" in out, out)
    check("logs", "Starting up on port 80" in cli("logs", "web", "--lines", "20"))
    cli("stop", "web")
    check("stop", "stopped" in cli("ps"))
    cli("start", "web")
    cli("restart", "web")
    out = cli("deploy", "web", "traefik/whoami:does-not-exist", want=1)
    check("a deploy that fails ends with 1 and says why", "failed" in out and "job " in out, out)
    check("JSON for scripts", json.loads(cli("ps", "--json"))["placements"][0]["workload"] == "web")
    check("a viewer sees but does not touch", "web" in cli("ps", who="bob") and json.loads(cli("stop", "web", want=2, who="bob"))["error"]["code"] == "forbidden")
    check("removing asks first", "--yes" in cli("remove", "web", want=2))
    cli("remove", "web", "--yes", "--delete-data")
    check("removed", "no apps yet" in cli("ps") and not must("docker", "ps", "-aq", "--filter", "label=vessel.project=e2ecli"))
    # An app with a shell, a command before each deploy, and a task.
    job = {"name": "box", "image": "busybox:1.37", "command": ["sh", "-c", "while true; do echo tick; sleep 1; done"], "volume": "data", "mount_path": "/data",
           "release_command": ["sh", "-c", "echo migrated $COLOR; echo done >> /data/migrations"],
           "tasks": [{"name": "beat", "schedule": "* * * * *", "command": ["sh", "-c", "echo beat $TOKEN >> /data/beats; echo $TOKEN"]}]}
    put = lambda: json.dump({"project": "e2ecli", "environment": "staging", "destination": "box", "workloads": [job]}, open(f"{TMP}/box.json", "w"))
    job["tasks"][0]["schedule"] = "61 * * * *"
    put()
    check("a wrong schedule is refused", "five fields" in cli("up", "box.json", want=2))
    job["tasks"][0]["schedule"] = "* * * * *"
    put()
    out = cli("up", "box.json")
    began = time.time()
    last = newest("deploy", "ann")
    check("the release command runs before the app starts", "release command: ok\nmigrated" in cli("jobs", last) and "box: done" in out, cli("jobs", last))
    cli("env", "set", "box", "COLOR=blue")
    cli("env", "secret", "box", "TOKEN", stdin="hidden-too")
    job["release_command"] = ["sh", "-c", "echo broken; exit 7"]
    put()
    box = must("docker", "ps", "-q", "--filter", "label=vessel.workload=box")
    out = cli("up", "box.json", want=1)
    check("a release command that fails stops the deploy, and the old release stays", "exit code 7" in out and "broken" in out and must("docker", "ps", "-q", "--filter", "label=vessel.workload=box") == box, out)
    job["release_command"] = []
    put()
    cli("up", "box.json")
    out = cli("run", "box", "--", "sh", "-c", "echo $COLOR; cat /data/migrations; echo $TOKEN; echo --flag")
    check("run gives a command the variables and the volume, and hides secrets", out.split() == ["blue", "done", "***", "--flag"], out)
    out = cli("run", "box", "--", "sh", "-c", "exit 3", want=1)
    check("run ends with 1 when the command failed", "exit code 3" in out, out)
    check("a viewer runs nothing, and sees no output of tasks", json.loads(cli("run", "box", "beat", want=2, who="bob"))["error"]["code"] == "forbidden")
    cli("run", "box", "beat")
    last = newest("task", "ann")
    check("a viewer sees that a task ran, not what it wrote", "***" in cli("jobs", last) and "***" not in cli("jobs", last, who="bob"))
    check("tasks are listed", "beat" in cli("tasks", "box"))
    p = subprocess.Popen([EXE, "logs", "box", "--lines", "1", "--follow"], stdout=subprocess.PIPE, text=True, env={"PATH": f"{TMP}/bin:/usr/bin:/bin", "HOME": f"{TMP}/ann"})
    time.sleep(6)
    p.kill()
    lines = p.stdout.read().split("\n")[:-1]
    check("logs --follow shows each new line once", 4 <= len(lines) == len(set(lines)) and all(l.endswith(" tick") for l in lines), lines)
    out = typed(b"echo $((6*7)); stty size; exit\n", b"42\r\n24 80")
    check("a terminal in the container", "42" in out, repr(out))
    typed(b"sleep 1234 # left\n", b"# left", 5)
    check("its shell is there while it is open", "sleep 1234" in must("docker", "exec", box2(), "ps"))
    time.sleep(62)
    cli("whoami")
    time.sleep(3)
    check("a terminal that nobody uses any more is closed", "sleep 1234" not in must("docker", "exec", box2(), "ps"), must("docker", "exec", box2(), "ps"))
    mine = [j for j in json.loads(cli("jobs", "--json"))["jobs"] if j["kind"] == "task" and j["principal"] == "schedule"]
    check("the task runs every minute", 1 <= len(mine) <= (time.time() - began) // 60 + 1 and all(j["state"] == "done" for j in mine[1:]), mine)
    check("commands leave no container behind", not must("docker", "ps", "-aq", "--filter", "label=vessel.task", "--filter", "status=exited"))
    cli("remove", "box", "--yes", "--delete-data")

    compose_and_registry()

    must(EXE, "access", "remove", "bob")
    out = cli("ps", want=2, who="bob")
    left = [p["name"] for p in json.loads(must("setpriv", "--reuid", "vessel", "--regid", "vessel", "--clear-groups", EXE, "--db", DB, "principal", "list"))]
    check("access ends at once, with user and role", "cannot reach" in out and left == ["ann", "ci"] and run("id", "vessel-u-bob").returncode, (out, left))
    must(EXE, "--db", f"{TMP}/x.db", "status")
    print("e2e-cli: PASS")


main()
