# Daemon and RPC

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

The daemon owns the per-host control database and executes deployments. Agents and CI reach it through `vessel rpc`, a DB-free stdio bridge that forwards one request line over a Unix-domain socket. Identity comes from the socket peer's **uid**, never from the request payload.

## Process model

```mermaid
flowchart LR
    Agent["agent / CI / forced SSH command"] -->|stdin: one JSON line| RPC["vessel rpc --socket PATH"]
    RPC -->|Unix socket, 64 KiB frame cap| DMN["vessel daemon --socket PATH"]
    DMN -->|"std.sys.Unix.peer → uid"| P[("principals table")]
    DMN --> DB[("SQLite control DB (--db)")]
    DMN --> RUN["executor: fixed argv<br/>docker compose / curl"]
    DMN -->|stdout: one JSON line| RPC
```

- `vessel rpc` needs only stdio, `std.sys.Unix` and `std.sys.Net`; it opens **no database** (so it works as an unprivileged SSH forced command).
- `vessel daemon` requires Linux or macOS (`std.sys.Unix` is `ENOSYS` on Windows → `unsupported`); it opens the DB from `--db` (default `.vessel/vessel.db`) and initializes the schema (including `PRAGMA synchronous = FULL` and `meta.schema_version = 7`). `--provider memory|cloudflare` and `--cloudflare-config PATH` choose the edge provider used by `apply` (default `memory`). It removes an existing socket path if present before listening (backlog 16), then accepts connections sequentially, handling one request/response per connection and closing it.
- Local CLI mode is separate: it runs in-process against the local DB as principal `operator`/`administrator`. See [CLI reference](cli.md).

## Principals and identity

```sh
vessel principal add admin --role administrator --uid 0
vessel principal add ci --role production_ci --uid 1001
vessel principal add observer --role observer --uid 65534
```

`principals(name PK, role, uid)`. The daemon resolves each connection by calling `std.sys.Unix.peer(fd)` and looking up `uid`:

- no socket peer credentials → `execution`: `cannot read peer credentials`;
- uid not mapped → `forbidden`: `no principal for local uid <uid>`;
- role not in the known set → `forbidden`: `unknown role '<role>'`.

Keep `uid` values **unique** per principal (the lookup expects one row per uid). A principal is bound to an OS identity: use one OS user per principal in a shared group that can connect to the socket (see [Host wiring](#host-wiring)). If all callers share one uid, they resolve to the same principal/role.

## Roles and capabilities

| Role | Ops allowed (RPC) | Environment restriction |
|---|---|---|
| `observer` | `status`, `servers.list`, `routes.list`, `placements.list`, `jobs.list`, `job.get`, `logs`, `history`, `settings.list`, `app.get`, `db.list`, `backup.list`, `backup.targets`, `build.list`, `builder.get`, `github.status`, `cloudflare.status`, `usage`, `usage.history`, `alerts.list` | — |
| `deployment_agent` | those reads + `plan.create`, `deploy`, `rollback`, `settings.set`, `settings.unset`, `app.logs`, `app.run`, `terminal.open`, `app.restart`, `app.stop`, `app.start`, `db.connect`, `backup.run`, `backup.plan`, `build`, `build.log`, `build.auto` | none of these in `production` |
| `production_ci` | those reads + `deploy`, `rollback`, `build` | no plan/apply; placements must already exist; production requires an image digest, or a build made on this server |
| `edge_operator` | those reads + `plan.create`, `apply` | — |
| `administrator` | everything; only this role may use `app.remove`, `db.create`, `backup.target.set`, `backup.target.remove`, `restore`, `builder.set`, `audit.list` and the other `github.*`, `cloudflare.*` and `alerts.*` ops | — |
| `panel` | nothing of its own except `whoami`; acts for a person with the role in `actor_role` | that role's |

Denied calls return `{"ok":false,...,"error_code":"forbidden","error_message":"role '<role>' cannot ..."}`. Ops that mutate policy/state check the matrix inside the operation as well (`plan.create`, `apply`, `deploy`, `rollback`), so a direct RPC call cannot bypass role checks. RPC dispatch checks the role **before** decoding payloads for those ops, so an unauthorized caller always receives `forbidden` rather than a payload validation error.

### The role `panel`

The [panel](panel.md) signs people in and tells the daemon who is asking, in `actor` and `actor_role`. The daemon applies that role and notes the person as `panel/NAME` in jobs and audit events. Only a principal with the role `panel` may send these fields; anybody else gets `forbidden`. `actor_role` can be `observer`, `deployment_agent` or `administrator`.

**So whoever controls this principal can act as an administrator.** Register it only for the OS user of the panel.

## Protocol

One request per line, one response per line (NDJSON). Maximum frame size is 64 KiB (`vessel.rpc.MAX_FRAME_BYTES`); larger or empty frames are rejected (`bad_request`).

**Request** (`vessel.rpc.Request`):

| Field | Default | Meaning |
|---|---|---|
| `v` | `1` | protocol version; anything else → `bad_request` (`unsupported protocol version <v>`) |
| `id` | `""` | correlation id echoed in the response |
| `op` | required | operation name (see table) |
| `payload` | `""` | JSON-encoded op request as a **string** (e.g. `"{\"plan_id\":1}"`) |
| `actor`, `actor_role` | `""` | the person a [`panel`](#the-role-panel) asks for, and their role |

**Response** (`vessel.rpc.Response`):

```json
{"v":1,"id":"r1","ok":true,"result":"<JSON string>","error_code":"","error_message":""}
```

On failure `ok` is `false`, `result` is `""`, and `error_code` / `error_message` carry the error detail. Error codes match the CLI error taxonomy: `bad_request`, `not_found`, `conflict`, `forbidden`, `storage`, `execution`, `unsupported`.

### Operations

| `op` | Payload struct (JSON inside `payload`) | `result` | Notes |
|---|---|---|---|
| `whoami` | ignored | `Identity {name, role}` | any principal |
| `status` | ignored | `StatusInfo`: `schema_version, servers, placements, releases, routes, jobs, plans` | observer+ |
| `placements.list` | ignored | `{"placements":[PlacementRow...]}` | observer+; `status` is `planned`, `deployed` or `interrupted` |
| `jobs.list` | optional `PageRequest {limit=50, before_id=0}` | `{"jobs":[JobSummaryRow...]}` | observer+; newest first, without `output`; `limit` up to 200 |
| `servers.list` | ignored | `{"servers":[ServerRow...]}` (`alias, ssh, arch, generation`) | observer+ |
| `routes.list` | optional `RoutesFilter {server="", project=""}` (empty payload = no filter) | `{"routes":[RouteRow...]}` | observer+ |
| `job.get` | `JobIdRequest {id: i64}` | `JobRow` | observer+ |
| `logs` | `WorkloadQuery {server, project="", environment="production", workload}` | `{"workload":"...","jobs":[JobRow...]}` | observer+; resolves project from placement |
| `history` | `WorkloadQuery` | `{"workload":"...","releases":[ReleaseRow...]}` | observer+ |
| `plan.create` | `CreatePlanRequest {manifest: Manifest, inventory: Inventory, server="", ttl_s=3600}` | `CreatePlanResult {plan_id, hash, generation, expires_at, actions}` | role and environment checked in `plan.create`; payload embeds manifest + inventory so keep it under 64 KiB |
| `apply` | `ApplyRequest {plan_id: i64}` | `ApplyResult {plan_id, server, generation, routes}` | role checked before payload decode; uses the edge provider selected when the daemon started |
| `deploy` | `DeployRequest {server, project="", environment="production", workload, image, idempotency_key="", request_id=""}` | `JobRow` | policy + production digest check, then `state: "queued"`; poll `job.get` ([Jobs](#jobs)) |
| `rollback` | `RollbackRequest {server, project="", environment="production", workload, to_release, dry_run=false, idempotency_key="", request_id=""}` | `RollbackOutcome` | role checked before payload decode; `state: "queued"` with `job_id`, or the plan for `dry_run` |
| `build` | `{server, project="", environment="production", workload, commit="", no_cache=false, idempotency_key=""}` | `JobRow` | same as `deploy`. The job of kind `build` ends with `deploy: job N` in its `output`; poll that one too |
| `build.list` | `{server, project, environment="production", workload}` | `{git, builds, watch, stale}` | observer+; the newest 20 |
| `build.log` | `{job}` | `{job, text}` | deployment_agent (non-production), administrator; also while the build runs. Values of secrets are replaced by `***` |
| `build.auto` | `{server, project, environment="production", workload, auto}` | same as `build.list` | deployment_agent (non-production), administrator |
| `preview.list` | `{server, project, environment="production", workload}` | `{spec, previews: [{preview, status, build}...], checked_at, error}` | observer+; names the app, not the preview |
| `preview.approve` | the same and `{pr, commit}` | same as `preview.list` | administrator; `commit` in full, and the newest one |
| `preview.remove` | the same and `{pr}` | same as `preview.list` | deployment_agent, also for an app in production, administrator |
| `builder.get`, `builder.set` | `{memory="2g", cpus=0, minutes=45, cache="10g"}` | the same | read: observer+; change: administrator |
| `usage` | ignored | `{host, apps: [{server, project, environment, workload, at, cpu, memory, max_memory}...], problems: [{key, title, since}...]}` | observer+ |
| `usage.history` | `{server, project, environment="production", workload}`, or `{}` for the server itself | `{points: [{at, cpu, memory}...]}` | observer+; the last day, the highest of every five minutes |
| `alerts.list` | ignored | `{channels: [{name, kind, chat, at, by, waiting, error}...], new_key}` | observer+; never the address |
| `alerts.set` | `{name, kind, address, chat=""}` | same as `alerts.list` | administrator |
| `alerts.test` | `{name}` | `{name, delivered, error}` | administrator |
| `alerts.remove` | `{name}` | same as `alerts.list` | administrator |
| `cloudflare.status` | `{check=false}` | `{connected, account, tunnel_id, tunnel_name, domains, at, by, error, new_key}` | observer+; only `check` looks at the running `cloudflared` |
| `registry.list` | – | `{registries: [{host, username, at, by}]}` | administrator |
| `registry.set` | `{host, username, password}` | same as `registry.list`, and `new_key` after the first secret | administrator. The login is [tried first](compose.md#private-registries) |
| `registry.remove` | `{host}` | same as `registry.list` | administrator |
| `image.resolve` | `{image}` | `{image}` as `NAME:TAG@sha256:…`, the one that the tag means now | administrator |
| `cloudflare.connect` | `{token="", account="", tunnel="", server=""}` | same as `cloudflare.status` | administrator; without `token` the stored one. The first time takes as long as the download of `cloudflared` |
| `cloudflare.disconnect` | ignored | same as `cloudflare.status` | administrator |
| `github.status` | `{check=false}` | `{kind, name, install_url, accounts, at, by, error, new_key}` | observer+; `kind` is `app`, `token` or empty. Only `check` asks GitHub |
| `github.app` | `{code}` or `{app_id, key}`, and `api=""` | same as `github.status` | administrator; `code` comes from [GitHub's manifest flow](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest) |
| `github.token` | `{token, api=""}` | same as `github.status` | administrator |
| `github.disconnect` | ignored | same as `github.status` | administrator |
| `github.repos`, `github.branches` | ignored, `{repo}` | `{repos: [{full_name, private, default_branch}...]}`, `{branches: [...]}` | administrator |
| `settings.list` | `ListRequest {server, project, environment="production"}` | `ListResult {settings, redeploy_needed}` | observer+; the `value` of a secret is always empty |
| `settings.set` | `SetRequest {server, project, environment="production", workload="", build=false, secret=false, values=[{name, value}], dotenv=""}` | `ChangeResult {changed, redeploy_needed, new_key}` | deployment_agent (non-production), administrator; `dotenv` takes the text of a `.env` file; the whole request has to fit in 64 KiB |
| `settings.unset` | `UnsetRequest {server, project, environment="production", workload="", build=false, names}` | `ChangeResult` | same as `settings.set` |
| `app.get` | `AppQuery {server, project, environment="production", workload}` | `AppInfo {placement, spec, containers, live_error, volume}` | observer+; asks Docker now. `live_error` says why `containers` is unknown |
| `app.logs` | `AppQuery` with `lines=200`; `since`: the time in front of the last known line, for the lines after it | `AppLogs {release, text}` | deployment_agent (non-production), administrator; secret values are replaced by `***` |
| `app.run` | `RunRequest {server, project, environment="production", workload, task="", command=[]}`: a [task](tasks.md) or a command | `JobRow` of kind `task` | same as `app.logs`. `job.get` leaves out the output of such a job for everybody else |
| `terminal.open` | `OpenRequest {server, project, environment="production", workload, rows=30, cols=100, plain=false}` | `{id, output}` | same as `app.logs`; 10 at once per server |
| `terminal.type` | `{id, input="", rows=0, cols=0, close=false}`; `input` and `output` are Base64 | `{output, ended}`: what was written since the last request | who opened it. Ask at least once a minute, or it is closed |
| `app.restart` | `RestartRequest {server, project, environment="production", workload, idempotency_key=""}` | `JobRow` | same as `app.logs`; a job like `deploy` |
| `app.stop`, `app.start` | `AppRequest {server, project, environment="production", workload}` | `JobRow` | same as `app.logs`; a job like `deploy`. `conflict` while the app has another job |
| `app.remove` | `RemoveRequest {server, project, environment="production", workload, delete_data=false}` | `JobRow` | administrator; DNS records go before the answer, the rest in the job. Call it again if the job failed. Not for previews |
| `db.list` | `{server=""}` | `{"databases":[{server, project, environment, workload, kind, image, active_release, status}...]}`; `kind` is `sqlite` for an app with a SQLite file | observer+ |
| `db.create` | `{kind, name, server, project, environment="production", memory="", inventory}` | `{job, new_key}` | administrator; a job like `deploy` |
| `db.connect` | `{server, project, environment="production", database, workload, name="DATABASE_URL", replace=false}` | `ChangeResult` | deployment_agent (non-production), administrator; the address is not in the reply |
| `backup.targets` | `{server=""}` | `{"targets":[{server, name, kind, endpoint, region, bucket, path, state, error}...]}` | observer+; `state` is `setup`, `ready` or `failed` |
| `backup.target.set` | `{server, name, kind="s3", account="", endpoint="", region="", bucket, path="", access_key="", secret_key="", password=""}` | `{job, password, new_key}` | administrator; `kind` is `s3` or `r2`. Empty keys and password keep what is stored |
| `backup.target.remove` | `{server, name}` | the targets that are left | administrator |
| `backup.list` | `{server=""}` | `{"backups":[...], "plans":[...]}` | observer+ |
| `backup.plan` | `{server, project, environment="production", workload, target="", every="daily", hour=3, weekday=0, keep_daily=7, keep_weekly=4, keep_monthly=6}` | same as `backup.list` | deployment_agent (non-production), administrator; `every` is `6h`, `daily`, `weekly` or `off` |
| `backup.run` | `{server, project, environment="production", workload, target=""}` | `JobRow` | same as `backup.plan` |
| `restore` | `{server, project, environment="production", workload, snapshot, skip_safety=false}` | `JobRow` | administrator; **replaces the data** of `workload` |
| `audit.list` | optional `PageRequest {limit=0, before_id=0}` | `{"events":[EventRow...]}` | administrator only. Without payload: everything, oldest first. With `limit` (up to 200) or `before_id`: newest first |
| any other | — | — | `bad_request`: `unknown op '<op>'` |

Request/response examples:

```sh
printf '{"v":1,"id":"r1","op":"status"}\n' | vessel rpc --socket /run/vessel/daemon.sock
# {"v":1,"id":"r1","ok":true,"result":"{\"schema_version\":7,\"servers\":1,\"placements\":1,\"releases\":0,\"routes\":1,\"jobs\":0,\"plans\":1}","error_code":"","error_message":""}

printf '{"v":1,"id":"r2","op":"routes.list","payload":"{\\"server\\":\\"hel-1\\"}"}\n' | vessel rpc --socket /run/vessel/daemon.sock

printf '{"v":1,"id":"r3","op":"deploy","payload":"{\\"server\\":\\"hel-1\\",\\"project\\":\\"shop\\",\\"environment\\":\\"production\\",\\"workload\\":\\"api\\",\\"image\\":\\"ghcr.io/owner/api@sha256:...\\"}"}\n' | vessel rpc --socket /run/vessel/daemon.sock
```

### Frame handling and failures

- `vessel daemon` reads socket chunks until `\n` or EOF; if accumulated bytes exceed 64 KiB → response `bad_request`/`frame too large`; empty line → `bad_request`/`empty frame`; invalid JSON → `bad_request`/`invalid JSON input` with `id: ""`. Reads use a non-blocking poll loop with a 10 s per-connection deadline (`READ_TIMEOUT_NS`, 10 ms steps): a stalled client receives `execution`/`connection read timed out` and the socket is restored to blocking before the connection closes.
- `vessel rpc` reads stdin the same way before connecting: oversized/empty/malformed stdin fails with the standard CLI error envelope and exit code `2`. Connection failures → envelope `storage`/`cannot connect to daemon socket '<path>'`, exit `2`. A daemon-level response (including `ok:false`) is printed verbatim with exit `0`; inspect `ok`/`error_code` in the JSON.
- The daemon answers one connection at a time; keep the socket local (Unix only) and permission-restricted to approved principals via the directory/group/umask setup below. Deploys and rollbacks do not hold it up (see [Jobs](#jobs)); `apply` does while it talks to the edge provider, and a stalled client can delay the next one by up to the 10 s read timeout.
- `vessel rpc` waits up to 180 s for the reply and accepts replies up to 16 MiB; the 64 KiB limit applies to requests.

### Jobs

`deploy` and `rollback` validate the request, record a job and answer at once with `state: "queued"`. A worker then runs the jobs in order; [backups and restores](databases.md) have their own. **Poll `job.get` until `state` is `done` or `failed`;** an `ok: true` reply only means that the job was accepted. `dry_run` rollbacks and repeated idempotency keys answer directly.

When the daemon starts, it ends jobs that an earlier run left `queued` or `running` as `failed` with the error `interrupted: ...`. They are not run again, because nobody knows how far they got. If such a job had started, its placement gets the status `interrupted` until the next job for it succeeds: check the container, then deploy again with a new idempotency key. Jobs of the local CLI (principal `operator`, a reserved name) are left alone, because one may be running at that moment.

## Host wiring

[`vessel setup`](deployment.md#set-up-a-server) does steps 1 and 2. The design intent (see also [Deployment and releases](deployment.md)):

1. **Directories and users:** dedicated system user/group `vessel`; state under `/var/lib/vessel` (`--db /var/lib/vessel/vessel.db --state-dir /var/lib/vessel/state`); runtime socket directory `/run/vessel` (group `vessel`, mode 0750). One OS user per principal added to group `vessel`.
2. **systemd unit:**
   ```ini
   [Unit]
   Description=Vessel daemon
   After=network-online.target docker.service
   Wants=network-online.target

   [Service]
   User=vessel
   Group=vessel
   UMask=0007
   RuntimeDirectory=vessel
   RuntimeDirectoryMode=0750
   ExecStart=/usr/local/bin/vessel --db /var/lib/vessel/vessel.db daemon --socket /run/vessel/daemon.sock --state-dir /var/lib/vessel/state
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```
   `UMask=0007` gives the socket mode 0770 under group `vessel` (this code uses `Unix.listen` and derives permissions from umask rather than `listen_with_mode`), so principal OS users added to group `vessel` can connect while identity remains the peer uid. For a single-user setup, `UMask=0077` restricts the socket to the daemon owner. Add `--provider cloudflare --cloudflare-config /etc/vessel/cloudflare-curl.conf` to `ExecStart` when the Cloudflare edge provider should serve RPC `apply` calls.
3. **SSH forced command:** sshd listens on loopback only behind the per-host cloudflared management tunnel (Cloudflare Access in front). Each principal's key has a forced command and no shell/PTY/forwarding:
   ```text
   command="/usr/local/bin/vessel rpc --socket /run/vessel/daemon.sock",no-port-forwarding,no-X11-forwarding,no-pty,no-user-rc ssh-ed25519 AAAA...
   ```
   The client side uses `ssh -o ProxyCommand="cloudflared access ssh --hostname %h" …` (see [Deployment and releases](deployment.md) and the brief in [Vessel-Architecture.md](../Vessel-Architecture.md)). Set `BatchMode=yes`, `StrictHostKeyChecking=yes` and pinned known hosts for CI agents.
4. **Register principals:** run `vessel --db /var/lib/vessel/vessel.db principal add <name> --role <role> --uid <uid>` locally (or through an admin principal). The CLI cannot be invoked by unprivileged remote callers because RPC only exposes the ops table above.
5. **Audit:** mutating ops insert rows into `events` (`principal`, `role`, `action`, `target`, `outcome`, `detail`); export a copy off-host with `vessel --db … audit list` (administrator local CLI) or RPC `audit.list` as an administrator (see [Manual escape path](escape.md)).

## Boundaries

- The socket transport is local-only and trusts filesystem permissions for access; identity is the peer uid. There is no TLS or caller-pid timestamping on the socket.
- The daemon defaults to the deterministic `memory` edge provider; `--provider cloudflare --cloudflare-config PATH` switches RPC `apply` to the fixed-argv `curl` adapter (Access apps/policies + proxied DNS records; tunnel ingress mappings are pre-provisioned). The adapter is covered by fake-runner unit tests only; no live Cloudflare API flow has been exercised ([Deployment and releases](deployment.md#cloudflare-edge-provider)). A server that is [connected](domains.md) needs neither option.
- One worker runs the deploys, rollbacks, restarts, stops, starts and removals of a host in order; a second one runs backups and restores, so that a long backup holds up no deploy. Each has its own database connection. A deploy from the local CLI does not go through that queue, so avoid deploying the same workload from both at once.

Assistants that speak the Model Context Protocol can use [`vessel mcp`](mcp.md), which offers these operations as tools.

Troubleshooting RPC errors: see [Troubleshooting](troubleshooting.md#daemon-and-rpc).
