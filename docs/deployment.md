# Deployment and releases

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

This page covers host prerequisites, building/releasing the binary and container image, the GitHub Actions workflows, the server-side wiring recipe, the Cloudflare edge provider, secrets/backup operations and the ingress/proxy decision. It also states the current automation boundaries so you know what is tested today versus what remains a recipe.

## Install

```sh
curl -fsSL https://vesselops.dev/install.sh | sudo sh
```

This installs the newest release in `/usr/local/bin` on Linux x86-64 or ARM64, after a check of its SHA-256. Without root it goes to `~/.local/bin`; `INSTALL_DIR` names another directory. The sections about Blood and building are for people who change the code, or who use Windows or macOS.

## Set up a server

```sh
sudo vessel setup              # stops before the first change if a program is missing
sudo vessel setup --install    # installs Docker, age and what else is missing
```

At the end it prints a link. The panel answers on the server itself only, so open the way from your own computer with the command under `tunnel`, then open the link there and choose a password:

```sh
ssh -N -L 7781:127.0.0.1:7781 you@your-server
```

Still by hand: a [domain](#cloudflare-edge-provider) with its Cloudflare tunnel, and the [connection to GitHub](builds.md#connect-a-server-to-github) on the Servers page.

**What it does:**

- makes the system users `vessel`, for the daemon and the proxy, and `vessel-panel`. **`vessel` is in the group `docker`, which is as good as root.** The panel's user is not, and cannot read the daemon's database.
- writes and starts `vessel.service`, `vessel-proxy.service` and `vessel-panel.service` in `/etc/systemd/system`
- turns on [updates without a gap](#updates-without-a-gap), and adds this machine to the panel

Data is in `/var/lib/vessel` and `/var/lib/vessel-panel`. No port is opened to the internet.

**Run it again** after an error, or for a new link. It never changes a service file that is there, so your own options stay. If a file names another user or database than the ones here, it stops with `conflict`. Next to a daemon from before it does not add the proxy, because each app would have one short gap from it.

`scripts/e2e-setup.py` tests all of this in CI on Ubuntu 24.04, with real systemd and Docker. Other systems with systemd and apt or dnf should work; we have not tried them.

### A server without a panel

One panel is enough for many servers. It can [set up another one](panel.md#more-servers) with its password, or with this command there:

```sh
sudo vessel setup --install --panel-key 'ssh-ed25519 AAAA…'
```

## Host prerequisites

| Target | Requirements |
|---|---|
| Linux x86-64 server | CPU x86-64-v3 (Haswell / AMD Zen or newer; AVX2), glibc ≥ 2.27, Docker Engine + Compose v2 plugin, `curl`, OpenSSH, cloudflared, systemd; `age` 1.0 or newer for `vessel secrets set`; the Buildx plugin and `openssl` for [builds](builds.md); optional `sops` (secrets sync) and `restic` (backups) |
| Linux arm64 server | CPU Armv8.2 with dot product (Graviton2 / Raspberry Pi 5 class; `BLOOD_CPU=generic` builds for older CPUs), glibc ≥ 2.27, Clang 16+ only if building on the host, plus the x86-64 runtime requirements |
| Windows dev machine | Blood 0.0.23 (Windows support is experimental; official `blood-0.0.23-windows-x86_64.zip` is published and can be installed via the upstream `install.ps1 -Version 0.0.23`), Clang 16+/LLVM with `lld-link`, MSVC Build Tools + Windows SDK, Docker Desktop for live deployments, `curl.exe` (bundled) |
| macOS dev machine | Blood 0.0.23 release archive, Xcode Command Line Tools (Clang 16+), Docker Desktop; untested for this project |
| Linux dev machine | Blood 0.0.23 release archive (`install.sh --version 0.0.23`), Clang 16+, Docker (optional for live deploy), `curl` |

Install Blood:

```sh
curl -fsSLO https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh
sh install.sh --version 0.0.23
export PATH="$HOME/.blood/bin:$PATH"
blood --version   # blood 0.0.23
```

The compiler version is pinned to 0.0.23 because that is the syntax snapshot this project is built and tested against (see [Development guide](development.md)).

## Building locally

```sh
# Linux / macOS
blood pkg lock && blood pkg fetch      # per-platform lock; see package.lock caveat
blood check
blood test
blood lint
blood build vessel.main -o dist/vessel
dist/vessel help
```

Windows PowerShell equivalent (using the repository's Windows-generated `package.lock`):

```powershell
blood pkg fetch
blood check
blood test
blood lint
blood build vessel.main -o dist\vessel.exe
dist\vessel.exe help
```

Outputs: a single native executable (`vessel` / `vessel.exe`) with CLI, `rpc` and `daemon` modes. `vessel rpc` and local CLI commands need no extra runtime besides `curl` and `docker compose` when they actually deploy.

## GitHub Actions workflows

Two workflows live in `.github/workflows/`:

### `ci.yml` — pull requests, `master` and every night

- **When:** on pull requests, on pushes to `master`, every night and by hand. The nightly run and one started by hand (`gh workflow run ci.yml --ref BRANCH`) do the full set, with the ready-made apps and all kinds of database. A branch without a pull request does not run by itself. A new push to a pull request cancels the run of the push before.
- **`check`**: installs Clang and Blood 0.0.23 (`.github/actions/setup-blood`, shared with the release), relocks and fetches packages for Linux, runs `blood check`, `blood lint`, `blood test`.
- **`build`** (beside `check`): builds `vessel.main`, smoke-runs `vessel help` and keeps the binary for the jobs below.
- **`integration`** (needs `build`): runs `scripts/e2e-linux.sh` (plan/apply/audit, daemon + DB-free RPC bridge over Unix socket, secrets sync with a stand-in `sops` binary), `scripts/e2e-relay.py`, `scripts/e2e-settings.sh`, `scripts/e2e-sshd.sh` (sshd forced command → RPC bridge → daemon peer-uid identity for an administrator and an observer OS user), `scripts/e2e-panel.py` and `scripts/e2e-builds.py app`, one after another.
- **`gapless`** (needs `build`): runs `scripts/e2e-gapless.sh` on a runner of its own, because it restarts Docker and measures gaps.
- **`update`** (needs `build`): runs `scripts/e2e-update.sh` and then `scripts/e2e-setup.py` and `scripts/e2e-remote.py` on a runner of its own, because they install Vessel as systemd services.
- **`databases`** (needs `build`): runs `scripts/e2e-databases.py`, split into `restores` and `crashes`; SQLite always, the four database servers only in the full set.
- **`apps`** (needs `build`, only in the full set): runs `scripts/e2e-apps.sh`.
- **`builds`** (needs `build`): runs `scripts/e2e-builds.py` (`dockerfile`, `interrupted`, `railpack`) for apps of this repository, built from the real GitHub with real Docker, and `preview`, which gives the pull request itself a [preview](previews.md).
- **`docker`** (waits for nothing): builds the Dockerfile with Buildx (`load: true`, no push) and smoke-runs `vessel help` inside the image. It reads the GHA cache; only pushes to `master` save it.

### `release.yml` — tags `v*` only

Set the new version in `update.blood` (`VERSION`) and `package.blood`, and write the notes in `docs/releases/v0.4.0.md`. Merge that, then push the tag: `git tag v0.4.0 && git push origin v0.4.0`. The release stops if the binary says another version than the tag, and publishes nothing on GitHub without the notes. Set `RELEASE_TAG` in `site/src/shared.ts` afterwards.

- **`build-linux`** matrix on `ubuntu-24.04` (x64) and `ubuntu-24.04-arm` (arm64): installs Blood 0.0.23, relocks/fetches, runs check, lint and the full test suite, builds `dist/vessel-linux-<arch>`, runs `scripts/e2e-linux.sh` on the built binary, packages `vessel-linux-<arch>.tar.gz`, and uploads it as an artifact. If your account does not have arm64-hosted runners, remove the `ubuntu-24.04-arm` entry from the matrix and build arm64 elsewhere.
- **`docker`** (beside `build-linux`): builds the image for `linux/amd64` and `linux/arm64`, each on a runner of that architecture, and pushes both to `ghcr.io/<lowercase-owner>/vessel` by digest, without a tag.
- **`image`** (needs `build-linux` and `docker`): joins the two digests into one multi-architecture image and tags it `:<tag>` and `:latest`. If a test failed, no tag moves.
- **`release`**: downloads both archives, writes `SHA256SUMS.txt`, and creates/updates a GitHub release with the archives and checksums using `gh release create`.

Notes and validation status:

- The workflows ran on GitHub Actions for `master` and `v0.0.1` (Blood 0.0.22): CI `linux-x64` passed check/lint/45 tests/build, both e2e scripts, and the Docker image build/smoke; the release matrix passed on `ubuntu-24.04` and `ubuntu-24.04-arm` (tests, `e2e-linux.sh`, binary packaging) and pushed multi-arch `ghcr.io/dvaji/vessel:v0.0.1` + `:latest`. The first release run's publish job failed because `download-artifact` tried to fetch Buildx's internal `dockerbuild` artifact; the fix (`pattern: vessel-linux-*`) is in `45810a2`, and the v0.0.1 assets (`vessel-linux-x64.tar.gz`, `vessel-linux-arm64.tar.gz`, `SHA256SUMS.txt`) were published from that run's artifacts. Future tags run the fixed publish job end-to-end.
- `actions/checkout@v4`, `actions/upload-artifact@v4`, `actions/download-artifact@v4`, `docker/setup-buildx-action@v3`, `docker/login-action@v3`, and `docker/build-push-action@v6` are used; pin them to commit SHAs if your organization requires immutable action references.
- Windows binaries are not built in CI (the workflows cover Linux x64/arm64); Blood 0.0.23 publishes an experimental Windows zip and local Windows builds are verified (see [Development guide](development.md)).

### Cutting a release manually (no GitHub Actions)

```sh
blood pkg lock && blood pkg fetch
blood check && blood lint && blood test
blood build vessel.main -o dist/vessel
tar -czf dist/vessel-linux-x64.tar.gz -C dist vessel
sha256sum dist/*.tar.gz > dist/SHA256SUMS.txt
docker build --build-arg BLOOD_VERSION=0.0.23 --build-arg VERSION=v0.1.0 -t ghcr.io/<owner>/vessel:v0.1.0 .
docker push ghcr.io/<owner>/vessel:v0.1.0
gh release create v0.1.0 dist/*.tar.gz dist/SHA256SUMS.txt --title "Vessel v0.1.0"
```

## Docker image

`Dockerfile` is a multi-stage build:

- **build:** `ubuntu:24.04` + `ca-certificates clang curl git lld`; downloads the pinned Blood archive for `TARGETARCH` (`amd64` → `x86_64`, `arm64` → `arm64`) and verifies its SHA-256 before extracting; copies the source; runs `blood pkg lock && blood pkg fetch && blood check && blood build vessel.main -o /out/vessel` (the relock step handles the platform-specific `bsqlite` hash).
- **runtime:** `ubuntu:24.04` + `age ca-certificates curl openssh-client`, a non-root `vessel` system user (`/var/lib/vessel` home), the binary at `/usr/local/bin/vessel`, OCI labels (`title`, `description`, `version`), `USER vessel`, `WORKDIR /var/lib/vessel`, `ENTRYPOINT ["vessel"]`.

```sh
docker build -t vessel:local .
docker run --rm vessel:local help
docker run --rm -v vessel-data:/var/lib/vessel vessel:local status
```

Caveats:

- The runtime image is enough for the CLI and the daemon control plane. Deploying **from inside the container** requires a Docker CLI with the Compose plugin and access to the Docker socket mounted into the container; running `vessel daemon` directly on the host (systemd recipe below) is recommended for daemons that execute Docker workloads.
- The image is `linux/amd64` or `linux/arm64` depending on the build platform/`--platform`; the release workflow builds both.
- `.dockerignore` excludes `.git`, `.blood`, `.vessel`, `dist` and build outputs so the build context stays small.
- **Verified earlier:** the image built successfully (140 MB runtime image), ran `vessel help` / `vessel status` as the non-root `vessel` user, and the build-stage image passed `blood check`, `blood lint` and `blood test` (31/31 — before the hardening/edge/secrets additions and the Blood 0.0.22 toolchain bump). The current 45-test suite and e2e scripts are run by the container CI job; the GitHub-hosted workflow run itself was not triggered from this environment.

## Host deployment recipe (design intent, verified components marked)

[`vessel setup`](#set-up-a-server) does steps 1 and 2 and registers the panel. This is for the rest, and for doing it by hand.

The full system spans trust boundaries outside this repository (Cloudflare account, cloudflared connectors, OpenSSH, Docker). This is the intended wiring; the parts this MVP implements are marked.

1. **Install the binary and directories** (tested: build/CLI on Linux): install `vessel` in `/usr/local/bin` ([Install](#install)); create user/group `vessel`; create `/var/lib/vessel` (state/db) and `/etc/vessel/secrets` (0600, not managed by Vessel).
2. **systemd unit** ([Daemon & RPC](daemon-rpc.md#host-wiring) has the full unit): `vessel --db /var/lib/vessel/vessel.db daemon --socket /run/vessel/daemon.sock --state-dir /var/lib/vessel/state` as `vessel:vessel`, `UMask=0007`, `RuntimeDirectory=vessel` (0750). Add `--provider cloudflare --cloudflare-config /etc/vessel/cloudflare-curl.conf` if RPC `apply` should use the Cloudflare adapter (default `memory`). Verified in a Linux container: daemon socket, peer-uid identity resolution, DB-free RPC bridge, read timeout, and an sshd forced-command path with two distinct OS users (`scripts/e2e-sshd.sh`). `scripts/e2e-setup.py` runs the unit with a real systemd.
3. **Principals** (tested): `vessel --db /var/lib/vessel/vessel.db principal add admin --role administrator --uid <uid>` etc.; one OS user per principal in group `vessel`. Verify with `id -u <user>`.
4. **SSH ingress** (forced-command path exercised in a container with local sshd, not via Cloudflare Access): sshd binds loopback; a per-host management tunnel (`cloudflared`) with Cloudflare Access terminates at sshd; each principal's key has `command="/usr/local/bin/vessel rpc --socket /run/vessel/daemon.sock",no-port-forwarding,no-X11-forwarding,no-pty`; clients use `ssh -o ProxyCommand="cloudflared access ssh --hostname %h"` with `BatchMode=yes` and `StrictHostKeyChecking=yes`. Cloudflare Access service tokens for unattended CI, SSO for humans. `scripts/e2e-sshd.sh` proved the sshd forced command → `vessel rpc` → daemon peer-uid mapping with administrator (status ok) and observer (audit/deploy `forbidden`) OS users. See [Vessel-Architecture.md](../Vessel-Architecture.md) and Cloudflare's references.
5. **Application ingress** (route records tested with memory provider; Cloudflare adapter fake-runner tested): each exposed hostname maps through Cloudflare DNS/Access and a cloudflared application tunnel to a loopback port (`127.0.0.1:<host_port>`): the Compose file generated by Vessel publishes only loopback ports. Unknown hosts should be rejected at the proxy layer; public aliases to protected (`access`) services are rejected by manifest validation. Tunnel ingress mappings are pre-provisioned; see [Cloudflare edge provider](#cloudflare-edge-provider) and [Ingress and proxy choice](#ingress-and-proxy-choice).
6. **Secrets:** set them with `vessel secrets set`, see [Variables and secrets](#variables-and-secrets). Or keep them in files (Compose references tested; `vessel secrets sync` e2e-tested with a stand-in `sops` binary): decrypt with SOPS+age into `/etc/vessel/secrets/<project>/<environment>/<NAME>` (0600, group-readable by the container user or bind via the daemon) using `vessel secrets sync` or your own tooling; Compose mounts them under `/run/secrets/<NAME>`. Job output is scrubbed of declared secret values before persistence. See [Secrets, backups and restore](#secrets-backups-and-restore).
7. **Fleet inventory** (tested file editing/fake transport; ssh path only against an unreachable host): commit `vessel-inventory.json` in private Git (no secrets); agents run `vessel fleet status` or the daemon `status` op for per-host data. Offline hosts are `unknown` with `partial: true`.
8. **CI deployment flow** (tested pipeline pieces; GitHub workflow provided): build images in GitHub Actions, push multi-arch images to GHCR, submit an approved digest to the target daemon as `production_ci` via the restricted `vessel rpc` forced command (`deploy` op; `environment: production` requires `@sha256:`). Deployment agents may target non-production environments only. The reply to `deploy` only says that the job is queued: poll `job.get` until its `state` is `done` or `failed`, and fail the CI step on `failed` ([Jobs](daemon-rpc.md#jobs)).
9. **Monitoring and backups** (monitoring external; backup recipe drilled in a container): keep Grafana/VictoriaMetrics/VictoriaLogs independent; back up the SQLite control DB, release files and data volumes with Restic per [Secrets, backups and restore](#secrets-backups-and-restore) and [Manual escape path](escape.md). The control DB now runs with `PRAGMA synchronous = FULL` (set by `init_schema`) and `meta.schema_version = 7`.
10. **Removal / escape:** see [Manual escape path](escape.md); Vessel is deletable while workloads keep running.

### Upgrade

```sh
vessel update --check             # is there a newer release?
sudo vessel update --restart      # install it and restart the services
sudo vessel update auto on        # do that every day; `off` ends it
```

`vessel update` changes nothing before the new binary has the published SHA-256, says the expected version, and has opened a copy of your control database. Then:

- The old binary stays as `/usr/local/bin/vessel.old`, and a copy of the database from before as `/var/lib/vessel/vessel.db.before-update`. The next update replaces both.
- `--restart` restarts the daemon and the panel. Your apps keep running. While a deploy, backup or other job is unfinished it stops with `conflict`, because a restart would end that job.
- If a service does not stay up, the old binary comes back, and the services start again with it. Only when the new version has a new database version it stays, because the old one could not open the database: stop the service, put both copies back, delete `vessel.db-wal` and `vessel.db-shm`, and start it.
- **The proxy is not restarted**, as all apps behind it would be unreachable for a moment. The answer names it in `needs_restart`; run `systemctl restart vessel-proxy` when it suits you.
- It finds services by the path of the binary in `ExecStart`. Without systemd, restart what runs Vessel yourself. For the container image, pull the new tag instead.
- The panel's own database (`panel.db`) is not copied. Back it up yourself.

With `auto on`, a timer runs this once a day at a random time after midnight, and tries again every 15 minutes, eight times at most, when a job was running. See `journalctl -u vessel-update`. It trusts whoever can publish a release of Vessel on GitHub: the checksums protect against a damaged download, not against a release by somebody who took over the account. Leave it off if you want to read the release notes first.

v0.1.0 and older have no `vessel update`: run the install script once more and restart the services.

- By hand: replace `/usr/local/bin/vessel` with the new binary and restart `vessel daemon`. Schema init is idempotent and runs `PRAGMA synchronous = FULL`. `meta.schema_version` records the schema (`7`); a binary that finds a newer schema version refuses to start with `unsupported` (`control database schema version N is newer than this binary supports (6)`), so never downgrade against a newer DB. Version 2 added two columns to `releases`, version 3 one more and the table `settings`, version 4 the three tables for backups, version 5 the tables for builds, version 6 one more column of `releases` and the table for previews. The first start of a newer binary does this, and older binaries then refuse the database, so back up `--db` and `<state-dir>` before upgrading. Release IDs and history persist. Keep the old binary until acceptance.
- If you use [the proxy](#updates-without-a-gap), restart it too when you want [previews](previews.md): `systemctl restart vessel-proxy`. An older one keeps serving your apps, but knows no previews.
- Code changes should follow the pinned Blood snapshot; re-run the full gate ([Development guide](development.md)) and the container checks.

## Cloudflare edge provider

**This is for a tunnel that you set up yourself.** To let Vessel do it with one token, see [Domains with Cloudflare](domains.md).

The Cloudflare adapter is selected per invocation: `vessel apply --plan ID --provider cloudflare [--cloudflare-config PATH]`, or for RPC `vessel daemon --provider cloudflare --cloudflare-config PATH`. Defaults remain the deterministic `memory` provider and `/etc/vessel/cloudflare-curl.conf`.

Prerequisites:

1. Inventory carries Cloudflare ids: `zones[].account`, `zones[].zone_id`, and `servers[].tunnel_id` (see [Manifests and Compose](manifest.md#inventory)). Missing/invalid ids fail the corresponding provider step with a clear error (`account id`, `zone_id`, `tunnel_id`).
2. Create a scoped API token (least privilege: DNS edit for the zones, Access apps/policies edit for the account) and store it only in a 0600 curl config file readable by the operator/daemon user:

   ```text
   # /etc/vessel/cloudflare-curl.conf  (chmod 0600)
   header = "Authorization: Bearer <scoped-api-token>"
   ```

   Vessel passes the path via `--config` and forces `--proto =https`; the token is never put in argv, payloads, plans or logs.
3. Pre-provision the cloudflared tunnel ingress mapping for each route host (`hostname` → `http://127.0.0.1:<host_port>`, catch-all `http_status:404`). The adapter does not rewrite tunnel configuration, so unmanaged ingress rules cannot be clobbered.

What the adapter does (`vessel.edge.cloudflare_op`, fixed-argv `curl` through the normal runner):

- `ensure_access` (routes with exposure `access`): looks up the Access app for the domain; creates a `self_hosted` app (`session_duration: 24h`) when absent; then ensures at least one policy exists, creating `vessel-allow-authenticated` (`decision: allow`, `include: [{"everyone":{}}]`, precedence `1`) only when the app has no policies. That policy still requires Cloudflare Access authentication; tighten it in Cloudflare to specific emails/groups/service tokens as desired. For a [preview](previews.md) it creates nothing: you make one app with a wildcard, such as `pr-*-shop.example.com`, and previews wait until it has a policy.
- `ensure_route`: local no-op returning id `local:<host>` (Compose already binds the loopback port; tunnel ingress is pre-provisioned).
- `ensure_dns`: lists CNAME records for the host in the zone. Missing → creates proxied CNAME `<host>` → `<tunnel_id>.cfargotunnel.com`. Existing matching proxied record → reuses its id. Existing record with different content/target or unproxied → fails (`not managed by Vessel`) instead of overwriting.
- `remove_dns` (compensation): deletes only a record whose content matches this server's tunnel target; non-matching records are refused (`refusing to delete ... not managed by Vessel`); a missing record is a no-op.
- `remove_route`: local no-op.

Verification: 6 unit tests in `edge_tests.blood` use a fake runner to assert the curl argv (token config only, `--proto =https`, JSON bodies) and response handling for Access app/policy create/reuse, DNS create/reuse/conflict, managed/unmanaged delete and transport/config/inventory errors. **No live Cloudflare API calls have been made.** For a first rollout, use a disposable zone or test host, run `apply --provider cloudflare`, inspect `vessel routes list` (`access_app_id`/`dns_record_id` populated with Cloudflare ids), verify DNS/Access in the Cloudflare dashboard, then exercise a failing route to observe compensation and audit events.

## Variables and secrets

An environment, such as `shop` in `production` on one server, has variables and secrets. Every workload in it gets them, and `--workload` sets one for a single workload, which then wins.

| | Variable | Secret |
|---|---|---|
| For | log level, region, feature switches | passwords, tokens, keys |
| Who can read it back | every role | nobody: there is no command for it |
| Where it is | database and Compose files, in the open | database, encrypted with [age](https://age-encryption.org) |
| In the container | environment variable | environment variable, or the file `/run/secrets/<NAME>` when the manifest lists the name under `secrets` |
| After `vessel rollback` | the value the old release had | today's value, because the old one may no longer be valid |
| After a failed deploy | the value the old release had | the value the old release had |

```sh
sudo apt install age
alias v='sudo -u vessel vessel --db /var/lib/vessel/vessel.db --state-dir /var/lib/vessel/state'
v vars set LOG_LEVEL=info --server hel-1 --project shop
v secrets set DATABASE_URL --server hel-1 --project shop < url.txt
v deploy api --server hel-1 --project shop --image ghcr.io/owner/api@sha256:...
```

Run it as the user of the daemon and with its `--state-dir`, as above: the key belongs to whoever sets the first secret, and the daemon has to read it.

A change does not touch what runs. `vars list` and every change show under `redeploy_needed` which workloads still run without it, and the next deploy brings it. More commands: [CLI](cli.md#vessel-vars-and-vessel-secrets).

**Back up the key.** The first secret of a server creates `<state-dir>/keys/age.key`, readable for its owner only. Each server has its own. Without it the secrets are lost and no release that needs one can start. Keep a copy away from the server, for example in your password manager. A backup of `/var/lib/vessel` holds the database and the key together, so whoever can open that backup can read the secrets.

A deploy or rollback decrypts first. If a secret or the key is missing, the job fails at the stage `secrets` and what serves is not touched.

If the new release fails later, the old one comes back with the secrets it had, so a wrong new password does not break both. For this, Vessel keeps the encrypted values a release started with until another release takes its place. `vessel secrets unset` therefore removes the last copy only with the next successful deploy of every workload that used it.

### Who can read what

Encryption protects a copy of the database, a list, a log or an audit trail. It does not protect from someone who controls the server:

- **root, the daemon's user and everyone who may use Docker** can read secrets, with the key or with `docker inspect`. The app needs the plain value, so the running container has it.
- **An agent that may deploy to an environment** can deploy an image that prints its environment. The role `deployment_agent` cannot deploy to production or change anything there. Give other environments their own passwords, never those of production.
- **An app can print its own secrets.** `docker logs` then shows them. Vessel replaces them only in the output of its own jobs.
- **Variables are open to every role**, `observer` included. When you turn a variable into a secret, the old value stays in the Compose files of old releases: change the password too.

`scripts/e2e-settings.sh` checks this in CI with real containers and the real `age`: values with quotes, `$` and several lines arrive exactly, and no secret is in the database, the state directory, a list or the audit trail.

## Secrets, backups and restore

### SOPS + age decrypt hook

`vessel secrets sync --file vessel.json --source DIR [--base DIR] [--dry-run]` maps every unique manifest secret name to:

- encrypted source: `<source>/<project>/<environment>/<NAME>.sops.yaml`
- decrypted destination: `<base>/<project>/<environment>/<NAME>` (default base `/etc/vessel/secrets`)

and runs the fixed argv `sops --decrypt --output <dest> <source>` (no shell) once per unique name, creating destination directories. Per-secret failures (missing source, directory creation, non-zero `sops` exit/timeout) are collected in `failed`; exit code is `1` if anything failed, `0` otherwise; `--dry-run` checks source existence and lists `planned` names without invoking `sops` or writing files.

- Keys stay external: configure age keys / KMS / SOPS config in the host's standard sops+age setup for the user running the command (e.g. `SOPS_AGE_KEY_FILE=/etc/vessel/age.key`, mode 0600). Vessel never reads key material.
- Encrypt on the operator side, e.g. `sops --encrypt --age <age-recipient> secrets-src/llmcrawl/production/DATABASE_URL.yaml > secrets-src/llmcrawl/production/DATABASE_URL.sops.yaml` (one small YAML/JSON value per secret).
- Verified in `scripts/e2e-linux.sh`: a stand-in `sops` binary asserts `--decrypt --output <dest> <source>` argv and copies the file; `vessel secrets sync` produced `synced: ["DATABASE_URL"]` and the destination file content matched. Real SOPS/age decryption was not exercised in this environment (external binary).
- Run `vessel secrets sync` on the host **before** `deploy`; containers mount each secret file as `/run/secrets/<NAME>` through Compose secret file references. Keep secret files mode 0600 and owned by the container user. When containers run as several users, use 0644 files in a 0700 directory, as [ready-made apps](apps.md#secrets) do. Job output scrubbing replaces declared secret values (≥4 chars) with `***` before job rows are persisted.

### Restic backups and restore drill

For databases and SQLite files of apps, use the [built-in backups](databases.md). This runbook is for Vessel's own state and the volumes of other apps. A copy of a running database's volume may not be readable.

Back up on the host (in production use an off-host repository; a local repository is shown for the drill):

```sh
export RESTIC_PASSWORD_FILE=/etc/vessel/restic-pass          # 0600; or RESTIC_PASSWORD/RESTIC_REPOSITORY
restic -r /var/backups/vessel-restic init
# control state (SQLite DB + release Compose files) and application data volumes:
restic -r /var/backups/vessel-restic backup \
  /var/lib/vessel \
  /var/lib/docker/volumes/vessel-* \
  --tag vessel
restic -r /var/backups/vessel-restic check
# restore drill into a scratch directory (never overwrite live state first):
restic -r /var/backups/vessel-restic restore latest --target /tmp/vessel-restore
sqlite3 /tmp/vessel-restore/var/lib/vessel/vessel.db 'PRAGMA integrity_check;'       # expect: ok
sqlite3 /tmp/vessel-restore/var/lib/vessel/vessel.db 'SELECT value FROM meta WHERE key = "schema_version";' # 7
```

- The control DB is WAL with `synchronous = FULL`; restic captures `vessel.db` plus `-wal`/`-shm` files. For a hot consistent copy either stop the daemon for the backup window, use `sqlite3 /var/lib/vessel/vessel.db ".backup '/var/backups/vessel.db.snapshot'"` / `VACUUM INTO`, or verify the restore with `integrity_check` before swapping in (restore procedure in [Manual escape path](escape.md)).
- Restore into place: stop `vessel daemon`, restore the snapshot/DB + `<state-dir>` Compose files (needed for rollback), start the daemon, verify `vessel status` (`schema_version: 7`), `vessel routes list`, `vessel audit list`.
- **Drill result (container, Ubuntu 24.04, restic from apt):** backed up a 4 KiB random data file plus a SQLite control DB (`meta` row), `restic check` reported no errors, deleted the originals, restored to a scratch target, SHA-256 matched for both files, and `PRAGMA integrity_check` returned `ok` with `schema_version = 1`.
- **Audit trail off-host:** schedule `vessel --db /var/lib/vessel/vessel.db audit list > /var/backups/vessel-audit-$(date +%F).json` (or RPC `audit.list` as an administrator) and include it in backups. `observer` cannot read audit events.

## Updates without a gap

By default a deploy replaces the container: Compose stops the old one and starts the new one, and requests in between fail. With the proxy, an app that allows it is updated with no such gap. [`vessel setup`](#set-up-a-server) turns it on for a new server. The proxy is part of the `vessel` binary and runs as its own service, next to the daemon and as the same user. By hand:

```ini
# /etc/systemd/system/vessel-proxy.service
[Unit]
Description=Vessel proxy
After=network.target
# Never give up: every app behind the proxy depends on it.
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/local/bin/vessel proxy run --state-dir /var/lib/vessel/state
User=vessel
Group=vessel
Restart=always
RestartSec=1
LimitNOFILE=65536
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/vessel/state

[Install]
WantedBy=multi-user.target
```

```bash
sudo install -d -o vessel -g vessel -m 0750 /var/lib/vessel/state   # the unit needs it to exist
sudo systemctl enable --now vessel-proxy
sudo -u vessel vessel --db /var/lib/vessel/vessel.db proxy enable --state-dir /var/lib/vessel/state
sudo -u vessel vessel --db /var/lib/vessel/vessel.db proxy status
```

Use the daemon's own database and state directory. Nothing changes for an app until its next deploy, and **nothing changes in Cloudflare**: `cloudflared` keeps using the same `127.0.0.1:<host_port>`. The proxy listens there, and each release gets a private port behind it. A `host_port` below 1024 also needs `AmbientCapabilities=CAP_NET_BIND_SERVICE` in the unit.

**Which apps.** A workload with at least one route, no `volume`, `replicas` of 1, and no `"update": "recreate"`. For a short time two copies of it run at once, and they need the memory for it. Set `"update": "recreate"` when that is not safe, for example when the app also runs scheduled jobs or migrations at its start.

**What happens in a deploy or rollback:**

1. Start the new container on its private port. The old one keeps serving.
2. Check it: the `readiness` path must answer, for up to about 30 seconds. Without `readiness`, any HTTP answer counts, and the container must then stay up for 3 seconds. Set `readiness`; it is the better check.
3. Tell the proxy the new port and ask the app once more through the stable port. Open requests stay where they are; the next request goes to the new release, also on a connection that was open before.
4. Record the new release as active.
5. Wait 10 seconds for open requests, then stop and remove the old container.

If a step before 4 fails, the new container is removed and the old one was never touched.

**What to know:**

- **The first deploy after `proxy enable` has one short gap** for each app. The old container still holds the stable port, so it must stop before the proxy can listen there. The same goes for a rollback to a release from before the proxy.
- Requests that take longer than the 10 seconds, and WebSockets to the old release, end when its container stops. Clients have to connect again.
- The promise is for traffic through the route. Other containers find the app by its name on the Docker network and can reach either copy during the update.
- The proxy does not need the daemon or Docker. It starts with the routes in `<state-dir>/proxy/routes.json`. If it stops, every app behind it is unreachable until it runs again, so let systemd restart it. A port that is not free at its start only affects that app: the proxy serves the others and tries that port again every second. `systemctl status vessel-proxy` shows which port.
- **Restarting the proxy cuts open connections**, for example to use a new version of it. After you replace the `vessel` binary the old proxy keeps running, and it only has to restart when the proxy itself changed.
- It listens on `127.0.0.1` only and does no HTTPS. It is written for `cloudflared` in front of it, not for the open internet. It speaks HTTP/1.1, WebSocket included, but not HTTP/2, so gRPC does not work through it.
- It is commanded through `<state-dir>/proxy/control.sock`, which only its own user and root can open. It passes every byte of a request on unchanged, forwarding headers included.
- It takes about 5 MB of memory.
- Every app on a server needs its own `host_port`, also across projects and environments. A deploy that wants a port another app serves is refused.
- Ports 20000–29999 on loopback are for releases. Do not use them for other services.
- If the daemon dies during an update, its next start puts traffic back on the active release and removes the other container.

**Turning it off:** `vessel proxy disable`, deploy each app that `proxy status` still lists, then stop the service.

## Ingress and proxy choice

`cloudflared` maps hostnames to loopback ports, and Cloudflare Access sits in front of `access` routes. The proxy is optional and only moves traffic between two releases of one app. Without it there is one process less, and updates have a gap.

The proxy is Vessel's own, written in Blood like the rest. It can be small because it needs no HTTPS, no hostnames and no configuration language. We first built this with Caddy and compared both on one laptop on 25 December 2026, with the same app behind them, 32 connections and a very short answer. The load came from the same laptop, so read this as an estimate:

| | Vessel proxy | Caddy 2.11.9 |
|---|---:|---:|
| Memory after the load (PSS) | 4.7 MB | 36 MB |
| Requests per second | about 41,000 | about 17,000 |
| Processor time per request | 20 µs | 125 µs |
| Time added to one request (median) | about 0.03 ms | about 0.12 ms |

Caddy does far more, and is proven on the open internet, which this proxy is not. `scripts/e2e-relay.py` tests the proxy with 52 checks of unusual clients and apps, and `scripts/e2e-gapless.sh` tests whole deploys under constant traffic.

## Current automation boundaries

| Area | Status in this MVP |
|---|---|
| Cloudflare DNS/Access/Tunnel reconciliation | Automatic with [`vessel cloudflare connect`](domains.md), tested against a stand-in. Otherwise `memory_provider` remains the default; `--provider cloudflare` fixed-argv `curl` adapter reconciles Access apps/policies + proxied DNS CNAMEs (fake-runner unit tests only; tunnel ingress mappings are pre-provisioned; no live Cloudflare API calls) |
| SSH fleet status | Fixed argv implemented and unit-tested; live run only against a non-existent host |
| Updates without a gap | Optional, for routed apps without a volume ([Updates without a gap](#updates-without-a-gap)); everything else is replaced by Compose with a short gap |
| SOPS/age decryption, Restic backups | `vessel secrets sync` wrapper implemented and e2e-tested with a stand-in `sops`; Restic recipe drilled in a container; SOPS/age/restic binaries and keys remain operator-managed |
| Hardening | Schema version (`meta.schema_version=7`), `synchronous=FULL`, 10 s daemon read timeout, secret-value job-output redaction, audit export, auth-before-payload-check, socketpair and sshd/daemon e2e tests; jobs run on a background worker and are recovered after a crash; connections are answered one at a time |
| Windows daemon/rpc | Unsupported (Unix sockets unavailable in Blood on Windows); local CLI works |
| macOS | Untested (release archive exists upstream) |
| Release pipeline | Workflows authored and Dockerfile built/tested locally; GitHub Actions run itself was not triggered from here |

Continue with [Development guide](development.md) or [Troubleshooting](troubleshooting.md).
