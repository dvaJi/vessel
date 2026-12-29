# Vessel, Gocker, Dokploy and Coolify

As of 28 December 2026. **Choose one of the other three if you want a finished panel.** Vessel is a pre-alpha MVP with fewer features. It is meant for agents, CI and small teams, with small roles, digests and an audit trail.

## What each one does

| | Vessel | Gocker 0.5 | Dokploy | Coolify |
|---|---|---|---|---|
| Made for | agents, CI and terminals | people, in a web panel | people and teams, in a web panel | people and teams, in a web panel |
| From a new server to a page to sign in to | one script, then `vessel setup` | one script | one script | one script |
| Web page | yes, an optional panel | full panel | full panel | full panel |
| Builds from Git | yes (GitHub only; Dockerfile or Railpack) | yes | yes | yes |
| Preview for pull requests | yes (GitHub only; a fork waits for approval) | yes | yes (automatic for GitHub) | yes |
| Update without a gap | yes, for apps without volumes, with the optional proxy | yes, for apps without volumes | yes, with a Swarm health check | rolling; not for Compose, and not guaranteed |
| Goes back when a deploy fails | yes | yes | not checked | not checked |
| Rollback to an older release | yes | yes | yes | yes, while the image is still there |
| Digest required in production | yes | not checked | not checked | not checked |
| Plan, then apply, for routes | yes | not checked | not checked | not checked |
| Domains and certificates | through a Cloudflare tunnel, automatic; no web server of its own | built-in proxy, automatic | Traefik, automatic | Traefik or Caddy, automatic |
| Variables per environment | yes | yes | yes | yes, with a separate set for previews |
| Secrets that nobody can read back | yes, encrypted with `age` | yes, encrypted | not checked; can use an external secret manager | yes, a variable can be locked |
| Ready-made apps | 6 templates | 36, with databases | yes | yes |
| Managed databases | yes (PostgreSQL, MySQL, MongoDB, Valkey; backups of SQLite files too) | yes | yes | yes |
| Database backups to S3 | yes (encrypted; S3 or R2) | yes | yes | yes |
| Alerts and resource use | yes: Discord, Slack, Telegram, ntfy, webhook; one day of history | not checked | not checked | not checked |
| Several servers | one panel over SSH, with a daemon on each | one panel over SSH | one panel over SSH, or Docker Swarm | one panel over SSH |
| Who may do what | 5 fixed roles by OS user, 3 for people in the panel | people, roles, API keys | owner, admin, member; custom roles are Enterprise | teams with roles |
| For assistants | MCP server, JSON CLI, JSON RPC over SSH | MCP server, CLI, API | MCP server, CLI, API | MCP server, CLI, API |
| Runs on | Linux (macOS untested; Windows CLI only) | Linux, macOS, Windows, FreeBSD | Linux | Linux |
| Licence | MIT | Apache-2.0 | Apache-2.0, except `/proprietary` | Apache-2.0 |

"Not checked" means we did not find it in the pages we read, not that it is missing.

## Idle memory

| Idle, no apps | Vessel | Gocker 0.5 | Dokploy 0.31.13 | Coolify 4.7.13 |
|---|---:|---:|---:|---:|
| Memory of its own processes (PSS) | **32 MB** | 45 MB | 354 MB | 649 MB |
| Containers for itself | 0, or 1 for `cloudflared` | 0 | 3 | 6 |

**These numbers do not come from the same machine or script.** We measured Vessel on 28 December 2026: the daemon of the published v0.4.0 in an Ubuntu 24.04 container on a laptop, with Docker, an empty database and ten minutes of rest. It began at 28 MB and stayed at 32 MB from the seventh minute on. The other numbers are from [Gocker's own benchmark](https://github.com/boracomet/gocker/blob/main/docs/BENCHMARK.md) on fresh GitHub runners after ten minutes of rest; we did not repeat them.

**Until 28 December 2026 this page said 7.5 MB. That was wrong for every release since v0.1.0:** we had measured it on 24 December, before that release, and not again. In the same test, v0.1.0 needs 23 MB and v0.3.0 needs 24 MB.

**[`vessel setup`](deployment.md#set-up-a-server) starts the panel and the proxy too, about 13 MB together** without apps, next to the daemon. The optional [panel](panel.md) is not in the numbers above. It is a process of its own that needs 11 MB at rest, and needed 45 MB right after our end-to-end test, which sends 40 requests at once (25 December 2026, same laptop). One panel serves all servers.

It is also not a like-for-like comparison. The others include a web server for your apps, and Dokploy and Coolify a database server and more. Vessel leaves that work to `cloudflared`, which needs memory of its own that is not counted here. **Updates without a gap need Vessel's optional proxy**, a second small process. It adds about 5 MB, measured on the same laptop with one app; the table shows Vessel without it.

## Sources

- Vessel: this repository, and [Architecture](architecture.md#boundaries-of-the-mvp).
- Gocker: [README](https://github.com/boracomet/gocker), [how it is built](https://github.com/boracomet/gocker/blob/main/docs/ARCHITECTURE.md), [benchmark](https://github.com/boracomet/gocker/blob/main/docs/BENCHMARK.md).
- Dokploy: [overview](https://docs.dokploy.com/docs/core), [previews](https://docs.dokploy.com/docs/core/applications/preview-deployments), [zero downtime](https://docs.dokploy.com/docs/core/applications/zero-downtime), [backups](https://docs.dokploy.com/docs/core/databases/backups), [remote servers](https://docs.dokploy.com/docs/core/remote-servers), [variables](https://docs.dokploy.com/docs/core/variables), [README](https://github.com/Dokploy/dokploy).
- Coolify: [README](https://github.com/coollabsio/coolify), [rolling updates](https://coolify.io/docs/applications/deployments/rolling-updates), [rollbacks](https://coolify.io/docs/applications/deployments/rollbacks), [domains](https://coolify.io/docs/knowledge-base/domains), [databases](https://coolify.io/docs/databases), [variables](https://coolify.io/docs/knowledge-base/environment-variables), [API](https://coolify.io/docs/api/overview), [MCP](https://coolify.io/docs/mcp/what-is-mcp).

Something wrong or out of date? Please open an issue.

---

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)
