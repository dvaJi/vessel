// vessel.site.shared - shared head, header, mark and footer markup for vesselops.dev.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

/** Source files of the versioned assets. Their URLs carry a content hash, so new HTML never meets an old cached file. */
const ASSETS = {
  "/assets/site.css": "styles.css",
  "/assets/app.js": "app.js",
  "/assets/harbor.js": "harbor.js",
  "/assets/artery.js": "artery.js",
  "/wasm/harbor.wasm": "../public/wasm/harbor.wasm",
  "/wasm/artery.wasm": "../public/wasm/artery.wasm",
} as const;

export function asset(path: keyof typeof ASSETS): string {
  const hash = createHash("sha256").update(readFileSync(join(import.meta.dir, ASSETS[path]))).digest("hex");
  return `${path}?v=${hash.slice(0, 10)}`;
}

/** The mark: a hull, its house and three containers, one solid shape in the current colour. */
export function markSvg(className = "", size = 32): string {
  return `<svg class="mark ${className}" width="${size}" height="${size}" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true"><path d="M4 38h56l-8 17H13zM8 16h10v19H8zM21 23h15v12H21zM39 23h15v12H39zM30 8h15v12H30z"/></svg>`;
}

/** The lockup: mark and wordmark in one ink. */
export function lockup(size: number): string {
  return `${markSvg("lockup-mark", size)}<span class="lockup-word">Vessel</span>`;
}

/** A rubber stamp: a claim set in black on crimson, with a worn edge (styles.css). */
export function stamp(text: string, href?: string): string {
  return href ? `<a class="stamp" href="${esc(href)}">${esc(text)}</a>` : `<span class="stamp">${esc(text)}</span>`;
}

/** Displacement filters that wear the edges of the lockup and the stamps. */
const INK_DEFS = `<svg class="ink-defs" width="0" height="0" aria-hidden="true" focusable="false"><filter id="ink" x="-6%" y="-6%" width="112%" height="112%"><feTurbulence type="fractalNoise" baseFrequency="0.025 0.0325" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.9" xChannelSelector="R" yChannelSelector="G"/></filter><filter id="stamp-ink" x="-12%" y="-25%" width="124%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.055 0.085" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3.4" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`;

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
  <meta name="color-scheme" content="dark" />
  <meta name="theme-color" content="#0a0a0a" />
  <link rel="canonical" href="${esc(canonical)}" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="preload" as="font" type="font/woff2" href="/fonts/openmono-kinky-400.woff2" crossorigin />
  <link rel="preload" as="font" type="font/woff2" href="/fonts/openmono-cond-500.woff2" crossorigin />
  <link rel="stylesheet" href="${asset("/assets/site.css")}" />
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
  { href: "/#deploy", label: "Deploy" },
  { href: "/#footprint", label: "Footprint" },
  { href: "/#how", label: "Moves" },
  { href: "/#trust", label: "Trust" },
  { href: "/#proof", label: "Receipts" },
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
    <a class="brand" href="/" aria-label="Vessel home">${lockup(22)}</a>
    <nav class="site-nav" aria-label="Primary">${desktop}<a href="${REPO_URL}">GitHub ${UP_RIGHT_SVG}</a></nav>
    <details class="mobile-nav">
      <summary>Menu</summary>
      <nav aria-label="Mobile">${mobile}<a href="/#install">Install</a><a href="${REPO_URL}">GitHub</a></nav>
    </details>
  </div>
</header>`;
}

export function footer(): string {
  return `<footer class="site-footer">
  <div class="shell footer-top">
    <div class="footer-brand">
      <a class="brand" href="/" aria-label="Vessel home">${lockup(30)}</a>
      <p>One binary, written in <a href="https://blood-lang.org">Blood</a>. Your servers, your database, your tokens.</p>
    </div>
    <div class="footer-col">
      <h2>Docs</h2>
      <a href="/docs/">All documentation</a>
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
      <a href="/.well-known/vessel.json">vessel.json</a>
    </div>
    <div class="footer-col">
      <h2>Source</h2>
      <a href="${REPO_URL}">GitHub</a>
      <a href="${RELEASE_URL}">Release ${RELEASE_TAG}</a>
      <a href="https://${GHCR_IMAGE}:${RELEASE_TAG}">Container image</a>
      <a href="${REPO_URL}/blob/master/LICENSE">${LICENSE} license</a>
      <a href="/licenses/README.txt">Fonts and credits</a>
    </div>
  </div>
  <div class="shell footer-bottom">
    <p>${LICENSE} © 2026 ${COPYRIGHT}</p>
    <p>Built with Blood ${BLOOD_VERSION}. No trackers, no external media.</p>
  </div>
</footer>`;
}

export function pageShell(opts: HeadOptions & { current?: "home" | "docs" | "agents"; bodyClass?: string; content: string; scripts?: string }): string {
  return `${head(opts)}
<body class="${esc(opts.bodyClass ?? "page")}" data-page="${esc(opts.path)}" data-harbor="${asset("/wasm/harbor.wasm")}" data-artery="${asset("/wasm/artery.wasm")}">
${INK_DEFS}
${header(opts.current ?? "home")}
${opts.content}
${footer()}
<script src="${asset("/assets/app.js")}" defer></script>${opts.scripts ?? ""}
</body>
</html>
`;
}
