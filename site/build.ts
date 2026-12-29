// vessel.site.build - static site generator for vesselops.dev. Run with `bun run build.ts`.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { extractDocMeta, renderDocsPage, renderMarkdownDoc, type DocEntry } from "./src/docs";
import { renderAgentBrief, renderAgentsMd, renderIndexMd, renderLlmsFull, renderLlmsTxt, renderRobots, renderSitemap, renderWellKnown } from "./src/agents";
import { renderHome } from "./src/home";
import { SITE_URL, pageShell, stamp } from "./src/shared";

const SITE = import.meta.dir;
const ROOT = resolve(SITE, "..");
const DIST = join(SITE, "dist");

interface DocDef {
  id: string;
  source: string;
  nav: string;
  group: string;
  rawPath: string;
  optional?: boolean;
}

const DOC_DEFS: DocDef[] = [
  { id: "index", source: "docs/index.md", nav: "Documentation index", group: "Start", rawPath: "/docs/index.md" },
  { id: "architecture", source: "docs/architecture.md", nav: "Architecture", group: "Concepts", rawPath: "/docs/architecture.md" },
  { id: "manifest", source: "docs/manifest.md", nav: "Manifests and Compose", group: "Concepts", rawPath: "/docs/manifest.md" },
  { id: "apps", source: "docs/apps.md", nav: "Ready-made apps", group: "Start", rawPath: "/docs/apps.md" },
  { id: "databases", source: "docs/databases.md", nav: "Databases and backups", group: "Start", rawPath: "/docs/databases.md" },
  { id: "builds", source: "docs/builds.md", nav: "Builds from GitHub", group: "Start", rawPath: "/docs/builds.md" },
  { id: "domains", source: "docs/domains.md", nav: "Domains with Cloudflare", group: "Start", rawPath: "/docs/domains.md" },
  { id: "monitoring", source: "docs/monitoring.md", nav: "Use and alerts", group: "Start", rawPath: "/docs/monitoring.md" },
  { id: "remote", source: "docs/remote.md", nav: "From your computer", group: "Start", rawPath: "/docs/remote.md" },
  { id: "tasks", source: "docs/tasks.md", nav: "Tasks, logs, terminals", group: "Start", rawPath: "/docs/tasks.md" },
  { id: "compose", source: "docs/compose.md", nav: "Compose files", group: "Start", rawPath: "/docs/compose.md" },
  { id: "previews", source: "docs/previews.md", nav: "Previews of pull requests", group: "Start", rawPath: "/docs/previews.md" },
  { id: "cli", source: "docs/cli.md", nav: "CLI reference", group: "Reference", rawPath: "/docs/cli.md" },
  { id: "daemon-rpc", source: "docs/daemon-rpc.md", nav: "Daemon and RPC", group: "Reference", rawPath: "/docs/daemon-rpc.md" },
  { id: "panel", source: "docs/panel.md", nav: "Panel", group: "Start", rawPath: "/docs/panel.md" },
  { id: "mcp", source: "docs/mcp.md", nav: "MCP server", group: "Reference", rawPath: "/docs/mcp.md" },
  { id: "ui", source: "docs/ui.md", nav: "Read-only web page", group: "Reference", rawPath: "/docs/ui.md", optional: true },
  { id: "deployment", source: "docs/deployment.md", nav: "Deployment and releases", group: "Operations", rawPath: "/docs/deployment.md" },
  { id: "troubleshooting", source: "docs/troubleshooting.md", nav: "Troubleshooting", group: "Operations", rawPath: "/docs/troubleshooting.md" },
  { id: "escape", source: "docs/escape.md", nav: "Manual escape path", group: "Operations", rawPath: "/docs/escape.md" },
  { id: "development", source: "docs/development.md", nav: "Development guide", group: "Operations", rawPath: "/docs/development.md" },
  { id: "vessel-architecture", source: "Vessel-Architecture.md", nav: "Architecture brief", group: "Background", rawPath: "/Vessel-Architecture.md" },
  { id: "vessel-design-review", source: "Vessel-Design-Review.md", nav: "Design review", group: "Background", rawPath: "/Vessel-Design-Review.md" },
  { id: "comparison", source: "docs/comparison.md", nav: "Comparison", group: "Background", rawPath: "/docs/comparison.md", optional: true },
];

function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true });
}

function write(rel: string, content: string | Uint8Array): void {
  const path = join(DIST, rel);
  ensureDir(dirname(path));
  writeFileSync(path, content);
}

function copy(from: string, toRel: string): void {
  const to = join(DIST, toRel);
  ensureDir(dirname(to));
  copyFileSync(from, to);
}

function copyDir(from: string, toRel: string): void {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory()) copyDir(join(from, entry.name), `${toRel}/${entry.name}`);
    else copy(join(from, entry.name), `${toRel}/${entry.name}`);
  }
}

function loadDocs(): DocEntry[] {
  const loaded: DocEntry[] = [];
  for (const def of DOC_DEFS) {
    const file = join(ROOT, def.source);
    if (!existsSync(file)) {
      if (def.optional) continue;
      throw new Error(`Missing doc source: ${def.source}`);
    }
    const markdown = readFileSync(file, "utf8");
    const meta = extractDocMeta(markdown, def.nav);
    loaded.push({
      id: def.id,
      sourceFile: def.source,
      nav: def.nav,
      group: def.group,
      title: meta.title,
      description: meta.description,
      markdown,
      rawPath: def.rawPath,
      htmlPath: def.id === "index" ? "/docs/" : `/docs/${def.id}.html`,
    });
  }
  return loaded;
}

function renderNotFound(): string {
  const content = `<main id="main" class="not-found shell">
  <p class="stamp-line">${stamp("404")}</p>
  <h1>No berth at this address</h1>
  <p>This page does not exist. The <a href="/docs/">documentation</a>, the <a href="/llms.txt">agent map</a> and the <a href="/">home page</a> are where you left them.</p>
</main>`;
  return pageShell({
    title: "404 · Vessel",
    description: "Page not found on vesselops.dev.",
    path: "/404.html",
    current: "home",
    bodyClass: "page-not-found",
    content,
  });
}

function build(): void {
  rmSync(DIST, { recursive: true, force: true });
  ensureDir(DIST);
  ensureDir(join(DIST, "assets"));
  ensureDir(join(DIST, "docs"));
  ensureDir(join(DIST, "fonts"));
  ensureDir(join(DIST, "wasm"));
  ensureDir(join(DIST, "blood"));
  ensureDir(join(DIST, ".well-known"));

  // Static assets.
  for (const name of readdirSync(join(SITE, "public", "fonts"))) {
    copy(join(SITE, "public", "fonts", name), `fonts/${name}`);
  }
  copy(join(SITE, "public", "favicon.svg"), "favicon.svg");
  copy(join(SITE, "public", "wasm", "vessel-sim.wasm"), "wasm/vessel-sim.wasm");
  copy(join(SITE, "src", "styles.css"), "assets/site.css");
  copy(join(SITE, "src", "app.js"), "assets/app.js");
  copy(join(SITE, "src", "harbor.js"), "assets/harbor.js");
  copy(join(SITE, "src", "artery.js"), "assets/artery.js");
  copy(join(SITE, "public", "wasm", "harbor.wasm"), "wasm/harbor.wasm");
  copy(join(SITE, "public", "wasm", "artery.wasm"), "wasm/artery.wasm");
  copyDir(join(SITE, "public", "stills"), "stills");
  copyDir(join(SITE, "public", "licenses"), "licenses");
  if (existsSync(join(SITE, "public", "og.png"))) copy(join(SITE, "public", "og.png"), "og.png");
  if (existsSync(join(SITE, "public", "_headers"))) copy(join(SITE, "public", "_headers"), "_headers");
  if (existsSync(join(SITE, "public", "_redirects"))) copy(join(SITE, "public", "_redirects"), "_redirects");
  copy(join(SITE, "public", "install.sh"), "install.sh");
  copy(join(SITE, "wasm", "sim.blood"), "blood/sim.blood.txt");
  copy(join(SITE, "wasm", "package.blood"), "blood/package.blood.txt");
  copy(join(SITE, "harbor", "harbor.blood"), "blood/harbor.blood.txt");
  copy(join(SITE, "artery", "artery.blood"), "blood/artery.blood.txt");
  copy(join(ROOT, "policy.blood"), "blood/policy.blood.txt");

  const docs = loadDocs();
  const ids = new Set(docs.map((d) => d.id));

  // Optional docs image assets (for example docs/img/ui-overview.png).
  const docsImg = join(ROOT, "docs", "img");
  if (existsSync(docsImg)) copyDir(docsImg, "docs/img");

  // Raw markdown mirrors. Links between markdown files stay valid because layout mirrors the repo.
  for (const doc of docs) {
    const raw = readFileSync(join(ROOT, doc.sourceFile), "utf8");
    write(doc.rawPath.replace(/^\//, ""), raw);
  }
  write("README.md", readFileSync(join(ROOT, "README.md"), "utf8"));

  // Documentation HTML pages.
  for (const doc of docs) {
    const rendered = renderMarkdownDoc(doc, ids);
    const fileRel = doc.htmlPath === "/docs/" ? "docs/index.html" : doc.htmlPath.replace(/^\//, "");
    write(fileRel, renderDocsPage(docs, rendered));
  }

  // Landing page.
  write("index.html", renderHome());

  // Agent-readable surfaces.
  write("llms.txt", renderLlmsTxt(docs));
  write("llms-full.txt", renderLlmsFull(docs));
  write("agents.md", renderAgentsMd(docs));
  write("agent-brief.txt", renderAgentBrief());
  write("index.md", renderIndexMd());
  write(".well-known/vessel.json", renderWellKnown(docs));
  write("robots.txt", renderRobots());
  write("404.html", renderNotFound());

  // Sitemap.
  const sitemapUrls: Array<{ loc: string; priority?: string }> = [
    { loc: `${SITE_URL}/`, priority: "1.0" },
    { loc: `${SITE_URL}/docs/`, priority: "0.9" },
    ...docs.filter((d) => d.id !== "index").map((d) => ({ loc: `${SITE_URL}${d.htmlPath}`, priority: "0.8" })),
    { loc: `${SITE_URL}/agents.md`, priority: "0.9" },
    { loc: `${SITE_URL}/llms.txt`, priority: "0.8" },
    { loc: `${SITE_URL}/llms-full.txt`, priority: "0.6" },
    { loc: `${SITE_URL}/agent-brief.txt`, priority: "0.7" },
    { loc: `${SITE_URL}/index.md`, priority: "0.6" },
    { loc: `${SITE_URL}/.well-known/vessel.json`, priority: "0.6" },
    { loc: `${SITE_URL}/install.sh`, priority: "0.6" },
    ...docs.map((d) => ({ loc: `${SITE_URL}${d.rawPath}`, priority: "0.4" })),
  ];
  write("sitemap.xml", renderSitemap(sitemapUrls));

  const wasmSize = readFileSync(join(SITE, "public", "wasm", "vessel-sim.wasm")).length;
  const htmlCount = 1 + docs.length + 1;
  console.log(`built ${htmlCount} HTML pages, ${docs.length} docs, llms.txt + agents.md + .well-known`);
  console.log(`blood wasm: ${wasmSize} bytes; output: ${DIST}`);
}

build();
