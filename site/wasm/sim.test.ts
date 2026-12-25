import { expect, test } from "bun:test";

const wasmBytes = await Bun.file(new URL("../public/wasm/vessel-sim.wasm", import.meta.url)).arrayBuffer();

function load() {
  const mod = new WebAssembly.Module(wasmBytes);
  const instance = new WebAssembly.Instance(mod, {});
  const ex = instance.exports as Record<string, any>;
  const enc = new TextEncoder();
  function put(text: string): [number, number] {
    const bytes = enc.encode(text);
    const ptr = ex.blood_alloc(bytes.length, 16);
    new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
    return [ptr, bytes.length];
  }
  return { ex, put };
}

test("Blood wasm module has no host imports and exposes the sim API", () => {
  const mod = new WebAssembly.Module(wasmBytes);
  expect(WebAssembly.validate(wasmBytes)).toBe(true);
  expect(WebAssembly.Module.imports(mod)).toEqual([]);
  const names = WebAssembly.Module.exports(mod).map((e) => e.name);
  for (const fn of ["vessel_sim_slug", "vessel_sim_host", "vessel_sim_path", "vessel_sim_port", "vessel_sim_mix", "vessel_sim_image", "vessel_sim_hash", "vessel_sim_step", "vessel_sim_version", "vessel_sim_root", "memory", "blood_alloc"]) {
    expect(names).toContain(fn);
  }
});

test("slug, host, path, port and image validation mirror Vessel rules", () => {
  const { ex, put } = load();
  const slug = (s: string) => ex.vessel_sim_slug(...put(s));
  expect(ex.vessel_sim_version()).toBe(1);
  for (const ok of ["shop", "demo-1", "a_b", "x"]) expect(slug(ok)).toBe(0);
  for (const bad of ["", "-lead", "has space", "UPPER", "a".repeat(64), "slash/name"]) expect(slug(bad)).toBe(1);

  const host = (s: string) => ex.vessel_sim_host(...put(s));
  for (const ok of ["web.vesselops.dev", "a.b", "api-1.example.com", "x.y"]) expect(host(ok)).toBe(0);
  for (const bad of ["", "localhost", ".a.com", "a.com.", "A.com", "a..b", "a_b.com", "a-.com", "-a.com", "a".repeat(64) + ".com"]) expect(host(bad)).toBe(1);

  const path = (s: string) => ex.vessel_sim_path(...put(s));
  expect(path("/")).toBe(0);
  expect(path("/health")).toBe(0);
  expect(path("")).toBe(1);
  expect(path("health")).toBe(1);

  expect(ex.vessel_sim_port(1)).toBe(0);
  expect(ex.vessel_sim_port(65535)).toBe(0);
  expect(ex.vessel_sim_port(0)).toBe(1);
  expect(ex.vessel_sim_port(65536)).toBe(1);

  expect(ex.vessel_sim_mix(1, 0)).toBe(0);
  expect(ex.vessel_sim_mix(0, 1)).toBe(0);
  expect(ex.vessel_sim_mix(1, 1)).toBe(1);

  const image = (production: number, s: string) => ex.vessel_sim_image(production, ...put(s));
  expect(image(0, "nginx:alpine")).toBe(0);
  expect(image(1, "nginx:alpine")).toBe(1);
  expect(image(1, "ghcr.io/dvaji/web@sha256:" + "0".repeat(64))).toBe(0);
  expect(image(1, "ghcr.io/dvaji/web@sha256")).toBe(1);
});

test("FNV-1a hashing and lifecycle transitions match the documented values", () => {
  const { ex, put } = load();
  const hash = (s: string) => BigInt.asUintN(64, BigInt(ex.vessel_sim_hash(...put(s))));
  expect(hash("")).toBe(0xcbf29ce484222325n);
  expect(hash("a")).toBe(0xaf63dc4c8601ec8cn);
  expect(hash("abc")).toBe(0xe71fa2190541574bn);

  const u32 = (v: number) => Number(BigInt.asUintN(32, BigInt(v)));
  const step = (state: number, event: number) => u32(ex.vessel_sim_step(state, event));
  expect(step(0, 0)).toBe(1); // planned -> applied
  expect(step(1, 1)).toBe(2); // applied -> deploying
  expect(step(2, 2)).toBe(3); // deploying -> ready
  expect(step(2, 3)).toBe(4); // deploying -> failed
  expect(step(3, 4)).toBe(5); // ready -> rolled back
  expect(step(3, 5)).toBe(0); // reset
  expect(step(0, 4)).toBe(0xffffffff); // invalid
  expect(ex.vessel_sim_root(0x5653454c)).toBe(0x5653454c);
});
