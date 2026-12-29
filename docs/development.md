# Development guide

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

This guide is for changing the Vessel MVP: toolchain setup, commands, the cross-platform lock caveat, lint policy, the testing strategy, and how to extend commands/ops/providers safely.

## Toolchain

- **Blood 0.0.23** (pin; the syntax snapshot this code targets). Linux/macOS: `sh install.sh --version 0.0.23` from the upstream repository; Windows: `blood-0.0.23-windows-x86_64.zip` is published on the release page (Windows support remains experimental) and installs via the upstream `install.ps1 -Version 0.0.23`. The syntax/idioms are documented by `blood guide` / `blood guide std` / `blood show --docs <symbol>`.
- **Clang 16+** (`$BLOOD_CC` overrides which compiler Blood uses) and `lld-link` on Windows; on Linux `clang` + `lld` packages are sufficient. Blood's Windows doctor also expects MSVC Build Tools + Windows SDK (linker libraries).
- **Docker + Compose v2** and **curl** for live deploy/rollback checks.
- The project is a single Blood package (`package.blood`, entry `vessel.main`) with dependencies on the Blood packages `http` (for `vessel ui`), `sql` and `sql.sqlite` (which pulls in pure-Blood `bsqlite`).

## Repository layout

| Path | Purpose |
|---|---|
| `main.blood` | Process entry; opens the DB for non-`rpc` commands and dispatches `vessel.cli` |
| `cli.blood` | Argument parser, JSON envelopes, one handler per command, `dispatch`/`run`/`run_rpc` |
| `daemon.blood` | Unix-socket daemon loop, timeout-bounded frame reads, peer-uid identity, provider selection, `vessel rpc` stdio bridge |
| `heap.blood` | one memory pool for all threads of a service (glibc's `mallopt`, the only C function that Vessel calls) |
| `rpc.blood` | Request/response envelope, role-checked (before payload decode) op dispatch |
| `panel.blood`, `panel_auth.blood`, `panel_store.blood`, `panel_ssh.blood`, `panel_assets.blood` | `vessel panel`: requests, sign-in, its database, servers over SSH, and the page as raw strings |
| `lifecycle.blood` | stop, start and remove an app or database |
| `runtime.blood` | live state, output and restart of a workload |
| `mcp.blood` | `vessel mcp`: tool list, both protocol generations, argument checks; `answer` is pure and takes the daemon as a function |
| `ui.blood`, `ui_assets.blood` | `vessel ui`: read-only page as a client of the daemon socket; its HTML, CSS and JS as raw strings |
| `deploy.blood` | Deploy/rollback pipeline, readiness helper, idempotency, compensation, secret-value output redaction |
| `plan.blood` | Plan creation (provider metadata) and apply (ordered route provisioning, compensation) |
| `edge.blood` | Edge provider ops/outcome, deterministic memory provider, Cloudflare fixed-argv `curl` provider |
| `settings.blood` | Variables and secrets: `.env` parser, `age` encryption, what a release gets |
| `build.blood`, `build_store.blood`, `github.blood` | [Builds](builds.md), their tables, and the connection to GitHub |
| `preview.blood`, `preview_store.blood` | [Previews](previews.md) of pull requests and their table |
| `db.blood`, `backup.blood`, `backup_store.blood` | [Databases](databases.md), their backups and restores, and the tables for them |
| `secrets.blood` | SOPS/age decrypt hook (`vessel secrets sync`, fixed-argv `sops --decrypt --output`) |
| `apps.blood` | Ready-made apps: pinned images and settings, turned into a manifest and steps |
| `compose.blood` | Deterministic Compose renderer and config hash |
| `exec.blood` | `RunSpec`/`RunResult` and fixed-argv builders (`compose_pull`, `compose_up`, `probe`, `ssh_status`) |
| `fleet.blood` | Inventory IO/editing and fleet status via a transport callback |
| `store.blood` | SQLite schema, schema versioning, `synchronous=FULL` pragma, typed CRUD over `sql`/`sql.sqlite` |
| `model.blood` | Manifest/inventory/plan types, validation rules, FNV-1a hashing |
| `policy.blood` | Role capability matrix and environment restrictions |
| `errors.blood` | `VError` taxonomy and `ErrorInfo` mapping |
| `*_tests.blood` | Test suites (see below) |
| `blood-lint.json` | Accepted lint rules for this project (see [Lint policy](#lint-policy)) |
| `package.blood` / `package.lock` | Manifest and locked dependency tree |
| `Dockerfile`, `.dockerignore` | Multi-stage container image (pinned Blood + build, minimal runtime) |
| `.github/workflows/ci.yml`, `release.yml` | CI and tagged-release automation |
| `Makefile` | Optional convenience targets for Linux/macOS |
| `scripts/e2e-linux.sh`, `scripts/e2e-sshd.sh` | Linux integration checks: daemon socket/RPC/audit/secrets sync; sshd forced-command identity path (run as root) |
| `scripts/e2e-apps.sh` | Deploys the [ready-made apps](apps.md) with real Docker and checks each one (run as root; name apps to run only those) |
| `scripts/e2e-setup.py` | `vessel setup` with real systemd and Docker, then a deploy from the panel; as root, on a machine without Vessel |
| `scripts/e2e-remote.py` | adding a server with its password: a panel, a real sshd, sudo, systemd and Docker; as root, on a machine without Vessel |
| `scripts/e2e-update.sh` | `vessel update` with real systemd services; as root, on a machine without Vessel |
| `scripts/e2e-relay.py`, `scripts/e2e-gapless.sh` | The proxy with unusual clients and apps (needs only python3); deploys without a gap under constant traffic (needs Docker) |
| `scripts/e2e-panel.py` | The panel with two servers, one of them behind a real sshd (needs Docker, `age`, `curl` and OpenSSH; no root) |
| `scripts/e2e-settings.sh` | Variables and secrets with real containers and the real `age` (needs Docker and `age`) |
| `scripts/e2e-monitor.py` | [Use and alerts](monitoring.md) with real Docker and a stand-in for the chat service, and the daemon's own memory (needs `age` and `curl`; about 100 seconds) |
| `scripts/e2e-cloudflare.py` | The [connection to Cloudflare](domains.md) against a stand-in for its API, with the real `cloudflared` (needs Docker, `age` and `curl`) |
| `scripts/e2e-builds.py app\|dockerfile\|interrupted\|railpack\|preview` | `app`: a GitHub App against a stand-in (needs `age` and `openssl`). The others build `scripts/fixtures/build` from GitHub (also need Docker with Buildx, and `REPO`, `BRANCH`, `COMMIT`, `GITHUB_TOKEN`) |
| `scripts/e2e-databases.py KIND [restores\|crashes]` | One kind of database (`sqlite`, `postgres`, `mysql`, `mongodb`, `valkey`) with real containers, Restic and an S3 server (needs Docker and `age`). Without a part it runs both |
| `docs/` | Documentation set; start at [docs/index.md](index.md) |
| `README.md` | Landing page and quick start |
| `Vessel-Architecture.md`, `Vessel-Design-Review.md` | Background proposal and evaluation |

Each Blood file starts with a one-line module comment; public entry points have `///` docs where behavior needs explanation (`wait_ready`, `detail`, etc.). `blood map --docs` and `blood show --docs <symbol>` are the fastest way to inspect definitions and docs from source.

## Commands

```sh
blood pkg lock && blood pkg fetch   # Linux: regenerate lock for this platform (see caveat below)
blood check                         # typecheck & ownership
blood lint                          # lint gate (blood-lint.json allows accepted rules)
blood test                          # 193 tests; inner loop: blood test -k 'name'
blood build vessel.main -o dist/vessel
```

Windows PowerShell (the repository's checked-in `package.lock` is Windows-generated, so use it as-is):

```powershell
blood pkg fetch
blood check; blood test; blood lint
blood build vessel.main -o dist\vessel.exe
```

`Makefile` wraps the Linux/macOS flow: `make lock check lint test build` or `make verify`.

### Cross-platform `package.lock` caveat

Blood's pre-alpha package locks are sensitive to platform and compiler release (`package hash mismatch before parse: bsqlite` / "missing or invalid package provenance receipt"). A lock generated on one OS or Blood version can be refused on another. Therefore:

- The repository's `package.lock` is generated on Windows with Blood 0.0.23 (so `blood test` works there directly).
- On Linux (including the Dockerfile build and CI workflows), run `blood pkg lock && blood pkg fetch` first. The Dockerfile and workflows do exactly this.
- Do not copy a lock between platforms; equivalent dependencies must be re-locked per platform/toolchain. Check `git diff package.lock` after relocking if hashes differ.
- If `blood lint --fix` edits files of a fetched dependency, the package mount no longer matches its receipt; remove the directory the error names (make files writable first) and run `blood pkg fetch` again.

Details in [Troubleshooting](troubleshooting.md#toolchain-and-packages).

## Lint policy

`blood-lint.json` allows rules that are accepted for the MVP:

- `needless_clone`, `clone_in_loop`, `silent_catch` — style/advice findings and deliberate catch-all fallbacks in CLI/fleet helpers.
- `swappable_str_params` — store/query helpers take positional string tuples (structured newtypes are a future refactor).
- `unwired_export` — a few store/edge helpers are exercised by tests as public API surface.
- `large_copy_struct`, `while_push_grow`, `unmarked_copy`, `silent_try_discard` — advisories reported by the fetched `bsqlite` package itself (third-party source we do not modify).

`blood lint` reports no findings in project files. It also prints a few advice lines about the fetched `http` and `tls` packages; it still exits 0, and we do not mute those rules because they are useful for our own code. To lint only project files during review: `blood lint main.blood cli.blood ...` (the root README lists the file set or use your shell glob on Linux). When you add code, prefer fixing new findings over extending the allow list; update the rationale here if you add an allowed rule.

## Testing strategy

Run `blood test` (45 tests, all passing on Windows x64 and Linux x86-64; Linux-only socket/sshd tests return early on Windows):

| Suite | Coverage |
|---|---|
| `apps_tests.blood` (5) | every ready-made app gives a valid, pinned manifest; ports, secrets, steps, bad requests |
| `core_tests.blood` (6) | hostname/slug/arch checks, FNV-1a/hash helpers, JSON decode behavior, manifest validation (zones, mixed exposure, duplicate host/port, wrong arch), role matrix |
| `compose_tests.blood` (6) | internal vs exposed rendering, loopback-only ports, secrets/volumes/memory references, replicas, config hash determinism/sensitivity, YAML quoting |
| `store_tests.blood` (4) | SQLite schema init idempotence, schema version + `synchronous=FULL` + newer-schema refusal, server/workload/placement/release/plan/job roundtrips, idempotency uniqueness, routes/events/principals/stats |
| `plan_tests.blood` (6) | plan create + apply (actions, provider metadata/host_port capture, placements, `access` ordering ids, re-plan skips unchanged routes), failure compensation (`rolled_back` + `access_only`), stale/expired plans, route ownership conflicts, edge/deployment role gates |
| `deploy_tests.blood` (7) | deploy pull/up/readiness, Compose file content and labels, secret-file value redaction in job output, idempotency replay/conflict, production digest rule, pull failure, readiness failure + compensation + previous release kept, role checks, production CI existing-placement/digest path, rollback dry-run/success/active conflict/failed compensation |
| `fleet_tests.blood` (4) | inventory editing/validation, longest-suffix zone matching, fleet status partial/unknown/timeout, fixed ssh argv |
| `rpc_tests.blood` (1) | full op workflow via `vessel.rpc.handle`: plan/create/apply, observer vs CI vs edge roles, deploy idempotency, job/logs/history/routes, audit.list role gate, forbidden/bad_request/version/parse errors |
| `edge_tests.blood` (6) | Cloudflare curl argv (`--config`, `--proto =https`, no token in argv), Access app/policy create/reuse, DNS create/reuse/conflict, managed/unmanaged removal, config/inventory/transport errors, id validation |
| `settings_tests.blood` (8) | `.env` parsing, levels, what reaches the Compose file and the start, no secret in lists/events/rows/output, rollback, failed deploy, missing key |
| `build_tests.blood` (11) | which step of a build sees which secret, what is started, what is removed, following a branch, the GitHub connection |
| `preview_tests.blood` (9) | what a preview gets and what not, forks and approval, limits, closing, trouble with GitHub or Cloudflare |
| `db_tests.blood` (17) | creating, connecting and updating databases, buckets, schedules, backups, restores and what is left after a crash; no secret in argv or rows |
| `secrets_tests.blood` (3) | unique secret task mapping + fixed `sops --decrypt --output` argv, sync/dry-run/missing-source/partial failure handling, source requirement |
| `panel_tests.blood` (13) | sign-in, links, lockout, sessions, Cloudflare Access tokens (signed with OpenSSL), confirmation for production, host keys, ssh argv |
| `lifecycle_tests.blood` (11) | stop, start, remove and change: rights, what stays, failures, DNS, ports |
| `setup_tests.blood` (8) | what stops a setup, what it leaves alone, a second run, missing programs |
| `update_tests.blood` (8) | versions, checksums, which services, what stops an update, putting the old binary back, the timer |
| `runtime_tests.blood` (6) | live state, output without secrets, restart, role `panel` |
| `daemon_tests.blood` (4, Linux/macOS only) | socketpair frame reads + read timeout (`connection read timed out`), `handle_conn` peer-uid admin status over a real socketpair, malformed-frame `bad_request` |

Test techniques used across the suites:

- **Deterministic host:** `provide { std.sys.Clock.Fixed, std.sys.MemFs, sql.sqlite.Memory }` — no real filesystem/clock/DB; `Clock.Fixed` sleeps return immediately, which makes the readiness loops instant. Secret-redaction tests write fake secret files into `MemFs`; `edge_tests` inject a named fake Cloudflare runner.
- **Injected side effects via closures:** `run: (RunSpec) -> RunResult` (deploy/rollback/secrets), `edge: (EdgeOp) -> EdgeOutcome` (apply), Cloudflare runner closure, transport closure (fleet status). Tests pass named functions/closures (`runner_ok`, `runner_fail_up`, `runner_fail_pull`, `runner_fail_readiness`, `fail_admin_dns`, `transport_mixed`, `cf_fake_new`) instead of touching Docker/SSH/Cloudflare.
- **Real Unix sockets in unit tests:** `daemon_tests.blood` provides `std.sys.Unix.Live`, `std.sys.Net.Live` and `std.sys.Clock.Live`, builds socketpairs via `std.sys.Unix.pair()`, and drives `read_line_within`/`handle_conn` directly (guarded to Linux/macOS; returns early on Windows).
- **Assertions on persisted state:** rows in `store` (placements, releases, routes, jobs, plans, events) are checked after each flow, not just return values.
- **In-memory DB:** `sql.sqlite.Memory` exercises the same SQL layer as file-backed Open.

## Verification on Linux and ARM64

Cross-platform checks done so far:

- **Linux x86-64 (Ubuntu 24.04, Blood 0.0.22):** GitHub Actions CI passed `blood pkg lock/fetch`, check, lint, **45/45 tests** (including live socketpair daemon tests), build, `scripts/e2e-linux.sh` (plan/apply/audit, daemon + DB-free RPC bridge over a Unix socket, malformed frame, `vessel secrets sync` with a stand-in `sops`) and `scripts/e2e-sshd.sh` (sshd forced command → RPC bridge → daemon peer-uid identity: administrator status ok, observer audit/deploy `forbidden`). Earlier local container runs with the same scripts/45 tests also passed; live Docker deploy/rollback was verified on Windows Docker Desktop.
- **Restic drill:** in an Ubuntu 24.04 container with `restic` + `python3`: backup of sample volume + SQLite DB, `restic check`, restore after deleting originals, SHA-256 match, `PRAGMA integrity_check=ok`, `meta.schema_version=1` (see [Deployment and releases](deployment.md#secrets-backups-and-restore)).
- **Docker image:** the CI `docker` job built the Dockerfile and smoke-tested `vessel help`; the release workflow built and pushed the multi-arch image (`linux/amd64`, `linux/arm64`) to GHCR and anonymous manifest fetch confirmed both platforms. Earlier local verification: 140 MB runtime image running as non-root `vessel`, plus build-stage check/lint/tests (31 tests before the hardening additions).
- **Linux arm64 (GitHub Actions `ubuntu-24.04-arm`, Blood 0.0.22):** check/lint, **45/45 tests**, `scripts/e2e-linux.sh`, release binary build/packaging passed; earlier QEMU container runs verified 31 tests, check/lint and build.
- **Windows x64 (Blood 0.0.23):** relock, check ok, 0 lint findings, **55/55 tests**.
- **Windows x64 (Blood 0.0.22):** check ok, 0 lint findings, **45/45 tests** (Linux-only socket tests compile and return early); native `vessel.exe` built and `vessel fleet status` verified against a live Hetzner host; the earlier CLI workflow (inventory/plan/apply/routes/deploy/rollback/errors) was verified against Docker Desktop.
- **Real host (Hetzner Cloud `cpx12`, Ubuntu 24.04, released v0.0.1 Linux binary):** systemd daemon as `vessel:vessel` (`UMask=0007`, socket `0770`), sshd forced-command principals (`administrator`, `deployment_agent`, `observer`), RPC `plan.create` → `apply` → deploy `nginx:alpine` → deploy `nginx:1.27-alpine` → rollback to release 1 (readiness ok, HTTP 200 on `127.0.0.1:18080`, `vessel.*` labels), route/audit exports, and local `fleet status` reporting `online` with live counters.
- **Cloudflare provider:** fake-runner unit tests only; live Cloudflare API testing is still pending credentials/test-zone details.

Reproduce in Docker (uses the same build stage as `Dockerfile`):

```sh
docker build --target build -t vessel-linux-test .
docker run --rm vessel-linux-test blood test
docker run --rm vessel-linux-test blood lint
```

The build stage relocks for Linux, fetches dependencies and has Clang + Blood 0.0.23.

## How to extend

### Add a CLI command

1. Add fields/flags to `vessel.cli.Args` and `parse_args` (value flags list and assignment chain).
2. Write a `priv fn handle_<cmd>(args: Args) -> u8 needs { ... } fails { vessel.err.VError }` in `cli.blood` using `emit/output`, `fail VError...` for errors; keep output JSON and exit codes consistent (`0`, `1` for failed job outcomes, `2` handled by `run`).
3. Add a branch in `dispatch` and a line in `usage()`.
4. Add the command to [CLI reference](cli.md) and tests in the appropriate `*_tests.blood` (use `std.sys.MemFs`/`Clock.Fixed`/`sql.sqlite.Memory`; call handler functions directly or `dispatch`).
5. Run the full gate: `blood check && blood lint && blood test`.

### Add an RPC operation or payload

1. Define the payload struct (`@derive(std.Json, Eq, Show)`) and result shape in `rpc.blood` (or reuse an existing struct).
2. Add an `if req.op == "<name>"` branch in `vessel.rpc.handle`: check `policy.allowed` for reads, decode `req.payload` via `decode_json`, run the operation inside `try { ... } catch { e => Result.Err(e) }`, then `respond(req_id, outcome)`. Mutating operations should enforce their role/env rules in the operation as well (like deploy/plan).
3. Update [Daemon & RPC](daemon-rpc.md) ops table and add coverage in `rpc_tests.blood` (identity, role denial, bad payload).
4. Remember `payload` is a JSON string; request frames are capped at 64 KiB.

### Add a role or change capabilities

1. Edit `policy.blood` (`valid_role`, `allowed`, `env_allowed`; add a constant).
2. Add tests in `core_tests.blood` and `rpc_tests.blood`/`deploy_tests.blood` as appropriate.
3. Update the roles table in [Daemon & RPC](daemon-rpc.md) and [CLI reference](cli.md).

### Extend or verify the Cloudflare edge provider

The Cloudflare adapter is implemented in `edge.blood` (`cloudflare_op`, `cf_curl_spec`) and wired through `--provider cloudflare`:

1. Contract: `EdgeOp {kind, host, path, zone, target, project, environment, account_id, zone_id, tunnel_id, service}` and `EdgeOutcome {ok, id, error}`; kinds `ensure_access`, `ensure_route`, `ensure_dns`, `remove_route`, `remove_dns`. `PlanRoute` captures `account_id/zone_id/tunnel_id/host_port` at plan creation; `plan.apply` computes the loopback `service` (`http://127.0.0.1:<host_port>`) and calls ops in order, persisting ids as `access_app_id`/`dns_record_id`.
2. Requests use fixed argv: `curl --config <path> --proto =https --silent --show-error --fail-with-body --max-time 20 --request <M> --url <url> --header "Content-Type: application/json" [--data-binary <json>]`, run through the existing `RunSpec` runner with a 25 s timeout. The API token lives in the curl config file (`header = "Authorization: Bearer ..."`), never in argv/payloads. IDs (`account_id`, `zone_id`, `tunnel_id`) are validated to `[A-Za-z0-9_-]{1,64}` before URL interpolation; hosts pass `valid_hostname`.
3. Behavior: Access app lookup/create (`self_hosted`, 24h) plus an allow-authenticated policy only when the app has none; proxied CNAME `<host>` → `<tunnel_id>.cfargotunnel.com` create/reuse with conflict refusal for unmanaged records; `remove_dns` deletes only records whose content matches this server's tunnel target; local route ops are no-ops until a tunnel-config/Traefik adapter is added.
4. Tests: `edge_tests.blood` fake-runner functions (`cf_fake_new`, `cf_fake_existing`, `cf_fake_conflict`, `cf_fake_fail`) inspect `--url`/`--request` and return canned Cloudflare envelopes; extend them when adding requests. Wire any new config through `cli.handle_apply` / `daemon.handle_conn` / `vessel.daemon.serve` (both already accept provider + curl config path).
5. Live validation still owed: run `apply --provider cloudflare` against a disposable zone, confirm Access app/policy and DNS record in Cloudflare, then test a DNS conflict and compensation (`remove_dns` refusal for unmanaged records; deleted managed records) and audit events.

### Add a deployment step or manifest field

- Ready-made app: add it to `catalog` and `workloads` in `apps.blood` with a tag and digest that has `amd64` and `arm64`, a check in `works()` of `scripts/e2e-apps.sh`, and a row in [Ready-made apps](apps.md). To update a version, change the image constant and `version`, then run that script.
- Manifest field: add it to `vessel.model.WorkloadSpec`/`Manifest` with a default, add validation in `validate_manifest`, use it in `compose.render`/`config_hash`, document it in [Manifests and Compose](manifest.md), and add assertions in `compose_tests.blood`/`core_tests.blood`. Unknown JSON fields are ignored on decode, so old manifests keep working when you add defaulted fields.
- Deployment step: add an argv builder in `exec.blood`, add the stage in `deploy.blood` (record `set_job_progress`, set `failed_stage`/`failed_msg`, decide compensation), and test success/failure with scripted runners in `deploy_tests.blood`.

## Conventions

- Keep the module boundaries shown in [Architecture](architecture.md); one namespace per area, public API marked `pub`, helpers `priv` (same file).
- Public fallible functions fail only `vessel.err.VError`; wrap SQL (`sql.Error`) with a catch that maps to `Storage` (see `store.storage_error`).
- Use snake_case JSON fields and stable string states (`pending`/`active`/`superseded`/`failed`, route `active`/`access_only`/`rolled_back`, job `queued`/`running`/`done`/`failed`, plan `pending`/`applied`/`failed`/`expired`). Do not rename states without updating the docs and tests.
- Never interpolate agent input into a shell: build argv lists and use the `RunSpec`/`live_run` path. Never put secrets in argv, plans, logs, release history or JSON.
- Keep job output bounded (`clip`/`output_for_job`, 32 KiB; secret values replaced with `***` before persistence) and RPC frames bounded (`MAX_FRAME_BYTES`); daemon reads are timeout-bounded (`READ_TIMEOUT_NS`).
- Prefer fixing new lint findings; when allowing a rule, update `blood-lint.json` and this page.

## Change checklist

- [ ] `blood check` clean
- [ ] `blood lint` → `ok: 0 lint findings`
- [ ] `blood test` 82+/82+ (add tests for new behavior)
- [ ] Daemon/edge/secrets changes: run `scripts/e2e-linux.sh dist/vessel` (and `sudo scripts/e2e-sshd.sh dist/vessel` when touching identity/sshd paths)
- [ ] Proxy or deploy changes: run `python3 scripts/e2e-relay.py dist/vessel` and `scripts/e2e-gapless.sh dist/vessel`
- [ ] Changes to the panel, the role `panel` or `app.*`: run `python3 scripts/e2e-panel.py dist/vessel`
- [ ] Changes to `setup` or `update`: run `scripts/e2e-setup.py`, `scripts/e2e-remote.py` and `scripts/e2e-update.sh` as root, on a machine without Vessel
- [ ] Changes to variables, secrets or the Compose file: run `scripts/e2e-settings.sh dist/vessel`
- [ ] Build succeeds (`blood build vessel.main -o dist/vessel`)
- [ ] Docs updated and linked from [docs/index.md](index.md) (and this page's relevant section)
- [ ] Cross-platform note considered if dependencies/lock changed

Continue with [Troubleshooting](troubleshooting.md) or [Deployment and releases](deployment.md).
