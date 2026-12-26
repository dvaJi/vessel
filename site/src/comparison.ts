// vessel.site.comparison - the comparison page: marks in the feature table and the memory figure.
// Both are read from the tables in docs/comparison.md; a table with a new shape fails the build.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { esc } from "./shared";

/** One dot of cargo stands for this many megabytes. */
export const MB_PER_DOT = 0.5;
export const HOLD = { across: 26, pitch: 5, dot: 4 };

type Mark = "yes" | "partly" | "no" | "unknown";
const MARK_NAMES: Record<Mark, string> = { yes: "yes", partly: "yes, with limits", no: "no", unknown: "not checked" };

/** The mark for a cell, or none when it is not a yes-or-no answer. The cell's words always stay. */
export function markOf(cell: string): Mark | null {
  if (/^not checked$/.test(cell)) return "unknown";
  if (/^no\b/.test(cell)) return "no";
  if (/^(yes( \(|$)|full panel$)/.test(cell)) return "yes";
  if (/^(yes, |rolling; not |read-only, )/.test(cell)) return "partly";
  return null;
}

interface Table { start: number; end: number; head: string[]; rows: string[][] }

function tableAfter(html: string, heading: string): Table {
  const from = html.indexOf(`id="${heading}"`), start = html.indexOf("<table>", from), end = html.indexOf("</table>", start) + 8;
  if (from < 0 || start < 0 || end < 8) throw new Error(`No table under #${heading}`);
  const [head, ...rows] = [...html.slice(start, end).matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => c[1].trim()));
  if (head.length !== 5 || rows.some((r) => r.length !== 5)) throw new Error(`The table under #${heading} no longer compares four tools`);
  return { start, end, head, rows };
}

const glyph = (mark: Mark) => `<span class="mark-${mark}" aria-hidden="true"></span>`;

function featureTable(t: Table): string {
  const names = t.head.slice(1);
  const legend = (Object.keys(MARK_NAMES) as Mark[]).map((m) => `<li>${glyph(m)}${MARK_NAMES[m]}</li>`).join("");
  const pick = [["all", "All"], ...names.slice(1).map((name, i) => [String(i + 2), name.replace(/ [\d.]+$/, "")])]
    .map(([key, name], i) => `<button type="button" data-rival="${key}" aria-pressed="${i === 0}">${esc(name)}</button>`).join("");
  const head = t.head.map((h, i) => `<th scope="col" data-col="${i}">${h || '<span class="visually-hidden">Question</span>'}</th>`).join("");
  const rows = t.rows.map((r) => `<tr>${r.map((c, i) => {
    if (i === 0) return `<th scope="row">${c}</th>`;
    const mark = markOf(c);
    return `<td data-col="${i}"${mark ? ` data-mark="${mark}"` : ""}>${mark ? glyph(mark) : ""}<span>${c}</span></td>`;
  }).join("")}</tr>`).join("\n");
  return `<div class="versus" data-versus="all">
<div class="versus-bar"><div class="versus-pick" role="group" aria-label="Compare Vessel with" hidden><span>Vessel next to</span>${pick}</div><ul class="versus-key" aria-label="Marks">${legend}</ul></div>
<div class="versus-scroll" tabindex="0" role="group" aria-label="Feature table"><table class="versus-table"><thead><tr>${head}</tr></thead><tbody>
${rows}
</tbody></table></div>
</div>`;
}

/** Name and idle megabytes of each tool, Vessel first, from the same table as the docs page. */
export function idleMemory(): Array<{ name: string; mb: number }> {
  const rows = readFileSync(join(import.meta.dir, "../../docs/comparison.md"), "utf8").split(/\r?\n/).filter((l) => l.startsWith("|")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  const names = rows.find((r) => r[0] === "Idle, no apps"), values = rows.find((r) => r[0].startsWith("Memory of its own processes"));
  if (!names || !values || !names[1].startsWith("Vessel")) throw new Error("docs/comparison.md lost its idle memory table");
  return names.slice(1).map((name, i) => {
    const m = /^(?:\*\*)?([\d.]+) MB/.exec(values[i + 1]);
    if (!m) throw new Error(`Not a memory value: ${values[i + 1]}`);
    return { name, mb: Number(m[1]) };
  });
}

export interface ProxyFigure { label: string; vessel: string; other: string; values: [number, number] }

/** The proxy measurements, from the table in docs/deployment.md, and the name of the other proxy. */
export function proxyFigures(): { other: string; rows: ProxyFigure[] } {
  const rows = readFileSync(join(import.meta.dir, "../../docs/deployment.md"), "utf8").split(/\r?\n/).filter((l) => l.startsWith("|")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  const at = rows.findIndex((r) => r[1] === "Vessel proxy");
  if (at < 0) throw new Error("docs/deployment.md lost its proxy table");
  const number = (cell: string) => {
    const m = /^(?:about )?([\d.,]+)/.exec(cell);
    if (!m) throw new Error(`Not a measured value: ${cell}`);
    return Number(m[1].replaceAll(",", ""));
  };
  return { other: rows[at][2], rows: rows.slice(at + 2, at + 6).map(([label, vessel, other]) => ({ label, vessel: vessel.replace(/^about /, ""), other: other.replace(/^about /, ""), values: [number(vessel), number(other)] })) };
}

export function dotsFor(megabytes: number): number {
  return Math.round(megabytes / MB_PER_DOT);
}

function memoryFigure(t: Table): string {
  const memory = t.rows.find((r) => r[0].startsWith("Memory of its own processes"));
  const containers = t.rows.find((r) => r[0].startsWith("Containers for itself"));
  if (!memory || !containers) throw new Error("The memory table lost a row the figure needs");
  const values = memory.slice(1).map((c) => {
    const m = /^(?:<strong>)?([\d.]+) MB/.exec(c);
    if (!m) throw new Error(`Not a memory value: ${c}`);
    return Number(m[1]);
  });
  const { across, pitch, dot } = HOLD;
  const tall = Math.ceil(Math.max(...values.map(dotsFor)) / across) * pitch;
  const wide = across * pitch;
  const piles = values.map((mb, i) => {
    const count = dotsFor(mb), full = Math.floor(count / across), rest = count % across;
    const fill = 'fill="url(#hold-dot)"';
    const rows = (full ? `<rect ${fill} y="${tall - full * pitch}" width="${wide}" height="${full * pitch}"/>` : "") + (rest ? `<rect ${fill} y="${tall - (full + 1) * pitch}" width="${rest * pitch}" height="${pitch}"/>` : "");
    const defs = i === 0 ? `<defs><pattern id="hold-dot" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse"><rect class="hold-ink" width="${dot}" height="${dot}"/></pattern></defs>` : "";
    const n = containers[i + 1];
    return `<div class="pile${i === 0 ? " pile-vessel" : ""}"><svg width="${wide}" height="${tall}" viewBox="0 0 ${wide} ${tall}" data-dots="${count}" aria-hidden="true">${defs}${rows}</svg><p><strong>${mb} MB</strong>${t.head[i + 1]}<small>${n} ${n === "1" ? "container" : "containers"} for itself</small></p></div>`;
  }).join("");
  return `<figure class="hold" data-exhibit="hold" role="group" aria-label="Idle memory, one dot per ${MB_PER_DOT} MB">
<p class="hold-key"><i aria-hidden="true"></i> = ${MB_PER_DOT} MB of memory at rest</p>
<div class="hold-deck"><canvas aria-hidden="true"></canvas>${piles}</div>
<figcaption>Different machines and scripts: Vessel on our laptop, the others from Gocker's benchmark. They also do more, such as serving your apps' traffic. Details below the table.</figcaption>
</figure>
`;
}

export function compareTables(html: string): string {
  const memory = tableAfter(html, "idle-memory");
  html = html.slice(0, memory.start) + memoryFigure(memory) + html.slice(memory.start);
  const features = tableAfter(html, "what-each-one-does");
  return html.slice(0, features.start) + featureTable(features) + html.slice(features.end);
}
