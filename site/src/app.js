// vesselops.dev client runtime: Blood WASM plan console, copy actions, docs filter, code copy.

(() => {
  "use strict";

  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => (reduceMotion ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms)));

  // ── copy helpers ──────────────────────────────────────────────────────────

  async function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        const written = await Promise.race([
          navigator.clipboard.writeText(text).then(() => true),
          new Promise((resolve) => setTimeout(() => resolve(false), 400)),
        ]);
        if (written) return;
      } catch {
        // Permission or focus denial: fall through to the selection-based path.
      }
    }
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.left = "-9999px";
    document.body.appendChild(helper);
    helper.focus();
    helper.select();
    helper.setSelectionRange(0, helper.value.length);
    try {
      const ok = document.execCommand("copy");
      if (!ok) throw new Error("copy command rejected");
    } finally {
      helper.remove();
    }
  }

  function markCopied(source, label = "Copied") {
    // A command box is one big button: only its hint changes.
    const button = (source.dataset.copyLabel && source.querySelector(source.dataset.copyLabel)) || source;
    const original = button.dataset.originalLabel || button.textContent || "Copy";
    button.dataset.originalLabel = original;
    button.textContent = label;
    button.classList.add("is-copied");
    clearTimeout(button._copyTimer);
    button._copyTimer = setTimeout(() => {
      button.textContent = original;
      button.classList.remove("is-copied");
    }, 1700);
  }

  document.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const direct = target.closest("[data-copy]");
    if (direct) {
      const value = direct.getAttribute("data-copy") || "";
      try {
        await writeClipboard(value);
        markCopied(direct);
      } catch {
        markCopied(direct, "Copy failed");
      }
      return;
    }

    const byUrl = target.closest("[data-copy-url]");
    if (byUrl) {
      const url = byUrl.getAttribute("data-copy-url") || "";
      try {
        const response = await fetch(url, { headers: { accept: "text/markdown, text/plain" } });
        if (!response.ok) throw new Error("request failed");
        await writeClipboard(await response.text());
        markCopied(byUrl);
      } catch {
        markCopied(byUrl, "Copy failed");
      }
      return;
    }

    const brief = target.closest("[data-copy-agent-brief]");
    if (brief) {
      const status = document.getElementById("copy-agent-status");
      try {
        const response = await fetch("/agent-brief.txt", { headers: { accept: "text/plain" } });
        if (!response.ok) throw new Error("request failed");
        await writeClipboard(await response.text());
        markCopied(brief);
        if (status) status.textContent = "Copied agent brief. Paste it into your agent session.";
      } catch {
        markCopied(brief, "Copy failed");
        if (status) status.textContent = "Could not copy. Open /agent-brief.txt and copy from there.";
      }
    }
  });

  // Add copy buttons to rendered documentation code blocks.
  for (const pre of document.querySelectorAll(".md-body pre")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-btn";
    button.textContent = "Copy";
    button.setAttribute("aria-label", "Copy code block");
    button.addEventListener("click", async () => {
      const code = pre.querySelector("code")?.innerText ?? pre.innerText;
      try {
        await writeClipboard(code);
        markCopied(button);
      } catch {
        markCopied(button, "Copy failed");
      }
    });
    pre.appendChild(button);
  }

  // ── tabs ──────────────────────────────────────────────────────────────────
  // Every panel is on the page. With script, a row of tabs shows one at a time.

  for (const list of document.querySelectorAll("[data-tabs]")) {
    const tabs = [...list.querySelectorAll("[role=tab]")];
    const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls") || ""));
    const select = (index, focus) => {
      tabs.forEach((tab, i) => {
        tab.setAttribute("aria-selected", String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
        // Tabs that share a panel (the roles) leave it showing.
        if (panels[i] && panels[i] !== panels[index]) panels[i].hidden = true;
      });
      if (panels[index]) panels[index].hidden = false;
      if (focus) tabs[index].focus();
    };
    tabs.forEach((tab, i) => tab.addEventListener("click", () => select(i, false)));
    list.addEventListener("keydown", (event) => {
      const now = tabs.indexOf(document.activeElement);
      if (now < 0) return;
      const next = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const index = (next + tabs.length) % tabs.length;
      select(index, true);
      tabs[index].click();
    });
    list.hidden = false;
    select(Math.max(0, tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true")), false);
  }

  // ── comparison: one rival at a time ───────────────────────────────────────

  for (const versus of document.querySelectorAll("[data-versus]")) {
    const buttons = [...versus.querySelectorAll("[data-rival]")];
    const show = (rival) => {
      versus.dataset.versus = rival;
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.rival === rival));
    };
    for (const button of buttons) button.addEventListener("click", () => show(button.dataset.rival));
    versus.querySelector(".versus-pick").hidden = false;
    // Five columns do not fit a phone.
    if (matchMedia("(max-width: 700px)").matches) show(buttons[1].dataset.rival);
  }

  // ── docs filter ───────────────────────────────────────────────────────────

  const filters = document.querySelectorAll("[data-doc-filter]");
  for (const input of filters) {
    const sidebar = input.closest(".docs-sidebar");
    if (!sidebar) continue;
    const groups = sidebar.querySelectorAll(".docs-nav-group");
    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      for (const group of groups) {
        let visible = 0;
        const links = group.querySelectorAll("a");
        for (const link of links) {
          const match = !q || (link.textContent || "").toLowerCase().includes(q);
          link.classList.toggle("is-filtered", !match);
          if (match) visible += 1;
        }
        group.hidden = visible === 0;
      }
    });
  }

  // ── Blood WASM plan console ───────────────────────────────────────────────

  const form = document.getElementById("plan-form");
  if (!form) return;

  const el = {
    chip: document.getElementById("wasm-chip"),
    chipText: document.getElementById("wasm-chip-text"),
    wasmMeta: document.getElementById("wasm-meta"),
    project: document.getElementById("project"),
    host: document.getElementById("host"),
    port: document.getElementById("port"),
    image: document.getElementById("image"),
    checks: document.getElementById("plan-checks"),
    note: document.getElementById("validation-note"),
    actions: document.getElementById("plan-actions"),
    hash: document.getElementById("plan-hash"),
    simState: document.getElementById("sim-state"),
    simTrack: document.getElementById("sim-track"),
    simRun: document.getElementById("sim-run"),
    simRollback: document.getElementById("sim-rollback"),
    simReset: document.getElementById("sim-reset"),
    simFail: document.getElementById("sim-fail"),
    simLog: document.getElementById("sim-log"),
  };

  const STATE_LABELS = {
    0: "planned",
    1: "applied",
    2: "deploying",
    3: "ready",
    4: "failed",
    5: "rolled_back",
    "-1": "invalid",
  };
  const EVENTS = { APPLY: 0, DEPLOY: 1, READY: 2, FAIL_READINESS: 3, ROLLBACK: 4, RESET: 5 };

  let sim = null;
  let bootError = "";
  let currentState = 0;
  let busy = false;
  // Each run or reset takes a new number; a run that wakes to find another number stops.
  let turn = 0;

  const encoder = new TextEncoder();

  function makeBridge(instance) {
    const ex = instance.exports;
    if (!(ex.memory instanceof WebAssembly.Memory)) throw new Error("missing wasm memory");
    const alloc = ex.blood_alloc;
    const free = ex.blood_free;
    const callBytes = (fn, value) => {
      const bytes = encoder.encode(value);
      const size = Math.max(bytes.length, 1);
      const ptr = alloc(size, 16);
      if (!ptr) throw new Error("wasm allocator failed");
      if (bytes.length > 0) new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
      try {
        return fn(ptr, bytes.length);
      } finally {
        if (typeof free === "function") free(ptr, size);
      }
    };
    const u32 = (value) => Number(BigInt.asUintN(32, BigInt(value)));
    return {
      version: () => u32(ex.vessel_sim_version()),
      slug: (value) => u32(callBytes(ex.vessel_sim_slug, value)),
      host: (value) => u32(callBytes(ex.vessel_sim_host, value)),
      port: (value) => u32(ex.vessel_sim_port(value)),
      mix: (isPublic, isAccess) => u32(ex.vessel_sim_mix(isPublic ? 1 : 0, isAccess ? 1 : 0)),
      image: (production, value) => {
        const bytes = encoder.encode(value);
        const size = Math.max(bytes.length, 1);
        const ptr = alloc(size, 16);
        if (!ptr) throw new Error("wasm allocator failed");
        if (bytes.length > 0) new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
        try {
          return u32(ex.vessel_sim_image(production ? 1 : 0, ptr, bytes.length));
        } finally {
          if (typeof free === "function") free(ptr, size);
        }
      },
      hash: (value) => BigInt.asUintN(64, BigInt(callBytes(ex.vessel_sim_hash, value))).toString(),
      step: (state, event) => u32(ex.vessel_sim_step(state, event)),
    };
  }

  async function bootSimulator() {
    try {
      const response = await fetch("/wasm/vessel-sim.wasm", { cache: "force-cache" });
      if (!response.ok) throw new Error("wasm fetch failed");
      const bytes = await response.arrayBuffer();
      const module = await WebAssembly.compile(bytes);
      const instance = await WebAssembly.instantiate(module, {});
      sim = makeBridge(instance);
      const imports = WebAssembly.Module.imports(module);
      el.chip.dataset.state = "live";
      el.chipText.textContent = `BLOOD → WASM · live v${sim.version()}`;
      const kb = (bytes.byteLength / 1024).toFixed(1);
      el.wasmMeta.textContent = `wasm32 · ${kb} KB · ${imports.length} imports`;
    } catch (error) {
      bootError = String(error && error.message ? error.message : error);
      el.chip.dataset.state = "error";
      el.chipText.textContent = "BLOOD → WASM · unavailable";
      el.wasmMeta.textContent = "wasm32 · failed to load";
    }
    validateAndRender();
  }

  function getInputs() {
    const env = form.querySelector('input[name="environment"]:checked')?.value || "staging";
    const exposure = form.querySelector('input[name="exposure"]:checked')?.value || "public";
    const portText = (el.port.value || "").trim();
    const portValidNumber = /^\d+$/.test(portText) ? Number(portText) : NaN;
    const portNumber = Number.isFinite(portValidNumber) && portValidNumber <= 4294967295 ? portValidNumber : 0;
    return {
      project: (el.project.value || "").trim(),
      host: (el.host.value || "").trim(),
      portText,
      port: portNumber,
      image: (el.image.value || "").trim(),
      env,
      exposure,
    };
  }

  function zoneFor(host) {
    if (host.endsWith(".vesselops.dev") || host === "vesselops.dev") return "vesselops.dev";
    const parts = host.split(".").filter(Boolean);
    return parts.length >= 2 ? parts.slice(-2).join(".") : host;
  }

  function canonicalManifest(input) {
    const manifest = {
      version: 1,
      project: input.project,
      environment: input.env,
      destination: "hel-1",
      workloads: [
        {
          name: "web",
          image: input.image,
          port: input.port,
          readiness: "/health",
          secrets: [],
          routes: [{ host: input.host, path: "/", exposure: input.exposure }],
          arches: [],
        },
      ],
    };
    return JSON.stringify(manifest) + "|hel-1|1";
  }

  function evaluate(input) {
    if (!sim) return { checks: [], actions: [], hash: "", ok: false, message: bootError ? `The Blood module did not load (${bootError}).` : "Loading the Blood module…", errors: {} };
    const errors = {};
    const slugBad = sim.slug(input.project) !== 0;
    if (slugBad) errors.project = "Project names are lowercase slugs: a-z, 0-9, - or _, up to 63 chars, not starting with -.";
    const hostBad = sim.host(input.host) !== 0;
    if (hostBad) errors.host = "Host must be a lowercase hostname with at least one dot; labels 1-63 chars, no leading or trailing hyphens.";
    const portBad = sim.port(input.port) !== 0;
    if (portBad) errors.port = "Container port must be a whole number between 1 and 65535.";
    const imageBad = sim.image(input.env === "production", input.image) !== 0;
    if (imageBad) errors.image = "Production deploys require an immutable image digest containing @sha256:.";
    const mixBad = sim.mix(input.exposure === "public", input.exposure === "access") !== 0;

    const checks = [
      { key: "slug", label: "slug", ok: !slugBad, reason: errors.project || "lowercase slug" },
      { key: "host", label: "host", ok: !hostBad, reason: errors.host || "hostname accepted" },
      { key: "port", label: "port", ok: !portBad, reason: errors.port || "port 1-65535" },
      { key: "digest", label: "digest", ok: !imageBad, reason: errors.image || `${input.env === "production" ? "production" : "staging"} image ok` },
    ];
    const ok = !slugBad && !hostBad && !portBad && !imageBad && !mixBad;
    const actions = [];
    if (ok) {
      actions.push({ kind: "placement", detail: "place web on hel-1" });
      if (input.exposure === "access") actions.push({ kind: "access", detail: "provision Access protection before DNS for web" });
      actions.push({ kind: "route", detail: `${input.exposure} route to web:${input.port} in zone ${zoneFor(input.host)}` });
    }
    const hash = ok && sim ? sim.hash(canonicalManifest(input)) : "";
    let message = "";
    if (ok) message = `Plan ready. 4 checks passed in Blood WASM. Ready for apply.`;
    else message = Object.values(errors)[0] || "Fix the checks above before planning.";
    return { checks, actions, hash, ok, message, errors };
  }

  function renderChecks(checks) {
    el.checks.replaceChildren();
    for (const check of checks) {
      const li = document.createElement("li");
      li.className = "check " + (check.ok ? "check-ok" : "check-bad");
      li.title = check.reason;
      const mark = document.createElement("span");
      mark.className = "check-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.textContent = check.ok ? "✓" : "!";
      const label = document.createElement("span");
      label.textContent = `${check.label} ${check.ok ? "ok" : "fix"}`;
      li.append(mark, label);
      el.checks.append(li);
    }
  }

  function renderActions(actions, ok) {
    el.actions.replaceChildren();
    if (!ok) {
      const li = document.createElement("li");
      const kind = document.createElement("span");
      kind.className = "action-kind";
      kind.textContent = "hold";
      const detail = document.createElement("span");
      detail.className = "action-detail";
      detail.textContent = "Fix the checks above before planning.";
      li.append(kind, detail);
      el.actions.append(li);
      return;
    }
    for (const action of actions) {
      const li = document.createElement("li");
      const kind = document.createElement("span");
      kind.className = "action-kind";
      kind.textContent = action.kind;
      const detail = document.createElement("span");
      detail.className = "action-detail";
      detail.textContent = action.detail;
      li.append(kind, detail);
      el.actions.append(li);
    }
  }

  function setInvalidState(errors) {
    el.project.setAttribute("aria-invalid", errors.project ? "true" : "false");
    el.host.setAttribute("aria-invalid", errors.host ? "true" : "false");
    el.port.setAttribute("aria-invalid", errors.port ? "true" : "false");
    el.image.setAttribute("aria-invalid", errors.image ? "true" : "false");
  }

  let currentEval = null;

  function validateAndRender() {
    const input = getInputs();
    const result = evaluate(input);
    currentEval = result;
    renderChecks(result.checks);
    renderActions(result.actions, result.ok);
    el.hash.textContent = sim && result.hash ? result.hash : "—";
    el.note.textContent = result.message;
    el.note.classList.toggle("is-error", !result.ok);
    el.note.classList.toggle("is-ok", result.ok);
    setInvalidState(result.errors || {});
  }

  // ── simulation ────────────────────────────────────────────────────────────

  function setTrack(active, outcome = "planned") {
    for (const li of el.simTrack.querySelectorAll("li")) {
      const step = li.dataset.step;
      li.classList.remove("is-done", "is-current", "is-failed");
    }
    const order = ["apply", "deploy", "ready", "rollback"];
    if (outcome === "planned") return;
    if (outcome === "applied") {
      el.simTrack.querySelector('[data-step="apply"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="deploy"]')?.classList.add("is-current");
      return;
    }
    if (outcome === "deploying") {
      el.simTrack.querySelector('[data-step="apply"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="deploy"]')?.classList.add("is-current");
      return;
    }
    if (outcome === "failed") {
      el.simTrack.querySelector('[data-step="apply"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="deploy"]')?.classList.add("is-failed");
      return;
    }
    if (outcome === "ready") {
      el.simTrack.querySelector('[data-step="apply"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="deploy"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="ready"]')?.classList.add("is-current");
      return;
    }
    if (outcome === "rolled_back") {
      el.simTrack.querySelector('[data-step="apply"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="deploy"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="ready"]')?.classList.add("is-done");
      el.simTrack.querySelector('[data-step="rollback"]')?.classList.add("is-done");
      return;
    }
    void active;
    void order;
  }

  function setStateLabel(state) {
    currentState = state;
    el.simState.dataset.state = STATE_LABELS[state] || "planned";
    el.simState.textContent = (STATE_LABELS[state] || "planned").replace("_", " ");
    // harbor.js moves the ship's cargo to match.
    document.documentElement.dataset.vesselState = String(state);
    document.dispatchEvent(new CustomEvent("vessel:state", { detail: state }));
  }

  function logIdle() {
    const p = document.createElement("p");
    p.className = "log-idle";
    p.textContent = "No events yet. Change the plan or run a simulated deploy.";
    el.simLog.replaceChildren(p);
  }

  function logLine(tag, text, kind = "ok") {
    const p = document.createElement("p");
    p.className = "log-line" + (kind === "fail" ? " log-fail" : "");
    const tagEl = document.createElement("span");
    tagEl.className = "log-tag";
    tagEl.textContent = tag;
    const textEl = document.createElement("span");
    textEl.textContent = text;
    p.append(tagEl, textEl);
    el.simLog.append(p);
    el.simLog.scrollTop = el.simLog.scrollHeight;
  }

  function clearLog() {
    el.simLog.replaceChildren();
  }

  function resetSimulation(keepLog = false) {
    turn += 1;
    busy = false;
    setStateLabel(0);
    setTrack(null, "planned");
    el.simRun.hidden = false;
    el.simRun.disabled = false;
    el.simRun.removeAttribute("aria-busy");
    el.simRollback.hidden = true;
    el.simReset.hidden = true;
    if (!keepLog) logIdle();
  }

  async function simulate() {
    if (busy) return;
    validateAndRender();
    const result = currentEval;
    if (!sim || !result || !result.ok) {
      clearLog();
      logLine("blocked", result?.message || "Blood WASM is unavailable.", "fail");
      el.simReset.hidden = false;
      return;
    }
    busy = true;
    const mine = ++turn;
    el.simRun.disabled = true;
    el.simRun.setAttribute("aria-busy", "true");
    el.simRollback.hidden = true;
    el.simReset.hidden = true;
    clearLog();
    setStateLabel(0);
    setTrack(null, "planned");
    const input = getInputs();

    const nextApply = sim.step(currentState, EVENTS.APPLY);
    if (nextApply === 0xffffffff) {
      logLine("blocked", "Invalid lifecycle transition.", "fail");
      resetSimulation(true);
      return;
    }
    setStateLabel(nextApply);
    setTrack(null, "applied");
    logLine("apply", `vessel apply --plan 1 · generation 2 · route ${input.host} active`);
    await wait(1100);

    if (mine !== turn) return;
    const nextDeploy = sim.step(currentState, EVENTS.DEPLOY);
    setStateLabel(nextDeploy);
    setTrack(null, "deploying");
    logLine("deploy", `pull ok · up ok · probing http://127.0.0.1:${input.port}/health`);
    await wait(1900);

    if (mine !== turn) return;
    if (el.simFail.checked) {
      const failed = sim.step(currentState, EVENTS.FAIL_READINESS);
      setStateLabel(failed);
      setTrack(null, "failed");
      logLine("fail", "readiness probe failed · release marked failed", "fail");
      logLine("compensate", "previous release recreated · placement unchanged", "fail");
      el.simRun.hidden = true;
      el.simRun.disabled = false;
      el.simRun.removeAttribute("aria-busy");
      el.simReset.hidden = false;
      busy = false;
      return;
    }
    const ready = sim.step(currentState, EVENTS.READY);
    setStateLabel(ready);
    setTrack(null, "ready");
    logLine("ready", `readiness ok after 1 retry · release 2 active · previous release kept`);
    el.simRun.hidden = true;
    el.simRun.disabled = false;
    el.simRun.removeAttribute("aria-busy");
    el.simRollback.hidden = false;
    el.simReset.hidden = false;
    busy = false;
  }

  async function rollback() {
    if (busy || !sim) return;
    if (currentState !== 3) return;
    busy = true;
    const mine = ++turn;
    el.simRollback.disabled = true;
    const next = sim.step(currentState, EVENTS.ROLLBACK);
    setStateLabel(next);
    setTrack(null, "rolled_back");
    logLine("rollback", "vessel rollback --to 1 · done · readiness ok · HTTP 200");
    await wait(240);
    el.simRollback.disabled = false;
    if (mine !== turn) return;
    el.simRollback.hidden = true;
    el.simReset.hidden = false;
    busy = false;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    simulate();
  });
  form.addEventListener("input", () => {
    if (busy) {
      busy = false;
      el.simRun.disabled = false;
      el.simRun.removeAttribute("aria-busy");
    }
    resetSimulation();
    validateAndRender();
  });
  el.simRun.addEventListener("click", simulate);
  el.simReset.addEventListener("click", () => {
    resetSimulation();
  });
  el.simRollback.addEventListener("click", rollback);

  bootSimulator();
})();
