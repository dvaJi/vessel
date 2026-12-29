# CLI reference

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

`vessel` is one native binary. This page documents the local CLI commands (`vessel <command>`). Remote agents use `vessel rpc` / `vessel daemon`; see [Daemon and RPC](daemon-rpc.md).

## Conventions

- **Output:** every local command writes JSON to stdout (one JSON document plus newline). `--json` is accepted for compatibility but does not change output. The [short commands](remote.md) for a server that you logged in to are the exception: they print text, and JSON with `--json`. `vessel help`, `--help` and `-h` print plain-text usage.
- **Errors:** `{"ok":false,"error":{"code":"<code>","message":"..."}}` with exit code `2`. Codes: `bad_request`, `not_found`, `conflict`, `forbidden`, `storage`, `execution`, `unsupported`. Usage mistakes (missing/unknown flag, unknown command or subcommand) are `bad_request`.
- **Deploy/rollback outcome:** a deployment or rollback that executes and fails prints its **job JSON** (or rollback outcome JSON) and exits `1`. Policy/validation errors (before side effects) still exit `2` with the error envelope.
- **Flags:** `--flag value` pairs may appear before, between or after positional words. Unknown flags fail with `bad_request`. `--dry-run`, `--json`, `--help`/`-h` take no value.
- **Defaults:** `--db .vessel/vessel.db`, `--inventory vessel-inventory.json`, `--state-dir .vessel/data`, `--socket /run/vessel/daemon.sock`, `--provider memory`, `--cloudflare-config /etc/vessel/cloudflare-curl.conf`.
- **Local identity:** local CLI commands run as principal `operator`, role `administrator`, and initialize the SQLite schema automatically on first use (setting `PRAGMA synchronous = FULL` and `meta.schema_version = 7`; a newer DB schema is refused with `unsupported`). The local DB must be writable by the invoking user (`vessel rpc` is the DB-free alternative for remote principals).
- **Environment default:** `--env` defaults to `production` for `deploy`, `rollback`, `stop`, `start`, `remove`, `logs`, `history` (and `--env` is not a `plan` flag; the manifest carries `environment`). If your placement is `staging`, pass `--env staging` to those commands.
- **Project resolution:** `deploy`, `rollback`, `stop`, `start`, `remove`, `logs`, `history` resolve the project from an existing placement by `(server, environment, workload)`. If exactly one matches it is selected; if several match, pass `--project NAME`.

## Commands

| Command | Purpose | Needs DB? | Roles (RPC) |
|---|---|---|---|
| `server add` / `server list` | Edit or show `vessel-inventory.json` | no | local only |
| `zone add` | Register a Cloudflare zone in the inventory | no | local only |
| `fleet status` | Probe servers from the inventory via `ssh` | no | observer+ (`fleet.status`) |
| `status` | Control DB counters | yes | observer+ |
| `app list` / `app new` | List the [ready-made apps](apps.md), or write a manifest for one | no | local only |
| `plan` | Validate a manifest + inventory, store a plan | yes | deployment_agent (non-prod), edge_operator, administrator |
| `apply` | Apply a stored plan (routes + placements) | yes | edge_operator, administrator |
| `routes list` | Show route records | yes | observer+ |
| `deploy` | Deploy an image to an existing placement | yes | deployment_agent (non-prod), production_ci, administrator |
| `build` | [Build](builds.md) an app from its repository and deploy it | yes | same as `deploy` |
| `builds list`, `builds log` | What was built, and the output of a build | yes | observer+; `log`: deployment_agent (non-prod), administrator |
| `builds auto` | Build every new commit, or stop that | yes | deployment_agent (non-prod), administrator |
| `builds limits` | Memory, processors, time and cache for builds | yes | read: observer+; change: administrator |
| `previews list` | [Previews](previews.md) of an app's pull requests | yes | observer+ |
| `previews remove` | Take one down until its next commit | yes | deployment_agent, administrator |
| `previews approve` | Allow one commit of a fork | yes | administrator |
| `usage` | What the server and its apps [use](monitoring.md), and what is wrong right now | yes | observer+ |
| `alerts list` | [Channels](monitoring.md) that get a message about problems | yes | observer+ |
| `alerts set`, `test`, `remove` | Change them, or send a message now | yes | administrator |
| `registry add`, `list`, `remove` | [Logins for private registries](compose.md#private-registries); the password is standard input | yes | administrator |
| `cloudflare connect`, `disconnect` | The server's [connection to Cloudflare](domains.md) | yes | administrator |
| `cloudflare status` | Whether it is connected, and its domains | yes | observer+ |
| `github connect`, `disconnect`, `repos`, `branches` | The server's connection to GitHub | yes | administrator |
| `github status` | Whether it is connected | yes | observer+ |
| `rollback` | Restore a prior release (dry-run or real) | yes | same as `deploy` |
| `stop`, `start` | Stop an app until it is started or deployed; start it again | yes | job JSON; exit `1` if it failed |
| `remove` | Remove an app or database, by default without its volume | yes | same as `stop` |
| `proxy run` | The proxy process, for updates without a gap | no | local only |
| `proxy enable`, `disable`, `status` | Let deploys use the proxy, or show what it serves | yes | local only |
| `job get` | Show one job with stage/result/output | yes | observer+ |
| `logs` | Recent jobs (with outputs) for a workload | yes | observer+ |
| `history` | Releases for a workload, newest first | yes | observer+ |
| `login`, `logins`, `use`, `logout`, `whoami` | Servers to use [from your computer](remote.md) | no | any |
| `ps`, `up`, `env`, `jobs`, `restart`, `run`, `tasks`, `terminal` | Short commands for the server that you logged in to | no | like the operation behind it |
| `access add`, `list`, `remove` | Let a [person](remote.md#let-yourself-in) in over SSH | yes | root on the server |
| `principal list`, `principal remove` | Show the daemon's principals, or remove one | yes | local only |
| `principal add` | Register a daemon principal (`uid` → role) | yes | local only |
| `vars list` | Variables with their value, secrets without, and what waits for a deploy | yes | observer+ |
| `vars set`, `import`, `unset` | Change variables | yes | deployment_agent (non-prod), administrator |
| `secrets set`, `import`, `unset` | Change secrets | yes | deployment_agent (non-prod), administrator |
| `db list` | Databases of a server | yes | observer+ |
| `db create` | Create a [database](databases.md) and start it | yes | administrator |
| `db connect` | Store a database's address as a secret of an app | yes | deployment_agent (non-prod), administrator |
| `backup list`, `backup target list` | Backups and schedules, or buckets | yes | observer+ |
| `backup run`, `backup schedule` | Back up now, or regularly | yes | deployment_agent (non-prod), administrator |
| `backup target add`, `remove` | Connect or forget a bucket | yes | administrator |
| `restore` | Replace the data of a database, or of an app that uses SQLite, with a backup | yes | administrator |
| `secrets sync` | Decrypt unique manifest secrets via fixed-argv `sops --decrypt --output` | no | local only |
| `version` | Version of this binary and of the database it uses | no | local only |
| `update`, `update auto` | Replace this binary with a [release](deployment.md#upgrade), once or every day | no | local only |
| `audit list` | Export the audit event table as JSON | yes | administrator (`audit.list`) |
| `rpc` | Stdin/stdout bridge to a daemon socket | no | daemon-enforced |
| `mcp` | [MCP server](mcp.md) for assistants on stdin/stdout | no | role of the OS user, via the daemon |
| `ui` | Serve the read-only [web page](ui.md) on `127.0.0.1` | no | role of the OS user, via the daemon |
| `panel run` | Serve the [panel](panel.md) on `127.0.0.1` | its own | role of the person who signed in, via the daemons |
| `panel user add`, `reset`, `remove`, `list` | Manage the people of the panel | its own | local only |
| `daemon` | Serve the control-plane Unix socket | yes | — |
| `help` / `--help` / `-h` | Usage text | no | — |

## Command reference

### `vessel server add ALIAS --ssh HOST [--arch amd64|arm64] [--labels a,b] [--inventory PATH]`

Adds or updates a server in the inventory file (creates it if missing) and prints the whole inventory.

- `ALIAS` must be a lowercase slug (`a-z 0-9 - _`, max 63, not starting with `-`).
- `HOST` must pass `valid_ssh_host` (letters, digits, `.`, `-`, `_`, `:`, `@`, max 253, no leading `-`).
- `--arch` defaults to `amd64`; only `amd64` and `arm64` are accepted.
- `--labels` is a comma-separated list; whitespace is trimmed.

Response:

```json
{"version":1,"servers":[{"alias":"hel-1","ssh":"ssh-hel.example.net","arch":"arm64","labels":["hetzner"]}],"zones":[]}
```

### `vessel server list [--inventory PATH]`

Prints the inventory JSON as-is (empty inventory if the file does not exist).

### `vessel zone add NAME [--account ID] [--inventory PATH]`

Registers or updates a zone in the inventory; `NAME` must be a lowercase hostname (`valid_hostname`). Prints the inventory. The inventory JSON also accepts optional `zone_id` on zones and `tunnel_id` on servers for the Cloudflare provider (edit those fields directly; see [Manifests and Compose](manifest.md#inventory)).

### `vessel app list`

Prints `{"apps":[{"name","title","version","about","suggested_exposure","host_port","secrets","notes"}]}`.

### `vessel app new NAME --server ALIAS --host HOSTNAME --exposure public|access [--project NAME] [--env ENV] [--port N] [--file PATH]`

Writes a manifest for a [ready-made app](apps.md) and prints `{"app","version","file","steps","notes","manifest"}`. `steps` are the shell commands that bring the app up, in order. Nothing is planned, deployed or sent anywhere.

- `--project` defaults to the app's name, `--env` to `production`, `--port` to the app's own port on `127.0.0.1`, `--file` to `<project>.json`.
- An existing file is never replaced (`conflict`). An unknown `NAME` is `not_found` and lists the available ones.
- The server and the zone are checked by `vessel plan`, not here.

### `vessel fleet status [--inventory PATH]`

For each server in the inventory, runs the fixed argv `ssh -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=yes <ssh> vessel status` (15 s timeout). The output shape is:

```json
{"servers":[{"alias":"hel-1","status":"online","detail":"..."},{"alias":"home-1","status":"unknown","detail":"timeout"}],"partial":true}
```

- `online`: the remote command exited 0 (`detail` is its stdout, expected to be the remote `vessel status` JSON).
- `unknown`: unreachable, timeout, or a connection failure (`detail`: `timeout` / `unreachable` / process error). `partial` is `true` when any server is `unknown`.
- The command exits `0` even when results are partial; inspect `partial` and each status.

### `vessel status`

Prints the control DB schema version and counters:

```json
{"schema_version":7,"servers":1,"placements":3,"releases":0,"routes":2,"jobs":0,"plans":1}
```

### `vessel plan --file MANIFEST.json [--server ALIAS] [--inventory PATH]`

Reads and decodes the manifest, validates it against the inventory and existing routes, stores a plan and prints:

```json
{
  "plan_id": 1,
  "hash": "15629541359390078300",
  "generation": 0,
  "expires_at": 1798053691277809400,
  "actions": [
    {"kind":"placement","target":"api","detail":"place on hel-1"},
    {"kind":"route","target":"api.example.com","detail":"public route to api:8080 in zone example.com"},
    {"kind":"access","target":"admin.example.org","detail":"provision Access protection before DNS for admin"}
  ]
}
```

- `--server` must match the manifest's `destination`; when omitted, `destination` is used.
- `actions` kinds: `placement` (one per workload), `access` (one per non-skipped `access` route), `route` (one per non-skipped route), `previews`, `unroute` (one per address that the app has now and the manifest no longer names).
- `hash` is FNV-1a of `manifest JSON | server | generation`; `expires_at` is wall-clock nanoseconds (default TTL 3600 s). `generation` is the server generation the plan expects (0 for a new server).
- Re-plan with identical active routes skips those route actions; conflicting ownership/settings fail with `conflict`. Validation failures are `bad_request` with all issues joined by `; `. See [Manifests and Compose](manifest.md).

### `vessel apply --plan PLAN_ID [--provider memory|cloudflare] [--cloudflare-config PATH]`

Applies a pending, non-expired, non-stale plan as principal `operator`/`administrator`. Returns:

```json
{
  "plan_id": 1,
  "server": "hel-1",
  "generation": 1,
  "routes": [
    {"id":1,"host":"api.example.com","path":"/","exposure":"public","project":"shop","environment":"production","workload":"api","server":"hel-1","zone":"example.com","access_app_id":"","dns_record_id":"ensure_dns:api.example.com","state":"active"}
  ]
}
```

- Route provider fields come from the selected edge provider. With the default `memory` provider ids look like `ensure_access:<host>`, `ensure_route:<host>`, `ensure_dns:<host>`.
- **Addresses that a workload no longer names go**, with their DNS record, once the records of all new ones are made. That is before any deploy, and Vessel does not check that `cloudflared` has a rule for the new ones. One that cannot be removed is in `left` as `HOST: reason`; `apply` still succeeds and the next plan for that workload tries again. A workload that the manifest leaves out keeps everything.
- `--provider cloudflare` runs the fixed-argv `curl` adapter for Access apps/policies and proxied CNAME DNS records (`access_app_id` / `dns_record_id` then hold Cloudflare ids). It requires plan metadata sourced from the inventory (`zone.account`, `zone.zone_id`, `server.tunnel_id`); the API token lives in the 0600 `--cloudflare-config` curl config file (`header = "Authorization: Bearer <token>"`). Local route steps are no-ops because ports are bound to loopback and cloudflared ingress mappings are pre-provisioned. Conflicting unmanaged DNS records fail rather than being overwritten. See [Deployment and releases](deployment.md#cloudflare-edge-provider).
- Failure returns `execution` (with `access_only` / `rolled_back` route rows recorded for compensation; see [Architecture](architecture.md)).
- The daemon/RPC path uses the provider selected when the daemon starts (`vessel daemon --provider ...`).

### `vessel routes list [--server ALIAS] [--project NAME]`

Prints `{"routes":[RouteRow...]}` ordered by host. `RouteRow` fields: `id, host, path, exposure, project, environment, workload, server, zone, access_app_id, dns_record_id, state`. Filters are optional exact matches.

### `vessel deploy WORKLOAD --server ALIAS --image IMAGE [--env ENV] [--project NAME] [--idempotency-key KEY] [--request-id ID] [--state-dir DIR]`

Runs the deploy pipeline (see [Architecture](architecture.md)). Requirements:

- a placement must exist for `(server, project, environment, workload)` (create one with `plan` + `apply`);
- `--env production` requires `IMAGE` to contain `@sha256:` (immutable digest); non-production may use tags;
- `--project` may be omitted only when the placement lookup is unambiguous.

Prints the job row:

```json
{"id":1,"principal":"operator","role":"administrator","kind":"deploy","target":"hel-1/shop/production/api",
 "request_id":"req-1","idempotency_key":"k-1","payload_hash":"9465778353439303422",
 "state":"done","stage":"done","result":"{\"release\":1,\"image\":\"...\",\"error\":\"\"}",
 "output":"pull: ok ...\nup: ok ...\nreadiness: ok after 0 retries\n",
 "created_at":0,"updated_at":0}
```

- Exit code `0` when `state` is `done`; `1` when `state` is `failed` (the job JSON still prints; `stage` is the failed step, `result` holds the error).
- The same `--idempotency-key` with the same request returns the stored job (no new release); a different request under the same key fails with `conflict`.
- Job output is clipped to 32 KiB; `pull`, `up` and `readiness` lines include exit code and clipped stdout/stderr; a failure with a previous active release includes a `compensate:` line, or `kept serving` when the old container was never stopped. Without a readiness path the line is `running: ok`. Behind the proxy there are also `switch:` and `remove release N:` lines, and the job ends about 10 seconds after traffic moved.

### `vessel usage` and `vessel alerts`

```sh
vessel usage
vessel alerts list | test NAME | remove NAME
vessel alerts set NAME --kind discord|slack|telegram|ntfy|webhook [--chat ID]   # standard input: the address
```

What they do: [Use and alerts](monitoring.md). `usage` prints `{host, apps, problems}` with `cpu` in thousandths of a core, everything else in bytes and times in nanoseconds; the daemon measures, so without it there are no numbers. `alerts test` exits `1` when the message did not arrive.

### `vessel cloudflare`

```sh
vessel cloudflare connect [--server NAME] [--account ID] [--tunnel ID]   # standard input: a token; empty: the stored one
vessel cloudflare status | disconnect
```

What they do: [Domains with Cloudflare](domains.md). All three print `{connected, account, tunnel_id, tunnel_name, domains, at, by, error, new_key}` and exit `1` when `error` says that something does not work. `--account` is needed when the token reaches several accounts.

On a connected server, `apply`, `remove` and `daemon` need no `--provider`. `--provider memory` still asks nobody.

### `vessel build`, `vessel builds` and `vessel github`

```sh
vessel github connect [--app-id ID] [--api URL]               # standard input: a token, or the App's private key
vessel github status | disconnect | repos | branches OWNER/NAME

vessel build WORKLOAD --server ALIAS [--env ENV] [--project NAME] [--commit SHA] [--no-cache] [--idempotency-key KEY]
vessel builds list WORKLOAD --server ALIAS [--env ENV] [--project NAME]
vessel builds log JOB_ID
vessel builds auto WORKLOAD on|off --server ALIAS [--env ENV] [--project NAME]
vessel builds limits [--memory 2g] [--cpus N] [--minutes 45] [--cache 10g]
```

What they do: [Builds from GitHub](builds.md).

- `build` waits for the build and the deploy, prints `{"build":JobRow,"deploy":JobRow}` and exits `1` when one of them failed. `deploy` is `null` when the build failed.
- Vessel's own steps are in the job's `output`. What the build printed is in `builds log`: the last 256 KB, kept for the last 30 builds.
- `builds list` prints `{git, builds, watch, stale}`. `watch` is the last look at the branch, `stale` names values for the build that changed since.
- `builds limits` without options shows the limits. `--cpus 0` is no limit.

### `vessel previews`

```sh
vessel previews list WORKLOAD --server ALIAS [--env ENV] [--project NAME]
vessel previews approve WORKLOAD PR COMMIT --server ALIAS [--env ENV] [--project NAME]
vessel previews remove WORKLOAD PR --server ALIAS [--env ENV] [--project NAME]
```

`WORKLOAD` and `--env` name the app, not the preview. All three print `{spec, previews, checked_at, error}`; `error` says why GitHub could not be asked. The `status` of a preview is `approval`, `waiting`, `building`, `running`, `failed`, `closing` or `stopped`. `approve` and `remove` only note what you want; the daemon does it within a minute. See [Previews of pull requests](previews.md).

### `vessel rollback WORKLOAD --server ALIAS --to RELEASE_ID [--env ENV] [--project NAME] [--dry-run] [--idempotency-key KEY] [--request-id ID]`

Validates the target release and either returns a dry-run plan (`dry_run: true`, `job_id: 0`, `state: "planned"`) or executes the rollback and returns:

```json
{"dry_run":false,"job_id":3,"state":"done","stage":"done","from_release":2,"to_release":1,
 "steps":[{"step":"compose-up","detail":"activate release 1: state/releases/1/compose.yaml"},
          {"step":"readiness","detail":"probe /"}]}
```

- Rejects a target that belongs to another placement, is `failed`, or is already active (`conflict`).
- A failed rollback prints `state: "failed"`, `stage: "readiness"`/`"compose-up"` and exits `1`; the active release stays unchanged (compensation runs the current active Compose file).
- `--dry-run` does not write the DB or run Docker.

### `vessel stop`, `vessel start` and `vessel remove`

```sh
vessel stop web --server hel-1 --project shop --env staging
vessel start web --server hel-1 --project shop --env staging
vessel remove web --server hel-1 --project shop --env staging --provider cloudflare
```

They work for apps and databases, and print the job. [Stop and remove](panel.md#stop-and-remove) says what goes and what stays.

- `--delete-data` on `remove` also deletes the volume and the app's own variables and secrets.
- An address that was made at Cloudflare needs `--provider cloudflare`, and `--cloudflare-config` if the file is not in its usual place. Without it `remove` refuses and changes nothing.
- A preview is removed with `vessel previews remove`.
- If `remove` failed, run it again.

### `vessel proxy run [--state-dir DIR]`

The proxy process for updates without a gap. Runs until it is stopped, opens no database, prints `{"ok":true,"message":"proxy ready",...}` when it listens, and exits 2 when it cannot start. Run it as a service; see [Updates without a gap](deployment.md#updates-without-a-gap).

### `vessel proxy enable [--state-dir DIR]` / `vessel proxy disable` / `vessel proxy status`

`enable` lets later deploys use the running proxy. `--state-dir` must be absolute and the same for the daemon, the proxy and this command. All three print:

```json
{"enabled":true,"dir":"/var/lib/vessel/state/proxy",
 "apps":[{"target":"hel-1/shop/production/api","release":12,"listen_port":8080,"upstream_port":20012}]}
```

`apps` are the releases that traffic goes to through the proxy. `disable` affects later deploys; stop the service once `apps` is empty. Not available over RPC.

### `vessel job get JOB_ID`

Prints the `JobRow` JSON or fails with `not_found`.

### `vessel logs WORKLOAD --server ALIAS [--env ENV] [--project NAME]`

Resolves the placement's project and prints:

```json
{"workload":"api","jobs":[JobRow...]}
```

Newest 20 jobs for target `<server>/<project>/<env>/<workload>`, newest first, including outputs.

### `vessel history WORKLOAD --server ALIAS [--env ENV] [--project NAME]`

Prints `{"workload":"api","releases":[ReleaseRow...]}` newest first. `ReleaseRow` fields: `id, server, project, environment, workload, image, config_hash, compose_path, state, created_at, prev_release`.

### `vessel principal add NAME --role ROLE --uid UID`

Registers/updates a daemon principal (used by RPC identity resolution) and prints `{"name":"...","role":"...","uid":0}`. Roles: `observer`, `deployment_agent`, `production_ci`, `edge_operator`, `administrator`, and `panel` for the [panel](panel.md). Names cannot start with `panel/`. `--uid` may be omitted (stored as `-1`, matches no local user). See [Daemon and RPC](daemon-rpc.md).

### `vessel vars` and `vessel secrets`

```sh
AT="--server hel-1 --project shop --env production"
vessel vars set LOG_LEVEL=info REGION=eu $AT          # for every workload of the environment
vessel vars set LOG_LEVEL=debug $AT --workload api    # only for this one, and it wins
vessel secrets set DATABASE_URL $AT < url.txt         # the value comes from standard input
vessel secrets import --file .env $AT                 # a whole .env file; - reads standard input
vessel vars import --file app.env $AT
vessel vars list $AT
vessel vars unset REGION $AT
vessel secrets unset DATABASE_URL $AT
```

What they are and how they reach a container: [Variables and secrets](deployment.md#variables-and-secrets).

- `--env` defaults to `production`. With `--workload`, that workload has to exist.
- Names are letters, digits and `_`, not starting with a digit. A value may have 32 KiB and one command 200 names. All of them are stored, or none.
- A secret is never taken from an argument, because arguments show up in `ps` and in the shell's history. One line break at the end of the input is dropped.
- In a `.env` file, `export`, comments, quotes and values over several lines work as usual. `$NAME` is kept as it is, not filled in. An error names the line, never its text.
- A variable cannot replace a secret of the same name and level: unset the secret first. The other way round works.

`set`, `import` and `unset` print what changed and which workloads need a deploy to get it. `new_key` is set by the first secret of a server: the path of the key that you have to back up.

```json
{"changed":["DATABASE_URL"],"redeploy_needed":[{"workload":"api","release":7,"names":["DATABASE_URL"]}],"new_key":"/var/lib/vessel/state/keys/age.key"}
```

`vars list` prints `{"settings":[{"name","workload","secret","value","updated_at","updated_by"}...],"redeploy_needed":[...]}`. `value` is always empty for a secret, and an empty `workload` means the whole environment.

### `vessel db`, `vessel backup` and `vessel restore`

```sh
vessel db create postgres|mysql|mongodb|valkey NAME --server ALIAS --project NAME [--env ENV] [--memory 512m]
vessel db connect NAME --to WORKLOAD --server ALIAS --project NAME [--env ENV] [--as DATABASE_URL] [--replace]
vessel db list [--server ALIAS]

vessel backup target add NAME --server ALIAS --bucket BUCKET --access-key ID [--path DIR]
       (--account ID | --region REGION | --endpoint URL)      # secret key on standard input
vessel backup target list [--server ALIAS]
vessel backup target remove NAME --server ALIAS               # the bucket and its backups stay
vessel backup schedule NAME --server ALIAS --project NAME [--env ENV] --every 6h|daily|weekly|off
       [--at HOUR] [--weekday 0-6] [--keep DAILY,WEEKLY,MONTHLY] [--target NAME]
vessel backup run NAME --server ALIAS --project NAME [--env ENV] [--target NAME]
vessel backup list [--server ALIAS]

vessel restore BACKUP_ID --into NAME --server ALIAS --project NAME [--env ENV] [--no-safety-backup]
```

What they do and what to keep safe: [Databases and backups](databases.md).

- `db create` prints `{"job":JobRow,"new_key":"..."}`, `backup target add` prints `{"job":JobRow,"password":"...","new_key":"..."}`. `password` is only set when Vessel made it, and is not shown again.
- `backup run` and `restore` print their job. All four wait for the job and exit `1` when it failed.
- `backup target add` reads the secret access key from the first line of standard input, and the password of an existing repository from the second.
- `BACKUP_ID` is an id from `backup list`, or its first eight characters or more.
- `--target` is only needed when the server has several buckets. Hours and weekdays are in UTC.
- On a server with a daemon, use the daemon's `--db`, `--state-dir` and user, [like this](databases.md#create-one). A schedule in another database never runs.

### `vessel secrets sync --file MANIFEST.json --source DIR [--base DIR] [--dry-run]`

Decrypts each unique secret declared in the manifest into `/etc/vessel/secrets/<project>/<environment>/<NAME>` (or `--base DIR`) using fixed argv `sops --decrypt --output <dest> <source>`. Expected encrypted sources: `<source>/<project>/<environment>/<NAME>.sops.yaml`. Missing source files are reported as failures; `--dry-run` checks sources and lists planned names without running `sops` or creating directories. SOPS/age keys stay in the host's standard sops/age configuration.

Output:

```json
{"project":"shop","environment":"production","base":"/etc/vessel/secrets","dry_run":false,"planned":[],"synced":["DATABASE_URL"],"failed":[{"name":"API_KEY","error":"sops exit 1: failed to get the data key"}]}
```

Exit code `1` when `failed` is non-empty (the JSON is still printed); otherwise `0`. `--source` or `--file` missing is `bad_request` (exit `2`).

### `vessel audit list [--json]`

Exports all audit events (`plan.create`, `apply`, `deploy`, `rollback`, `settings.set`, `settings.unset`, `backup`, `restore`, ...) newest-last as `{"events":[EventRow...]}`. `EventRow` fields: `id, at, principal, role, action, target, outcome, detail`. Local CLI runs as administrator; over RPC the op is `audit.list` and is restricted to `administrator` (`observer` gets `forbidden`). Use it to copy the audit trail off-host for retention.

### `vessel rpc [--socket PATH]`

Reads one JSON request line (bounded to 64 KiB) from stdin, connects to the daemon socket, prints the daemon's response line to stdout. It opens no database and needs only stdio + the socket. A bridge-level failure (cannot connect, oversized/empty frame) prints the standard error envelope and exits `2`; a daemon response (even `ok:false`) is printed as-is with exit `0`. Protocol details: [Daemon and RPC](daemon-rpc.md).

### `vessel mcp [--socket PATH] [--read-only]`

Serves the Model Context Protocol on stdin/stdout until stdin closes, then exits `0`. It opens no database. `--read-only` leaves out the tools that change something. Linux/macOS only. See [MCP server](mcp.md).

### `vessel ui [--port N] [--socket PATH]`

Serves a read-only web page on `127.0.0.1` (default port 7780) and prints `{"ok":true,"url":"..."}`. It opens no database. Linux/macOS only. See [Web page](ui.md).

### `vessel panel run [--dir DIR] [--port N] [--socket PATH] [--public-url URL] [--access-team TEAM --access-aud AUD]`

Serves the [panel](panel.md) on `127.0.0.1` (default port 7781) and prints `{"ok":true,"url":"..."}`. `DIR` (default `.vessel/panel`) holds its database, SSH key and pinned host keys; it is made private (`0700`). `--socket` is the daemon of this machine. `--access-team` and `--access-aud` need `--public-url`. Linux/macOS only.

### `vessel panel user add NAME --role ROLE [--email ADDRESS] [--dir DIR]`

Adds a person with the role `administrator`, `deployment_agent` or `observer` and prints a link for choosing a password: `{"name":"alice","link":"http://127.0.0.1:7781/#link=...","note":"..."}`. `reset NAME` makes a new link, `remove NAME` ends the person's access, `list` shows everybody. Use the same `--dir` as `panel run`, as the same OS user.

### `vessel panel server add NAME [--arch amd64|arm64] [--dir DIR]`

Adds the machine that the panel runs on: `{"name":"hel-1","added":true}`. If the panel has it already, `added` is `false` and `name` the name it has. Other machines are added on the Servers page, because somebody has to compare their host key.

### `vessel daemon [--socket PATH] [--state-dir DIR] [--provider memory|cloudflare] [--cloudflare-config PATH]`

Serves the Unix-socket RPC endpoint (Linux/macOS only; Windows fails with `unsupported`) using the `--db` control database. It removes a stale socket path before listening, dispatches requests as peer-uid identities (with a 10 s bounded read per connection and a 64 KiB request cap), runs deploys and rollbacks [in the background](daemon-rpc.md#jobs) and runs until killed. The provider selected at startup is used for `apply` requests. Under systemd, set a umask/group so the socket is reachable by the principal users (the socket is peer-uid authenticated, so access can be granted to the principal uids' group; see [Daemon and RPC](daemon-rpc.md) and [Deployment and releases](deployment.md)).

### `vessel setup [NAME] [--install] [--server ALIAS]`

With `--panel-key KEY` the machine gets no panel of its own, and the panel on [another machine](panel.md#more-servers) that has this key may use it. The answer then has `user` and no `link`.

Sets this machine up as a server: the daemon, the [proxy](deployment.md#updates-without-a-gap) and the [panel](panel.md) as systemd services, and this machine in the panel. Linux, as root. [Set up a server](deployment.md#set-up-a-server) says what it does. `NAME` is the first administrator of the panel (default `admin`), `--server` what the panel calls this machine (default its host name).

- `--install` also installs what is missing: Docker with [Docker's own script](https://docs.docker.com/engine/install/ubuntu/#install-using-the-convenience-script), and `curl`, `age`, `openssl` and `ssh` with apt or dnf.
- `--check` only says what is missing. It needs no root.

```json
{"ready":true,"missing":[],"created":["vessel-proxy","vessel","vessel-panel"],"kept":[],"server":"hel-1","person":"admin","link":"http://127.0.0.1:7781/#link=...","tunnel":"ssh -N -L 7781:127.0.0.1:7781 you@this-server"}
```

You can run it again. Services that are there are listed in `kept` and their files stay as they are. `link` is empty once an administrator can sign in; before that you get a new one, and the old one ends.

### `vessel version` / `--version`

`{"version":"0.3.0","schema_version":7}`. `schema_version` is that of the control database.

### `vessel update [--check] [--to v0.2.0] [--restart]`

Replaces this binary with the newest release, or with the one in `--to` (Linux). [Upgrade](deployment.md#upgrade) says what it checks first.

- `--check` only looks: see `update_available`.
- `--restart` also restarts the running systemd services of this binary, except the proxy. It answers `conflict` while the daemon has a job that is not finished.

```json
{"current":"0.2.0","latest":"0.3.0","update_available":true,"updated":true,"path":"/usr/local/bin/vessel","previous":"/usr/local/bin/vessel.old","backups":["/var/lib/vessel/vessel.db.before-update"],"restarted":["vessel.service"],"needs_restart":["vessel-proxy.service"]}
```

It needs to write to the directory of the binary, so use `sudo` for `/usr/local/bin`. `VESSEL_RELEASES_URL` names another place for the releases, with the paths of GitHub (`/latest`, `/download/TAG/FILE`).

### `vessel update auto on|off|status`

Adds or removes the systemd timer `vessel-update.timer`, which runs `vessel update --restart` once a day. Needs root, and a binary that belongs to root.

### `vessel help` / `--help` / `-h`

Prints usage text (no database touched).

## Flag summary

| Flag | Applies to | Meaning |
|---|---|---|
| `--db PATH` | all DB commands, `daemon` | SQLite control DB path (default `.vessel/vessel.db`) |
| `--inventory PATH` | `server`, `zone`, `fleet status`, `plan` | inventory JSON path (default `vessel-inventory.json`) |
| `--state-dir DIR` | `deploy`, `rollback`, `daemon`, `proxy run`, `proxy enable`, `secrets`, `db`, `backup`, `restore` | root of the release Compose files and the key for secrets (default `.vessel/data`) |
| `--workload NAME` | `vars`, `secrets` | only this workload instead of the whole environment |
| `--build` | `vars`, `secrets` (`set`, `import`, `unset`) | for [building](builds.md#variables-and-secrets-for-the-build) the workload instead of running it |
| `--commit SHA`, `--no-cache` | `build` | another commit of the branch; run every step again |
| `--app-id ID`, `--api URL` | `github connect` | an App instead of a token; GitHub Enterprise Server |
| `--server ALIAS` | `db`, `backup`, `restore`, `app new`, `plan`, `deploy`, `rollback`, `stop`, `start`, `remove`, `logs`, `history`, `routes list`, `vars`, `secrets` | server alias / destination |
| `--project NAME` | `db`, `backup`, `restore`, `app new`, `deploy`, `rollback`, `stop`, `start`, `remove`, `logs`, `history`, `routes list`, `vars`, `secrets` | project name / disambiguation / filter; required for `vars` and `secrets` |
| `--env ENV` | `db`, `backup`, `restore`, `app new`, `deploy`, `rollback`, `stop`, `start`, `remove`, `logs`, `history`, `vars`, `secrets` | environment (default `production`) |
| `--image IMAGE` | `deploy` | image reference (`name@sha256:...` required for production) |
| `--ssh HOST` | `server add` | SSH destination hostname |
| `--arch amd64\|arm64` | `server add` | server architecture (default `amd64`) |
| `--labels a,b` | `server add` | comma-separated labels |
| `--account ID` | `zone add` | Cloudflare account identifier (syndicated into plan metadata) |
| `--account ID` | `backup target add` | Cloudflare account of an R2 bucket |
| `--file PATH` | `app new`, `plan`, `secrets sync`, `vars import`, `secrets import` | manifest JSON path, or a `.env` file for `import` (required, except for `app new`) |
| `--host HOSTNAME` | `app new` | public hostname of the app (required) |
| `--exposure public\|access` | `app new` | exposure of its route (required) |
| `--source DIR` | `secrets sync` | directory containing `<project>/<environment>/<NAME>.sops.yaml` (required) |
| `--base DIR` | `secrets sync` | decrypted secret output root (default `/etc/vessel/secrets`) |
| `--provider memory\|cloudflare` | `apply`, `daemon` | edge provider (default `memory`) |
| `--cloudflare-config PATH` | `apply`, `daemon` | curl config holding the Cloudflare API token (default `/etc/vessel/cloudflare-curl.conf`) |
| `--plan ID` | `apply` | plan id (required) |
| `--to RELEASE_ID` | `rollback` | target release id (required) |
| `--to TAG` | `update` | this release instead of the newest |
| `--check`, `--restart` | `update` | only look; restart the services too |
| `--to WORKLOAD` | `db connect` | app that gets the address (required) |
| `--delete-data` | `remove` | also delete the volume and the app's own variables and secrets |
| `--dry-run` | `rollback`, `secrets sync` | plan only / check sources without side effects |
| `--idempotency-key KEY` | `deploy`, `rollback` | replay-safe key bound to payload hash |
| `--request-id ID` | `deploy`, `rollback` | stored with the job for correlation |
| `--role ROLE` / `--uid UID` | `principal add`, `access add` (`--role` also `panel user add`) | role and local uid |
| `--on NAME` | [short commands](remote.md) | a server other than the current one |
| `--lines N` | `logs` | how many lines |
| `--follow` | `logs` | goes on with new lines, on a server that you logged in to |
| `-- WORDS...` | `run` | everything after it is the command |
| `--yes` | `remove` | needed on a server that you logged in to |
| `--dir DIR` | `panel` | the panel's own directory (default `.vessel/panel`) |
| `--email ADDRESS` | `panel user add` | the person's address at Cloudflare Access |
| `--public-url URL` | `panel run` | `https://` address that people use, when it is not `127.0.0.1` |
| `--access-team TEAM` / `--access-aud AUD` | `panel run` | sign-in with Cloudflare Access |
| `--port N` | `ui`, `panel run`, `app new` | port on `127.0.0.1` (default `7780` for `ui`, `7781` for `panel run`, the app's own for `app new`) |
| `--read-only` | `mcp` | only offer tools that change nothing |
| `--socket PATH` | `rpc`, `mcp`, `ui`, `panel run`, `daemon` | Unix socket path (default `/run/vessel/daemon.sock`) |
| `--json` | all | accepted no-op (output is always JSON) |

Related: [Manifests and Compose](manifest.md) for input schemas, [Daemon and RPC](daemon-rpc.md) for the remote protocol, [Troubleshooting](troubleshooting.md) for error fixes.
