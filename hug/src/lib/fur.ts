/* The ground: what every hand is pressed into. First of all the fur Punch held on to: tens of thousands of curved strands
   drawn by the graphics chip (WebGL2). But it can turn into other places (lib/worlds.ts), spreading out from under a hand.
   All of them are shaped by one small "field" that this file keeps up to date: where it's pressed (hands, a fingertip),
   which way it's stroked, and where light shines through it.
   It draws only while something moves, slows itself down on weak phones, and stops when the page is hidden. */
import { draw, type Shape } from "./shapes";
import { city, HOME, LEAF_FS, LEAF_VS, leaves, look, NOISE, SPREAD, type Ground, type World } from "./worlds";

export type Mark = { shape: Shape; x: number; y: number; size: number; turn?: number; flip?: boolean; depth: number; glow?: number; still?: boolean };
export type Light = { x: number; y: number; r: number; a: number };
type Live = Mark & { now: number; lit: number; gone?: boolean };

const CELL = 4; // px per field cell
const TIERS = [{ gap: 3.7, dpr: 2 }, { gap: 4.1, dpr: 1.5 }, { gap: 4.8, dpr: 1.25 }, { gap: 6, dpr: 0.9 }]; // best to cheapest
const DAY = ["#481303", "#a03c13", "#e07f45"], NIGHT = ["#04061a", "#121a45", "#33428a"];
const WAVE = 1150, LABELS = 260; // ms until a new place has spread over the whole screen, and until it reaches the labels

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aV;   // across -1..1, along 0..1
layout(location=1) in vec4 aA;   // root x y, angle, length
layout(location=2) in vec4 aB;   // curl, width, tone, body light
layout(location=3) in vec2 aT;   // towards the tip its tuft shares
uniform vec2 uRes, uGrid; uniform sampler2D uField; uniform float uTime, uSize;
uniform vec3 uC0, uC1, uC2, uGlow;
out vec3 vC; out float vS, vT;
void main() {
  vec2 root = aA.xy; float t = aV.y;
  vec4 f = texture(uField, root / uGrid);
  vec2 comb = (f.rg - .50196) * 2.;
  vec2 dir = vec2(sin(aA.z), cos(aA.z));
  float c = length(comb), cl = clamp(c * 1.25, 0., 1.);
  dir = normalize(mix(dir, comb / max(c, 1e-3), cl) + 1e-4);
  vec2 sd = vec2(-dir.y, dir.x);
  float len = aA.w * (1. - .45 * f.b);
  vec2 p = root + dir * len * (t * .4 + t * t * .6) + sd * (aB.x * len * .42 * t * t + sin(t * 5. + aB.z * 9.) * len * .035 * t);
  p += aT * t * t * .45 * (1. - cl * .5);
  p += sd * sin(uTime * .9 + root.x * .013 + root.y * .017) * t * t * 1.5 * uSize;
  vec2 tan = normalize(dir * (.4 + 1.2 * t) + sd * aB.x * .84 * t);
  p += vec2(-tan.y, tan.x) * aV.x * aB.y * (1. - .82 * t * t);
  gl_Position = vec4(p / uRes * 2. - 1., 0, 1); gl_Position.y *= -1.;
  vec4 q = texture(uField, p / uGrid);
  float press = mix(f.b, q.b, .8);
  const vec2 L = vec2(-.552, -.834); // the light comes from the top left
  float lit = max(.98 + aB.w + dot((q.rg - .50196) * 2., L) * 1.25 - press * .42, .3);
  float sheen = pow(abs(dot(sd, L)), 3.) * .35;
  vec3 col = mix(uC0, uC1, smoothstep(0., .5, t));
  col = mix(col, uC2, smoothstep(.45, 1., t) * (.55 + .45 * fract(aB.z * 57.3)));
  col += uC2 * sheen * smoothstep(.15, .6, t) * (1. - smoothstep(.6, 1., t));
  col *= lit * (1. + aB.z);
  col += uGlow * q.a * (.3 + .7 * t) * (.85 + aB.z);
  vC = col; vS = aV.x; vT = t;
}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D uNoise; uniform vec2 uRes; uniform float uPx; ${SPREAD}
in vec3 vC; in float vS, vT; out vec4 o;
void main() {
  float a = smoothstep(1., .35, abs(vS)) * smoothstep(0., .1, vT);
  a *= smoothstep(0., .5, front(vec2(gl_FragCoord.x, uRes.y * uPx - gl_FragCoord.y) / uPx, uNoise));
  o = vec4(vC * (1. - .38 * vS * vS + .1 * vS) * a, a);
}`;
const FILL = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0, 1); }`;

const hash = (x: number, y: number) => {
  const f = (v: number) => v - Math.floor(v);
  let a = f(x * 123.34), b = f(y * 456.21);
  const d = a * (a + 45.32) + b * (b + 45.32);
  a += d; b += d;
  return f(a * b);
};
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const form = (x: number, y: number) => noise(x * 0.0065, y * 0.0065) + noise(x * 0.017 + 7, y * 0.017 + 7) * 0.45;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

/* the programs: one for every place, plus the things that are drawn on top of two of them */
type Name = World | "strands" | "leaves" | "noise";
const CODE = (n: Name) => (n === "strands" ? [VS, FS] : n === "leaves" ? [LEAF_VS, LEAF_FS] : [FILL, n === "noise" ? NOISE : look(n)]);
type Prog = { p: WebGLProgram; u?: Record<string, WebGLUniformLocation> };

export class Fur {
  ok: boolean; // false: this browser can't draw it
  private gl: WebGL2RenderingContext | null;
  private w = 0; private h = 0; private size = 1; private px = 1;
  private fw = 0; private fh = 0;
  private bytes = new Uint8Array(0);
  private P = new Float32Array(0); private Q = new Float32Array(0); private G = new Float32Array(0);
  private SX = new Float32Array(0); private SY = new Float32Array(0); private T = new Float32Array(0); // stroked: which way, and the trail it leaves
  private press!: CanvasRenderingContext2D; private shine!: CanvasRenderingContext2D; private blob!: HTMLCanvasElement;
  private progs = new Map<string, Prog>();
  private strands: { vao: WebGLVertexArrayObject; buf: WebGLBuffer; n: number } | null = null;
  private ground = HOME; private coming: { to: Ground; x: number; y: number; t: number; reach?: () => void } | null = null;
  private marks = new Map<string, Live>();
  private lights: Light[] = [];
  private finger = { x: 0, y: 0, on: 0, now: 0, squeeze: 0, sq: 0 };
  private night = 0; private nightNow = -1;
  private red = false;
  private raf = 0; private last = 0; private clock = 0; private slow = 0; private frames = 0;
  private stroked = 0; private turn = 0;
  private tier: number;
  calm = false; // reduced motion: no movement, just the result

  constructor(private canvas: HTMLCanvasElement, private opt: { first?: World; still?: boolean; ratio?: number; tier?: number; onTier?: (t: number) => void; ready?: () => void; fail?: () => void } = {}) {
    this.tier = Math.min(opt.tier ?? 0, TIERS.length - 1);
    this.gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power", preserveDrawingBuffer: opt.still });
    this.ok = !!this.gl;
    if (this.ok) this.setup();
    // phones take the graphics chip away from pages in the background now and then: pick up where we were
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.sleep(); this.fw = 0; });
    canvas.addEventListener("webglcontextrestored", () => { const { w, h } = this; this.w = 0; this.setup(); this.resize(w, h); });
  }

  private aside: { COMPLETION_STATUS_KHR: number } | null = null; // the browser can say when a program is compiled
  private begun = false; // the first programs are compiled, and there's something to see
  private setup() {
    const gl = this.gl!;
    this.progs.clear(); this.strands = null; this.begun = false;
    this.aside = gl.getExtension("KHR_parallel_shader_compile"); // before anything is compiled
    this.build("noise"); this.prepare(this.opt.first ?? "fur"); // all at once: the chip works on them side by side
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const texture = (unit: number, wrap: number, min: number) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    this.noise = texture(1, gl.REPEAT, gl.LINEAR_MIPMAP_LINEAR); gl.texStorage2D(gl.TEXTURE_2D, 9, gl.RGBA8, 256, 256);
    texture(0, gl.CLAMP_TO_EDGE, gl.LINEAR);

    const small = () => document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    this.press = small(); this.shine = small();
    this.blob = document.createElement("canvas"); this.blob.width = this.blob.height = 64;
    const b = this.blob.getContext("2d")!, g = b.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2.4})`);
    b.fillStyle = g; b.fillRect(0, 0, 64, 64);
  }
  private noise!: WebGLTexture;
  /* the clouds, dust and cells the places are made from, drawn once by the graphics chip itself */
  private begin() {
    const gl = this.gl!, into = gl.createFramebuffer();
    this.begun = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.noise, 0);
    gl.viewport(0, 0, 256, 256);
    if (this.use("noise")) gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(into);
    gl.activeTexture(gl.TEXTURE1); gl.generateMipmap(gl.TEXTURE_2D);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /* A place's program. Building one takes a moment, so ask for it early: the chip works on it in the background. */
  private build(name: Name): Prog {
    const had = this.progs.get(name);
    if (had) return had;
    const gl = this.gl!, p = gl.createProgram()!;
    CODE(name).forEach((src, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); });
    gl.linkProgram(p);
    const made: Prog = { p }; this.progs.set(name, made);
    return made;
  }
  /* is a place's program finished? (Just using it would make the whole page wait for it.) */
  private built(w: World) {
    const gl = this.gl!, x = this.aside, done = (n: Name) => { const p = this.build(n); return !!p.u || !x || !!gl.getProgramParameter(p.p, x.COMPLETION_STATUS_KHR); };
    return (this.begun || done("noise")) && done(w) && (w !== "petals" || done("leaves")) && (w !== "fur" || done("strands"));
  }
  /* switch to a program and tell it everything it asks for; false = this phone can't run it */
  private use(name: Name, seed = 0, wave = [0, 0, 0, 0]): boolean {
    const gl = this.gl!, x = this.build(name);
    if (!x.u) {
      if (!gl.getProgramParameter(x.p, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.warn(name, gl.getProgramInfoLog(x.p), gl.getAttachedShaders(x.p)?.map((s) => gl.getShaderInfoLog(s))); return false; }
      x.u = {}; gl.useProgram(x.p);
      for (let i = 0; i < gl.getProgramParameter(x.p, gl.ACTIVE_UNIFORMS); i++) { const k = gl.getActiveUniform(x.p, i)!.name; x.u[k] = gl.getUniformLocation(x.p, k)!; }
      if (x.u.uNoise) gl.uniform1i(x.u.uNoise, 1);
    }
    gl.useProgram(x.p);
    const k = Math.max(0, this.nightNow), [c0, c1, c2] = DAY.map((d, i) => { const a = rgb(d), b = rgb(NIGHT[i]); return a.map((v, j) => v + (b[j] - v) * k); }), f = this.finger;
    const all: Record<string, number[]> = {
      uRes: [this.w, this.h], uGrid: [this.fw * CELL, this.fh * CELL], uPx: [this.px], uSize: [this.size], uTime: [this.clock], uSeed: [seed], uNight: [k],
      uC0: c0, uC1: c1, uC2: c2, uGlow: this.red ? [1, 0.2, 0.16] : [1, 0.66, 0.34], uReveal: wave, uFinger: [f.x, f.y, f.now, f.sq],
    };
    if (x.u["uCity[0]"]) gl.uniform4fv(x.u["uCity[0]"], city(seed, this.clock, this.w, this.h, this.size));
    for (const n in all) if (x.u[n]) gl[`uniform${all[n].length as 1 | 2 | 3 | 4}fv`](x.u[n], all[n]);
    return true;
  }

  /* css pixels. Strands are at their natural size on an ordinary phone, finer on small ones (so hands stay easy to read),
     and larger in big windows (so there are never too many). */
  resize(w: number, h: number) {
    if (!this.ok || !w || !h || (w === this.w && h === this.h && this.fw)) return;
    this.w = w; this.h = h;
    this.size = Math.max(0.82, Math.min(1, Math.sqrt((w * h) / 345000)), Math.min(1.9, Math.sqrt((w * h) / 460000)));
    const ratio = this.opt.ratio ?? Math.min(devicePixelRatio || 1, TIERS[this.tier].dpr);
    this.canvas.width = Math.round(w * ratio); this.canvas.height = Math.round(h * ratio); this.px = this.canvas.height / h;
    this.gl!.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.fw = Math.ceil(w / CELL); this.fh = Math.ceil(h / CELL);
    const cells = this.fw * this.fh;
    this.bytes = new Uint8Array(cells * 4);
    for (const k of ["P", "Q", "G", "SX", "SY", "T"] as const) this[k] = new Float32Array(cells);
    for (const c of [this.press, this.shine]) { c.canvas.width = this.fw; c.canvas.height = this.fh; }
    if (this.strands) this.strands.n = 0;
    this.nightNow = -1; this.frames = 0;
    this.stroked = performance.now() - 1200; // a short run at full speed, so a slow phone is noticed right away
    this.wake();
  }

  /* plant the strands: only when there's fur to be seen */
  private grow() {
    if (this.strands?.n) return this.strands;
    const gl = this.gl!, { w, h, size: s } = this, { gap: base } = TIERS[this.tier];
    if (!this.strands) {
      const seg = 6, ribbon: number[] = [], vao = gl.createVertexArray()!, buf = gl.createBuffer()!;
      for (let i = 0; i <= seg; i++) ribbon.push(-1, i / seg, 1, i / seg);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ribbon), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (const [loc, len, off] of [[1, 4, 0], [2, 4, 16], [3, 2, 32]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, len, gl.FLOAT, false, 40, off); gl.vertexAttribDivisor(loc, 1); }
      gl.bindVertexArray(null);
      this.strands = { vao, buf, n: 0 };
    }
    // slow-changing things (which way the pile lies, how the body catches light) are worked out on a coarse grid
    const G = 12, gw = Math.ceil((w + 180) / G) + 2, gh = Math.ceil((h + 180) / G) + 2, coarse = new Float32Array(gw * gh * 3), E = 22;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const x = (i * G - 90) / s, y = (j * G - 90) / s, o = (j * gw + i) * 3;
      coarse[o] = (noise(x * 0.0052 + 3, y * 0.0052 + 3) - 0.5) * 2.6 + (noise(x * 0.021, y * 0.021) - 0.5) * 1.1;
      coarse[o + 1] = (form(x + 0.55 * E, y + 0.83 * E) - form(x - 0.55 * E, y - 0.83 * E)) * -0.55;
      coarse[o + 2] = (noise(x * 0.045, y * 0.045) - 0.5) * 0.3;
    }
    const gap = base * s, M = 70 * s, cols = Math.ceil((w + 2 * M) / gap), rows = Math.ceil((h + 2 * M) / gap);
    const I = new Float32Array(cols * rows * 10), order = Array.from({ length: cols }, (_, i) => i), T = 19 * s;
    const wide = 1.5 * s * (base / 3.7) ** 0.7;
    let seed = 7, k = 0;
    const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let r = rows - 1; r >= 0; r--) { // bottom rows first, so each row hangs over the one below it
      for (let i = cols - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [order[i], order[j]] = [order[j], order[i]]; }
      for (const c of order) {
        const x = -M + (c + R() * 1.3) * gap, y = -M + (r + R() * 3 - 1) * gap;
        const gx = Math.max(0, Math.min(gw - 2, (x + 90) / G)), gy = Math.max(0, Math.min(gh - 2, (y + 90) / G)), i = gx | 0, j = gy | 0, u = gx - i, v = gy - j;
        const at = (n: number) => { const o = (j * gw + i) * 3 + n; return (coarse[o] * (1 - u) + coarse[o + 3] * u) * (1 - v) + (coarse[o + gw * 3] * (1 - u) + coarse[o + gw * 3 + 3] * u) * v; };
        const cx = Math.floor(x / T), cy = Math.floor(y / T);
        I[k++] = x; I[k++] = y; I[k++] = at(0) + (R() - 0.5) * 0.9; I[k++] = 32 * s * (0.62 + 0.76 * R());
        I[k++] = R() - 0.5; I[k++] = wide * (0.62 + 0.7 * R()); I[k++] = (R() - 0.5) * 0.34 + at(2); I[k++] = at(1);
        I[k++] = (cx + 0.5 + (hash(cx, cy) - 0.5) * 0.9) * T - x; I[k++] = (cy + 0.5 + (hash(cx + 9, cy + 9) - 0.5) * 0.9) * T - y;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.strands.buf); gl.bufferData(gl.ARRAY_BUFFER, I, gl.STATIC_DRAW);
    this.strands.n = cols * rows;
    return this.strands;
  }

  /* --- what the pages tell the ground --- */
  /* turn into another place: at once, or spreading out from (x, y) as soon as it can be drawn. reach = it's at the labels */
  go(to: Ground, x?: number, y = 0, reach?: () => void) {
    const was = this.coming?.to ?? this.ground;
    if (!this.ok || (to.world === was.world && to.seed === was.seed)) return reach?.();
    this.prepare(to.world);
    if (this.coming?.t) this.ground = was; // still spreading: that one is there now
    this.coming = x === undefined || this.calm || !this.fw ? null : { to, x, y, t: 0, reach };
    if (!this.coming) { this.ground = to; reach?.(); }
    this.wake();
  }
  /* it will turn into this one soon: get it ready */
  prepare(w: World) {
    if (!this.ok) return;
    if (!this.build(w).u || (w === "fur" && !this.strands?.n)) this.soon = w;
    if (w === "petals") this.build("leaves");
    if (w === "fur") this.build("strands");
  }
  private soon: World | null = null; // its first drawing is slow: done in a single pixel, before anyone sees it
  mark(key: string, m: Mark | null) {
    const had = this.marks.get(key);
    if (m) this.marks.set(key, had ? Object.assign(had, { glow: 0, turn: 0, flip: false, still: false, gone: false }, m) : { ...m, now: 0, lit: 0 });
    else if (had) { had.depth = 0; had.glow = 0; had.gone = true; }
    this.wake();
  }
  setLights(l: Light[]) { this.lights = l; this.wake(); }
  setNight(on: boolean) { this.night = on ? 1 : 0; this.wake(); }
  /* light through the ground is warm; for a heart it's red */
  setRed(on: boolean) { this.red = on; this.wake(); }
  touch(x: number, y: number) { Object.assign(this.finger, { x, y, on: 1 }); this.wake(); }
  lift() { this.finger.on = 0; this.finger.squeeze = 0; this.wake(); }
  /* the fur closes around the finger and holds it back */
  squeeze(on: boolean) { this.finger.squeeze = on ? 1 : 0; this.wake(); }
  stroke(x: number, y: number, dx: number, dy: number) {
    if (!this.ok || this.calm) return;
    const r = 34 * this.size, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 10) * 0.55;
    const x0 = Math.max(0, ((x - r) / CELL) | 0), x1 = Math.min(this.fw - 1, ((x + r) / CELL) | 0), y0 = Math.max(0, ((y - r) / CELL) | 0), y1 = Math.min(this.fh - 1, ((y + r) / CELL) | 0);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const q = 1 - Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - y) / r;
      if (q <= 0) continue;
      const o = j * this.fw + i, m = q * k;
      this.SX[o] += ((dx / d) * 0.8 - this.SX[o]) * m; this.SY[o] += ((dy / d) * 0.8 - this.SY[o]) * m;
      this.T[o] = Math.max(this.T[o], Math.min(0.62, (q - 0.42) * 3)); // a fingertip's width
    }
    this.stroked = performance.now();
    this.wake();
  }

  wake() { if (this.ok && this.fw && !this.raf && !this.opt.still) { this.last = 0; this.raf = requestAnimationFrame(this.frame); } }
  sleep() { cancelAnimationFrame(this.raf); this.raf = 0; }
  destroy() { this.sleep(); this.gl?.getExtension("WEBGL_lose_context")?.loseContext(); }

  private frame = (t: number) => {
    this.raf = 0;
    if (!this.begun) {
      if (!this.built(this.ground.world)) { this.raf = requestAnimationFrame(this.frame); return; }
      this.begin(); this.opt.ready?.();
    }
    const dt = this.last ? t - this.last : 16;
    // only as smooth as it needs to be: 60 while touched or moving, 30 for falling snow, 24 for twinkling and breathing
    const busy = this.finger.on || this.finger.now > 0.01 || t - this.stroked < 3000 || this.moving || this.coming;
    if (this.last && dt < (busy ? 14 : this.ground.world === "fur" ? 38 : 30)) { this.raf = requestAnimationFrame(this.frame); return; }
    this.last = t;
    // a hand that only breathes needs just a few updates a second; what falls, flows or flickers comes from the clock
    const more = busy || !(this.turn++ % 3) ? this.step(Math.min(dt, 60), t) : (this.calm || (this.clock += dt / 1000), true);
    this.paint();
    this.pace(dt, !!busy);
    if (this.ok && (more || this.lights.length)) this.raf = requestAnimationFrame(this.frame);
  };

  /* too slow for this phone? Fewer strands and pixels, and remember it for next time. */
  private pace(dt: number, busy: boolean) {
    if (!busy || dt > 200 || this.coming) return;
    this.frames++;
    this.slow = this.slow * 0.9 + Math.min(dt, 50) * 0.1;
    if (this.frames < 25) { this.slow = Math.min(this.slow, 20); return; }
    if (this.slow > 27 && this.tier < TIERS.length - 1) {
      this.tier++; this.slow = 16;
      this.opt.onTier?.(this.tier);
      const { w, h } = this; this.w = 0; this.resize(w, h);
    }
  }

  private moving = false;
  private step(dt: number, t: number): boolean {
    const { press: c, shine: g, fw, fh, P, Q, SX, SY, T, finger: f } = this, calm = this.calm || this.opt.still, furry = (this.coming?.to ?? this.ground).world === "fur";
    if (!calm) this.clock += dt / 1000;
    let moving = false, breathing = false;
    const next = this.coming;
    if (next && (next.t || this.built(next.to.world))) {
      next.t += dt / WAVE;
      if (next.t > LABELS / WAVE) { next.reach?.(); next.reach = undefined; }
      if (next.t >= 1) { this.ground = next.to; this.coming = null; }
    }
    for (const x of [c, g]) { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, fw, fh); x.scale(1 / CELL, 1 / CELL); x.fillStyle = x.strokeStyle = "#fff"; }
    for (const [key, m] of this.marks) {
      // a waiting hand breathes a little, so you can see it's alive and meant to be touched
      const want = m.depth * (m.still || calm || m.gone ? 1 : 0.94 + 0.06 * Math.sin(t / 900));
      m.now += (want - m.now) * (calm ? 1 : ease(dt, want > m.now ? 90 : 380));
      m.lit += ((m.glow ?? 0) - m.lit) * (calm ? 1 : ease(dt, 70));
      if (Math.abs(m.depth - m.now) > 0.09 || Math.abs((m.glow ?? 0) - m.lit) > 0.02) moving = true;
      if (!m.still && !calm && m.depth) breathing = true;
      if (m.gone && m.now < 0.01) { this.marks.delete(key); continue; }
      c.globalAlpha = Math.max(0, Math.min(1, m.now)); draw(c, m.shape, m.x, m.y, m.size, m.turn, m.flip);
      if (m.lit > 0.01) { g.globalAlpha = Math.min(1, m.lit); draw(g, m.shape, m.x, m.y, m.size, m.turn, m.flip); }
    }
    f.now += (f.on - f.now) * (calm ? 1 : ease(dt, f.on ? 60 : 260));
    f.sq += (f.squeeze - f.sq) * (calm ? 1 : ease(dt, 160));
    if (Math.abs(f.on - f.now) > 0.01 || Math.abs(f.squeeze - f.sq) > 0.01) moving = true;
    if (f.now > 0.01) { c.globalAlpha = f.now; c.beginPath(); c.ellipse(f.x, f.y, 23 * this.size, 28 * this.size, 0, 0, 7); c.fill(); }
    g.globalCompositeOperation = "lighter";
    for (const [i, l] of this.lights.entries()) {
      g.globalAlpha = Math.min(1, l.a * (calm ? 1 : 0.88 + 0.12 * Math.sin(t / 700 + i * 2.4)));
      g.drawImage(this.blob, l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }
    g.globalCompositeOperation = "source-over"; c.globalAlpha = g.globalAlpha = 1;

    const shines = this.lights.length > 0 || [...this.marks.values()].some((m) => m.lit > 0.01), N = fw * fh, out = this.bytes;
    const a = c.getImageData(0, 0, fw, fh).data, b = shines ? g.getImageData(0, 0, fw, fh).data : null;
    const up = calm ? 1 : ease(dt, 45), down = calm ? 1 : ease(dt, 330), fade = calm ? 0 : Math.exp(-dt / 1900), melt = Math.exp(-dt / 6000);
    let change = 0;
    for (let i = 0; i < N; i++) {
      const d = a[i * 4 + 3] / 255 - P[i];
      const e = d * (d > 0 ? up : down);
      if (e > change) change = e; else if (-e > change) change = -e;
      P[i] += e; SX[i] *= fade; SY[i] *= fade; T[i] *= melt;
      Q[i] = furry || P[i] > T[i] ? P[i] : T[i]; // in fur a stroke only turns the pile; anywhere else it leaves a trail
    }
    if (change > 0.004) moving = true;
    // soften the edge a little, both ways, twice
    const soft = (src: Float32Array, dst: Float32Array, o: number) => {
      for (let i = 0; i < o; i++) { dst[i] = src[i]; dst[N - 1 - i] = src[N - 1 - i]; }
      for (let i = o; i < N - o; i++) dst[i] = src[i] * 0.5 + (src[i - o] + src[i + o]) * 0.25;
    };
    soft(Q, this.G, 1); soft(this.G, Q, fw); soft(Q, this.G, 1); soft(this.G, Q, fw);
    const D = Q, s = 74 * this.size, clamp = (v: number) => (v < -1 ? -1 : v > 1 ? 1 : v), pile = furry ? 1 : 0;
    for (let y = 0, i = 0; y < fh; y++) for (let x = 0; x < fw; x++, i++) {
      let cx = (D[x ? i - 1 : i] - D[x < fw - 1 ? i + 1 : i]) * 1.85 + SX[i] * pile, cy = (D[y ? i - fw : i] - D[y < fh - 1 ? i + fw : i]) * 1.85 + SY[i] * pile;
      if (furry && f.sq > 0.01) {
        const dx = f.x - (x + 0.5) * CELL, dy = f.y - (y + 0.5) * CELL, q = dx * dx + dy * dy;
        if (q < s * s) { const d = Math.sqrt(q) || 1, k = f.sq * Math.min(1, (1 - d / s) * 2.2); cx = cx * (1 - k) + (dx / d) * k; cy = cy * (1 - k) + (dy / d) * k; }
      }
      out[i * 4] = 128 + clamp(cx) * 127; out[i * 4 + 1] = 128 + clamp(cy) * 127; out[i * 4 + 2] = D[i] * 255 * (1 - f.sq * 0.35 * pile); out[i * 4 + 3] = b ? b[i * 4 + 3] : 0;
    }
    if (this.nightNow !== this.night) { this.nightNow = this.nightNow < 0 || calm ? this.night : this.nightNow + (this.night - this.nightNow) * ease(dt, 260); if (Math.abs(this.night - this.nightNow) < 0.01) this.nightNow = this.night; else moving = true; }
    this.moving = moving;
    return moving || !!this.coming || (!calm && (breathing || !furry)) || performance.now() - this.stroked < 6000;
  }

  private paint() {
    const gl = this.gl!, c = this.coming;
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.fw, this.fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.bytes);
    if (this.soon && this.built(this.soon)) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); this.show({ world: this.soon, seed: 0 }); gl.disable(gl.SCISSOR_TEST); this.soon = null; }
    this.show(this.ground);
    if (!c?.t) return;
    const wide = 110 * this.size, far = Math.hypot(Math.max(c.x, this.w - c.x), Math.max(c.y, this.h - c.y)) + wide * 1.5;
    this.show(c.to, [c.x, c.y, (1 - (1 - c.t) ** 1.8) * far, wide]);
  }
  private show(g: Ground, wave?: number[]) {
    const gl = this.gl!;
    if (!this.use(g.world, g.seed, wave)) { if (g.world !== "fur") this.show({ ...HOME }, wave); else if (!gl.isContextLost()) { this.ok = false; this.opt.fail?.(); } return; } // this phone can't draw that place: fur, then
    gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (g.world === "petals" && this.use("leaves", g.seed, wave)) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, leaves(this.w, this.h, this.size));
    if (g.world === "fur" && this.use("strands", g.seed, wave)) { const s = this.grow(); gl.bindVertexArray(s.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 14, s.n); }
  }

  /* one finished picture (share cards) */
  async still(clock = 0) {
    while (!this.built(this.ground.world)) await new Promise((r) => setTimeout(r, 25));
    this.begin(); this.clock = clock; this.step(16, 0); this.paint();
    if (!this.ok || this.gl!.isContextLost()) throw new Error("no fur here");
  }
}
