# Vessel

**A lightweight, agent-native, self-hosted deployment platform written in Blood.**

Vessel manages servers, projects, workloads, domains and releases through one native binary (`vessel`) with a local CLI, a DB-free `vessel rpc` bridge and a per-host `vessel daemon`. Workloads run as Docker Compose projects; the control database is SQLite; every command speaks JSON with stable exit codes.

This repository is the **functional MVP** of the proposal in [Vessel-Architecture.md](Vessel-Architecture.md). The evidence, trade-offs and maturity assessment behind the design are in [Vessel-Design-Review.md](Vessel-Design-Review.md).

## Documentation

Start at the documentation index: **[docs/index.md](docs/index.md)**.

| Document | Covers |
|---|---|
| [Architecture](docs/architecture.md) | Components, data model (schema versioning/durability), states, plan/apply/deploy/rollback lifecycles, trust boundaries, edge providers, design decisions, MVP boundaries |
| [CLI reference](docs/cli.md) | Every command/flag/default, JSON response shapes, exit codes, idempotency, dry-run, provider flags, `secrets sync`, `audit list` |
| [Manifests and Compose](docs/manifest.md) | Inventory and manifest JSON schemas (incl. Cloudflare ids), validation rules, generated Compose, secrets layout, plan metadata/hashing |
| [Daemon and RPC](docs/daemon-rpc.md) | Socket daemon, peer-uid identity, roles, protocol, all RPC ops (incl. `audit.list`), timeouts, `vessel rpc` bridge, systemd/sshd wiring |
| [Deployment and releases](docs/deployment.md) | Host prerequisites, build/release workflows, Docker image, CI flow, host recipe, Cloudflare edge provider, secrets sync + Restic runbook, ingress/proxy choice, automation boundaries |
| [Development guide](docs/development.md) | Layout, toolchain, build/test/lint commands, cross-platform lock caveat, testing strategy, e2e scripts, how to extend edge/ops |
| [Troubleshooting](docs/troubleshooting.md) | Symptom → cause → fix tables for toolchain, CLI errors, validation, deploy/Docker, daemon/RPC, CI/lint |
| [Manual escape path](docs/escape.md) | Operate, roll back, back up and decommission without Vessel |

Background: [Vessel-Architecture.md](Vessel-Architecture.md) (design brief) · [Vessel-Design-Review.md](Vessel-Design-Review.md) (technical evaluation).

## What the MVP does

- **Single native binary, multiple modes:** local CLI, `vessel rpc` (stdio → Unix socket bridge, no DB), `vessel daemon` (per-host control plane).
- **Fleet inventory & explicit placement:** `vessel-inventory.json` servers/zones; manifests validated against zones, exposure rules, duplicate hosts/ports, arches and protected/public alias conflicts; plans carry a generation, hash and expiry.
- **Route reconciliation:** `apply` executes ordered provider steps (`ensure_access` → `ensure_route` → `ensure_dns`) with compensation and `access_only` protection records. Providers: `memory` (default deterministic test provider) and `cloudflare` (fixed-argv `curl` adapter for Access apps/policies + proxied DNS CNAMEs; cloudflared tunnel ingress mappings are pre-provisioned).
- **Docker Compose deploys:** deterministic Compose files (loopback-only ports, labels, secrets by file reference, project network), pull → up -d → readiness probe, idempotency keys, previous-release compensation, rollback with dry-run, job logs and release history via SQLite (`sql`/`sql.sqlite` over pure-Blood `bsqlite`). Job output scrubs referenced secret-file values before persistence.
- **Agent identity & roles:** RPC principals resolved from Unix peer uid in the `principals` table; roles `observer`, `deployment_agent`, `production_ci`, `edge_operator`, `administrator` with environment and digest restrictions. RPC authorization is checked before payload parsing; audit events export via `vessel audit list` / RPC `audit.list` (administrator only).
- **Durable operations:** control DB uses `PRAGMA synchronous = FULL` and versioned schema (`meta.schema_version = 1`; newer DB schemas are refused); daemon connection reads time out after 10 s; `vessel secrets sync` decrypts unique manifest secrets through fixed-argv `sops --decrypt --output`; Restic backup/restore runbook is verified (`docs/deployment.md`).
- **Documentation & workflow:** full docs set with index, manual escape guide, troubleshooting, multi-stage `Dockerfile`, `Makefile`, and GitHub Actions CI/release workflows.

## Quick start

Prerequisites: **Blood 0.0.22** (pinned), Clang 16+ (`lld` on Linux, `lld-link`/MSVC tools on Windows), `curl`, Docker + Compose plugin for live deployments.

```sh
# 1. Install the pinned Blood toolchain (Linux/macOS)
curl -fsSLO https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh
sh install.sh --version 0.0.22
export PATH="$HOME/.blood/bin:$PATH"

# 2. Build and verify (Linux/macOS; Windows: see docs/development.md)
blood pkg lock && blood pkg fetch      # relock per platform (see note below)
blood check
blood lint
blood test                             # 45 tests
blood build vessel.main -o ./vessel
```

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

- **CI** (`.github/workflows/ci.yml`): installs Blood 0.0.22 on `ubuntu-24.04`, relocks/fetches, runs `blood check`, `blood lint`, `blood test`, builds `vessel`, runs both Linux e2e scripts (daemon socket/RPC/audit/secrets sync and sshd forced-command identity path), and builds/smoke-tests the Docker image.
- **Release** (`.github/workflows/release.yml`, triggered by tags `v*`): builds and tests Linux x86-64 and ARM64 binaries, packages `vessel-linux-x64.tar.gz` / `vessel-linux-arm64.tar.gz` with `SHA256SUMS.txt`, creates a GitHub release, and pushes the multi-arch (`linux/amd64,linux/arm64`) image to `ghcr.io/<lowercase-owner>/vessel:<tag>` + `:latest`.
- **Dockerfile:** multi-stage, pinned Blood 0.0.22 archive with SHA-256 verification, Clang build stage, minimal Ubuntu 24.04 runtime (`vessel` entrypoint, non-root `vessel` user, `curl` for readiness probes). See [Deployment and releases](docs/deployment.md#docker-image).
- **Makefile:** `make lock check lint test build verify docker` for Linux/macOS convenience.

The workflows were authored and mirrored after the locally verified Linux steps; they have not been executed on GitHub from this environment. See [Deployment and releases](docs/deployment.md#github-actions-workflows) for details and manual release steps.

## Verification status

- `blood check` → `ok: check`; `blood lint` → `ok: 0 lint findings`; `blood test` → **45/45 tests pass** on:
  - Windows x64 (Blood 0.0.22, native `vessel.exe`, 45/45 tests; earlier CLI/plan/apply/deploy/rollback workflow + live Docker Desktop deployment verified with 0.0.19; Linux-only socket/sshd tests compile and return early on Windows);
  - Linux x86-64 (Ubuntu 24.04, Clang 18.1.3 in Docker): check, lint, 45/45 tests (including socketpair daemon tests), built 5.9 MB ELF; `scripts/e2e-linux.sh` passed (plan/apply/audit, daemon + DB-free RPC bridge over Unix socket, SOPS hook with a stand-in `sops` binary); `scripts/e2e-sshd.sh` passed (sshd forced command → RPC bridge → daemon peer-uid identity for two OS users: administrator status ok, observer audit/deploy `forbidden`);
  - Linux arm64: the earlier 31-test suite, check/lint and build were verified under QEMU; the 45-test suite and new e2e scripts were not re-run on arm64 after these additions (the release workflow runs them).
- Restic drill (container): backup of a sample volume + SQLite control DB, `restic check`, restore after deleting the originals, SHA-256 comparison, SQLite `PRAGMA integrity_check=ok`, restored `schema_version=1`.
- Cloudflare adapter: fake-runner unit tests cover curl argv, Access app/policy create-or-reuse, DNS create/reuse/conflict/delete; **no live Cloudflare API calls** were made.
- Live deploy verification (Docker Desktop on Windows): plan → apply → deploy `nginx:alpine` (pull/up/readiness ok, container on `127.0.0.1:18080`, labels `vessel.release=1`); second deploy swapped to release 2; `rollback --to 1` recreated the container with release 1; HTTP 200 before/after; `docker compose down -v` cleanup.
- Docker image: built locally from the `Dockerfile` and smoke-tested with `vessel help` / `vessel status` (see [Deployment and releases](docs/deployment.md#docker-image)).
- Not exercised: live Cloudflare API (adapter unit-tested only), real SSH fleet targets, macOS, real ARM64 hardware with the new suite, 24 h soak, GitHub-hosted workflow runs.

## Current boundaries

- **Cloudflare API:** the `curl` provider reconciles Access applications/policies and proxied CNAME DNS records only; cloudflared tunnel ingress mappings are expected to be pre-provisioned, and Cloudflare account/tunnel setup remains external. The default provider is still the deterministic `memory` provider.
- **Ingress / proxy choice:** direct `cloudflared` → loopback ports is the intended ingress (no proxy). If a local proxy is ever needed, **Caddy** fits better than Traefik here (single static binary, loopback-only JSON admin API with atomic reload, no Docker socket/label dependency, deterministic config generated by Vessel, built-in health checks and upstream load balancing). Traefik, blue-green, zero-downtime switching, preview domains, a central controller and dashboards are not part of this MVP; deploy/rollback use Compose recreate with documented downtime and compensation.
- **Secrets and backups:** `vessel secrets sync` invokes fixed-argv `sops --decrypt --output` for unique manifest secrets (age/SOPS keys and decryption remain on the host); Vessel only references the resulting files under `/etc/vessel/secrets/<project>/<environment>/<NAME>`. Restic backups remain external, with a verified runbook in [Deployment and releases](docs/deployment.md#secrets-backups-and-restore).
- **Fleet SSH** transport is implemented as fixed `ssh … vessel status` argv; unreachable hosts report `status: "unknown"`, `partial: true` (verified against an unreachable host only).
- **Platforms:** Windows local CLI works (daemon/rpc socket modes need Linux/macOS); macOS untested.
- **Pre-alpha caveat:** Blood 0.0.22 is pre-alpha; package locks are sensitive to platform and compiler version, so `package.lock` is platform-specific. The repository carries the Windows-generated lock; on Linux run `blood pkg lock && blood pkg fetch` first (CI/Dockerfile do this). Details in [Troubleshooting](docs/troubleshooting.md#toolchain-and-packages).

## Repository map

| Path | Purpose |
|---|---|
| `main.blood`, `cli.blood` | Entry point, argument parser, per-command CLI handlers, JSON envelopes |
| `daemon.blood`, `rpc.blood` | Unix-socket daemon, peer-uid identity, RPC protocol/dispatch, `vessel rpc` bridge |
| `deploy.blood`, `plan.blood`, `edge.blood`, `compose.blood`, `exec.blood`, `secrets.blood` | Plan/apply, deploy/rollback, edge providers (memory + Cloudflare curl), Compose renderer, process runner, SOPS sync hook |
| `store.blood`, `model.blood`, `policy.blood`, `errors.blood`, `fleet.blood` | SQLite store (schema versioning, durable pragma), schemas/validation, role matrix, errors, inventory/fleet |
| `*_tests.blood` | 45 tests (`blood test`); includes `daemon_tests.blood`, `edge_tests.blood`, `secrets_tests.blood` |
| `docs/` | Documentation set starting at [docs/index.md](docs/index.md) |
| `.github/workflows/`, `Dockerfile`, `.dockerignore`, `Makefile`, `scripts/` | CI/release, container image, local tasks, Linux/sshd e2e scripts |
| `Vessel-Architecture.md`, `Vessel-Design-Review.md` | Background design brief and technical evaluation |

See [Development guide](docs/development.md#repository-layout) for file-by-file responsibilities and extension instructions.

---

**Vessel docs:** [Index](docs/index.md) · [Architecture](docs/architecture.md) · [CLI](docs/cli.md) · [Manifests](docs/manifest.md) · [Daemon & RPC](docs/daemon-rpc.md) · [Deployment](docs/deployment.md) · [Development](docs/development.md) · [Troubleshooting](docs/troubleshooting.md) · [Escape path](docs/escape.md)
