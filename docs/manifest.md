# Manifests, inventory and generated Compose

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Vessel uses two JSON documents plus a generated Compose file per release:

1. **Inventory** (`vessel-inventory.json`, tracked in private Git, no secrets): servers and owned zones.
2. **Manifest** (`vessel.json`, per project/environment): workloads and routes for one destination.
3. **Generated Compose** (`<state-dir>/releases/<release-id>/compose.yaml`): deterministic, usable with plain `docker compose` (see [Manual escape path](escape.md)).

JSON decoding uses Blood's `@derive(std.Json)`: missing fields with initializers (or `Option<T>` fields) take their defaults, unknown fields are ignored, and missing required fields or wrong types return `{"ok":false,"error":{"code":"bad_request","message":"invalid JSON input"}}`.

## Inventory (`vessel-inventory.json`)

```json
{
  "version": 1,
  "servers": [
    {"alias": "hel-1", "ssh": "ssh-hel.example.net", "arch": "arm64", "labels": ["hetzner"], "tunnel_id": "tun-1"},
    {"alias": "home-1", "ssh": "ssh-home.example.net", "arch": "amd64"}
  ],
  "zones": [
    {"name": "example.com", "account": "acct-1", "zone_id": "zone-1"},
    {"name": "example.org", "account": "acct-1"}
  ]
}
```

| Field | Required | Default | Rules |
|---|---|---|---|
| `version` | no | `1` | Must be `1` |
| `servers[].alias` | yes | — | lowercase slug `a-z 0-9 - _`, ≤ 63 chars, not starting with `-` |
| `servers[].ssh` | yes | — | `valid_ssh_host`: letters, digits, `.`, `-`, `_`, `:`, `@`; ≤ 253 chars; not starting with `-` (prevents ssh option injection) |
| `servers[].arch` | no | `"amd64"` | `amd64` or `arm64` |
| `servers[].labels` | no | `[]` | free-form strings stored in the inventory |
| `servers[].tunnel_id` | no | `""` | Cloudflare Tunnel id for this server; copied into plan routes as provider metadata and validated by the Cloudflare provider (`[A-Za-z0-9_-]{1,64}`) |
| `zones[].name` | yes | — | lowercase hostname (`a-z 0-9 - .`, labels 1–63, requires a `.`, no leading/trailing `-` or `.`) |
| `zones[].account` | no | `""` | Cloudflare account identifier; copied into plan routes as `account_id` |
| `zones[].zone_id` | no | `""` | Cloudflare zone identifier for the zone; copied into plan routes as `zone_id` and validated by the Cloudflare provider (`[A-Za-z0-9_-]{1,64}`) |

Editing: `vessel server add/list` and `vessel zone add` rewrite `--inventory PATH` (default `vessel-inventory.json`); the file can also be edited by hand. Missing inventory file reads as an empty inventory; `plan` then reports the destination/zone problems.

## Manifest (`vessel.json`)

```json
{
  "version": 1,
  "project": "llmcrawl",
  "environment": "production",
  "destination": "hel-1",
  "workloads": [
    {
      "name": "api",
      "image": "ghcr.io/owner/api@sha256:0000000000000000000000000000000000000000000000000000000000000001",
      "port": 8080,
      "readiness": "/health",
      "memory": "1GiB",
      "secrets": ["DATABASE_URL"],
      "arches": ["arm64"],
      "routes": [
        {"host": "api.example.com", "exposure": "public"},
        {"host": "api.example.org", "path": "/v1", "exposure": "public"}
      ]
    },
    {
      "name": "admin",
      "image": "ghcr.io/owner/admin@sha256:0000000000000000000000000000000000000000000000000000000000000009",
      "port": 9090,
      "routes": [{"host": "admin.example.org", "exposure": "access"}]
    },
    {
      "name": "postgres",
      "image": "postgres:16",
      "volume": "pg-data",
      "mount_path": "/var/lib/postgresql/data",
      "exposure": "internal"
    }
  ]
}
```

### Manifest fields

| Field | Required | Default | Notes |
|---|---|---|---|
| `version` | no | `1` | Must be `1` |
| `project` | yes | — | lowercase slug (`valid_name`); used in Compose/container names and DB keys |
| `environment` | no | `"production"` | lowercase slug; production triggers the digest requirement and agent restrictions |
| `destination` | yes | — | must equal a server alias in the inventory |
| `workloads` | yes | `[]` | at least one entry |

### Workload fields

| Field | Required | Default | Notes |
|---|---|---|---|
| `name` | yes | — | lowercase slug; unique within the manifest |
| `image` | yes, without `git` | — | image reference; production deploys must include `@sha256:` |
| `git` | no | — | [builds the app from a repository](#an-app-from-a-repository) instead of running an image |
| `port` | no | `0` | container port; required (1–65535) for routed workloads |
| `host_port` | no | `0` | loopback host port for routed workloads; defaults to `port`; effective ports must be unique among routed workloads |
| `readiness` | no | `""` | HTTP path starting with `/`; probed on the workload's loopback port. A workload without routes but with a `port` gets a private one for this. Without `readiness` the container must stay up for 3 seconds |
| `update` | no | `""` | `"recreate"` always stops the old container before the new one starts; empty lets both run for a moment when the [proxy](deployment.md#updates-without-a-gap) is on |
| `memory` | no | `""` | Compose `mem_limit` string, e.g. `1GiB` |
| `replicas` | no | `1` | >1 omits `container_name` and adds `deploy.replicas` |
| `volume` | no | `""` | named volume (lowercase `a-z 0-9 - _`, ≤ 63); unique within the manifest |
| `mount_path` | no | `""` | container path for the volume; must start with `/`; defaults to `/data` in Compose |
| `secrets` | no | `[]` | secret **names** only (`[A-Z0-9_]+`), never values; each becomes a file in `/run/secrets`. See [Variables and secrets](deployment.md#variables-and-secrets) |
| `arches` | no | `[]` | optional allow-list; if present must contain the destination server arch |
| `env` | no | `[]` | plain settings as `{"name": "LOG_LEVEL", "value": "info"}`; names `[A-Za-z_][A-Za-z0-9_]*`, each once. Values are stored in the control DB and the Compose file, so put secrets in `secrets` |
| `command` | no | `[]` | list of arguments that replaces the image's command; its entrypoint stays |
| `database` | no | `""` | `postgres`, `mysql`, `mongodb` or `valkey`: this workload is a [database](databases.md#a-database-you-have-already), which Vessel can back up. Needs a volume, one replica, no routes, no `_` in its name, and a version in the image's tag |
| `sqlite` | no | `""` | path in the volume of the app's [SQLite file](databases.md#an-app-that-uses-sqlite), such as `app.db`, which Vessel can then back up. Letters, digits and `._-/`, no leading `/`. Needs a volume and one replica; not together with `database` |
| `readiness_timeout` | no | `0` | seconds the app may take to answer `readiness`, up to 900; `0` keeps the default, about 5 s, or 30 s when the old release still serves |
| `release_command` | no | `[]` | command that [runs before](tasks.md#before-each-deploy) a new release starts; if it fails, so does the deploy |
| `tasks` | no | `[]` | [commands on a schedule](tasks.md#on-a-schedule): `name`, `schedule` (five cron fields, UTC), `command`, `timeout=3600` |
| `exposure` | no | `""` | optional; only `internal` (or empty) is valid for a workload without routes |
| `routes` | no | `[]` | see below |

### An app from a repository

With `git`, leave `image` out. Nothing is built by `apply`; that takes [`vessel build`](builds.md#build-an-app).

| Field in `git` | Required | Default | Notes |
|---|---|---|---|
| `repo` | yes | — | `OWNER/NAME` on GitHub |
| `branch` | no | `"main"` | only commits of this branch are built |
| `path` | no | `""` | directory of the app in the repository |
| `dockerfile` | no | `""` | file below `path`; empty means `Dockerfile` |
| `builder` | no | `""` | `dockerfile` or `railpack`; empty takes the Dockerfile if there is one |
| `auto` | no | `false` | [builds and deploys every new commit](builds.md#build-every-commit), after a first build by hand |
| `previews` | no | `{}` | an address for every open pull request, see below |

A database cannot have `git`.

#### Previews

`git.previews` turns on [previews of pull requests](previews.md). Not in the environment `preview`, which belongs to them.

| Field in `previews` | Required | Default | Notes |
|---|---|---|---|
| `host` | yes | — | address with `{pr}` in it once, such as `pr-{pr}-shop.example.com`; its zone must be in the inventory |
| `exposure` | no | `"access"` | `access` or `public` |
| `port` | no | `8099` | port of the proxy on the server; all previews can share it, but not with an app |
| `limit` | no | `5` | most previews at once, 1 to 20 |
| `memory` | no | `""` | for each preview; empty takes the app's `memory`, or `512m` |

The app needs a `port` and a name of at most 48 characters.

### Route fields

| Field | Required | Default | Notes |
|---|---|---|---|
| `host` | yes | — | exact lowercase hostname; must be owned by a zone in the inventory and unique within the manifest (one route per hostname in this MVP) |
| `path` | no | `"/"` | must start with `/` |
| `exposure` | yes | — | `public` or `access` (no default — exposure is explicit) |

### Validation rules (plan time)

`vessel.model.validate_manifest` collects all issues and `plan.create` returns them joined with `; ` as `bad_request`:

- manifest: version 1, project/environment required and valid slugs, destination required.
- destination must exist in the inventory; its `arch` must be valid; a workload's `arches` (when set) must include the destination arch.
- at least one workload; unique valid workload names; image present; replicas ≥ 1; `mount_path` starts with `/`; `update` empty or `recreate`.
- secrets names valid; volume names valid and unique; `env` names valid and unique per workload; `readiness_timeout` ≤ 900; task names valid and unique, at most 20 per workload, schedules valid, `timeout` ≤ 86400.
- exposure:
  - workload with no routes: `exposure` must be `""` or `internal`.
  - workload with routes: `exposure` must be `""`; a routed workload needs `port` 1–65535 and a valid effective host port; host ports unique across routed workloads; `readiness` starts with `/`.
  - each route: lowercase valid hostname, exposure `public` or `access`, path starting with `/`, host unique in the manifest, and the host must match a zone in the inventory (longest suffix wins; `host == zone` or `host` ends with `.<zone>`).
  - a workload cannot mix `public` and `access` routes (`mixes public and access routes; a protected service cannot have a public alias`).
- existing DB routes (`plan.create`): if a host already exists for another server/project/environment/workload → `conflict: route '<host>' is already owned by another placement`; same owner but different path/exposure → `conflict: route '<host>' exists with different settings; who may open an address cannot change; use another host, or remove the address first`; same owner and settings with state `active` → route skipped (idempotent re-plan). A previously `access_only`/`rolled_back` row is retried.

`--server` on `vessel plan` must equal the manifest's `destination` (when omitted, `destination` is used).

## Plan payload and hashing

- `manifest_hash` = decimal FNV-1a of `std.json.encode(manifest) | destination | generation`.
- The stored plan payload (`plans.payload`) is `PlanPayload` JSON: `server, project, environment, generation, manifest_hash, workloads, routes[PlanRoute{host,path,exposure,workload,zone,port,host_port,account_id,zone_id,tunnel_id}], actions`. `host_port` is the effective loopback port (`workload.host_port` when set, else `workload.port`); `account_id`/`zone_id`/`tunnel_id` come from the matching inventory zone/server so apply can run the Cloudflare provider without re-reading the inventory.
- `expires_at = created_at + ttl_s * 1e9` (wall ns; CLI uses 3600 s). Apply rejects expired or generation-mismatched plans (see [Architecture](architecture.md)).

## Generated Compose

`vessel.compose.render(ComposeParams)` produces a deterministic file (no timestamps); `config_hash` is decimal FNV-1a of that text. Example for the `api` + `postgres` workloads:

```yaml
# Generated by vessel. Manual escape: see docs/escape.md
name: "vessel-llmcrawl-production"
services:
  api:
    image: "ghcr.io/owner/api@sha256:0000000000000000000000000000000000000000000000000000000000000001"
    container_name: "vessel-llmcrawl-production-api"
    restart: unless-stopped
    labels:
      vessel.server: "hel-1"
      vessel.project: "llmcrawl"
      vessel.environment: "production"
      vessel.workload: "api"
      vessel.release: "7"
    mem_limit: "1GiB"
    ports:
      - "127.0.0.1:8080:8080"
    secrets:
      - DATABASE_URL
    networks:
      - vessel
networks:
  vessel:
    name: "vessel-llmcrawl-production"
secrets:
  DATABASE_URL:
    file: "/etc/vessel/secrets/llmcrawl/production/DATABASE_URL"
```

Rules and properties:

- **Project name:** top-level `name` and network name are `vessel-<project>-<environment>` so successive release files share one Compose project, network and container identity (a new release recreates the same containers). Behind the [proxy](deployment.md#updates-without-a-gap) a release has its own service and container, `<workload>-r<release-id>`, with the plain names as network aliases.
- **Loopback-only ingress:** only workloads with routes get a `ports` entry `127.0.0.1:<host_port>:<port>` (never `0.0.0.0`); `internal` workloads publish a loopback port only when they have a `readiness` path. A release behind the proxy publishes a private port between 20000 and 29999 instead of `host_port`.
- **No privileged surfaces:** the renderer never emits `privileged`, `network_mode`, host namespaces, devices or Docker socket mounts.
- **Labels:** `vessel.server/project/environment/workload/release` on the service/container for auditing and `docker ps --filter label=vessel.*`.
- **Volumes:** `volume` mounts at `mount_path` (default `/data`); top-level volume name is `vessel-<project>-<environment>-<volume>` so data survives releases.
- **Env and command:** the manifest's `env` is written into `environment:` too, with `$` doubled. A variable or secret of the same name that was set with Vessel replaces it. `command` becomes `command`.
- **Variables and secrets set with Vessel** are not part of the manifest. Variables are written into `environment:`, with `$` doubled so that Compose leaves it alone. A secret appears only as `${VESSEL_SECRET_<NAME>}`, and the second line of the file names the ones it needs: `# Secrets from Vessel: DB_URL`. Vessel passes the values to `docker compose up` in its environment. See [Variables and secrets](deployment.md#variables-and-secrets).
- **Secrets that the manifest lists:** a name that is also set with `vessel secrets set` becomes a file with that value. Any other name is read from a file on the host: a top-level Compose `secret` with `file: <secrets_base>/<project>/<environment>/<NAME>` (default base `/etc/vessel/secrets`) mounted under `/run/secrets/<NAME>` by Compose. Keep files 0600, or 0644 in a 0700 directory when the container does not run as root; `vessel secrets sync --file vessel.json --source DIR` can decrypt SOPS-encrypted sources via fixed-argv `sops --decrypt --output`. Vessel does not store the values of these files or put them in argv/plans/release history; during deploy/rollback it reads declared secret files transiently to scrub matching values (≥4 chars → `***`) from captured job output before persistence.
- **Replicas / memory / restart:** `deploy.replicas` when `replicas > 1`, `mem_limit` when memory is set, `restart: unless-stopped` always.

Release files are written under `<state-dir>/releases/<release-id>/compose.yaml` before the job runs; their paths are stored as `compose_path` on the release row (`vessel history`, `vessel job get`). See [Deployment and releases](deployment.md) for how deploys use them and [Manual escape path](escape.md) for operating them directly.

Continue with [CLI reference](cli.md) or [Troubleshooting](troubleshooting.md) for validation errors.
