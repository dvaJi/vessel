import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const bytes = readFileSync(join(ROOT, "site/public/wasm/artery.wasm"));
const module = new WebAssembly.Module(bytes);
const wasm = () => new WebAssembly.Instance(module, {}).exports as any;

describe("Blood artery wasm", () => {
  test("has no imports and matches the source it was built from", () => {
    expect(WebAssembly.Module.imports(module)).toEqual([]);
    expect(bytes.length).toBeLessThan(16_000);
    const lock = readFileSync(join(ROOT, "site/artery/artery.lock"), "utf8").trim().split("\n");
    expect(lock.length).toBe(2);
    for (const line of lock) {
      const [hash, file] = line.split(/\s+/);
      expect(createHash("sha256").update(readFileSync(join(ROOT, file))).digest("hex"), `${file} changed: run site/artery/build.sh`).toBe(hash);
    }
  });

  test("cells stay inside their vessels, move forward and start again", () => {
    const x = wasm(), pitch = x.artery_point_pitch(), count = 300, tb = x.artery_tube_bytes(), cb = x.artery_corpuscle_bytes();
    const cells = x.blood_alloc(cb * count, 16), tubes = x.blood_alloc(tb * 2, 16), points = x.blood_alloc(8 * 60, 16);
    const v = new DataView(x.memory.buffer);
    for (let i = 0; i < 60; i++) { v.setFloat32(points + i * 8, i < 40 ? 100 : 100 - (i - 40) * pitch, true); v.setFloat32(points + i * 8 + 4, i < 40 ? i * pitch : 120, true); }
    const tube = (k: number, first: number, n: number, r: number) => { v.setUint32(tubes + k * tb, first, true); v.setUint32(tubes + k * tb + 4, n, true); [r, 0, k * 120].forEach((f, j) => v.setFloat32(tubes + k * tb + 8 + j * 4, f, true)); };
    tube(0, 0, 40, 8);
    tube(1, 40, 20, 4);
    expect(x.artery_transfuse(cells, count, tubes, 2, points, 60)).toBe(0);
    const at = (i: number) => new Float32Array(x.memory.buffer, cells + i * cb, cb / 4);
    const side = Array.from({ length: count }, (_, i) => new Uint32Array(x.memory.buffer, cells + i * cb, cb / 4)[10]);
    expect(side.filter((t) => t === 1).length).toBeGreaterThan(30);
    let again = 0;
    for (let f = 0; f < 600; f++) {
      const before = Array.from({ length: count }, (_, i) => at(i)[6]);
      expect(x.artery_circulate(cells, count, tubes, 2, points, 60, 104, 90, f % 2, 0, f / 60, 1 / 60)).toBe(0);
      for (let i = 0; i < count; i++) {
        const c = at(i), off = side[i] ? Math.abs(c[1] - 120) : Math.abs(c[0] - 100);
        if (off > (side[i] ? 4 : 8) * 1.21) throw new Error(`cell ${i} left its vessel by ${off}`);
        if (c[6] < before[i]) again++;
      }
    }
    expect(again).toBeGreaterThan(count);
    tube(1, 40, 21, 4);
    expect(x.artery_circulate(cells, count, tubes, 2, points, 60, 0, 0, 0, 0, 0, 1 / 60)).toBe(1);
  });
});
