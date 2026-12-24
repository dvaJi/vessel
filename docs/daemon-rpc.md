# Daemon and RPC

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Daemon & RPC](daemon-rpc.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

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
- `vessel daemon` requires Linux or macOS (`std.sys.Unix` is `ENOSYS` on Windows → `unsupported`); it opens the DB from `--db` (default `.vessel/vessel.db`) and initializes the schema (including `PRAGMA synchronous = FULL` and `meta.schema_version = 1`). `--provider memory|cloudflare` and `--cloudflare-config PATH` choose the edge provider used by `apply` (default `memory`). It removes an existing socket path if present before listening (backlog 16), then accepts connections sequentially, handling one request/response per connection and closing it.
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
| `observer` | `status`, `servers.list`, `routes.list`, `job.get`, `logs`, `history` | — |
| `deployment_agent` | those reads + `plan.create`, `deploy`, `rollback` | not `production` (plan/deploy/rollback) |
| `production_ci` | those reads + `deploy`, `rollback` | no plan/apply; placements must already exist; production requires an image digest |
| `edge_operator` | those reads + `plan.create`, `apply` | — |
| `administrator` | everything | — |

Denied calls return `{"ok":false,...,"error_code":"forbidden","error_message":"role '<role>' cannot ..."}`. Ops that mutate policy/state check the matrix inside the operation as well (`plan.create`, `apply`, `deploy`, `rollback`), so a direct RPC call cannot bypass role checks. RPC dispatch checks the role **before** decoding payloads for those ops, so an unauthorized caller always receives `forbidden` rather than a payload validation error.

## Protocol

One request per line, one response per line (NDJSON). Maximum frame size is 64 KiB (`vessel.rpc.MAX_FRAME_BYTES`); larger or empty frames are rejected (`bad_request`).

**Request** (`vessel.rpc.Request`):

| Field | Default | Meaning |
|---|---|---|
| `v` | `1` | protocol version; anything else → `bad_request` (`unsupported protocol version <v>`) |
| `id` | `""` | correlation id echoed in the response |
| `op` | required | operation name (see table) |
| `payload` | `""` | JSON-encoded op request as a **string** (e.g. `"{\"plan_id\":1}"`) |

**Response** (`vessel.rpc.Response`):

```json
{"v":1,"id":"r1","ok":true,"result":"<JSON string>","error_code":"","error_message":""}
```

On failure `ok` is `false`, `result` is `""`, and `error_code` / `error_message` carry the error detail. Error codes match the CLI error taxonomy: `bad_request`, `not_found`, `conflict`, `forbidden`, `storage`, `execution`, `unsupported`.

### Operations

| `op` | Payload struct (JSON inside `payload`) | `result` | Notes |
|---|---|---|---|
| `status` | ignored | `StatusInfo`: `schema_version, servers, placements, releases, routes, jobs, plans` | observer+ |
| `servers.list` | ignored | `{"servers":[ServerRow...]}` (`alias, ssh, arch, generation`) | observer+ |
| `routes.list` | optional `RoutesFilter {server="", project=""}` (empty payload = no filter) | `{"routes":[RouteRow...]}` | observer+ |
| `job.get` | `JobIdRequest {id: i64}` | `JobRow` | observer+ |
| `logs` | `WorkloadQuery {server, project="", environment="production", workload}` | `{"workload":"...","jobs":[JobRow...]}` | observer+; resolves project from placement |
| `history` | `WorkloadQuery` | `{"workload":"...","releases":[ReleaseRow...]}` | observer+ |
| `plan.create` | `CreatePlanRequest {manifest: Manifest, inventory: Inventory, server="", ttl_s=3600}` | `CreatePlanResult {plan_id, hash, generation, expires_at, actions}` | role and environment checked in `plan.create`; payload embeds manifest + inventory so keep it under 64 KiB |
| `apply` | `ApplyRequest {plan_id: i64}` | `ApplyResult {plan_id, server, generation, routes}` | role checked before payload decode; uses the edge provider selected when the daemon started |
| `deploy` | `DeployRequest {server, project="", environment="production", workload, image, idempotency_key="", request_id=""}` | `JobRow` | policy + pipeline; production requires digest; job `failed` still returns `ok:true` with the job row |
| `rollback` | `RollbackRequest {server, project="", environment="production", workload, to_release, dry_run=false, idempotency_key="", request_id=""}` | `RollbackOutcome` | policy + pipeline; role checked before payload decode |
| `audit.list` | ignored | `{"events":[EventRow...]}` | administrator only (`observer`/others get `forbidden`); mirrors `vessel audit list` |
| any other | — | — | `bad_request`: `unknown op '<op>'` |

Request/response examples:

```sh
printf '{"v":1,"id":"r1","op":"status"}\n' | vessel rpc --socket /run/vessel/daemon.sock
# {"v":1,"id":"r1","ok":true,"result":"{\"schema_version\":1,\"servers\":1,\"placements\":1,\"releases\":0,\"routes\":1,\"jobs\":0,\"plans\":1}","error_code":"","error_message":""}

printf '{"v":1,"id":"r2","op":"routes.list","payload":"{\\"server\\":\\"hel-1\\"}"}\n' | vessel rpc --socket /run/vessel/daemon.sock

printf '{"v":1,"id":"r3","op":"deploy","payload":"{\\"server\\":\\"hel-1\\",\\"project\\":\\"shop\\",\\"environment\\":\\"production\\",\\"workload\\":\\"api\\",\\"image\\":\\"ghcr.io/owner/api@sha256:...\\"}"}\n' | vessel rpc --socket /run/vessel/daemon.sock
```

### Frame handling and failures

- `vessel daemon` reads socket chunks until `\n` or EOF; if accumulated bytes exceed 64 KiB → response `bad_request`/`frame too large`; empty line → `bad_request`/`empty frame`; invalid JSON → `bad_request`/`invalid JSON input` with `id: ""`. Reads use a non-blocking poll loop with a 10 s per-connection deadline (`READ_TIMEOUT_NS`, 10 ms steps): a stalled client receives `execution`/`connection read timed out` and the socket is restored to blocking before the connection closes.
- `vessel rpc` reads stdin the same way before connecting: oversized/empty/malformed stdin fails with the standard CLI error envelope and exit code `2`. Connection failures → envelope `storage`/`cannot connect to daemon socket '<path>'`, exit `2`. A daemon-level response (including `ok:false`) is printed verbatim with exit `0`; inspect `ok`/`error_code` in the JSON.
- The daemon handles one connection at a time; keep the socket local (Unix only) and permission-restricted to approved principals via the directory/group/umask setup below. A client that sends nothing is bounded by the 10 s read timeout; a slow client can still delay the next connection by up to that timeout.

## Host wiring

The design intent (see also [Deployment and releases](deployment.md)):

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
- The daemon defaults to the deterministic `memory` edge provider; `--provider cloudflare --cloudflare-config PATH` switches RPC `apply` to the fixed-argv `curl` adapter (Access apps/policies + proxied DNS records; tunnel ingress mappings are pre-provisioned). The adapter is covered by fake-runner unit tests only; no live Cloudflare API flow has been exercised ([Deployment and releases](deployment.md#cloudflare-edge-provider)).
- Sequential connection handling keeps the MVP simple; reads are timeout-bounded (10 s), but connection handling is still serial. Concurrency/locking hardening is deferred (jobs are serialized by design for a placement; the DB itself is single-writer via `sql.sqlite`).

Troubleshooting RPC errors: see [Troubleshooting](troubleshooting.md#daemon-and-rpc).
