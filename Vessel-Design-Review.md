# Vessel — Design Review and Blood Feasibility Assessment

Response to `Vessel-Architecture.md` · 23 December 2026 · Review before implementation

Evaluated against Blood **v0.0.19** (the version whose syntax the skill snapshot matches; historical evaluation snapshot — the current Vessel pin is Blood 0.0.23, see [README](README.md)). No production, DNS, Cloudflare policy or live infrastructure was touched. No Cloudflare account or credentials were used; Cloudflare-side claims below are marked **documented** (per the brief's references) and were not exercised live.

## 1. Bottom line

| Area | Verdict | One-line reason |
|---|---|---|
| Blood CLI | **Conditional go** | Native builds run on Windows, Linux x86-64 and Linux arm64; JSON and CLI derive exist. Pin 0.0.19, lock on Linux, don't use dev-only APIs. |
| Blood daemon (processes, concurrency, IPC) | **Conditional go** | Exact-argv process execution, concurrent stream capture, deadlines with process-group kill, scoped tasks and Unix-socket peer credentials all worked in spikes. No soak evidence yet. |
| Blood persistence (`sql` + `sql.sqlite`/`bsqlite`) | **Conditional go** | WAL database survives `kill -9` with committed data intact and uncommitted tx rolled back. Needs `synchronous=FULL` for the control DB and a snapshot/restore plan; SQL surface and maturity limits exist. |
| Blood edge automation (Cloudflare DNS/Access/Tunnel) | **No-go in pure Blood TLS/crypto today; conditional go via an external `curl` adapter** | `pkg/tls`, `pkg/http` TLS and `pkg/jwt` are explicitly unaudited "do not use in production". Delegate TLS to curl/Cloudflare; keep the adapter fixed-argv. |
| **Overall** | **Conditional go** | Feasibility is real: the core primitives work on both target architectures. Proceed through Gate 0 (spikes below) before committing to the MVP; do not assume pre-alpha stability. |

Blood's own security policy is the right frame: the ownership checker is "early pre-alpha and still accepts some unsafe programs", and for production TLS it tells you to put Caddy/nginx/HAProxy/Cloudflare in front or link an audited library. This design already does the latter (Cloudflare edge + cloudflared), so that guidance fits Vessel.

## 2. Versions, environment and method

| Item | Exact value |
|---|---|
| Blood compiler (Linux x86-64 release asset) | `blood 0.0.19 (#5e13f0cd, store vintage #c0ae8ad1)` |
| Blood compiler (Linux arm64 release asset) | `blood 0.0.19 (#834b4810, store vintage #c0ae8ad1)` |
| Blood compiler (Windows x64) | `blood 0.0.19 (#dee9d7ba, store vintage #c0ae8ad1)` — CI cold-bootstrap artifact from run `51186235186` (the v0.0.19 release lists Linux/macOS archives only) |
| Package source commit | `2d107f137191b2c89b36998034017627a48fbf34` (`v0.0.19` tag) for `sql`, `sql.sqlite`, `bsqlite` |
| Packages locked | `sql 0.1.0`, `sql.sqlite 0.1.0`, `bsqlite 0.1.0` (blake3 hashes in `package.lock`) |
| Linux test environment | Ubuntu 24.04 container, Clang 18.1.3, Docker Desktop 4.103.0 `linux/amd64` |
| Linux arm64 environment | Ubuntu 24.04 under Docker Desktop `linux/arm64` emulation (QEMU); reported CPU features include `asimddp` (dot product) |
| Windows environment | Windows x64, MSVC 14.44.35207 + Windows SDK 10.0.28000, LLVM/Clang 23.1.7 |
| Also inspected | Blood `dev` branch at `84faa75c` (2026-12-23) — **ahead of the release**. Drift was seen: `std.sys.Unix.listen_with_mode` and readable `UnixPeer` fields exist on dev, not in 0.0.19. |

The spikes lived in a throwaway package (`vessel_spike`) with `sql`/`sql.sqlite` dependencies, plus a dependency-free `vessel_lite` package for arm64. Tests were run with `blood test`; binaries built with `blood build <entry> -o …`.

## 3. Evidence ledger — tested, documented, unknown

| Claim | Status | Evidence |
|---|---|---|
| Build/runs on Linux x86-64 | **Tested** | 9/9 spike tests pass (cold wall incl. compile ≈ 30 s). Binary builds (`ok: built vessel_spike.main`), 5.3 MB stripped ELF 64-bit PIE, dynamic glibc/libm, runs. |
| Build/runs on Linux arm64 | **Tested (emulated)** | `blood new` + `blood test` 1/1 (9.1 s incl. compile), build 17.8 s, ARM aarch64 ELF runs; dependency-free spike 5/5 (process, timeout kill, Unix socket, concurrency, JSON) and binary runs. **Not run on real ARM hardware.** |
| x86-64 CPU baseline | **Documented + partially tested** | Requires x86-64-v3 (Haswell/Zen+), glibc 2.27+, Clang 16+ to build. Ran on current host CPU / Ubuntu 24.04; glibc 2.27 floor not tested. |
| ARM64 CPU baseline | **Documented + partially tested** | README: AWS Graviton2 / Raspberry Pi 5 or newer (Armv8.2 + dot product); `BLOOD_CPU=generic` drops dot product. QEMU reported `asimddp`. Hetzner CAX CPU flags must be verified. |
| Windows support | **Tested (experimental)** | `blood new`/`test`/`run` and native exe build pass; spike suite 9/9 (POSIX-only cases self-skip on Windows). Docs call Windows experimental. |
| macOS client | **Documented, not tested** | `macos-arm64` listed "Tested in CI (macOS 15); release binary". No macOS machine was available here. |
| Process control (exact argv, concurrent capture, deadlines, kill descendants, reap) | **Tested** | `std.sys.shell_command`/`Process.run_status` capture + exit code; timeout kills child **and grandchild** (`sleep 10` under `sh` returned `IoKind.TimedOut` in <3 s); `spawn_io(SpawnOptions.piped())` capture/drain/close; `IoChild.pid` > 0. Group kill uses POSIX process groups. |
| Container/daemon workload isolation | **Documented** | `std.sys.Process` is a service (`run_status`, `kill`, `self_path`, `pid`, `exit`); layers `SystemProcess`/`Process.Test` allow substitution in tests. Windows `SpawnOptions.detached` lacks Job Object (abort kills direct child only) — irrelevant to Linux servers. |
| Concurrency | **Tested** | `all`/`race` under `std.tasks.Tasks.Deterministic` pass. `scope`/`fork`/`with_timeout`/`PoolTasks`/`CancelToken`/`Shared`/`Mutex`/`Channel` are documented and covered by upstream tests; not individually exercised here. |
| Local IPC | **Tested** | Unix-domain socket round trip through `std.sys.Unix` + `std.sys.Net`; `Unix.peer()` returns equal peer records on both ends. **0.0.19 has only `listen(path, backlog)`** — no `listen_with_mode`, and peer fields are sealed. Workaround: systemd `UMask=0077` + 0700 socket directory (or post-bind chmod). Windows fails every Unix op `ENOSYS`; Linux/macOS only. |
| Loopback TCP alternative | **Documented** | `std.sys.Net.listen/accept/connect/send/recv` exist with `IpFamily`, `SocketAddr`, `ListenOptions`; no peer credentials. |
| SQLite (`bsqlite`) | **Tested + documented** | Memory and file-backed via `sql`/`sql.sqlite`; typed rows, bound params, transactions, rollback on failure, commit, reopen persistence; `PRAGMA integrity_check` = `ok` after `kill -9` in committed and uncommitted states (see §4). Documented limits: no `WITH RECURSIVE`, RIGHT/FULL/NATURAL joins, `REGEXP`, custom collations, most virtual tables, `ATTACH`/`DETACH`, `VACUUM INTO`, `ANALYZE`, `EXPLAIN QUERY PLAN`; `sql.sqlite.Open` sets WAL + **`synchronous = NORMAL`** + `foreign_keys = ON`; `readers` optional; single writer checkout with `busy_ms`. |
| SQLite maturity signals | **Observed** | `bsqlite` is ~185k lines / 255 files of pure Blood. `blood lint` reported many advisories *inside the fetched `bsqlite` package* (`large_copy_struct`, `while_push_grow`, `silent_try_discard`, `unmarked_copy`). Cross-OS `package.lock` hash mismatch (see §4). |
| JSON | **Tested** | `@derive(std.Json)` encode/decode round trip. `std.json.Cursor` and `pkg/jsonrpc` exist (documented; not exercised). |
| CLI derive | **Documented + upstream tests** | `@derive(cli.Command)` on structs (args/options/flags/positionals) and enums (subcommands), function-entry derive, help tiers, completions, env fallback. Not exercised in our spikes. |
| HTTP client/server + TLS | **Documented — unaudited** | `pkg/http` README: "The Blood TLS and cryptography used by `pkg/http` are early pre-alpha and unaudited. Do not use them in production." `pkg/tls`: TLS 1.3 only, no resumption/OCSP/CRL/client cert. `pkg/jwt` depends on the same crypto. |
| Signals / graceful shutdown | **Documented, not exercised** | `std.sys.Signals` (open/watch/try_recv/wait/close; Linux signalfd). |
| Cloudflare Tunnel, Access, DNS automation | **Documented, not tested** | Per brief's Cloudflare references (replicas serve the same origins; tunnel CNAME must be in the same account/zone; Access token validation at origin via origin parameters; Universal SSL covers first-level names only). No live CF credentials used. |
| 24-hour soak (RSS, FDs, child leaks) | **Unknown** | Not run. Gate item. |

Environment note: the Windows compiler was 0.0.19 from the `dev` CI artifact, while the Linux compilers are the tagged release assets; the language snapshot matches v0.0.19.

## 4. Spike results in detail

Test suite (Linux x86-64, `blood test`): **9/9 passed**, `blood check` ok, `blood lint` runs (advisories noted below).

| Spike | Result |
|---|---|
| `json derive roundtrips a job` | pass |
| `sqlite memory roundtrip through typed sql` | pass |
| `sqlite file persists across reopen and rolls back a failed transaction` | pass (Linux/macOS) |
| `sqlite transaction commits atomically` | pass |
| `process run captures exit code and streams, and a timeout kills the child` | pass; timeout elapsed asserted < 3 s against `sleep 10` (proves group kill) |
| `spawn_io close captures both streams and reaps the child` | pass |
| `all and race run tasks deterministically` | pass |
| `unix socket round-trips bytes and reports peer identity` | pass |
| *(Windows: same file, POSIX tests self-skip)* | 9/9 |

Crash matrix (Linux x86-64, SQLite file with `sql.sqlite.Open`, default options):

1. Process inserts a row, prints `ready-commit`, sleeps → `kill -9` → reopen: `PRAGMA integrity_check` = `ok`, `count(*)` = 1. **Committed write survived process crash.**
2. Process opens `tx_write`, inserts a row inside the transaction, prints `ready-tx`, sleeps → `kill -9` → reopen: `integrity_check` = `ok`, `count(*)` = 1. **Uncommitted transaction rolled back.**
3. Leftover files after crash (before reopen): `*.db`, `*.db-wal`, `*.db-shm` present; reopening recovered cleanly.

Other findings that affect operations:

- **Cross-platform `package.lock`**: a lock generated on Windows was rejected by Linux Blood (`package hash mismatch before parse: bsqlite`, then refusal for missing provenance receipt). `sql` and `sql.sqlite` hashes matched; only `bsqlite` differed (`blake3:cffe146d…` on Windows vs `blake3:4f8d49e1…` on Linux). Re-running `blood pkg lock` + `pkg fetch` on Linux resolved it. **Rule: generate and commit locks on Linux CI, not developer laptops.**
- **Capability approval is real**: `blood pkg add sql` refused without `--caps Clock`; `sql.sqlite` required `--caps Clock,Fs,Stdio` plus an explicit `Grant { via: ["sql.sqlite", "bsqlite"], caps: [Clock, Fs, Stdio] }` in `package.blood`. Dependency capabilities are enforced, not advisory.
- **Lint reaches dependencies**: `blood lint` reported advisories against the fetched `bsqlite` sources under `.blood/pkgs/...`, which adds noise to CI lint gates; decide a lint policy (e.g., silence dependency advisories) early.
- **Snapshot method**: `bsqlite` has no `VACUUM INTO` / `ATTACH`. `Sqlite` exposes `wal_checkpoint`/`pragma_*`; an online snapshot/backup procedure must be designed and tested (e.g., exclusive tx + checkpoint + copy, or copy via a quiesced writer), not assumed.
- **v0.0.19 Unix socket permissions**: without `listen_with_mode`, rely on a 0700 directory and `UMask=0077` on the daemon/rpc processes so the socket is born 0600. Do not rely on dev-only APIs.

## 5. Blood feasibility per component

### 5.1 CLI — Conditional go

What works (tested): one native binary per platform, compile+run on Windows and Linux x86-64/arm64, `std.Json` derive for the wire format, structured exit status via `pub fn main() -> u8`, `std.os.args()`. Documented: `@derive(cli.Command)` covers subcommands, options, flags, positionals, aliases, env fallback, completions and help tiers — enough for `vessel server add|fleet status|plan|apply|deploy|job get|logs|routes list|rollback|backup run`.

Conditions:
- Pin 0.0.19 + commit `2d107f137191…`; do not use `dev`-only std APIs (`listen_with_mode`, changed peer fields).
- Use **JSON on the wire** (stdout) and bounded NDJSON for streams, as proposed; keep human progress on stderr.
- Build release artifacts in Linux CI and regenerate `package.lock` there.
- macOS CLI: verify on a real macOS machine (only documented here). Windows: experimental but worked.
- The brief's example CLI includes `--json` on every command and a versioned protocol; the JSON wire format can be implemented with `std.Json`, and `cli.Command` derive adds a `--json` flag manually if needed.

### 5.2 Daemon (processes, concurrency, IPC) — Conditional go

What works (tested):
- Exact argv via `std.sys.command`/`std.sys.arg` (no shell interpolation); `shell_command` only when you deliberately want a shell.
- Captured stdout/stderr, exit status, `IoKind.TimedOut`, elapsed time; per-command `timeout_ns`; deadline kill reaches the whole process group (grandchild test).
- `spawn_io` full-duplex streaming with linear handles (`read_stdout_within`, `wait_within`, `close`, `abort`, `detach`), compile-time enforced consumption — no leaked descriptors on normal paths.
- Scoped concurrency (`scope`/`fork`/`all`/`race`/`with_timeout`, `CancelToken`) and `PoolTasks` (documented; deterministic variants tested).
- Unix-domain sockets on Linux with `connect`/`accept`/`pair`/`peer`; bound by permissions on a 0700 dir + `UMask=0077` (workaround for 0.0.19).
- Signals service exists for SIGTERM/SIGINT handling (documented; not exercised).

Conditions / design rules:
- Run the daemon as a dedicated system user under systemd (`UMask=0077`, `Restart=on-failure`), socket in a 0700 directory, `peer()` uid check for local clients; add an explicit message-size cap, frame validation, and timeout per connection (test these: malformed frames, oversized frames, wrong uid).
- Keep Docker Compose behind a narrow executor: fixed subcommands/argv (`docker compose ...`), no agent input in shell strings, bounded output, deadlines/process-group kill, disk-space precheck before pull/build.
- Do not give agents Docker group membership; the daemon/executor owns Docker access.
- Replace the "only root grants Host" rule knowledge: in 0.0.19 only a `main`/test root can `provide { std.sys.Host }`; helpers declare `needs`. Structure the binary with one `main` that dispatches modes (cli/rpc/daemon/edge), or build separate entries with `main` at a lowercase namespace (`<ns>.main`). Our first helper-based attempt was refused (`service_wiring`), which is good evidence the capability checks work.
- 24-hour soak with repeated deploys and log streaming is an open gate.
- `std.sys.Unix` is unavailable on Windows; fine for Linux servers. If a Windows daemon is ever desired, use loopback TCP with a token (weaker peer identity).

### 5.3 Persistence (`sql` + `sql.sqlite`/`bsqlite`) — Conditional go

What works (tested): typed `sql.Row` decoding, bound parameters (`?`/`sql"..."`), `exec_script`, transactions with commit-on-return/rollback-on-failure (`tx_write`), reopen persistence across process lifetimes, WAL recovery, `kill -9` matrix above.

Conditions:
- **Control-DB durability**: `sql.sqlite.Open` sets `PRAGMA synchronous = NORMAL`, which the bsqlite README says "can lose recent commits on power failure". For the daemon's authoritative job/generation store, use `PRAGMA synchronous = FULL` (or `EXTRA`) via `sql.sqlite.Sqlite.pragma_exec` before use, or open through bsqlite's writer with full flush; then re-test the crash matrix including acknowledged-job survives kill and restart. (Power-loss testing cannot be fully simulated; document the tradeoff.)
- Treat `sql` (`sql.Db`) as the seam: `sql.pg` and `sql.Recorder` exist and a future upstream-SQLite FFI layer can implement the same service; keep queries inside the small SQL subset bsqlite supports (avoid CTEs `WITH RECURSIVE`, `ANALYZE`, `VACUUM INTO`, `ATTACH`, RIGHT/FULL joins, `EXPLAIN QUERY PLAN`).
- Pin and verify `package.lock` on Linux; hash of `bsqlite` differs by platform.
- Validate interop with the upstream `sqlite3` CLI (open DB, WAL checkpoint, integrity), and design the online snapshot/backup path (no `VACUUM INTO` in bsqlite). Consider `trusted: true` only for caller-vouched files, never for untrusted input.
- Do not share a SQLite file between machines; each daemon owns its local control DB (matches the brief).
- Use `std.SecureMap` for untrusted map keys in Blood generally; for SQL queries, bind parameters (never interpolate).
- Budget for maturity: 185k lines of pre-alpha pure-Blood SQLite, lint advisories, and the ownership-checker gaps.

### 5.4 Edge automation (Cloudflare DNS/Access/Tunnel) — No-go for in-Blood TLS; conditional go for an external adapter

- `pkg/tls` / `pkg/http` TLS / `pkg/jwt` are unaudited and explicitly "not for production" (their own README and SECURITY.md). **Do not** call the Cloudflare API over HTTPS with `pkg/http` + `pkg/tls` or verify Access JWTs with `pkg/jwt` in production.
- **Conditional go**: implement the edge reconciler with a fixed-purpose `curl` adapter invoked through `std.sys.Process` with a fixed argv (no shell): URL/host allowlist (`api.cloudflare.com`), token from a protected file/env-file (not argv), bounded capture, `--fail-with-body`, explicit timeouts (`--max-time`), TLS verification on (curl default), response size cap. Our process spike proves the execution/capture/deadline half; the curl/TLS half was not exercised (no CF credentials).
- Alternative: wait for an audited native TLS library / Blood TLS audit; neither exists today.
- Origin JWT validation (`Cf-Access-Jwt-Assertion`): the same crypto problem applies. For MVP, rely on Cloudflare Access at the edge plus loopback-only origin reachability (no public ports, no default backend, reject unknown hosts at the proxy). If origin-level token validation is required, delegate to a vetted external helper or Traefik middleware; do not hand-roll JWT in Blood today. This is an unresolved decision.
- Tunnel + management-plane work is external: `cloudflared` connector, OpenSSH, Access service tokens. The Blood edge mode only plans, diffs, applies and verifies via `curl` and the local inventory. Single serialized writer per zone/tunnel (CI concurrency group or operator lock), compare live before change, reject stale plans; never overwrite unmanaged routes.
- Cloudflare facts from the brief that shape the design and remain **documented** (not tested): tunnel replicas serve the same origins (not placement); DNS record and tunnel must live in the same Cloudflare account/zone; remote-managed tunnel config vs local config; Access before DNS; Universal SSL covers first-level names only (use `pr-42-agents.example` style names rather than `pr-42.agents.example`).

## 6. Smallest architecture that meets the fixed constraints

Start here; everything else is optional:

```
Operator/agent/CI ──ssh via `cloudflared access ssh`──> CF Access ──> per-host management tunnel
   ──> loopback sshd (forced command: vessel rpc --principal X) ──> vessel rpc ──unix socket(0600, peer uid)──> vessel daemon

Internet ──> Cloudflare DNS/Access ──> per-host app tunnel (`cloudflared`) ──> 127.0.0.1 loopback route ──> workloads (compose)
```

- **One native Blood binary, multiple modes**: `vessel` (CLI), `vessel rpc` (forced-command endpoint), `vessel daemon` (systemd), `vessel edge` (operator/CI reconciler). One package, one `main` that dispatches, or separate entries with lowercase-namespace `main` (root-only Host wiring in 0.0.19).
- **Per-host autonomous daemon**, local SQLite + immutable release dirs + generated Compose files. Offline host = unknown, partial fleet results with bounded concurrent queries. Shared inventory (aliases, destinations, zone ownership, placements) in private Git; no secrets.
- **Per-host management tunnel** (SSH ingress) and **per-destination application tunnel** (only on hosts with exposed apps). Keep them separate as proposed so app route churn cannot break management ingress; measure the second connector's cost on the small host (unknown; gate).
- **Drop Traefik for MVP** — see comparison below. **Drop central controller** (already optional), dashboard, Kubernetes, Redis job broker, preview wildcards, and WARP initial.
- **SOCKS/age per host** (external binaries), **Restic** off-host with tested restore, monitoring stays external (optional Prometheus endpoint later).
- **Removal checklist**: no public SSH/Docker API/management HTTP/app ports; no published host ports except loopback-only; no default backend; no wildcard DNS/Access until exact-host tests pass; no `VACUUM INTO`; no custom crypto in Blood; no shell interpolation of agent input; no shared SQLite files across hosts; no Docker socket in apps or Traefik.

### 6.1 Per-host daemons vs central controller

| | Per-host daemon (recommended) | Central controller |
|---|---|---|
| Availability | Independent; server keeps serving/processing accepted jobs if laptop/controller/other server offline | Controller outage blocks coordination; needs HA story |
| State | Local SQLite per host, bounded; no cross-host consistency | Distributed state, leader/lease, network partitions |
| Security | Each host only holds its own credentials; minimal blast radius | Central credentials for all hosts; high-value target |
| Fleet rollouts | Fan-out from CLI/CI; update canary then continue (stateless apps); per-host results | Easier orchestration, but new moving part |
| Fit with constraints | Meets multi-server + independent operation from v1 | Violates "no always-on central controller" unless optional |

**Verdict**: per-host daemons only for MVP; a protected CI coordinator can sequence fleet rollouts by calling the same RPC. Add a small controller only when demonstrated coordination needs justify it.

### 6.2 Direct cloudflared-to-loopback vs Traefik

| | Direct `cloudflared` → loopback apps (recommended MVP) | Traefik |
|---|---|---|
| Components | One fewer container; cloudflared ingress rule per hostname → `http://127.0.0.1:<port>`; apps publish loopback-only ports | Traefik container + file provider + ingress networks or loopback backend ports |
| Routing features | Exact hostnames (and path, per cloudflared docs); multiple hostnames→same service via multiple rules | Host/path/alias rules, retries, load balancing, health checks, stable backend by container name across re-creation |
| Zero-downtime switch | Needs port switch in ingress config (remote-managed = CF API latency/eventual consistency) or a local config reload; start with Compose recreate | Atomic local config file swap; blue-green with two loopback ports; no CF call per rollout |
| Networking | Apps bind `127.0.0.1:<port>`; verify sibling containers/other hosts cannot reach it (gate) | Per-app ingress networks; Traefik must join each app network (daemon must manage Traefik's compose networks without Docker socket — friction) |
| Failure surface | Fewer moving parts; cloudflared handles TLS to CF and tunnel HA | Additional proxy and its config watcher |

**Verdict**: **direct** for MVP. Traefik earns its place only when blue-green/zero-downtime switching, host alias/path routing, or load-balanced replicas are required — or if you choose ingress-network isolation over loopback ports. Keep generated Compose files usable so an operator can swap this later. Add as a Phase 1/2 decision with the measured tests in §8.

### 6.3 Native `bsqlite` vs upstream SQLite binding

| | `bsqlite` + `sql.sqlite` (recommended) | Upstream SQLite via C binding |
|---|---|---|
| Integration | Pure Blood, no FFI/caps, real SQLite 3 format, WAL + rollback journals; `sql` seam already in place | Needs `ffi`/C ABI permissions and an audited native library; no maintained Blood binding in the repo |
| Behavior | Tested kill-9 recovery; single writer; WAL; documented SQL subset; `synchronous=NORMAL` default in `sql.sqlite.Open`; no `VACUUM INTO` | Full SQLite feature set incl. CTEs/ANALYZE/VACUUM INTO; battle-tested |
| Risk | Pre-alpha pure-Blood implementation (185k lines, lint advisories); platform-dependent package hash for the package itself; unsupported SQL forms | FFI surface trusted native code; more capability surface; Windows ABI proofs stale |
| Recommendation | **Conditional go**: use behind `sql.Db`, control DB with `synchronous=FULL`, pin + crash matrix + sqlite3 CLI interop + snapshot test. Keep upstream binding as contingency; changing layer should not rewrite callers. | Defer unless `bsqlite` fails an acceptance test or a required SQL feature is missing. |

## 7. Trust boundaries

```mermaid
flowchart TD
    subgraph Clients["Trusted identities, fallible clients (outside host trust boundary)"]
        H[Human operator<br/>SSO via Access]
        A[Deployment agent<br/>service token, own SSH identity]
        CI[CI release workflow<br/>protected environment]
        EO[Edge operator / CI<br/>zone &amp; tunnel writer]
    end

    subgraph CF["Cloudflare edge (TLS terminates here)"]
        ACC_M[Access app: ssh-&lt;host&gt;.example.net<br/>SSO + service tokens]
        ACC_A[Access app: app hostnames<br/>allow/deny policies]
        DNS[DNS records → cfargotunnel.com]
        TUN[Per-host tunnels]
    end

    subgraph HOST["Per-host boundary (Linux, dedicated vessel user, systemd)"]
        MG[cloudflared management connector]
        sshd["sshd on loopback<br/>forced command: vessel rpc --principal X<br/>no shell/PTY/forwarding"]
        RPC[vessel rpc<br/>bounded JSON frames]
        DMN[vessel daemon<br/>authorization, queue, reconcile, audit]
        DB[(SQLite control DB<br/>0700 dir, synchronous=FULL)]
        REL[Releases + generated Compose]
        EXEC[Executor<br/>fixed argv, no shell]
        NET["Loopback-only app ports / ingress"]
        APPS[Workload containers<br/>internal project nets]
        SEC[SOPS/age host-scoped keys]
        LOG[Redacted audit + off-host copy]
    end

    subgraph EXT["External systems"]
        CFAPI[Cloudflare API]
        GHCR[GHCR]
        BK[Restic off-host storage]
    end

    H --> ACC_M
    A --> ACC_M
    CI --> ACC_M
    ACC_M --> MG --> sshd --> RPC -->|unix socket 0600, peer uid=gid<br/>server-side principal check| DMN
    DMN --> DB
    DMN --> REL
    DMN --> EXEC --> APPS
    DMN --> SEC
    DMN --> LOG
    DMN --> GHCR
    Internet[Internet clients] --> DNS --> ACC_A --> TUN --> NET --> APPS
    EO -->|"curl adapter, fixed argv<br/>token from protected file"| CFAPI
    DMN --> BK
```

Boundary rules that must hold:
- Authority is bound to the SSH credential → server-side principal → capability table. Caller-supplied roles/payload fields never grant authority; tool output (logs, image metadata, app responses) is untrusted data.
- sshd forced command, `PermitTTY no`, `AllowTcpForwarding no`, `X11Forwarding no`, `PermitTunnel no`; sshd binds loopback only; cloudflared is the only path in.
- Unix socket in a 0700 dir; socket mode 0600 via daemon/rpc `UMask=0077`; daemon verifies peer uid/gid (`std.sys.Unix.peer`); message size/time caps.
- Docker control stays inside the daemon's narrow executor; agents never have Docker access; workloads get no Docker socket, no host namespaces/devices/privileged; project-private networks; loopback-only ingress ports.
- Secrets: age keys per host/environment, 0600; SOPS decrypted at deploy time, mounted as files; never in argv, plans, logs, release history or JSON; redact.
- Edge credentials (CF API token) live only with the edge operator/CI, never on hosts or agents; one serialized writer per zone/tunnel; compare live state; reject stale plans; never blindly overwrite unmanaged routes/whole shared ingress lists.
- Audit: actor, decision, release, outcome copied off-host; approvals bind plan hash + server + generation + expiry.

## 8. Top five failure modes and recovery

| # | Failure | Prevention / detection | Recovery |
|---|---|---|---|
| 1 | **Compromised agent credentials** (service token + SSH key stolen) | Distinct SSH identity + Access service token per principal; forced command; server-side role table; deployment agents limited to non-prod projects initially; production requires CI/human approval bound to exact plan hash; unix peer uid; audit every RPC; least-privilege host keys; rotate tokens; alert on anomalous plans/deploys | Revoke the Access service token + SSH key; rotate; kill queued jobs for that principal; inspect audit events and releases; roll back unauthorized releases; review host key/token scope. Agent cannot impersonate admin because role comes from the server's identity map, not the request. |
| 2 | **Stale deployment / duplicate activation** (retry, reconnect, crash after traffic switch, two operators) | `expected_generation` CAS; idempotency key bound to payload; reject reuse with different inputs; queued = committed; per-placement serialized writer; label containers with placement/release IDs; persist intent before side effects; reject stale plans; single designated owner for scheduled jobs | On restart, inspect Docker, local routes and checkpoints before retrying; never start a second candidate blindly; idempotent replay returns the same job; roll back via release history; if traffic switched but not recorded, verify active candidate by labels and probe before re-deciding. |
| 3 | **Wrong-host routing** (route points at another server/zone or stale target) | Route registry with owner/zone/exact hostname + destination; reject duplicate ownership and conflicting paths; compare live DNS/Access/tunnel state before change; exact hosts only initially, no wildcards; apply DNS last; per-destination tunnel (replicas ≠ placement); reject unknown Host at proxy with terminal 404, no default backend; probe from outside after apply | Close the new route, restore only owned changes; re-run route verification (Host header preserved, expected app identity); bisect via audit history; if an alias pointed at the wrong service, remove the alias DNS record and fix the route plan; never overwrite unmanaged records. |
| 4 | **Exposed protected domain** (public alias to a protected service, Access app missing/misordered, DNS created before Access, origin reachable directly) | Exposure policy per route; provision Access before DNS, verify audience/issuer and policy precedence; block public aliases to protected services; never downgrade on failure; origin binds loopback only + no public ports; no default backend; periodic drift check (live DNS/Access/tunnel vs desired), alert on mismatch; §6 tests from a second machine and sibling container | Disable routing first, keep/restore Access protection, then remove only owned DNS; rotate credentials if exposure suspected; add automated probe to post-apply and scheduled drift checks; review audit who changed policy; keep fail-closed behavior if CF API fails mid-provisioning. |
| 5 | **Interrupted stateful changes** (kill/crash mid-deploy, DB write, DNS update, move host) | Persist intent before side effects; SQLite tx + WAL; control DB `synchronous=FULL`; single writer; bounded timeouts/cancellation; checkpoints; DNS/tunnel apply stepwise with conditional writes and compensation; databases pinned to a host; never two DB versions on one writable volume; backward-compatible migrations/restore plan before move; crash matrix tests (verified kill-9: committed survives, uncommitted rolls back, integrity ok) | Reconcile on startup from actual Docker state, checkpoints and routes; replay idempotent request; if DNS partly applied, compare live vs desired and complete or revert owned records; if a data change can't be rolled back, stop traffic, restore from verified backup/restore procedure, notify; keep previous release containers/images until acceptance. |

## 9. Prioritized prototype backlog and acceptance tests

**Gate 0 — Feasibility (no production credentials; two disposable Linux targets, one sample app)**

| ID | Item | Measurable acceptance |
|---|---|---|
| F0 | Pin toolchain | Compiler 0.0.19 + commit recorded in repo; `package.lock` generated on Linux CI; `blood --version` matches on linux-x64 and linux-arm64; `BLOOD_CPU=generic` artifact runs on an older CPU profile; CLI version reports protocol version. |
| F1 | Single binary modes | `vessel`/`vessel rpc`/`vessel daemon`/`vessel edge` build from one package; daemon starts under systemd; no shell used in deploy path. |
| F2 | Process executor | Fixed argv only; concurrent stdout/stderr capture; noise child (>10 MiB) capped; deadline kills child **and grandchildren** (elapsed < 3 s for `sleep 30`); no orphan process/container after abort; failed readiness leaves redacted diagnostics and restores previous release. |
| F3 | IPC + identity | Unix socket 0600 in 0700 dir (`UMask=0077`); peer uid mismatch rejected; malformed/oversized frames rejected; disconnect mid-stream recovers; an agent cannot claim admin role via payload; agent SSH key forced command only; PTY/forwarding refused. |
| F4 | Durable jobs + crash matrix | Ack after commit; `kill -9` at every checkpoint (queued/running/traffic-switched/recorded); reopen integrity ok; same idempotency key + same payload returns same job, different payload rejected; no duplicate activation; `synchronous=FULL` on control DB; whole matrix automated. |
| F5 | SQLite interop + snapshot | DB opens in `sqlite3` CLI; WAL checkpoint ok; online snapshot/restore verified on a clean host; migration from v1→v2 rollback tested; docs state snapshot method. |
| F6 | Routing & Access (two hosts, two zones) | Public host reaches app; `access` host rejects anonymous and accepts service token; direct origin port closed from second machine and sibling container; unknown Host 404; protected→public alias rejected; cert-coverage check refuses uncovered deep names; failed provisioning restores owned records only. |
| F7 | Failure isolation | Disconnect one host: other host routes serve; fleet status returns partial result with host = unknown (not empty); revoke connector: tunnel health alert; interrupt DNS update: no partial wrong route; queued job on offline host resumes; laptop/CI offline: server keeps serving accepted jobs. |
| F8 | 24 h soak | Repeated deploys (≥100) + log streaming; record RSS, CPU, FDs, child count, job lag; no monotonic growth/leaks; daemon restart leaves healthy workloads running; alerts fire independently of daemon. |

**P1 — Usable MVP**: fleet inventory, explicit placement, agent roles/identities, internal services, exact public and Access routes, CI deployment via GHCR digest (multiarch), logs, history, rollback, documented manual escape path (Compose + proxy config + secrets). Acceptance: run the whole Vessel workflow broken down to `docker compose` + cloudflared manually by an operator from docs only.

**P2 — Operations**: automated provider reconciliation, multi-zone aliases, backup schedules + verified restores, alerts/dashboards independent of daemon, staged fleet rollout (canary first, per-host results), drift detection.

**P3 — Optional**: preview domains (hyphenated first-level names), local builds, automated failover (Cloudflare Load Balancing + shared state), more providers, read-only dashboard, central controller only if proven necessary.

## 10. Provider plan prerequisites and unresolved decisions

Prerequisites:
- **Cloudflare**: zone/account ownership map; API token scopes (Zone DNS edit, Access apps/policies/service tokens, Tunnel create/list/config, Zone/Account read); Access apps + policies per hostname; service tokens for CLI/CI (rotation and expiry); separate accounts for multiple zones or account-specific connectors; tunnel hostnames in the same account as DNS; Universal SSL coverage check (first-level only); pin cloudflared version; SSH via `cloudflared access ssh` and Access SSH app; consider WARP private routes only after service-token flow is validated noninteractively.
- **Hetzner (ARM64)**: verify CPU flags include `asimddp` (Graviton2-class); Ubuntu 24.04+ (glibc ≥ 2.27); no inbound firewall except none needed; systemd; Docker + Compose plugin; cloudflared; console/ISO rescue documented; Clang only needed for optional on-host builds.
- **Home server (x86-64)**: verify x86-64-v3/AVX2 (Haswell/Zen+ or newer); Ubuntu; outbound NAT; DHCP reservation; clock sync.
- **GitHub**: protected environment for production deploy; GHCR multiarch images; approvals bound to digest; workflow uses the same restricted RPC; CI concurrency group for edge writes.
- **Secrets/backup**: age keys per host/environment; SOPS/age and Restic binaries pinned; off-host encrypted backup target; verified restore.

Unresolved decisions (owner + gate):
1. Direct cloudflared → loopback vs Traefik (decide after F6 blue-green/alias tests).
2. If Traefik: per-app ingress networks with daemon-managed network attachment vs loopback backend ports.
3. Origin validation of Access tokens: accept edge+loopback trust, add Traefik/external verifier, or wait for audited crypto.
4. Control-DB sync level vs latency (`FULL` recommended) and snapshot procedure.
5. Management tunnel topology: one per host (default) vs shared; measure connector overhead.
6. WARP private routes vs pure `cloudflared access ssh` for long sessions.
7. Scope of `curl` adapter and its secret placement; whether an audited native TLS library is linked instead.
8. Single-writer mechanism for edge: CI concurrency group vs operator lock; ownership marking of DNS records.
9. Central controller only if fleet rollout proves unmanageable via CI coordinator.
10. macOS CLI verification and Windows/macOS dev onboarding; glibc 2.27 floor verification.
11. Preview hostname naming/cert strategy.
12. Docker rootless feasibility for the executor.

Required non-Blood code (kept minimal; each has an existing external tool):
- `cloudflared` (tunnels, `access ssh` client) — external by constraint.
- OpenSSH client/server — external; forces command/no shell/PTY; identity source.
- Docker Engine + Compose plugin — external workload engine; daemon invokes fixed argv.
- `curl` — used by the edge adapter only because Blood TLS is unaudited; audited TLS + existing HTTP stack; could be removed if Blood TLS is audited or an audited native library is linked.
- `sops` + `age` — secret handling; avoids custom crypto in Blood.
- `restic` — encrypted off-host backups; external.
- `systemd` — supervision; unavoidable.
- Traefik — optional reverse proxy; existing external tool (not needed for MVP).
- Small bootstrap installer (shell/PowerShell) — unavoidable to install the first binary/connector/systemd unit before a daemon exists; keep it signed/verified, minimal, and non-authoritative (all state/enrollment afterwards via the CLI). No custom non-Blood application logic (no Go/TS control plane).

## 11. Migration from Coolify (brief)

Inventory Coolify-owned labels (`coolify.*`), networks, volumes, secrets, published ports and tunnel routes; build the Vessel inventory without mutating anything. Pilot one isolated staging hostname with a separate Compose project; compare health/logs; rehearse reversal. Transfer route ownership once (create Vessel-owned route, verify, then remove Coolify's route; never both reconciling the same route or writing the same volume). Keep the previous deployment available until acceptance; do not copy Coolify's database. Vessel's generated Compose files and documented escape path are the rollback contract.

## 12. Challenges and corrections to the brief

1. **Topology**: keep the detailed topology in the brief (distinct management hostname/tunnel per host, separate application tunnel per destination, restricted SSH command → `vessel rpc`), not the simplified two-tunnel drawing. The separation is what lets app route churn never touch management ingress.
2. **"Prefer remotely managed tunnel configuration"** vs local atomic switches: use remote-managed (API) for the **tunnel hostname mappings** owned by the edge operator, but keep per-release proxy routing local (Traefik file swap or direct loopback port mapping). Remote config is eventually consistent and should not sit on the critical path of a rollout. Decide explicitly.
3. **Traefik + ingress networks**: joining newly created per-app networks without giving Traefik the Docker socket requires recreating/attaching Traefik; loopback backend ports avoid that friction. Treat this as a gating decision, not a detail.
4. **`sql.sqlite.Open` defaults**: `synchronous = NORMAL` undermines "a queued response means the job was committed" on power loss. Set `FULL`/`EXTRA` for the control DB and test.
5. **0.0.19 vs dev drift**: our spike used documented dev APIs that 0.0.19 does not have (`Unix.listen_with_mode`) and failed until corrected. Pin the compiler and test against the pinned release, not docs on `dev`.
6. **`package.lock` portability**: a lock generated on Windows fails on Linux for `bsqlite`. Generate locks in Linux CI; document it.
7. **No `VACUUM INTO` in bsqlite**: the backup/snapshot story needs an explicit implementation choice and test; do not assume SQLite's usual tools work.
8. **Web/TLS statements**: `pkg/http` server is fine for loopback/plain HTTP in tests, but do not expose it directly; all TLS terminates at Cloudflare or an audited front. JWT verification at origin has the same crypto caveat.
9. **"Single CLI"**: fine; use JSON wire format and stable exit codes. The `--json` examples match `std.Json`; `cli.Command` derive can generate the parser, and the project manifest is best kept as JSON first (YAML support exists via `pkg/yaml`, but not needed for v1).
10. **Small correction to the user-facing sketch**: the mermaid diagram pasted in chat omits `vessel rpc` and restricted SSH command and shows Management Tunnel A/B directly to the daemon; the brief's own topology (SSH + forced command) is the authoritative one — implement that.

## 13. References

- Blood repository, requirements, README and maturity warnings — <https://github.com/anomalyco/blood> (v0.0.19 commit `2d107f137191b2c89b36998034017627a48fbf34`; `dev` inspected at `84faa75c`)
- Blood `SECURITY.md` (ownership-checker gaps, cipher/TLS unaudited, production TLS guidance), `pkg/http` and `pkg/tls` READMEs, `pkg/bsqlite` and `pkg/sql` READMEs, `docs/targets.md`, `skills/blood/SKILL.md` and references (language, errors, traps), `blood guide concurrency|effects|packages`
- Cloudflare: Tunnel availability/replicas, Tunnel DNS and account boundaries, SSH via cloudflared, Access for self-hosted apps, Tunnel origin parameters and Access token validation, Universal SSL limitations (per the brief's links; not re-verified live)
- Coolify server model; Docker Compose trust model (per the brief's links)
