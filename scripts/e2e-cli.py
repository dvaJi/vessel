#!/usr/bin/env python3
"""Short commands over SSH: a server that is set up by hand, `vessel access`, and a person who logs in.

    sudo python3 scripts/e2e-cli.py dist/vessel

Needs root on a machine without Vessel, Docker with Compose, age, sshd and ssh. Leaves the machine as it was.
"""
import atexit, json, os, pwd, shutil, subprocess, sys, tempfile, time

BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else "dist/vessel")
EXE, HOME, RUN = "/usr/local/bin/vessel", "/var/lib/vessel", "/run/vessel"
DB, SOCK, PORT = f"{HOME}/vessel.db", f"{RUN}/daemon.sock", 2223
IMAGE = "traefik/whoami:v1.11.0"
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


def clean():
    for p in (daemon, sshd):
        if p:
            p.kill()
            p.wait()
    for n in ("ann", "bob"):
        run(EXE, "access", "remove", n)
        run("userdel", f"vessel-u-{n}")
        shutil.rmtree(f"/var/lib/vessel-u-{n}", ignore_errors=True)
    ids = run("docker", "ps", "-aq", "--filter", "label=vessel.project=e2ecli").stdout.split()
    if ids:
        run("docker", "rm", "-f", *ids)
    run("docker", "network", "rm", "vessel-e2ecli-staging")
    run("userdel", "vessel")
    for d in (HOME, RUN, TMP):
        shutil.rmtree(d, ignore_errors=True)
    if os.path.exists(EXE):
        os.remove(EXE)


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
    must(EXE, "access", "remove", "bob")
    out = cli("ps", want=2, who="bob")
    left = [p["name"] for p in json.loads(must("setpriv", "--reuid", "vessel", "--regid", "vessel", "--clear-groups", EXE, "--db", DB, "principal", "list"))]
    check("access ends at once, with user and role", "cannot reach" in out and left == ["ann", "ci"] and run("id", "vessel-u-bob").returncode, (out, left))
    must(EXE, "--db", f"{TMP}/x.db", "status")
    print("e2e-cli: PASS")


main()
