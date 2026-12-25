// vessel.site.home - landing page renderer for vesselops.dev.

import { ARROW_SVG, BLOOD_VERSION, GHCR_IMAGE, LICENSE, RELEASE_TAG, RELEASE_URL, REPO_URL, SITE_URL, UP_RIGHT_SVG, esc, pageShell } from "./shared";

function codeBlock(label: string, code: string, copy = false): string {
  const button = copy
    ? `\n<button class="copy-btn" type="button" data-copy="${esc(code)}">Copy</button>`
    : "";
  return `<figure class="code-shell">
  <figcaption class="code-label">${esc(label)}</figcaption>
  <pre class="code-block"><code>${esc(code)}</code></pre>${button}
</figure>`;
}

function planConsole(): string {
  return `<aside class="console" id="plan-console" aria-labelledby="console-title">
  <div class="console-top">
    <div>
      <p class="mono-label">VESSEL PLAN CONSOLE / SIMULATED</p>
      <h2 id="console-title">A plan an agent can hand over.</h2>
    </div>
    <span class="wasm-chip" id="wasm-chip" data-state="loading"><span class="chip-dot" aria-hidden="true"></span><span id="wasm-chip-text">BLOOD → WASM · booting</span></span>
  </div>
  <form id="plan-form" novalidate autocomplete="off">
    <div class="console-grid">
      <label class="field">
        <span class="field-label">Project</span>
        <input id="project" name="project" value="shop" maxlength="63" spellcheck="false" autocapitalize="none" aria-describedby="validation-note" />
      </label>
      <fieldset class="field segmented">
        <legend class="field-label">Environment</legend>
        <div class="seg-control">
          <label><input type="radio" name="environment" value="staging" /><span>staging</span></label>
          <label><input type="radio" name="environment" value="production" checked /><span>production</span></label>
        </div>
      </fieldset>
      <label class="field field-host">
        <span class="field-label">Host</span>
        <input id="host" name="host" value="web.vesselops.dev" spellcheck="false" autocapitalize="none" aria-describedby="validation-note" />
      </label>
      <label class="field field-port">
        <span class="field-label">Container port</span>
        <input id="port" name="port" inputmode="numeric" value="8080" aria-describedby="validation-note" />
      </label>
      <fieldset class="field segmented field-exposure">
        <legend class="field-label">Exposure</legend>
        <div class="seg-control">
          <label><input type="radio" name="exposure" value="public" checked /><span>public</span></label>
          <label><input type="radio" name="exposure" value="access" /><span>access</span></label>
        </div>
      </fieldset>
      <label class="field field-image">
        <span class="field-label">Image</span>
        <input id="image" name="image" value="ghcr.io/dvaji/web@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" spellcheck="false" autocapitalize="none" aria-describedby="validation-note" />
      </label>
    </div>
    <div class="console-rule" aria-hidden="true"></div>
    <div class="console-readout">
      <ul class="checks" id="plan-checks" aria-label="Validation checks"></ul>
      <p class="validation-note" id="validation-note" role="status" aria-live="polite">Validating with the Blood module…</p>
      <div class="plan-actions-wrap">
        <p class="mono-label">PLAN ACTIONS / PLAN_1</p>
        <ul class="plan-actions" id="plan-actions"></ul>
      </div>
      <div class="hash-line">
        <span class="hash-label">FNV-1a fingerprint <small>manifest | server | generation</small></span>
        <code id="plan-hash">…</code>
      </div>
    </div>
    <div class="console-rule" aria-hidden="true"></div>
    <div class="sim">
      <div class="sim-head">
        <span class="mono-label">SIMULATED LIFECYCLE</span>
        <span class="state-tag" id="sim-state" data-state="planned">planned</span>
      </div>
      <ol class="sim-track" id="sim-track">
        <li data-step="apply"><span class="step-dot" aria-hidden="true"></span>Apply</li>
        <li data-step="deploy"><span class="step-dot" aria-hidden="true"></span>Deploy</li>
        <li data-step="ready"><span class="step-dot" aria-hidden="true"></span>Ready</li>
        <li data-step="rollback"><span class="step-dot" aria-hidden="true"></span>Rollback</li>
      </ol>
      <div class="sim-controls">
        <button type="button" id="sim-run" class="button button-small button-primary">Simulate deploy</button>
        <button type="button" id="sim-rollback" class="button button-small" hidden>Roll back</button>
        <label class="toggle"><input type="checkbox" id="sim-fail" /><span>Inject readiness failure</span></label>
        <button type="button" id="sim-reset" class="button button-small button-text" hidden>Reset</button>
      </div>
      <div class="sim-log" id="sim-log" aria-live="polite"><p class="log-idle">No events yet. Change the plan or run a simulated deploy.</p></div>
    </div>
  </form>
  <div class="console-foot">
    <a href="/blood/sim.blood.txt">site/wasm/sim.blood</a>
    <span aria-hidden="true">·</span>
    <span id="wasm-meta">wasm32 · checking</span>
    <span aria-hidden="true">·</span>
    <span>runs locally, offline, in this tab</span>
  </div>
</aside>`;
}

function hero(): string {
  return `<section class="hero">
  <div class="shell hero-grid">
    <div class="hero-copy">
      <p class="hero-route"><span class="route-mark" aria-hidden="true"></span>VESSELOPS.DEV<span class="route-slash">/</span>SELF-HOSTED DEPLOY CONTROL</p>
      <h1 class="hero-title">Small enough to read.<br/><em>Strict enough for agents.</em></h1>
      <p class="hero-lede">Vessel is one native binary that turns an agent's intent into a checked plan, an ordered edge change, and a deploy you can undo. The database, the Docker calls, and the Cloudflare token stay on your machine.</p>
      <div class="hero-actions">
        <a class="button button-primary" href="#install">Install the binary ${ARROW_SVG}</a>
        <a class="button button-quiet" href="/agents.md">Read the agent brief ${UP_RIGHT_SVG}</a>
      </div>
      <p class="hero-meta"><span>Linux x64 + arm64</span><span>Windows CLI</span><span>single binary</span><span>MIT</span></p>
    </div>
    ${planConsole()}
  </div>
  <div class="shell receipt-bar" aria-label="Verified facts">
    <span class="receipt-item"><strong>45 / 45</strong> tests passing</span>
    <span class="receipt-item"><strong>Linux x64 + arm64</strong> GitHub CI</span>
    <span class="receipt-item"><strong>v0.0.1</strong> release + GHCR</span>
    <span class="receipt-item"><strong>1 live host</strong> Hetzner proof</span>
    <span class="receipt-item"><strong>0 imports</strong> Blood WASM preview</span>
  </div>
</section>`;
}

function howItMoves(): string {
  const planOut = `$ vessel plan --file vessel.json
{
  "plan_id": 4,
  "hash": "18042940854029347553",
  "generation": 1,
  "actions": [
    {"kind": "placement", "target": "web", "detail": "place on hel-1"},
    {"kind": "route", "target": "web.vesselops.dev",
     "detail": "public route to web:80 in zone vesselops.dev"}
  ]
}`;
  const routeRow = `{"id": 2, "host": "web.vesselops.dev", "path": "/", "exposure": "public",
 "zone": "vesselops.dev", "state": "active",
 "dns_record_id": "8c79ee34693850d38a739ddbb5f85210"}

# Cloudflare VesselTest, observed live
web.vesselops.dev  CNAME  580f54a0-d196-4556-9ccb-2780c936a42b.cfargotunnel.com  proxied`;
  const deployOut = `pull: ok exit=0
up: ok exit=0
readiness: ok after 1 retries

result: {"release": 2, "image": "nginx:1.27-alpine", "error": ""}
rollback --to 1: release 1 recreated, HTTP 200 on 127.0.0.1:18080`;
  return `<section class="section section-ledger" id="how">
  <div class="shell">
    <div class="section-intro">
      <p class="section-index">01 / THE MOVES</p>
      <div class="section-intro-row">
        <h2 class="section-title">Three moves.<br/><em>One ledger.</em></h2>
        <p class="section-lede">There is no dashboard in the loop. Vessel turns an agent's request into a plan you can inspect, applies it in a fixed order, and deploys from deterministic files on disk.</p>
      </div>
    </div>
    <div class="ledger">
      <article class="ledger-entry">
        <header class="ledger-head">
          <span class="ledger-num">01</span>
          <h3>Plan</h3>
          <p>Intent becomes a deterministic plan.</p>
        </header>
        <div class="ledger-body">
          <p>A manifest names workloads, images, ports, volumes, secrets, and routes. Vessel checks it against your inventory before anything changes: owned zones, host policies, arch support, unique ports, and protected hosts without public aliases.</p>
          <p>Plans carry a generation, a hash, and a short expiry. A stale or expired plan cannot touch the server.</p>
        </div>
        ${codeBlock("terminal / plan receipt", planOut)}
      </article>

      <article class="ledger-entry">
        <header class="ledger-head">
          <span class="ledger-num">02</span>
          <h3>Apply</h3>
          <p>Edge changes go in order, with a way back.</p>
        </header>
        <div class="ledger-body">
          <p>Apply protects first, routes locally second, and opens DNS last. A later failure records an <code>access_only</code> row and compensates every route already changed in this plan, in reverse.</p>
          <p>The Cloudflare provider is fixed-argv <code>curl --config … --proto =https</code>. It refuses records it does not own and never deletes them.</p>
        </div>
        ${codeBlock("live route row / Cloudflare observed", routeRow)}
      </article>

      <article class="ledger-entry">
        <header class="ledger-head">
          <span class="ledger-num">03</span>
          <h3>Deploy</h3>
          <p>Compose is generated. Readiness is measured.</p>
        </header>
        <div class="ledger-body">
          <p>Each release writes a deterministic Compose file under the state directory, pulls, brings up loopback-only services, and probes readiness before it becomes active. Idempotency keys make retries safe.</p>
          <p>Failure recreates the previous release from its own Compose file. Rollback is the same path on purpose.</p>
        </div>
        ${codeBlock("live deploy / Hetzner cpx12 / staging", deployOut)}
      </article>
    </div>
  </div>
</section>`;
}

function trustBoundary(): string {
  return `<section class="section section-boundary" id="trust">
  <div class="shell boundary-grid">
    <div class="boundary-intro">
      <p class="section-index section-index-light">02 / TRUST BOUNDARY</p>
      <h2 class="section-title section-title-light">The boundary<br/><em>is the feature.</em></h2>
      <p class="boundary-lede">An agent should ship without holding root, the Docker socket, or your API tokens. Vessel narrows every path to explicit steps and keeps identity in the kernel, never in the request payload.</p>
      <div class="boundary-snippet">
        <p class="mono-label">PEER IDENTITY / LIVE HOST</p>
        <code><span>uid 1000</span> → vesseladmin · administrator</code>
        <code><span>uid 1001</span> → vesseldep · deployment_agent</code>
        <code><span>uid 1003</span> → vesselobserver · observer</code>
      </div>
    </div>
    <div class="boundary-panel">
      <ol class="rail">
        <li>
          <div class="rail-tag">01 / CALLER</div>
          <div class="rail-body"><h3>Agent or CI over a forced command</h3><p>A key-only sshd command runs <code>vessel rpc</code>. No shell, no PTY, no port forwarding. Every principal is a separate OS uid.</p></div>
        </li>
        <li>
          <div class="rail-tag">02 / BRIDGE</div>
          <div class="rail-body"><h3>vessel rpc opens no database</h3><p>One NDJSON line over a Unix socket. 64 KiB frame cap, 10 second bounded read, malformed input answered as JSON.</p></div>
        </li>
        <li>
          <div class="rail-tag">03 / IDENTITY</div>
          <div class="rail-body"><h3>Peer uid becomes a principal</h3><p>Kernel peer credentials map uid to principal to role. The role is checked before the payload is decoded.</p></div>
        </li>
        <li>
          <div class="rail-tag">04 / ACTUATOR</div>
          <div class="rail-body"><h3>vessel daemon on your host</h3><p>Fixed-argv Docker Compose, curl probes, and Cloudflare API calls. SQLite with WAL, <code>synchronous=FULL</code>, and schema version 1.</p></div>
        </li>
      </ol>
      <ul class="invariants">
        <li><strong>Identity is never caller-supplied.</strong> Payloads cannot choose a role.</li>
        <li><strong>No shell interpolation.</strong> Every process is an argv list.</li>
        <li><strong>Production is digest-only.</strong> Tags are rejected for production deploys.</li>
        <li><strong>Secrets are references.</strong> Values stay in files; output is scrubbed before persistence.</li>
        <li><strong>Unmanaged state stays untouched.</strong> Conflicting DNS is refused; compensation reverses only Vessel-owned changes.</li>
        <li><strong>Every mutation leaves a receipt.</strong> Audit events export as JSON, admin-only.</li>
      </ul>
    </div>
  </div>
</section>`;
}

function proof(): string {
  return `<section class="section section-proof" id="proof">
  <div class="shell">
    <div class="proof-head">
      <div>
        <p class="section-index">03 / RECEIPTS</p>
        <h2 class="section-title">Receipts,<br/><em>not promises.</em></h2>
      </div>
      <p class="proof-lede">Every check below was run on real artifacts: the published release, GitHub runners, a disposable Hetzner host, and the Cloudflare account behind this domain. Where a boundary is still open, it is printed here too.</p>
      <div class="proof-stamp" aria-hidden="true">
        <span>OBSERVED</span>
        <span>24 · 12 · 2026</span>
        <span>VESSELOPS.DEV</span>
      </div>
    </div>
    <div class="proof-table-wrap">
      <table class="proof-table">
        <thead>
          <tr><th scope="col">Check</th><th scope="col">Where</th><th scope="col">Result</th></tr>
        </thead>
        <tbody>
          <tr><th scope="row">Unit + integration suite</th><td>Windows x64, Linux x64, Linux arm64</td><td><span class="ok">45/45 pass</span> · 0 lint findings</td></tr>
          <tr><th scope="row">CI end-to-end</th><td>GitHub Actions ubuntu-24.04</td><td><span class="ok">pass</span> · daemon socket, RPC, audit, secrets sync, sshd forced command, Docker build</td></tr>
          <tr><th scope="row">Release pipeline</th><td>GitHub v0.0.1 + GHCR</td><td><span class="ok">shipped</span> · x86-64 + ARM64 binaries, multi-arch image</td></tr>
          <tr><th scope="row">Real host</th><td>Hetzner cpx12 · Ubuntu 24.04</td><td><span class="ok">pass</span> · systemd daemon, forced-command principals, nginx deploy → release 2 → rollback, fleet online</td></tr>
          <tr><th scope="row">Cloudflare edge</th><td>VesselTest account · vesselops.dev</td><td><span class="ok">pass</span> · DNS create, conflict refusal, compensation delete, tunnel healthy, HTTPS 200</td></tr>
          <tr><th scope="row">This website</th><td>vesselops.dev · Hetzner cpx12 + Cloudflare Tunnel</td><td><span class="ok">live</span> · static site, Blood WASM plan console, llms.txt, agents.md, raw markdown, installer</td></tr>
          <tr><th scope="row">Backups</th><td>Restic drill · Ubuntu container</td><td><span class="ok">pass</span> · backup, check, delete, restore, SQLite integrity_check ok</td></tr>
        </tbody>
      </table>
    </div>
    <div class="proof-bottom">
      <div class="limits">
        <h3>Still open, in writing</h3>
        <ul>
          <li>Zero Trust Access success path is not live yet: the free plan requires a billing method before Access can be enabled on the test account. The refusal path is verified.</li>
          <li>macOS is untested. Socket mode is Linux and macOS only; Windows runs the local CLI.</li>
          <li>The daemon handles one connection at a time. Reads are bounded; long deploys still queue behind each other.</li>
        </ul>
      </div>
      <div class="blood-note">
        <p class="mono-label">THE SITE IS PART OF THE PROOF</p>
        <h3>This page ships a Blood program.</h3>
        <p>The plan console above is compiled from <code>site/wasm/sim.blood</code> with Blood ${BLOOD_VERSION} to a 5.8 KB WebAssembly module with zero host imports. Validation, the FNV-1a fingerprint, and lifecycle transitions run locally in your tab.</p>
        <p><a href="/blood/sim.blood.txt">Read the Blood source ${UP_RIGHT_SVG}</a></p>
      </div>
    </div>
  </div>
</section>`;
}

function agentSurface(): string {
  return `<section class="section section-agents" id="agents">
  <div class="shell agent-grid">
    <div class="agent-copy">
      <p class="section-index">04 / AGENT SURFACE</p>
      <h2 class="section-title">Built for the agent that arrives with <code>curl</code>.</h2>
      <p class="agent-lede">No scraping, no guessing. Plain markdown, an LLM map, and machine-readable product facts sit beside the human docs.</p>
      <div class="agent-actions">
        <button class="button button-primary" type="button" data-copy-agent-brief>Copy agent brief</button>
        <a class="button button-quiet" href="/llms.txt">Open llms.txt ${UP_RIGHT_SVG}</a>
      </div>
      <p class="agent-copy-note" id="copy-agent-status" role="status" aria-live="polite"></p>
      ${codeBlock("terminal", `curl -fsS ${SITE_URL}/llms.txt\ncurl -fsS ${SITE_URL}/docs/cli.md`)}
    </div>
    <div class="file-manifest" aria-label="Agent-readable endpoints">
      <div class="file-manifest-head"><span>Path</span><span>What it is for</span></div>
      <a href="/llms.txt"><code>/llms.txt</code><span>Compact map for LLM agents.</span>${ARROW_SVG}</a>
      <a href="/llms-full.txt"><code>/llms-full.txt</code><span>Full docs corpus in one file.</span>${ARROW_SVG}</a>
      <a href="/agents.md"><code>/agents.md</code><span>Operating brief, boundaries, safe flow.</span>${ARROW_SVG}</a>
      <a href="/agent-brief.txt"><code>/agent-brief.txt</code><span>One-screen context to paste into a session.</span>${ARROW_SVG}</a>
      <a href="/docs/index.md"><code>/docs/index.md</code><span>Raw markdown docs at predictable URLs.</span>${ARROW_SVG}</a>
      <a href="/.well-known/vessel.json"><code>/.well-known/vessel.json</code><span>Machine-readable product facts.</span>${ARROW_SVG}</a>
      <a href="/install.sh"><code>/install.sh</code><span>Checksum-verified binary installer.</span>${ARROW_SVG}</a>
      <a href="/index.md"><code>/index.md</code><span>Markdown version of this page.</span>${ARROW_SVG}</a>
      <a href="/sitemap.xml"><code>/sitemap.xml</code><span>Every HTML and raw markdown URL.</span>${ARROW_SVG}</a>
    </div>
  </div>
</section>`;
}

function installSection(): string {
  const command = "curl -fsSL https://vesselops.dev/install.sh | sh";
  return `<section class="section section-install" id="install">
  <div class="shell install-grid">
    <div class="install-copy">
      <p class="section-index">05 / INSTALL</p>
      <h2 class="section-title install-title">Put it on a machine<br/><em>you own.</em></h2>
      <p>One command fetches the ${RELEASE_TAG} release, verifies its SHA-256 against the published checksums, and installs the binary. Linux x86-64 and arm64 are packaged; Windows builds from source with Blood ${BLOOD_VERSION}.</p>
      <ul class="install-links">
        <li><a href="/docs/deployment.html">Host recipe</a></li>
        <li><a href="${RELEASE_URL}">Release assets</a></li>
        <li><a href="/docs/cli.html">CLI reference</a></li>
        <li><a href="${REPO_URL}">Source on GitHub</a></li>
        <li><a href="https://${GHCR_IMAGE}:${RELEASE_TAG}">${GHCR_IMAGE}:${RELEASE_TAG}</a></li>
      </ul>
    </div>
    <div class="install-terminal">
      <div class="terminal-bar"><span>shell / install</span><span>${RELEASE_TAG} · linux x64 + arm64</span></div>
      ${codeBlock("checksum-verified installer", command, true)}
      <div class="install-manual">
        <p class="mono-label">MANUAL DOWNLOAD</p>
        <p>Prefer to look first? Take <a href="${REPO_URL}/releases/download/${RELEASE_TAG}/vessel-linux-x64.tar.gz">vessel-linux-x64.tar.gz</a> or <a href="${REPO_URL}/releases/download/${RELEASE_TAG}/vessel-linux-arm64.tar.gz">vessel-linux-arm64.tar.gz</a>, then verify against <a href="${REPO_URL}/releases/download/${RELEASE_TAG}/SHA256SUMS.txt">SHA256SUMS.txt</a>.</p>
      </div>
    </div>
  </div>
</section>`;
}

export function renderHome(): string {
  const content = `<main id="main">
${hero()}
${howItMoves()}
${trustBoundary()}
${proof()}
${agentSurface()}
${installSection()}
</main>`;
  return pageShell({
    title: "Vessel · self-hosted deploy control for agents",
    description:
      "Vessel is a single-binary, self-hosted deployment control plane for AI agents and small fleets: checked plans, ordered edge changes, idempotent Compose deploys, and a durable audit trail.",
    path: "/",
    markdownPath: "/index.md",
    current: "home",
    bodyClass: "page-home",
    content,
  });
}
