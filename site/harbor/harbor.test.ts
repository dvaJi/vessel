import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const bytes = readFileSync(join(ROOT, "site/public/wasm/harbor.wasm"));
const module = new WebAssembly.Module(bytes);

function boot() {
  const x = new WebAssembly.Instance(module, {}).exports as any;
  const side = x.harbor_side() as number;
  const cells = side * side;
  const seaPtr = x.blood_alloc(x.harbor_cell_bytes() * cells, 16) as number;
  const shipPtr = x.blood_alloc(x.harbor_ship_bytes(), 16) as number;
  const count = 600;
  const grainPtr = x.blood_alloc(x.harbor_grain_bytes() * count, 16) as number;
  // Views come after every allocation: growing the memory would detach them.
  const sea = new Float32Array(x.memory.buffer, seaPtr, cells * 4);
  const ship = new Float32Array(x.memory.buffer, shipPtr, 16);
  const grains = new Float32Array(x.memory.buffer, grainPtr, count * 6);
  const launch = () => x.harbor_launch(shipPtr, 1, seaPtr, cells) >>> 0;
  const sail = (state: number, seconds: number, force = 0) => {
    for (let i = 0; i < seconds * 60; i++) x.harbor_sail(shipPtr, 1, seaPtr, cells, state, 3, 4, i === 0 ? force : 0, 1 / 60);
  };
  return { x, sea, ship, grains, grainPtr, count, launch, sail, cells, seaPtr, shipPtr };
}
const CARGO = 4, SOLID = 6, ACTIVE = 7, ALARM = 8;

describe("Blood harbor wasm", () => {
  test("has no imports and matches the sources it was built from", () => {
    expect(WebAssembly.Module.imports(module)).toEqual([]);
    expect(bytes.length).toBeLessThan(40_000);
    const lock = readFileSync(join(ROOT, "site/harbor/harbor.lock"), "utf8").trim().split("\n");
    expect(lock.length).toBe(3);
    for (const line of lock) {
      const [hash, file] = line.split(/\s+/);
      const actual = createHash("sha256").update(readFileSync(join(ROOT, file))).digest("hex");
      expect(actual, `${file} changed: run site/harbor/build.sh`).toBe(hash);
    }
  });

  test("the gates follow vessel.policy", () => {
    const { x } = boot();
    const lanes = (role: number, production: number) => [0, 1, 2, 3, 4, 5].map((op) => x.harbor_allowed(role, op, production)).join("");
    // status, plan.create, apply, deploy, rollback, audit.list
    expect(lanes(0, 0)).toBe("100000");
    expect(lanes(1, 0)).toBe("110110");
    expect(lanes(1, 1)).toBe("100000");
    expect(lanes(2, 1)).toBe("100110");
    expect(lanes(3, 1)).toBe("111000");
    expect(lanes(4, 1)).toBe("111111");
    expect(x.harbor_allowed(9, 0, 0)).toBe(0);
    expect(x.harbor_allowed(4, 9, 0)).toBe(0);
  });

  test("a deploy lands the container, a failure or rollback lifts it off", () => {
    const h = boot();
    expect(h.launch()).toBe(0);
    h.sail(0, 3);
    expect(h.ship[CARGO]).toBeGreaterThan(2);
    expect(h.ship[SOLID]).toBeLessThan(0.05);
    h.sail(2, 3);
    expect(h.ship[CARGO]).toBe(0);
    expect(h.ship[ACTIVE]).toBeLessThan(0.05);
    h.sail(3, 2);
    expect(h.ship[ACTIVE]).toBeGreaterThan(0.95);
    h.sail(5, 4);
    expect(h.ship[CARGO]).toBeGreaterThan(6);
    expect(h.ship[ACTIVE]).toBeLessThan(0.05);
    h.sail(4, 2);
    expect(h.ship[ALARM]).toBeGreaterThan(0.95);
  });

  test("the sea tiles, answers a push and settles again", () => {
    const h = boot();
    h.launch();
    const ripple = () => { let m = 0; for (let i = 1; i < h.sea.length; i += 4) m = Math.max(m, Math.abs(h.sea[i])); return m; };
    h.sail(0, 0.5, 3);
    expect(ripple()).toBeGreaterThan(0.05);
    h.sail(0, 30);
    expect(ripple()).toBeLessThan(0.02);
    for (const v of h.sea) expect(Number.isFinite(v)).toBe(true);
    const side = h.x.harbor_side();
    let step = 0, seam = 0;
    for (let y = 0; y < side; y++) {
      seam = Math.max(seam, Math.abs(h.sea[(y * side + side - 1) * 4] - h.sea[y * side * 4]));
      for (let c = 1; c < side; c++) step = Math.max(step, Math.abs(h.sea[(y * side + c) * 4] - h.sea[(y * side + c - 1) * 4]));
    }
    expect(seam).toBeLessThanOrEqual(step * 1.1);
  });

  test("bad buffer sizes are refused", () => {
    const h = boot();
    expect(h.x.harbor_launch(h.shipPtr, 1, h.seaPtr, 10) >>> 0).toBe(1);
    expect(h.x.harbor_sail(h.shipPtr, 0, h.seaPtr, h.cells, 0, 0, 0, 0, 0.01) >>> 0).toBe(1);
  });

  test("diagram requests stay on their lines, follow the arrows and report arrivals", () => {
    const { x } = boot();
    // 0 -> 1 -> 2, and 1 -> 3 as a refusal. Stop 0 is the only way in.
    const corners = [[0, 0], [0, 100], [0, 110], [0, 150], [80, 150], [0, 110], [-60, 170]];
    const lines = [[0, 2, 0, 1, 0, 1, 100], [2, 3, 1, 2, 0, 0, 120], [5, 2, 1, 3, 1, 0, 84.85]];
    const count = x.harbor_crew() * 4, size = x.harbor_mote_bytes();
    const linePtr = x.blood_alloc(x.harbor_line_bytes() * 3, 16), pointPtr = x.blood_alloc(corners.length * 8, 16), heatPtr = x.blood_alloc(16, 16), ptr = x.blood_alloc(size * count, 16);
    expect(x.harbor_line_bytes()).toBe(28);
    const view = new DataView(x.memory.buffer);
    lines.forEach((l, i) => l.forEach((v, k) => (k < 4 ? view.setUint32(linePtr + i * 28 + k * 4, v, true) : view.setFloat32(linePtr + i * 28 + k * 4, v, true))));
    new Float32Array(x.memory.buffer, pointPtr, 14).set(corners.flat());
    const heat = new Float32Array(x.memory.buffer, heatPtr, 4).fill(0);
    const motes = new Float32Array(x.memory.buffer, ptr, (size / 4) * count);
    const ids = new Uint32Array(x.memory.buffer, ptr, (size / 4) * count);
    x.harbor_embark(ptr, count, linePtr, 3);
    const seen = new Set<number>(), warm = [0, 0, 0, 0];
    for (let f = 0; f < 3000; f++) {
      expect(x.harbor_travel(ptr, count, linePtr, 3, pointPtr, 7, heatPtr, 4, 0, 0, 0, 1 / 60) >>> 0).toBe(0);
      heat.forEach((h, i) => { warm[i] = Math.max(warm[i], h); });
      for (let m = 0; m < count; m++) {
        const at = m * (size / 4), line = ids[at + 9];
        seen.add(line);
        if (line === 0 && Math.abs(motes[at]) > 6) throw new Error("a request left its line");
        if ((line === 2) !== (motes[at + 4] === 1)) throw new Error("only the refusal is crimson");
      }
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
    expect(warm[0]).toBe(0);
    for (const i of [1, 2, 3]) expect(warm[i]).toBeGreaterThan(0.5);
    expect(x.harbor_send(ptr, count, linePtr, 3, 0, 1) >>> 0).toBe(0);
    expect(ids[9]).toBeGreaterThan(0);
    expect(x.harbor_send(ptr, count, linePtr, 3, 0, 2) >>> 0).toBe(1);
    expect(x.harbor_send(ptr, count, linePtr, 3, 99, 1) >>> 0).toBe(1);
    expect(x.harbor_travel(ptr, count, linePtr, 3, pointPtr, 4, heatPtr, 4, 0, 0, 0, 0.01) >>> 0).toBe(1);
  });

  test("the memory plot comes to rest exactly on its places", () => {
    const { x } = boot();
    const count = 400, wide = x.harbor_dot_bytes() / 4, ptr = x.blood_alloc(wide * 4 * count, 16);
    const dots = new Float32Array(x.memory.buffer, ptr, wide * count).fill(0);
    for (let i = 0; i < count; i++) dots.set([(i % 26) * 5, 250 - Math.floor(i / 26) * 5, i * 0.002], i * wide + 6);
    const run = (seconds: number, stir: number) => { for (let f = 0; f < seconds * 60; f++) x.harbor_stow(ptr, count, 60, 240, stir, 1 / 60); };
    const worst = () => { let d = 0; for (let i = 0; i < count; i++) d = Math.max(d, Math.hypot(dots[i * wide] - dots[i * wide + 6], dots[i * wide + 1] - dots[i * wide + 7])); return d; };
    run(5, 0);
    expect(worst()).toBeLessThan(0.1);
    run(0.3, 1);
    expect(worst()).toBeGreaterThan(5);
    run(5, 0);
    expect(worst()).toBeLessThan(0.1);
  });

  test("refused requests never reach the actuator", () => {
    const h = boot();
    h.x.harbor_queue(h.grainPtr, h.count);
    let refused = 0, through = 0;
    for (let i = 0; i < 1200; i++) {
      h.x.harbor_flow(h.grainPtr, h.count, 0, 1, 0, 0, 0, i / 60, 1 / 60);
      for (let g = 0; g < h.count; g++) {
        const px = h.grains[g * 6];
        if (g % 6 === 0) { if (px > 0.9) through++; }
        else {
          if (i > 300 && px > 0.66) throw new Error(`lane ${g % 6} passed the gate`);
          if (h.grains[g * 6 + 4] === 1) refused++;
        }
      }
    }
    expect(refused).toBeGreaterThan(0);
    expect(through).toBeGreaterThan(0);
  });

  test("tanks settle at their goal and the surface never leaves the scale", () => {
    const { x } = boot(), per = 40, goals = [2, 12, 96, 178];
    const tanks = x.blood_alloc(12 * 4, 16), columns = x.blood_alloc(8 * per * 4, 16);
    const t = new Float32Array(x.memory.buffer, tanks, 12), c = new Float32Array(x.memory.buffer, columns, per * 8);
    t.fill(0); c.fill(0);
    goals.forEach((g, i) => { t[i * 3 + 2] = g; });
    let moved = 0;
    for (let f = 0; f < 900; f++) {
      expect(x.harbor_pour(tanks, 4, columns, per * 4, (f * 7) % 160, f < 200 ? -200 : 0, 1 / 60)).toBe(0);
      for (let i = 0; i < 4; i++) for (let k = 0; k < per; k++) { const h = Math.abs(c[(i * per + k) * 2]); if (!(h <= t[i * 3] * 0.35 + 0.001)) throw new Error(`wave of ${h} on ${t[i * 3]}`); moved = Math.max(moved, h); }
    }
    expect(moved).toBeGreaterThan(3);
    goals.forEach((g, i) => expect(Math.abs(t[i * 3] - g)).toBeLessThan(0.5));
    expect(x.harbor_pour(tanks, 4, columns, per * 4 - 1, 0, 0, 1 / 60)).toBe(1);
  });

  test("a pipe passes exactly its rate, keeps every streak inside, and moves them for the pointer", () => {
    const { x } = boot();
    const pipes = x.blood_alloc(28 * 2, 16), streaks = x.blood_alloc(24 * 192 * 2, 16);
    const p = new Float32Array(x.memory.buffer, pipes, 14), s = new Float32Array(x.memory.buffer, streaks, 6 * 384);
    p.fill(0); s.fill(0);
    p.set([700, 90, 41, 230], 0); p.set([700, 90, 17, 230], 7);
    for (let f = 0; f < 3000; f++) {
      expect(x.harbor_rush(pipes, 2, streaks, 384, f < 1500 ? 2 : 0, 200, 45, 1 / 60)).toBe(0);
      for (let k = 0; k < 384; k++) if (s[k * 6 + 5] > 0 && !(s[k * 6 + 1] >= 3 && s[k * 6 + 1] <= 87)) throw new Error(`streak ${k} left the pipe at ${s[k * 6 + 1]}`);
    }
    // 50 seconds, less the way to the middle.
    expect(Math.abs(p[6] - 41 * 48.4)).toBeLessThan(12);
    expect(Math.abs(p[13] - 17 * 48.4)).toBeLessThan(8);
    expect(x.harbor_rush(pipes, 2, streaks, 383, 2, 0, 0, 1 / 60)).toBe(1);
  });
});
