# Manual escape path

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Vessel is removable. Everything it applies is ordinary files and Docker resources you can inspect and operate without the binary. This is the runbook for an operator when the CLI, daemon or laptop is unavailable. For interpreting errors first, see [Troubleshooting](troubleshooting.md); for command details see [CLI reference](cli.md).

## What Vessel leaves on a host

| Artifact | Location |
|---|---|
| Control database | `--db` path, default `.vessel/vessel.db` (daemon: `/var/lib/vessel/vessel.db`) |
| Release artifacts | `<state-dir>/releases/<release-id>/compose.yaml` (default `.vessel/data`, daemon `/var/lib/vessel/state`) |
| Containers/networks/volumes | Docker objects labelled `vessel.*` and prefixed `vessel-<project>-<environment>*` |
| Secret files | Referenced paths under `/etc/vessel/secrets/<project>/<environment>/<NAME>` (prepared by the operator via `vessel secrets sync` / SOPS+age or equivalent) |
| Secrets set with Vessel | Table `settings` in the control database, encrypted; the key is `<state-dir>/keys/age.key` |
| Routing state | `vessel routes list` (SQLite `routes` table): host, path, exposure, zone, provider ids (`access_app_id`, `dns_record_id`), state |
| Audit | SQLite `events` table; export/off-host copy with `vessel --db … audit list` (administrator) or RPC `audit.list`; scheduling copies is operator-managed |

## Inspect without Vessel

```sh
docker ps -a --filter label=vessel.server
docker inspect --format '{{json .Config.Labels}}' vessel-<project>-<environment>-<workload>
docker network ls --filter name=vessel-
docker volume ls --filter name=vessel-
```

The release directories contain the exact Compose files Vessel used; `vessel history WORKLOAD --server S --env E` lists release ids, image, config hash, compose path, state and previous release. The SQLite file can be inspected with the `sqlite3` CLI (`SELECT * FROM releases; SELECT * FROM jobs; SELECT * FROM events;`).

## Deploy or roll back manually

```sh
# re-apply the active release
docker compose -f <state-dir>/releases/<release-id>/compose.yaml pull
docker compose -f <state-dir>/releases/<release-id>/compose.yaml up -d
curl -fsS http://127.0.0.1:<host_port><readiness>

# roll back to an earlier release manually
docker compose -f <state-dir>/releases/<older-release-id>/compose.yaml up -d
curl -fsS http://127.0.0.1:<host_port><readiness>
```

Notes:
- The top-level Compose project name is `vessel-<project>-<environment>`, so different release files recreate the same containers/network/volumes.
- A release behind the [proxy](deployment.md#updates-without-a-gap) has its own container, `vessel-<project>-<environment>-<workload>-r<id>`, and starting its file does not move traffic. To move it by hand, start the file, set `upstream` in `<state-dir>/proxy/routes.json` to the port in that file, and run `curl --unix-socket <state-dir>/proxy/control.sock http://proxy/reload`. Vessel writes that file again at its next deploy.
- A file whose second line is `# Secrets from Vessel: ...` needs those values first, see [Secrets](#secrets). Without them Compose only warns and starts the app with empty ones. Containers that already run keep theirs, also after a restart of Docker or the server.
- A rollback restores image and configuration references only; it does not undo database or volume data changes. Restore data from backups or run a reviewed migration instead.
- Readiness failures can leave an unhealthy container running; bring the previous release's Compose file back up as above and inspect `docker logs`.

## Secrets

Secrets set with `vessel secrets set` are in the control database, encrypted with [age](https://age-encryption.org). To start a release by hand, decrypt the ones that its Compose file names and pass them as `VESSEL_SECRET_<NAME>`:

```sh
secret() {
  sqlite3 /var/lib/vessel/vessel.db "SELECT value FROM settings WHERE server='hel-1' AND project='shop'
    AND environment='production' AND name='$1' AND workload IN ('', 'api') AND secret=1 AND deleted=0
    ORDER BY workload DESC LIMIT 1" | age -d -i /var/lib/vessel/state/keys/age.key
}
VESSEL_SECRET_DB_URL="$(secret DB_URL)" docker compose -f <state-dir>/releases/<release-id>/compose.yaml up -d
```

Without the key nobody can read them: keep a copy of it away from the server.

For secrets that come from files instead:

Decrypt host/environment secrets into `/etc/vessel/secrets/<project>/<environment>/<NAME>` with file mode 0600, owned by the daemon/container user group. `vessel secrets sync --file vessel.json --source DIR [--base DIR] [--dry-run]` runs fixed-argv `sops --decrypt --output <dest> <source>` for each unique manifest secret (`<source>/<project>/<environment>/<NAME>.sops.yaml`); SOPS/age keys remain in the host's standard sops/age configuration and are never read by Vessel. You can also decrypt manually with existing tooling. Compose mounts them as Docker Compose `secrets` (read-only files under `/run/secrets/<NAME>` inside the container). Never place secret values in manifests, environment flags, command arguments, plans, release history or job logs; Vessel scrubs declared secret-file values (≥4 chars → `***`) from captured job output before persistence.

## Routes, tunnels and Access

1. `vessel routes list` shows the desired/active routes and exposure mode. `access` routes must have a Cloudflare Access application protecting the hostname; `public` routes are explicit public HTTPS endpoints (never create a public alias to a protected service).
2. To take a route offline manually: disable/delete the Cloudflare DNS record (CNAME to `<tunnel-id>.cfargotunnel.com`) and, for Access routes, keep the Access application in place. Remove the local cloudflared ingress rule if it exists. Order: stop routing first, then remove protection only when deletion is intended.
3. Tunnel configuration (management and per-destination application tunnels) lives in Cloudflare/cloudflared, not in Vessel's database. Keep a copy of the tunnel IDs and ingress rules outside the host.

## Previews that stay behind

Without the daemon nobody removes [previews](previews.md). Their containers have a label:

```sh
docker ps -a --filter label=vessel.environment=preview
docker rm -f $(docker ps -aq --filter label=vessel.environment=preview --filter label=vessel.workload=web-pr-12)
```

Databases in the environment `preview` have the same first label, so look before you remove. Then delete the DNS record of the address in Cloudflare.

## Images that Vessel built

An app [built from GitHub](builds.md) runs an image `vessel.local/build:b<JOB>-<COMMIT>-…` that exists only in this server's Docker. Keep a copy before you move or wipe the server, or build the commit again elsewhere:

```sh
docker image ls vessel.local/build
docker save vessel.local/build:b12-3f9ac1d27be8-0123456789ab | gzip > web.tar.gz     # elsewhere: docker load < web.tar.gz
```

**`docker image prune -a` removes the ones that are not running.** A rollback to such a release then says that the commit has to be built again.

To remove what builds leave behind, with no build running:

```sh
docker rm -f $(docker ps -aq --filter name=buildx_buildkit_vessel-)
docker volume rm $(docker volume ls -q --filter name=buildx_buildkit_vessel-)     # the cache
```

## Database backups without Vessel

Backups made with [Vessel](databases.md) are ordinary Restic repositories. You need the bucket's key and the repository password:

```sh
export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... RESTIC_PASSWORD=...
export RESTIC_REPOSITORY=s3:https://ACCOUNT_ID.r2.cloudflarestorage.com/BUCKET/vessel/hel-1
restic snapshots
restic restore SNAPSHOT_ID --target ./restored
```

The dump is `./restored/work/dump`. Load it with the database's own tool: `pg_restore`, `mysql`, `mongorestore --archive`, or start Valkey with it as `dump.rdb`.

## Control database backup and restore

- Preferred: stop the daemon (or ensure no writes), then copy `vessel.db` (and any `-wal`/`-shm` files) to encrypted off-host storage with Restic. A consistent hot-copy alternative is `sqlite3 /var/lib/vessel/vessel.db ".backup '/var/backups/vessel.db.snapshot'"` or `VACUUM INTO`. A consistent copy requires no active writer unless you use those SQLite backup methods.
- Restore: stop the daemon, put `vessel.db` back, start the daemon. Release Compose files under `<state-dir>/releases/` are needed for rollback; include them and `/etc/vessel/secrets` references in the backup set. Verify with `PRAGMA integrity_check` and `vessel status` (`schema_version: 7`); see the drilled Restic recipe in [Deployment and releases](deployment.md#secrets-backups-and-restore).
- The SQLite schema uses `PRAGMA journal_mode = WAL`; `vessel.store.init_schema` sets `PRAGMA synchronous = FULL` and records `meta.schema_version = 7`. If the process is killed, committed WAL is replayed on reopen. A binary that finds a newer `schema_version` refuses to start (`unsupported`) — restore a matching backup or use the matching binary instead of downgrading.

## Removing Vessel while keeping workloads running

1. Do **not** run `docker compose down`; leave containers/networks/volumes as they are.
2. Stop and disable the Vessel systemd unit (and remove `vessel daemon` / `vessel rpc` wiring from sshd `authorized_keys`/`ForceCommand`).
3. Keep or convert the cloudflared connectors, tunnel ingress rules and any reverse proxy you added (Vessel's default ingress has no local proxy; if a proxy such as Caddy was added, render/operate its config manually) to a manually managed configuration (`cloudflared` is independent of Vessel; the management SSH tunnel can be removed if you no longer need it).
4. Delete the Vessel binary and, if desired, the state/database files; the release Compose files are safe to archive first.
5. Re-verify from an external machine: public hostnames resolve and respond, access-protected hostnames reject anonymous users and accept valid identities, no direct public ports are open.

## Recovery checklist

- [ ] Determine the last good release/placement (`vessel history`, `jobs` table or Docker labels).
- [ ] Bring the known-good Compose file up (`docker compose -f ... up -d`) and confirm readiness/HTTP.
- [ ] Confirm tunnel/Access state matches exposure policy (`Drift`: compare `vessel routes list` with Cloudflare DNS/Access).
- [ ] Verify secrets are present at the referenced paths and mounted, and that `<state-dir>/keys/age.key` is there.
- [ ] Check the DB/journal integrity if the control DB is suspect (`PRAGMA integrity_check`).
- [ ] Record what happened in the audit log/off-host copy (`vessel --db … audit list > audit.json` or RPC `audit.list` as administrator).
