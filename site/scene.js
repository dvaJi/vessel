// Vessel's printed sky. Every illustration on the page is a small 3D scene, raymarched at one
// sample per halftone cell, then printed through a staggered screen: the light at each cell sets
// the side of one square of ink. White light prints paper, the red key prints crimson.
//
//   <canvas data-scene="ship">   the hero: a container vessel riding a halftone sea
//   <canvas data-scene="globe">  the fleet: a planet with servers and an RPC orbit
//
// Pass 1 renders one texel per cell (R = paper light, G = red light).
// Pass 2 draws each texel as an antialiased square on the full-resolution canvas.
// Drag a canvas to turn its camera. With reduced motion each scene renders one still frame.

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches

const VERT = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2));
  gl_Position = vec4(p*2.-1., 0, 1);
}`

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uGrid;      // cells (cols, rows)
uniform float uTime;
uniform vec2 uTurn;      // camera yaw, pitch (radians)
uniform float uAspect;   // cell grid aspect in world units
uniform float uShift;    // move the subject right, clear of the copy
out vec4 o;

float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float hash1(float n){ return fract(sin(n)*43758.5453); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float sdBox(vec3 p, vec3 b){ vec3 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.); }
float sdRound(vec3 p, vec3 b, float r){ return sdBox(p, b-r)-r; }
float sdCyl(vec3 p, float h, float r){ vec2 d=abs(vec2(length(p.xz),p.y))-vec2(r,h); return min(max(d.x,d.y),0.)+length(max(d,0.)); }
float sdTorus(vec3 p, vec2 t){ vec2 q=vec2(length(p.xz)-t.x,p.y); return length(q)-t.y; }

// Ray for the centre of this cell. Odd rows sit half a cell to the right.
vec3 cellRay(out vec2 uv){
  vec2 c = gl_FragCoord.xy - .5;
  float x = c.x + .5*mod(c.y, 2.);
  uv = (vec2(x, c.y) + .5)/uGrid*2. - 1.;
  uv.x *= uAspect;
  uv.x -= uShift;
  return normalize(vec3(uv, -1.9));
}
`

// ------------------------------------------------------------------ the vessel
const SHIP = COMMON + `
float wave(vec2 p){
  float t = uTime*.9;
  return .045*sin(p.x*1.7+t) + .03*sin(p.y*2.3-t*1.3) + .018*sin((p.x+p.y)*4.1+t*1.7);
}
// The ship's frame: it heaves and rolls on the swell.
vec3 shipSpace(vec3 p){
  float t = uTime*.9;
  p.y -= .035*sin(t*1.1);
  p.yz *= rot(.045*sin(t*.8));
  p.xy *= rot(.03*sin(t*.6+1.));
  return p;
}
float mat;  // 0 sea, 1 hull, 2 paper container, 3 red container, 4 tower
float ship(vec3 p){
  // hull: a long box that narrows to a bow and towards the keel
  vec3 h = p;
  float bow = clamp((h.x-1.15)/.95, 0., 1.);
  float keel = clamp(-h.y/.32, 0., 1.);
  h.z /= max(.08, (1.-.92*bow*bow)*(1.-.35*keel));
  float d = sdRound(h - vec3(0,-.05,0), vec3(2.05,.3,.46), .04)*.55;
  mat = 1.;
  // containers: a grid of bays on deck, each bay stacked one to three high
  vec3 q = p - vec3(-.2, .25, 0);
  vec2 sp = vec2(.34, .2);
  vec2 id = clamp(round(q.xz/sp), vec2(-4.,-2.), vec2(4.,2.));
  vec2 l = q.xz - id*sp;
  float n = hash(id+7.3);
  float hgt = 1. + floor(n*3.);
  float lift = .09*hgt;
  float c = sdBox(vec3(l.x, q.y-lift, l.y), vec3(.15, lift, .085));
  // stripes between stacked boxes read as separate containers
  c = max(c, -(abs(fract((q.y)/.18)-.5)-.47)*.18);
  if(c < d){ d = c; mat = n > .62 ? 3. : 2.; }
  // bridge tower at the stern, with a funnel
  float tw = sdBox(p - vec3(-1.72,.55,0), vec3(.16,.32,.36));
  tw = min(tw, sdBox(p - vec3(-1.72,.9,0), vec3(.2,.04,.42)));
  tw = min(tw, sdCyl(p - vec3(-1.86,1.02,0), .14, .07));
  if(tw < d){ d = tw; mat = 4.; }
  return d;
}
float map(vec3 p){
  float s = p.y + .1 - wave(p.xz);
  float m = ship(shipSpace(p));
  if(s < m){ mat = 0.; return s*.7; }
  return m;
}
vec3 normal(vec3 p){
  vec2 e = vec2(.003,0);
  return normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx)));
}
float shadow(vec3 ro, vec3 rd){
  float r = 1., t = .03;
  for(int i=0;i<24;i++){ float h = map(ro+rd*t); r = min(r, 10.*h/t); t += clamp(h,.02,.25); if(r<.01||t>5.) break; }
  return clamp(r,0.,1.);
}
void main(){
  vec2 uv; vec3 rd = cellRay(uv);
  float yaw = uTurn.x + .55 + .12*sin(uTime*.07), pitch = .2 + uTurn.y;
  vec3 ro = vec3(0, 0, 5.6);
  ro.yz *= rot(-pitch); rd.yz *= rot(-pitch);
  ro.xz *= rot(yaw); rd.xz *= rot(yaw);
  ro.y += .35;

  vec3 key = normalize(vec3(-.5,.8,.45));    // paper light
  vec3 sun = normalize(vec3(.9,.13,-.9));    // the red sun low behind the ship
  float t = 0., m = 0.; bool hit = false;
  for(int i=0;i<96;i++){
    float d = map(ro+rd*t);
    if(d < .0015*t){ hit = true; m = mat; break; }
    t += d; if(t > 22.) break;
  }
  float w = 0., r = 0.;
  if(hit){
    vec3 p = ro+rd*t, n = normal(p);
    float dif = max(dot(n,key),0.);
    float sh = shadow(p+n*.01, key);
    float rim = pow(1.-max(dot(n,-rd),0.), 3.);
    float back = max(dot(n,sun),0.);
    if(m < .5){
      // the sea: paper glints toward the key, crimson where the sun lays its road
      float fog = exp(-.11*t);
      vec3 h1 = normalize(key-rd), h2 = normalize(sun-rd);
      w = (pow(max(dot(n,h1),0.),40.)*.9 + .12*dif*sh)*fog;
      r = (pow(max(dot(n,h2),0.),28.)*.9 + .06*back)*fog;
      w += .05*fog*hash(floor(p.xz*9.));
    } else if(m < 2.5 || m > 3.5){
      w = dif*sh*.95 + .08;
      r = (rim*.9 + back*.7)*(1.-dif*sh);
    } else {
      r = dif*sh*.95 + .18 + rim*.4;
      w = pow(dif*sh, 6.)*.35;
    }
  } else {
    // the sky: a halftone sun, a halo, a few stars
    float s = dot(rd, sun);
    r = smoothstep(.988,.991,s) + .3*smoothstep(.96,.99,s)*(1.-smoothstep(.988,.991,s));
    vec2 st = floor(gl_FragCoord.xy);
    float star = step(.996, hash(st+3.1)) * (.4+.6*sin(uTime*2.+hash(st)*30.));
    w = max(star, 0.)*smoothstep(-.05,.3,rd.y);
  }
  o = vec4(clamp(w,0.,1.), clamp(r,0.,1.), 0, 1);
}`

// ------------------------------------------------------------------ the fleet
const GLOBE = COMMON + `
uniform float uPulse;
const int N = 6;
vec3 node(int i){
  // lat, lon of a small fleet: hel, fsn, ash, sin, syd, gru
  vec2 ll[N] = vec2[N](vec2(60.2,24.9), vec2(50.5,12.4), vec2(39.,-77.5), vec2(1.35,103.8), vec2(-33.9,151.2), vec2(-23.4,-46.5));
  vec2 a = radians(ll[i]);
  return vec3(cos(a.x)*sin(a.y), sin(a.x), cos(a.x)*cos(a.y));
}
float mat; float ringMin = 9.;
mat3 spin;
float map(vec3 p){
  vec3 q = spin*p;
  float d = length(q) - 1.;
  mat = 0.;
  for(int i=0;i<N;i++){
    float b = length(q - node(i)*1.02) - .045;
    if(b < d){ d = b; mat = 1.; }
  }
  // the RPC orbit, tilted, with one packet travelling it
  vec3 r = p; r.xy *= rot(.42); r.yz *= rot(.18);
  float ring = sdTorus(r, vec2(1.42, .018));
  ringMin = min(ringMin, ring);
  if(ring < d){ d = ring; mat = 2.; }
  float a = uTime*.6;
  float pk = length(r - vec3(cos(a)*1.42, 0, sin(a)*1.42)) - .06;
  if(pk < d){ d = pk; mat = 3.; }
  return d;
}
vec3 normal(vec3 p){
  vec2 e = vec2(.002,0);
  return normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx)));
}
// continents as noise on the sphere: enough to read as land
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  float n = dot(i, vec3(1,57,113));
  return mix(mix(mix(hash1(n),hash1(n+1.),f.x), mix(hash1(n+57.),hash1(n+58.),f.x),f.y),
             mix(mix(hash1(n+113.),hash1(n+114.),f.x), mix(hash1(n+170.),hash1(n+171.),f.x),f.y),f.z);
}
float land(vec3 q){ return vnoise(q*2.1)*.6 + vnoise(q*4.7)*.3 + vnoise(q*9.)*.1; }
void main(){
  vec2 uv; vec3 rd = cellRay(uv);
  float yaw = uTime*.12 + uTurn.x, tilt = .35 + uTurn.y;
  float c = cos(yaw), s = sin(yaw), ct = cos(tilt), st = sin(tilt);
  spin = mat3(c,0,-s, 0,1,0, s,0,c) * mat3(1,0,0, 0,ct,st, 0,-st,ct);
  vec3 ro = vec3(0,0,3.7);
  vec3 key = normalize(vec3(-.7,.5,.6)), red = normalize(vec3(.8,-.2,-.6));
  float t = 0., m = 0.; bool hit = false;
  for(int i=0;i<80;i++){
    float d = map(ro+rd*t);
    if(d < .001){ hit = true; m = mat; break; }
    t += d; if(t > 9.) break;
  }
  float w = 0., r = 0.;
  if(hit){
    vec3 p = ro+rd*t, n = normal(p);
    float dif = max(dot(n,key),0.), rim = pow(1.-max(dot(n,-rd),0.),2.5);
    if(m < .5){
      float l = land(spin*p);
      float isLand = smoothstep(.52,.56,l);
      w = dif*(.3 + .7*isLand) + .04;
      r = max(dot(n,red),0.)*.8*(1.-dif) + rim*.35;
    } else if(m < 1.5){
      r = .75 + .25*sin(uTime*3. + p.x*9.); w = dif*.3;
    } else if(m < 2.5){
      w = .55;
    } else {
      r = 1.; w = .2;
    }
  } else {
    vec2 sc = floor(gl_FragCoord.xy);
    w = step(.9985, hash(sc+1.7))*.5;
  }
  // the ring is thinner than a cell: print it from the closest approach (the march stops at
  // whatever it hits, so only ring in front of that counts)
  w = max(w, .6*smoothstep(.05, 0., ringMin));
  o = vec4(clamp(w,0.,1.), clamp(r,0.,1.), 0, 1);
}`

// ------------------------------------------------------------------ the screen
const SCREEN = `#version 300 es
precision highp float;
uniform sampler2D uCells;
uniform vec2 uGrid, uRes;
uniform vec3 uPaper, uRed;
out vec4 o;
void main(){
  vec2 p = gl_FragCoord.xy/uRes*uGrid;
  float row = floor(p.y);
  float px = p.x - .5*mod(row,2.);
  vec2 cell = vec2(floor(px), row);
  vec2 d = abs(vec2(px, p.y) - cell - .5);
  vec2 v = texelFetch(uCells, ivec2(clamp(cell, vec2(0), uGrid-1.)), 0).rg;
  float ink = max(v.r, v.g);
  float side = .5*sqrt(ink)*.96;
  vec2 aa = fwidth(p);
  vec2 cov = clamp((vec2(side)-d)/aa + .5, 0., 1.);
  float a = cov.x*cov.y*step(.025, ink);
  vec3 col = mix(uRed, uPaper, smoothstep(.35,.65, v.r/(v.r+v.g+1e-4)));
  o = vec4(col*a, a);
}`

function compile(gl, vs, fs) {
  const prog = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
    gl.attachShader(prog, s)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
  const u = {}
  const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(prog, i).name
    u[name] = gl.getUniformLocation(prog, name)
  }
  return { prog, u }
}

const SCENES = { ship: SHIP, globe: GLOBE }
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)

function mount(canvas) {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false, alpha: true })
  if (!gl) return false
  let scene, screen
  try {
    scene = compile(gl, VERT, SCENES[canvas.dataset.scene])
    screen = compile(gl, VERT, SCREEN)
  } catch (e) {
    console.warn("vessel scene:", e)
    return false
  }
  const tex = gl.createTexture()
  const fbo = gl.createFramebuffer()
  const vao = gl.createVertexArray()
  const cellPx = Number(canvas.dataset.cell || 6)
  let cols = 0, rows = 0, W = 0, H = 0

  const turn = { x: 0, y: 0, vx: 0, vy: 0 }
  let drag = null
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY }
    canvas.setPointerCapture(e.pointerId)
    canvas.dataset.dragging = ""
  })
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return
    const dx = (e.clientX - drag.x) / 260, dy = (e.clientY - drag.y) / 400
    drag = { x: e.clientX, y: e.clientY }
    turn.x -= dx; turn.y = Math.max(-.25, Math.min(.5, turn.y + dy))
    turn.vx = -dx
    if (reduced) draw(performance.now())
  })
  const release = () => { drag = null; delete canvas.dataset.dragging }
  canvas.addEventListener("pointerup", release)
  canvas.addEventListener("pointercancel", release)

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
    if (w === W && h === H) return
    W = canvas.width = w; H = canvas.height = h
    const cell = cellPx * dpr
    cols = Math.ceil(w / cell); rows = Math.ceil(h / cell)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  }

  const paper = hex("#edece7"), red = hex("#ff3147")
  const t0 = performance.now()
  function draw(now) {
    resize()
    const t = reduced ? 8 : (now - t0) / 1000
    if (!drag && !reduced) { turn.x += turn.vx; turn.vx *= .94 }
    gl.bindVertexArray(vao)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.viewport(0, 0, cols, rows)
    gl.useProgram(scene.prog)
    gl.uniform2f(scene.u.uGrid, cols, rows)
    gl.uniform1f(scene.u.uTime, t)
    gl.uniform2f(scene.u.uTurn, turn.x, turn.y)
    gl.uniform1f(scene.u.uAspect, W / H)
    const shift = Number(canvas.dataset.shift || 0)
    gl.uniform1f(scene.u.uShift, W / H > 1.3 ? Math.min(.85, shift * W / H) : 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(screen.prog)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(screen.u.uCells, 0)
    gl.uniform2f(screen.u.uGrid, cols, rows)
    gl.uniform2f(screen.u.uRes, W, H)
    gl.uniform3fv(screen.u.uPaper, paper)
    gl.uniform3fv(screen.u.uRed, red)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  // Animate only while on screen.
  let visible = false, raf = 0
  const loop = (now) => { draw(now); raf = visible ? requestAnimationFrame(loop) : 0 }
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    if (reduced) { if (visible) draw(performance.now()); return }
    if (visible && !raf) raf = requestAnimationFrame(loop)
  }).observe(canvas)
  new ResizeObserver(() => { if (reduced) draw(performance.now()) }).observe(canvas)
  canvas.dataset.live = ""
  return true
}

for (const canvas of document.querySelectorAll("canvas[data-scene]")) {
  if (!mount(canvas)) canvas.closest("[data-art]")?.setAttribute("data-art", "static")
}
