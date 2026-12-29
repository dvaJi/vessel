// vessel.site.home - landing page renderer for vesselops.dev.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { idleMemory, proxyFigures } from "./comparison";
import { gatesExhibit, plate, tryLine } from "./gates";
import { ARROW_SVG, BLOOD_VERSION, GHCR_IMAGE, RELEASE_TAG, RELEASE_URL, REPO_URL, SITE_URL, UP_RIGHT_SVG, asset, esc, lockup, pageShell, stamp } from "./shared";

function codeBlock(label: string, code: string): string {
  return `<figure class="code-shell">
  <figcaption class="code-label">${esc(label)}</figcaption>
  <pre class="code-block"><code>${esc(code)}</code></pre>
</figure>`;
}

/** A line to copy, the whole box being the button. */
function command(text: string, label: string): string {
  return `<button type="button" class="command" data-copy="${esc(text)}" data-copy-label=".command-copy" aria-label="${esc(label)}"><code>${esc(text)}</code><span class="command-copy">copy</span></button>`;
}

function tabs(label: string, items: Array<{ id: string; text: string; panel: string }>): string {
  return `<div class="tabs" role="tablist" aria-label="${esc(label)}" data-tabs hidden>${items
    .map((t, i) => `<button type="button" role="tab" id="${t.id}" aria-controls="${t.panel}" aria-selected="${i === 0}">${esc(t.text)}</button>`)
    .join("")}</div>`;
}

function hero(): string {
  return `<section class="hero" data-stir>
  <div class="hero-plate" data-exhibit="hero">${plate("hero", "hero.webp", "")}</div>
  <div class="shell hero-copy">
    <h1 class="lockup">${lockup(52)}<span class="visually-hidden">: self-hosted deploy control for agents</span></h1>
    <p class="hero-lead">Let agents deploy to servers you own. <br/>They submit ${stamp("checked plans", "#how")} with a ${stamp("verified identity", "#trust")}. <br/>Every release can be ${stamp("rolled back", "#deploy")}. It idles at ${stamp(`${idleMemory()[0].mb} MB`, "#footprint")}.</p>
    <p class="hero-note"><strong>Early release.</strong> v0.0.1 has been proven on one live host, ${RELEASE_TAG} only in CI. Blood itself is pre-alpha.</p>
    <div class="install-box">
      ${tabs("Start with an agent or a terminal", [
        { id: "start-agent", text: "Agent", panel: "start-agent-panel" },
        { id: "start-terminal", text: "Terminal", panel: "start-terminal-panel" },
      ])}
      <div id="start-agent-panel" role="tabpanel" aria-labelledby="start-agent">${command(`Read ${SITE_URL}/agents.md and help me set up Vessel.`, "Copy the setup prompt for a coding agent")}</div>
      <div id="start-terminal-panel" role="tabpanel" aria-labelledby="start-terminal">${command(`curl -fsSL ${SITE_URL}/install.sh | sh`, "Copy the install command")}</div>
      <p class="hero-links"><a href="${REPO_URL}">GitHub ${UP_RIGHT_SVG}</a><a href="/docs/">Docs ${ARROW_SVG}</a><a href="/docs/comparison.html">Comparison ${ARROW_SVG}</a></p>
    </div>
  </div>
</section>`;
}

function deploy(): string {
  return `<section class="band" id="deploy">
  <div class="rail-copy">
    <h2 id="console-title">A release you can undo</h2>
    <p>Give a workload a readiness path, and a new container has to answer it before it becomes the active release.</p>
    <p>If it fails, Vessel recreates the previous release from the Compose file it kept on disk. Rolling back takes the same path.</p>
    <p class="wasm-chip" id="wasm-chip" data-state="loading"><span class="chip-dot" aria-hidden="true"></span><span id="wasm-chip-text">BLOOD → WASM · loading</span></p>
  </div>
  <div class="stage" id="plan-console" aria-labelledby="console-title">
    ${tryLine("A simulated deploy of <code>web</code>. Crimson marks the active release.", "Deploy it, then roll it back.")}
    <div class="plate plate-ship" data-exhibit="deploy" data-stir>${plate("deploy", "deploy.webp", "A cargo ship at night. A new container hangs from a crane above its deck.")}</div>
  <form id="plan-form" novalidate autocomplete="off">
    <div class="sim">
      <div class="sim-head">
        <span class="field-label">Simulated lifecycle</span>
        <span class="state-tag" id="sim-state" data-state="planned">planned</span>
      </div>
      <ol class="sim-track" id="sim-track">
        <li data-step="apply"><span class="step-dot" aria-hidden="true"></span>Apply</li>
        <li data-step="deploy"><span class="step-dot" aria-hidden="true"></span>Deploy</li>
        <li data-step="ready"><span class="step-dot" aria-hidden="true"></span>Ready</li>
        <li data-step="rollback"><span class="step-dot" aria-hidden="true"></span>Rollback</li>
      </ol>
      <div class="sim-controls">
        <button type="button" id="sim-run" class="button button-primary">Simulate deploy</button>
        <button type="button" id="sim-rollback" class="button" hidden>Roll back</button>
        <label class="toggle"><input type="checkbox" id="sim-fail" /><span>Inject readiness failure</span></label>
        <button type="button" id="sim-reset" class="button button-text" hidden>Reset</button>
      </div>
      <div class="sim-log" id="sim-log" aria-live="polite"><p class="log-idle">No events yet. Change the plan or run a simulated deploy.</p></div>
    </div>
    <div class="console-manifest">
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
    <div class="console-readout">
      <ul class="checks" id="plan-checks" aria-label="Validation checks"></ul>
      <p class="validation-note" id="validation-note" role="status" aria-live="polite">Validating with the Blood module…</p>
      <div class="plan-actions-wrap">
        <p class="field-label">Plan actions</p>
        <ul class="plan-actions" id="plan-actions"></ul>
      </div>
      <div class="hash-line">
        <span class="hash-label">FNV-1a fingerprint <small>manifest | server | generation</small></span>
        <code id="plan-hash">…</code>
      </div>
    </div>
    </div>
  </form>
    <p class="console-foot"><a href="/blood/sim.blood.txt">sim.blood</a> checks the manifest and steps the lifecycle, <a href="/blood/harbor.blood.txt">harbor.blood</a> moves the sea and the ship. <span id="wasm-meta">wasm32</span>. It all runs in this tab.</p>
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
  const move = (id: string, title: string, body: string, code: string) =>
    `<article class="move" id="move-${id}-panel" role="tabpanel" aria-labelledby="move-${id}"><h3>${title}</h3><div class="move-body">${body}</div>${code}</article>`;
  return `<section class="band" id="how">
  <div class="rail-copy">
    <h2>Plan, apply, deploy</h2>
    <p>An agent's request becomes a plan you can read. Vessel applies it in a fixed order and deploys from files on disk.</p>
    <a class="rail-link" href="/docs/architecture.html">Architecture ${ARROW_SVG}</a>
  </div>
  <div class="stage">
    ${tabs("The three moves", [
      { id: "move-plan", text: "Plan", panel: "move-plan-panel" },
      { id: "move-apply", text: "Apply", panel: "move-apply-panel" },
      { id: "move-deploy", text: "Deploy", panel: "move-deploy-panel" },
    ])}
    ${move("plan", "Plan", `<p>A manifest names workloads, images, ports, volumes, secrets and routes. Vessel checks it against your inventory before anything changes: owned zones, host policies, architectures, unique ports, and no public alias for a protected host.</p><p>A plan carries a generation, a hash and a short expiry. A stale plan cannot touch the server.</p>`, codeBlock("vessel plan", planOut))}
    ${move("apply", "Apply", `<p>Apply sets up protection first, the local route second, and DNS last. If a later step fails, it undoes every route this plan already changed, in reverse.</p><p>It refuses DNS records it does not own and never deletes them.</p>`, codeBlock("a live route, and Cloudflare's view of it", routeRow))}
    ${move("deploy", "Deploy", `<p>Each release writes its own Compose file, pulls, starts services bound to loopback, and probes readiness before it becomes active. Idempotency keys make a retry safe.</p>`, codeBlock("a live deploy and rollback on a Hetzner cpx12", deployOut))}
  </div>
</section>`;
}

/** What a person can do with it, each with its guide. */
function features(): string {
  const items: Array<[string, string, string]> = [
    ["domains", "Domains", "Connect Cloudflare once with a token. After that an address is a name you type; Vessel makes the tunnel and the DNS records."],
    ["builds", "Builds from GitHub", "Build each commit on your server, from a Dockerfile or without one. Pull requests can get an address of their own."],
    ["compose", "Compose files", "Paste one, or run <code>vessel up compose.yaml</code>. Passwords in it become encrypted secrets. Private registries work too."],
    ["databases", "Databases and backups", "PostgreSQL, MySQL, MongoDB and Valkey, with encrypted backups to S3 or R2 and a restore button."],
    ["tasks", "Tasks, logs and terminals", "Run a command on a schedule or before each deploy, follow a log, or open a terminal in a running app."],
    ["monitoring", "Alerts and resource use", "A message in Discord, Slack, Telegram or ntfy when an app is down or a disk is full, and another when it is over."],
    ["remote", "From your computer", "<code>vessel login</code> once, then <code>up</code>, <code>ps</code>, <code>logs</code> and <code>rollback</code> over your own SSH key."],
    ["panel", "Panel for several servers", "People sign in with a role. Add another server with its password, or with one command to paste there."],
  ];
  return `<section class="band" id="features">
  <div class="rail-copy">
    <h2>What you can run with it</h2>
    <p>For people in the panel, and for agents on the command line.</p>
    <a class="rail-link" href="/docs/">All guides ${ARROW_SVG}</a>
  </div>
  <div class="stage">
    <ul class="invariants features">${items.map(([id, title, text]) => `<li><strong><a href="/docs/${id}.html">${title}</a></strong> ${text}</li>`).join("")}</ul>
  </div>
</section>`;
}

function trustBoundary(): string {
  return `<section class="band" id="trust">
  <div class="rail-copy">
    <h2>No root, no socket, no tokens</h2>
    <p>An agent can ship without root, the Docker socket or your API tokens.</p>
    <p>The kernel says who is calling. A request cannot choose its own role.</p>
    <a class="rail-link" href="/docs/daemon-rpc.html">Daemon and RPC ${ARROW_SVG}</a>
  </div>
  <div class="stage">
    ${gatesExhibit()}

    <ol class="rail">
      <li>
        <div class="rail-tag">Caller</div>
        <div class="rail-body"><h3>Agent or CI over a forced command</h3><p>A key-only sshd command runs <code>vessel rpc</code>, or <a href="/docs/mcp.html"><code>vessel mcp</code></a> for assistants that speak MCP. No shell, no PTY, no port forwarding. Every principal is a separate OS uid.</p></div>
      </li>
      <li>
        <div class="rail-tag">Bridge</div>
        <div class="rail-body"><h3>vessel rpc opens no database</h3><p>One NDJSON line over a Unix socket. 64 KiB frame cap, 10 second bounded read, malformed input answered as JSON.</p></div>
      </li>
      <li>
        <div class="rail-tag">Identity</div>
        <div class="rail-body"><h3>Peer uid becomes a principal</h3><p>Kernel peer credentials map uid to principal to role. The role is checked before the payload is decoded.</p></div>
      </li>
      <li>
        <div class="rail-tag">Actuator</div>
        <div class="rail-body"><h3>vessel daemon on your host</h3><p>Fixed-argv Docker Compose, curl probes, and Cloudflare API calls. SQLite with WAL, <code>synchronous=FULL</code>.</p></div>
      </li>
    </ol>
    <ul class="invariants">
      <li><strong>Identity is never caller-supplied.</strong> Payloads cannot choose a role.</li>
      <li><strong>No shell interpolation.</strong> Every process is an argv list.</li>
      <li><strong>Production is digest-only.</strong> Tags are rejected for production deploys.</li>
      <li><strong>Secrets go in, not out.</strong> They are encrypted with age, handed over at the start, and no command reads one back.</li>
      <li><strong>Unmanaged state stays untouched.</strong> Conflicting DNS is refused; compensation reverses only Vessel-owned changes.</li>
      <li><strong>Every mutation leaves a receipt.</strong> Audit events export as JSON, admin-only.</li>
    </ul>
  </div>
</section>`;
}

/** A server's memory as four tanks, each filled by what one tool uses while idle. harbor.js pours it. */
function footprint(): string {
  const tools = idleMemory(), server = 1024;
  const left = (mb: number) => Math.floor(server - mb).toLocaleString("en-US");
  const tanks = tools.map(({ name, mb }, i) => `<div class="tank${i === 0 ? " tank-vessel" : ""}" data-mb="${mb}"><span class="tank-glass"><svg viewBox="0 0 100 ${server}" preserveAspectRatio="none" aria-hidden="true"><rect class="tank-fill" y="${server - mb}" width="100" height="${mb}"/></svg></span><p><strong>${mb} MB</strong>${esc(name)}<small>leaves <span data-left>${left(mb)}</span> MB</small></p></div>`).join("");
  return `<section class="band" id="footprint">
  <div class="rail-copy">
    <h2>Your server is for your apps</h2>
    <p>The Vessel daemon rests at ${tools[0].mb} MB. The <a href="/docs/panel.html">panel</a> is optional. There is no database server to keep running, and no container except <code>cloudflared</code> if you connect Cloudflare.</p>
    <a class="rail-link" href="/docs/comparison.html">Full comparison ${ARROW_SVG}</a>
  </div>
  <div class="stage">
    ${tryLine("Each tank is a whole server's memory. The fill is what the tool uses with no apps running.", "Pick a server.")}
    <fieldset class="tanks-bar" id="server-size" hidden><legend class="visually-hidden">Server memory</legend><div class="seg-control">${[1, 2, 4].map((gb) => `<label><input type="radio" name="server-gb" value="${gb}"${gb === 1 ? " checked" : ""} /><span>${gb} GB</span></label>`).join("")}</div></fieldset>
    <div class="tanks" data-exhibit="tanks" role="group" aria-label="Idle memory of four tools, drawn to scale"><canvas aria-hidden="true"></canvas>${tanks}</div>
    <p class="tanks-note">Not measured on the same machine: Vessel on our laptop, the others from <a href="/docs/comparison.html#idle-memory">Gocker's benchmark</a>. The others do more, such as serving your apps' traffic. Vessel leaves that to <code>cloudflared</code>, which is not counted here. Nor is the operating system.</p>
    <dl class="facts">
      <div><dt>the whole program on disk, Linux x86-64</dt><dd>10.8 MB</dd></div>
      <div><dt>to download, compressed</dt><dd>5.0 MB</dd></div>
      <div><dt>containers for itself, without Cloudflare</dt><dd>0</dd></div>
      <div><dt>database servers. State is kept in SQLite</dt><dd>0</dd></div>
    </dl>
  </div>
</section>`;
}

/** Requests through two proxies, one streak each, slowed down 1,000 times. harbor.js runs it. */
function speed(): string {
  const { other, rows } = proxyFigures(), names = ["Vessel proxy", other];
  const find = (start: string) => rows.find((r) => r.label.startsWith(start)) ?? (() => { throw new Error(`No proxy figure: ${start}`); })();
  const rps = find("Requests per second"), most = Math.max(...rps.values);
  const bar = (value: number, of: number, i: number) => `<svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="rush-bar${i === 0 ? " is-vessel" : ""}" width="${((value / of) * 100).toFixed(1)}" height="10"/></svg>`;
  const pipes = rps.values.map((v, i) => `<div class="pipe${i === 0 ? " pipe-vessel" : ""}" data-rps="${v}"><p><strong>${v.toLocaleString("en-US")}</strong> requests a second <span>${esc(names[i])}</span></p><div class="pipe-bore">${bar(v, most, i)}<i aria-hidden="true"></i></div><p class="pipe-count" aria-hidden="true" hidden><span data-passed>0</span> passed since you got here, in slow motion</p></div>`).join("");
  const costs: Array<[string, string]> = [["Processor time per request", "Processor time per request"], ["Time added", "Time added to one request"], ["Memory", "Memory after the load"]];
  const cost = costs.map(([start, title]) => {
    const r = find(start), top = Math.max(...r.values);
    return `<div class="cost"><h3>${title}</h3><dl>${r.values.map((v, i) => `<div><dt>${esc(names[i])}</dt><dd>${bar(v, top, i)}<span>${esc(i === 0 ? r.vessel : r.other)}</span></dd></div>`).join("")}</dl></div>`;
  }).join("");
  return `<section class="band" id="speed">
  <div class="rail-copy">
    <h2>${(rps.values[0] / rps.values[1]).toFixed(1)} times the requests of Caddy, for a sixth of the processor time each</h2>
    <p>The optional Vessel proxy moves traffic to a new release without dropping a request. It is written in Blood and is part of the same binary.</p>
    <a class="rail-link" href="/docs/deployment.html#updates-without-a-gap">Updates without a gap ${ARROW_SVG}</a>
  </div>
  <div class="stage">
    ${tryLine("Every streak is one request, slowed down 1,000 times. The line in the middle is the proxy.", "Put your pointer in the stream.")}
    <div class="rush" data-exhibit="rush" role="group" aria-label="Requests per second through two proxies, drawn to scale"><canvas aria-hidden="true"></canvas>${pipes}</div>
    <div class="costs" role="group" aria-label="What one request costs. Shorter is better">${cost}</div>
    <p class="tanks-note">An estimate from one laptop: the same app behind both, 32 connections, a very short answer, and the load from the same machine. A real app will be the slower part. ${esc(other)} ran with its default settings and does far more, such as HTTPS and HTTP/2. <a href="/docs/deployment.html#ingress-and-proxy-choice">How we compared them</a>.</p>
  </div>
</section>`;
}

function proof(): string {
  return `<section class="band" id="proof">
  <div class="rail-copy">
    <h2>Receipts</h2>
    <p>These checks ran against the published release, GitHub runners, a disposable Hetzner host, and the Cloudflare account behind this domain.</p>
    <a class="rail-link" href="${RELEASE_URL}">Release ${RELEASE_TAG} ${UP_RIGHT_SVG}</a>
  </div>
  <div class="stage">
    <div class="table-wrap" tabindex="0" role="region" aria-label="Checks and results">
      <table class="proof-table">
        <thead><tr><th scope="col">Check</th><th scope="col">Where</th><th scope="col">Result</th></tr></thead>
        <tbody>
          <tr><th scope="row">Tests, v0.0.1</th><td>Windows x64, Linux x64, Linux arm64</td><td>${stamp("45/45")} and 0 lint findings</td></tr>
          <tr><th scope="row">Tests, ${RELEASE_TAG}</th><td>Linux x64, Linux arm64</td><td>${stamp("232/232")} with background jobs, the panel, the proxy, secrets, databases, backups, builds, previews, tasks, alerts and Compose files</td></tr>
          <tr><th scope="row">CI end to end</th><td>GitHub Actions, Ubuntu 24.04</td><td>${stamp("pass")} daemon socket, RPC, audit, secrets sync, sshd forced command, Docker build</td></tr>
          <tr><th scope="row">Release</th><td>GitHub and GHCR</td><td>${stamp("shipped")} x86-64 and ARM64 binaries, multi-arch image</td></tr>
          <tr><th scope="row">Real host, v0.0.1</th><td>Hetzner cpx12, Ubuntu 24.04</td><td>${stamp("pass")} systemd daemon, nginx deploy, release 2, rollback</td></tr>
          <tr><th scope="row">Cloudflare edge</th><td>Test account, vesselops.dev</td><td>${stamp("pass")} DNS create, conflict refusal, compensation, tunnel, HTTPS 200</td></tr>
          <tr><th scope="row">Backups</th><td>Restic drill, Ubuntu container</td><td>${stamp("pass")} backup, restore, SQLite integrity check</td></tr>
        </tbody>
      </table>
    </div>
    <div class="limits">
      <h3>Still open</h3>
      <ul>
        <li>Cloudflare Access has only been verified refusing. The success path needs a paid setting on the test account.</li>
        <li>The <a href="/docs/panel.html">panel</a> has not been tried with a real Cloudflare Access account. CI tests every change, against real Docker except for the <a href="/docs/mcp.html">MCP server</a>; they have not run on a server for a longer time yet.</li>
        <li>Updates without a gap need the optional <a href="/docs/deployment.html#updates-without-a-gap">proxy</a> and an app without a volume.</li>
        <li>The daemon answers one connection at a time and runs one deploy at a time.</li>
        <li>Connecting a <a href="/docs/domains.html">domain</a> with one token has not been tried with a real Cloudflare account. CI uses the real <code>cloudflared</code> and a stand-in for Cloudflare's API.</li>
        <li>macOS is untested. Windows runs the local CLI only.</li>
      </ul>
    </div>
  </div>
</section>`;
}

function agentSurface(): string {
  return `<section class="band" id="agents">
  <div class="rail-copy">
    <h2>For agents</h2>
    <p>Everything here is also plain markdown, so an agent can read it with <code>curl</code>.</p>
    <button class="button button-primary" type="button" data-copy-agent-brief>Copy agent brief</button>
    <p class="agent-copy-note" id="copy-agent-status" role="status" aria-live="polite"></p>
  </div>
  <div class="stage">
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
  const base = `${REPO_URL}/releases/download/${RELEASE_TAG}`;
  return `<section class="band" id="install">
  <div class="rail-copy">
    <h2>Install</h2>
    <p>The script downloads ${RELEASE_TAG}, checks its SHA-256 against the published sums, and installs one binary. It covers Linux x86-64 and arm64.</p>
  </div>
  <div class="stage">
    ${command(`curl -fsSL ${SITE_URL}/install.sh | sh`, "Copy the install command")}
    <p class="install-note">On a new server, run the script with <code>sudo sh</code> and then <code>sudo vessel setup --install</code>. That starts the daemon, the proxy and the panel, and prints a link to sign in.</p>
    <p class="install-note">To look first, download <a href="${base}/vessel-linux-x64.tar.gz">vessel-linux-x64.tar.gz</a> or <a href="${base}/vessel-linux-arm64.tar.gz">vessel-linux-arm64.tar.gz</a> and check it against <a href="${base}/SHA256SUMS.txt">SHA256SUMS.txt</a>. There is also an image at <a href="https://${GHCR_IMAGE}:${RELEASE_TAG}">${GHCR_IMAGE}:${RELEASE_TAG}</a>. On Windows, build from source with Blood ${BLOOD_VERSION}.</p>
    <p class="hero-links"><a href="/docs/deployment.html">Set up a host ${ARROW_SVG}</a><a href="/docs/cli.html">CLI reference ${ARROW_SVG}</a></p>
  </div>
</section>`;
}

export function renderHome(): string {
  const content = `<main id="main">
${hero()}
<div class="shell">
${deploy()}
${features()}
${footprint()}
${speed()}
${howItMoves()}
${trustBoundary()}
${proof()}
${agentSurface()}
${installSection()}
</div>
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
    scripts: `<script src="${asset("/assets/harbor.js")}" defer></script><script src="${asset("/assets/artery.js")}" defer></script>`,
  });
}
