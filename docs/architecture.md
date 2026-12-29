# Architecture

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Vessel is a lightweight, agent-native deployment platform written in Blood. One native binary provides a local CLI, a bridge mode (`vessel rpc`) and a per-host daemon mode (`vessel daemon`); each daemon owns its local state in SQLite and executes deployments with fixed-argv Docker Compose calls. The proposal background is [Vessel-Architecture.md](../Vessel-Architecture.md); the evidence and trade-offs behind these choices are in [Vessel-Design-Review.md](../Vessel-Design-Review.md).

## Components

| Module (Blood file) | Responsibility | Key types / services |
|---|---|---|
| `vessel.main` (`main.blood`) | Process entry. Provides the host, opens the local SQLite layer for non-`rpc` commands, dispatches the CLI. | `main()` |
| `vessel.cli` (`cli.blood`) | Argument parsing, JSON output envelopes, one handler per command. | `Args`, `ErrorEnvelope`, `dispatch`, `run`, `run_rpc` |
| `vessel.model` (`model.blood`) | Inventory/manifest/plan types, validation, host/name/arch checks, FNV-1a hashing, JSON decode helper. | `Manifest`, `WorkloadSpec`, `RouteSpec`, `Inventory`, `PlanPayload` |
| `vessel.policy` (`policy.blood`) | Role capability matrix and environment restrictions. | `allowed`, `env_allowed`, role constants |
| `vessel.store` (`store.blood`) | SQLite schema, schema versioning (`meta.schema_version`), durable `synchronous=FULL` pragma and typed CRUD over `sql` + `sql.sqlite` (pure-Blood `bsqlite`, WAL). | `SCHEMA_VERSION`, `init_schema`, `schema_version`, `synchronous_mode`, row types, `StatusInfo` |
| `vessel.compose` (`compose.blood`) | Deterministic Compose renderer + config hash. | `ComposeParams`, `render`, `config_hash`, `can_run_beside`, `service_name` |
| `vessel.proxy` (`proxy.blood`) | Which release each stable port leads to: private ports, `routes.json` rendered from the active releases, and the lease that keeps CLI and daemon from changing it at once. | `enable`, `disable`, `status`, `load`, `render_routes`, `pick_port` |
| `vessel.relay` (`relay.blood`) | The proxy process, `vessel proxy run`: one thread and one poller, no database. Copies bytes unchanged and parses HTTP only to find where a request ends. | `serve`, `follow`, `read_request`, `read_response` |
| `vessel.exec` (`exec.blood`) | Process execution abstraction (`RunSpec` / `RunResult`), live runner over `std.sys.Process`, fixed-argv builders. | `live_run`, `compose_pull`, `compose_up`, `probe`, `ssh_status` |
| `vessel.monitor` (`monitor.blood`) | [Use and alerts](monitoring.md): measures once a minute, compares, and delivers messages from a table, so none is lost. | `tick`, `usage`, `history`, `set`, `check` |
| `vessel.tunnel` (`tunnel.blood`) | The [connection to Cloudflare](domains.md): makes and runs the tunnel of this machine and changes its rules. Chooses the provider for each edge step. | `connect`, `status`, `disconnect`, `known`, `op`, `changed` |
| `vessel.edge` (`edge.blood`) | Edge provider op/outcome types, the deterministic memory provider, and the Cloudflare fixed-argv `curl` provider (Access apps/policies, proxied DNS records). | `EdgeOp`, `EdgeOutcome`, `memory_provider`, `cloudflare_op`, `cf_curl_spec`, `failure` |
| `vessel.plan` (`plan.blood`) | Plan creation (validation → hash → expiry → stored payload) and apply (ordered route provisioning with compensation). | `CreatePlanRequest`, `CreatePlanResult`, `ApplyRequest`, `ApplyResult` |
| `vessel.deploy` (`deploy.blood`) | Deploy and rollback pipeline, split into prepare (validate, record) and execute, and recovery of interrupted jobs: release rows, Compose files, pull/up/readiness, compensation, idempotency, readiness helper, secret-value redaction of job output. | `DeployRequest`, `RollbackRequest`, `RollbackOutcome`, `JobResult`, `wait_ready`, `redact_secrets`, `output_for_job` |
| `vessel.settings` (`settings.blood`) | Variables and secrets of an environment: `.env` parser, encryption with `age`, which release gets what, and which workloads wait for a deploy. | `set`, `unset`, `list`, `effective`, `unlock`, `redeploy_needed` |
| `vessel.db` (`db.blood`) | [Databases](databases.md): the workload for each kind, passwords, addresses for apps, which updates are safe. | `template`, `prepare_create`, `connect`, `require_deployable` |
| `vessel.backup` (`backup.blood`, `backup_store.blood`) | Backups and restores with Restic in containers, buckets, schedules, thinning, and cleaning up after a crash. | `prepare`, `prepare_restore`, `execute`, `tick`, `recover`, `sweep` |
| `vessel.secrets` (`secrets.blood`) | SOPS/age decrypt hook: unique manifest-secret task mapping and fixed-argv `sops --decrypt --output` sync with per-secret failures. | `SecretTask`, `SyncRequest`, `SyncResult`, `tasks`, `sops_argv`, `sync` |
| `vessel.fleet` (`fleet.blood`) | Inventory file IO/edit helpers and fleet status fan-out via a transport callback. | `FleetStatus`, `FleetServerResult`, `add_server`, `add_zone`, `status` |
| `vessel.rpc` (`rpc.blood`) | Framed request/response envelope, role-checked op dispatch, response encoding. | `Request`, `Response`, `Identity`, `handle` |
| `vessel.daemon` (`daemon.blood`) | Unix-socket accept loop, peer-uid identity resolution, bounded frame reads with timeout, provider-selected connection handling, the job worker with its own DB connection, and the DB-free `vessel rpc` stdio bridge. | `serve`, `handle_conn`, `resolve_identity`, `read_line_within`, `rpc_bridge` |
| `vessel.mcp` (`mcp.blood`) | Model Context Protocol server on stdio; a client of the daemon socket. See [MCP server](mcp.md). | `serve`, `answer`, `tools`, `check_args` |
| `vessel.ui` (`ui.blood`, `ui_assets.blood`) | Optional read-only page on `127.0.0.1`; a client of the daemon socket. See [Web page](ui.md). | `serve`, `Page`, `host_allowed` |
| `vessel.build` (`build.blood`, `build_store.blood`) | [Builds](builds.md): gets the source, builds it in a limited BuildKit container, hands the image to a deploy, follows branches, removes old images. | `prepare`, `execute`, `tick`, `problem_with` |
| `vessel.preview` (`preview.blood`, `preview_store.blood`) | [Previews](previews.md): follows the pull requests of an app and makes, builds and removes a workload with its own address for each. | `tick`, `execute`, `list`, `approve`, `commit_for` |
| `vessel.github` (`github.blood`) | The connection to GitHub, as an App or with a token, and what Vessel asks there. | `connect_app`, `token_for`, `head`, `contains` |
| `vessel.panel` (`panel.blood`, `panel_auth.blood`, `panel_store.blood`, `panel_ssh.blood`, `panel_assets.blood`) | Optional [panel](panel.md): its own process and `panel.db`; signs people in and asks the daemons over their socket or SSH. No Docker, no control database. | `Config`, `respond`, `serve` |
| `vessel.lifecycle` (`lifecycle.blood`) | Stopping, starting and removing an app or database. | `prepare`, `prepare_remove`, `execute`, `unroute` |
| `vessel.runtime` (`runtime.blood`) | What Docker says about a workload now, its output, and restart. | `info`, `logs`, `prepare_restart` |
| `vessel.err` (`errors.blood`) | Structured error enum and JSON error detail mapping. | `VError`, `ErrorInfo`, `detail` |

## Process modes

```mermaid
flowchart LR
    subgraph local["Local CLI (operator laptop / console)"]
        CLI["vessel &lt;command&gt;"] --> DB1[(".vessel/vessel.db")]
        CLI --> INV["vessel-inventory.json"]
        CLI --> RUN["docker compose / curl on this host"]
    end

    subgraph remote["Remote agents and CI (server side)"]
        SSHD["sshd forced command"] --> RPC["vessel rpc (no DB)"]
        RPC -->|NDJSON Unix socket| DMN["vessel daemon"]
        DMN --> DB2[("/var/lib/vessel/vessel.db")]
        DMN --> STATE["/var/lib/vessel/state/releases/&lt;id&gt;/compose.yaml"]
        DMN --> RUN2["docker compose / curl (fixed argv)"]
    end

    CLI -. "same command set" .-> DMN
```

- **Local CLI:** opens the SQLite control DB from `--db` (default `.vessel/vessel.db`), initializes the schema, then runs one command as principal `operator`, role `administrator`. Deploy/rollback call `docker compose` and `curl` on the local host (tested with Docker Desktop on Windows and inside Linux containers for the store/plan/RPC paths).
- **Remote path:** `vessel rpc` is a thin bridge that needs only stdio, a Unix socket and network syscalls — no database. The daemon resolves identity from the socket peer's uid via the `principals` table and dispatches the same operations as the local CLI with role checks applied.

## Trust boundaries

```mermaid
flowchart TD
    subgraph clients["Outside the host trust boundary (trusted identities, fallible clients)"]
        H[Human operator]
        A[Deployment agent]
        CI[CI workflow]
        EO[Edge operator]
    end

    subgraph cloud["Cloudflare edge (external)"]
        ACC[Access apps + DNS + tunnels]
    end

    subgraph host["Per-host boundary (Linux)"]
        CF["cloudflared connectors"] --> SSHD["sshd on loopback<br/>forced command: vessel rpc"]
        SSHD --> DMN["vessel daemon"]
        DMN --> DB[("SQLite control DB")]
        DMN --> REL["Release Compose files"]
        DMN --> EXEC["Fixed-argv executor<br/>docker compose / curl / ssh"]
        EXEC --> APPS["Containers (loopback ports, project networks)"]
        DMN --> P[("principals table<br/>uid → role")]
    end

    H --> ACC
    A --> ACC
    CI --> ACC
    EO --> ACC
    ACC --> CF
    Internet[Internet clients] --> ACC
```

Rules enforced by the code today:

- **Identity is never caller-supplied,** with one exception: a principal with the role `panel` names the person it asks for ([Daemon & RPC](daemon-rpc.md#the-role-panel)). The daemon derives the principal from the Unix socket peer uid (`std.os.UnixPeer.uid` via `std.sys.Unix.peer`) and looks up its role in `principals`. Unknown uid → `forbidden`; unknown role → `forbidden`. RPC dispatch checks the role before decoding payloads for plan/apply/deploy/rollback.
- **No shell interpolation.** Every process (`docker compose pull/up`, `curl` probe, `sops` decrypt, Cloudflare API `curl`, `ssh` fleet status) is built as an argv list and executed through `std.sys.Process` without a shell.
- **Bounded frames, reads and output.** RPC requests are capped at 64 KiB and replies at 16 MiB; daemon connection reads poll non-blocking sockets with a 10 s timeout (`READ_TIMEOUT_NS`) so a stalled client cannot pin the loop; job output is clipped to 32 KiB and scrubbed of referenced secret values before persistence; each runner spec carries a timeout.
- **Production images must be immutable digests** (`@sha256:`), and deployment agents are restricted to non-production environments.
- **Secrets are never stored in the open.** A secret set with Vessel is encrypted with `age` in the database, decrypted right before `docker compose up` and handed over in that process's environment. No command or RPC op returns it, and it is in no Compose file, plan, argv, job output or audit event. The limits are in [Variables and secrets](deployment.md#who-can-read-what). A manifest names secrets and never holds values. Names that are not set with Vessel refer to files under `/etc/vessel/secrets/<project>/<environment>/<NAME>`; during deploy/rollback it reads referenced secret files transiently only to replace their values (≥4 chars) with `***` in captured job output.
- **Unmanaged state is preserved.** Plans reject route hosts owned by another placement; apply records provider ids and compensates owned changes; rollback/`access_only` records keep Access protection when a DNS step fails.

## Control-plane data model

The SQLite schema is created idempotently by `vessel.store.init_schema()`, which also executes `PRAGMA synchronous = FULL` and records `meta.schema_version = 7`; opening a database whose recorded version is newer than the binary supports fails with `unsupported` (future migrations key off this version):

| Table | Key fields | Notes |
|---|---|---|
| `servers` | `alias` (PK), `ssh`, `arch`, `generation` | Server-level expected generation, bumped on every applied plan |
| `workloads` | `(server, project, environment, name)` PK, `spec` (JSON), `generation` | Accepted desired workload specs |
| `placements` | `(server, project, environment, workload)` PK, `desired_generation`, `active_release`, `status`, `updated_at` | Explicit placement created by `apply`; deploy requires one |
| `releases` | `id` PK, placement columns, `image`, `config_hash`, `compose_path`, `state`, `created_at`, `prev_release`, `listen_port`, `upstream_port`, `secrets` | `secrets` holds the encrypted values an active release started with, for bringing it back when a deploy fails. States: `pending`, `active`, `superseded`, `failed` |
| `settings` | `(server, project, environment, workload, name)` PK, `secret`, `value`, `deleted`, `updated_at`, `updated_by` | Variables, and secrets as `age` text. An empty `workload` means the whole environment. A removed one keeps its row without a value |
| `routes` | `id` PK, `host` UNIQUE, `path`, `exposure`, owner columns, `zone`, `access_app_id`, `dns_record_id`, `state`, `updated_at` | States: `active`, `access_only`, `rolled_back` |
| `plans` | `id` PK, `server`, `generation`, `manifest_hash`, `payload` (JSON), `state`, `created_at`, `expires_at` | States: `pending`, `applied`, `failed`, `expired` |
| `jobs` | `id` PK, `principal`, `role`, `kind` (`deploy`, `rollback`, `restart`, `stop`, `start`, `app-remove`, `build`, `backup`, `restore`, `backup-setup`), `target`, `request_id`, `idempotency_key` UNIQUE, `payload_hash`, `state`, `stage`, `result`, `output`, timestamps | States: `queued`, `running`, `done`, `failed`; stage is the current/last step (`secrets`, `pull`, `up`, `readiness`, `proxy`, `switch`, `drain`, `compose-up`, `done`) |
| `previews` | app columns and `pr` PK, `name`, `host`, `repo`, `fork`, `head`, `approved`, `built`, `state`, `edge` | One row per open pull request. `approved` is the one commit of a fork that may run, `edge` the zone, account and tunnel its address was made with |
| `builds` | `job` PK, placement columns, `repo`, `branch`, `commit_id`, `message`, `author`, `builder`, `image`, `image_id`, `deploy_job`, `created_at` | What was built. An image without `image_id` was removed or never finished |
| `git_watch` | placement PK, `source`, `head`, `checked_at`, `error` | Branches that are followed |
| `backup_targets` | `(server, name)` PK, `kind`, `endpoint`, `region`, `bucket`, `path`, `access_key`, `secret_key`, `password`, `state`, `error` | Buckets; both keys and the password as `age` text. States: `setup`, `ready`, `failed` |
| `backup_plans` | placement PK, `target`, `every`, `hour`, `weekday`, `keep_*`, `next_run` | Schedules, in UTC |
| `backups` | `server`, `target`, `snapshot`, placement columns, `engine`, `db`, `kind`, `at`, `size` | Copy of the bucket's list; the bucket is the truth |
| `events` | `id` PK, `at`, `principal`, `role`, `action`, `target`, `outcome`, `detail` | Audit trail for plan.create, apply, deploy, rollback, settings.set, settings.unset (names, never values); exported via `vessel audit list` / RPC `audit.list` (administrator only) |
| `usage`, `problems`, `messages` | `name`+`at`; `key`; `id` | A day of measurements, what is wrong right now, and alerts that are not delivered yet |
| `meta` | `key` PK, `value` | Control metadata; `schema_version` = `7`; also the path and public half of the key for secrets |
| `principals` | `name` PK, `role`, `uid` | Daemon identity map (uid → principal + role) |

`jobs.idempotency_key` is nullable with a UNIQUE index; empty keys are stored as SQL `NULL`, so non-idempotent jobs do not collide.

## Lifecycles

### 1. Plan creation (`vessel plan`)

```mermaid
flowchart LR
    F[manifest JSON] --> V[validate manifest + inventory]
    I["inventory JSON"] --> V
    V -->|issues| E[bad_request with joined issues]
    V --> G[read server generation]
    G --> C[check existing routes for ownership/conflicts]
    C --> H["hash = FNV-1a(manifest JSON | server | generation)"]
    H --> P[(plans row: payload + expires_at)]
    P --> O[JSON: plan_id, hash, generation, expires_at, actions]
```

- Validation rules: see [Manifests and Compose](manifest.md). Validation failures are returned as one `bad_request` with all issues joined by `; `.
- Existing active routes owned by the same placement with identical path/exposure are skipped (re-planning is idempotent). A different owner or changed settings is a `conflict`.
- Plans expire after `ttl_s` (default 3600 s) and are bound to the server's current generation.

### 2. Apply (`vessel apply --plan ID`)

- Requires `edge_operator` or `administrator`.
- Rejects plans that are not `pending`, expired (`state` becomes `expired`), or stale (`server.generation` differs → `conflict`).
- For each route in plan order:
  1. `access` routes: `ensure_access` (Access protection provisioned first).
  2. `ensure_route` (local routing).
  3. `ensure_dns` (DNS record last).
  Each outcome carries a provider id stored on the route row (`access_app_id`, `dns_record_id`). `EdgeOp` carries plan-time metadata (`account_id`, `zone_id`, `tunnel_id`, effective loopback `service`) copied into `PlanRoute` from the inventory (`zone.account`, `zone.zone_id`, `server.tunnel_id`, `host_port` or `port`).
- Provider selection: `--provider memory` (default; deterministic ids `ensure_access:<host>`, etc.) or `--provider cloudflare --cloudflare-config PATH` (default `/etc/vessel/cloudflare-curl.conf`); the daemon uses the provider chosen at startup (`vessel daemon --provider ... --cloudflare-config ...`). The Cloudflare adapter (`vessel.edge.cloudflare_op`) invokes fixed-argv `curl --config <path> --proto =https ...` through the configured runner; the API token lives only in the 0600 curl config file (`header = "Authorization: Bearer <token>"`). It reconciles Access apps plus an allow-authenticated policy, and proxied CNAME `<host> → <tunnel_id>.cfargotunnel.com`; existing conflicting DNS records are refused rather than overwritten, and `remove_dns` deletes only records whose content matches the server's tunnel target. `ensure_route`/`remove_route` are local no-ops for Cloudflare (Compose loopback ports + pre-provisioned cloudflared ingress mapping). Without `--provider`, a server that is [connected to Cloudflare](domains.md) uses its own tunnel.
- Failure handling: a failed local route or DNS step for an `access` route records an `access_only` route row (protection kept, no DNS); then all previously applied routes in this apply are compensated in reverse (`remove_dns`, `remove_route`, route row marked `rolled_back`); the plan becomes `failed` and the error is `execution`. Placement/workload rows and the generation bump happen only after every route succeeded.
- Success: upsert workloads + placements (generation = plan.generation + 1), bump server generation, plan `applied`, audit event, return the active routes.

### 3. Deploy (`vessel deploy`)

```mermaid
flowchart TD
    R[DeployRequest] --> P[policy + env check]
    P --> PR[resolve placement + workload spec]
    PR --> I{idempotency key seen?}
    I -->|same payload| RET[return stored job]
    I -->|different payload| CONF[conflict]
    I -->|no| REL[(insert release row: pending)]
    REL --> C[render Compose + write release file]
    C --> J[(insert job: queued)]
    J -->|"daemon: reply with the job, worker runs it; CLI: run now"| PULL["run docker compose pull"]
    PULL -->|fail| FAIL[failed stage pull]
    PULL --> UP["run docker compose up -d"]
    UP -->|fail| FAIL
    UP --> RDY{"readiness answers, or the container stays up?"}
    RDY -->|never ready| FAIL
    RDY -->|ok| OK[release active; previous superseded; placement active_release; job done]
    FAIL --> CMP["compensation: docker compose -f previous-compose up -d"]
    CMP --> FJ[release failed; placement unchanged; job failed + output]
```

- Release files live at `<state-dir>/releases/<release-id>/compose.yaml`; `config_hash` is FNV-1a of the rendered Compose text.
- Idempotency: `--idempotency-key` + payload hash; a replay with the same key and payload returns the original job row; a different payload is rejected (`conflict`).
- Compose uses a fixed project `name: vessel-<project>-<environment>` so successive release files recreate the same containers/network/volumes.
- The diagram shows the default, where Compose replaces the container. With the [proxy](deployment.md#updates-without-a-gap), the new container starts beside the old one, the proxy moves the traffic after the check, and a failure only removes the new container. Such a release has its own Compose service, `<workload>-r<release-id>`, so a command on its file cannot touch another release.
- Captured stdout/stderr is redacted against the workload's declared secret files under `/etc/vessel/secrets/<project>/<environment>/<NAME>` (values shorter than 4 chars are skipped; longer values become `***`) and clipped to 32 KiB before being stored on job rows or returned.
- Job result JSON: `{"release": <id>, "image": "<image>", "error": ""}`.
- Over RPC the reply comes as soon as the job is queued; see [Jobs](daemon-rpc.md#jobs).
- Failure keeps the previous active release; the compensating `up -d` of the previous Compose file is recorded as `compensate: ...` in job output.

### 4. Rollback (`vessel rollback`)

- Validates placement, target release ownership/state (must not be `failed`), and that the target is not already active.
- `--dry-run` returns `{dry_run: true, state: "planned", steps: [...]}` without touching the database or Docker.
- The real run is the same rollout as a deploy, with the target release's own file and without a pull: start, check, activate; a failure leaves the active release in place.
- A rollback restores image and configuration references; it cannot undo data changes (see [Manual escape path](escape.md)).

## Design decisions (summary)

| Decision | Choice in this MVP | Rationale (details in [Design Review](../Vessel-Design-Review.md)) |
|---|---|---|
| Multi-server model | Independent per-host daemons; no always-on central controller | Servers keep serving accepted jobs when the laptop/CI/other servers are offline; bounded blast radius |
| Persistence | `sql` + `sql.sqlite` over pure-Blood `bsqlite` (WAL, `synchronous=FULL`, `meta.schema_version = 7`) behind the `sql.Db` interface | No FFI capability needed; real SQLite format; durable replies; version gate allows future migrations; layer can be swapped to upstream SQLite through the same interface |
| Edge provider | Deterministic `memory_provider` default plus a fixed-argv `curl` Cloudflare provider (Access apps/policies + proxied DNS CNAMEs) | Blood TLS/crypto is unaudited so API calls go through external `curl`; keeps token out of argv; fake-runner tests cover request logic; live Cloudflare flow still to be exercised |
| Traffic ingress | Route records model exposure (`internal`/`access`/`public`); Compose publishes loopback-only ports for routed workloads; an optional proxy, a separate `vessel` process, takes over the same port | Direct cloudflared→loopback is the smallest design and stays the default. With the proxy an update is one atomic reload, tunnel and DNS never change, and apps stay reachable while the daemon restarts |
| Transport | Fixed-argv `std.sys.Process` + `curl` + `ssh`; `vessel rpc` over Unix socket; no Docker socket in apps | Keeps privileged operations in a narrow executor; no shell interpolation |
| Identity | Unix peer uid → principal/role from local DB | Cannot be spoofed by request payloads; matches the SSH forced-command model in [Daemon & RPC](daemon-rpc.md) |
| Toolchain | Blood 0.0.23 pinned syntax; `package.lock` is generated per platform | Package locks are platform/version-sensitive in Blood pre-alpha; see [Development](development.md) and [Troubleshooting](troubleshooting.md) |

## Boundaries of the MVP

- **Cloudflare API:** the `curl` provider implements Access apps/policies and proxied DNS records; cloudflared tunnel ingress mappings are expected to be pre-provisioned, and Cloudflare account/tunnel setup stays external. The deterministic `memory_provider` remains the default. No live Cloudflare API calls were made in development (fake-runner tests only). With a [connection](domains.md) Vessel makes the tunnel, runs `cloudflared` and changes the rules itself; this too has only been tested against a stand-in.
- **Fleet SSH transport** builds a fixed `ssh … vessel status` argv; it was verified live against a Hetzner host (`vessel fleet status` reported `online` with live DB counters), and unreachable-host `unknown`/`partial: true` behavior is unit-tested.
- **Updates without a gap** need the optional proxy and an app without a volume; see [Deployment](deployment.md#updates-without-a-gap). Load-balanced replicas are absent. There is no central controller: the [panel](panel.md) asks each daemon and holds no state of the apps.
- **Secrets and backups:** `vessel secrets sync` invokes fixed-argv `sops --decrypt --output` for unique manifest secrets (SOPS/age keys and decryption stay on the host); Vessel only references these files. `vessel secrets set` is the built-in way, where Vessel stores the value encrypted. Restic backups stay external; the runbook in [Deployment and releases](deployment.md#secrets-backups-and-restore) was validated with a backup → check → restore drill including SQLite `integrity_check`.
- **Platform coverage:** Linux x86-64 (GitHub Actions CI + container, all 45 tests + both e2e scripts + Docker build), Linux ARM64 (GitHub Actions `ubuntu-24.04-arm`: 45 tests, `e2e-linux.sh`, release binary), Windows local CLI (tested with Blood 0.0.22; daemon socket mode is Linux/macOS-only and socket tests return early), macOS untested. A real Hetzner Ubuntu 24.04 host validated systemd daemon, forced-command principals, plan/apply, deploy/rollback, fleet status and audit export.

Continue with [CLI reference](cli.md), [Manifests and Compose](manifest.md), or [Daemon and RPC](daemon-rpc.md).
