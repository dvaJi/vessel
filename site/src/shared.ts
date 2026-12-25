// vessel.site.shared - shared head, header, mark and footer markup for vesselops.dev.

export const SITE_URL = "https://vesselops.dev";
export const REPO_URL = "https://github.com/dvaJi/vessel";
export const RELEASE_TAG = "v0.0.1";
export const RELEASE_URL = `${REPO_URL}/releases/tag/${RELEASE_TAG}`;
export const GHCR_IMAGE = "ghcr.io/dvaji/vessel";
export const BLOOD_VERSION = "0.0.22";
export const LICENSE = "MIT";
export const COPYRIGHT = "Francisco Pizarro";

export function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-z]+;/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function markSvg(className = "", size = 32): string {
  return `<svg class="mark ${className}" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="Vessel mark">
  <rect width="64" height="64" rx="7" fill="var(--ink)"/>
  <path d="M13 45h38M17 37 32 17l15 20M32 17v31" fill="none" stroke="var(--cream)" stroke-width="3.2" stroke-linecap="square"/>
  <circle cx="32" cy="37" r="3.2" fill="var(--signal)"/>
</svg>`;
}

export const ARROW_SVG = `<svg class="arrow-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>`;

export const UP_RIGHT_SVG = `<svg class="arrow-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M6 4h6v6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>`;

export interface HeadOptions {
  title: string;
  description: string;
  path: string;
  markdownPath?: string;
  pageType?: string;
}

export function head(options: HeadOptions): string {
  const canonical = `${SITE_URL}${options.path}`;
  const alternate = options.markdownPath
    ? `\n  <link rel="alternate" type="text/markdown" href="${esc(options.markdownPath)}" />`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(options.title)}</title>
  <meta name="description" content="${esc(options.description)}" />
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" content="#0c211e" />
  <link rel="canonical" href="${esc(canonical)}" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="preload" as="font" type="font/woff2" href="/fonts/newsreader-normal-latin.woff2" crossorigin />
  <link rel="preload" as="font" type="font/woff2" href="/fonts/familjen-grotesk-latin.woff2" crossorigin />
  <link rel="stylesheet" href="/assets/site.css" />
  <meta property="og:type" content="${esc(options.pageType ?? "website")}" />
  <meta property="og:site_name" content="Vessel" />
  <meta property="og:title" content="${esc(options.title)}" />
  <meta property="og:description" content="${esc(options.description)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta property="og:image" content="${SITE_URL}/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(options.title)}" />
  <meta name="twitter:description" content="${esc(options.description)}" />
  <meta name="twitter:image" content="${SITE_URL}/og.png" />${alternate}
  <link rel="alternate" type="text/plain" href="/llms.txt" title="LLM agent map" />
  <link rel="author" href="/agents.md" />
</head>`;
}

const NAV_ITEMS: Array<{ href: string; label: string; key?: string }> = [
  { href: "/#how", label: "How it moves" },
  { href: "/#trust", label: "Trust boundary" },
  { href: "/#proof", label: "Proof" },
  { href: "/docs/", label: "Docs", key: "docs" },
  { href: "/agents.md", label: "Agents", key: "agents" },
];

export function header(current: "home" | "docs" | "agents" = "home"): string {
  const desktop = NAV_ITEMS.map(
    (item) =>
      `<a href="${item.href}"${item.key === current ? ' aria-current="page"' : ""}>${item.label}</a>`,
  ).join("");
  const mobile = NAV_ITEMS.map(
    (item) =>
      `<a href="${item.href}"${item.key === current ? ' aria-current="page"' : ""}>${item.label}</a>`,
  ).join("");
  return `<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header" data-current="${current}">
  <div class="shell header-row">
    <a class="brand" href="/" aria-label="Vessel home">
      ${markSvg("brand-mark", 34)}
      <span class="brand-text"><span class="brand-name">Vessel</span><span class="brand-sub">self-hosted deploy control</span></span>
    </a>
    <nav class="site-nav" aria-label="Primary">${desktop}</nav>
    <div class="header-actions">
      <a class="header-install" href="/#install">Install ${ARROW_SVG}</a>
      <details class="mobile-nav">
        <summary aria-label="Open navigation">Menu</summary>
        <nav aria-label="Mobile">${mobile}<a class="mobile-install" href="/#install">Install Vessel</a><a href="/llms.txt">llms.txt</a></nav>
      </details>
    </div>
  </div>
</header>`;
}

export function footer(): string {
  return `<footer class="site-footer">
  <div class="shell footer-top">
    <div class="footer-brand">
      <a class="brand brand-footer" href="/" aria-label="Vessel home">
        ${markSvg("brand-mark", 38)}
        <span class="brand-text"><span class="brand-name">Vessel</span><span class="brand-sub">self-hosted deploy control</span></span>
      </a>
      <p class="footer-line">Deploy from intent.<br/>Keep the receipts.</p>
      <p class="footer-small">A single binary in Blood. Your servers, your database, your tokens.</p>
    </div>
    <div class="footer-col">
      <h2>Product</h2>
      <a href="/#how">How it moves</a>
      <a href="/#trust">Trust boundary</a>
      <a href="/#proof">Proof</a>
      <a href="/#install">Install</a>
    </div>
    <div class="footer-col">
      <h2>Docs</h2>
      <a href="/docs/">Documentation index</a>
      <a href="/docs/cli.html">CLI reference</a>
      <a href="/docs/manifest.html">Manifests and Compose</a>
      <a href="/docs/architecture.html">Architecture</a>
      <a href="/docs/deployment.html">Deployment</a>
    </div>
    <div class="footer-col">
      <h2>Agents</h2>
      <a href="/llms.txt">llms.txt</a>
      <a href="/llms-full.txt">llms-full.txt</a>
      <a href="/agents.md">agents.md</a>
      <a href="/.well-known/vessel.json">.well-known/vessel.json</a>
      <a href="/docs/index.md">Raw markdown docs</a>
    </div>
    <div class="footer-col">
      <h2>Source</h2>
      <a href="${REPO_URL}">GitHub repository</a>
      <a href="${RELEASE_URL}">Release ${RELEASE_TAG}</a>
      <a href="https://${GHCR_IMAGE}:${RELEASE_TAG}">Container image</a>
      <a href="${REPO_URL}/blob/master/LICENSE">${LICENSE} license</a>
    </div>
  </div>
  <div class="shell footer-bottom">
    <p>${LICENSE} © 2026 ${COPYRIGHT}</p>
    <p class="footer-stamp">Built with Blood ${BLOOD_VERSION} · no trackers · no external media</p>
  </div>
</footer>`;
}

export function pageShell(opts: HeadOptions & { current?: "home" | "docs" | "agents"; bodyClass?: string; content: string; scripts?: string }): string {
  return `${head(opts)}
<body class="${esc(opts.bodyClass ?? "page")}" data-page="${esc(opts.path)}">
${header(opts.current ?? "home")}
${opts.content}
${footer()}
${opts.scripts ?? '<script src="/assets/app.js" defer></script>'}
</body>
</html>
`;
}
