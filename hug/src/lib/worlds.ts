/* The places a hand can be pressed into. The first is the plush Punch held on to; the others are somewhere else every time:
   a stranger's hand is always in the same place for everyone (it follows from the hold's id), so when you press it, you're
   there too.
   Each place is a small program for the graphics chip: given a point on the screen and how deep it's pressed there, what
   colour is it? lib/fur.ts runs them. How the labels look in each place is in globals.css, under [data-world]. */

export const WORLDS = ["fur", "snow", "window", "sand", "cave", "petals", "heat", "sequins"] as const;
export type World = (typeof WORLDS)[number];
/* where you are, and which of its many looks (0 to 1) */
export type Ground = { world: World; seed: number };
export const HOME: Ground = { world: "fur", seed: 0 };

/* "Someone in Lagos left their hand ___" */
export const WHERE: Record<World, string> = {
  fur: "in the fur", snow: "in the snow", window: "on a misty window", sand: "in the wet sand", cave: "on a cave wall",
  petals: "in fallen petals", heat: "on a cold wall, still warm", sequins: "in the sequins",
};

/* Runs in the page before anything is painted: the very first time it's the plush, then every visit starts in a place you
   haven't seen for the longest. l.places = the places you've seen, the latest last (usePlace adds to it). */
export const FIRST_PLACE = `try{var l=localStorage,W=${JSON.stringify(WORLDS)},s=JSON.parse(l.places||"[]"),w=W[0],f=W.filter(function(x){return s.indexOf(x)<0});if(l.still!=="true"){if(s.length){f=f.length?f:s.slice(0,3);w=f[Math.floor(Math.random()*f.length)]}l.places=JSON.stringify(s.filter(function(x){return x!==w}).concat(w));if(w!=="fur")document.documentElement.dataset.world=w}}catch(e){}`;

/* the same hold (or match, or night) is the same place for everybody */
export function groundOf(key: string | number): Ground {
  let h = 2166136261;
  for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = (Math.imul(h ^ (h >>> 13), 3266489909) ^ (h >>> 16)) >>> 0;
  return { world: WORLDS[h % WORLDS.length], seed: ((h >>> 8) % 9973) / 9973 };
}

/* clouds (R, G), dust (B) and cells (A) that repeat without a seam: every place is made from this one small picture */
export const NOISE = `#version 300 es
precision highp float; out vec4 o;
uint mixed(uint v) { uint s = v * 747796405u + 2891336453u, w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float hash(ivec2 c, int n, uint k) { c = ((c % n) + n) % n; return float(mixed(uint(c.x) + mixed(uint(c.y) + mixed(k)))) / 4294967295.; }
float lean(ivec2 c, vec2 f, int n, uint k) { float a = 6.2832 * hash(c, n, k); return dot(vec2(cos(a), sin(a)), f); }
float waves(vec2 p, int n, uint k) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.); ivec2 c = ivec2(i);
  return mix(mix(lean(c, f, n, k), lean(c + ivec2(1, 0), f - vec2(1, 0), n, k), u.x), mix(lean(c + ivec2(0, 1), f - vec2(0, 1), n, k), lean(c + 1, f - 1., n, k), u.x), u.y);
}
float cloud(vec2 p, int n, uint k) { float s = 0., a = 1.; for (int i = 0; i < 5; i++) { s += a * waves(p * float(n), n, k + uint(i)); a *= .5; n *= 2; } return .5 + .62 * s; }
void main() {
  vec2 p = gl_FragCoord.xy / 256., q = p * 14.; float d = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 c = ivec2(floor(q)) + ivec2(x, y); d = min(d, length(vec2(c) + vec2(hash(c, 14, 40u), hash(c, 14, 41u)) - q)); }
  o = vec4(cloud(p, 4, 1u), cloud(p, 8, 9u), hash(ivec2(gl_FragCoord.xy), 256, 77u), d);
}`;

/* a new place spreads out from under a hand (uReveal: xy = where, z = how far, w = how soft its edge is).
   front: how far behind that edge a point is; below 0 it isn't there yet */
export const SPREAD = `uniform vec4 uReveal;
float front(vec2 p, sampler2D noise) { return uReveal.w > 0. ? (uReveal.z - distance(p, uReveal.xy)) / uReveal.w - (texture(noise, p / 520.).r - .5) * 1.7 : 9.; }
`;

/* what every place starts with. p = the point in css pixels, f = the field there: which way it slopes (rg), how deep it's
   pressed (b), how much light comes through (a) */
const START = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uField, uNoise;
uniform vec2 uRes, uGrid; uniform float uPx, uTime, uSize, uSeed, uNight; uniform vec3 uGlow, uC0; uniform vec4 uFinger;
out vec4 o;
${SPREAD}vec4 N(vec2 q) { return texture(uNoise, q); }
float dust(vec2 q) { return texelFetch(uNoise, ivec2(floor(q)) & 255, 0).b; }
vec4 F(vec2 p) { // the field, smooth between its cells (a B-spline), so light on it shows no grid
  vec2 n = vec2(textureSize(uField, 0)), u = p / uGrid * n - .5, i = floor(u), f = u - i, g = 1. - f;
  vec2 w1 = 2. / 3. - .5 * f * f * (2. - f), w3 = f * f * f / 6., a = g * g * g / 6. + w1, b = 1. - a, s = (i - .5 + w1 / a) / n, t = (i + 1.5 + w3 / b) / n;
  return (texture(uField, s) * a.x + texture(uField, vec2(t.x, s.y)) * b.x) * a.y + (texture(uField, vec2(s.x, t.y)) * a.x + texture(uField, t) * b.x) * b.y;
}
vec2 slope(vec4 f) { return (f.rg - .50196) * 2.; }
/* which way broad, soft ground leans. The steps are wide, so the few levels of the small picture don't show */
vec2 hills(vec2 q, float size, float e) {
  vec2 x = vec2(e, 0), y = vec2(0, e);
  return vec2(textureLod(uNoise, (q + x) / size, 3.).r - textureLod(uNoise, (q - x) / size, 3.).r, textureLod(uNoise, (q + y) / size, 3.).r - textureLod(uNoise, (q - y) / size, 3.).r);
}
`;
const END = `
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uPx - gl_FragCoord.y) / uPx;
  float in_ = front(p, uNoise), m = smoothstep(0., .5, in_), rim = 1. - smoothstep(.1, 1.1, in_); if (m <= 0.) discard;
  vec3 c = world(p, F(p)) + rim * rim * vec3(1., .86, .62) * .6 + (dust(gl_FragCoord.xy) - .5) / 128.;
  o = vec4(clamp(c, 0., 1.) * m, m);
}`;

/* the lights of the city behind the window: for each where and how big, then its colour and how bright right now */
export const LAMPS = 22;
export function city(seed: number, t: number, w: number, h: number, size: number) {
  const out: number[] = [], one = (n: number) => { const v = Math.sin((n + Math.floor(seed * 90)) * 91.345 + 3.1) * 4375.85; return v - Math.floor(v); };
  for (let i = 0; i < LAMPS; i++) {
    const k = one(i + 0.7), x = ((i + one(i) * 0.3) * 0.7548777) % 1, y = ((i + one(i + 0.5) * 0.3) * 0.5698403) % 1; // spread evenly, in no pattern
    // the first few are always right behind the hand
    out.push(...(i < 6 ? [w / 2 + (x - 0.5) * 240 * size, h * 0.445 + (y - 0.5) * 270 * size] : [(x * 1.1 - 0.05) * w, (0.16 + 0.84 * y) * h]), 1 / ((17 + 29 * one(i + 0.3)) * size), 0);
    out.push(...(k < 0.38 ? [1, 0.62, 0.24] : k < 0.6 ? [1, 0.3, 0.2] : k < 0.78 ? [1, 0.86, 0.66] : k < 0.9 ? [0.3, 0.8, 0.76] : [0.45, 0.58, 1]), 0.6 + 0.15 * Math.sin(t * (0.2 + k * 0.5) + i * 4));
  }
  return new Float32Array(out);
}

/* blossom fallen on still, dark water: press, and it goes under */
const POND = `
void pond(out vec3 A, out vec3 B, out vec3 W) { // the petal's tip, its root, the water
  float k = fract(uSeed * 6.1);
  if (k < .55) { A = vec3(1., .86, .895); B = vec3(.93, .47, .60); W = vec3(.035, .085, .105); } // cherry
  else if (k < .8) { A = vec3(1., .80, .30); B = vec3(.93, .50, .10); W = vec3(.045, .070, .110); } // ginkgo yellow
  else { A = vec3(.985, .975, .94); B = vec3(.78, .80, .60); W = vec3(.03, .10, .085); } // white plum
}
vec3 under(vec3 c, vec3 W, vec4 f) { // under the hand it's below the surface: dark, with the sky's light bent round the edge
  vec2 sl = slope(f); c = mix(c, W * 1.5 + c * mix(vec3(.10, .20, .24), vec3(.05, .11, .14), f.b), smoothstep(.22, .58, f.b));
  c += vec3(.62, .80, .88) * (smoothstep(.10, .75, dot(sl, vec2(-.6, -.8))) * .62 + smoothstep(.2, .9, dot(sl, vec2(.6, .8))) * .16) * smoothstep(.08, .4, f.b);
  return mix(c, c * vec3(.09, .12, .27), uNight) + uGlow * f.a * mix(.62, .25 + dot(c, vec3(.5)), uNight);
}`;
/* one petal for every cell of three grids, lying on each other in no particular order */
export const leaves = (w: number, h: number, size: number) => 3 * (Math.ceil(w / (23 * size)) + 3) * (Math.ceil(h / (23 * size)) + 3);
export const LEAF_VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uField, uNoise; uniform vec2 uRes, uGrid; uniform float uSize, uTime, uSeed; uniform vec4 uFinger;
out vec2 vD, vP; flat out vec4 vK;
float dust(vec2 q) { return texelFetch(uNoise, ivec2(floor(q)) & 255, 0).b; }
void main() {
  float s = 23. * uSize; int cols = int(ceil(uRes.x / s)) + 3, n = cols * (int(ceil(uRes.y / s)) + 3), l = gl_InstanceID / n, i = ((gl_InstanceID % n) * 7919) % n; float L = float(l);
  vec2 cell = vec2(i % cols, i / cols), id = cell + L * 77. + floor(uSeed * 40.) * 37.; float a = dust(id), b = dust(id + 101.), h = dust(id + 57.);
  vec2 at = (cell - 1. + fract(L * .37) + .5 + (vec2(a, b) - .5) * .9) * s + vec2(sin(uTime * .05 + L * 2. + a * 2.), cos(uTime * .043 + L + b * 2.)) * (4. + 3. * L) * uSize;
  at -= (texture(uField, at / uGrid).rg - .50196) * 14. * uSize; // nudged aside by whatever presses the water
  float r = s * (.44 + .16 * b) * (1. + .16 * L), turn = 44. * h + sin(uTime * .3 + a * 20.) * .10 + uFinger.z * .5 * exp(-distance(at, uFinger.xy) / (60. * uSize)), c = cos(turn), z = sin(turn);
  vD = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.5 - 1.25; vP = at + vec2(c * vD.x + z * vD.y, -z * vD.x + c * vD.y) * r; vK = vec4(c, z, a, L);
  gl_Position = h < (l == 2 ? .42 : l == 1 ? .22 : .05) ? vec4(2, 2, 2, 1) : vec4(vP / uRes * vec2(2, -2) + vec2(-1, 1), 0, 1);
}`;
export const LEAF_FS = START + POND + `
in vec2 vD, vP; flat in vec4 vK;
float petal(vec2 d) {
  float y = d.y * .5 + .5, w = .74 * pow(max(0., y), .62) * sqrt(max(0., 1. - pow(max(0., y), 5.)));
  return smoothstep(.0, .08, w - abs(d.x)) * step(y, 1.) * smoothstep(.02, .10, length(vec2(d.x * 1.3, d.y - 1.02)) - .15);
}
void main() {
  float a = petal(vD), shade = petal(vD - vec2(vK.x * .20 - vK.y * .28, vK.y * .20 + vK.x * .28)) * .42 * (1. - a); if (a + shade < .01) discard;
  vec3 A, B, W; pond(A, B, W); vec4 f = F(vP); float y = vD.y * .5 + .5;
  vec3 c = mix(B, A, smoothstep(.0, .62, y + vK.z * .25)) * (.86 + .20 * smoothstep(-.7, .6, vD.x * (vK.z - .5) * 2. + .3) - .10 * smoothstep(.05, .0, abs(vD.x)) * (1. - y));
  c = under(c * (vK.w < .5 ? .74 : vK.w < 1.5 ? .90 : 1.04), W, f);
  o = vec4(clamp(c, 0., 1.) * a, a + shade * (1. - smoothstep(.1, .4, f.b))) * smoothstep(0., .5, front(vP, uNoise));
}`;

const LOOK: Record<World, string> = {
  /* only the dark between the strands: the strands themselves are drawn on top (lib/fur.ts) */
  fur: `vec3 world(vec2 p, vec4 f) { return uC0 * .9; }`,

  snow: `
float flakes(vec2 p, float s, float fall) {
  vec2 q = p / s + vec2(sin(uTime * .35 + s) * .4, -uTime * fall), c = floor(q); float a = dust(c + 11.), b = dust(c + 57.);
  return smoothstep(.12 * b + .05, .0, length(fract(q) - .5 - vec2(a - .5, b - .5) * .7)) * step(.55, dust(c + 91.));
}
vec3 world(vec2 p, vec4 f) {
  vec2 q = p / uSize + floor(uSeed * 40.) * 97.; float b = f.b, k = fract(uSeed * 7.3), grain = dust(q * .9) - .5;
  vec2 g = hills(q, 1900., 70.) * 2.1 + hills(q + 400., 640., 26.) * .55;
  const vec3 L = vec3(-.62, -.5, .6);
  vec3 n = normalize(vec3(-g - slope(f) * 1.35 - grain * .07, 1.)); float d = dot(n, L), under = max(0., b - F(p + L.xy * 17. * uSize).b);
  vec3 sun = mix(vec3(1., .985, .955), vec3(1., .90, .845), k), sky = mix(vec3(.36, .53, .83), vec3(.42, .41, .74), k);
  vec3 c = mix(sky, sun, smoothstep(-.10, .74, d));
  c *= 1. - b * vec3(.36, .21, .05) - under * vec3(.34, .24, .08); // light that goes deep into snow comes back blue
  c += grain * .045;
  float s = dust(q * .8 + 9.); c += step(.9945, s) * smoothstep(.1, 1., sin(uTime * 1.3 + s * 9000.)) * .55;
  c = mix(c, c * vec3(.11, .17, .37), uNight); c = mix(c, uGlow * (.55 + .6 * d), f.a * mix(.55, .92, uNight));
  return mix(c, vec3(1.) - uNight * .45, clamp(.9 * flakes(p, 52. * uSize, .75) + .75 * flakes(p + 300., 30. * uSize, .8) + .5 * flakes(p + 900., 17. * uSize, .9), 0., 1.));
}`,

  /* night, rain, and the lights of a city, out of focus behind the mist. A hand wipes the mist away */
  window: `
uniform vec4 uCity[${LAMPS * 2}];
float h1(float n) { return fract(sin(n * 91.345 + 3.1) * 4375.85); }
vec3 city(vec2 p, float mist) { // mist 0: sharp discs of light; 1: only their glow
  vec3 c = mix(vec3(.022, .038, .085), vec3(.105, .066, .075), smoothstep(.1, 1., p.y / uRes.y)), far = vec3(0);
  for (int i = 0; i < ${LAMPS}; i++) {
    vec4 at = uCity[i * 2], hue = uCity[i * 2 + 1]; vec2 e = (p - at.xy) * at.z; float d = dot(e, e); if (d > 13.) continue;
    c += hue.rgb * smoothstep(1., .88, d) * (.36 + .4 * smoothstep(.36, .96, d)) * hue.a * (1. - mist);
    far += hue.rgb * exp(-d * .32);
  }
  return c + far * .3 * mix(.35, 1., mist);
}
/* drops running down the glass: where they bend the light (xy) and how much mist they've wiped off (z) */
vec3 rain(vec2 p, vec2 s, float speed) {
  vec2 q = p / s; float col = floor(q.x), r = h1(col + s.x); q.y -= uTime * speed * (.6 + .8 * r) + r * 9.;
  float row = floor(q.y), k = h1(row * 7.13 + col * 1.7); vec2 f = fract(q);
  if (k < .62) return vec3(0);
  float x = .5 + (k - .81) * 1.5 + sin(p.y * .03 + k * 20.) * .05, y = .80;
  vec2 d = (f - vec2(x, y)) * s; float R = 5.4 * uSize * (.5 + k * .7), a = smoothstep(R, R * .6, length(d * vec2(1., d.y < 0. ? .6 : 1.)));
  float trail = smoothstep(R * .75, R * .3, abs(d.x + sin(p.y * .19) * .8)) * smoothstep(.0, .55, f.y) * step(f.y, y);
  float cell = floor(p.y / 11.), bead = smoothstep(2.4, .8, length(vec2(d.x + (h1(cell + col) - .5) * 3., (fract(p.y / 11.) - .5) * 11.))) * step(.5, h1(cell * 3.1 + col)) * trail;
  return vec3(d / R * max(a, bead * .5), max(a, trail * .7));
}
vec3 world(vec2 p, vec4 f) {
  vec3 r = rain(p, vec2(58., 210.) * uSize, .16) + rain(p + 131., vec2(37., 150.) * uSize, .11);
  float clear = clamp(max(smoothstep(.12, .62, f.b), r.z), 0., 1.), beads = N(p / (96. * uSize)).a, k = N(p / 700. + uSeed).r;
  float edge = f.b * (1. - f.b) * 4.;
  float mist = (1. - clear) * (.86 + .28 * (k - .5) + .10 * smoothstep(.34, .05, beads));
  vec3 c = city(p + r.xy * 26. * uSize, mist);
  vec3 grey = mix(vec3(.235, .29, .385), vec3(.36, .335, .36), smoothstep(.15, 1., p.y / uRes.y + (k - .5) * .5));
  c = mix(c, grey + c * .85, mist * .82);
  c += (dust(p * 1.4) - .5) * .05 * mist + edge * .07 * vec3(.8, .9, 1.) + smoothstep(.25, .8, -r.x * .5 - r.y) * .26;
  return c * (1. - .25 * uNight) + uGlow * f.a * (.25 + .75 * mist);
}`,

  /* golden evening, and the sea comes up to just below the hand, again and again */
  sand: `
vec3 world(vec2 p, vec4 f) {
  vec2 q = p / uSize + floor(uSeed * 40.) * 131.; float b = f.b, k = fract(uSeed * 5.7), low = N(q / 900.).r;
  // the wave: up quickly, back slowly
  float T = uTime / 9.5 + uSeed, up = fract(T), go = up < .32 ? sin(up / .32 * 1.5708) : cos((up - .32) / .68 * 1.5708); go *= go;
  float bend = (textureLod(uNoise, vec2(p.x / 1500., floor(T) * .37), 2.).r - .5) * 150. + (textureLod(uNoise, vec2(p.x / 520., floor(T) * .71), 2.).g - .5) * 40. + (N(p / 140.).r - .5) * 7.;
  float sz = uSize * min(1., uRes.y / 720.), shore = uRes.y - (112. + 96. * go - bend) * sz, line = uRes.y - (212. - (textureLod(uNoise, vec2(p.x / 1500., .37), 2.).r - .5) * 130.) * sz;
  float sea = p.y - shore, wet = smoothstep(-60., 30., p.y - line);
  // ripples the wind has left, washed flat where the water has been
  float w = dot(q, vec2(.045, .17)) + (low - .5) * 15. + sin(q.x * .021) * .7; vec2 g = hills(q, 1500., 60.) * 1.4 + vec2(.045, .17) * cos(w) * 1.25 * (1. - wet) * (.45 + .8 * N(q / 700.).g);
  const vec3 L = vec3(-.62, -.5, .6);
  float under = max(0., b - F(p + L.xy * 15. * uSize).b), g1 = dust(q * 1.1), g2 = dust(q * 1.1 + 40.);
  vec3 n = normalize(vec3(-g * (1. - b) - slope(f) * 1.35 - (vec2(g1, g2) - .5) * mix(.34, .20, wet), 1.)); float d = dot(n, L);
  vec3 dry = mix(vec3(.96, .78, .55), vec3(.95, .71, .57), k), shade = mix(vec3(.47, .29, .22), vec3(.45, .26, .30), k);
  vec3 c = mix(shade, dry, smoothstep(-.05, .80, d)); float gr = dust(q * 1.3 + 7.);
  c *= .95 + .10 * gr; c = mix(c, vec3(.33, .21, .16), step(.99, gr) * .5);
  c *= mix(vec3(1.), vec3(.67, .61, .59), wet) * (1. - b * vec3(.25, .30, .32) - under * vec3(.36, .36, .30));
  c += wet * pow(max(0., dot(normalize(vec3(-g * .8 - slope(f) * .6, 1.)), normalize(vec3(-.30, -.42, .85)))), 22.) * vec3(1., .76, .52) * .30;
  if (sea > -30. * uSize) {
    vec2 s = p / uSize + vec2(sin(uTime * .3) * 9., (1. - go) * 60.); float deep = smoothstep(0., 200. * uSize, sea), in_ = smoothstep(0., 2.5, sea);
    vec2 wob = (N(s / 300. + uTime * .008).rg - .5) * .10; float web = N(s * vec2(.8, 1.) / 330. + wob).a, thin = N(s / 210. + wob + .4).a;
    float lace = smoothstep(.36, .50, web + (low - .5) * .3) * smoothstep(165. * uSize, 12., sea), veil = smoothstep(.44, .60, thin) * smoothstep(90. * uSize, 0., sea) * .7;
    vec3 water = mix(c * vec3(.74, .93, .90), mix(vec3(.10, .43, .45), vec3(.19, .36, .46), k), .22 + .68 * deep);
    water += smoothstep(.30, .0, abs(textureLod(uNoise, s * vec2(.6, 1.6) / 600. + uTime * .006, 1.).g - .5) * 6.) * .10 * vec3(1., .86, .66) * (.4 + .6 * deep);
    float foam = max(smoothstep(15. * uSize, 1., sea) * (.72 + .28 * gr), max(lace * .85, veil));
    c = mix(c, water, in_); c = mix(c, vec3(1., .97, .92) * (.92 + .08 * gr), clamp(foam * in_, 0., 1.));
    c *= 1. - .26 * smoothstep(-9. * uSize, -1., sea) * (1. - in_);
  }
  c = mix(c, c * vec3(.17, .22, .42), uNight);
  return c + uGlow * f.a * (.2 + .55 * d) * (1. + .7 * uNight);
}`,

  /* the oldest way of all to say "I was here": a hand on the rock, and red earth blown around it */
  cave: `
float rock(vec2 q) { return N(q / 820.).r * 7. + N(q / 210.).g * 1.5; }
float around(vec2 p, float r) { // how much hand is near, r px in every direction
  float s = 0.; for (int i = 0; i < 9; i++) { float a = float(i) * .698 + r; s = max(s, texture(uField, (p + vec2(cos(a), sin(a)) * r) / uGrid).b); } return s;
}
vec3 world(vec2 p, vec4 f) {
  vec2 q = p / uSize + floor(uSeed * 40.) * 173.; float k = fract(uSeed * 5.7), e = 2.2, h = rock(q), t = uTime;
  vec2 g = vec2(rock(q + vec2(e, 0)) - h, rock(q + vec2(0, e)) - h) / e;
  // a torch, somewhere low on the left
  float fl = .86 + .14 * N(vec2(t * .11, .3)).r + .10 * (N(vec2(t * .53, .8)).g - .5);
  vec2 lamp = vec2(-.12, .92) * uRes + vec2(N(vec2(t * .2, .1)).r - .5, 0.) * 40.; vec2 to = lamp - p; float far = length(to) / uRes.y;
  vec3 L = normalize(vec3(to / uRes.y * 1.5, .75)), n = normalize(vec3(-g * 5.2 - slope(f) * .16, 1.)); float d = max(0., dot(n, L));
  float crack = N(q / 1000. + (N(q / 420.).rg - .5) * .5).a, w = N(q / 1000. + (N(q / 420.).rg - .5) * .5 + vec2(.0022, .0016)).a; crack = smoothstep(.012, .0, abs(crack - w)) * smoothstep(.45, .62, crack);
  vec3 stone = mix(vec3(.86, .69, .50), vec3(.80, .63, .49), k) * (.72 + .56 * N(q / 400. + .5).g) * (1. - .55 * crack);
  // the pigment: thick by the hand, thinner further out, in specks
  float near = max(around(p, 9. * uSize), f.b), mid = max(near * 1., around(p, 21. * uSize) * .82), out_ = max(mid, around(p, 38. * uSize) * .55), blow = max(out_, around(p, 58. * uSize) * .32);
  blow *= .62 + .76 * N(q / 150.).r; float speck = dust(q * .72), grain = dust(q * 1.5 + 60.);
  float paint = smoothstep(.10, .92, blow + (speck - .5) * .52 + (grain - .5) * .3) * (1. - smoothstep(.30, .62, f.b + (grain - .5) * .16));
  vec3 earth = k < .55 ? vec3(.47, .115, .05) : k < .8 ? vec3(.36, .10, .075) : vec3(.10, .065, .06);
  vec3 c = mix(stone, earth, clamp(paint * .93, 0., 1.));
  c *= vec3(1.12, .84, .58) * (.13 + 1.25 * d * fl * exp(-far * 1.15) + .10 * f.b) * 1.22;
  c += uFinger.z * exp(-distance(p, uFinger.xy) / (90. * uSize)) * vec3(.22, .11, .04);
  return mix(c, c * vec3(.26, .30, .56), uNight) + uGlow * f.a * (.2 + .5 * d) * (1. + .5 * uNight);
}`,
  /* only the still, dark water: the petals floating on it are drawn on top (LEAF_VS, LEAF_FS) */
  petals: `
${POND}
vec3 world(vec2 p, vec4 f) {
  vec3 A, B, W; pond(A, B, W); vec2 far = p + slope(f) * 20.;
  // the sky in it, and a slow shimmer
  float sh = N(far / vec2(700., 260.) + vec2(0., uTime * .006)).r + .5 * N(far / vec2(300., 110.) - vec2(uTime * .008, 0.)).g;
  vec3 c = W * (.8 + 1.1 * sh) + vec3(.5, .62, .70) * smoothstep(.98, 1.25, sh) * .14;
  return under(c, W, f);
}`,

  /* what a heat camera sees: whoever was here is still warm */
  heat: `
vec3 warm(float t) {
  vec3 a = vec3(.012, .010, .045), b = vec3(.17, .03, .36), c = vec3(.62, .07, .42), d = vec3(.96, .36, .12), e = vec3(1., .80, .25), g = vec3(1., .985, .88);
  t = clamp(t, 0., 1.) * 5.; return t < 1. ? mix(a, b, t) : t < 2. ? mix(b, c, t - 1.) : t < 3. ? mix(c, d, t - 2.) : t < 4. ? mix(d, e, t - 3.) : mix(e, g, t - 4.);
}
vec3 world(vec2 p, vec4 f) {
  vec2 cell = floor(p / 2.6) * 2.6 + 1.3; vec4 g = F(mix(p, cell, .8)); float spread = 0.;
  for (int i = 0; i < 12; i++) { float a = float(i) * 2.399, r = (10. + float(i) * 5.4) * uSize; spread += texture(uField, (cell + vec2(cos(a), sin(a)) * r) / uGrid).b * (1. - float(i) / 13.); }
  spread /= 6.4;
  float core = g.b * g.b * (.62 + .38 * spread), t = .07 + .10 * textureLod(uNoise, p / 1500. + uSeed, 2.).r + .07 * textureLod(uNoise, p / 420. + uTime * .004, 2.).g;
  t += .36 * spread + .56 * core * (.86 + .28 * (N(p / 260. + uTime * .01).r - .5)) + .5 * f.a;
  t += uFinger.z * .30 * exp(-pow(distance(p, uFinger.xy) / (44. * uSize), 2.));
  t += (dust(cell / 2.6 + floor(uTime * 12.) * 17.) - .5) * .030; // the sensor's own noise
  return warm(t) * (1. - .10 * step(.5, fract(p.y / 5.2)));
}`,

  /* cloth of little mirrors that turn over when you touch them */
  sequins: `
vec3 world(vec2 p, vec4 f) {
  vec3 A, B; int k = int(uSeed * 5.99); // one side, and the other
  if (k == 0) { A = vec3(.03, .30, .36); B = vec3(1., .56, .36); } else if (k == 1) { A = vec3(.07, .11, .44); B = vec3(1., .76, .34); }
  else if (k == 2) { A = vec3(.60, .10, .26); B = vec3(.88, .90, .95); } else if (k == 3) { A = vec3(.02, .33, .22); B = vec3(1., .62, .70); }
  else if (k == 4) { A = vec3(.33, .10, .50); B = vec3(.40, .95, .88); } else { A = vec3(.66, .06, .07); B = vec3(1., .80, .40); }
  float S = 11.5 * uSize, R = .74; vec2 q = p / S, best = vec2(0), at = vec2(0); bool hit = false;
  for (int j = 1; j >= -1; j--) for (int i = -1; i <= 1; i++) { // scales, each row lying over the one below it
    float row = floor(q.y / .62) + float(j); vec2 c = vec2(floor(q.x) + float(i) + .5 + (mod(row, 2.) - .5) * .5, row * .62 + .3), d = q - c;
    if (!hit && length(d) < R) { hit = true; best = d / R; at = c; }
  }
  vec4 g = texture(uField, at * S / uGrid); float r1 = dust(at * 7.), r2 = dust(at * 7. + 33.);
  float turn = smoothstep(.20 + r1 * .26, .40 + r1 * .26, g.b);
  // the cloth has folds, every scale leans its own way, and the light walks slowly over it
  vec2 lean = hills(at * S / uSize + uSeed * 3000., 1300., 60.) * 1.7 + (vec2(r1, r2) - .5) * .40 + slope(g) * .45 + vec2(sin(uTime * .8 + at.y * .22), cos(uTime * .6 + at.x * .19)) * .09;
  vec3 n = normalize(vec3(lean + best * .30, 1.)), H = normalize(vec3(.40 * sin(uTime * .33), -.34, 1.)); float w = max(0., dot(n, H));
  vec3 c = mix(A, B, turn), hot = mix(c, vec3(1.), .55);
  c = c * (.26 + 1.05 * pow(w, 9.)) + hot * pow(w, 70.) * .85;
  float d = length(best); c *= (1. - .50 * smoothstep(.74, 1., d)) * (1. - .34 * smoothstep(.2, -1., best.y)) * (1. - .7 * smoothstep(.17, .10, length(best - vec2(0., -.62))));
  c *= 1. - .30 * turn * (1. - smoothstep(.5, .95, g.b)); if (!hit) c = A * .1;
  return mix(c, c * vec3(.3, .32, .6), uNight) + uGlow * f.a * (.2 + .8 * pow(w, 7.));
}`,
};
export const look = (w: World) => START + LOOK[w] + END;
