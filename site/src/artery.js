// vesselops.dev artery: the blood vessels that run down the landing page.
// Blood moves the cells (site/artery/artery.blood → artery.wasm), WebGL2 prints them. Decoration only.

(() => {
  "use strict";

  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // ── the circulation ───────────────────────────────────────────────────────

  // One artery leaves the hero, runs down between the words and the stages, and grows capillaries
  // into the empty part of each rail. Everything is in CSS pixels of <main>, so it scrolls with it.
  const HEART = `
uniform float uTime;
float bump(float p, float at, float width) {
  float q = (p - at) / width, r = clamp(1. - q * q, 0., 1.);
  return r * r;
}
float beat(float far) {
  float p = fract(uTime / 1.5 - far / 760.);
  return bump(p, .12, .11) + .5 * bump(p, .36, .12);
}`;
  const WALL_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec4 at;   // x, y, normal
layout(location = 1) in vec4 form; // side, radius, distance from the heart, fade
uniform vec2 uView;
uniform float uTop;
out vec4 vForm;
out float vBeat;
${HEART}
void main() {
  vBeat = beat(form.z);
  float wide = form.y * (1. + .2 * vBeat) + 1.5;
  vec2 p = at.xy + at.zw * form.x * wide - vec2(0., uTop);
  gl_Position = vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., 1.);
  vForm = vec4(form.x, wide, form.zw);
}`;
  const WALL_FRAG = `#version 300 es
precision highp float;
in vec4 vForm;
in float vBeat;
uniform float uPitch, uTall;
out vec4 color;
void main() {
  // The same square dots as the ship, kept on one grid for the whole page.
  vec2 px = vec2(gl_FragCoord.x, uTall - gl_FragCoord.y);
  float across = abs(vForm.x);
  float wall = smoothstep(1. - 5. / max(vForm.y, 5.), 1., across);
  float tone = .34 + .5 * wall + .5 * vBeat;
  float side = uPitch * clamp(tone, 0., 1.);
  vec2 d = abs(fract(px / uPitch) - .5) * uPitch;
  vec2 a = clamp(.5 * side - d + .5, 0., 1.);
  float edge = (1. - smoothstep(.9, 1., across)) * vForm.w;
  vec3 ink = mix(vec3(.36, .02, .06), vec3(.80, .07, .16), clamp(.45 * wall + .6 * vBeat, 0., 1.));
  color = vec4(ink, 1.) * (a.x * a.y * edge);
}`;
  const CELL_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec4 at;   // x, y, direction
layout(location = 1) in vec2 form; // size, fade
uniform vec2 uView;
uniform float uTop, uRatio;
flat out vec2 vTurn;
flat out float vFade;
void main() {
  vec2 p = at.xy - vec2(0., uTop);
  gl_Position = vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., 1.);
  gl_PointSize = form.x * uRatio;
  vTurn = at.zw;
  vFade = form.y;
}`;
  // A red cell: a disc with a dished middle, a little longer along the stream.
  const CELL_FRAG = `#version 300 es
precision highp float;
flat in vec2 vTurn;
flat in float vFade;
out vec4 color;
void main() {
  vec2 c = gl_PointCoord * 2. - 1.;
  vec2 q = vec2(dot(c, vTurn), dot(c, vec2(-vTurn.y, vTurn.x)) * 1.22);
  float r = length(q);
  float lit = dot(c, vec2(-.5, -.62));
  float dish = smoothstep(.62, .12, r);
  vec3 blood = mix(vec3(.50, .015, .05), vec3(1., .10, .17), clamp(.55 + .6 * lit - .42 * dish, 0., 1.));
  blood = mix(blood, vec3(.97, .951, .912), smoothstep(.34, .2, length(c - vec2(-.36, -.42))) * .75);
  color = vec4(blood, 1.) * (smoothstep(1., .76, r) * vFade);
}`;

  function program(gl, vert, frag) {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) || "shader");
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || "link");
    const at = {};
    for (let i = 0; i < (gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0); i++) {
      const { name } = gl.getActiveUniform(p, i);
      at[name] = gl.getUniformLocation(p, name);
    }
    return { p, at };
  }

  const MAX_CELLS = 4096, MAX_POINTS = 8192, MAX_TUBES = 256;

  /** The vessels for the page as it is laid out now: `{ radius, taper, origin, points }` each. */
  function plumb(main, pitch) {
    const base = main.getBoundingClientRect(), W = base.width;
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left - base.left, right: r.right - base.left, top: r.top - base.top, bottom: r.bottom - base.top }; };
    const bands = [...main.querySelectorAll(".band")];
    const start = rect(main.querySelector(".hero")).bottom, end = base.height;
    const first = rect(bands[0].querySelector(".stage"));
    const gap = first.left - rect(bands[0].querySelector(".rail-copy")).right;
    // Ask the columns, not the window: while it is being resized the two can disagree.
    const wide = gap > 16;
    const radius = wide ? Math.min(8.5, gap * 0.17) : 3;
    const x = wide ? first.left - gap / 2 : 7;
    const sway = wide ? gap * 0.12 : 1.5;
    const tubes = [];

    // The trunk: in from the right edge under the hero, down, and out under the last section.
    const rough = [];
    const bend = (ax, ay, bx, by, cx, cy, dx, dy) => {
      for (let i = 0; i < 80; i++) {
        const t = i / 80, u = 1 - t;
        rough.push([u * u * u * ax + 3 * u * u * t * bx + 3 * u * t * t * cx + t * t * t * dx, u * u * u * ay + 3 * u * u * t * by + 3 * u * t * t * cy + t * t * t * dy]);
      }
    };
    const y0 = start + (wide ? 22 : 6), y1 = y0 + (wide ? 90 : 30), y2 = end - (wide ? 16 : 20);
    if (wide) {
      for (let i = 0; i < 160; i++) { const t = i / 160; rough.push([W + 20 + (x + 70 - W - 20) * t, y0 + Math.sin(t * 9) * 7 * Math.sin(t * Math.PI)]); }
      bend(x + 70, y0, x + 24, y0, x, y0 + 24, x, y1);
    } else rough.push([x, y0]);
    const line = (y) => x + (Math.sin((y - y1) / 71) * 0.65 + Math.sin((y - y1) / 173) * 0.35) * sway;
    for (let y = y1; y < y2 - 60; y += 4) rough.push([line(y), y]);
    if (wide) {
      const turn = line(y2 - 60);
      bend(turn, y2 - 60, turn, y2 - 18, turn + 20, y2, turn + 80, y2);
      rough.push([turn + 80, y2], [W + 20, y2]);
    }
    const trunk = [rough[0]];
    let left = pitch;
    for (let i = 1; i < rough.length; i++) {
      let [ax, ay] = rough[i - 1];
      const [bx, by] = rough[i];
      let d = Math.hypot(bx - ax, by - ay);
      while (d >= left) {
        ax += ((bx - ax) * left) / d; ay += ((by - ay) * left) / d;
        trunk.push([ax, ay]);
        d -= left; left = pitch;
      }
      left -= d;
    }
    tubes.push({ radius, taper: 0, origin: 0, points: trunk, loose: !wide });

    if (!wide) return tubes;
    // Capillaries, repeatable for each section so a change of height elsewhere does not redraw them.
    bands.forEach((band, b) => {
      let seed = 97 + b * 7919;
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const rail = rect(band.querySelector(".rail-copy")), last = rect(band.querySelector(".rail-copy").lastElementChild);
      const box = { left: rail.left + 4, right: x - radius, top: last.bottom + 34, bottom: rect(band).bottom - 20 };
      const grow = (px, py, angle, r, origin, depth, roof, floor) => {
        const points = [[px, py]];
        const steps = Math.round((depth === 0 ? 15 : 10 + random() * 9) * (1 - depth * 0.07));
        let bow = (random() - 0.5) * 0.09;
        for (let i = 0; i < steps; i++) {
          // Keep heading left on the whole, and turn away from the words and the section's end.
          angle += bow + (Math.PI - angle) * 0.02;
          if (py < roof + 22) angle -= 0.09;
          if (py > floor - 22) angle += 0.09;
          px += Math.cos(angle) * pitch; py += Math.sin(angle) * pitch;
          if (px < box.left || py < roof || py > floor) break;
          points.push([px, py]);
        }
        if (points.length < 4) return;
        const forks = depth < 4 && points.length > 7;
        tubes.push({ radius: r, taper: forks ? 0.22 : 0.6, origin, points });
        if (!forks) return;
        const open = 0.34 + random() * 0.3, far = origin + points.length * pitch;
        grow(px, py, angle + open, r * 0.76, far, depth + 1, roof, floor);
        grow(px, py, angle - open * (0.7 + random() * 0.5), r * 0.7, far, depth + 1, roof, floor);
      };
      const room = box.bottom - box.top;
      if (room < 130) return;
      const trees = Math.max(1, Math.min(6, Math.round(room / 380)));
      for (let i = 0; i < trees; i++) {
        const roof = box.top + (room / trees) * i, floor = roof + room / trees - 14;
        const y = roof + (floor - roof) * (0.3 + random() * 0.25);
        const k = trunk.findIndex((p, n) => n > 60 && p[1] >= y && Math.abs(p[0] - x) < 30);
        if (k > 0) grow(trunk[k][0], trunk[k][1], Math.PI - 0.35 + random() * 0.5, radius * 0.56, k * pitch, 0, roof, floor);
      }
    });
    return tubes.slice(0, MAX_TUBES);
  }

  function mountArtery(wasm) {
    const main = document.querySelector(".page-home main");
    if (!main) return;
    const canvas = document.createElement("canvas");
    canvas.className = "artery";
    canvas.setAttribute("aria-hidden", "true");
    main.prepend(canvas);
    const gl = canvas.getContext("webgl2", { antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) { canvas.remove(); return; }

    const pitch = wasm.artery_point_pitch(), cellBytes = wasm.artery_corpuscle_bytes(), tubeBytes = wasm.artery_tube_bytes();
    const alloc = (bytes) => { const p = wasm.blood_alloc(bytes, 16); if (!p) throw new Error("wasm allocator failed"); return p; };
    const cellPtr = alloc(cellBytes * MAX_CELLS), pointPtr = alloc(8 * MAX_POINTS), tubePtr = alloc(tubeBytes * MAX_TUBES);
    let cells = 0, points = 0, tubes = 0, corners = 0, walls = new Float32Array(0);

    // Lay the vessels again after the page has changed shape.
    const lay = () => {
      const plan = plumb(main, pitch), view = new DataView(wasm.memory.buffer);
      const strip = [];
      let area = 0;
      points = tubes = 0;
      for (const t of plan) {
        const count = Math.min(t.points.length, MAX_POINTS - points);
        if (count < 2) break;
        const at = tubePtr + tubes * tubeBytes;
        view.setUint32(at, points, true);
        view.setUint32(at + 4, count, true);
        [t.radius, t.taper, t.origin].forEach((v, k) => view.setFloat32(at + 8 + k * 4, v, true));
        for (let i = 0; i < count; i++) {
          const [px, py] = t.points[i], a = t.points[Math.max(0, i - 1)], b = t.points[Math.min(count - 1, i + 1)];
          view.setFloat32(pointPtr + (points + i) * 8, px, true);
          view.setFloat32(pointPtr + (points + i) * 8 + 4, py, true);
          const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d;
          // Loose ends fade out instead of being cut off.
          const tip = t.loose ? Math.min(1, i / 12, (count - 1 - i) / 12) : t.taper > 0.4 ? Math.min(1, (count - 1 - i) / 6) : 1;
          const r = t.radius * (1 - (t.taper * i) / count), far = t.origin + i * pitch;
          const one = [px, py, nx, ny, -1, r, far, tip], two = [px, py, nx, ny, 1, r, far, tip];
          // Repeated corners join the vessels into one strip.
          if (i === 0 && strip.length) strip.push(...strip.slice(-8), ...one);
          strip.push(...one, ...two);
        }
        area += count * pitch * t.radius;
        points += count;
        tubes++;
      }
      walls = new Float32Array(strip);
      corners = strip.length / 8;
      cells = Math.min(MAX_CELLS, Math.round(area * 0.05));
      if (!cells || wasm.artery_transfuse(cellPtr, cells, tubePtr, tubes, pointPtr, points)) throw new Error("no vessels");
      return plan;
    };

    const REACH = 260;
    const hand = { x: 0, y: 0, on: 0 };
    let kit = null, time = 0.2, rush = 0, last = 0, raf = 0, top = -1e6, W = 1, H = 1, dpr = 1, lost = false, stale = true, narrow = false, scrolled = window.scrollY;

    const setup = () => {
      const wall = program(gl, WALL_VERT, WALL_FRAG), cell = program(gl, CELL_VERT, CELL_FRAG);
      const make = (stride, second) => {
        const vao = gl.createVertexArray(), buffer = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, second, gl.FLOAT, false, stride, 16);
        return { vao, buffer };
      };
      kit = { wall, cell, tube: make(32, 4), flow: make(cellBytes, 2) };
      gl.bindBuffer(gl.ARRAY_BUFFER, kit.flow.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, cellBytes * MAX_CELLS, gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      stale = true;
    };

    const fit = () => {
      stale = false;
      const plan = lay();
      gl.bindBuffer(gl.ARRAY_BUFFER, kit.tube.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, walls, gl.STATIC_DRAW);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      // On a narrow screen the vessel keeps to the margin, and so does the canvas.
      narrow = plan[0].loose;
      W = narrow ? 24 : main.clientWidth;
      H = Math.min(main.clientHeight, window.innerHeight + 2 * REACH);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      top = -1e6;
    };

    const paint = (dt) => {
      if (stale) fit();
      const at = -main.getBoundingClientRect().top;
      // The canvas covers a little more than the window and only moves when that runs out.
      if (at < top + 40 || at + window.innerHeight > top + H - 40) {
        top = Math.round(Math.max(0, Math.min(main.clientHeight - H, at - REACH)) / 6) * 6;
        canvas.style.transform = `translateY(${top}px)`;
      }
      wasm.artery_circulate(cellPtr, cells, tubePtr, tubes, pointPtr, points, hand.x, hand.y + at, hand.on, rush, time, dt);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(kit.wall.p);
      gl.uniform2f(kit.wall.at.uView, W, H);
      gl.uniform1f(kit.wall.at.uTop, top);
      gl.uniform1f(kit.wall.at.uTime, time);
      gl.uniform1f(kit.wall.at.uPitch, Math.round(3 * dpr));
      gl.uniform1f(kit.wall.at.uTall, canvas.height);
      gl.bindVertexArray(kit.tube.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, corners);
      gl.useProgram(kit.cell.p);
      gl.uniform2f(kit.cell.at.uView, W, H);
      gl.uniform1f(kit.cell.at.uTop, top);
      gl.uniform1f(kit.cell.at.uRatio, dpr * (narrow ? 0.8 : 1.15));
      gl.bindVertexArray(kit.flow.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, kit.flow.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(wasm.memory.buffer, cellPtr, cellBytes * cells));
      gl.drawArrays(gl.POINTS, 0, cells);
      canvas.dataset.live = "";
    };

    // Nothing to draw while the hero fills the window or the page has scrolled past the end.
    const seen = () => { const r = main.getBoundingClientRect(), hero = main.querySelector(".hero").getBoundingClientRect(); return hero.bottom < window.innerHeight && r.bottom > 0; };
    const tick = (now) => {
      raf = 0;
      if (lost || document.hidden || calm.matches || !seen()) { last = 0; return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      time = (time + dt) % 1500;
      rush *= Math.exp(-dt * 2.2);
      paint(dt);
      raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (lost || document.hidden || raf) return;
      if (calm.matches) { if (seen()) paint(0); return; }
      raf = requestAnimationFrame(tick);
    };

    setup();
    new ResizeObserver(() => { stale = true; wake(); }).observe(main);
    window.addEventListener("scroll", () => {
      // Scrolling is exercise: the blood runs faster for a moment.
      rush = Math.min(420, rush + Math.abs(window.scrollY - scrolled) * 0.35);
      scrolled = window.scrollY;
      wake();
    }, { passive: true });
    window.addEventListener("pointermove", (event) => { hand.x = event.clientX - main.getBoundingClientRect().left; hand.y = event.clientY; hand.on = 1; }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { hand.on = 0; });
    // A release that becomes ready sends a surge down the page.
    document.addEventListener("vessel:state", (event) => { if (event.detail === 3) rush = 700; });
    document.addEventListener("visibilitychange", wake);
    calm.addEventListener("change", wake);
    canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); lost = true; delete canvas.dataset.live; });
    canvas.addEventListener("webglcontextrestored", () => { lost = false; setup(); wake(); });
    wake();
  }

  async function boot() {
    const response = await fetch(document.body.dataset.artery || "/wasm/artery.wasm");
    if (!response.ok) throw new Error(`artery.wasm: HTTP ${response.status}`);
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    mountArtery(instance.exports);
  }

  boot().catch((error) => {
    document.querySelector(".artery")?.remove();
    console.warn("vessel artery unavailable:", error);
  });
})();
