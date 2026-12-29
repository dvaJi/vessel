// vessel.site.agents - agent-readable surfaces generated alongside the HTML site.

import { stripNav, type DocEntry } from "./docs";
import { BLOOD_VERSION, GHCR_IMAGE, LICENSE, RELEASE_TAG, RELEASE_URL, REPO_URL, SITE_URL } from "./shared";

const DOC_SUMMARIES: Record<string, string> = {
  index: "Map of every Vessel document, reading paths and documentation conventions.",
  architecture: "Components, data model, states, lifecycles, trust boundaries, edge providers and design decisions.",
  cli: "Every local command, flag, JSON shape and exit code, plus secrets sync, audit list and provider options.",
  manifest: "Inventory and manifest schemas, validation rules, generated Compose and Cloudflare provider metadata.",
  apps: "Ready-made n8n, Uptime Kuma, Umami, Grafana, Vaultwarden and Forgejo: setup, first sign-in, secrets, updates.",
  databases: "PostgreSQL, MySQL, MongoDB and Valkey: create, connect an app, encrypted backups to S3 or R2, schedules, restore, limits; the same backups for SQLite files.",
  domains: "One Cloudflare token per server: Vessel makes and runs the tunnel, its rules and the DNS records.",
  monitoring: "Processor, memory and disk of the server and its apps, and alerts to Discord, Slack, Telegram, ntfy or a webhook.",
  remote: "Log in to a server over SSH and use short commands from your own computer; let people in with a key and a role.",
  tasks: "Scheduled tasks, a command before each deploy, one-off commands, live logs and a shell in the container of an app.",
  compose: "Turning a Compose file into apps, what is refused or left out, and logins for private registries.",
  previews: "An address for every open pull request, set up with the proxy and a wildcard rule, own variables, approval of forks, clean-up.",
  builds: "Connect GitHub as an App or with a token, build with a Dockerfile or Railpack, build every commit, secrets for builds, limits.",
  "daemon-rpc": "Daemon socket lifecycle, peer-uid identity, role matrix, NDJSON protocol and every RPC op.",
  panel: "vessel panel: people who sign in, roles, several servers over SSH, Cloudflare Access and what a stolen key means.",
  mcp: "vessel mcp: Model Context Protocol server on stdio, setup over SSH, tools per role, limits.",
  ui: "vessel ui: read-only loopback web page as a daemon socket client, access checks and limits.",
  deployment: "Host prerequisites, CI and release workflows, Docker image, systemd and sshd recipe, Cloudflare provider, secrets, backups and ingress choice.",
  development: "Toolchain, build and test commands, cross-platform lock caveat, test strategy, e2e scripts and extension guide.",
  troubleshooting: "Symptom to cause to fix tables for toolchain, CLI, validation, Docker, daemon, Cloudflare and CI.",
  escape: "How to inspect, roll back, back up and decommission without Vessel.",
  "vessel-architecture": "Original architecture and evaluation brief for the Vessel design.",
  "vessel-design-review": "Feasibility assessment and trade-offs from the pre-implementation review.",
  comparison: "Vessel next to Gocker, Dokploy and Coolify, with sources and benchmark notes.",
};

export function renderLlmsTxt(docs: DocEntry[]): string {
  const docsSorted = docs.filter((d) => d.id !== "index" && !d.group.startsWith("Background"));
  const background = docs.filter((d) => d.group.startsWith("Background"));
  const linkLine = (d: DocEntry) =>
    `- [${d.title}](${SITE_URL}${d.rawPath}): ${DOC_SUMMARIES[d.id] ?? d.description}`;
  return `# Vessel

> Vessel is a single-binary, self-hosted deployment control plane for AI agents and small fleets. Agents submit checked plans and RPC calls over a local Unix socket. Vessel applies ordered Cloudflare edge changes, deploys Docker Compose with readiness gates, verifies digests, and writes durable audit receipts. Written in Blood ${BLOOD_VERSION}; MIT licensed; release ${RELEASE_TAG}.

Vessel is for operators who want agents to ship safely without giving them root, the Docker socket, or edge API tokens. It runs on one Linux host or a small fleet, with a local SQLite control DB and an optional per-host daemon reachable only through a forced-command SSH bridge. The deterministic plan word is YAML/JSON (plan and JSON outputs), while the operational truth is a ledger of plans, routes, releases, jobs, events, and principals.

## Start here

- [Agents brief](${SITE_URL}/agents.md): operating rules, roles, safe flow, commands and boundaries for agents working with Vessel.
- [Agent quick brief](${SITE_URL}/agent-brief.txt): short copy-paste context for a new agent session.
- [Full docs](${SITE_URL}/llms-full.txt): every Vessel doc in one text file.
- [Machine-readable facts](${SITE_URL}/.well-known/vessel.json): install paths, versions, releases and doc URLs.
- [Install script](${SITE_URL}/install.sh): downloads the latest Linux x64 or arm64 release and verifies SHA-256 before install.
- [Source repository](${REPO_URL}): Blood source, tests, docs and release workflow.

## Documentation

${docsSorted.map(linkLine).join("\n")}

## Interfaces

- CLI: \`vessel [--db PATH] command [args]\` runs locally as administrator, outputs JSON, and exits 2 on errors (exit 1 when a job executes and fails).
- RPC: one NDJSON request line per connection through \`vessel rpc --socket PATH\`; the daemon derives identity from Unix peer uid. Roles: observer, deployment_agent, production_ci, edge_operator, administrator, and panel for the web panel only.
- REST: none. Edge state lives in Cloudflare and is reconciled by fixed-argv \`curl\` using a 0600 curl config file.
- Plans: immutable payload with generation, FNV-1a hash and expiry; apply refuses stale plans and compensates ordered changes on failure.
- Production deploys require immutable image digests (\`@sha256:\`); secrets are encrypted with age or referenced as files, and never returned.

## Background

${background.map(linkLine).join("\n")}

## Boundaries

- Live Cloudflare Access success path is not enabled on the public test account; DNS, conflict refusal, compensation and tunnel delivery are verified. No API tokens appear in this file.
- macOS is untested. Windows supports local CLI; socket daemon mode is Linux and macOS only.
- The daemon serializes connections; reads have a 10 second timeout.
- \`vessel mcp\` serves the same operations as Model Context Protocol tools on stdio, with the role of the OS user who runs it.
- RPC \`deploy\` and \`rollback\` return a queued job, so poll \`job.get\` until it is \`done\` or \`failed\`.
`;
}

export function renderAgentsMd(docs: DocEntry[]): string {
  const docList = docs
    .filter((d) => d.id !== "index" && !d.group.startsWith("Background"))
    .map((d) => `- [${d.title}](${SITE_URL}${d.rawPath})`)
    .join("\n");
  return `# Vessel agent brief

> Working brief for AI agents using Vessel (${RELEASE_TAG}, Blood ${BLOOD_VERSION}, MIT). Read this before you plan, apply, deploy, or touch edge records. Machine-readable facts: ${SITE_URL}/.well-known/vessel.json. Full docs: ${SITE_URL}/llms-full.txt.

## What Vessel is

Vessel is a single native binary that owns the per-host deployment control plane. It has three modes:

1. local CLI (\`vessel\`): runs against the local SQLite database as principal \`operator\`, role \`administrator\`.
2. stdio bridge (\`vessel rpc\`): opens no database. Sends one NDJSON request line to the daemon over a Unix socket. Designed for SSH forced commands.
3. daemon (\`vessel daemon\`): owns the socket, resolves the caller from Unix peer credentials, and executes approved jobs.

The control plane stores servers, workloads, placements, releases, routes, plans, jobs, events, and principals. Plans are immutable and generation-bound. Edge changes are ordered: Access protection first, local route second, DNS last. Deploys render deterministic Compose files, pull, bring up, and probe readiness.

## Install

On Linux x86-64 or arm64:

\`\`\`sh
curl -fsSL ${SITE_URL}/install.sh | sh
\`\`\`

The script downloads the latest release from GitHub, verifies \`SHA256SUMS.txt\`, and installs \`vessel\` (default \`~/.local/bin\` when \`/usr/local/bin\` is not writable, or set \`INSTALL_DIR\`). Release assets are at ${RELEASE_URL}. Container image: \`${GHCR_IMAGE}:${RELEASE_TAG}\` (multi-arch linux/amd64 + linux/arm64).

To set up a whole server, install with \`sudo sh\` and run \`sudo vessel setup --install\`. It needs systemd and root, installs Docker if it is missing, and starts the daemon, the proxy and the panel. \`vessel setup --check\` only reports what is missing.

Ask the human before running installers or changing a host if your harness requires it.

### From another computer

After a person let your key in with \`vessel access add\`, run \`vessel login USER@HOST\` once. Then \`vessel up FILE [--dry-run]\` plans, applies and deploys only what changed, also from a \`compose.yaml\`. \`vessel ps\`, \`logs\`, \`history\`, \`rollback\`, \`env\` and \`usage\` act on that server; add \`--json\` for JSON. Details: ${SITE_URL}/docs/remote.md.

## Safe operating flow

1. Confirm context: \`vessel --db /var/lib/vessel/vessel.db status\` or RPC \`status\`. Version and schema should be \`schema_version: 7\`.
2. Inventory: \`vessel server list\`, \`vessel zone add NAME --account ID\`. Without a Cloudflare connection of the server, \`--provider cloudflare\` also needs \`zones[].zone_id\` and \`servers[].tunnel_id\` in the inventory JSON.
3. Plan: \`vessel plan --file vessel.json [--server ALIAS]\`. Fix every issue returned as \`bad_request\` before continuing. Never edit the stored plan payload. For n8n, Uptime Kuma, Umami, Grafana, Vaultwarden or Forgejo, \`vessel app new NAME --server ALIAS --host HOSTNAME --exposure public|access\` writes the manifest and prints the steps.
4. Apply: \`vessel apply --plan ID\`. On a server connected with \`vessel cloudflare connect\` (a person gives the token) this makes the DNS records and the rules of its tunnel. Without a connection the provider is \`memory\`, which changes nothing outside, or \`--provider cloudflare --cloudflare-config PATH\` with a 0600 config file and a tunnel set up by hand. Check returned routes and states. A hostname that the app has and the manifest no longer names is taken away with its DNS record. The plan lists it as \`unroute\`; ask a person before you apply that.
5. Deploy: \`vessel deploy WORKLOAD --server ALIAS --image IMAGE [--env ENV]\`. Production requires an immutable \`@sha256:\` digest. A workload with \`git\` in its manifest has no image: use \`vessel build WORKLOAD --server ALIAS\` instead. Use idempotency keys for retries.
6. Verify: \`vessel job get ID\`, \`vessel history WORKLOAD --server ALIAS\`, \`vessel routes list\`, \`vessel logs WORKLOAD --server ALIAS\`. Audit via RPC \`audit.list\` or local \`vessel audit list\` (administrator only).
7. Roll back: \`vessel rollback WORKLOAD --server ALIAS --to RELEASE_ID [--dry-run]\`.

## Remote RPC protocol

Connect through \`vessel rpc --socket /run/vessel/daemon.sock\` (normally a forced SSH command with no shell, PTY, or forwarding).

Request line (one per connection, maximum 64 KiB):

\`\`\`json
{"v":1,"id":"req-1","op":"status","payload":""}
\`\`\`

Payloads are JSON-encoded strings. Response:

\`\`\`json
{"v":1,"id":"req-1","ok":true,"result":"{\\"schema_version\\":7,\\"servers\\":1,\\"placements\\":0,\\"releases\\":0,\\"routes\\":0,\\"jobs\\":0,\\"plans\\":0}","error_code":"","error_message":""}
\`\`\`

Ops: \`status\`, \`servers.list\`, \`routes.list\`, \`job.get\`, \`logs\`, \`history\`, \`plan.create\`, \`apply\`, \`deploy\`, \`rollback\`, \`settings.list\`, \`settings.set\`, \`settings.unset\`, \`db.list\`, \`db.create\`, \`db.connect\`, \`backup.list\`, \`backup.targets\`, \`backup.target.set\`, \`backup.target.remove\`, \`backup.plan\`, \`backup.run\`, \`restore\`, \`build\`, \`build.list\`, \`build.log\`, \`build.auto\`, \`preview.list\`, \`preview.approve\`, \`preview.remove\`, \`app.stop\`, \`app.start\`, \`app.remove\`, \`builder.get\`, \`builder.set\`, \`github.status\`, \`github.app\`, \`github.token\`, \`github.disconnect\`, \`github.repos\`, \`github.branches\`, \`audit.list\`, \`alerts.list\`, \`alerts.remove\`, \`alerts.set\`, \`alerts.test\`, \`app.get\`, \`app.logs\`, \`app.restart\`, \`app.run\`, \`cloudflare.connect\`, \`cloudflare.disconnect\`, \`cloudflare.status\`, \`image.resolve\`, \`jobs.list\`, \`placements.list\`, \`registry.list\`, \`registry.remove\`, \`registry.set\`, \`usage\`, \`usage.history\`, \`whoami\`, plus \`fleet.status\` on CLI. Unknown ops return \`bad_request\`. Errors use codes \`bad_request\`, \`not_found\`, \`conflict\`, \`forbidden\`, \`storage\`, \`execution\`, \`unsupported\`.

The \`db.*\`, \`backup.*\` and \`restore\` ops create databases and back them up. Also, \`build\` builds an app from its GitHub repository and ends with a line \`deploy: job N\` in its output; poll that job as well. The \`preview.*\` ops show the previews of an app's pull requests, allow one commit of a fork, or remove one; they name the app, not the preview. Also, \`app.stop\` and \`app.start\` stop and start an app or database, and \`app.remove\` removes it for good (administrators; its volume stays unless \`delete_data\` is true, so ask a person first). Also, the \`settings.*\` ops set variables and secrets (\`secret: true\`). A secret can be replaced but never read back, and a change needs a deploy. Also, \`app.run\` runs a command or a task in a container of the app, and \`app.logs\` follows its log; what a command prints can hold data of the app. Also, \`deploy\` and \`rollback\` answer at once with a queued job. Poll \`job.get\` until its state is \`done\` or \`failed\`; do not treat the first reply as success.

Roles and capabilities (checked before payload decode on mutating ops):

| Role | Allowed ops | Environment rule |
| --- | --- | --- |
| observer | whoami, status, servers.list, placements.list, routes.list, jobs.list, job.get, app.get, logs, history, usage, usage.history, alerts.list, settings.list, db.list, backup.list, backup.targets, build.list, preview.list, builder.get, github.status, cloudflare.status | none |
| deployment_agent | reads + plan.create, deploy, rollback, settings.set, settings.unset, app.stop, app.start, app.restart, app.run, app.logs, db.connect, backup.run, backup.plan, build, build.log, build.auto, preview.remove | not production, except preview.remove |
| production_ci | reads + deploy, rollback, build | production requires a digest or a build of this server; cannot plan/apply |
| edge_operator | reads + plan.create, apply | none |
| administrator | everything, including audit.list, db.create, backup.target.set, backup.target.remove, restore, builder.set, cloudflare.connect, alerts.set, registry.*, image.resolve and the other github.* ops | none |
| panel | only for the web panel: acts for the person it names, with that person's role | that role's |

Identity comes from the Unix socket peer uid and the \`principals\` table. Payloads cannot choose a principal or role; only the web panel may name the person it asks for. A stalled connection is closed after a 10 second read deadline. Production images must contain \`@sha256:\`.

## Hard rules

- Never put secret values in manifests, environment flags, argv, plans, release history, or job logs. Set one with \`vessel secrets set NAME\` (value on standard input) or the op \`settings.set\` with \`secret: true\`, or reference a file under \`/etc/vessel/secrets/<project>/<environment>/<NAME>\`. Vessel scrubs the values from job output before storage.
- Never interpolate input into a shell. Vessel executes fixed argv lists (\`docker compose\`, \`curl\`, \`sops\`, \`ssh\`). Do not propose shell pipelines around Vessel operations.
- Never overwrite or delete Cloudflare records Vessel does not own. The provider refuses conflicting DNS and only deletes records whose content matches the server's tunnel target.
- Do not bypass plan staleness, expiry, or generation checks. Create a fresh plan if the server generation moved.
- Treat \`apply\` failures as expected compensation behavior: inspect route states (\`access_only\`, \`rolled_back\`) and the failure message before retrying.
- Use \`--dry-run\` on rollback when you need to verify the plan before changing anything. Prefer idempotency keys for deploy/rollback retries.
- Never print or export tokens. Use the 0600 curl config for Cloudflare; keys for SOPS/age remain on the host.
- Escalate to a human for: removing principals, restoring a backup (it replaces live data), deleting databases or backups, changing firewall or SSH config, enabling billing, rotating tokens, or anything outside the explicit plan.

## Boundaries you must state honestly

- Cloudflare provider: Access apps/policies and proxied DNS records are implemented and fake-runner tested. Live DNS create, conflict refusal, compensation delete, tunnel delivery and HTTP 200 are verified on vesselops.dev. Access success has not been enabled on the test account (Zero Trust Free needs a billing method); its refusal path is verified. \`vessel cloudflare connect\`, which makes the tunnel and keeps its rules, is tested in CI against a stand-in for Cloudflare's API and not yet with a real account.
- Platforms: Linux x86-64 verified in CI and on a live host; Linux arm64 verified in CI; Windows local CLI verified; macOS untested.
- Daemon: reads are bounded but one connection is handled at a time. Deploys run in the background; \`apply\` holds up later connections.
- The panel is optional. No central controller, no TLS on the socket, no Docker socket in applications.

## Endpoints

- HTML docs: ${SITE_URL}/docs/
- Raw markdown docs:
${docList}
- LLM map: ${SITE_URL}/llms.txt
- Full corpus: ${SITE_URL}/llms-full.txt
- Quick brief: ${SITE_URL}/agent-brief.txt
- Machine facts: ${SITE_URL}/.well-known/vessel.json
- Source: ${REPO_URL}
`;
}

export function renderAgentBrief(): string {
  return `VESSEL QUICK BRIEF

Vessel is a single-binary, self-hosted deployment control plane for agents (v${RELEASE_TAG.replace(/^v/, "")}, MIT, Blood ${BLOOD_VERSION}).
Read the full brief: ${SITE_URL}/agents.md
LLM docs map: ${SITE_URL}/llms.txt
Full docs in one file: ${SITE_URL}/llms-full.txt
Machine facts: ${SITE_URL}/.well-known/vessel.json

Install (Linux x64/arm64, checksum-verified):
  curl -fsSL ${SITE_URL}/install.sh | sh

Workflow:
  1. vessel plan --file vessel.json          # immutable plan, hash, generation, expiry
  2. vessel apply --plan ID                  # Access -> local route -> DNS, compensated on failure
  3. vessel deploy WORKLOAD --server S --image IMG@sha256:... --env production
  4. vessel job get ID / history / routes list / logs
  5. vessel rollback WORKLOAD --server S --to RELEASE_ID [--dry-run]

Remote agents use one NDJSON line through \`vessel rpc --socket /run/vessel/daemon.sock\`:
  {"v":1,"id":"req-1","op":"status","payload":""}
Identity is the Unix peer uid resolved in the daemon's principals table, never the payload.
Roles: observer, deployment_agent (non-production), production_ci (deploy/rollback only, digest for production), edge_operator (plan/apply), administrator (everything + audit.list).
Errors: bad_request, not_found, conflict, forbidden, storage, execution, unsupported. HTTP is not used by the daemon.

Hard rules:
  - Never put secret values in manifests, argv, variables or logs. Use vessel secrets set (value on stdin), or files under /etc/vessel/secrets/...
  - Never overwrite/delete unmanaged Cloudflare DNS; conflicts fail.
  - Production images must use @sha256: digests. Use idempotency keys for retries.
  - Do not bypass stale/expired plan checks. On apply failure inspect routes (access_only, rolled_back) and compensate.
  - Ask a human before deleting data, rotating tokens, or changing host access.

Honest boundaries: zero live Cloudflare Access success run (needs billing method); macOS untested; daemon serial connections; vessel cloudflare connect not yet tried with a real account.
`;
}

export function renderIndexMd(): string {
  return `# Vessel

Small enough to read. Strict enough for agents.

Vessel is one native binary that turns an agent's intent into a checked plan, an ordered edge change, and a deploy you can undo. The database, the Docker calls, and the Cloudflare token stay on your machine.

## Quick facts

- Release ${RELEASE_TAG} (${RELEASE_URL}), container image \`${GHCR_IMAGE}:${RELEASE_TAG}\`
- Written in Blood ${BLOOD_VERSION}, MIT license
- Linux x86-64 and arm64 binaries, Windows local CLI, macOS untested
- ${RELEASE_TAG}: 232 passing tests on Linux x64 and Linux arm64, and CI against real Docker; not yet tried on a live host
- v0.0.1: 45 passing tests on Windows x64, Linux x64 and Linux arm64; live Hetzner host proof; Cloudflare DNS + tunnel verified on this domain

## Install

\`\`\`sh
curl -fsSL ${SITE_URL}/install.sh | sh
\`\`\`

The installer fetches the latest Linux release, verifies SHA-256 against \`SHA256SUMS.txt\`, and installs the binary. On a new server, run it with \`sudo sh\` instead, then \`sudo vessel setup --install\`: it starts the daemon, the proxy and the panel, and prints a one-time sign-in link.

## What it does

Domains through one Cloudflare token, builds and previews from GitHub, Compose files, private registries, databases with encrypted backups, scheduled tasks, live logs, terminals, alerts, resource use, and a panel for several servers. The guides are listed below.

## Three moves

1. **Plan:** validate a manifest against inventory, zones, ports, arches and exposure rules. Produce an immutable plan with a generation, FNV-1a hash and expiry.
2. **Apply:** order edge changes (Access protection, local route, DNS) with compensation and \`access_only\` protection records. Cloudflare provider refuses records it does not own.
3. **Deploy:** render deterministic Compose, pull, bring up loopback-only ports, probe readiness, keep previous release for rollback. Production requires \`@sha256:\` digests and idempotency keys make retries safe.

## Trust boundary

Agents call a forced-command \`vessel rpc\` bridge over a Unix socket. Identity is the kernel peer uid mapped to a principal and role; payloads cannot choose roles. No shell interpolation: every process is fixed argv. Reads are bounded (10 s) and frames capped at 64 KiB. Secrets are references only; audit events export as JSON.

## Agent surfaces

- [Agent brief](${SITE_URL}/agents.md)
- [Quick brief](${SITE_URL}/agent-brief.txt)
- [llms.txt](${SITE_URL}/llms.txt)
- [Full docs](${SITE_URL}/llms-full.txt)
- [Machine facts](${SITE_URL}/.well-known/vessel.json)
- [Raw markdown docs](${SITE_URL}/docs/index.md)
- [Source](${REPO_URL})

## Documentation

${docsLinks()}
`;
}

function docsLinks(): string {
  return [
    `- [Documentation index](${SITE_URL}/docs/index.md)`,
    `- [Architecture](${SITE_URL}/docs/architecture.md)`,
    `- [CLI reference](${SITE_URL}/docs/cli.md)`,
    `- [Manifests and Compose](${SITE_URL}/docs/manifest.md)`,
    `- [Domains with Cloudflare](${SITE_URL}/docs/domains.md)`,
    `- [Databases and backups](${SITE_URL}/docs/databases.md)`,
    `- [Builds from GitHub](${SITE_URL}/docs/builds.md)`,
    `- [Compose files and private images](${SITE_URL}/docs/compose.md)`,
    `- [Tasks, logs and terminals](${SITE_URL}/docs/tasks.md)`,
    `- [Use and alerts](${SITE_URL}/docs/monitoring.md)`,
    `- [From your computer](${SITE_URL}/docs/remote.md)`,
    `- [Panel](${SITE_URL}/docs/panel.md)`,
    `- [Daemon and RPC](${SITE_URL}/docs/daemon-rpc.md)`,
    `- [MCP server](${SITE_URL}/docs/mcp.md)`,
    `- [Deployment and releases](${SITE_URL}/docs/deployment.md)`,
    `- [Development guide](${SITE_URL}/docs/development.md)`,
    `- [Troubleshooting](${SITE_URL}/docs/troubleshooting.md)`,
    `- [Manual escape path](${SITE_URL}/docs/escape.md)`,
  ].join("\n");
}

export function renderLlmsFull(docs: DocEntry[]): string {
  const header = `# Vessel full documentation

Source: ${SITE_URL}/ · Repository: ${REPO_URL} · Release ${RELEASE_TAG} · Blood ${BLOOD_VERSION} · MIT

This file concatenates the Vessel documentation corpus for agents that prefer one fetch.
Agent rules and endpoints: ${SITE_URL}/agents.md · Compact map: ${SITE_URL}/llms.txt
`;
  const parts = docs.map((d) => `\n\n---\n\n<!-- source: ${d.sourceFile} | html: ${SITE_URL}${d.htmlPath} | raw: ${SITE_URL}${d.rawPath} -->\n\n${stripNav(d.markdown).trim()}\n`);
  return header + parts.join("");
}

export function renderWellKnown(docs: DocEntry[]): string {
  const obj = {
    schema: "vessel.well-known/v1",
    name: "Vessel",
    tagline: "Small enough to read. Strict enough for agents.",
    description: "Single-binary, self-hosted deployment control plane for AI agents and small fleets.",
    version: RELEASE_TAG,
    license: LICENSE,
    repository: REPO_URL,
    homepage: SITE_URL,
    language: { name: "Blood", version: BLOOD_VERSION, site: "https://blood-lang.org/" },
    release: {
      tag: RELEASE_TAG,
      url: RELEASE_URL,
      assets: {
        "linux-x64": `${REPO_URL}/releases/download/${RELEASE_TAG}/vessel-linux-x64.tar.gz`,
        "linux-arm64": `${REPO_URL}/releases/download/${RELEASE_TAG}/vessel-linux-arm64.tar.gz`,
        checksums: `${REPO_URL}/releases/download/${RELEASE_TAG}/SHA256SUMS.txt`,
      },
      container: `${GHCR_IMAGE}:${RELEASE_TAG}`,
    },
    install: {
      linux: `curl -fsSL ${SITE_URL}/install.sh | sh`,
      script: `${SITE_URL}/install.sh`,
    },
    agent: {
      brief: `${SITE_URL}/agents.md`,
      quickBrief: `${SITE_URL}/agent-brief.txt`,
      llmsTxt: `${SITE_URL}/llms.txt`,
      llmsFull: `${SITE_URL}/llms-full.txt`,
      indexMarkdown: `${SITE_URL}/index.md`,
      sitemap: `${SITE_URL}/sitemap.xml`,
    },
    docs: docs.map((d) => ({
      id: d.id,
      title: d.title,
      html: `${SITE_URL}${d.htmlPath}`,
      markdown: `${SITE_URL}${d.rawPath}`,
    })),
    interfaces: {
      cli: "vessel [--db PATH] command [args] -> JSON on stdout; exit 2 on errors, 1 on failed jobs",
      rpc: "one NDJSON request line over Unix socket via `vessel rpc`; max frame 65536 bytes; read timeout 10s",
      identity: "Unix peer uid -> principals table -> role; roles: observer, deployment_agent, production_ci, edge_operator, administrator",
      edgeProvider: "memory (default) or cloudflare via fixed-argv curl with 0600 config file",
    },
  };
  return JSON.stringify(obj, null, 2) + "\n";
}

export function renderRobots(): string {
  return `User-agent: *
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
# Agent map: ${SITE_URL}/llms.txt
`;
}

export function renderSitemap(urls: Array<{ loc: string; priority?: string }>): string {
  const rows = urls
    .map(
      (u) =>
        `  <url><loc>${u.loc.replaceAll("&", "&amp;")}</loc>${u.priority ? `<priority>${u.priority}</priority>` : ""}</url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${rows}
</urlset>
`;
}
