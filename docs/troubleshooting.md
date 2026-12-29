# Troubleshooting

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Use this page when a command fails. Every section follows **Symptom → Cause → Fix** and points at the related doc. For anything that isn't fixed here, [Manual escape path](escape.md) lets you operate and roll back without Vessel, and the [CLI reference](cli.md) plus [Daemon and RPC](daemon-rpc.md) describe the exact expected behavior.

## First diagnostics

```sh
vessel help                         # usage and defaults
vessel status                       # schema_version + control DB counters (is the DB/schema healthy?)
vessel routes list                  # current route records + provider ids
vessel history WORKLOAD --server S --env E
vessel logs WORKLOAD --server S --env E
vessel job get <job-id>             # state, stage, result JSON, bounded output
docker ps -a --filter name=vessel-  # what actually ran
docker inspect --format '{{json .Config.Labels}}' <container>
```

Exit codes: `0` success; `1` a deploy/rollback job executed and failed (job JSON still printed); `2` error envelope or usage error. Error envelope shape: `{"ok":false,"error":{"code":"bad_request|not_found|conflict|forbidden|storage|execution|unsupported","message":"..."}}`.

## Toolchain and packages

| Symptom | Cause | Fix |
|---|---|---|
| `vessel update`: `forbidden`, `cannot write to /usr/local/bin/` | The binary belongs to root. | `sudo vessel update` |
| `vessel update --restart`: `conflict`, `... unfinished job(s)` | The daemon is deploying, building or backing up. | Wait for it (`vessel job get ID`) and try again. |
| `vessel update`: `... does not stay up with v...` | The new version did not start. The message says which version is installed now. | `journalctl -u vessel`; then see [Upgrade](deployment.md#upgrade). |
| `pkg: package hash mismatch before parse: bsqlite`, or `package.lock: bsqlite (blake3:...): missing or invalid package provenance receipt for bsqlite; run blood pkg fetch` | `package.lock` was generated on another OS or Blood release (0.0.23 pre-alpha lock keys are platform/version-sensitive). | Run `blood pkg lock && blood pkg fetch` on the platform/toolchain you are building/testing on. See [Development guide](development.md#cross-platform-packagelock-caveat). Do not copy locks between platforms. |
| `package mount .blood/pkgs/<hash> differs from its locked tree; remove it (chmod -R u+w first) to remount; run blood pkg fetch` | Files inside the mounted dependency were modified — most commonly `blood lint --fix` wrote into dependency sources. | Remove the directory the error names (since Blood 0.0.23 it is in Blood's user cache, before that in `.blood/pkgs/`; make files writable first, e.g. `chmod -R u+w` / PowerShell attribute reset) and run `blood pkg fetch`. Avoid `blood lint --fix` over dependency mounts; lint your own files explicitly. |
| `blood test` refuses with `no matching tests` and exits 2 | A test filter/target matched nothing (`-k`, a test name, or path). `blood test` exits `2` on zero matches by design. | Check `blood test --list` / the exact name; run `blood test` without a filter. |
| `blood check`/`blood build` complains `clang` not found or `cc` failed | Blood needs Clang 16+ (and `lld-link` on Windows). | Install Clang/LLVM (`apt-get install clang lld`; Windows: LLVM with `lld-link`), or set `$BLOOD_CC` to the compiler path. `blood doctor`/the Windows installer's toolchain check lists what is missing (LLVM-C.dll, clang, lld-link, Windows SDK, MSVC tools). |
| Windows: missing Blood toolchain / experimental support | Windows is experimental in Blood 0.x, but 0.0.23 publishes `blood-0.0.23-windows-x86_64.zip`. | Download the official zip + `SHA256SUMS.txt` and run the upstream `install.ps1 -Version 0.0.23 -ArchivePath ... -ChecksumsPath ... -SkipDoctor` (or use the upstream Windows guide), then run the Windows commands in [Development guide](development.md#commands). |
| `blood pkg fetch` fails to download packages | Network/proxy issue or missing `git`/`curl`. | Ensure network access to GitHub and `git` installed; retry `blood pkg fetch`; inspect the printed package URL/commit. |

## CLI and JSON errors

| Symptom / message | Cause | Fix |
|---|---|---|
| `bad_request`: `unknown command 'x'` / `unknown <group> subcommand 'y'` | Typo or missing command. | `vessel help`; see [CLI reference](cli.md#commands). |
| `bad_request`: `flag '--x' needs a value` / `unknown flag '--x'` | Missing value after a value flag, or misspelled flag. | Pass `--flag value` (flags may appear anywhere); valid flags are listed in [CLI reference](cli.md#flag-summary). |
| `bad_request`: `--file is required` / `--plan is required` / `--to is required` / `--source DIR is required` / `job id is required` | Missing required argument. | Supply `--file`, `--plan`, `--to`, `--source`, or the job id positional. |
| `bad_request`: `<arg> must be an integer` / `is required` | Numeric flag parsed by `parse_i64_arg` (`--plan`, `--to`, `--uid`, job id). | Pass a plain base-10 integer. |
| `bad_request`: `production deploys require an immutable image digest (image@sha256:...)` | Deploying to `environment: production` with a tag. | Pin the image digest (`name@sha256:<64 hex>`); use `--env staging` for tag-based tests. |
| `forbidden`: `role '<role>' cannot ...` or `role '<role>' cannot deploy to '<env>'` | Role matrix / environment restriction. | Use an allowed role (see [Daemon and RPC](daemon-rpc.md#roles-and-capabilities)): `deployment_agent` is non-production only; `production_ci` cannot plan/apply; `edge_operator` cannot deploy. |
| `not_found`: `placement for 'x' on 's' in 'e'` | No placement exists for that server/project/env/workload — or `--env` defaulted to `production` while your placement is `staging`. | Pass `--env staging` (or the right env); create placements via `vessel plan` + `vessel apply` first. Check `vessel status`/`vessel history` with matching env/project. |
| `conflict`: `multiple projects have 'x' on 's'; pass --project` | Two projects have a placement with that server/env/workload. | Pass `--project NAME`. |
| `conflict`: `idempotency key 'k' was already used with different inputs` | Same `--idempotency-key` with a changed request payload. | Use a new idempotency key for a different deploy/rollback, or repeat the exact original request to replay its job. |
| `conflict`: `plan N is <state>, not pending` / `has expired; create a new plan` / `stale plan: server generation is G, plan expected E` | Plan already applied/failed/expired, or another apply changed the server generation. | Create a fresh plan (`vessel plan ...`) and apply the new id. |
| `conflict`: `route 'h' is already owned by another placement` / `route 'h' exists with different settings; who may open an address cannot change; use another host, or remove the address first` | Route host is owned by another server/project/env/workload or settings changed since. | Pick another hostname, deploy to the owning placement, or change ownership deliberately (remove/roll back the old owned route first, then plan again). |
| `conflict`: `release N is already active` / `is failed and cannot be restored` / `belongs to a different placement` | Rollback target invalid. | Roll back to a different prior release of the same placement that is not failed; inspect `vessel history`. |
| `not_found`: `job N`, `plan N`, `release N`, `file 'path'`, `placement ...`, `compose file for release N` | Missing row/file (wrong id, wrong `--state-dir`, or file moved). | Verify ids with `vessel history` / logs; use the same `--state-dir` that was used at deploy time (files live under `<state-dir>/releases/<id>/compose.yaml`). |
| `storage`: `cannot open database`, `Error.NotFound`/`Error.Decode` (`std.text.show(sql.Error)`) or `cannot write compose file` | Local DB path is not writable or is corrupt/unrecognized, a SQL row does not match expectations, or state directory cannot be created. | Run local CLI as a user that can write `--db`/`--state-dir` (or use `vessel rpc` for remote identities); check disk permissions. Baseline schema init is idempotent and records `meta.schema_version = 7`; a newer schema reports `unsupported` (above). Restore a verified backup or start with a fresh `--db` for an unrecoverable DB. |
| `execution`: apply/deploy compensation errors | Operation ran and failed; see the message/response and related tables below. | Fix the underlying cause; re-plan/re-deploy; inspect jobs. |
| `unsupported`: `control database schema version N is newer than this binary supports (6)` | `--db` was created/migrated by a newer binary (`meta.schema_version` > `7`). | Restore a backup compatible with this binary or use the newer binary; never downgrade a binary against a newer DB. `vessel status` shows the version. |
| Secrets sync output has `failed` entries (`encrypted source ... not found`, `sops exit N: ...`, `sops timed out`) | Missing `<source>/<project>/<environment>/<NAME>.sops.yaml`; `sops` missing or not configured with age/KMS keys; invalid encrypted file; or sops timeout (60 s). | Create/encrypt the expected source files; install `sops` and configure standard sops+age keys for the invoking user (`SOPS_AGE_KEY_FILE` etc., 0600); test `sops --decrypt --output /tmp/dst <src>` manually. Exit code `1` means partial failure; `--dry-run` checks sources without running `sops`. |
| Cloudflare provider errors: `... needs a valid account id`, `... zone_id`, `... tunnel_id`, `existing DNS record for '...' is not managed by Vessel`, `refusing to delete DNS record ...`, `curl exit ...` | Inventory lacks valid Cloudflare ids; a foreign/unproxied DNS record conflicts; or the token config file/API token/network failed. | Add `zones[].account`, `zones[].zone_id`, `servers[].tunnel_id` to the inventory and re-plan (plan carries provider metadata); resolve conflicting DNS in Cloudflare manually (Vessel never overwrites/deletes unmanaged records); check `--cloudflare-config` file (0600, `header = "Authorization: Bearer ..."`), token scopes and HTTPS reachability. Default provider is `memory`; use `--provider cloudflare` explicitly. |
| `unsupported`: `daemon socket mode requires Linux or macOS` / `rpc bridge requires Linux or macOS` | `vessel daemon`/`vessel rpc` on Windows (Unix sockets unavailable in Blood on Windows). | Use local CLI mode on Windows; run the daemon on the Linux server. |

## Manifest and inventory validation

Validation failures are returned by `vessel plan` as `bad_request` with all issues joined by `; `. Fix the listed field and re-run `plan`. See [Manifests and Compose](manifest.md) for full schema rules.

| Validation message (substring) | Fix |
|---|---|
| `manifest version must be 1` | Set `"version": 1`. |
| `project is required` / `project name '...' is invalid` | Add a lowercase slug `a-z 0-9 - _` (≤ 63 chars, not starting with `-`). Same rule for `environment` and workload names. |
| `destination '...' is not in the inventory` | Add the server to `vessel-inventory.json` (`vessel server add ...`) or fix `destination`. |
| `destination '...' has invalid arch '...'` | Inventory `arch` must be `amd64` or `arm64`. |
| `workload '...' does not support destination arch '...'` | Remove the workload `arches` allow-list or include the destination arch. |
| `does not support destination arch` when using arm64 | Check the server's actual CPU too (Armv8.2 dot product required unless the binary was built with `BLOOD_CPU=generic`). |
| `needs an image` / `needs port 1..65535` / `needs a valid host port` | Fill `image`, `port` (container port) and optional `host_port` for routed workloads. |
| `host port N is used by two routed workloads` | Give workloads distinct `port`/`host_port` values. |
| `has exposure '...' but no routes` / `sets exposure; put exposure on each route` | Internal workloads may set `exposure: internal` (or omit it); routed workloads get exposure per route only. |
| `exposure must be access or public` | Route `exposure` must be exactly `access` or `public`. |
| `mixes public and access routes; a protected service cannot have a public alias` | Split routes so a protected service does not also have a public hostname. |
| `must be lowercase` / `is not a valid hostname` | Use a lowercase hostname with labels 1–63 chars, no `_`, no leading/trailing `-` or `.`, at least one `.`; wildcards are not supported in this MVP. |
| `duplicate route host` | Each hostname may appear once in a manifest (one route per host). |
| `is not owned by any zone in the inventory` / `route host '...' is not owned by any zone` | Add the parent zone to `vessel-inventory.json` (`vessel zone add example.com`) or fix the hostname. Longest zone suffix wins. |
| `path must start with /` | Route `path` (default `/`) and `readiness` (if set) must start with `/`. |
| `secret name '...' is invalid` | Secrets are names matching `[A-Z0-9_]+` (they are file references, not values). |
| `volume name '...' is invalid` / `volume '...' is reused by two workloads` | Use unique lowercase volume names (`a-z 0-9 - _`, ≤ 63 chars). |
| `mount_path must start with /` | Set an absolute container path for the volume (default `/data`). |
| `must have at least one replica` | `replicas` must be ≥ 1. |
| `server '...' does not match manifest destination '...'` | `--server` must equal the manifest `destination`. |
| `invalid JSON input` | Manifest/inventory is malformed JSON, missing a required field (e.g. `project`/`destination`/workload `name`/`image`/route `host`/`exposure`), or has a wrong type. Unknown extra fields are ignored. |

Inventory edit errors (`vessel server add` / `vessel zone add`): `invalid server alias`, `invalid ssh host` (must not start with `-`; allowed chars letters/digits/`. _ - : @`), `arch must be amd64 or arm64`, `invalid zone name` → fix the argument.

## Deploy, rollback and Docker

A deploy/rollback job row tells you exactly where it stopped: `state: "failed"`, `stage` ∈ `secrets | pull | up | readiness | compose-up`, `result` JSON has `error`, and `output` contains each step line (`pull: ...`, `up: ...`, `readiness: ...`, `compensate: ...`, `failed at <stage>: ...`). Job output is clipped to 32 KiB and values from declared secret files (`/etc/vessel/secrets/<project>/<env>/<NAME>`, ≥4 chars) are replaced with `***` before storage/return.

| Symptom / stage | Cause | Fix |
|---|---|---|
| `stage: "pull"`, `pull: failed ... process error` | `docker` or the Compose plugin not on the PATH of the process running Vessel, or the image/registry is unreachable/unauthorized. | Run `docker compose version` in the same environment; install the Compose plugin; authenticate to GHCR if private; test `docker compose -f <compose_path> pull` manually (path is on the release row / `vessel history`). |
| `stage: "pull"`, timeout | Large image or slow registry beyond the 600 s pull timeout. | Pre-pull on the host or improve network; retry with the same idempotency key only if the payload is identical (a retry gets the stored failed job; use a new key to try again). |
| A build failed | The `error` has BuildKit's last line. | `vessel builds log JOB_ID` shows the output. Changed only a secret? Add `--no-cache`. |
| Build: `needs more memory than its limit` | All builds of a server share the [limit](builds.md#what-a-build-can-reach). | `vessel builds limits --memory 4g`, if the server has it. |
| Build: `Railpack does not know how to build this` | There is no Dockerfile at `git.path`, and Railpack does not recognize the app. | Check `git.path`, or add a Dockerfile. |
| Build: `Buildx plugin is not installed` | Docker was installed without it. | Install `docker-buildx-plugin`, or `docker-buildx` on Debian and Ubuntu packages. |
| `not_found`: `… on GitHub, or the connection may not see it` | A wrong name, or the App or token has no access to the repository. | `vessel github repos` lists what it sees. Give the App the repository at GitHub. |
| Previews: GitHub refuses to list pull requests | The App or token lacks **Pull requests: read**, or the change was not accepted at GitHub. | Add it and accept it, see [Previews](previews.md#set-it-up). Builds go on without it. |
| Preview: `previews need Vessel's proxy on this server` | The proxy is not enabled. | Start it and run `vessel proxy enable`, see [Updates without a gap](deployment.md#updates-without-a-gap). |
| A preview is `running`, but its address says 404 | `vessel-proxy` is still the old version, or `cloudflared` has no rule for it. | Restart `vessel-proxy`; add the [wildcard rule](previews.md#set-it-up). |
| Preview: `make an Access application for …`, or `… has no policy` | Previews are not public, and nobody said who may open them. | [Make that application](previews.md#set-it-up) in Cloudflare with a policy. The preview starts within a minute. |
| New commits are not built | `git.auto` is off, there was no first build, or GitHub refuses. | `vessel builds list WORKLOAD …`: `watch.error` says why. |
| `build that commit again` on deploy or rollback | Docker no longer has the image, for example after `docker image prune -a`. | `vessel build WORKLOAD … --commit SHA`. |
| `… is stopped; start it first` | Somebody stopped the app. Backups, restores and restarts need it running. | `vessel start WORKLOAD …`, or deploy it. |
| `… is being removed; if that failed, remove it again` | A removal did not finish. | Read the error of the `app-remove` job, then run `vessel remove WORKLOAD …` again with the same flags. |
| `… was made at Cloudflare, so this needs the provider cloudflare too` | `vessel remove` or the daemon runs with the provider `memory`. | Add `--provider cloudflare`; for the panel, start the daemon with it. |
| `stage: "secrets"` | A secret that the release needs was removed, or it cannot be decrypted: `age` is not installed, the key is missing, or the daemon's user may not read it. Nothing was started or stopped. | The `error` says which. Set the secret again or deploy a new release; install `age`; put `<state-dir>/keys/age.key` back from your backup; make the daemon's user its owner. |
| `stage: "up"` | Compose error: port already in use, container name conflict from a different Compose project, missing secret file, invalid memory string, volume problem. | Read the job `output` (clipped `up: failed ... stderr=...`) and the generated Compose file at `compose_path`; run it manually; check `docker ps -a`, published ports (`127.0.0.1:<host_port>`), that `/etc/vessel/secrets/<project>/<env>/<NAME>` files exist, and that no foreign container owns `vessel-<project>-<environment>-<workload>`. |
| Wrong project/container mismatch on second deploy | A container with the same name was created outside Vessel's Compose project. | Inspect labels; remove the stray container (`docker rm -f`) and redeploy (Vessel Compose sets top-level `name: vessel-<project>-<env>`). |
| `stage: "readiness"`, `readiness probe failed for /path` | The service did not answer `http://127.0.0.1:<host_port><readiness>` within 10 attempts × 500 ms (60 behind the proxy), `curl` is missing/failing, wrong `readiness` path or `host_port`, or app binds a different port. | Check `curl -v http://127.0.0.1:<host_port><readiness>`; inspect `docker logs <container>`; fix `port`/`host_port`/`readiness` in the manifest (re-plan needed) or make the service start faster; verify `curl` exists on the host (runtime image includes it). |
| `stage: "readiness"`, `the container does not stay up` / `restarted right after it started` | No `readiness` is set, and the container ended or restarted within 3 seconds. | `docker logs <container>`; fix the start-up error. |
| `stage: "readiness"`, `the app did not answer HTTP on its port` | Behind the proxy, without `readiness`: nothing answered on `port` within about 30 seconds. | Check that the app listens on `port` and on `0.0.0.0`, not only on `127.0.0.1` inside the container. |
| `stage: "proxy"` or `"switch"` | The proxy does not run or did not take the new route, often because another process holds the stable port. The old release keeps serving. | Read the `switch:` line in the output; `systemctl status vessel-proxy`; `ss -ltnp` for the port. |
| `another vessel command is changing the proxy` | A deploy is switching traffic, or a CLI command was killed while it did. | Try again; a lease left by a killed command runs out after 10 minutes. |
| `conflict`: `no proxy runs for '...'` | `proxy enable` could not reach the proxy process. | Start the `vessel-proxy` service with the same `--state-dir`, as the same user. |
| Apps refuse connections | The proxy does not run. | `systemctl restart vessel-proxy`; `journalctl -u vessel-proxy`. |
| `vessel: Bad Gateway` (502) | The proxy runs, but the app did not take a connection for 3 seconds or closed it without an answer. | `vessel proxy status` shows the private port of each app; `docker ps` and `docker logs`. |
| Failure output shows `compensate: ok` | Expected: the previous active release's Compose file was brought back up after a failed candidate. | The placement still points at the previous release. Fix the cause and redeploy (new idempotency key). |
| Failure output shows `compensate: failed` or no compensation line | No previous active release (first deploy), or the previous Compose file is missing, or Docker failed again. | For a first deploy the placement stays `planned`/`active_release = 0`. For missing files check `--state-dir` consistency; use [Manual escape path](escape.md) to restore the previous release manually. |
| `not_found`: `compose file for release N` on rollback | Rollback cannot find `<state-dir>/releases/<id>/compose.yaml` (different `--state-dir`, files cleaned, different host). | Run rollback on the host/state-dir where the release was created; inspect `vessel history` for `compose_path`; restore the file from backup if needed. |
| Rollback succeeded but data looks wrong | Rollback restores image/config references only; it does not undo migrations or volume changes. | Restore data from backups or run an explicit reviewed migration; see [Manual escape path](escape.md#deploy-or-roll-back-manually). |
| `rollback` dry-run fails `forbidden`/`not_found` | Wrong role or wrong workload/env/project (defaults to production). | Pass `--env`, `--project`; use an allowed role. |
| Deploying from inside the Docker image fails at `pull` | Runtime image has no Docker CLI/Compose or socket. | Run the daemon binary on the host (recommended) or extend the image with Docker CLI/Compose and mount `/var/run/docker.sock` (host-privileged). |
| Windows: Docker commands fail | Docker Desktop not running, PATH/alias issues. | Start Docker Desktop; verify `docker compose version` in the same shell; Vessel spawns `docker.exe`/`curl.exe` via PATH (not PowerShell aliases). |

Manual recovery commands for any failed deploy live in [Manual escape path](escape.md#deploy-or-roll-back-manually).

## Daemon and RPC

| Symptom / message | Cause | Fix |
|---|---|---|
| `unsupported`: `daemon socket mode requires Linux or macOS` | Windows lacks `std.sys.Unix` support. | Run daemon/rpc on the Linux server; use local CLI commands on Windows. |
| `storage`: `cannot listen on '<socket>'` | Socket directory missing/unwritable, path too long (>107 bytes on Linux / 103 on macOS), or a stale entry cannot be removed. | Use a short path under `/run/vessel` (systemd `RuntimeDirectory=vessel`, mode 0750); ensure the daemon user owns the directory; inspect `ls -ld /run/vessel`. The daemon removes a stale socket it can delete before listening. |
| Error envelope from `vessel rpc`: `storage`, `cannot connect to daemon socket '<path>'` (exit 2) | Daemon not running, different `--socket` path, or permission denied (not in the socket group). | Check `systemctl status vessel`, `ls -l /run/vessel/daemon.sock`, pass the same `--socket`; verify the principal user is in group `vessel` and the unit uses `UMask=0007`/`RuntimeDirectoryMode=0750` (socket 0770). |
| Response `ok:false`, `error_code: "forbidden"`, `error_message: "no principal for local uid <uid>"` | The calling OS uid has no `principals` row. | Find the uid with `id -u <user>` and run `vessel principal add <name> --role <role> --uid <uid>` on the daemon DB; keep `--uid` unique per principal. |
| Response `ok:false`, `error_message: "unknown role '<role>'"` | Principal row has an invalid role. | Update the principal with one of `observer`, `deployment_agent`, `production_ci`, `edge_operator`, `administrator`. |
| Response `ok:false`, `error_message: "role '<role>' cannot <op>"` | Role matrix denial or environment restriction. | Use an allowed role/op; see [Daemon and RPC](daemon-rpc.md#roles-and-capabilities). Deployment agents cannot target production; production CI cannot plan/apply. |
| Response `ok:false`, `error_code: "execution"`, `error_message: "cannot read peer credentials"` | Socket peer lookup failed (wrong socket type/closed connection). | Connect via the URL the daemon listens on (`vessel rpc --socket ...`); ensure the daemon socket is a Unix stream socket. |
| Response `ok:false`, `error_code: "execution"`, `error_message: "socket read failed"` / write failed | Client disconnected mid-frame or peer closed before reply. | Retry the request; check the daemon is alive and not restarting. |
| Response `ok:false`, `error_code: "bad_request"`, `error_message: "invalid JSON input"` | Request line is malformed JSON, or `payload` is an object instead of a JSON-encoded string. | Send one line: `{"v":1,"id":"...","op":"...","payload":"<escaped JSON string>"}`; see [Daemon and RPC](daemon-rpc.md#protocol). |
| Response `ok:false`, `error_message: "unknown op '<op>'"` / `"unsupported protocol version <v>"` / `"unknown role ..."` | Typo in `op`, `v` ≠ 1, or invalid identity/role. | Use an op from the table: `status`, `servers.list`, `routes.list`, `job.get`, `logs`, `history`, `plan.create`, `apply`, `deploy`, `rollback`, `audit.list`; set `"v": 1`. |
| Response `ok:false`, `error_message: "role '<role>' cannot read audit events"` | `audit.list` is administrator-only. | Call `audit.list` as an administrator principal; export from the host with `vessel audit list` instead of granting observer audit access. |
| Response/CLI: `bad_request`, `frame too large` | Frame over 64 KiB (`MAX_FRAME_BYTES`) — commonly `plan.create` with a large manifest+inventory payload, or a huge `id`/`payload`. | Reduce payload size (split routes/workloads or shorten manifest); encode compact JSON. The limit is a compile-time constant (`rpc.blood`). |
| `bad_request`, `empty frame` | Blank line sent to daemon or empty stdin to `vessel rpc`. | Send a complete JSON request line ending in `\n`. |
| `vessel rpc` prints `{"ok":false,...}` and exits 0 | That is a daemon-level response (the bridge worked). | Read `ok`, `error_code`, `error_message` in the printed JSON; exit code 0 is transport-level success. |
| `vessel rpc` prints error envelope and exits 2 | Bridge-level failure (connect, oversized/empty stdin, stdin read). | See the message; check socket path/daemon/permissions; keep request under 64 KiB. |
| Response `ok:false`, `error_code: "execution"`, `error_message: "connection read timed out"` | The client opened the socket but did not send a complete request line within the 10 s read deadline (`READ_TIMEOUT_NS`, 10 ms poll steps). Connection handling is serial, so the next client waits up to that deadline. | Send one complete JSON line (`\n` terminated, <64 KiB) immediately and flush stdin; check the SSH/RPC wrapper pipes stdin through and closes it. Restart the daemon (`systemctl restart vessel`) if a non-client issue is suspected. |
| Response `ok:false`, `error_code: "execution"`, `error_message: "socket setup failed"` | Making the accepted socket non-blocking for the bounded read failed (closed/invalid descriptor). | Retry the request; check daemon health/logs. |
| Daemon slow to answer | Connections are answered one at a time: an `apply` waiting for Cloudflare or a stalled client (up to 10 s) holds up the next one. Deploys and rollbacks run in the background and do not. | Wait for the `apply`; restart the daemon if it stays stuck. |
| Job `failed` with `interrupted: the daemon stopped before this job finished`, placement `interrupted` | The daemon was restarted or killed during the job. | Check the container (`docker ps`), then deploy again with a new idempotency key. |
| Job stays `queued` | An earlier job is still running; one worker runs them in order. | See `jobs.list` for the running one. |
| Setup: `missing on this machine: …` | A program that Vessel needs is not there. | `sudo vessel setup --install`, or install it yourself. A Docker without its Compose plugin has to get that from where Docker came from. |
| Setup: `… is set up in another way` | A service file names another user or other paths. | Keep that setup and add what is missing [by hand](deployment.md#host-deployment-recipe-design-intent-verified-components-marked), or move the file away if nothing uses it. |
| Setup: `the panel does not answer on port 7781` | Something else has that port, or the panel ended. | `journalctl -u vessel-panel`. |
| Panel: `unknown role 'panel'` | The server runs an older Vessel. | Update it there, then check the server again. |
| Panel: `the panel's key opens a shell` | The line in `authorized_keys` lacks `restrict,command=…`. | Use the whole line from **Add a server**. |
| Panel: `cannot reach '<server>'`, `Host key verification failed` | The server has another host key than the one you confirmed. | Find out why. If it was reinstalled, remove the server from the panel and add it again. |
| Panel: `bad_host` or `proxied` | It was opened under another name, or a proxy is in front. | Use `127.0.0.1`, or start it with [`--public-url`](panel.md#cloudflare-access). |
| Panel: `431` from the browser | More than 32 headers or 8 KiB of them. | See [Cloudflare Access](panel.md#cloudflare-access). |
| `vessel ui`: `bad_token` / `bad_host` | Old tab or address, or the page was opened under another name. | Open the address that the running `vessel ui` printed. |
| `storage`: `cannot open database` when running `vessel` as a non-owner user | Local CLI mode opens the SQLite DB; remote principals should not use local CLI. | Remote agents should call `vessel rpc` (no DB); only admin/console users run local CLI, or fix DB permissions. |

## Docker image and CI

| Symptom | Cause | Fix |
|---|---|---|
| Docker build fails fetching `blood-0.0.23-linux-*.tar.gz` | Network proxy/rate limit, or wrong `TARGETARCH`. | Retry with network access; ensure buildx sets `TARGETARCH` (`amd64`/`arm64`); override `BLOOD_VERSION` only deliberately. |
| `sha256sum -c` fails in Docker build | Archive checksum mismatch (wrong version/arch or tampered download). | Do not continue; verify the upstream `SHA256SUMS.txt` for the pinned version and rebuild. Do not disable verification. |
| `blood pkg lock` fails in Docker build/CI | Network unavailable or GitHub access blocked. | Allow outbound HTTPS to GitHub (release + package fetch). |
| CI `arm64` job never schedules | Your GitHub plan/org may not have `ubuntu-24.04-arm` hosted runners. | Remove the arm64 matrix entry in `.github/workflows/release.yml` or use your own arm runner. |
| `gh release create` permission denied | Missing `contents: write` or protected tag. | Workflow declares `permissions: contents: write`; confirm your org allows `GITHUB_TOKEN` write and tag protection rules. |
| GHCR push denied | Missing `packages: write`, or package already owned by another namespace. | Ensure `permissions: packages: write`, use the lowercase owner image name (`ghcr.io/<lowercase-owner>/vessel`), and check package visibility settings. |
| GitHub Actions not triggered for release | Release workflow only runs on tags `v*`. | Push a tag: `git tag v0.1.0 && git push origin v0.1.0` (or run the documented manual steps in [Deployment and releases](deployment.md#cutting-a-release-manually-no-github-actions)). |

## Lint, checks and tests

| Symptom | Cause | Fix |
|---|---|---|
| `blood lint` reports dependency advisories after changing dependencies | `blood lint` spans fetched packages (`bsqlite`) as well as project files. | The project's `blood-lint.json` allow-list suppresses accepted rules; if new rules appear, review and either fix or extend the allow list with a note in [Development guide](development.md#lint-policy). |
| `blood lint --fix` broke package mounts | Auto-fix wrote into a fetched dependency. | Remove that package directory (make writable first) and `blood pkg fetch`; prefer `blood lint --fix <own-files...>`. |
| `blood check` reports `type_mismatch`/`unhandled_failure` after edits | New code calls a `fails { VError }` function without `?`/`catch`/`??`, or mixes `u64`/`i64` (e.g. `std.time.millis` takes `i64`, `Clock.sleep` durations). | Propagate with `?`, handle with `catch`, or convert explicitly (`to_i64()`/`to_u64()`); keep public functions failing only `VError`. |
| Tests time out or are flaky on a slow machine | Readiness tests use `Clock.Fixed` (instant) so they should be fast; real readiness loops in deployments use wall time. | Run `blood test -k '<name>'` to isolate; inspect `vessel job get` output for real deployments. |
| Windows tests hit POSIX-only paths | Unix socket/daemon tests live in `daemon_tests.blood` (Linux/macOS-only and guarded to return early on Windows); sshd/e2e checks run in Linux containers via `scripts/e2e-*.sh`. The unit suite itself is cross-platform (45/45). | Use the Linux container commands in [Development guide](development.md#verification-on-linux-and-arm64) (and `scripts/e2e-linux.sh` / `scripts/e2e-sshd.sh`) for daemon/rpc/sshd verification. |

## Where else to look

- [CLI reference](cli.md) — exact response shapes, flags, exit codes.
- [Manifests and Compose](manifest.md) — schema and validation rules.
- [Daemon and RPC](daemon-rpc.md) — protocol, roles, host wiring.
- [Deployment and releases](deployment.md) — prerequisites, workflows, Docker, host recipe.
- [Manual escape path](escape.md) — operate/roll back/decommission without Vessel.
- Blood tooling: `blood guide`, `blood show --docs <symbol>`, `blood map --docs`, `blood test -k '<name>' --trace`.
