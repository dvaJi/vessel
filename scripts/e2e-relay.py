#!/usr/bin/env python3
"""Behaviour of `vessel proxy run` against apps and clients that do unusual things.
usage: e2e-relay.py path/to/vessel [first port]. Needs only python3; takes well under a minute."""
import concurrent.futures as cf, hashlib, json, os, random, resource, shutil, socket, subprocess, sys, tempfile, threading, time

BIN, P = os.path.abspath(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 18600
LISTEN, A, B, SECOND, DEAD = P, P + 1, P + 2, P + 3, P + 4
TMP = tempfile.mkdtemp(prefix="vessel-relay.")
DIR, passed = TMP + "/proxy", []

def read_head(s, buf=b""):
    while b"\r\n\r\n" not in buf:
        d = s.recv(65536)
        if not d: return None, buf
        buf += d
    return buf.split(b"\r\n\r\n", 1)

class App:
    """A server that does exactly what the path says, byte by byte."""
    def __init__(self, name, port):
        self.name, self.port, self.seen, self.conns = name, port, [], []
        self.start()
    def start(self):
        self.l = socket.socket(); self.l.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.l.bind(("127.0.0.1", self.port)); self.l.listen(1024); self.up = True
        threading.Thread(target=self.accept, daemon=True).start()
    def stop(self):
        self.up = False; self.l.shutdown(socket.SHUT_RDWR); self.l.close()
        for c in self.conns:
            try: c.shutdown(socket.SHUT_RDWR)
            except OSError: pass
        self.conns = []
    def accept(self):
        l = self.l
        while True:
            try: c, _ = l.accept()
            except OSError: return
            self.conns.append(c); threading.Thread(target=self.serve, args=(c,), daemon=True).start()
    def serve(self, c):
        try: self.loop(c)
        except OSError: pass
        finally: c.close()
    def loop(self, c):
        buf = b""
        while True:
            head, buf = read_head(c, buf)
            if head is None: return
            line = head.split(b"\r\n")[0].decode(); method, path, _ = line.split(" ")
            low = head.lower(); self.seen.append(head)
            say = lambda b, extra=b"": c.sendall(b"HTTP/1.1 200 OK\r\n" + extra + b"Content-Length: %d\r\n\r\n" % len(b) + b)
            if path == "/early": c.sendall(b"HTTP/1.1 413 No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return
            if b"expect: 100-continue" in low: c.sendall(b"HTTP/1.1 100 Continue\r\n\r\n")
            if path == "/hasty": time.sleep(0.3); c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"); time.sleep(1); return
            n, h = 0, hashlib.sha256()
            if b"content-length:" in low:
                left = int(low.split(b"content-length:")[1].split(b"\r\n")[0])
                while left:
                    d = buf[:left] if buf else c.recv(min(65536, left))
                    if not d: return
                    if buf: buf = buf[len(d):]
                    left -= len(d); n += len(d); h.update(d)
                    if path == "/slow-read" and n < 4_000_000: time.sleep(0.002)
            elif b"transfer-encoding: chunked" in low:
                while not buf.endswith(b"0\r\n\r\n"):
                    d = c.recv(65536)
                    if not d: return
                    buf += d
                h.update(buf); n = len(buf); buf = b""
            if path == "/ws":
                c.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nhi")
                while (d := buf or c.recv(65536)): c.sendall(d[::-1]); buf = b""
                c.sendall(b"bye"); return
            if path == "/sse":
                c.sendall(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Type: text/event-stream\r\n\r\n")
                for _ in range(4): c.sendall(b"6\r\ntick\n\n\r\n"); time.sleep(0.3)
                c.sendall(b"0\r\n\r\n")
            elif path == "/close": c.sendall(b"HTTP/1.1 200 OK\r\n\r\nuntil-close"); return
            elif path == "/empty": return
            elif path == "/cut": c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nhalf"); return
            elif path == "/garbage": c.sendall(b"nonsense\r\n\r\n"); return
            elif path == "/extra": say(b"first"); time.sleep(0.05); c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\nstolen")
            elif path == "/extra-now": c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nfirstHTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\nstolen")
            elif path == "/die": return
            elif path == "/304": c.sendall(b"HTTP/1.1 304 Not Modified\r\nContent-Length: 99\r\n\r\n")
            elif path == "/slow": time.sleep(1.5); say(self.name.encode())
            elif path.startswith("/big"):
                size = int(path[4:]) << 20; c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n" % size)
                for _ in range(size >> 16): c.sendall(b"x" * 65536)
            elif method == "HEAD": c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 77\r\n\r\n")
            else: say(("%s %d %s" % (self.name, n, h.hexdigest()[:16])).encode())

class Client:
    def __init__(self, port=LISTEN): self.s = socket.create_connection(("127.0.0.1", port), 15); self.buf = b""
    def send(self, b): self.s.sendall(b); return self
    def get(self, path, method="GET", extra=""): return self.send(f"{method} {path} HTTP/1.1\r\nHost: app.example.com\r\n{extra}\r\n".encode())
    def head(self):
        h, self.buf = read_head(self.s, self.buf); return h
    def answer(self, has_body=True):
        h = self.head()
        if h is None: return None, b""
        n = int(h.lower().split(b"content-length:")[1].split(b"\r\n")[0]) if has_body and b"content-length:" in h.lower() else 0
        while len(self.buf) < n:
            d = self.s.recv(65536)
            if not d: return "cut", self.buf
            self.buf += d
        body, self.buf = self.buf[:n], self.buf[n:]
        return int(h.split(b" ")[1]), body
    def rest(self):
        while (d := self.s.recv(65536)): self.buf += d
        return self.buf

def control(path):
    s = socket.socket(socket.AF_UNIX); s.settimeout(5); s.connect(DIR + "/control.sock")
    s.sendall(f"GET {path} HTTP/1.1\r\nHost: proxy\r\n\r\n".encode()); d = b""
    while (x := s.recv(65536)): d += x
    return int(d.split(b" ")[1]), json.loads(d.split(b"\r\n\r\n", 1)[1])
def routes(*pairs):
    with open(DIR + "/routes.new", "w") as f: json.dump({"version": 1, "routes": [{"listen": l, "upstream": u, "target": "t"} for l, u in pairs]}, f)
    os.rename(DIR + "/routes.new", DIR + "/routes.json"); return control("/reload")
def start(limit=None):
    pre = (lambda: resource.setrlimit(resource.RLIMIT_NOFILE, (limit, limit))) if limit else None
    p = subprocess.Popen([BIN, "proxy", "run", "--state-dir", TMP], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, preexec_fn=pre)
    line = p.stdout.readline(); assert b"proxy ready" in line, line + (p.stdout.read() if p.poll() is not None else b"")
    return p
def rss(p): return int(next(l for l in open(f"/proc/{p.pid}/status") if l.startswith("VmRSS")).split()[1])
def cpu(p): return sum(map(int, open(f"/proc/{p.pid}/stat").read().rsplit(")", 1)[1].split()[11:13]))
def check(name, ok, info=""):
    if not ok: raise SystemExit(f"e2e-relay: FAIL: {name}: {info!r}")
    passed.append(name); print("ok:", name, flush=True)

proxy = None
try:
    a, b = App("A", A), App("B", B)
    proxy = start(); check("starts without routes", control("/status")[1]["routes"] == [])
    check("takes a route", routes((LISTEN, A))[0] == 200)

    c = Client(); c.get("/", extra="X-Forwarded-For: 203.0.113.9\r\nX-Odd:  kept \r\n"); r = c.answer()
    check("request and answer", r[0] == 200 and r[1].startswith(b"A 0"), r)
    check("headers arrive byte for byte", a.seen[-1] == b"GET / HTTP/1.1\r\nHost: app.example.com\r\nX-Forwarded-For: 203.0.113.9\r\nX-Odd:  kept ", a.seen[-1])
    routes((LISTEN, B)); c.get("/"); r = c.answer()
    check("a kept connection follows the switch", r[1].startswith(b"B"), r)
    slow = Client(); slow.get("/slow"); time.sleep(0.3); routes((LISTEN, A)); c.get("/")
    check("an open request stays where it began", c.answer()[1].startswith(b"A") and slow.answer()[1] == b"B")
    slow.get("/"); check("and its next one moves", slow.answer()[1].startswith(b"A"))

    c.send(b"GET /1 HTTP/1.1\r\nHost: x\r\n\r\nGET /2 HTTP/1.1\r\nHost: x\r\n\r\nPOST /3 HTTP/1.1\r\nHost: x\r\nContent-Length: 3\r\n\r\nabcGET /4 HTTP/1.1\r\nHost: x\r\n\r\n")
    r = [c.answer() for _ in range(4)]; check("pipelined requests in order", [x[1].split()[1] for x in r] == [b"0", b"0", b"3", b"0"], r)
    c.get("/", "HEAD"); r1 = c.answer(False); c.get("/304"); r2 = c.answer(False); c.get("/"); r3 = c.answer()
    check("HEAD and 304 have no body", (r1[0], r2[0], r3[0]) == (200, 304, 200), (r1, r2, r3))
    c.get("/", "PROPFIND"); check("methods Blood does not know", c.answer()[0] == 200)
    c.get("/", "POST", "Expect: 100-continue\r\nContent-Length: 4\r\n"); h = c.head(); c.send(b"body"); r = c.answer()
    check("100-continue", b" 100 " in h and r[1].split()[1] == b"4", (h, r))
    body = b"5\r\nhello\r\n1;e=1\r\n!\r\n0\r\n\r\n"; c.get("/", "POST", "Transfer-Encoding: chunked\r\n")
    for i in range(len(body)): c.send(body[i:i + 1])
    r = c.answer(); check("chunked request in single bytes", r[1].split()[2].decode() == hashlib.sha256(body).hexdigest()[:16], r)

    t = time.time(); c.get("/sse"); h = c.head(); first = None
    while b"0\r\n\r\n" not in c.buf: c.buf += c.s.recv(4096); first = first or time.time() - t
    check("a stream arrives as it is sent", first < 0.25 and time.time() - t > 1.1 and c.buf.count(b"tick") == 4, first)
    c = Client().get("/close"); check("a body that ends with the connection", c.rest().endswith(b"until-close"))
    w = Client(); w.get("/ws", extra="Upgrade: websocket\r\nConnection: Upgrade\r\n"); w.head()
    while len(w.buf) < 2: w.buf += w.s.recv(10)
    w.send(b"abc"); got = w.s.recv(10); routes((LISTEN, B)); w.send(b"def"); got += w.s.recv(10); w.s.shutdown(socket.SHUT_WR)
    check("a WebSocket survives a reload and closes in order", got == b"cbafed" and w.s.recv(10) == b"bye", got); routes((LISTEN, A))

    for path, want in (("/empty", 502), ("/garbage", 502), ("/cut", "cut")):
        r = Client().get(path).answer(); check(f"an app that misbehaves: {path}", r[0] == want, r)
    r = Client().get("/early", "POST", "Content-Length: 50000000\r\n")
    try:
        for _ in range(20): r.send(b"z" * 65536)
    except OSError: pass
    try: got = r.answer()[0]
    except ConnectionResetError: got = 413  # allowed by HTTP: the server did not read the rest
    check("an answer before the whole request", got == 413, got)
    for bad in (b"GET / HTTP/1.1\r\nHost: x\r\nContent-Length: 3\r\nTransfer-Encoding: chunked\r\n\r\n", b"\x16\x03\x01\r\n\r\n", b"GET / HTTP/1.1\r\nHost: x\r\nX: " + b"y" * 70000):
        n = len(a.seen); r = Client().send(bad).answer(); check("a doubtful request stops here", r[0] in (400, 431) and len(a.seen) == n, r)

    # The app answers without reading: what it did not take must not end up in front of the next request.
    def hasty(kb):
        c = Client(); c.s.settimeout(3); body = b"GET /smuggled HTTP/1.1\r\nHost: x\r\n\r\n" * (kb * 1024 // 36)
        t = threading.Thread(target=lambda: quiet(lambda: c.get("/hasty", "POST", f"Content-Length: {len(body)}\r\n").send(body))); t.start()
        try:
            c.answer(); time.sleep(1.2); t.join(2); c.get("/after"); r = c.answer()
            return r[0] is None or r[1].split()[1:2] == [b"0"], r
        except OSError: return True, None
    def quiet(f):
        try: f()
        except OSError: pass
    n = len(a.seen)
    with cf.ThreadPoolExecutor(16) as ex: r = list(ex.map(hasty, range(256, 256 + 128 * 48, 128)))
    check("bytes an app did not read never reach another request", all(x[0] for x in r) and not any(b"/smuggled" in h for h in a.seen[n:]), [h[:60] for h in a.seen[n:] if b"/smuggled" in h][:3])
    for path in ("/extra", "/extra-now"):
        c = Client(); c.get(path); r1 = c.answer(); time.sleep(0.2); c.get("/"); r2 = c.answer()
        check(f"bytes an app adds are never an answer: {path}", r1[1] == b"first" and r2[1].startswith(b"A"), (r1, r2))
    c = Client(); c.get("/"); c.answer(); n = len(a.seen); c.get("/die", "POST", "Content-Length: 2\r\n").send(b"ab"); r = c.answer(); time.sleep(0.3)
    check("a request that failed on a used connection is not sent twice", r[0] == 502 and len(a.seen) == n + 1, r)

    data = random.Random(1).randbytes(24 << 20); c = Client(); base = rss(proxy)
    def up(): c.get("/slow-read", "POST", f"Content-Length: {len(data)}\r\n").send(data)
    t = threading.Thread(target=up); t.start(); r = c.answer(); t.join()
    check("a 24 MB upload to a slow app", r[1].split()[2].decode() == hashlib.sha256(data).hexdigest()[:16], r)
    c.get("/big200"); c.head(); time.sleep(1); grown = rss(proxy) - base
    n = len(c.buf)
    while n < 200 << 20: n += len(c.s.recv(1 << 20))
    check("a slow reader does not fill the memory", n == 200 << 20 and grown < 8192, f"{grown} kB")

    r = routes((LISTEN, A), (SECOND, B)); check("a second app", r[0] == 200 and Client(SECOND).get("/").answer()[1].startswith(b"B"))
    keep = Client(SECOND); keep.get("/").answer(); taken = socket.socket(); taken.bind(("127.0.0.1", DEAD)); taken.listen()
    r = routes((LISTEN, B), (DEAD, B)); check("a busy port changes nothing", r[0] == 409 and Client().get("/").answer()[1].startswith(b"A") and Client(SECOND).get("/").answer()[0] == 200, r); taken.close()
    routes((LISTEN, A)); s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("127.0.0.1", SECOND)); s.close()
    check("a released port is free and its idle connections end", keep.s.recv(10) == b"")

    a.stop(); threading.Timer(1, a.start).start(); t = time.time(); r = Client().get("/").answer()
    check("waits for an app that restarts", r[0] == 200 and 0.5 < time.time() - t < 3, r)
    a.stop(); t = time.time(); r = Client().get("/").answer(); check("502 when it stays away", r[0] == 502 and time.time() - t < 5, r); a.start()

    gone = [Client().get("/slow") for _ in range(50)]; [g.s.close() for g in gone]
    def many(k):
        c, rnd = Client(), random.Random(k)
        for j in range(20):
            size = rnd.choice((0, 1, 1000, 70000)); d = rnd.randbytes(size); m = f"POST / HTTP/1.1\r\nHost: x\r\nContent-Length: {size}\r\n\r\n".encode() + d
            cut = rnd.randrange(len(m)); c.send(m[:cut]); c.send(m[cut:]); r = c.answer()
            if r[0] != 200 or r[1].split()[2].decode() != hashlib.sha256(d).hexdigest()[:16]: return r
    stop = threading.Event()
    def flip():
        k = 0
        while not stop.is_set(): routes((LISTEN, (A, B)[k % 2])); k += 1; time.sleep(0.02)
    f = threading.Thread(target=flip); f.start()
    with cf.ThreadPoolExecutor(150) as ex: res = [x for x in ex.map(many, range(150)) if x]
    stop.set(); f.join(); check("3000 requests on 150 connections, a switch every 20 ms", not res, res[:3])
    time.sleep(2); st = control("/status")[1]; check("no connection is left over", st["connections"] <= 20, st)
    c0 = cpu(proxy); time.sleep(2); check("idle costs no CPU", cpu(proxy) - c0 <= 3, cpu(proxy) - c0)

    # Previews share a port and are told apart by the host name of every request.
    def named(*pairs, **more):
        json.dump({"version": 1, "routes": [{"listen": LISTEN, "upstream": A, "target": "t"}], "named": [{"listen": SECOND, "upstream": u, "target": "p", "host": h} for h, u in pairs]}, open(DIR + "/routes.new", "w"))
        os.rename(DIR + "/routes.new", DIR + "/routes.json"); return control("/reload")
    def ask(c, *hosts): return c.send(b"GET / HTTP/1.1\r\n" + b"".join(b"Host: %s\r\n" % h for h in hosts) + b"\r\n").answer()
    r = named(("pr-1.example.com", A), ("pr-2.example.com", B)); check("takes routes with host names", r[0] == 200 and len(r[1]["routes"]) == 3, r)
    c = Client(SECOND); got = [ask(c, h)[1][:1] for h in (b"pr-1.example.com", b"pr-2.example.com", b"PR-1.Example.com:443", b"pr-2.example.com", b"pr-1.example.com")]
    check("one connection, each request to its own host", got == [b"A", b"B", b"A", b"B", b"A"], got)
    c = Client(SECOND); c.send(b"GET / HTTP/1.1\r\nHost: pr-1.example.com\r\n\r\nGET / HTTP/1.1\r\nHost: pr-2.example.com\r\n\r\n"); got = [c.answer()[1][:1], c.answer()[1][:1]]
    check("also when the requests come at once", got == [b"A", b"B"], got)
    check("a host that nobody has", ask(Client(SECOND), b"pr-3.example.com")[0] == 404)
    r = [ask(Client(SECOND))[0], ask(Client(SECOND), b"pr-1.example.com", b"pr-2.example.com")[0]]; check("no host or two hosts", r == [400, 400], r)
    c = Client(SECOND); ask(c, b"pr-1.example.com"); named(("pr-2.example.com", B)); r = ask(c, b"pr-1.example.com"); check("a preview that is gone, on a kept connection", r[0] == 404, r)
    check("the other one and the apps stay", ask(Client(SECOND), b"pr-2.example.com")[1][:1] == b"B" and Client().get("/").answer()[1][:1] == b"A")
    r = named(("pr-2.example.com", A), ("pr-2.example.com", B)); check("the same host twice is refused", r[0] == 409, r)
    r = routes((LISTEN, A)); check("the port closes with the last preview", r[0] == 200 and socket.socket().connect_ex(("127.0.0.1", SECOND)) != 0, r)

    second = subprocess.run([BIN, "proxy", "run", "--state-dir", TMP], capture_output=True, text=True, timeout=10)
    check("a second proxy refuses to start", second.returncode == 2 and "already runs" in second.stdout, second.stdout)
    proxy.kill(); proxy.wait(); routes_ok = open(DIR + "/routes.json").read(); proxy = start(limit=64)
    check("comes back with its routes after a crash", Client().get("/").answer()[0] == 200, routes_ok)
    proxy.kill(); proxy.wait(); routes_in = {"version": 1, "routes": [{"listen": LISTEN, "upstream": A, "target": "t"}, {"listen": DEAD, "upstream": B, "target": "t"}]}
    open(DIR + "/routes.json", "w").write(json.dumps(routes_in)); taken = socket.socket(); taken.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); taken.bind(("127.0.0.1", DEAD)); taken.listen()
    proxy = start(limit=64); r = control("/status")
    check("a busy port at the start does not stop the other apps", Client().get("/").answer()[0] == 200 and str(DEAD) in r[1]["message"], r)
    r = routes((LISTEN, B), (DEAD, B)); check("and does not block their updates", r[0] == 200 and Client().get("/").answer()[1].startswith(b"B"), r)
    r = routes((LISTEN, B), (DEAD, A)); check("but its own update is refused", r[0] == 409, r)
    routes((LISTEN, A), (DEAD, B)); taken.close(); time.sleep(2.2)
    r = Client(DEAD).get("/").answer(); check("the port is taken once it is free", r[1].startswith(b"B") and control("/status")[1]["message"] == "", r); routes((LISTEN, A))
    held = [socket.create_connection(("127.0.0.1", LISTEN), 5) for _ in range(120)]; c0 = cpu(proxy); time.sleep(1.5); spin = cpu(proxy) - c0
    [h.close() for h in held]; time.sleep(1.5); r = Client().get("/").answer()
    check("out of descriptors: waits, does not spin, recovers", spin < 40 and r[0] == 200, (spin, r))
    print(f"e2e-relay: ALL OK ({len(passed)} checks)")
finally:
    if proxy: proxy.kill()
    shutil.rmtree(TMP, ignore_errors=True)
