# Vessel

**A lightweight, agent-native, self-hosted deployment platform written in Blood.**

Vessel manages servers, projects, workloads, domains and releases through one native binary (`vessel`) with a local CLI, a DB-free `vessel rpc` bridge and a per-host `vessel daemon`. Workloads run as Docker Compose projects; the control database is SQLite; every command speaks JSON with stable exit codes.

This repository is the **functional MVP** of the proposal in [Vessel-Architecture.md](Vessel-Architecture.md). The evidence, trade-offs and maturity assessment behind the design are in [Vessel-Design-Review.md](Vessel-Design-Review.md).

Project site: **[vesselops.dev](https://vesselops.dev)** (source in [site/](site/), built with Bun and a Blood-compiled WebAssembly plan console; agent map at [`/llms.txt`](https://vesselops.dev/llms.txt)).

## Documentation

Start at the documentation index: **[docs/index.md](docs/index.md)**.

| Document | Covers |
|---|---|
| [Architecture](docs/architecture.md) | Components, data model (schema versioning/durability), states, plan/apply/deploy/rollback lifecycles, trust boundaries, edge providers, design decisions, MVP boundaries |
| [CLI reference](docs/cli.md) | Every command/flag/default, JSON response shapes, exit codes, idempotency, dry-run, provider flags, `secrets sync`, `audit list` |
| [Manifests and Compose](docs/manifest.md) | Inventory and manifest JSON schemas (incl. Cloudflare ids), validation rules, generated Compose, secrets layout, plan metadata/hashing |
| [Ready-made apps](docs/apps.md) | n8n, Uptime Kuma, Umami, Grafana, Vaultwarden and Forgejo: setup, first sign-in, secrets, updates |
| [Daemon and RPC](docs/daemon-rpc.md) | Socket daemon, peer-uid identity, roles, protocol, all RPC ops (incl. `audit.list`), timeouts, `vessel rpc` bridge, systemd/sshd wiring |
| [Databases and backups](docs/databases.md) | PostgreSQL, MySQL, MongoDB and Valkey: create, connect, back up to S3 or R2, restore; the same backups for SQLite files |
| [Previews of pull requests](docs/previews.md) | An address for each pull request, their variables, forks, clean-up |
| [Builds from GitHub](docs/builds.md) | Connect GitHub, Dockerfile or Railpack, build every commit, secrets for builds, limits |
| [Panel](docs/panel.md) | `vessel panel`: sign-in, roles, several servers, Cloudflare Access, what a stolen key means |
| [MCP server](docs/mcp.md) | `vessel mcp`: setup for assistants, tools per role, what protects you |
| [Web page](docs/ui.md) | `vessel ui`: what it shows, who may see it, remote hosts |
| [Comparison](docs/comparison.md) | Vessel next to Gocker, Dokploy and Coolify, with sources |
| [Deployment and releases](docs/deployment.md) | Host prerequisites, build/release workflows, Docker image, CI flow, host recipe, Cloudflare edge provider, secrets sync + Restic runbook, ingress/proxy choice, automation boundaries |
| [Development guide](docs/development.md) | Layout, toolchain, build/test/lint commands, cross-platform lock caveat, testing strategy, e2e scripts, how to extend edge/ops |
| [Troubleshooting](docs/troubleshooting.md) | Symptom → cause → fix tables for toolchain, CLI errors, validation, deploy/Docker, daemon/RPC, CI/lint |
| [Manual escape path](docs/escape.md) | Operate, roll back, back up and decommission without Vessel |

Background: [Vessel-Architecture.md](Vessel-Architecture.md) (design brief) · [Vessel-Design-Review.md](Vessel-Design-Review.md) (technical evaluation).

## What the MVP does

- **Single native binary, multiple modes:** local CLI, `vessel rpc` (stdio → Unix socket bridge, no DB), `vessel daemon` (per-host control plane).
- **Fleet inventory & explicit placement:** `vessel-inventory.json` servers/zones; manifests validated against zones, exposure rules, duplicate hosts/ports, arches and protected/public alias conflicts; plans carry a generation, hash and expiry.
- **Route reconciliation:** `apply` executes ordered provider steps (`ensure_access` → `ensure_route` → `ensure_dns`) with compensation and `access_only` protection records. Providers: `memory` (default deterministic test provider) and `cloudflare` (fixed-argv `curl` adapter for Access apps/policies + proxied DNS CNAMEs; cloudflared tunnel ingress mappings are pre-provisioned).
- **Ready-made apps:** `vessel app new` writes a manifest for n8n, Uptime Kuma, Umami, Grafana, Vaultwarden or Forgejo, pinned by version and digest, and prints the steps to run it.
- **Docker Compose deploys:** deterministic Compose files (loopback-only ports, labels, secrets by file reference, project network), pull → up -d → readiness probe, idempotency keys, previous-release compensation, rollback with dry-run, job logs and release history via SQLite (`sql`/`sql.sqlite` over pure-Blood `bsqlite`). Job output scrubs referenced secret-file values before persistence.
- **Updates without a gap:** `vessel proxy run`, a small HTTP proxy written in Blood, sits in front of routed apps without a volume. A new release starts beside the old one and traffic moves after its check; see [Updates without a gap](docs/deployment.md#updates-without-a-gap).
- **Variables and secrets:** set them per environment or workload, or paste a whole `.env` file. Secrets are encrypted with `age` and can be replaced but not read back; see [Variables and secrets](docs/deployment.md#variables-and-secrets).
- **Databases and backups:** `vessel db create` starts PostgreSQL, MySQL, MongoDB or Valkey with a generated password; backups, also of the SQLite file of an app, go encrypted to S3 or R2, by schedule or now, and can be restored from the panel; see [Databases and backups](docs/databases.md).
- **Builds from GitHub:** `vessel build` builds a commit on the server with its Dockerfile or Railpack, within a memory limit, and deploys it; new commits can be built by themselves. See [Builds](docs/builds.md).
- **Previews of pull requests:** each open pull request gets an address of its own, without anything of production, and disappears with it; forks wait for approval. See [Previews](docs/previews.md).
- **Agent identity & roles:** RPC principals resolved from Unix peer uid in the `principals` table; roles `observer`, `deployment_agent`, `production_ci`, `edge_operator`, `administrator` with environment and digest restrictions. RPC authorization is checked before payload parsing; audit events export via `vessel audit list` / RPC `audit.list` (administrator only).
- **Durable operations:** control DB uses `PRAGMA synchronous = FULL` and versioned schema (`meta.schema_version = 7`; newer DB schemas are refused); daemon connection reads time out after 10 s; `vessel secrets sync` decrypts unique manifest secrets through fixed-argv `sops --decrypt --output`; Restic backup/restore runbook is verified (`docs/deployment.md`).
- **Background jobs:** the daemon answers a deploy at once with a job ID and keeps answering while it runs; jobs cut off by a crash end as `failed` at the next start.
- **Panel:** `vessel panel run` serves a page where people sign in, deploy, roll back, set variables and secrets, and start new apps on one or more servers. Each server's daemon applies their role; see [Panel](docs/panel.md).
- **MCP server for assistants:** `vessel mcp` gives Claude Code and others tools to look, plan, deploy and roll back, with the role of the OS user who runs it. It never shows or takes secret values.
- **Read-only web page:** `vessel ui` shows workloads, releases, jobs, routes and audit events on `127.0.0.1`, with the role of the OS user who runs it.
- **Documentation & workflow:** full docs set with index, manual escape guide, troubleshooting, multi-stage `Dockerfile`, `Makefile`, and GitHub Actions CI/release workflows.

![An app in the panel: running containers, address, releases, variables and secrets](docs/img/panel-app.png)

## How it compares

Vessel is a pre-alpha MVP for agents, CI and small teams. The others are finished panels for people.

| | Vessel | Gocker 0.5 | Dokploy | Coolify |
|---|---|---|---|---|
| Web page | panel, optional | full panel | full panel | full panel |
| Builds from Git | yes, GitHub only | yes | yes | yes |
| Preview for pull requests | yes, GitHub only | yes | yes | yes |
| Domains and certificates | through a Cloudflare tunnel, automatic | built in | Traefik | Traefik or Caddy |
| Ready-made apps | 6 templates | yes | yes | yes |
| Managed databases | 4 kinds, encrypted backups to S3 or R2 | yes | yes | yes |
| Update without a gap | yes, without volumes (optional proxy) | yes, without volumes | with a Swarm health check | rolling, not for Compose |
| Rollback | yes | yes | yes | yes |
| Several servers | one panel, a daemon per host | one panel | one panel | one panel |
| For assistants | MCP, JSON CLI and RPC | MCP, CLI, API | MCP, CLI, API | MCP, CLI, API |
| Idle memory (PSS) | 32 MB | 45 MB | 354 MB | 649 MB |
| Licence | MIT | Apache-2.0 | Apache-2.0, except `/proprietary` | Apache-2.0 |

Memory: Vessel's daemon alone, measured by us on a laptop; the proxy and the panel that `vessel setup` also starts add about 13 MB, and `cloudflared` is not counted; the others are from [Gocker's benchmark](https://github.com/boracomet/gocker/blob/main/docs/BENCHMARK.md), which counts their built-in web servers and databases too. Full table with sources: [docs/comparison.md](docs/comparison.md).

## Install

On Linux, x86-64 or ARM64. The script downloads the newest release, checks its SHA-256 and installs one binary, which is the CLI, the daemon and the panel:

```sh
curl -fsSL https://vesselops.dev/install.sh | sudo sh     # to /usr/local/bin
curl -fsSL https://vesselops.dev/install.sh | sh          # without root: to ~/.local/bin
```

Then turn a server into a running Vessel, with a panel to sign in to:

```sh
sudo vessel setup --install      # installs Docker if needed, starts the services, prints a link
```

See [Set up a server](docs/deployment.md#set-up-a-server), and [Domains](docs/domains.md) to give apps an address with one token from Cloudflare. [Alerts](docs/monitoring.md) tell you when an app is down. [From your computer](docs/remote.md), `vessel login` gives you short commands such as `vessel up shop.json` and `vessel logs web --follow`. Apps can have [scheduled tasks and a command before each deploy](docs/tasks.md), and can start from [a Compose file or a private image](docs/compose.md). Or take the binary from the [release page](https://github.com/dvaJi/vessel/releases/latest). To deploy you also need Docker with the Compose plugin, and `curl`.

```sh
sudo vessel update --restart      # install the newest release and restart the services
sudo vessel update auto on        # do that every day
```

See [Upgrade](docs/deployment.md#upgrade) for what an update checks and what it leaves to you. There are no binaries for Windows and macOS yet: [build from source](docs/development.md).

## Quick start

First local workflow:

```sh
vessel server add hel-1 --ssh ssh-hel.example.net --arch arm64
vessel zone add example.com --account acct-1
vessel plan --file vessel.json --server hel-1
vessel apply --plan 1                  # add --provider cloudflare --cloudflare-config PATH to reconcile Access/DNS
vessel routes list
vessel deploy api --server hel-1 --project llmcrawl --env production \
  --image ghcr.io/owner/api@sha256:0000000000000000000000000000000000000000000000000000000000000001
vessel job get 1
vessel history api --server hel-1 --project llmcrawl --env production
vessel rollback api --server hel-1 --project llmcrawl --env production --to 1 --dry-run
```

See [CLI reference](docs/cli.md) for every command, [Manifests and Compose](docs/manifest.md) for input schemas, and [Deployment and releases](docs/deployment.md) for the daemon/SSH/Cloudflare host recipe.

## Build, release and container

- **CI** (`.github/workflows/ci.yml`): installs Blood 0.0.23 on `ubuntu-24.04`, relocks/fetches, runs `blood check`, `blood lint`, `blood test`, and beside that builds `vessel` and builds/smoke-tests the Docker image; the integration tests then run in parallel jobs with the built binary.
- **Release** (`.github/workflows/release.yml`, triggered by tags `v*`): builds and tests Linux x86-64 and ARM64 binaries, packages `vessel-linux-x64.tar.gz` / `vessel-linux-arm64.tar.gz` with `SHA256SUMS.txt`, creates a GitHub release, and pushes the multi-arch (`linux/amd64,linux/arm64`) image to `ghcr.io/<lowercase-owner>/vessel:<tag>` + `:latest`.
- **Dockerfile:** multi-stage, pinned Blood 0.0.23 archive with SHA-256 verification, Clang build stage, minimal Ubuntu 24.04 runtime (`vessel` entrypoint, non-root `vessel` user, `curl` for readiness probes). See [Deployment and releases](docs/deployment.md#docker-image).
- **Makefile:** `make lock check lint test build verify docker` for Linux/macOS convenience.

The workflows have now run on GitHub Actions for `master` and `v0.0.1`: CI passed on `ubuntu-24.04` (Blood 0.0.22, 45/45 tests, both e2e scripts, Docker build/smoke); the release matrix built and tested Linux x86-64 and ARM64 binaries and pushed the multi-arch GHCR image. The v0.0.1 publish job hit a `download-artifact` filter bug (fixed in `45810a2` by selecting `vessel-linux-*`), so the v0.0.1 release assets were published manually from that run's artifacts; future tags run the fixed workflow end-to-end. See [Deployment and releases](docs/deployment.md#github-actions-workflows) for details and manual steps.

## Verification status

- `blood check` → `ok: check`; `blood lint` → `ok: 0 lint findings`; `blood test` → **45/45 tests pass** on:
  - Windows x64 (Blood 0.0.22, native `vessel.exe`, 45/45 tests; earlier CLI/plan/apply/deploy/rollback workflow + live Docker Desktop deployment verified with 0.0.19; Linux-only socket/sshd tests compile and return early on Windows);
  - Linux x86-64 (Ubuntu 24.04, GitHub Actions CI + local Docker container, Blood 0.0.22): check, lint, 45/45 tests (including socketpair daemon tests), built ~5.9 MB ELF; `scripts/e2e-linux.sh` passed (plan/apply/audit, daemon + DB-free RPC bridge over Unix socket, SOPS hook with a stand-in `sops` binary); `scripts/e2e-sshd.sh` passed (sshd forced command → RPC bridge → daemon peer-uid identity for administrator and observer OS users);
  - Linux arm64 (GitHub Actions `ubuntu-24.04-arm`, Blood 0.0.22): check/lint, 45/45 tests, `scripts/e2e-linux.sh`, and release binary build passed;
- Restic drill (container): backup of a sample volume + SQLite control DB, `restic check`, restore after deleting the originals, SHA-256 comparison, SQLite `PRAGMA integrity_check=ok`, restored `schema_version=1`.
- Cloudflare adapter: fake-runner unit tests cover curl argv, Access app/policy create-or-reuse, DNS create/reuse/conflict/delete; **no live Cloudflare API calls** were made yet.
- Live deploy verification (Docker Desktop on Windows): plan → apply → deploy `nginx:alpine` (pull/up/readiness ok, container on `127.0.0.1:18080`, labels `vessel.release=1`); second deploy swapped to release 2; `rollback --to 1` recreated the container with release 1; HTTP 200 before/after; `docker compose down -v` cleanup.
- Real host verification (Hetzner Cloud `cpx12`, Ubuntu 24.04, released v0.0.1 `vessel-linux-x64.tar.gz` verified against `SHA256SUMS.txt`): systemd daemon as `vessel:vessel` with `UMask=0007` and socket `0770`; principals via sshd forced commands (`administrator`, `deployment_agent`, `observer`); RPC `plan.create` → `apply` → `deploy nginx:alpine` → `deploy nginx:1.27-alpine` → `rollback` to release 1; container on loopback `127.0.0.1:18080` answered HTTP 200 with `vessel.*` labels; route/audit RPC exports worked; local `vessel fleet status` reported the server `online` with live counters.
- Docker image: CI Docker job built and smoke-tested the image; the release workflow built and pushed multi-arch `ghcr.io/dvaji/vessel:v0.0.1` + `:latest` (anonymous manifest fetch verified `linux/amd64` + `linux/arm64`). Earlier local image build/smoke notes remain in [Deployment and releases](docs/deployment.md#docker-image).
- Not exercised: live Cloudflare API (adapter unit-tested only; awaiting scoped token/test zone details), macOS, 24 h soak, multi-host fleet automation.

## Current boundaries

- **Cloudflare API:** the `curl` provider reconciles Access applications/policies and proxied CNAME DNS records only; cloudflared tunnel ingress mappings are expected to be pre-provisioned, and Cloudflare account/tunnel setup remains external. The default provider is still the deterministic `memory` provider. That is the way for a tunnel of your own; with `vessel cloudflare connect` Vessel makes the tunnel and its rules itself ([Domains](docs/domains.md)), tested against a stand-in for the API only.
- **Updates without a gap** need the proxy service and `vessel proxy enable`, and apps with a volume always have a short gap. The first deploy of an app after enabling it has one too.
- **Secrets and backups:** `vessel secrets sync` invokes fixed-argv `sops --decrypt --output` for unique manifest secrets (age/SOPS keys and decryption remain on the host); `vessel secrets set` stores them encrypted instead, with a key per server that you have to back up. For synced ones, Vessel only references the resulting files under `/etc/vessel/secrets/<project>/<environment>/<NAME>`. Databases have [built-in backups](docs/databases.md); those of Vessel's own state and other volumes remain external, with a verified runbook in [Deployment and releases](docs/deployment.md#secrets-backups-and-restore).
- **Fleet SSH** transport is implemented as fixed `ssh … vessel status` argv; unreachable hosts report `status: "unknown"`, `partial: true` (verified against an unreachable host only).
- **Platforms:** Windows local CLI works (daemon/rpc socket modes need Linux/macOS); macOS untested.
- **Pre-alpha caveat:** Blood 0.0.23 is pre-alpha; package locks are sensitive to platform and compiler version, so `package.lock` is platform-specific. The repository carries the Windows-generated lock; on Linux run `blood pkg lock && blood pkg fetch` first (CI/Dockerfile do this). Details in [Troubleshooting](docs/troubleshooting.md#toolchain-and-packages).

## Repository map

| Path | Purpose |
|---|---|
| `setup.blood` | `vessel setup` |
| `panel_setup.blood` | sets up another machine for the panel, with its password |
| `update.blood` | `vessel version`, `vessel update` |
| `main.blood`, `cli.blood` | Entry point, argument parser, per-command CLI handlers, JSON envelopes |
| `panel*.blood` | `vessel panel`: people, sessions, servers over SSH, the page |
| `lifecycle.blood` | stop, start and remove an app |
| `runtime.blood` | live state, output and restart of an app |
| `mcp.blood` | `vessel mcp`: Model Context Protocol server as a client of the daemon socket |
| `ui.blood`, `ui_assets.blood` | `vessel ui`: read-only web page as a client of the daemon socket |
| `daemon.blood`, `rpc.blood` | Unix-socket daemon, peer-uid identity, RPC protocol/dispatch, `vessel rpc` bridge |
| `deploy.blood`, `plan.blood`, `edge.blood`, `compose.blood`, `exec.blood`, `settings.blood`, `secrets.blood` | Plan/apply, deploy/rollback, edge providers (memory + Cloudflare curl), Compose renderer, process runner, variables and secrets, SOPS sync hook |
| `build*.blood`, `github.blood` | builds from GitHub |
| `store.blood`, `model.blood`, `policy.blood`, `errors.blood`, `fleet.blood` | SQLite store (schema versioning, durable pragma), schemas/validation, role matrix, errors, inventory/fleet |
| `monitor.blood` | What the server and its apps use, and alerts |
| `tunnel.blood` | `vessel cloudflare`: the connection, its tunnel and the tunnel's rules |
| `*_tests.blood` | 206 tests (`blood test`); includes `daemon_tests.blood`, `edge_tests.blood`, `secrets_tests.blood` |
| `docs/` | Documentation set starting at [docs/index.md](docs/index.md) |
| `.github/workflows/`, `Dockerfile`, `.dockerignore`, `Makefile`, `scripts/` | CI/release, container image, local tasks, Linux/sshd e2e scripts |
| `Vessel-Architecture.md`, `Vessel-Design-Review.md` | Background design brief and technical evaluation |

See [Development guide](docs/development.md#repository-layout) for file-by-file responsibilities and extension instructions.

## License

MIT — see [LICENSE](LICENSE).

---

**Vessel docs:** [Index](docs/index.md) · [Architecture](docs/architecture.md) · [CLI](docs/cli.md) · [Manifests](docs/manifest.md) · [Daemon & RPC](docs/daemon-rpc.md) · [Deployment](docs/deployment.md) · [Development](docs/development.md) · [Troubleshooting](docs/troubleshooting.md) · [Escape path](docs/escape.md)
