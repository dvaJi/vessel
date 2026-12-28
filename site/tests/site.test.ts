import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { dotsFor, markOf } from "../src/comparison";
import { ADVANCE, layoutChart, parseChart, wrap, type Box } from "../src/diagram";
import { rewriteHtmlLinks } from "../src/docs";

const SITE = resolve(import.meta.dir, "..");
const ROOT = resolve(SITE, "..");
const DIST = join(SITE, "dist");

const DOC_IDS = [
  "index",
  "architecture",
  "manifest",
  "apps", "databases", "builds", "domains", "monitoring", "remote", "tasks", "compose", "previews",
  "cli",
  "daemon-rpc",
  "mcp",
  "deployment",
  "troubleshooting",
  "escape",
  "development",
  "vessel-architecture",
  "vessel-design-review",
];

function read(rel: string): string {
  return readFileSync(join(DIST, rel), "utf8");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

beforeAll(() => {
  const proc = Bun.spawnSync(["bun", "run", "build.ts"], { cwd: SITE, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) {
    throw new Error(`site build failed: ${proc.stderr.toString()}\n${proc.stdout.toString()}`);
  }
});

describe("site output and landing page", () => {
  test("core pages and files exist", () => {
    for (const rel of [
      "index.html",
      "404.html",
      "assets/site.css",
      "assets/app.js",
      "assets/harbor.js",
      "assets/artery.js",
      "wasm/harbor.wasm",
      "wasm/artery.wasm",
      "stills/hero.webp",
      "stills/deploy.webp",
      "stills/gates.webp",
      "licenses/README.txt",
      "licenses/openmono-OFL.txt",
      "licenses/anton-OFL.txt",
      "licenses/blood-MIT.txt",
      "blood/harbor.blood.txt",
      "blood/artery.blood.txt",
      "blood/policy.blood.txt",
      "favicon.svg",
      "wasm/vessel-sim.wasm",
      "fonts/openmono-kinky-400.woff2",
      "fonts/openmono-cond-500.woff2",
      "fonts/anton.woff2",
      "blood/sim.blood.txt",
      "install.sh",
      "_headers",
      "_redirects",
      "og.png",
      "llms.txt",
      "llms-full.txt",
      "agents.md",
      "agent-brief.txt",
      "index.md",
      "README.md",
      "robots.txt",
      "sitemap.xml",
      ".well-known/vessel.json",
    ]) {
      expect(existsSync(join(DIST, rel)), rel).toBe(true);
    }
    for (const id of DOC_IDS) {
      expect(existsSync(join(DIST, "docs", id === "index" ? "index.html" : `${id}.html`)), id).toBe(true);
    }
    for (const doc of ["index", "architecture", "manifest", "cli", "daemon-rpc", "deployment", "troubleshooting", "escape", "development"]) {
      expect(existsSync(join(DIST, "docs", `${doc}.md`)), doc).toBe(true);
    }
  });

  test("home page has accessible structure, agent metadata and self-contained assets", () => {
    const html = read("index.html");
    expect(html).toContain("<html lang=\"en\">");
    expect(html).toContain('<meta name="description"');
    expect(html).toContain('<link rel="canonical" href="https://vesselops.dev/"');
    expect(html).toContain('<link rel="alternate" type="text/markdown" href="/index.md"');
    expect(html).toContain('<link rel="alternate" type="text/plain" href="/llms.txt"');
    expect(html).toContain('class="skip-link" href="#main"');
    expect(html).toContain('<main id="main">');
    expect(html).toContain('id="plan-form"');
    expect(html).toContain('id="wasm-chip"');
    expect(html).toMatch(/src="\/assets\/app\.js\?v=[0-9a-f]{10}" defer/);
    expect(html).toMatch(/src="\/assets\/harbor\.js\?v=[0-9a-f]{10}" defer/);
    expect(html).toMatch(/href="\/assets\/site\.css\?v=[0-9a-f]{10}"/);
    // The CSP blocks inline style attributes.
    expect(html).not.toMatch(/\sstyle="/);
    expect(html).toContain('href="/llms.txt"');
    expect(html).toContain('href="/agents.md"');
    expect(html).toContain('href="/.well-known/vessel.json"');
    expect(html).toContain('href="/agent-brief.txt"');
    expect(html).toContain("BLOOD → WASM");
    expect(html).not.toContain("http://");
    expect(html).not.toMatch(/<script(?![^>]*src=)[^>]*>/);
    expect(html).not.toContain("undefined");
    expect(html).not.toContain("[object Object]");
  });

  test("every generated HTML page has one h1, one main, a title and valid internal links", () => {
    const htmlFiles = walk(DIST).filter((file) => file.endsWith(".html"));
    expect(htmlFiles.length).toBeGreaterThanOrEqual(13);
    for (const file of htmlFiles) {
      const rel = relative(DIST, file).replaceAll("\\", "/");
      const html = readFileSync(file, "utf8");
      expect((html.match(/<h1[\s>]/g) || []).length, `${rel} h1 count`).toBe(1);
      expect((html.match(/<main[\s>]/g) || []).length, `${rel} main count`).toBe(1);
      expect(html, rel).toContain("<title>");
      const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
      for (const rawHref of links) {
        const href = rawHref.replaceAll("&amp;", "&");
        if (!href || href.startsWith("#") || /^(https?:|mailto:|tel:|data:)/i.test(href)) continue;
        const clean = href.split("#")[0].split("?")[0];
        if (!clean) continue;
        let target = clean.startsWith("/") ? join(DIST, clean.slice(1)) : resolve(dirname(file), clean);
        if (clean.endsWith("/")) target = join(target, "index.html");
        if (!existsSync(target) || !statSync(target).isFile()) {
          if (!clean.includes(".") && existsSync(`${target}.html`)) continue;
          throw new Error(`broken internal link in ${rel}: ${href}`);
        }
      }
      const assetUrls = [...html.matchAll(/(?:src|href)="(\/(?:assets|fonts|wasm)\/[^"]+)"/g)].map((m) => m[1]);
      for (const asset of assetUrls) expect(existsSync(join(DIST, asset.slice(1).split("?")[0])), asset).toBe(true);
    }
  });

  test("the footprint section repeats the measured numbers and says where they come from", () => {
    const html = read("index.html"), docs = readFileSync(join(DIST, "docs", "comparison.md"), "utf8");
    const values = [...html.matchAll(/data-mb="([\d.]+)"/g)].map((m) => m[1]);
    expect(values.length).toBe(4);
    for (const mb of values) expect(docs).toMatch(new RegExp(`\\b${mb.replace(".", "\\.")} MB`));
    expect(html).toContain("Not measured on the same machine");
    // The no-script drawing is to scale too.
    for (const mb of values) expect(html).toContain(`height="${mb}"/></svg>`);
  });

  test("the speed section repeats the proxy measurements and says they are an estimate", () => {
    const html = read("index.html"), docs = readFileSync(join(DIST, "docs", "deployment.md"), "utf8");
    const values = [...html.matchAll(/data-rps="(\d+)"/g)].map((m) => Number(m[1]));
    expect(values.length).toBe(2);
    expect(docs).toContain(`| Requests per second | about ${values[0].toLocaleString("en-US")} | about ${values[1].toLocaleString("en-US")} |`);
    expect(html).toContain("An estimate from one laptop");
    // The no-script drawing is to scale too.
    expect(html).toContain(`width="${((values[1] / values[0]) * 100).toFixed(1)}" height="10"/></svg><i`);
  });

  test("only pages with an exhibit load the exhibits, and each plate has a still image behind it", () => {
    for (const id of DOC_IDS) {
      const page = read(id === "index" ? "docs/index.html" : `docs/${id}.html`);
      expect(page.includes("harbor.js"), id).toBe(page.includes("data-exhibit="));
    }
    expect(read("docs/cli.html")).not.toContain("harbor.js");
    const html = read("index.html");
    expect((html.match(/data-exhibit="/g) || []).length).toBe(5);
    expect((html.match(/class="plate-still"/g) || []).length).toBe(3);
  });

  test("the trust section explains every step from caller to actuator", () => {
    const html = read("index.html");
    const trust = html.slice(html.indexOf('id="trust"'), html.indexOf('id="proof"'));
    expect(trust).toContain('class="rail"');
    for (const step of ["forced command", "vessel rpc opens no database", "Peer uid becomes a principal", "vessel daemon on your host"]) expect(trust, step).toContain(step);
  });

  test("every element id the console script needs is on the page", () => {
    const html = read("index.html");
    const script = readFileSync(join(SITE, "src", "app.js"), "utf8");
    const block = script.slice(script.indexOf("  const el = {"), script.indexOf("  const STATE_LABELS"));
    const ids = [...block.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(15);
    for (const id of ids) expect(html, id).toContain(`id="${id}"`);
  });

  test("CSS references only local existing assets and uses every token", () => {
    const css = read("assets/site.css");
    for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      const url = m[1];
      if (url.startsWith("/")) expect(existsSync(join(DIST, url.slice(1))), url).toBe(true);
    }
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain(":focus-visible");
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/border-radius:\s*(999|100)px/);
    expect(css).not.toMatch(/\bInter\b|\bRoboto\b|Space Grotesk|Plus Jakarta/);
    const tokens = [...css.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]);
    for (const token of new Set(tokens)) {
      expect(css.includes(`var(${token})`) || token === "--font-face", `unused token ${token}`).toBe(true);
    }
  });
});

describe("documentation pages", () => {
  test("docs render markdown to HTML with headings, tables and code blocks", () => {
    const cli = read("docs/cli.html");
    expect(cli).toContain("<h1>CLI reference</h1>");
    expect(cli).toContain('id="conventions"');
    expect(cli).toContain('class="md-body"');
    expect(cli).toContain("<table>");
    expect(cli).toContain("<pre><code");
    expect(cli).toContain('href="daemon-rpc.html"');
    expect(cli).toContain('href="/docs/cli.md"');
    expect(cli).toContain("vessel &lt;command&gt;");
    expect(cli).toContain("Copy markdown");
    expect(cli).toContain("On this page");
    expect(cli).toContain("class=\"docs-nav\"");
    expect((cli.match(/id="doc-body"/g) || []).length).toBe(1);
    const bodySection = cli.split('<div class="md-body" id="doc-body">')[1].split('<nav class="doc-pager"')[0];
    expect(bodySection).not.toContain("href=\"daemon-rpc.md");
    expect(bodySection).not.toContain("is one native binary");
  });

  test("docs index and CLI summaries are not duplicated in the body", () => {
    const index = read("docs/index.html");
    expect(index).toContain("<h1>Vessel documentation</h1>");
    expect(index).toContain('<p class="doc-summary">This directory is the documentation set');
    const indexBody = index.split('<div class="md-body" id="doc-body">')[1].split('<nav class="doc-pager"')[0];
    expect((indexBody.match(/This directory is the documentation set/g) || []).length).toBe(0);
    expect(index).toContain("architecture.html");
    expect(index).toContain("deployment.html");
    expect(index).not.toContain("coming ba…");
  });

  test("link rewriting leaves external URLs ending in .md untouched", () => {
    const out = rewriteHtmlLinks('<a href="https://github.com/boracomet/gocker/blob/main/docs/BENCHMARK.md">bench</a><a href="ui.md#top">ui</a>', new Set(["ui"]));
    expect(out).toContain('href="https://github.com/boracomet/gocker/blob/main/docs/BENCHMARK.md"');
    expect(out).toContain('href="ui.html#top"');
  });

  test("raw markdown mirrors match repository sources", () => {
    for (const doc of ["index", "architecture", "manifest", "cli", "daemon-rpc", "deployment", "troubleshooting", "escape", "development"]) {
      const raw = readFileSync(join(DIST, "docs", `${doc}.md`), "utf8");
      const source = readFileSync(join(ROOT, "docs", `${doc}.md`), "utf8");
      expect(raw).toBe(source);
    }
    for (const extra of ["mcp", "ui", "comparison"]) {
      if (existsSync(join(ROOT, "docs", `${extra}.md`))) {
        expect(existsSync(join(DIST, "docs", `${extra}.html`)), `${extra} html`).toBe(true);
        expect(readFileSync(join(DIST, "docs", `${extra}.md`), "utf8")).toBe(readFileSync(join(ROOT, "docs", `${extra}.md`), "utf8"));
      }
    }
    if (existsSync(join(ROOT, "docs", "ui.md")) && existsSync(join(ROOT, "docs", "img", "ui-overview.png"))) {
      const image = readFileSync(join(DIST, "docs", "img", "ui-overview.png"));
      const source = readFileSync(join(ROOT, "docs", "img", "ui-overview.png"));
      expect(image.equals(source)).toBe(true);
    }
    expect(read("README.md")).toBe(readFileSync(join(ROOT, "README.md"), "utf8"));
    expect(read("Vessel-Architecture.md")).toBe(readFileSync(join(ROOT, "Vessel-Architecture.md"), "utf8"));
    expect(read("Vessel-Design-Review.md")).toBe(readFileSync(join(ROOT, "Vessel-Design-Review.md"), "utf8"));
  });
});

describe("agent-first surfaces", () => {
  test("llms.txt follows the llmstxt shape and points at real pages", () => {
    const llms = read("llms.txt");
    expect(llms.startsWith("# Vessel\n\n> ")).toBe(true);
    expect(llms).toContain("## Start here");
    expect(llms).toContain("## Documentation");
    expect(llms).toContain("https://vesselops.dev/agents.md");
    expect(llms).toContain("https://vesselops.dev/llms-full.txt");
    expect(llms).toContain("https://vesselops.dev/docs/architecture.md");
    expect(llms).toContain("https://vesselops.dev/docs/deployment.md");
    expect(llms).toContain("https://github.com/dvaJi/vessel");
    expect(llms).not.toContain("vesselops.dev//");
    expect(llms).not.toContain("undefined");
    for (const m of llms.matchAll(/\((https:\/\/vesselops\.dev[^)]+)\)/g)) {
      const path = m[1].replace("https://vesselops.dev", "").split("#")[0];
      expect(existsSync(join(DIST, path.slice(1))), m[1]).toBe(true);
    }
  });

  test("llms-full.txt concatenates every doc", () => {
    const full = read("llms-full.txt");
    expect(full.length).toBeGreaterThan(150_000);
    for (const doc of DOC_IDS) {
      const source = doc === "vessel-architecture" ? "Vessel-Architecture.md" : doc === "vessel-design-review" ? "Vessel-Design-Review.md" : `docs/${doc}.md`;
      expect(full, doc).toContain(`source: ${source}`);
    }
    expect(full).toContain("Vessel full documentation");
    expect(full).toContain("Agent rules and endpoints");
    expect(full).not.toContain("undefined");
  });

  test("agents.md covers roles, workflow, rules and honest boundaries", () => {
    const agents = read("agents.md");
    for (const needle of [
      "observer",
      "deployment_agent",
      "production_ci",
      "edge_operator",
      "administrator",
      "vessel plan --file",
      "vessel apply --plan",
      "vessel rollback",
      "audit.list",
      "peer uid",
      "64 KiB",
      "10 second",
      "@sha256:",
      "Zero Trust",
      "macOS",
      "https://vesselops.dev/llms-full.txt",
      "https://vesselops.dev/.well-known/vessel.json",
    ]) {
      expect(agents, needle).toContain(needle);
    }
    expect(agents).not.toContain("vesselops.dev//");
  });

  test("quick brief, index.md, well-known JSON, robots and sitemap are coherent", () => {
    const brief = read("agent-brief.txt");
    expect(brief).toContain("VESSEL QUICK BRIEF");
    expect(brief).toContain("curl -fsSL https://vesselops.dev/install.sh | sh");
    expect(brief).toContain("vessel rpc --socket");
    expect(brief).toContain("production_ci");

    const indexMd = read("index.md");
    expect(indexMd.startsWith("# Vessel\n")).toBe(true);
    expect(indexMd).toContain("## Quick facts");
    expect(indexMd).toContain("https://vesselops.dev/agents.md");
    expect(indexMd).toContain("https://github.com/dvaJi/vessel");

    const facts = JSON.parse(read(".well-known/vessel.json"));
    expect(facts.schema).toBe("vessel.well-known/v1");
    expect(facts.name).toBe("Vessel");
    expect(facts.version).toBe("v0.3.0");
    expect(facts.license).toBe("MIT");
    expect(facts.agent.llmsTxt).toBe("https://vesselops.dev/llms.txt");
    expect(facts.agent.brief).toBe("https://vesselops.dev/agents.md");
    expect(facts.docs.length).toBeGreaterThanOrEqual(DOC_IDS.length);
    for (const doc of facts.docs) {
      expect(existsSync(join(DIST, doc.html.replace("https://vesselops.dev", "").slice(1))), doc.html).toBe(true);
      expect(existsSync(join(DIST, doc.markdown.replace("https://vesselops.dev", "").slice(1))), doc.markdown).toBe(true);
    }

    const robots = read("robots.txt");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
    expect(robots).toContain("Sitemap: https://vesselops.dev/sitemap.xml");
    expect(robots).toContain("https://vesselops.dev/llms.txt");

    const sitemap = read("sitemap.xml");
    expect(sitemap).toContain("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">");
    for (const path of ["/", "/docs/", "/docs/architecture.html", "/agents.md", "/llms.txt", "/llms-full.txt", "/agent-brief.txt", "/.well-known/vessel.json", "/install.sh", "/docs/cli.md"]) {
      expect(sitemap, path).toContain(`<loc>https://vesselops.dev${path}</loc>`);
    }
    const locs = [...sitemap.matchAll(/<loc>https:\/\/vesselops\.dev([^<]*)<\/loc>/g)].map((m) => m[1]);
    for (const loc of locs) {
      expect(existsSync(join(DIST, loc.slice(1))), loc).toBe(true);
    }
  });
});

describe("public assets and deployment config", () => {
  test("installer is POSIX-safe, arch-aware and checksum-verified", () => {
    const sh = read("install.sh");
    expect(sh.startsWith("#!/bin/sh\n")).toBe(true);
    expect(sh).not.toContain("\r\n");
    expect(sh).toContain("set -eu");
    expect(sh).toContain("SHA256SUMS.txt");
    expect(sh).toContain("x86_64|amd64");
    expect(sh).toContain("aarch64|arm64");
    expect(sh).toContain("checksum mismatch");
    expect(sh).toContain("INSTALL_DIR");
    expect(sh).toContain("curl -fsSL");
    expect(sh).not.toContain("eval ");
  });

  test("_headers and _redirects carry the agent and security contracts", () => {
    const headers = read("_headers");
    expect(headers).toContain("Content-Security-Policy:");
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("X-Vessel-Site: worker");
    expect(headers).toContain("Content-Type: text/plain; charset=utf-8");
    expect(headers).toContain("Content-Type: text/markdown; charset=utf-8");
    const redirects = read("_redirects");
    expect(redirects).toContain("/agents /agents.md 302");
    expect(redirects).toContain("/llms /llms.txt 302");
    expect(redirects).toContain("/install /install.sh 302");
    expect(redirects).toContain("/docs /docs/ 301");
    expect(redirects).toContain("/ /index.html 200");
    expect(redirects).toContain("/docs/ /docs/index.html 200");
  });

  test("fonts, wasm, og image and blood source have valid signatures", () => {
    for (const font of readdirSync(join(DIST, "fonts"))) {
      const bytes = readFileSync(join(DIST, "fonts", font));
      expect(bytes.subarray(0, 4).toString("latin1")).toBe("wOF2");
      expect(bytes.length).toBeGreaterThan(10_000);
    }
    const wasm = readFileSync(join(DIST, "wasm", "vessel-sim.wasm"));
    expect(wasm.subarray(0, 4).toString("latin1")).toBe("\u0000asm");
    expect(wasm.length).toBeLessThan(10_000);
    const og = readFileSync(join(DIST, "og.png"));
    expect(og.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(og.length).toBeGreaterThan(20_000);

    const blood = read("blood/sim.blood.txt");
    expect(blood).toContain("@export(\"vessel_sim_hash\")");
    expect(blood).toContain("@export(\"vessel_sim_step\")");
    expect(blood).toContain("namespace vessel.site.sim");
  });
});

describe("diagrams", () => {
  const sources = ["docs/architecture.md", "docs/daemon-rpc.md", "Vessel-Architecture.md", "Vessel-Design-Review.md"];
  const charts = sources.flatMap((file) => [...readFileSync(join(ROOT, file), "utf8").matchAll(/```mermaid\r?\n([\s\S]*?)```/g)].map((m, i) => ({ name: `${file} #${i + 1}`, source: m[1] })));

  test("every Mermaid block in the docs is drawn, none is left as source", () => {
    let blocks = 0, figures = 0;
    for (const page of walk(join(DIST, "docs")).filter((f) => f.endsWith(".html"))) {
      const html = readFileSync(page, "utf8");
      expect(html).not.toContain("language-mermaid");
      expect(html).not.toMatch(/ style="|<style/);
      figures += (html.match(/<figure class="chart"/g) ?? []).length;
    }
    for (const page of walk(join(DIST)).filter((f) => f.endsWith(".md") && !f.endsWith("llms-full.txt"))) blocks += (readFileSync(page, "utf8").match(/^```mermaid/gm) ?? []).length;
    expect(charts.length).toBeGreaterThanOrEqual(9);
    expect(figures).toBe(blocks);
    expect(figures).toBe(charts.length);
  });

  test("the reader keeps every box and arrow", () => {
    const sizes = charts.map((c) => { const g = parseChart(c.source); return [g.nodes.size, g.edges.length, g.groups.length]; });
    expect(sizes).toEqual([[10, 9, 2], [14, 13, 3], [9, 8, 0], [16, 17, 0], [6, 6, 0], [13, 12, 0], [12, 12, 0], [10, 9, 0], [23, 21, 4]]);
    const g = parseChart('flowchart LR\n A["a | b"] --> B[(x (y))] -->|"p, q"| C{ok?}\n C -. "see" .-> A');
    expect([...g.nodes.values()].map((n) => [n.text, n.shape])).toEqual([["a | b", "box"], ["x (y)", "store"], ["ok?", "choice"]]);
    expect(g.edges.map((e) => [e.from, e.to, e.label, e.dotted])).toEqual([["A", "B", "", false], ["B", "C", "p, q", false], ["C", "A", "see", true]]);
    expect(() => parseChart("flowchart TD\n A ==> B")).toThrow();
    expect(() => parseChart("sequenceDiagram\n A->>B: hi")).toThrow();
  });

  test("boxes fit their text and the column, and never overlap", () => {
    for (const { name, source } of charts) {
      const l = layoutChart(parseChart(source));
      const all = [...l.boxes, ...l.labels];
      const words = (s: string) => s.replace(/\s+/g, "");
      for (const b of l.boxes) expect(words(b.lines.join("")), name).toBe(words(parseChart(source).nodes.get(b.id)!.text));
      for (const b of all) {
        expect(Math.max(...b.lines.map((t) => t.length)) * ADVANCE, `${name}: ${b.id}`).toBeLessThanOrEqual(b.w);
        expect(b.x, `${name}: ${b.id}`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, `${name}: ${b.id}`).toBeLessThanOrEqual(l.width);
        expect(b.y + b.h).toBeLessThanOrEqual(l.height);
      }
      const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(apart(a, b), `${name}: ${a.id} over ${b.id}`).toBe(true)));
    }
  });

  test("lines end on their own boxes and cross no other box", () => {
    for (const { name, source } of charts) {
      const l = layoutChart(parseChart(source));
      const box = new Map(l.boxes.map((b) => [b.id, b]));
      const near = (b: Box, [x, y]: [number, number]) => x >= b.x && x <= b.x + b.w && Math.min(Math.abs(y - b.y), Math.abs(y - b.y - b.h)) <= 1.5;
      for (const { edge, points } of l.wires) {
        const what = `${name}: ${edge.from} to ${edge.to}`;
        expect(near(box.get(edge.from)!, points[0]), what).toBe(true);
        expect(near(box.get(edge.to)!, points.at(-1)!), what).toBe(true);
        for (const b of l.boxes) points.slice(1).forEach((q, i) => {
          for (let t = 0.02; t < 1; t += 0.02) {
            const x = points[i][0] + (q[0] - points[i][0]) * t, y = points[i][1] + (q[1] - points[i][1]) * t;
            if (x > b.x + 1 && x < b.x + b.w - 1 && y > b.y + 1.5 && y < b.y + b.h - 1.5) throw new Error(`${what} crosses ${b.id}`);
          }
        });
      }
    }
  });

  test("long words break after punctuation", () => {
    expect(wrap("/var/lib/vessel/state/releases", 16)).toEqual(["/var/lib/vessel/", "state/releases"]);
    expect(wrap("one\ntwo three", 20)).toEqual(["one", "two three"]);
  });
});

describe("comparison page", () => {
  test("marks never overstate a cell", () => {
    expect(["yes", "yes (automatic for GitHub)", "yes, while the image is still there", "no", "no, images only", "not checked", "read-only, optional", "full panel", "one daemon per host"].map(markOf)).toEqual(["yes", "yes", "partly", "no", "no", "unknown", "partly", "yes", null]);
  });

  test("the feature table keeps every word and the plot counts the documented numbers", () => {
    const html = read("docs/comparison.html"), source = readFileSync(join(ROOT, "docs/comparison.md"), "utf8");
    const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    const section = source.slice(source.indexOf("## What each one does"), source.indexOf('"Not checked" means'));
    const wanted = section.split("\n").filter((l) => /^\| [^-|]/.test(l)).map((l) => l.slice(1, -1).split("|").map((c) => c.trim().replace(/`/g, "")));
    const table = html.slice(html.indexOf('<table class="versus-table">'), html.indexOf("</table>"));
    const got = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].slice(1).map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => plain(c[1])));
    expect(got).toEqual(wanted);
    expect([...html.matchAll(/data-dots="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([7.5, 45, 354, 649].map(dotsFor));
    expect(html).toContain("Different machines and scripts");
  });

  test("the index draws its reading paths and the role table has its gates", () => {
    expect((read("docs/index.html").match(/class="route"/g) ?? []).length).toBe(5);
    expect(read("docs/daemon-rpc.html")).toContain('data-exhibit="gates"');
  });
});
