# Vessel | Architecture brief for an evaluating AI agent

Working name · Design proposal · 23 December 2026

## 1. Your assignment

Evaluate whether a small team can build and operate this system with **all first-party application code in Blood**. Read this as a proposal to challenge. Do not assume the commands, manifest, library behavior or infrastructure already exist. Return a design review before implementing. Do not change production, DNS, Cloudflare policies or live infrastructure during evaluation.

The operator currently uses Coolify, Docker Compose, Traefik, Cloudflare Tunnel, Grafana and VictoriaMetrics. Targets include a Hetzner ARM64 Linux VPS and a home Ubuntu x86-64 mini PC behind NAT. Developers may use macOS Apple Silicon or Windows. Typical workloads include Bun/Node monorepos, frontends, APIs, queue workers, PostgreSQL and Redis. GitHub Actions and GHCR are reasonable defaults. Agents such as Argos should use the same CLI as humans, with separate identities.

The goal is to replace the everyday Coolify workflow for trusted projects with a headless tool. One CLI should register servers, organize projects and environments, deploy services, manage multiple domains, automate releases, inspect failures and recover a previous release. Existing monitoring stays independent. Keep the platform removable and the generated Compose files usable for emergency operations.

**Fixed constraints**

- All Internet ingress, including remote administration, goes through Cloudflare Tunnel using cloudflared. No public SSH, Docker API, management HTTP, application ports or fallback origin during an outage. Local console access remains available.
- Private workloads by default. An explicit policy and a verified route are required for external exposure.
- Multiple independent servers and zones from the first usable release. Each server must keep serving and processing accepted jobs if the operator laptop goes offline.
- Prefer one native Blood executable with multiple modes. External programs, OS services and managed providers are intentional dependencies. No embedded LLM, mandatory dashboard, Kubernetes, Redis job broker or always-on central controller in the initial design.
- Start with a single trusted operator group. Hostile tenant isolation, distributed databases, automated state migration and arbitrary untrusted builds are outside the first release.

## 2. Topology

### Management

```mermaid
flowchart TD
    H[Operator] --> C[Vessel CLI]
    A[AI agent] --> C
    C --> S[OpenSSH with cloudflared ProxyCommand]
    S --> Z[Cloudflare Access]
    Z --> TA[Management tunnel A]
    Z --> TB[Management tunnel B]
    TA --> RA[Restricted SSH command A]
    TB --> RB[Restricted SSH command B]
    RA --> DA[Daemon A]
    RB --> DB[Daemon B]
    DA --> SA[(Local SQLite A)]
    DB --> SB[(Local SQLite B)]
```

Use a distinct management hostname per host. For example, ssh-hel.example.net and ssh-home.example.net. Require Access authorization plus SSH authentication and pinned host keys. Allow interactive SSO for humans. Validate the noninteractive Access service-token flow with a dedicated machine identity before enabling unattended clients. Consider WARP private routes for long-lived sessions. Incoming SSH on the origin binds to loopback or an isolated management interface reachable only by its connector.

Bootstrap through a local console, provider console or existing trusted private channel. Install verified binaries, provision the management connector, validate Access and a second authorized session, then verify that public ports are closed. Never assume a tunnel can bootstrap itself. Preserve console recovery.

### Application traffic

```mermaid
flowchart TD
    U[Internet client] --> E[Cloudflare DNS and HTTPS]
    E --> P[Public hostname]
    E --> X[Access policy]
    P --> T1[App tunnel A]
    X --> T1
    X --> T2[App tunnel B]
    T1 --> R1[Traefik A]
    T2 --> R2[Traefik B]
    R1 --> W[Web]
    R1 --> API[API]
    R2 --> L[Lab app]
    API --> D[(Private Postgres)]
```

Each independent destination gets its own named application tunnel. A distinct management tunnel per host is the proposed default so application route updates cannot overwrite the SSH ingress configuration. Evaluate whether the additional connector process is worthwhile on small hosts. For servers with no externally exposed apps, omit the application tunnel.

Replicas of one tunnel must be able to serve the same origins. Do not use replicas to select unrelated servers. A tunnel with multiple connectors is not an application placement mechanism.

### One host

- systemd supervises the daemon and cloudflared. Docker owns container restart policies. A daemon restart must leave healthy workloads alone.
- Run Traefik on a loopback-only listener reachable by host cloudflared. Prefer the file provider and atomic configuration replacement. Give neither Traefik nor application containers the Docker socket. Verify stable backend resolution across container recreation. A possible implementation uses a containerized Traefik with a loopback-only published port and a separate ingress network per application.
- Only explicitly routed services join their ingress network. Databases and queues stay on project-private networks. No application may reach the management socket or connector credentials. Verify host and IPv6 reachability from a second machine and from a sibling container.
- Evaluate a simpler direct cloudflared-to-loopback design if there is no need for local traffic switching. Traefik earns its place when it provides stable routes across release changes, host aliases and path routing.

## 3. Components and ownership

| Component | Responsibility | Persistent state |
|---|---|---|
| vessel CLI | Resolve context, plan, submit, follow and aggregate results | Local inventory and SSH aliases |
| vessel rpc | Restricted remote command bridging bounded JSON messages to local IPC | None |
| vessel daemon | Authorize, validate, queue, reconcile, schedule and audit | Local database and immutable release directories |
| Deployment executor | Invoke approved Docker Compose operations with fixed argv, timeouts and bounded output | Job checkpoints |
| Edge reconciler | Plan and apply approved DNS, Access and tunnel changes | Provider IDs and ownership records |
| Existing monitoring | Store metrics and logs, send alerts | External to Vessel |

Run the edge reconciler as a trusted operator CLI mode or a protected CI job. Avoid distributing zone-edit credentials to hosts or AI agents. Each connector gets only its own tunnel credential. Prefer remotely managed tunnel configuration. Isolate the management configuration from app automation. Pre-provisioning existing routes manually is an acceptable first implementation.

Keep one versioned inventory in private Git for aliases, destinations, zone ownership and allowed placements. Store no secrets there. Each daemon owns its accepted desired generation, actual observations, jobs and history. Cloudflare owns live DNS, Access and tunnel settings. Docker reports actual container state. An offline host is unknown, never implicitly empty. A fleet view queries hosts concurrently with bounded timeouts and returns partial results.

Use one serialized writer per Cloudflare zone and tunnel for changes. A local lock on a laptop cannot coordinate two operators. Start with one authorized CI writer or dedicated operator, compare live state before changing it and reject stale plans. Never overwrite unmanaged routes or whole shared ingress lists blindly.

## 4. Resource model

Project → environment → application or service → placement on a server → release. A route binds a hostname and optional path to an application port and exposure policy. A deployment is an attempt to activate a release on one placement. One fleet operation may have many attempts.

| Resource | Essential fields |
|---|---|
| Server | Stable ID, alias, SSH host key, architecture, labels, capacity, tunnel references |
| Project and environment | Owner, policy, secret scope, production protection |
| Workload | Kind, image or build source, port, health probe, limits, dependencies |
| Placement | Server ID, desired generation, active release, observed status |
| Release | Image digest, source commit, normalized config hash, secret version references, prior release |
| Route | Account, zone, exact hostname, path, destination, Access audience, exposure, provider IDs |
| Job and event | Principal, request ID, idempotency key, stage, deadlines, result, redacted audit details |
| Volume and backup | Host affinity, owner, retention, restore instructions, last verified restore |

Keep SQLite on local persistent storage. Evaluate a single writer, transactions, foreign keys, busy handling, durability, migration backups and consistent online snapshots. Verify these properties against the selected driver. Do not assume Blood's bsqlite has the same crash behavior or WAL compatibility as upstream SQLite. Do not share a SQLite file between machines.

## 5. Exposure and domains

| Mode | Result |
|---|---|
| internal | No external hostname, DNS mutation or published host port |
| access | Explicit hostname, Cloudflare Access policy and required token validation at the connector or origin |
| public | Explicitly approved public HTTPS hostname. Application-level auth still applies where required |

Example intended routing, using illustrative hostnames only.

| Hostname | Destination | Mode |
|---|---|---|
| example.com and www.example.com | hel-1 / web port 3000 | public, www redirects to apex |
| api.example.com | hel-1 / api port 8080 | public |
| api.example.org | hel-1 / same API | public alias |
| admin.example.org | hel-1 / admin port 9000 | access |
| lab.example.net | home-1 / preview port 3000 | access |
| postgres and redis | hel-1 / internal service names | internal |

Support several zones and aliases on one app, several apps on one tunnel and different servers within a single zone. Start with exact hostnames. Normalize case and international names, reject duplicate ownership, conflicting paths and unexpected existing DNS. Preserve the incoming Host header for Traefik. Reject unknown hosts at both layers with a terminal 404 rule. Do not expose a default backend.

**Provisioning order**

1. Resolve account, zone, owner, destination and certificate coverage. Standard tunnel CNAME routing requires the DNS record and tunnel in the same Cloudflare account. For multiple accounts use separate account-specific connectors or explicitly evaluate another supported product.
2. Verify app health. For protected routes provision Access first, require the expected audience and issuer, and check policy precedence. Prevent public aliases to protected services. Never silently downgrade to public on failure.
3. Apply a local exact-host route and an explicit tunnel hostname mapping to the local proxy. Validate existing catch-alls and wildcard DNS before any change. Add the proxied DNS record last, targeting the tunnel UUID under cfargotunnel.com.
4. Probe from outside with anonymous and authorized identities. Confirm HTTPS, expected application identity and rejection of invalid credentials. Report pending certificate or propagation separately from failed deployment.
5. On failure close the new route, preserve protection and restore only owned changes. On deletion disable routing before removing protection. Retain an audit trail.

For previews such as pr-42.agents.crustai.cloud verify edge certificate coverage explicitly. Universal SSL on a full setup of crustai.cloud normally covers first-level names only. Prefer pr-42-agents.crustai.cloud if deeper coverage is unavailable. Wildcards need separate DNS, certificate, Access and routing checks. Defer them until exact-host tests pass.

## 6. Proposed developer experience

The following YAML describes intent. It is a design example, not a requirement to implement a YAML parser. Use JSON as the first wire format. Consider a small JSON manifest plus generated Compose if Blood lacks mature YAML support.

```yaml
version: 1
project: llmcrawl
environment: production
destination: hel-1
source:
  repository: owner/llmcrawl
  branch: main
  trigger: approved-ci
workloads:
  api:
    image: ghcr.io/owner/api
    port: 8080
    readiness: /health
    memory: 1GiB
    secrets: [DATABASE_URL, REDIS_URL]
    routes:
      - {host: api.example.com, exposure: public}
      - {host: api.example.org, exposure: public}
  web:
    image: ghcr.io/owner/web
    port: 3000
    routes:
      - {host: example.com, exposure: public}
  worker:
    image: ghcr.io/owner/worker
    replicas: 2
    secrets: [DATABASE_URL, REDIS_URL]
  postgres:
    image: postgres:16
    volume: pg-data
    exposure: internal
  redis:
    image: redis:8
    volume: redis-data
    exposure: internal
```

Resolve images to immutable digests at release creation. Require a manifest compatible with the destination architecture. Database initialization, secret provisioning and backups must be configured separately. The worker replica count is local to hel-1. A staging environment can target home-1 with different secrets, domains and data.

```bash
vessel server add hel-1 --ssh hel-management
vessel server add home-1 --ssh home-management
vessel server doctor hel-1 --json
vessel fleet status --json
vessel plan --file vessel.json --server hel-1 --json
vessel apply --plan PLAN_ID --json
vessel deploy api --env production --server hel-1 --release RELEASE_ID --json
vessel job get JOB_ID --server hel-1 --json
vessel logs api --server hel-1 --since 15m --limit 200 --json
vessel routes list --project llmcrawl --json
vessel rollback api --server hel-1 --to RELEASE_ID --dry-run --json
vessel backup run postgres --server hel-1 --json
```

Every mutating operation binds the authenticated identity, target, expected generation, expiry, immutable inputs and idempotency key. Server-side checks must also apply to direct RPC. A dry run must not execute untrusted source, touch DNS or reveal secrets. Return structured errors, stable exit codes and versioned JSON on stdout. Send human progress to stderr. Use bounded NDJSON for streams. Example acceptance response follows.

```json
{"version":1,"requestId":"req_821","server":"hel-1","jobId":"job_42","state":"queued","generation":17}
```

A queued response means the job was committed. The CLI can disconnect and later resume watching. If submission times out, retry with the same key and payload. Reject reuse with different inputs. Include commands for schema discovery, capabilities and protocol version negotiation.

## 7. Deployment and recovery

```mermaid
flowchart TD
    Q[Persist request] --> V[Check policy and generation]
    V --> P[Pull immutable image]
    P --> C[Start candidate]
    C --> H{Ready within deadline?}
    H -->|No| F[Keep previous release]
    H -->|Yes| S[Switch local route]
    S --> T{Probe succeeds?}
    T -->|Yes| D[Record active release and drain old]
    T -->|No| R[Restore previous route]
```

Use this flow for stateless HTTP services with enough spare capacity. Stable DNS and tunnel routes stay untouched during routine rollouts. Start with Compose recreate and documented downtime if blue-green switching is too costly. Never promise zero downtime without traffic and connection-draining tests.

- Serialize changes per placement and shared resource. Persist intent before side effects. Label containers with placement and release IDs. On restart inspect Docker, local routing and checkpoints before retrying. A crash after switching traffic but before recording success must not start a second candidate blindly.
- Use bounded concurrency, cancellation, retry budgets and disk checks. Avoid pruning active or rollback images. Failed readiness should leave useful redacted diagnostics.
- Workers need graceful draining and duplicate-processing safeguards. Scheduled jobs require a single designated owner. Never run two database versions on one writable volume. Pin databases to a host and require an explicit restore or migration plan before moving.
- A rollback restores compatible image and configuration references. It cannot undo data changes. Require backward-compatible schema changes or a reviewed migration and recovery procedure.
- Automated deploys start with GitHub Actions building multiarch images and publishing to GHCR. A protected workflow submits an approved digest through the same restricted protocol. An alternative for NAT-only hosts is outbound polling for an approved release manifest. Deduplicate by environment, workload and release. Reject stale events and arbitrary pull-request deployments to production.
- A single CLI can fan out to multiple destinations. For the same stateless app on two servers, update a canary first, verify it, then continue or stop. Report per-host results. For durable fleet rollouts use a protected CI coordinator or evaluate a small controller. Automatic cross-host traffic failover needs explicit health-aware routing such as Cloudflare Load Balancing and compatible shared state. It is a separate capability.

## 8. Security and operational boundaries

Treat an agent as a fallible client. Repository content, build logs, image metadata and application output can all contain malicious instructions. Data returned by tools never grants authority.

| Identity | Default capabilities |
|---|---|
| Observer | Scoped status, history and sanitized logs |
| Deployment agent | Plan and deploy approved images to assigned nonproduction projects |
| Production CI | Deploy authorized digests to specific existing placements |
| Edge operator | Approve and reconcile owned DNS and Access routes |
| Administrator | Enroll hosts, change policy, restore or delete data with explicit confirmation |

- Bind identity to SSH credentials and local peer identity, never a caller-supplied role. Force a fixed RPC command, disable shell, PTY and forwarding for agents. Limit message size, execution time and output. Keep the Unix socket private. If IPC is missing, evaluate a loopback adapter with equivalent authorization before adopting it.
- Treat Docker control as host-privileged. Prefer rootless execution where compatible. Otherwise isolate Docker operations in a narrow local executor. Agents receive no Docker group membership. Never interpolate agent input into shell commands.
- Accept a constrained workload spec from agents. Generate Compose from approved fields. Treat raw Compose imports as administrator-reviewed code, including includes, interpolation, host files and build contexts. Reject privileged mode, devices, host namespaces, arbitrary mounts, Docker sockets, routing labels and unmanaged ports. Apply resource limits, drop capabilities and use non-root workloads where supported.
- Use existing secret tooling such as SOPS and age. Keep decryption keys scoped per host and environment. Prefer mounted secrets, redact logs and avoid secrets in command arguments, plans, release history and JSON. Restrict which images can consume secrets because deployed code can read them.
- Bind human approval to exact plan hash, server, generation and expiry for public exposure, production policy changes, destructive operations and restores. Record actor, decision, release and outcome. Keep an off-host audit copy.
- Use Grafana and VictoriaMetrics with existing collectors, plus VictoriaLogs or another existing log store. Export queue depth, rollout duration, last success, drift, tunnel health, disk pressure and backup age. Alert independently of the daemon. Private monitoring endpoints only.
- Back up database-native consistent dumps, persistent data, release metadata and routing configuration to encrypted off-host storage with Restic. Test restoration on a clean host. Keep recovery keys separate. Verify that removing Vessel leaves Docker services running and document how to recover proxy configuration and secrets.

## 9. Blood feasibility gate

Blood is early pre-alpha. Pin the compiler and record the exact commit, target CPU and toolchain. The official repository documents native builds, typed effects, structured concurrency, JSON and CLI generation, SQL and testing tools. Library presence does not establish operational readiness. Delegate SSH and TLS to maintained external tools. For Cloudflare API calls evaluate a fixed-purpose curl adapter with protected credentials and verified TLS. Avoid custom cryptography.

Use typed effects to substitute a clock, process runner, state store, router and provider client in tests. Model the release transition rules independently of Docker. Prefer one binary with cli, rpc, daemon and edge modes and distinct privileges for each process.

| Spike | Required evidence |
|---|---|
| Build and distribution | Run the pinned binary on Linux ARM64 and x86-64. Check glibc, CPU baseline, artifact size and client support on macOS and Windows or WSL. |
| Processes | Run Compose with literal argv, capture streams concurrently, handle a noisy child, enforce deadlines and reap descendants on cancellation. |
| IPC | Authenticate peer, reject malformed and oversized frames, recover after client disconnect, prevent an agent from impersonating an admin. |
| Persistence | Kill the daemon at each checkpoint, reopen the store, check integrity and repeat a request without duplicate activation. Compare bsqlite with an upstream SQLite binding if feasible. |
| Routing | Use two disposable hosts and several aliases across two zones. Prove unknown hosts fail closed, protected hosts reject anonymous users and direct origin access fails. |
| Failure isolation | Disconnect one server, revoke a connector, interrupt a DNS update and stop the daemon. Healthy independent routes must remain usable. |
| Runtime | Observe a 24-hour run with repeated deploys and log streaming. Record RSS, CPU, descriptors, child processes, job lag and restart behavior. |

## 10. Delivery sequence and expected review

1. **Feasibility** — Two disposable Linux targets, one sample app, JSON RPC, durable jobs, crash recovery and manual tunnels. No production credentials.
2. **Usable MVP** — Fleet inventory, explicit placement, agent roles, internal services, exact public and Access routes, CI deployment, logs, history, rollback and a documented manual escape path.
3. **Operations** — Automated provider reconciliation, multi-zone aliases, backup schedules, verified restores, alerts and staged fleet rollout.
4. **Optional** — Preview domains, local builds, automated failover, more providers and a read-only dashboard. Add a central controller only if demonstrated coordination needs justify it.

For migration, inventory Coolify-owned labels, networks, volumes, secrets, ports and tunnel routes. Pilot an isolated staging hostname and separate Compose project. Compare health and logs, rehearse reversal, and transfer route ownership once. Never allow both systems to reconcile the same route or write to the same database volume. Keep the previous deployment available until acceptance.

**Return the following to the operator**

- A go, conditional go or no-go for Blood separately for the CLI, daemon, persistence and edge automation. Cite exact versions and distinguish documented, tested and unknown behavior.
- The smallest architecture that meets the fixed constraints. Compare per-host daemons with a central controller, direct tunnel routing with Traefik, and native bsqlite with upstream SQLite. Identify what can be removed.
- A trust-boundary diagram, top five failure modes and recovery steps. Explicitly address compromised agent credentials, stale deployments, wrong-host routing, exposed protected domains and interrupted stateful changes.
- A prioritized prototype backlog with measurable acceptance tests, provider plan prerequisites and unresolved decisions. Identify any required non-Blood code and why an existing external tool cannot cover it.

## Primary references for verification

- [Blood repository, platform requirements and maturity warnings](https://github.com/anomalyco/blood)
- [Coolify server model](https://coolify.io/docs/core/infrastructure/servers/overview)
- [Cloudflare Tunnel availability and replicas](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/tunnel-availability/)
- [Cloudflare Tunnel DNS and account boundaries](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/dns/)
- [Cloudflare SSH via client-side cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/use-cases/ssh/ssh-cloudflared-authentication/)
- [Access for self-hosted applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
- [Tunnel origin parameters and Access token validation](https://developers.cloudflare.com/tunnel/reference/origin-parameters/)
- [Universal SSL certificate limitations](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/)
- [Docker Compose trust model](https://docs.docker.com/compose/trust-model/)
