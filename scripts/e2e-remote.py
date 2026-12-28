#!/usr/bin/env python3
"""Adding a server with its password: a panel on this machine, a real sshd that takes passwords, and `vessel setup`
with systemd and Docker behind it. The other machine is this one, reached over SSH by a user who may use sudo.
Needs root, and a machine without Vessel, which it leaves without Vessel again.

usage: sudo python3 scripts/e2e-remote.py dist/vessel
"""
import json, os, pathlib, secrets, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request

BIN = os.path.realpath(sys.argv[1] if len(sys.argv) > 1 else "dist/vessel")
EXE, ADMIN, SSH, PORT = "/usr/local/bin/vessel", "e2e-admin", 2225, 17795
UNITS = ["vessel", "vessel-proxy"]
USERS = [ADMIN, "vessel-remote", "vessel"]
WORK = pathlib.Path("/var/lib/vessel-setup")
TMP = pathlib.Path(tempfile.mkdtemp(prefix="vessel-remote."))
procs = []


def sh(*argv, **kw):
    return subprocess.run(argv, capture_output=True, text=True, timeout=120, **kw)


def expect(cond, what):
    if not cond:
        print("e2e-remote: FAIL:", what, file=sys.stderr)
        for u in UNITS:
            print(sh("journalctl", "-u", u, "-n", "20", "--no-pager").stdout, file=sys.stderr)
        raise SystemExit(1)


def ok(what):
    print("ok:", what, flush=True)


def api(action, body, token="", want=200):
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/{action}", json.dumps(body).encode(), {"Content-Type": "application/json", "Authorization": f"Bearer {token or '-'}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            status, data = r.status, json.load(r)
    except urllib.error.HTTPError as e:
        status, data = e.code, json.load(e)
    expect(status == want, f"{action}: wanted {want}, got {status} {data}")
    return data


def main():
    word = secrets.token_hex(12)
    expect(sh("useradd", "--create-home", "--shell", "/bin/bash", ADMIN).returncode == 0, "a user")
    expect(sh("chpasswd", input=f"{ADMIN}:{word}\n").returncode == 0, "their password")
    sudoers = pathlib.Path(f"/etc/sudoers.d/{ADMIN}")
    sudoers.write_text(f"{ADMIN} ALL=(ALL:ALL) ALL\n")
    sudoers.chmod(0o440)
    sh("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(TMP / "host"))
    (TMP / "sshd.conf").write_text(f"Port {SSH}\nListenAddress 127.0.0.1\nHostKey {TMP}/host\nPidFile none\nUsePAM yes\nPasswordAuthentication yes\nKbdInteractiveAuthentication no\n")
    os.makedirs("/run/sshd", exist_ok=True)
    procs.append(subprocess.Popen([shutil.which("sshd") or "/usr/sbin/sshd", "-D", "-f", str(TMP / "sshd.conf")], stderr=subprocess.DEVNULL))
    # Installed, as if from a download: the test is for this version and not for the last release.
    shutil.copy(BIN, EXE)
    os.chmod(EXE, 0o755)

    data = str(TMP / "panel")
    link = json.loads(sh(EXE, "panel", "user", "add", "ann", "--role", "administrator", "--dir", data).stdout)["link"]
    log = open(TMP / "panel.log", "w")
    procs.append(subprocess.Popen([EXE, "panel", "run", "--dir", data, "--port", str(PORT)], stdout=log, stderr=log, stdin=subprocess.DEVNULL))
    for _ in range(50):
        if '"ok":true' in (TMP / "panel.log").read_text():
            break
        time.sleep(0.1)
    token = api("accept", {"link": link.split("#link=")[1], "password": secrets.token_hex(12)})["token"]

    server = {"name": "hel-1", "host": "127.0.0.1", "port": SSH, "user": ADMIN, "arch": "amd64"}
    api("server.setup", {"name": "hel-1", "server": server, "password": word}, token, want=400)
    ok("nothing is sent before a person confirmed the key of the server")
    seen = api("server.scan", server, token)
    server["host_key"] = seen["host_key"]
    call = lambda **kw: api("server.setup", {"name": "hel-1", "server": server, "password": word, **kw}, token)
    sh("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(TMP / "other"))
    wrong = {**server, "host_key": " ".join((TMP / "other.pub").read_text().split()[:2])}
    said = json.dumps(api("server.setup", {"name": "hel-1", "server": wrong, "password": word}, token, want=502))
    expect("another host key" in said, f"another host is refused: {said}")
    said = json.dumps(api("server.setup", {"name": "hel-1", "server": server, "password": "not-the-one"}, token, want=502))
    expect("does not accept this user and password" in said and not WORK.exists(), f"a wrong password: {said}")
    ok("another host and a wrong password are refused")

    now = call()
    expect(now["state"] == "running", f"it runs there by itself: {now}")
    again = call()
    expect(again["state"] in ("running", "done"), f"a second start joins the first: {again}")
    end = time.time() + 200
    while now["state"] == "running" and time.time() < end:
        time.sleep(1)
        now = call(look=True)
    expect(now["state"] == "done" and not WORK.exists(), f"it ends well and tidies up: {now}")
    expect(all(sh("systemctl", "is-active", u).stdout.strip() == "active" for u in UNITS), "the services run")
    expect(not pathlib.Path("/etc/systemd/system/vessel-panel.service").exists(), "a server gets no panel of its own")
    ok("Vessel is set up with the password")

    api("server.add", {**server, "user": "vessel-remote", "arch": now["arch"]}, token)
    who = api("call", {"server": "hel-1", "op": "whoami", "payload": "", "confirm": ""}, token)
    expect(who["name"] == "panel/ann" and who["role"] == "administrator", f"the panel works there as the person: {who}")
    ok("the panel reaches it with its own key")

    line = api("servers", {}, token)["setup_command"].split("sudo ")[-1]
    r = sh("sh", "-c", line)
    keys = pathlib.Path("/var/lib/vessel-remote/.ssh/authorized_keys")
    expect(r.returncode == 0 and len(keys.read_text().splitlines()) == 1, f"the command for the other way does the same, and may run again: {r.stdout}{r.stderr}")
    expect(keys.stat().st_uid == 0 and keys.read_text().startswith("restrict,command="), "the key is bound, and its user cannot change that")
    ok("the command to paste does the same")

    found = [str(p) for d in (TMP, "/var/lib/vessel", "/var/lib/vessel-remote") for p in pathlib.Path(d).rglob("*") if p.is_file() and word.encode() in p.read_bytes()]
    expect(not found, f"the password is in a file: {found}")
    expect(word not in sh("journalctl", "--since", "-10min", "--no-pager").stdout, "the password is not in the journal")
    ok("the password is nowhere")
    print("e2e-remote: ALL OK")


def cleanup():
    for p in procs:
        p.kill()
        p.wait()
    for u in UNITS:
        sh("systemctl", "disable", "--now", u)
        pathlib.Path(f"/etc/systemd/system/{u}.service").unlink(missing_ok=True)
    sh("systemctl", "daemon-reload")
    for user in USERS:
        sh("pkill", "-KILL", "-u", user)
        sh("userdel", user)
    for d in (*(f"/var/lib/{u}" for u in USERS[1:]), f"/home/{ADMIN}", WORK, TMP):
        shutil.rmtree(d, ignore_errors=True)
    pathlib.Path(f"/etc/sudoers.d/{ADMIN}").unlink(missing_ok=True)
    pathlib.Path(EXE).unlink(missing_ok=True)


if __name__ == "__main__":
    if os.getuid() != 0:
        raise SystemExit("e2e-remote: run this as root")
    there = [p for p in [EXE, "/var/lib/vessel", WORK, *(f"/etc/systemd/system/{u}.service" for u in UNITS)] if os.path.exists(p)]
    if there or any(sh("id", "-u", u).returncode == 0 for u in USERS):
        raise SystemExit(f"e2e-remote: Vessel is on this machine already ({', '.join(map(str, there)) or 'its users'}); use another one")
    try:
        main()
    finally:
        cleanup()
