# Vessel documentation

This directory is the documentation set for the Vessel functional MVP. Every document is linked from here and uses the same navigation bar so you can move between topics without coming back to this page.

| Document | What it covers | Start here if you… |
|---|---|---|
| [Architecture](architecture.md) | Components, data model, state machines, lifecycles, trust boundaries, design decisions and boundaries | want the mental model before reading code or operating it |
| [CLI reference](cli.md) | Every command, flag, defaults, JSON response shapes, exit codes, idempotency and dry-run semantics | are driving `vessel` from a terminal, script or agent |
| [Manifests and Compose](manifest.md) | Inventory and manifest JSON schemas, validation rules, generated Compose, secrets layout and hashing | are authoring `vessel-inventory.json` / `vessel.json` or debugging a validation error |
| [Ready-made apps](apps.md) | n8n, Uptime Kuma, Umami, Grafana, Vaultwarden and Forgejo from built-in templates: setup, first sign-in, secrets, updates | want one of these apps running |
| [Databases and backups](databases.md) | PostgreSQL, MySQL, MongoDB and Valkey: create, connect, back up to S3 or R2, restore; the same backups for SQLite files | need a database, or backups of one |
| [Builds from GitHub](builds.md) | Connect GitHub, build with a Dockerfile or Railpack, build every commit, secrets for builds, limits | want Vessel to build your app |
| [Domains](domains.md) | Connect a server to Cloudflare: tunnel, rules, DNS records, certificates | want an app to have an address |
| [Use and alerts](monitoring.md) | Processor, memory and disk, and a message when something is wrong | want to know when an app is down |
| [From your computer](remote.md) | Log in over SSH and use short commands | do not want to work on the server |
| [Tasks, logs and terminals](tasks.md) | Commands on a schedule or before a deploy, live logs, a shell | need more than a running container |
| [Compose files and private images](compose.md) | Start from a Compose file; logins for registries | have a Compose file or a private image |
| [Previews of pull requests](previews.md) | An address for each pull request, their variables, forks, clean-up | want to try a change before you merge it |
| [Daemon and RPC](daemon-rpc.md) | Daemon socket lifecycle, peer-uid identity, principals, role matrix, protocol envelope, every RPC op, `vessel rpc` bridge and host wiring | are integrating an agent/CI client or running the daemon |
| [Panel](panel.md) | `vessel panel`: sign-in, roles, several servers, Cloudflare Access, what a stolen key means | want to manage apps in a browser |
| [MCP server](mcp.md) | `vessel mcp`: setup for assistants, tools per role, what protects you | want an assistant to look at or deploy to a host |
| [Web page](ui.md) | `vessel ui`: what it shows, who may see it, remote hosts | want to look at a host in a browser |
| [Comparison](comparison.md) | Vessel next to Gocker, Dokploy and Coolify, with sources | are choosing a tool |
| [Deployment and releases](deployment.md) | Host prerequisites, build/release workflow (GitHub Actions), Docker image, systemd/sshd/cloudflared host recipe, Cloudflare edge provider, secrets sync + Restic runbook, ingress/proxy choice (direct cloudflared vs Caddy vs Traefik), automation boundaries | are installing on a server, configuring the Cloudflare provider, handling secrets/backups, or cutting a release |
| [Development guide](development.md) | Repository layout, toolchain setup, build/test/lint commands, cross-platform `package.lock` caveat, lint policy, testing strategy, e2e scripts, how to add commands/ops/edge features | are changing the code |
| [Troubleshooting](troubleshooting.md) | Symptom → cause → fix tables for toolchain, CLI/JSON errors, deploy/rollback/Docker, daemon/RPC, validation messages and lint | something failed and you need the fix |
| [Manual escape path](escape.md) | Operating, rolling back, backing up and decommissioning without Vessel using the generated Compose files and Docker objects | the CLI/daemon/laptop is unavailable or you want to remove Vessel |

## Reading paths

- **New operator:** [Architecture](architecture.md) → [Manifests and Compose](manifest.md) → [CLI reference](cli.md) → [Deployment and releases](deployment.md). Keep [Manual escape path](escape.md) and [Troubleshooting](troubleshooting.md) handy.
- **Assistant such as Claude Code:** [MCP server](mcp.md).
- **Agent / CI integrator:** [CLI reference](cli.md) → [Daemon and RPC](daemon-rpc.md) → [Troubleshooting](troubleshooting.md). Roles and identity live in [Daemon and RPC](daemon-rpc.md).
- **Contributor:** [Development guide](development.md) → [Architecture](architecture.md) → [Troubleshooting](troubleshooting.md). The generated code map (`blood map`) and `blood show --docs <symbol>` are the fastest way to inspect a definition.
- **Incident response:** [Troubleshooting](troubleshooting.md) → [Manual escape path](escape.md) → [CLI reference](cli.md).

## Background documents

The MVP implements the proposal in [Vessel-Architecture.md](../Vessel-Architecture.md); the feasibility assessment, evidence and trade-offs that shaped these decisions are in [Vessel-Design-Review.md](../Vessel-Design-Review.md). The root [README](../README.md) is the short landing page and quick start.

## Documentation conventions

- Docs describe the MVP **as implemented** in this repository (`blood 0.0.23`, package `vessel`). Behavior that is simulated, untested or deferred is called out explicitly (see the boundary sections in [Architecture](architecture.md) and [Deployment](deployment.md)).
- Every command path is verified by `blood test` (55 tests) and — where noted in [Development](development.md) — by Linux container checks, the `scripts/e2e-linux.sh` / `scripts/e2e-sshd.sh` integration scripts, live Docker checks and a Restic backup/restore drill. Cloudflare API behavior is covered by fake-runner tests only (no live API calls).
- Links are relative; each document carries the navigation bar below so the set stays connected.

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)
