// vesselops.dev exhibits: a halftone cargo ship and the request gates, printed with WebGL2.
// Every position on screen comes from Blood: site/harbor/harbor.blood compiled to harbor.wasm.
// On docs pages it runs the traffic on the diagrams and the memory plot. Loaded only where needed. Without WebGL2 or WebAssembly the still images stay in place.

(() => {
  "use strict";

  const stages = document.querySelectorAll("[data-exhibit]");
  if (!stages.length) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // ── shaders ───────────────────────────────────────────────────────────────

  const FULL = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

  // One texel per printed dot: r = how much ink, g = paper (0) or crimson (1).
  const SCENE = `#version 300 es
precision highp float;
uniform vec2 uCells, uShift;
uniform vec3 uEye, uAim;
uniform float uZoom, uLeft, uBleed;
uniform vec4 uShip[4];
uniform sampler2D uSea;
out vec4 o;

const float TILE = 30.;
const vec3 MOON = normalize(vec3(-.43, .115, -1.));
const vec3 KEY = normalize(vec3(.42, .62, .66));

float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// ── water ──
float sea(vec2 p) {
  vec4 s = texture(uSea, p / TILE + .5);
  vec2 q = abs(p) / (TILE * .5);
  return s.r + s.g * step(max(q.x, q.y), 1.);
}
float sail(vec3 ro, vec3 rd) {
  if (rd.y > -.004) return -1.;
  float a = max(0., (.75 - ro.y) / rd.y), b = (-.75 - ro.y) / rd.y;
  if (a > 60.) return -ro.y / rd.y;
  float t = a, last = a;
  for (int i = 0; i < 22; i++) {
    t = mix(a, b, float(i + 1) / 22.);
    vec3 p = ro + rd * t;
    if (p.y < sea(p.xz)) break;
    last = t;
  }
  for (int i = 0; i < 5; i++) {
    float m = .5 * (last + t);
    vec3 p = ro + rd * m;
    if (p.y < sea(p.xz)) t = m; else last = m;
  }
  return t;
}

// ── ship ──
float box(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.);
}
vec3 aboard(vec3 p) {
  p.y -= uShip[0].x;
  float a = uShip[0].y, b = -uShip[0].z;
  p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xy;
  p.yz = mat2(cos(b), -sin(b), sin(b), cos(b)) * p.yz;
  return p;
}
const vec3 CRATE = vec3(.74, .46, .92);
vec3 slotNew(vec3 p) { return p - vec3(.98 + uShip[1].y * uShip[1].x, 1.04 + uShip[1].x, 0.); }
vec3 slotOld(vec3 p) { return p - vec3(-.74, 1.04, 0.); }

float beam(float x, float y) {
  float bow = smoothstep(2.3, 5.75, x);
  return (1.22 + .1 * y) * (1. - .97 * bow * bow) * (1. - .16 * smoothstep(-4.4, -5.5, x));
}
// x = distance; y = part: 1 hull, 2 house, 3 cargo, 4 old release, 5 new release, 6 crane
vec2 ship(vec3 p) {
  float deck = .55 + .42 * smoothstep(3.2, 5.4, p.x);
  float lean = p.x - .22 * max(p.y, 0.);
  float d = max(max(abs(p.z) - beam(lean, p.y), max(p.y - deck, -p.y - .9)), max(lean - 5.4, -p.x - 5.5)) * .72;
  vec2 r = vec2(d, 1.);
  d = box(p - vec3(-4.25, 1.35, 0.), vec3(.52, .85, .92));
  d = min(d, box(p - vec3(-4.12, 2.12, 0.), vec3(.42, .16, 1.24)));
  d = min(d, box(p - vec3(-5.05, 1.1, 0.), vec3(.2, .85, .3)));
  d = min(d, box(p - vec3(-4.25, 2.8, 0.), vec3(.045, .6, .045)));
  d = min(d, box(p - vec3(4.75, 1.45, 0.), vec3(.045, .6, .045)));
  if (d < r.x) r = vec2(d, 2.);
  // Two ordinary bays, three rows across, stacked unevenly.
  float bay = p.x < .1 ? -2.44 : 2.68;
  float row = clamp(floor(p.z / .62 + .5), -1., 1.);
  float high = bay < 0. ? 2. + step(.5, row) - step(row, -.5) : 1. + step(abs(row), .5);
  float tier = clamp(floor((p.y - .56) / .58), 0., high - 1.);
  // Neighbouring stacks differ in height, so a full step could jump past the next one.
  d = box(p - vec3(bay, .85 + tier * .58, row * .62), vec3(.72, .275, .295)) * .6;
  if (d < r.x) r = vec2(d, 3.);
  d = box(slotOld(p), CRATE);
  if (d < r.x) r = vec2(d, 4.);
  vec3 q = slotNew(p);
  d = box(q, CRATE);
  if (d < r.x) r = vec2(d, 5.);
  if (uShip[3].w < .5) {
    d = box(q - vec3(0., .62, 0.), vec3(.5, .05, .1));
    d = min(d, box(q - vec3(0., 9.6, 0.), vec3(.03, 9., .03)));
    if (d < r.x) r = vec2(d, 6.);
  }
  return r;
}
vec3 facing(vec3 p) {
  vec2 e = vec2(.004, -.004);
  return normalize(e.xyy * ship(p + e.xyy).x + e.yyx * ship(p + e.yyx).x + e.yxy * ship(p + e.yxy).x + e.xxx * ship(p + e.xxx).x);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uCells) / uCells.y + uShift;
  vec3 f = normalize(uAim - uEye), s = normalize(cross(f, vec3(0, 1, 0))), u = cross(s, f);
  vec3 rd = normalize(f * uZoom + s * uv.x + u * uv.y), ro = uEye;
  float time = uShip[0].w, tone = 0., red = 0.;

  // Night: a few stars and a low moon.
  if (rd.y > -.01) {
    vec2 at = floor(gl_FragCoord.xy);
    float star = hash(at + 3.);
    tone = star > .9965 ? .16 + .5 * hash(at + 9.) : 0.;
    // Placed by perspective, drawn on the picture plane, so it stays round off centre.
    vec3 c3 = vec3(dot(MOON, s), dot(MOON, u), dot(MOON, f));
    vec2 m = (uv - c3.xy / c3.z * uZoom) / (.125 * uZoom);
    float r = length(m);
    if (r < 1. && c3.z > 0.) {
      vec3 n = vec3(m, sqrt(1. - r * r));
      float maria = noise(m * 2.3 + 4.) * .62 + noise(m * 5.1) * .28 + noise(m * 13.) * .1;
      float pit = 0.;
      for (int i = 0; i < 5; i++) {
        float k = float(i);
        vec2 c = vec2(sin(k * 2.4 + .5), cos(k * 2.4 + .5)) * (.2 + .13 * k);
        float q = length(m - c) / (.09 + .035 * mod(k, 3.));
        pit += smoothstep(1.3, 1., q) * (smoothstep(.62, 1., q) * .5 - .2);
      }
      tone = clamp(dot(n, normalize(vec3(.62, .42, .66))) * (.38 + .72 * maria) + pit, .03, 1.);
    }
  }

  float t = sail(ro, rd);
  if (t > 0.) {
    vec3 p = ro + rd * t;
    float e = .16 + t * .012;
    float h = sea(p.xz);
    vec3 n = normalize(vec3(h - sea(p.xz + vec2(e, 0.)), e * .8, h - sea(p.xz + vec2(0., e))));
    vec3 r = reflect(rd, n);
    float far = exp(-t * .022);
    float glance = pow(1. - max(0., dot(n, -rd)), 3.);
    float path = exp(-pow((r.x / max(.05, -r.z) + .34) * 3.4, 2.)) * step(r.z, 0.);
    float grit = noise(p.xz * 5. + time * .4);
    tone = .035 + .20 * glance * far + .16 * smoothstep(.05, .34, h) * far;
    tone += path * smoothstep(.02, .5, r.y) * smoothstep(.95, .35, r.y) * (.25 + .8 * grit) * .85;
    // Foam where the hull meets the water, and on anything stirred hard.
    vec3 q = aboard(p);
    float gap = max(abs(q.z) - beam(q.x, 0.), abs(q.x) - 5.5);
    float hullFoam = smoothstep(.55, .0, gap) * (.25 + .75 * noise(p.xz * 7. - time)) * .75;
    vec4 cell = texture(uSea, p.xz / TILE + .5);
    vec2 inside = abs(p.xz) / (TILE * .5);
    float stirred = smoothstep(.03, .24, abs(cell.g)) * step(max(inside.x, inside.y), 1.);
    tone += hullFoam + stirred * .78;
    // Blood seeps out from the hull and thins with distance; whatever stirs the sea brings up more.
    // The brightest glints stay paper, which is what makes the rest look wet.
    float curl = noise(p.xz * .42 + vec2(time * .05, -time * .08)) * .65 + noise(p.xz * 1.3 - time * .11) * .35;
    float bleed = smoothstep(uBleed, 0., gap + (curl - .5) * 6.5);
    tone += bleed * (.10 + .22 * curl);
    float splash = smoothstep(.06, .32, stirred);
    red = max(bleed * (1. - .85 * smoothstep(.8, 1.05, tone)), splash);
    tone = mix(tone, min(tone, .55 + .33 * curl), splash);
    // The route: once the edge is applied, a glossy liquid blood lane runs out from the bow.
    float lane = smoothstep(.2, .1, abs(p.z)) * step(5.9, p.x) * step(p.x, 6. + 40. * uShip[2].y);
    lane *= step(.45, fract(p.x * .7 - time * .9)) * step(.01, uShip[2].y);
    tone = max(tone, lane * .95);
    red = max(red, lane);
  } else t = 1e4;

  // The ship, inside its bounds only.
  vec3 lo = (vec3(-6.4, -1.4, -2.2) - ro) / rd, hi = (vec3(6.4, 14., 2.2) - ro) / rd;
  vec3 a = min(lo, hi), b = max(lo, hi);
  float near = max(max(a.x, a.y), max(a.z, 0.)), out_ = min(min(b.x, b.y), b.z);
  if (near < out_) {
    float d = near;
    vec2 hit = vec2(1.);
    for (int i = 0; i < 96; i++) {
      hit = ship(aboard(ro + rd * d));
      if (hit.x < .004 || d > out_ || d > t) break;
      d += hit.x;
    }
    if (hit.x < .02 && d < min(out_, t)) {
      vec3 p = aboard(ro + rd * d), n = facing(p);
      float lit = max(0., dot(n, KEY));
      float rim = pow(1. - max(0., dot(n, -rd)), 3.);
      tone = .07 + .62 * lit + .30 * rim;
      red = 0.;
      if (hit.y < 1.5) {
        tone = .16 + .42 * lit + .25 * rim;
        if (p.y < .02) { red = 1.; tone = .3 + .6 * lit; }
        if (abs(p.y - .05) < .03) tone = .85;
        tone *= .86 + .14 * step(.06, fract(p.x * .9));
      } else if (hit.y < 2.5) {
        tone = .16 + .8 * lit + .3 * rim;
        bool pane = abs(p.y - 2.13) < .085 && fract(p.z * 3.1) > .22;
        bool port = p.y < 1.9 && abs(fract(p.y * 2.1) - .5) < .14 && fract(p.z * 2.6 + p.x * 2.6) > .55;
        if ((pane || port) && p.x > -4.8) tone = .04;
        if (p.x < -4.84 && p.y > 1.5 && p.y < 1.75) { red = 1.; tone = .9; }
      } else if (hit.y < 3.5) {
        float shade = hash(floor(vec2(p.y / .58 - .95, p.z / .62 + .5)) + step(0., p.x) * 7.);
        tone = (.2 + .62 * lit) * (.6 + .5 * shade) + .15 * rim;
        tone *= .72 + .28 * step(.35, fract(p.x * 9.));
      } else if (hit.y < 5.5) {
        bool fresh = hit.y > 4.5;
        float on = fresh ? uShip[1].w : 1. - uShip[1].w;
        vec3 q = fresh ? slotNew(p) : slotOld(p);
        float rib = abs(n.y) > .5 ? 1. : .68 + .32 * step(.38, fract((abs(n.x) > .5 ? q.z : q.x) * 6.));
        vec3 edge = abs(q) / CRATE;
        float frame = max(max(min(edge.x, edge.y), min(edge.y, edge.z)), min(edge.x, edge.z));
        tone = (.2 + .8 * lit) * rib + .2 * rim;
        if (frame > .93) tone = max(tone, .75);
        red = step(.5, on);
      } else tone = .8;
    }
  }

  vec2 v = gl_FragCoord.xy / uCells;
  float edge = smoothstep(0., .16, v.y) * smoothstep(0., .14, 1. - v.y) * smoothstep(0., .04, 1. - v.x);
  edge *= mix(1., smoothstep(0., 1., clamp((v.x - .06) / uLeft, 0., 1.)), step(.001, uLeft));
  o = vec4(clamp(tone, 0., 1.) * edge, red, 0., 1.);
}`;

  // Print the picture: a square of ink per texel, its size set by the tone.
  const PRINT = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform float uPitch, uTall;
out vec4 o;
const vec3 GROUND = vec3(10. / 255.), PAPER = vec3(.93, .915, .88), CRIMSON = vec3(.95, .06, .145);
float bayer(ivec2 p) {
  int x = p.x & 3, y = p.y & 3, q = x ^ y;
  return (float(((q & 1) << 3) | ((y & 1) << 2) | (q & 2) | ((y & 2) >> 1)) + .5) / 16.;
}
void main() {
  vec2 px = gl_FragCoord.xy;
  ivec2 at = ivec2(px / uPitch);
  vec4 s = texelFetch(uScene, at, 0);
  float b = bayer(at);
  float side = uPitch * clamp(s.r * 1.12 + (b - .5) * .62, 0., 1.) * step(.012, s.r) * step(b * .34, s.r);
  vec2 d = abs(px - (vec2(at) + .5) * uPitch);
  vec2 a = clamp(.5 * side - d + .5, 0., min(1., side));
  vec3 ruby = mix(CRIMSON * (.58 + .46 * s.r), PAPER, smoothstep(.86, 1.0, s.r) * .55);
  // Two inks, never mixed: where blood thins out, fewer of the dots are red.
  vec3 ink = mix(PAPER * (.5 + .5 * s.r), ruby, step(fract(b * 7.3 + .11), s.g - .004));
  o = vec4(mix(GROUND, ink, a.x * a.y), 1.);
}`;

  // x, y, direction, ink and fade lead every struct, so grains, requests and cargo share one shader.
  const SPECKS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 at;
layout(location = 1) in vec2 v;
layout(location = 2) in vec2 mark;
uniform vec2 uSheet;
uniform float uDot, uTrail;
out vec2 vMark;
void main() {
  float back = float(gl_InstanceID);
  vec2 p = (at - v * back * uTrail) / uSheet;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
  gl_PointSize = uDot * (1. - back * .15);
  vMark = vec2(mark.x, clamp(mark.y, 0., 1.) * (1. - back * .3));
}`;
  const DOT = `#version 300 es
precision highp float;
in vec2 vMark;
out vec4 o;
const vec3 PAPER = vec3(.96, .945, .91), OXBLOOD = vec3(.34, .018, .055), CRIMSON = vec3(.97, .05, .13);
// A wet drop: a curved ruby surface with one sharp paper highlight.
void main() {
  vec2 c = gl_PointCoord * 2. - 1.;
  float r2 = dot(c, c);
  if (r2 > 1.) discard;
  float z = sqrt(max(0., 1. - r2));
  vec3 n = vec3(c.x, -c.y, z);
  float lit = max(0., dot(n, normalize(vec3(-.5, .62, .6))));
  float spec = pow(max(0., dot(n, normalize(vec3(-.42, .56, .71)))), 14.);
  float edge = smoothstep(1., .68, r2);
  vec3 fluid = mix(OXBLOOD, CRIMSON, .38 + .62 * lit);
  fluid = mix(fluid, PAPER, smoothstep(.25, .9, spec) * .95);
  vec3 neutral = PAPER * (.62 + .38 * lit);
  vec3 col = vMark.x < .25 ? fluid : (vMark.x < .75 ? PAPER * (.52 + .48 * z) : neutral);
  float a = vMark.y * edge;
  o = vec4(col * a, a);
}`;

  // Liquid: every grain adds a soft blob to a height field, then the field is cut off, lit and inked.
  // Red holds blood, green holds what a gate refused and drained.
  const BLOB = `#version 300 es
precision highp float;
in vec2 vMark;
out vec4 o;
void main() {
  vec2 c = gl_PointCoord * 2. - 1.;
  float q = max(0., 1. - dot(c, c));
  float d = q * q * .62 * vMark.y;
  o = vec4(vMark.x < .5 ? vec2(d, 0.) : vec2(0., d), 0., 1.);
}`;
  const FILM = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform vec2 uFull;
out vec4 o;
const vec3 PAPER = vec3(.97, .951, .912);
float deep(vec2 uv) { vec2 s = texture(uField, uv).rg; return s.r + s.g; }
void main() {
  vec2 uv = gl_FragCoord.xy / uFull, e = 1. / vec2(textureSize(uField, 0));
  vec2 s = texture(uField, uv).rg;
  float d = s.r + s.g, wet = smoothstep(.2, .34, d);
  if (wet <= 0.) discard;
  vec2 slope = vec2(deep(uv - vec2(e.x, 0.)) - deep(uv + vec2(e.x, 0.)), deep(uv - vec2(0., e.y)) - deep(uv + vec2(0., e.y)));
  vec3 n = normalize(vec3(slope * 2.6, .34 + .5 * d));
  float sun = max(0., dot(n, normalize(vec3(-.5, .72, .48))));
  float spec = smoothstep(.93, .995, dot(n, normalize(vec3(-.36, .58, .73))));
  vec3 blood = mix(vec3(.42, .012, .045), vec3(1., .07, .15), .25 + .75 * sun);
  vec3 pale = PAPER * (.42 + .5 * sun);
  vec3 ink = mix(mix(pale, blood, smoothstep(.35, .65, s.r / max(d, .001))), PAPER, spec * .85);
  o = vec4(ink, 1.) * wet;
}`;

  /** The liquid pass for one context: `draw(points, dpr)` where `points` draws the grains. */
  function liquid(gl) {
    const blob = link(gl, SPECKS, BLOB), film = link(gl, FULL, FILM);
    const field = texture(gl, gl.LINEAR, gl.CLAMP_TO_EDGE), target = gl.createFramebuffer(), empty = gl.createVertexArray();
    let wide = 0, tall = 0;
    return (w, h, dpr, points) => {
      const cut = dpr > 1.4 ? 2 : 1, fw = Math.ceil(w / cut), fh = Math.ceil(h / cut);
      gl.bindTexture(gl.TEXTURE_2D, field);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      if (fw !== wide || fh !== tall) {
        wide = fw; tall = fh;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, field, 0);
      }
      gl.viewport(0, 0, fw, fh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(blob.program);
      points(blob.at, dpr / cut);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(film.program);
      gl.uniform2f(film.at.uFull, w, h);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }

  // ── helpers ───────────────────────────────────────────────────────────────

  function link(gl, vertex, fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) || "shader");
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) || "link");
    const at = {};
    const total = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < total; i++) {
      const name = gl.getActiveUniform(program, i).name.replace("[0]", "");
      at[name] = gl.getUniformLocation(program, name);
    }
    return { program, at };
  }

  function texture(gl, filter, wrap) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }

  /**
   * Runs an exhibit only while it can be seen. `exhibit.setup(gl)` returns `{ resize, frame }`;
   * `frame(dt)` steps the simulation and draws. Under reduced motion one still is drawn, and
   * again whenever something changes. A lost context is set up again when it comes back.
   */
  function run(stage, canvas, setup) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) return null;
    let show = setup(gl);
    let visible = false, handle = 0, last = 0, lost = false;
    let slow = 0, seen = 0, coarse = 0;

    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      show.resize(w, h, dpr, coarse);
    };
    const paint = (dt) => { show.frame(dt); stage.dataset.live = ""; };
    const tick = (now) => {
      handle = 0;
      if (!visible || lost || document.hidden || calm.matches) return;
      const gap = last ? now - last : 16.7;
      last = now;
      paint(Math.min(0.05, gap / 1000));
      // Too slow for two half-second windows in a row: print fewer, larger dots.
      seen++;
      if (gap > 27) slow++;
      if (seen === 40) {
        if (slow > 24 && coarse < 3) { coarse++; fit(); }
        seen = slow = 0;
      }
      handle = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!visible || lost || document.hidden) return;
      if (calm.matches) { fit(); show.settle(); paint(0); return; }
      if (!handle) { last = 0; fit(); handle = requestAnimationFrame(tick); }
    };
    new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; wake(); }, { rootMargin: "80px" }).observe(canvas);
    new ResizeObserver(() => { if (!lost) { fit(); if (calm.matches && visible) paint(0); } }).observe(canvas);
    document.addEventListener("visibilitychange", wake);
    calm.addEventListener("change", wake);
    canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); lost = true; delete stage.dataset.live; });
    canvas.addEventListener("webglcontextrestored", () => { show = setup(gl); lost = false; wake(); });
    return { wake };
  }

  // ── the ship ──────────────────────────────────────────────────────────────

  const VIEWS = {
    hero: { eye: [5.2, 2.7, 12.5], aim: [0.1, 1.5, 0], zoom: 1.34, shift: -0.45, left: 0.62, dot: 2.5, bleed: 9 },
    deploy: { eye: [4.6, 3.1, 11.5], aim: [0.1, 1.9, 0], zoom: 1.86, shift: 0, left: 0, dot: 2.5, bleed: 5 },
  };

  function shipExhibit(stage, canvas, wasm) {
    const view = VIEWS[stage.dataset.exhibit];
    const side = wasm.harbor_side(), cells = side * side;
    const seaPtr = wasm.blood_alloc(wasm.harbor_cell_bytes() * cells, 16);
    const shipPtr = wasm.blood_alloc(wasm.harbor_ship_bytes(), 16);
    if (!seaPtr || !shipPtr) throw new Error("wasm allocator failed");
    // Made fresh for each use: another exhibit's allocation may have grown the memory.
    const sea = () => new Float32Array(wasm.memory.buffer, seaPtr, cells * 4);
    const ship = () => new Float32Array(wasm.memory.buffer, shipPtr, 16);
    wasm.harbor_launch(shipPtr, 1, seaPtr, cells);
    let state = stage.dataset.exhibit === "hero" ? 3 : 0;
    let push = null, wide = 1, tall = 1, sway = 0, swayGoal = 0;
    const step = (dt) => {
      const p = push;
      push = null;
      wasm.harbor_sail(shipPtr, 1, seaPtr, cells, state, p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : 0, dt);
    };
    const settle = () => { for (let i = 0; i < 240; i++) step(1 / 60); };
    settle();

    const camera = () => {
      const narrow = canvas.clientWidth < 700;
      const eye = [view.eye[0] + sway * 1.3, view.eye[1], view.eye[2]];
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      // The hull is about 11.5 units long: zoom out until it fits a narrow plate.
      const zoom = Math.min(view.zoom, aspect * (narrow || !view.left ? 1.04 : 0.72));
      return { eye, aim: view.aim, zoom, shift: narrow ? 0 : view.shift, left: narrow ? 0 : view.left };
    };

    // Where a pointer meets the water, in world units.
    const cast = (event) => {
      const r = canvas.getBoundingClientRect();
      const c = camera();
      const x = (event.clientX - r.left - r.width / 2) / r.height + c.shift, y = -(event.clientY - r.top - r.height / 2) / r.height;
      const norm = (v) => { const l = Math.hypot(...v); return v.map((n) => n / l); };
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const f = norm(c.aim.map((v, i) => v - c.eye[i])), s = norm(cross(f, [0, 1, 0])), u = cross(s, f);
      const d = f.map((v, i) => v * c.zoom + s[i] * x + u[i] * y);
      if (d[1] > -0.01) return null;
      const t = -c.eye[1] / d[1];
      const at = [c.eye[0] + d[0] * t, c.eye[2] + d[2] * t];
      return Math.abs(at[0]) < 14 && Math.abs(at[1]) < 14 ? at : null;
    };
    const area = stage.closest("[data-stir]") || canvas;
    area.addEventListener("pointermove", (event) => {
      if (calm.matches) return;
      const r = canvas.getBoundingClientRect();
      swayGoal = Math.max(-1, Math.min(1, ((event.clientX - r.left) / r.width) * 2 - 1));
      const at = cast(event);
      if (at && !push) push = [at[0], at[1], Math.min(0.9, 0.12 + Math.hypot(event.movementX, event.movementY) * 0.03)];
    }, { passive: true });
    area.addEventListener("pointerdown", (event) => {
      if (calm.matches || (event.target instanceof Element && event.target.closest("a, button, input, label"))) return;
      const at = cast(event);
      if (at) push = [at[0], at[1], 3];
    }, { passive: true });

    const loop = run(stage, canvas, (gl) => {
      const scene = link(gl, FULL, SCENE), print = link(gl, FULL, PRINT);
      gl.bindVertexArray(gl.createVertexArray());
      const seaTexture = texture(gl, gl.LINEAR, gl.REPEAT);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, side, side);
      const plate = texture(gl, gl.NEAREST, gl.CLAMP_TO_EDGE);
      const target = gl.createFramebuffer();
      let pitch = 3;
      return {
        settle,
        resize(w, h, dpr, coarse) {
          pitch = Math.max(2, Math.round((view.dot + coarse) * dpr));
          wide = Math.ceil(w / pitch);
          tall = Math.ceil(h / pitch);
          gl.bindTexture(gl.TEXTURE_2D, plate);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, wide, tall, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, target);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, plate, 0);
        },
        frame(dt) {
          if (dt) { step(dt); sway += (swayGoal - sway) * Math.min(1, dt * 1.6); }
          const c = camera();
          gl.bindTexture(gl.TEXTURE_2D, seaTexture);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, side, side, gl.RGBA, gl.FLOAT, sea());
          gl.bindFramebuffer(gl.FRAMEBUFFER, target);
          gl.viewport(0, 0, wide, tall);
          gl.useProgram(scene.program);
          gl.uniform2f(scene.at.uCells, wide, tall);
          gl.uniform2f(scene.at.uShift, c.shift, 0);
          gl.uniform3f(scene.at.uEye, ...c.eye);
          gl.uniform3f(scene.at.uAim, ...c.aim);
          gl.uniform1f(scene.at.uZoom, c.zoom);
          gl.uniform1f(scene.at.uLeft, c.left);
          gl.uniform1f(scene.at.uBleed, view.bleed);
          gl.uniform4fv(scene.at.uShip, ship());
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.bindTexture(gl.TEXTURE_2D, plate);
          gl.useProgram(print.program);
          gl.uniform1f(print.at.uPitch, pitch);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
      };
    });
    if (!loop) return;
    if (stage.dataset.exhibit === "deploy") {
      // app.js announces each state that vessel_sim_step returns.
      document.addEventListener("vessel:state", (event) => { state = event.detail; if (calm.matches) loop.wake(); });
      state = Number(document.documentElement.dataset.vesselState || 0);
    }
  }

  // ── the gates ─────────────────────────────────────────────────────────────

  const LANES = 6;
  const GATES = [0.06, 0.33, 0.6, 0.87];

  function gateExhibit(stage, canvas, wasm) {
    const per = window.innerWidth < 700 ? 110 : 220;
    const count = per * LANES, bytes = wasm.harbor_grain_bytes();
    const ptr = wasm.blood_alloc(bytes * count, 16);
    if (!ptr) throw new Error("wasm allocator failed");
    const grains = () => new Float32Array(wasm.memory.buffer, ptr, (bytes / 4) * count);
    wasm.harbor_queue(ptr, count);
    let role = 1, production = 0, time = 0, dirty = true;
    const hand = { x: 0, y: 0, on: 0 };
    const flow = (dt) => { time += dt; wasm.harbor_flow(ptr, count, role, production, hand.x, hand.y, hand.on, time, dt); };
    const settle = () => { for (let i = 0; i < 360; i++) flow(1 / 60); };
    settle();

    const rows = stage.querySelectorAll("[data-lane]");
    const summary = document.getElementById("gate-summary");
    const loopRef = { wake() {} };
    const choose = () => {
      const passed = [];
      rows.forEach((row, lane) => {
        const open = wasm.harbor_allowed(role, lane, production) === 1;
        if (open) passed.push(row.dataset.lane);
        row.dataset.open = open ? "yes" : "no";
        row.querySelector("[data-verdict]").textContent = open ? "allowed" : "forbidden";
      });
      const name = document.querySelector(`[data-role="${role}"]`)?.textContent.trim() || "";
      if (summary) summary.textContent = `${name} in ${production ? "production" : "staging"} may call ${passed.join(", ")}.`;
      // The still shows the first role in staging; it must not contradict another one.
      stage.toggleAttribute("data-stale", role !== 1 || production !== 0);
      dirty = true;
      if (calm.matches) loopRef.wake();
    };
    for (const button of document.querySelectorAll("[data-role]")) {
      button.addEventListener("click", () => { role = Number(button.dataset.role); choose(); });
    }
    for (const input of document.querySelectorAll('input[name="gate-env"]')) {
      input.addEventListener("change", () => { production = document.querySelector('input[name="gate-env"]:checked')?.value === "production" ? 1 : 0; choose(); });
    }
    canvas.addEventListener("pointermove", (event) => {
      const r = canvas.getBoundingClientRect();
      hand.x = (event.clientX - r.left) / r.width;
      hand.y = (event.clientY - r.top) / r.height;
      hand.on = 1;
    }, { passive: true });
    canvas.addEventListener("pointerleave", () => { hand.on = 0; });

    // Pillars of dots with an opening per lane. Only the policy gate ever closes one.
    const pillars = (w, h, pitch) => {
      const out = [];
      const tall = Math.floor(h / pitch);
      GATES.forEach((x, gate) => {
        for (let j = 0; j < tall; j++) {
          const y = (j + 0.5) / tall, lane = Math.min(LANES - 1, Math.floor(y * LANES));
          const mouth = Math.abs(y - (lane + 0.5) / LANES) < 0.047;
          const shut = gate === 2 && wasm.harbor_allowed(role, lane, production) !== 1;
          if (mouth && !shut) continue;
          for (let i = 0; i < 4; i++) {
            const shade = mouth ? 1 : [0.85, 0.5, 0.3, 0.16][i] * ((i + j) % 2 ? 1 : 0.7);
            out.push(x + ((i - 1.5) * pitch) / w, y, 0, 0, mouth ? 1 : 0.5, shade);
          }
        }
      });
      return new Float32Array(out);
    };

    choose();
    const loop = run(stage, canvas, (gl) => {
      const ink = link(gl, SPECKS, DOT), pour = liquid(gl);
      const make = () => {
        const vao = gl.createVertexArray(), buffer = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 24, i * 8); }
        return { vao, buffer };
      };
      const moving = make(), fixed = make();
      gl.bindBuffer(gl.ARRAY_BUFFER, moving.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, bytes * count, gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      let size = [1, 1, 1], dots = 0;
      dirty = true;
      return {
        settle,
        resize(w, h, dpr) { size = [w, h, dpr]; dirty = true; },
        frame(dt) {
          const [w, h, dpr] = size;
          if (dt) flow(dt);
          if (dirty) {
            const data = pillars(w, h, 5 * dpr);
            dots = data.length / 6;
            gl.bindBuffer(gl.ARRAY_BUFFER, fixed.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
            dirty = false;
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, moving.buffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, grains());
          gl.viewport(0, 0, w, h);
          gl.clearColor(10 / 255, 10 / 255, 10 / 255, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
          pour(w, h, dpr, (at, ratio) => {
            gl.bindVertexArray(moving.vao);
            gl.uniform2f(at.uSheet, 1, 1);
            gl.uniform1f(at.uDot, 15 * ratio);
            gl.uniform1f(at.uTrail, 0.03);
            gl.drawArraysInstanced(gl.POINTS, 0, count, 2);
          });
          gl.useProgram(ink.program);
          gl.uniform2f(ink.at.uSheet, 1, 1);
          gl.uniform1f(ink.at.uTrail, 0);
          gl.bindVertexArray(fixed.vao);
          gl.uniform1f(ink.at.uDot, 4 * dpr);
          gl.drawArraysInstanced(gl.POINTS, 0, dots, 1);
        },
      };
    });
    if (loop) loopRef.wake = loop.wake;
  }

  // ── diagram traffic ───────────────────────────────────────────────────────

  // Dots around a box that light up as a request arrives.
  const GLOW = `#version 300 es
precision highp float;
layout(location = 0) in vec2 at;
layout(location = 1) in vec2 v;
uniform vec2 uSheet;
uniform float uDot;
uniform float uHeat[64];
out vec2 vMark;
void main() {
  vec2 p = at / uSheet;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
  float heat = uHeat[int(v.x)];
  gl_PointSize = uDot * (.5 + .5 * heat);
  vMark = vec2(fract(v.x), clamp(heat * 1.1 - v.y, 0., .55));
}`;

  // A box fills as requests reach it and drains again. The surface sways with what is in it.
  const FILL_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 at;
layout(location = 1) in vec2 v;    // box, its height
layout(location = 2) in vec2 mark; // across in pixels, up from the floor
uniform vec2 uSheet;
uniform float uHeat[64];
out vec3 vAt;
flat out vec2 vHeat;
void main() {
  vec2 p = at / uSheet;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
  vAt = vec3(mark, v.y);
  vHeat = vec2(uHeat[int(v.x)], v.x);
}`;
  const FILL = `#version 300 es
precision highp float;
in vec3 vAt;
flat in vec2 vHeat;
uniform float uTime, uPitch;
out vec4 o;
void main() {
  float heat = vHeat.x, x = vAt.x + vHeat.y * 40.;
  float level = vAt.z * .92 * smoothstep(0., 1., heat);
  level += (sin(x * .055 + uTime * 2.6) + .6 * sin(x * .12 - uTime * 3.7)) * 2.6 * smoothstep(0., .25, heat);
  float under = level - vAt.y;
  vec3 raised = vec3(19., 18., 17.) / 255.;
  if (under <= 0. || heat < .02) { o = vec4(raised, 1.); return; }
  // Lit along the surface, printed in dots below it, and dark enough to read the words on.
  vec2 d = abs(fract(gl_FragCoord.xy / uPitch) - .5) * uPitch;
  float side = uPitch * clamp(.95 - .35 * under / max(level, 1.), .3, 1.);
  vec2 a = clamp(.5 * side - d + .5, 0., 1.);
  vec3 blood = mix(vec3(.17, .012, .03), vec3(.47, .025, .07), a.x * a.y);
  if (fract(vHeat.y) > .25) blood = mix(vec3(.13, .125, .12), vec3(.27, .26, .245), a.x * a.y);
  blood = mix(blood, fract(vHeat.y) > .25 ? vec3(.80, .78, .74) : vec3(.98, .09, .17), smoothstep(3.2, 1., under));
  o = vec4(mix(raised, blood, smoothstep(0., .8, under)), 1.);
}`;

  function specks(gl, stride, data, usage) {
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    for (let i = 0; i < 3 && i * 8 < stride; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 2, gl.FLOAT, false, stride, i * 8); }
    return { vao, buffer };
  }

  function blank(gl) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(10 / 255, 10 / 255, 10 / 255, 1);
  }

  /** The pointer over `area`, in CSS pixels of the canvas. */
  function pointer(area, canvas) {
    const hand = { x: 0, y: 0, on: 0 };
    area.addEventListener("pointermove", (event) => {
      const r = canvas.getBoundingClientRect();
      hand.x = event.clientX - r.left;
      hand.y = event.clientY - r.top;
      hand.on = 1;
    }, { passive: true });
    for (const gone of ["pointerleave", "pointercancel"]) area.addEventListener(gone, () => { hand.on = 0; });
    return hand;
  }

  function trafficExhibit(stage, canvas, wasm) {
    const sheet = canvas.parentElement;
    const scroll = stage.querySelector(".chart-scroll");
    scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) / 2;

    const wires = [...stage.querySelectorAll("path[data-from]")];
    const nodes = [...stage.querySelectorAll("[data-node]")];
    const fed = new Set(wires.map((w) => w.dataset.to));
    const lines = [], points = [];
    for (const wire of wires) {
      const corners = wire.getAttribute("d").slice(1).split("L").map((p) => p.split(" ").map(Number));
      let length = 0;
      corners.forEach((p, i) => { if (i) length += Math.hypot(p[0] - corners[i - 1][0], p[1] - corners[i - 1][1]); });
      lines.push({ first: points.length, count: corners.length, from: +wire.dataset.from, to: +wire.dataset.to, ink: wire.classList.contains("is-refused") ? 1 : 0, entry: fed.has(wire.dataset.from) ? 0 : 1, length });
      points.push(...corners);
    }
    const crew = wasm.harbor_crew(), packets = Math.max(3, Math.min(9, Math.round(wires.length / 2.4)));
    const count = crew * packets, moteBytes = wasm.harbor_mote_bytes();
    const alloc = (bytes) => { const p = wasm.blood_alloc(bytes, 16); if (!p) throw new Error("wasm allocator failed"); return p; };
    const linePtr = alloc(wasm.harbor_line_bytes() * lines.length), pointPtr = alloc(8 * points.length);
    const heatPtr = alloc(4 * nodes.length), motePtr = alloc(moteBytes * count);
    const view = new DataView(wasm.memory.buffer);
    lines.forEach((l, i) => {
      const at = linePtr + i * wasm.harbor_line_bytes();
      [l.first, l.count, l.from, l.to].forEach((v, k) => view.setUint32(at + k * 4, v, true));
      [l.ink, l.entry, l.length].forEach((v, k) => view.setFloat32(at + 16 + k * 4, v, true));
    });
    new Float32Array(wasm.memory.buffer, pointPtr, points.length * 2).set(points.flat());
    new Float32Array(wasm.memory.buffer, heatPtr, nodes.length).fill(0);
    wasm.harbor_embark(motePtr, count, linePtr, lines.length);

    const hand = pointer(sheet, canvas);
    const travel = (dt) => wasm.harbor_travel(motePtr, count, linePtr, lines.length, pointPtr, points.length, heatPtr, nodes.length, hand.x, hand.y, hand.on, dt);
    for (let i = 0; i < 240; i++) travel(1 / 60);

    // Pointing at a box brings its own lines forward; pressing it sends a request down one of them.
    let turn = 0;
    nodes.forEach((node) => {
      const id = node.dataset.node;
      const own = wires.filter((w) => w.dataset.from === id || w.dataset.to === id);
      node.addEventListener("pointerenter", () => { for (const w of own) w.classList.add("is-near"); });
      node.addEventListener("pointerleave", () => { for (const w of own) w.classList.remove("is-near"); });
    });

    // A box that only refusals reach fills pale. Half a step on its number carries that to the shaders.
    const pale = nodes.map((node) => { const into = lines.filter((l) => l.to === +node.dataset.node); return into.length > 0 && into.every((l) => l.ink) ? 0.5 : 0; });
    const halo = nodes.flatMap((node, k) => {
      const b = node.querySelector(".chart-box").getBBox(), out = [];
      for (let ring = 0; ring < 2; ring++) {
        const d = 4 + ring * 5, x0 = b.x - d, y0 = b.y - d, across = Math.round((b.width + 2 * d) / 5), down = Math.round((b.height + 2 * d) / 5);
        const put = (i, j) => { if ((i + j + ring) % 2 === 0) out.push(x0 + (i * (b.width + 2 * d)) / across, y0 + (j * (b.height + 2 * d)) / down, k + pale[k], ring * 0.55); };
        for (let i = 0; i <= across; i++) { put(i, 0); put(i, down); }
        for (let j = 1; j < down; j++) { put(0, j); put(across, j); }
      }
      return out;
    });

    const tanks = nodes.flatMap((node, k) => {
      const b = node.querySelector(".chart-box").getBBox();
      const corner = (i, j) => [b.x + i * b.width, b.y + b.height - j * b.height, k + pale[k], b.height, i * b.width, j * b.height];
      return [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]].flatMap(([i, j]) => corner(i, j));
    });

    let time = 0;
    const loop = run(stage, canvas, (gl) => {
      const glow = link(gl, GLOW, DOT), fill = link(gl, FILL_VERT, FILL), pour = liquid(gl);
      const tank = specks(gl, 24, new Float32Array(tanks), gl.STATIC_DRAW);
      const moving = specks(gl, moteBytes, moteBytes * count, gl.DYNAMIC_DRAW), fixed = specks(gl, 16, new Float32Array(halo), gl.STATIC_DRAW);
      blank(gl);
      let dpr = 1;
      return {
        settle() {},
        resize(_w, _h, ratio) { dpr = ratio; },
        frame(dt) {
          if (dt) { travel(dt); time = (time + dt) % 1000; }
          const w = canvas.width, h = canvas.height, heat = new Float32Array(wasm.memory.buffer, heatPtr, nodes.length);
          gl.viewport(0, 0, w, h);
          gl.clearColor(10 / 255, 10 / 255, 10 / 255, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(glow.program);
          gl.uniform2f(glow.at.uSheet, w / dpr, h / dpr);
          gl.uniform1f(glow.at.uDot, 3 * dpr);
          gl.uniform1fv(glow.at.uHeat, heat);
          gl.bindVertexArray(fixed.vao);
          gl.drawArrays(gl.POINTS, 0, halo.length / 4);
          gl.bindBuffer(gl.ARRAY_BUFFER, moving.buffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(wasm.memory.buffer, motePtr, moteBytes * count));
          pour(w, h, dpr, (at, ratio) => {
            gl.bindVertexArray(moving.vao);
            gl.uniform2f(at.uSheet, w / dpr, h / dpr);
            gl.uniform1f(at.uDot, 13 * ratio);
            gl.uniform1f(at.uTrail, 0.02);
            gl.drawArraysInstanced(gl.POINTS, 0, count, 2);
          });
          gl.useProgram(fill.program);
          gl.uniform2f(fill.at.uSheet, w / dpr, h / dpr);
          gl.uniform1f(fill.at.uTime, time);
          gl.uniform1f(fill.at.uPitch, Math.round(3 * dpr));
          gl.uniform1fv(fill.at.uHeat, heat);
          gl.bindVertexArray(tank.vao);
          gl.drawArrays(gl.TRIANGLES, 0, tanks.length / 6);
        },
      };
    });
    if (!loop) return;
    stage.querySelector(".chart-hint").hidden = false;
    for (const node of nodes) {
      const id = node.dataset.node;
      if (!wires.some((w) => w.dataset.from === id)) continue;
      node.classList.add("can-send");
      node.addEventListener("click", () => { wasm.harbor_send(motePtr, count, linePtr, lines.length, turn++ % packets, +id); });
    }
  }

  // ── the memory plot ───────────────────────────────────────────────────────

  function holdExhibit(stage, canvas, wasm) {
    const PITCH = 5, DOT_SIZE = 4;
    const piles = [...stage.querySelectorAll("[data-dots]")];
    const count = piles.reduce((sum, p) => sum + Number(p.dataset.dots), 0);
    const bytes = wasm.harbor_dot_bytes(), ptr = wasm.blood_alloc(bytes * count, 16);
    if (!ptr) throw new Error("wasm allocator failed");
    const wide = bytes / 4, dots = () => new Float32Array(wasm.memory.buffer, ptr, wide * count);
    dots().fill(0);
    // Every dot goes to the place of its twin in the still drawing.
    const aim = (fresh) => {
      const to = dots(), base = canvas.getBoundingClientRect();
      let i = 0;
      for (const pile of piles) {
        const r = pile.getBoundingClientRect(), across = Math.floor(r.width / PITCH);
        const x0 = Math.round(r.left - base.left), y0 = Math.round(r.bottom - base.top);
        for (let k = 0; k < Number(pile.dataset.dots); k++, i++) {
          const row = Math.floor(k / across), at = i * wide;
          to[at + 4] = pile.closest(".pile-vessel") ? 0 : 0.5;
          to[at + 6] = x0 + (k % across) * PITCH + DOT_SIZE / 2;
          to[at + 7] = y0 - (row + 1) * PITCH + DOT_SIZE / 2;
          to[at + 9] = y0 - r.height;
          if (fresh) to[at + 8] = 0.15 + k * 0.0021;
        }
      }
    };
    aim(true);
    const hand = pointer(canvas.parentElement, canvas);
    run(stage, canvas, (gl) => {
      const ink = link(gl, SPECKS, DOT);
      const cargo = specks(gl, bytes, bytes * count, gl.DYNAMIC_DRAW);
      blank(gl);
      let dpr = 1;
      return {
        settle() {},
        resize(_w, _h, ratio) { dpr = ratio; aim(false); },
        frame(dt) {
          wasm.harbor_stow(ptr, count, hand.x, hand.y, hand.on, dt);
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(ink.program);
          gl.uniform2f(ink.at.uSheet, canvas.width / dpr, canvas.height / dpr);
          gl.uniform1f(ink.at.uDot, DOT_SIZE * dpr);
          gl.uniform1f(ink.at.uTrail, 0);
          gl.bindVertexArray(cargo.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, cargo.buffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, dots());
          gl.drawArraysInstanced(gl.POINTS, 0, count, 1);
        },
      };
    });
  }

  // ── the tanks ─────────────────────────────────────────────────────────────

  const TANK_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 at;
layout(location = 1) in vec2 v; // below the surface, alive (1) or not
uniform vec2 uSheet;
out vec2 vAt;
void main() {
  vec2 p = at / uSheet;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
  vAt = v;
}`;
  const TANK = `#version 300 es
precision highp float;
in vec2 vAt;
uniform float uPitch, uRatio;
out vec4 o;
void main() {
  float under = vAt.x;
  bool alive = vAt.y > .5;
  vec2 d = abs(fract(gl_FragCoord.xy / uPitch) - .5) * uPitch;
  float side = uPitch * mix(.92, .5, smoothstep(0., 190., under));
  vec2 a = clamp(.5 * side - d + .5, 0., 1.);
  vec3 deep = alive ? vec3(.36, .015, .05) : vec3(.115, .11, .105);
  vec3 ink = alive ? vec3(.93, .06, .15) : vec3(.55, .535, .505);
  vec3 color = mix(deep, ink, a.x * a.y);
  color = mix(color, alive ? vec3(1., .16, .24) : vec3(.97, .951, .912), smoothstep(2.6, 1.2, under));
  o = vec4(color, 1.) * clamp(under * uRatio + .5, 0., 1.);
}`;

  function tankExhibit(stage, canvas, wasm) {
    const PER = 40;
    const tanks = [...stage.querySelectorAll("[data-mb]")], glass = tanks.map((t) => t.querySelector(".tank-glass"));
    const tankPtr = wasm.blood_alloc(12 * tanks.length, 16), columnPtr = wasm.blood_alloc(8 * PER * tanks.length, 16);
    if (!tankPtr || !columnPtr) throw new Error("wasm allocator failed");
    const levels = () => new Float32Array(wasm.memory.buffer, tankPtr, 3 * tanks.length);
    const columns = () => new Float32Array(wasm.memory.buffer, columnPtr, 2 * PER * tanks.length);
    levels().fill(0);
    columns().fill(0);
    let server = 1024, boxes = [], push = null;
    const aim = () => {
      const base = canvas.getBoundingClientRect(), to = levels();
      boxes = glass.map((g) => { const r = g.getBoundingClientRect(); return { x: r.left - base.left + 1, w: r.width - 2, floor: r.bottom - base.top - 1, h: r.height - 1 }; });
      tanks.forEach((t, i) => { to[i * 3 + 2] = (Number(t.dataset.mb) / server) * boxes[i].h; });
    };
    const step = (dt) => { const p = push; push = null; wasm.harbor_pour(tankPtr, tanks.length, columnPtr, PER * tanks.length, p ? p[0] : 0, p ? p[1] : 0, dt); };
    stage.addEventListener("pointermove", (event) => {
      const r = canvas.getBoundingClientRect(), x = event.clientX - r.left;
      const i = boxes.findIndex((b) => x > b.x && x < b.x + b.w);
      if (i >= 0) push = [i * PER + Math.min(PER - 1, Math.floor(((x - boxes[i].x) / boxes[i].w) * PER)), -Math.min(200, 12 * Math.hypot(event.movementX, event.movementY))];
    }, { passive: true });

    const vertices = new Float32Array(tanks.length * (PER * 2 + 2) * 4);
    const loop = run(stage, canvas, (gl) => {
      const tank = link(gl, TANK_VERT, TANK), sheet = specks(gl, 16, vertices.byteLength, gl.DYNAMIC_DRAW);
      blank(gl);
      let dpr = 1;
      return {
        settle() { for (let i = 0; i < 240; i++) step(1 / 60); },
        resize(_w, _h, ratio) { dpr = ratio; aim(); },
        frame(dt) {
          if (dt) step(dt);
          const level = levels(), column = columns();
          let n = 0;
          const put = (...v) => { vertices.set(v, n); n += 4; };
          boxes.forEach((b, i) => {
            for (let c = 0; c < PER; c++) {
              // One pixel above the surface, so its edge can be smoothed.
              const x = b.x + (c / (PER - 1)) * b.w, up = level[i * 3] + column[(i * PER + c) * 2];
              if (c === 0) put(x, b.floor - up - 1, -1, i ? 0 : 1);
              put(x, b.floor - up - 1, -1, i ? 0 : 1);
              put(x, b.floor, up, i ? 0 : 1);
              if (c === PER - 1) put(x, b.floor, up, i ? 0 : 1);
            }
          });
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(tank.program);
          gl.uniform2f(tank.at.uSheet, canvas.width / dpr, canvas.height / dpr);
          gl.uniform1f(tank.at.uPitch, Math.round(3 * dpr));
          gl.uniform1f(tank.at.uRatio, dpr);
          gl.bindVertexArray(sheet.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, n / 4);
        },
      };
    });
    const pick = document.getElementById("server-size");
    if (!loop || !pick) return;
    pick.hidden = false;
    pick.addEventListener("change", (event) => {
      server = Number(event.target.value) * 1024;
      for (const t of tanks) t.querySelector("[data-left]").textContent = Math.floor(server - Number(t.dataset.mb)).toLocaleString("en-US");
      aim();
      if (calm.matches) loop.wake();
    });
  }

  // ── the rush ──────────────────────────────────────────────────────────────

  const RUSH_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 at;
layout(location = 1) in vec2 v; // heat, Vessel (1) or not
uniform vec2 uSheet;
uniform float uRatio;
out vec2 vLook;
void main() {
  vec2 p = at / uSheet;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
  gl_PointSize = 44. * uRatio;
  vLook = v;
}`;
  const RUSH = `#version 300 es
precision highp float;
in vec2 vLook;
uniform float uRatio;
out vec4 o;
void main() {
  // The head is in the middle of the sprite and the tail behind it, to the left.
  vec2 p = (gl_PointCoord - .5) * 44.;
  float tail = clamp(1. + p.x / 21., 0., 1.) * step(p.x, 1.5);
  float body = clamp(1.6 - abs(p.y) + .5 / uRatio, 0., 1.) * tail * tail;
  float glow = exp(-dot(p, p) / 46.) * (.16 + .75 * vLook.x);
  vec3 ink = vLook.y > .5 ? vec3(1., .12, .22) : vec3(.62, .605, .575);
  vec3 color = mix(ink, vec3(1., .97, .92), vLook.x * .85);
  o = vec4(color * body + ink * glow, max(body, glow * .6));
}`;

  function rushExhibit(stage, canvas, wasm) {
    const PER = 256, SLOWER = 1000, SPEED = 230;
    const pipes = [...stage.querySelectorAll("[data-rps]")], bores = pipes.map((p) => p.querySelector(".pipe-bore")), counts = pipes.map((p) => p.querySelector("[data-passed]"));
    const pipePtr = wasm.blood_alloc(28 * pipes.length, 16), streakPtr = wasm.blood_alloc(24 * PER * pipes.length, 16);
    if (!pipePtr || !streakPtr) throw new Error("wasm allocator failed");
    const state = () => new Float32Array(wasm.memory.buffer, pipePtr, 7 * pipes.length);
    const streaks = () => new Float32Array(wasm.memory.buffer, streakPtr, 6 * PER * pipes.length);
    state().fill(0);
    streaks().fill(0);
    const hand = pointer(stage, canvas);
    let boxes = [];
    const step = (dt) => {
      const i = hand.on ? boxes.findIndex((b) => hand.y > b.y && hand.y < b.y + b.h) : -1;
      wasm.harbor_rush(pipePtr, pipes.length, streakPtr, PER * pipes.length, i < 0 ? pipes.length : i, i < 0 ? 0 : hand.x - boxes[i].x, i < 0 ? 0 : hand.y - boxes[i].y, dt);
    };
    const vertices = new Float32Array(PER * pipes.length * 4);
    const loop = run(stage, canvas, (gl) => {
      const streak = link(gl, RUSH_VERT, RUSH), sheet = specks(gl, 16, vertices.byteLength, gl.DYNAMIC_DRAW);
      blank(gl);
      let dpr = 1;
      return {
        settle() { for (let i = 0; i < 300; i++) step(1 / 60); },
        resize(_w, _h, ratio) {
          dpr = ratio;
          const base = canvas.getBoundingClientRect(), to = state();
          boxes = bores.map((b) => { const r = b.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }; });
          pipes.forEach((p, i) => to.set([boxes[i].w, boxes[i].h, Number(p.dataset.rps) / SLOWER, SPEED], i * 7));
        },
        frame(dt) {
          if (dt) step(dt);
          const all = streaks(), now = state();
          let n = 0;
          for (let i = 0; i < pipes.length; i++) {
            for (let k = 0; k < PER; k++) {
              const s = (i * PER + k) * 6;
              if (all[s + 5] > 0) { vertices.set([boxes[i].x + all[s], boxes[i].y + all[s + 1], all[s + 4], i ? 0 : 1], n); n += 4; }
            }
            const text = Math.floor(now[i * 7 + 6]).toLocaleString("en-US");
            if (counts[i].textContent !== text) counts[i].textContent = text;
          }
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(streak.program);
          gl.uniform2f(streak.at.uSheet, canvas.width / dpr, canvas.height / dpr);
          gl.uniform1f(streak.at.uRatio, dpr);
          gl.bindVertexArray(sheet.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices.subarray(0, n));
          gl.drawArrays(gl.POINTS, 0, n / 4);
        },
      };
    });
    if (loop && !calm.matches) for (const p of pipes) p.querySelector(".pipe-count").hidden = false;
  }

  // ── start ─────────────────────────────────────────────────────────────────

  const EXHIBITS = { hero: shipExhibit, deploy: shipExhibit, gates: gateExhibit, traffic: trafficExhibit, hold: holdExhibit, tanks: tankExhibit, rush: rushExhibit };

  async function start() {
    const response = await fetch(document.body.dataset.harbor || "/wasm/harbor.wasm");
    if (!response.ok) throw new Error(`harbor.wasm: HTTP ${response.status}`);
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    for (const stage of stages) {
      const canvas = stage.querySelector("canvas");
      try {
        EXHIBITS[stage.dataset.exhibit](stage, canvas, instance.exports);
      } catch (error) {
        console.warn("vessel exhibit unavailable:", error);
      }
    }
  }
  start().catch((error) => console.warn("vessel exhibits unavailable:", error));
})();
