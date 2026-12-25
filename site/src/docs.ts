// vessel.site.docs - documentation metadata extraction, markdown rendering, TOC and page layout.

import { compareTables } from "./comparison";
import { renderChart } from "./diagram";
import { gatesExhibit } from "./gates";
import { ARROW_SVG, UP_RIGHT_SVG, asset, esc, pageShell, slugify } from "./shared";

export interface DocEntry {
  id: string;
  sourceFile: string;
  nav: string;
  group: string;
  title: string;
  description: string;
  markdown: string;
  rawPath: string;
  htmlPath: string;
}

export interface RenderedDoc {
  entry: DocEntry;
  html: string;
  toc: Array<{ level: number; id: string; text: string }>;
}

const NAV_PREFIX = "> **Vessel docs:**";

export function stripNav(markdown: string): string {
  return markdown
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith(NAV_PREFIX))
    .join("\n")
    .replace(/^\s+/, "");
}

function plainText(markdown: string): string {
  const codes: string[] = [];
  let safe = markdown.replace(/`([^`]+)`/g, (_match, code: string) => {
    const token = `\u0000${codes.length}\u0000`;
    codes.push(code);
    return token;
  });
  safe = safe
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return safe.replace(/\u0000(\d+)\u0000/g, (_match, i: string) => codes[Number(i)]).replace(/\s+/g, " ").trim();
}

function truncateSummary(text: string): string {
  if (text.length <= 190) return text;
  const cut = text.slice(0, 186);
  const space = cut.lastIndexOf(" ");
  const base = space > 110 ? cut.slice(0, space) : cut;
  return base.replace(/[.,;:]+$/, "").trimEnd() + "…";
}

function dropDuplicateIntro(markdown: string, description: string): string {
  const lines = markdown.split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith("#")) continue;
    if (line.startsWith("```") || line.startsWith("|") || line.startsWith(">") || line.startsWith("-") || line.startsWith("*") || line.startsWith("1.") || line.startsWith("---")) break;
    start = i;
    break;
  }
  if (start < 0) return markdown;
  let end = start;
  while (end < lines.length && lines[end].trim() !== "") end++;
  const para = plainText(lines.slice(start, end).join(" "));
  const probe = description.replace(/…$/, "");
  if ((probe.length > 20 && para.startsWith(probe)) || (para.length > 40 && probe.startsWith(para))) {
    return [...lines.slice(0, start), ...lines.slice(end)].join("\n").replace(/^\s+/, "");
  }
  return markdown;
}

export function extractDocMeta(markdown: string, fallbackTitle: string): { title: string; description: string } {
  const clean = stripNav(markdown);
  const lines = clean.split(/\r?\n/);
  const title = lines.find((l) => l.startsWith("# "))?.slice(2).trim() ?? fallbackTitle;
  let description = "";
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line) continue;
    if (line.startsWith("#") || line.startsWith(">") || line.startsWith("|") || line.startsWith("-") || line.startsWith("*") || line.startsWith("1.") || line.startsWith("---")) {
      if (line.startsWith("# ") && plainText(line.slice(2)) === plainText(title)) continue;
      continue;
    }
    description = plainText(line);
    if (description.length < 40) {
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();
        if (!next) break;
        if (/^(#|>|\||-|\*|```|---)/.test(next)) break;
        description += " " + plainText(next);
        if (description.length >= 70) break;
      }
    }
    break;
  }
  if (!description) description = `Vessel documentation: ${plainText(title)}.`;
  return { title: plainText(title), description: truncateSummary(description) };
}

export function rewriteHtmlLinks(html: string, ids: Set<string>): string {
  return html.replace(/href="([^"]+)"/g, (_match, href: string) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) return `href="${href}"`;
    if (!/\.md(?:#.*)?$/.test(href) && !/README\.md(?:#.*)?$/.test(href)) return `href="${href}"`;
    const [rawPath, hash = ""] = href.split("#");
    const suffix = hash ? `#${hash}` : "";
    if (rawPath.endsWith("README.md")) return `href="/" data-doc-link`;
    const base = rawPath.split("/").pop()!;
    const stem = base.replace(/\.md$/, "");
    const mapped: Record<string, string> = {
      "Vessel-Architecture": "vessel-architecture",
      "Vessel-Design-Review": "vessel-design-review",
    };
    const id = mapped[stem] ?? stem;
    if (ids.has(id)) return `href="${id}.html${suffix}"`;
    return `href="/docs/${base}${suffix}"`;
  });
}

export function addHeadingIdsAndToc(html: string): { html: string; toc: Array<{ level: number; id: string; text: string }> } {
  const toc: Array<{ level: number; id: string; text: string }> = [];
  const seen = new Map<string, number>();
  const out = html.replace(/<h([234])>([\s\S]*?)<\/h\1>/g, (_m, levelRaw: string, inner: string) => {
    const level = Number(levelRaw);
    const text = plainText(inner);
    const base = slugify(text) || "section";
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count}`;
    if (level <= 3) toc.push({ level, id, text });
    return `<h${level} id="${esc(id)}">${inner}<a class="heading-anchor" href="#${esc(id)}" aria-label="Link to section ${esc(text)}">#</a></h${level}>`;
  });
  return { html: out, toc };
}

function stripLeadingH1(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const idx = lines.findIndex((line) => line.trim() !== "");
  if (idx >= 0 && lines[idx].startsWith("# ")) {
    lines.splice(idx, 1);
    return lines.join("\n").replace(/^\s+/, "");
  }
  return markdown;
}

function unescapeHtml(html: string): string {
  return html.replace(/&(amp|lt|gt|quot|#39);/g, (_m, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[name]!);
}

/** Draw the Mermaid blocks. A figure is named after the section it is in. */
function drawCharts(html: string, title: string): string {
  return html.replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, (_m, code: string, at: number) => {
    const section = [...html.slice(0, at).matchAll(/<h[234][^>]*>([\s\S]*?)<a class="heading-anchor"/g)].at(-1)?.[1];
    return renderChart(unescapeHtml(code), plainText(section ?? title));
  });
}

/** Put `extra` after the first `</table>` that follows a heading. A missing heading fails the build. */
function afterTable(html: string, heading: string, extra: string): string {
  const start = html.indexOf(`id="${heading}"`), end = html.indexOf("</table>", start);
  if (start < 0 || end < 0) throw new Error(`No table under #${heading}`);
  return `${html.slice(0, end + 8)}\n${extra}${html.slice(end + 8)}`;
}

/** The reading paths of the index: each list item becomes a route with its pages as stops. */
function drawRoutes(html: string): string {
  const start = html.indexOf('id="reading-paths"'), open = html.indexOf("<ul>", start), close = html.indexOf("</ul>", open);
  if (start < 0 || open < 0 || close < 0) throw new Error("No list under #reading-paths");
  const list = html.slice(open + 4, close).replace(/<li><strong>([\s\S]*?)<\/strong>\s*((?:<a [^>]*>[^<]*<\/a>(?:\s*→\s*)?)+)\.?\s*([\s\S]*?)<\/li>/g, (_m, who: string, stops: string, note: string) =>
    `<li><strong>${who.replace(/:$/, "")}</strong><span class="route">${stops.trim().replace(/\s*→\s*/g, '<span class="hop"> → </span>')}</span>${note ? `<span class="route-note">${note}</span>` : ""}</li>`);
  if ((list.match(/class="route"/g) ?? []).length !== (list.match(/<li>/g) ?? []).length) throw new Error("A reading path has a new shape");
  return `${html.slice(0, open)}<ul class="routes">${list}${html.slice(close)}`;
}

export function renderMarkdownDoc(entry: DocEntry, ids: Set<string>): RenderedDoc {
  const body = dropDuplicateIntro(stripLeadingH1(stripNav(entry.markdown)), entry.description);
  const rendered = Bun.markdown.html(body, { tables: true });
  const linked = rewriteHtmlLinks(rendered, ids);
  const { html: plain, toc } = addHeadingIdsAndToc(linked);
  let html = drawCharts(plain, entry.title);
  if (entry.id === "comparison") html = compareTables(html);
  if (entry.id === "index") html = drawRoutes(html);
  if (entry.id === "daemon-rpc") html = afterTable(html, "roles-and-capabilities", `<div class="doc-exhibit">${gatesExhibit()}</div>`);
  return { entry, html, toc };
}

export function renderDocsPage(all: DocEntry[], rendered: RenderedDoc): string {
  const current = rendered.entry;
  const groups = [...new Set(all.map((d) => d.group))];
  const nav = groups
    .map(
      (group) =>
        `<div class="docs-nav-group"><p class="docs-nav-title">${esc(group)}</p>${all
          .filter((d) => d.group === group)
          .map(
            (d) =>
              `<a href="${d.htmlPath}"${d.id === current.id ? ' aria-current="page"' : ""}>${esc(d.nav)}</a>`,
          )
          .join("")}</div>`,
    )
    .join("");
  const idx = all.findIndex((d) => d.id === current.id);
  const prev = idx > 0 ? all[idx - 1] : null;
  const next = idx >= 0 && idx + 1 < all.length ? all[idx + 1] : null;
  const toc = rendered.toc
    .map(
      (h) =>
        `<li class="toc-l${h.level}"><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`,
    )
    .join("");
  const pager = `<nav class="doc-pager" aria-label="Documentation pages">
    ${prev ? `<a class="pager-prev" href="${prev.htmlPath}"><span>Previous</span><strong>${esc(prev.nav)}</strong></a>` : `<span></span>`}
    ${next ? `<a class="pager-next" href="${next.htmlPath}"><span>Next</span><strong>${esc(next.nav)}</strong>${ARROW_SVG}</a>` : `<span></span>`}
  </nav>`;
  const titleSuffix = current.id === "index" ? "Vessel documentation" : `${current.title} · Vessel docs`;
  const content = `<main id="main" class="docs-main">
  <div class="shell docs-grid">
    <aside class="docs-sidebar" aria-label="Documentation navigation">
      <p class="docs-sidebar-title">Documentation</p>
      <label class="doc-filter">
        <span class="visually-hidden">Filter documentation pages</span>
        <input type="search" placeholder="Filter docs…" data-doc-filter />
      </label>
      <details class="docs-nav-box" open>
        <summary>All pages</summary>
        <nav class="docs-nav" aria-label="Documentation">${nav}</nav>
      </details>
    </aside>
    <article class="doc-article">
      <header class="doc-header">
        <p class="doc-breadcrumb"><a href="/">Vessel</a><span>/</span><a href="/docs/">Docs</a><span>/</span><span>${esc(current.group)}</span></p>
        <h1>${esc(current.title)}</h1>
        <p class="doc-summary">${esc(current.description)}</p>
        <div class="doc-tools">
          <a href="${current.rawPath}">Raw markdown</a>
          <span aria-hidden="true">·</span>
          <button type="button" class="text-btn" data-copy-url="${current.rawPath}">Copy markdown</button>
          <span aria-hidden="true">·</span>
          <a href="/agents.md">For agents ${UP_RIGHT_SVG}</a>
        </div>
      </header>
      <div class="md-body" id="doc-body">${rendered.html}</div>
      ${pager}
    </article>
    <aside class="doc-toc" aria-label="On this page">
      <details class="toc-box" open>
        <summary>On this page</summary>
        <ul class="toc-list">${toc}</ul>
      </details>
      <div class="toc-agent">
        <p class="mono-label">AGENT LINKS</p>
        <a href="/llms.txt">llms.txt ${UP_RIGHT_SVG}</a>
        <a href="/llms-full.txt">llms-full.txt ${UP_RIGHT_SVG}</a>
        <a href="/agents.md">agents.md ${UP_RIGHT_SVG}</a>
        <a href="${current.rawPath}">This page as markdown ${UP_RIGHT_SVG}</a>
      </div>
    </aside>
  </div>
</main>`;
  const path = current.id === "index" ? "/docs/" : current.htmlPath;
  return pageShell({
    title: titleSuffix,
    description: current.description,
    path,
    markdownPath: current.rawPath,
    current: "docs",
    bodyClass: "page-docs",
    content,
    scripts: content.includes("data-exhibit=") ? `<script src="${asset("/assets/harbor.js")}" defer></script>` : "",
  });
}
