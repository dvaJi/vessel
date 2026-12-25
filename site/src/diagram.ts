// vessel.site.diagram - Mermaid flowcharts from the docs, laid out and drawn as SVG at build time.
//
// Covers the part of Mermaid the docs use and throws on anything else, so a diagram can never lose
// a box silently. The markdown stays the source: GitHub renders the same block with Mermaid itself.

import { esc } from "./shared";

export type Shape = "box" | "store" | "choice";
export interface ChartNode { id: string; text: string; shape: Shape; group: string }
export interface ChartEdge { from: string; to: string; label: string; dotted: boolean }
export interface Chart { nodes: Map<string, ChartNode>; edges: ChartEdge[]; groups: Array<{ id: string; title: string }> }

// ── reading ─────────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };

function label(raw: string): string {
  return raw
    .trim()
    .replace(/^"([\s\S]*)"$/, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&(amp|lt|gt|quot);/g, (_m, name: string) => ENTITIES[name])
    .trim();
}

export function parseChart(source: string): Chart {
  const nodes = new Map<string, ChartNode>();
  const edges: ChartEdge[] = [];
  const groups: Chart["groups"] = [];
  let group = "";
  const lines = source.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("%%"));
  if (!/^(flowchart|graph)\s+(TD|TB|LR)$/.test(lines[0] ?? "")) throw new Error(`Unsupported diagram: ${lines[0]}`);

  for (const line of lines.slice(1)) {
    const sub = /^subgraph\s+(\w+)\s*\[(.+)\]$/.exec(line);
    if (sub) {
      if (group) throw new Error(`Nested subgraph: ${line}`);
      group = sub[1];
      groups.push({ id: group, title: label(sub[2]) });
      continue;
    }
    if (line === "end") { group = ""; continue; }

    let rest = line;
    const take = (pattern: RegExp): RegExpExecArray | null => {
      const m = pattern.exec(rest);
      if (m) rest = rest.slice(m[0].length).trimStart();
      return m;
    };
    const node = (): string => {
      const id = take(/^[A-Za-z_]\w*/)?.[0];
      if (!id) throw new Error(`Expected a node at "${rest}" in: ${line}`);
      const shapes: Array<[Shape, RegExp]> = [
        ["store", /^\[\(("[^"]*"|[^"\])]*(?:\([^)]*\)[^"\])]*)*)\)\]/],
        ["box", /^\[("[^"]*"|[^"\]]*)\]/],
        ["choice", /^\{("[^"]*"|[^"}]*)\}/],
      ];
      for (const [shape, pattern] of shapes) {
        const m = take(pattern);
        if (!m) continue;
        if (nodes.get(id)?.text && nodes.get(id)!.text !== id) throw new Error(`Node ${id} is defined twice`);
        nodes.set(id, { id, text: label(m[1]), shape, group: nodes.get(id)?.group || group });
        return id;
      }
      if (!nodes.has(id)) nodes.set(id, { id, text: id, shape: "box", group });
      return id;
    };

    let from = node();
    while (rest) {
      const solid = take(/^-->\s*(?:\|("[^"]*"|[^"|]*)\|)?/);
      const dotted = solid ? null : take(/^-\.\s*("[^"]*"|[^".]*)\s*\.->/) ?? take(/^-\.->()/);
      const m = solid ?? dotted;
      if (!m) throw new Error(`Cannot read "${rest}" in: ${line}`);
      const to = node();
      edges.push({ from, to, label: label(m[1] ?? ""), dotted: !solid });
      from = to;
    }
  }
  if (group) throw new Error(`Subgraph ${group} has no end`);
  return { nodes, edges, groups };
}

// ── layout ──────────────────────────────────────────────────────────────────

/** The article column. Text is never scaled: a narrower screen scrolls the figure. */
export const WIDTH = 624;
const FONT = 13;
/** OpenMono's advance width is 0.6 em. */
export const ADVANCE = FONT * 0.6;
const LEADING = 17;
const PAD_X = 11;
const PAD_Y = 9;
const LANE = 18;
const TITLE = 34;

type Kind = "node" | "label" | "via";
interface Item {
  kind: Kind; id: string; lines: string[]; w: number; h: number; x: number; y: number;
  row: number; seat: number; fixed: boolean; ups: Link[]; downs: Link[];
}
/** One hop of an edge between neighbouring rows. */
interface Link { a: Item; b: Item; wire: Wire; x1: number; x2: number }
interface Wire { edge: ChartEdge; flipped: boolean; links: Link[] }
interface Band { id: string; title: string; members: string[]; first: number; last: number; lanes: number; box: boolean }

export interface Box { id: string; x: number; y: number; w: number; h: number; lines: string[]; shape: Shape }
export interface Layout {
  width: number; height: number;
  boxes: Box[];
  labels: Box[];
  frames: Array<{ title: string; x: number; y: number; w: number; h: number }>;
  wires: Array<{ edge: ChartEdge; points: Array<[number, number]> }>;
}

/** Break text into lines of at most `max` characters, at spaces first and then after punctuation. */
export function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  for (const part of text.split("\n")) {
    let line = "";
    for (const word of part.split(/\s+/)) {
      const pieces = word.length > max ? word.match(/[^/\-_.]*[/\-_.]+|[^/\-_.]+$/g) ?? [word] : [word];
      pieces.forEach((piece, i) => {
        const glue = line && i === 0 ? " " : "";
        if (line && (line + glue + piece).length > max) { out.push(line); line = piece; }
        else line += glue + piece;
      });
    }
    out.push(line);
  }
  return out;
}

function size(item: Item, text: string, max: number): void {
  item.lines = wrap(text, max);
  const longest = Math.max(...item.lines.map((l) => l.length));
  item.w = Math.ceil(longest * ADVANCE + 2 * (item.kind === "label" ? 5 : PAD_X));
  item.h = item.lines.length * LEADING + 2 * (item.kind === "label" ? 2 : PAD_Y);
}

/** Longest-path levels of an acyclic graph; `late` ones move down next to what they feed. */
function levels(ids: string[], arcs: Array<[string, string, number]>, late: (id: string) => boolean): Map<string, number> {
  const at = new Map(ids.map((id) => [id, 0]));
  for (let pass = 0, moved = true; moved; pass++) {
    if (pass > ids.length + 1) throw new Error("Diagram layout met a cycle");
    moved = false;
    for (const [a, b, gap] of arcs) if (at.get(b)! < at.get(a)! + gap) { at.set(b, at.get(a)! + gap); moved = true; }
  }
  for (const id of ids) {
    const outs = arcs.filter(([a]) => a === id);
    if (outs.length && !arcs.some(([, b]) => b === id) && late(id)) at.set(id, Math.min(...outs.map(([, b, gap]) => at.get(b)! - gap)));
  }
  return at;
}

/** Edges that close a loop, found depth first from the nodes in source order. */
function loops(chart: Chart): Set<ChartEdge> {
  const back = new Set<ChartEdge>(), state = new Map<string, 1 | 2>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const e of chart.edges) {
      if (e.from !== id) continue;
      if (state.get(e.to) === 1) back.add(e);
      else if (!state.has(e.to)) visit(e.to);
    }
    state.set(id, 2);
  };
  for (const id of chart.nodes.keys()) if (!state.has(id)) visit(id);
  return back;
}

/** Least-squares positions for one row: as near to `want` as the gaps and limits allow. */
function seat(items: Item[], want: number[], weight: number[], gap: number, lo: number, hi: number): void {
  const offset: number[] = [];
  let sum = 0;
  items.forEach((it, i) => {
    if (i) sum += items[i - 1].w / 2 + gap + it.w / 2;
    offset.push(sum);
  });
  const blocks: Array<{ v: number; w: number; n: number }> = [];
  items.forEach((_it, i) => {
    blocks.push({ v: want[i] - offset[i], w: weight[i], n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].v > blocks[blocks.length - 1].v) {
      const b = blocks.pop()!, a = blocks.pop()!;
      blocks.push({ v: (a.v * a.w + b.v * b.w) / (a.w + b.w), w: a.w + b.w, n: a.n + b.n });
    }
  });
  const min = lo + (items[0]?.w ?? 0) / 2, max = hi - (items.at(-1)?.w ?? 0) / 2 - sum;
  let i = 0;
  for (const b of blocks) for (let k = 0; k < b.n; k++, i++) items[i].x = Math.max(min, Math.min(max, b.v)) + offset[i];
}

function permutations(n: number): number[][] {
  if (n === 0) return [[]];
  return permutations(n - 1).flatMap((p) => Array.from({ length: n }, (_v, i) => [...p.slice(0, i), n - 1, ...p.slice(i)]));
}

export function layoutChart(chart: Chart): Layout {
  const back = loops(chart);
  const top = (e: ChartEdge) => (back.has(e) ? e.to : e.from), low = (e: ChartEdge) => (back.has(e) ? e.from : e.to);

  // Bands: every subgraph has rows of its own, so frames cannot overlap.
  const bandOf = new Map<string, Band>();
  const bands: Band[] = [];
  const band = (id: string, title: string, members: string[], box: boolean) => {
    const b = { id, title, members, first: 0, last: 0, lanes: 0, box };
    for (const m of members) bandOf.set(m, b);
    bands.push(b);
  };
  const ids = [...chart.nodes.keys()];
  if (!chart.groups.length) band("", "", ids, false);
  else {
    const unit = (id: string) => chart.nodes.get(id)!.group ? `group ${chart.nodes.get(id)!.group}` : `node ${id}`;
    const units = [...new Set(ids.map(unit))];
    const arcs = chart.edges.map((e): [string, string, number] => [unit(top(e)), unit(low(e)), 1]).filter(([a, b]) => a !== b);
    const at = levels(units, arcs, (u) => u.startsWith("node "));
    for (let level = 0; level <= Math.max(...at.values()); level++) {
      const here = units.filter((u) => at.get(u) === level);
      for (const g of chart.groups) if (here.includes(`group ${g.id}`)) band(g.id, g.title, ids.filter((id) => chart.nodes.get(id)!.group === g.id), true);
      const loose = here.filter((u) => u.startsWith("node ")).map((u) => u.slice(5));
      if (loose.length) band(`loose ${level}`, "", loose, false);
    }
  }

  // Rows.
  const rows: Item[][] = [];
  const items = new Map<string, Item>();
  const make = (kind: Kind, id: string, row: number): Item => {
    const it: Item = { kind, id, lines: [], w: kind === "via" ? 8 : 0, h: 0, x: 0, y: 0, row, seat: 0, fixed: false, ups: [], downs: [] };
    (rows[row] ??= []).push(it);
    return it;
  };
  const labelRow = new Map<ChartEdge, number>();
  for (const b of bands) {
    b.first = rows.length;
    const inside = chart.edges.filter((e) => bandOf.get(e.from) === b && bandOf.get(e.to) === b);
    const arcs = inside.map((e): [string, string, number] => [top(e), low(e), e.label ? 2 : 1]);
    const at = levels(b.members, arcs, (id) => !chart.edges.some((e) => low(e) === id));
    // A wide fan does not fit the column: boxes that lead nowhere move down a row, two by two.
    for (let level = 0; level <= Math.max(...at.values()); level++) {
      const here = b.members.filter((id) => at.get(id) === level);
      const ends = here.filter((id) => !chart.edges.some((e) => top(e) === id));
      if (here.length > 4) for (const id of ends.slice(-Math.min(here.length - 3, ends.length))) at.set(id, level + 1);
    }
    for (const id of b.members) items.set(id, make("node", id, b.first + at.get(id)!));
    for (let r = b.first; r < rows.length; r++) rows[r] ??= [];
    for (const e of inside) if (e.label) labelRow.set(e, b.first + at.get(low(e))! - 1);
    b.last = b.first + Math.max(...at.values());
    const leaving = chart.edges.filter((e) => e.label && bandOf.get(top(e)) === b && bandOf.get(low(e)) !== b);
    if (leaving.length) { rows.push([]); for (const e of leaving) labelRow.set(e, rows.length - 1); }
  }
  for (const id of ids) size(items.get(id)!, chart.nodes.get(id)!.text, 24);

  // Edges become chains with one stop per row they pass.
  const wires: Wire[] = chart.edges.map((edge) => {
    const a = items.get(top(edge))!, b = items.get(low(edge))!;
    const wire: Wire = { edge, flipped: back.has(edge), links: [] };
    let prev = a;
    const join = (next: Item) => {
      const link: Link = { a: prev, b: next, wire, x1: 0, x2: 0 };
      prev.downs.push(link); next.ups.push(link); wire.links.push(link);
      prev = next;
    };
    for (let r = a.row + 1; r < b.row; r++) {
      const it = make(labelRow.get(edge) === r ? "label" : "via", "", r);
      if (it.kind === "label") size(it, edge.label, 24);
      const over = bands.find((x) => x.box && r >= x.first && r <= x.last);
      if (over && over !== bandOf.get(edge.from) && over !== bandOf.get(edge.to)) it.fixed = true;
      join(it);
    }
    join(b);
    return wire;
  });
  // A line that only passes a frame keeps to one lane beside it, on the right.
  for (const b of bands) {
    if (!b.box) continue;
    const passing = wires.filter((w) => w.links.some((l) => l.b.fixed && l.b.row >= b.first && l.b.row <= b.last));
    b.lanes = passing.length;
    passing.forEach((w, i) => { for (const l of w.links) if (l.b.fixed && l.b.row >= b.first && l.b.row <= b.last) l.b.x = WIDTH - 6 - i * LANE; });
  }
  const limits = rows.map((_row, r): [number, number] => {
    const b = bands.find((x) => x.box && r >= x.first && r <= x.last);
    return b ? [14, WIDTH - 14 - (b.lanes ? b.lanes * LANE + 4 : 0)] : [1, WIDTH - 1];
  });
  const GAP = 16;
  rows.forEach((row, r) => {
    const free = row.filter((it) => !it.fixed);
    for (let max = 23; ; max--) {
      const total = free.reduce((s, it) => s + it.w, 0) + GAP * (free.length - 1);
      if (total <= limits[r][1] - limits[r][0]) break;
      if (max < 9) throw new Error(`Diagram row does not fit: ${free.map((it) => it.id).join(", ")}`);
      for (const it of free) if (it.kind !== "via" && Math.max(...it.lines.map((l) => l.length)) > max) size(it, it.kind === "node" ? chart.nodes.get(it.id)!.text : it.ups[0].wire.edge.label, max);
    }
  });

  // Order each row for few crossings, then short lines. Several repeatable starts; the best one wins.
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const number = (row: Item[]) => row.forEach((it, i) => { it.seat = i; });
  const crossings = (links: Link[]) => {
    let n = 0;
    for (let i = 0; i < links.length; i++) for (let j = i + 1; j < links.length; j++) if ((links[i].a.seat - links[j].a.seat) * (links[i].b.seat - links[j].b.seat) < 0) n++;
    return n;
  };
  const local = (r: number) => crossings(rows[r].flatMap((it) => it.ups)) + crossings(rows[r].flatMap((it) => it.downs));
  const columns = new Map<Item, Item[]>();
  for (const w of wires) {
    const free = w.links.slice(0, -1).map((l) => l.b).filter((it) => !it.fixed);
    if (free.length > 1 && free.length === w.links.length - 1) for (const it of free) columns.set(it, free);
  }
  const place = () => {
    for (const row of rows) for (const it of row) if (!it.fixed) it.x = WIDTH / 2;
    for (let pass = 0; pass < 80; pass++) {
      const down = pass % 2 === 0;
      for (let k = 0; k < rows.length; k++) {
        const r = down ? k : rows.length - 1 - k;
        const free = rows[r].filter((it) => !it.fixed);
        if (!free.length) continue;
        const want = free.map((it) => {
          const column = columns.get(it);
          if (column) {
            // The stops of one line share a column, so it turns at its ends only.
            const mean = column.reduce((sum, c) => sum + c.x, 0) / column.length;
            const [from, to] = [column[0].ups[0].a.x, column.at(-1)!.downs[0].b.x];
            return mean * 0.6 + (Math.abs(from - mean) < Math.abs(to - mean) ? from * 0.3 + to * 0.1 : from * 0.1 + to * 0.3);
          }
          const near = pass > 60 ? [...it.ups.map((l) => l.a.x), ...it.downs.map((l) => l.b.x)] : (down ? it.ups.map((l) => l.a.x) : it.downs.map((l) => l.b.x));
          return near.length ? near.reduce((a, b) => a + b, 0) / near.length : it.x;
        });
        seat(free, want, free.map((it) => (it.kind === "node" ? 1 : 6)), GAP, limits[r][0], limits[r][1]);
      }
    }
  };
  let best = Infinity, kept: Array<Array<{ it: Item; x: number }>> = [];
  for (let start = 0; start < 60; start++) {
    rows.forEach((row, r) => {
      const key = new Map(row.map((it) => [it, it.fixed ? 9 : start ? random() : 0.5]));
      rows[r] = [...row].sort((a, b) => key.get(a)! - key.get(b)!);
      number(rows[r]);
    });
    for (let sweep = 0; sweep < 12; sweep++) {
      const down = sweep % 2 === 0;
      for (let k = 0; k < rows.length; k++) {
        const r = down ? k : rows.length - 1 - k;
        const mean = new Map(rows[r].map((it) => {
          const near = down ? it.ups.map((l) => l.a.seat) : it.downs.map((l) => l.b.seat);
          return [it, it.fixed ? 1e9 : near.length ? near.reduce((a, b) => a + b, 0) / near.length : it.seat];
        }));
        rows[r].sort((a, b) => mean.get(a)! - mean.get(b)! || a.seat - b.seat);
        number(rows[r]);
      }
    }
    for (let again = true, guard = 0; again && guard < 20; guard++) {
      again = false;
      for (let r = 0; r < rows.length; r++) for (let i = 0; i + 1 < rows[r].length; i++) {
        const row = rows[r];
        if (row[i + 1].fixed) continue;
        const before = local(r);
        [row[i], row[i + 1]] = [row[i + 1], row[i]]; number(row);
        if (local(r) < before) again = true;
        else { [row[i], row[i + 1]] = [row[i + 1], row[i]]; number(row); }
      }
    }
    place();
    let cost = 0;
    for (const row of rows) cost += crossings(row.flatMap((it) => it.ups)) * 400;
    for (const w of wires) for (const l of w.links) { const d = Math.abs(l.a.x - l.b.x); cost += d + (d > 8 ? 30 : 0); }
    if (cost < best - 0.01) { best = cost; kept = rows.map((row) => row.map((it) => ({ it, x: it.x }))); }
  }
  kept.forEach((row, r) => { rows[r] = row.map(({ it, x }) => { it.x = Math.round(x); return it; }); number(rows[r]); });

  // Ports. Lines leave a box from one point and arrive side by side. Small steps are straightened.
  const spread = (it: Item, i: number, n: number) => it.x + (i - (n - 1) / 2) * Math.min(20, (it.w - 2 * PAD_X) / Math.max(1, n));
  for (const row of rows) for (const it of row) {
    if (it.kind === "node") {
      const ups = [...it.ups].sort((p, q) => p.x1 - q.x1);
      ups.forEach((l, i) => { l.x2 = spread(it, i, ups.length); });
      if (ups.length === 1 && Math.abs(ups[0].x1 - it.x) < Math.min(16, it.w / 2 - 8)) ups[0].x2 = ups[0].x1;
    } else {
      const up = it.ups[0];
      if (!it.fixed && it.kind === "via" && Math.abs(up.x1 - it.x) < 12) it.x = up.x1;
      if (it.kind === "label" && Math.abs(up.x1 - it.x) < 12) up.x2 = up.x1; else up.x2 = it.x;
    }
    const replies = it.downs.filter((l) => l.wire.flipped), sends = it.downs.filter((l) => !l.wire.flipped);
    const ports = [sends, replies].filter((g) => g.length).sort((p, q) => p[0].b.x - q[0].b.x);
    ports.forEach((g, i) => { for (const l of g) l.x1 = it.kind === "node" ? spread(it, i, ports.length) : l.wire.links[l.wire.links.indexOf(l) - 1].x2; });
  }

  // Heights, with one track per bundle of lines that turns between two rows.
  const tracks = new Map<Link, number>();
  const tops: number[] = [];
  let y = 1;
  rows.forEach((row, r) => {
    const b = bands.find((x) => x.box && x.first === r);
    if (b) y += TITLE;
    tops[r] = y;
    const h = Math.max(6, ...row.map((it) => it.h));
    for (const it of row) it.y = y + h / 2;
    y += h;
    if (r === rows.length - 1) return;
    const bundles = new Map<string, Link[]>();
    for (const l of row.flatMap((it) => it.downs)) {
      if (Math.abs(l.x1 - l.x2) < 0.5) continue;
      const key = `${l.a.seat} ${l.x1}`;
      bundles.set(key, [...(bundles.get(key) ?? []), l]);
    }
    const list = [...bundles.values()];
    if (list.length > 7) throw new Error("Diagram has too many turns between two rows");
    const span = (g: Link[]) => [Math.min(g[0].x1, ...g.map((l) => l.x2)), Math.max(g[0].x1, ...g.map((l) => l.x2))];
    let least = Infinity, order: number[] = [];
    for (const p of permutations(list.length)) {
      let cost = 0;
      for (let i = 0; i < list.length; i++) for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        const [lo, hi] = span(list[j]);
        if (p[j] < p[i] && list[i][0].x1 > lo - 1 && list[i][0].x1 < hi + 1) cost += 1;
        for (const l of list[i]) {
          if (p[j] > p[i] && l.x2 > lo - 1 && l.x2 < hi + 1) cost += 1;
          if (p[j] < p[i] && list[j].some((m) => Math.abs(m.x2 - list[i][0].x1) < 4)) cost += 20;
        }
      }
      if (cost < least) { least = cost; order = p; }
    }
    const ends = bands.some((x) => x.box && x.last === r), start = bands.some((x) => x.box && x.first === r + 1);
    const lead = ends ? 24 : 12;
    list.forEach((g, i) => { for (const l of g) tracks.set(l, y + lead + order[i] * 9); });
    y += lead + Math.max(0, list.length - 1) * 9 + (list.length ? 20 : 14) + (start ? 6 : 0);
  });
  const lastBox = bands.at(-1)!.box;
  const height = Math.ceil(y + (lastBox ? 15 : 1));

  // Polylines with cut corners.
  const drawn = wires.map((wire) => {
    const raw: Array<[number, number]> = [];
    wire.links.forEach((l, i) => {
      if (i === 0) raw.push([l.x1, l.a.y + l.a.h / 2]);
      const t = tracks.get(l);
      if (t !== undefined) raw.push([l.x1, t], [l.x2, t]);
      if (i === wire.links.length - 1) raw.push([l.x2, l.b.y - l.b.h / 2 - 1]);
    });
    const points: Array<[number, number]> = [raw[0]];
    for (let i = 1; i + 1 < raw.length; i++) {
      const [p, q, s] = [raw[i - 1], raw[i], raw[i + 1]];
      const d1 = Math.hypot(q[0] - p[0], q[1] - p[1]), d2 = Math.hypot(s[0] - q[0], s[1] - q[1]);
      const cut = Math.min(6, d1 / 2, d2 / 2);
      if (cut < 0.5) continue;
      points.push([q[0] + ((p[0] - q[0]) / d1) * cut, q[1] + ((p[1] - q[1]) / d1) * cut], [q[0] + ((s[0] - q[0]) / d2) * cut, q[1] + ((s[1] - q[1]) / d2) * cut]);
    }
    points.push(raw.at(-1)!);
    if (wire.flipped) points.reverse();
    return { edge: wire.edge, points };
  });

  const box = (it: Item, shape: Shape, id: string): Box => ({ id, x: it.x - it.w / 2, y: it.y - it.h / 2, w: it.w, h: it.h, lines: it.lines, shape });
  const frames = bands.filter((b) => b.box).map((b) => {
    const y0 = tops[b.first] - TITLE + 2;
    const y1 = Math.max(...rows[b.last].map((it) => it.y + it.h / 2)) + 14;
    return { title: b.title, x: 1, y: y0, w: WIDTH - 2 - (b.lanes ? b.lanes * LANE + 4 : 0), h: y1 - y0 };
  });
  // Without frames the drawing is only as wide as its content.
  const labels = rows.flat().filter((it) => it.kind === "label").map((it) => box(it, "box", it.ups[0].wire.edge.label));
  const boxes = ids.map((id) => box(items.get(id)!, chart.nodes.get(id)!.shape, id));
  const xs = [...boxes, ...labels].flatMap((b) => [b.x, b.x + b.w]).concat(drawn.flatMap((w) => w.points.map((p) => p[0])));
  const left = frames.length ? 0 : Math.max(0, Math.floor(Math.min(...xs)) - 8), right = frames.length ? WIDTH : Math.min(WIDTH, Math.ceil(Math.max(...xs)) + 8);
  for (const b of [...boxes, ...labels]) b.x -= left;
  for (const w of drawn) for (const p of w.points) p[0] -= left;
  return {
    width: right - left, height, boxes, labels,
    frames, wires: drawn,
  };
}

// ── drawing ─────────────────────────────────────────────────────────────────

const n = (v: number) => String(Math.round(v * 10) / 10);

/** Lines that lead to a refusal or a failure are printed pale: no blood reaches what is refused. */
function refused(chart: Chart, e: ChartEdge): boolean {
  return /\b(fail|failed|never ready|issues|conflict|bad_request|compensation|keep previous|restore previous)\b/i.test(`${e.label} ${chart.nodes.get(e.to)!.text}`);
}

function text(b: Box, className: string): string {
  const x = n(b.x + b.w / 2), y0 = b.y + b.h / 2 - (b.lines.length * LEADING) / 2 + 12.8;
  return `<text class="${className}">${b.lines.map((l, i) => `<tspan x="${x}" y="${n(y0 + i * LEADING)}">${esc(l)}</tspan>`).join("")}</text>`;
}

function shape(b: Box): string {
  const { x, y, w, h } = b;
  if (b.shape === "choice") {
    const c = 9;
    return `<path class="chart-box" d="M${n(x + c)} ${n(y)}H${n(x + w - c)}L${n(x + w)} ${n(y + c)}V${n(y + h - c)}L${n(x + w - c)} ${n(y + h)}H${n(x + c)}L${n(x)} ${n(y + h - c)}V${n(y + c)}Z"/>`;
  }
  const rect = `<rect class="chart-box" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"/>`;
  return b.shape === "store" ? `${rect}<path class="chart-rim" d="M${n(x)} ${n(y + 4)}H${n(x + w)}M${n(x)} ${n(y + h - 4)}H${n(x + w)}"/>` : rect;
}

/** The figure: a canvas for the traffic, the drawing over it, and the same graph as text. */
export function renderChart(source: string, name: string): string {
  const chart = parseChart(source);
  const l = layoutChart(chart);
  const order = new Map([...chart.nodes.keys()].map((id, i) => [id, i]));
  const flat = (id: string) => chart.nodes.get(id)!.text.replace(/\s*\n\s*/g, ", ");
  const frames = l.frames.map((f) => `<rect class="chart-frame" x="${n(f.x)}" y="${n(f.y)}" width="${n(f.w)}" height="${n(f.h)}"/>`).join("");
  const titles = l.frames.map((f) => {
    const lines = wrap(f.title, Math.floor((f.w - 24) / ADVANCE));
    if (lines.length > 1) throw new Error(`Diagram frame title is too long: ${f.title}`);
    return `<rect class="chart-gap" x="${n(f.x + 8)}" y="${n(f.y + 5)}" width="${n(f.title.length * ADVANCE + 10)}" height="18"/><text class="chart-title" x="${n(f.x + 13)}" y="${n(f.y + 18)}">${esc(f.title)}</text>`;
  }).join("");
  // The vessel around each line. One group per kind, so shared stretches do not darken twice.
  const vein = (pale: boolean) => {
    const d = l.wires.filter(({ edge }) => refused(chart, edge) === pale).map(({ points }) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`).join("");
    return d ? `<path class="chart-vein${pale ? " is-refused" : ""}" d="${d}"/>` : "";
  };
  const veins = vein(false) + vein(true);
  const wires = l.wires.map(({ edge, points }) => {
    const [ax, ay] = points.at(-2)!, [bx, by] = points.at(-1)!;
    const d = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / d, uy = (by - ay) / d;
    const base = [bx - ux * 7, by - uy * 7];
    const red = refused(chart, edge) ? " is-refused" : "";
    return `<path class="chart-wire${edge.dotted ? " is-dotted" : ""}${red}" data-from="${order.get(edge.from)}" data-to="${order.get(edge.to)}" d="M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}"/><path class="chart-tip${red}" d="M${n(bx)} ${n(by)}L${n(base[0] - uy * 4)} ${n(base[1] + ux * 4)}L${n(base[0] + uy * 4)} ${n(base[1] - ux * 4)}Z"/>`;
  }).join("");
  const labels = l.labels.map((b) => `<rect class="chart-gap" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}"/>${text(b, "chart-label")}`).join("");
  const boxes = l.boxes.map((b) => `<g class="chart-node" data-node="${order.get(b.id)}">${shape(b)}${text(b, "chart-text")}</g>`).join("");
  const list = chart.edges.map((e) => `<li>${esc(flat(e.from))} → ${esc(flat(e.to))}${e.label ? ` <em>(${esc(e.label.replace(/\s*\n\s*/g, ", "))})</em>` : ""}</li>`).join("");
  return `<figure class="chart" data-exhibit="traffic">
<div class="chart-scroll" tabindex="0" role="group" aria-label="Diagram: ${esc(name)}"><div class="chart-sheet"><canvas aria-hidden="true"></canvas><svg width="${l.width}" height="${l.height}" viewBox="0 0 ${l.width} ${l.height}" role="img" aria-label="${esc(name)}. The connections are listed as text below.">${frames}${veins}${wires}${titles}${labels}${boxes}</svg></div></div>
<figcaption><details><summary>Read it as text</summary><ul>${list}</ul></details><span class="chart-hint" hidden>Press a box to send a request from it</span></figcaption>
</figure>`;
}
