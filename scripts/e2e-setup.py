#!/usr/bin/env python3
"""`vessel setup` on this machine: real systemd, Docker and packages, then a sign-in and a deploy through the
panel. Needs root, and a machine without Vessel, which it leaves without Vessel again. Programs that are missing
are installed and stay.

usage: sudo python3 scripts/e2e-setup.py dist/vessel
"""
import json, os, pathlib, shutil, subprocess, sys, time, urllib.error, urllib.request

BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else "dist/vessel")
EXE = "/usr/local/bin/vessel"
UNITS = ["vessel-panel", "vessel", "vessel-proxy"]
IMAGE = "docker.io/traefik/whoami:v1.11.0"
URL = "http://127.0.0.1:7781"
PORT = 18473


def sh(*argv, **kw):
    return subprocess.run(argv, capture_output=True, text=True, timeout=600, **kw)


def fail(what):
    print("e2e-setup: FAIL:", what, file=sys.stderr)
    for u in UNITS:
        print(sh("journalctl", "-u", u, "-n", "20", "--no-pager").stdout, file=sys.stderr)
    raise SystemExit(1)


def expect(cond, what):
    if not cond:
        fail(what)


def ok(what):
    print("ok:", what, flush=True)


def setup(*args, want=0):
    r = sh(EXE, "setup", *args)
    expect(r.returncode == want, f"setup {args}: {r.returncode} {r.stdout}{r.stderr}")
    return json.loads(r.stdout)


def api(action, body, token="", want=200):
    req = urllib.request.Request(f"{URL}/api/{action}", json.dumps(body).encode(), {"Content-Type": "application/json", "Authorization": f"Bearer {token or '-'}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            status, data = r.status, json.load(r)
    except urllib.error.HTTPError as e:
        status, data = e.code, json.load(e)
    expect(status == want, f"{action}: {status} {data}")
    return data


def pid(unit):
    return sh("systemctl", "show", unit, "-p", "MainPID", "--value").stdout.strip()


def main():
    shutil.copy(BIN, EXE)
    os.chmod(EXE, 0o755)

    # Also when this machine has everything: age is not part of a usual server.
    first = setup("ann", "--server", "hel-1", "--install")
    expect(first["ready"] and first["created"] == ["vessel-proxy", "vessel", "vessel-panel"], f"the services are new: {first}")
    expect(first["server"] == "hel-1" and first["person"] == "ann" and "#link=" in first["link"], f"there is a link: {first}")
    for u in UNITS:
        expect(sh("systemctl", "is-active", u).stdout.strip() == "active" and sh("systemctl", "is-enabled", u).stdout.strip() == "enabled", f"{u} runs and starts with the machine")
    ok("one command starts the proxy, the daemon and the panel")

    db = "/var/lib/vessel/vessel.db"
    expect(sh("runuser", "-u", "vessel-panel", "--", "cat", db).returncode != 0, "the panel's user cannot read the control database")
    expect(sh("runuser", "-u", "nobody", "--", EXE, "rpc", input='{"id":"1","op":"status"}\n').returncode != 0, "a stranger cannot reach the daemon")
    ok("the panel and other users cannot read the control database")

    before = [pid(u) for u in UNITS]
    again = setup("ann")
    expect(again["created"] == [] and again["kept"] == ["vessel", "vessel-panel"], f"nothing is new the second time: {again}")
    expect(again["server"] == "hel-1" and again["link"] and again["link"] != first["link"], f"an unused link is replaced: {again}")
    expect([pid(u) for u in UNITS] == before, "nothing was restarted")
    ok("a second run changes nothing and gives a new link")

    api("accept", {"link": first["link"].split("#link=")[1], "password": "correct horse battery"}, want=403)
    token = api("accept", {"link": again["link"].split("#link=")[1], "password": "correct horse battery"})["token"]
    expect(api("me", {}, token)["servers"] == [{"name": "hel-1", "local": True}], "the panel knows this machine")
    expect(setup()["link"] == "", "no link once somebody can sign in")
    ok("the link signs in, and the panel knows this machine")

    expect(sh("docker", "pull", "-q", IMAGE).returncode == 0, "the image can be pulled")
    exact = sh("docker", "image", "inspect", "--format", "{{index .RepoDigests 0}}", IMAGE).stdout.strip()
    api("zone.set", {"name": "example.com", "account": "", "zone_id": ""}, token)
    manifest = {"version": 1, "project": "e2esetup", "environment": "staging", "destination": "hel-1", "workloads": [
        {"name": "web", "image": exact, "port": 80, "host_port": PORT, "readiness": "/health", "routes": [{"host": "web.example.com", "exposure": "public"}]}]}
    plan = api("plan", {"server": "hel-1", "manifest": manifest}, token)

    def call(op, payload):
        return api("call", {"server": "hel-1", "op": op, "payload": json.dumps(payload), "confirm": ""}, token)

    call("apply", {"plan_id": plan["plan_id"]})
    for n in (1, 2):
        job = call("deploy", {"server": "hel-1", "project": "e2esetup", "environment": "staging", "workload": "web", "image": exact, "idempotency_key": f"k{n}"})
        end = time.time() + 90
        while job["state"] not in ("done", "failed") and time.time() < end:
            time.sleep(0.3)
            job = call("job.get", {"id": job["id"]})
        expect(job["state"] == "done", f"deploy {n}: {job}")
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=10) as r:
            expect(r.status == 200, "the app answers")
    routes = pathlib.Path("/var/lib/vessel/state/proxy/routes.json").read_text()
    expect(str(PORT) in routes, f"the app is behind the proxy: {routes}")
    ok("an app deploys from the panel, and is behind the proxy")

    unit = pathlib.Path("/etc/systemd/system/vessel.service")
    text = unit.read_text()
    unit.write_text(text.replace("User=vessel\n", "User=daemon\n"))
    refused = setup(want=2)
    expect(refused["error"]["code"] == "conflict" and "User=daemon" in unit.read_text(), f"another setup is left alone: {refused}")
    unit.write_text(text)
    ok("a service that was set up in another way is left alone")
    print("e2e-setup: ALL OK")


def cleanup():
    for u in UNITS:
        sh("systemctl", "disable", "--now", u)
        pathlib.Path(f"/etc/systemd/system/{u}.service").unlink(missing_ok=True)
    sh("systemctl", "daemon-reload")
    if shutil.which("docker"):
        ids = sh("docker", "ps", "-aq", "--filter", "label=com.docker.compose.project=vessel-e2esetup-staging").stdout.split()
        if ids:
            sh("docker", "rm", "-f", *ids)
        sh("docker", "network", "rm", "vessel-e2esetup-staging")
    for user in ("vessel-panel", "vessel"):
        sh("pkill", "-u", user)
        sh("userdel", user)
        shutil.rmtree(f"/var/lib/{user}", ignore_errors=True)
    pathlib.Path(EXE).unlink(missing_ok=True)


if __name__ == "__main__":
    if os.getuid() != 0:
        raise SystemExit("e2e-setup: run this as root")
    there = [p for p in [EXE, "/var/lib/vessel", "/var/lib/vessel-panel", *(f"/etc/systemd/system/{u}.service" for u in UNITS)] if os.path.exists(p)]
    if there or sh("id", "-u", "vessel").returncode == 0:
        raise SystemExit(f"e2e-setup: Vessel is on this machine already ({', '.join(there) or 'the user vessel'}); use another one")
    try:
        main()
    finally:
        cleanup()
