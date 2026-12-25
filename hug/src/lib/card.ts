/* A picture to share: the same place, the same hands, and a label saying what happened. Drawn on the phone. */
import { Fur, type Light, type Mark } from "./fur";
import { HOME, type Ground, type World } from "./worlds";
import { MAX_MS } from "./rules";
import { draw } from "./shapes";

export type Card = {
  kind: "hold" | "live" | "hug" | "sky" | "heart" | "icon";
  ground?: Ground; // where
  line: string; // what happened
  tape?: string; // where: LAGOS, NIGERIA
  small?: string;
  ms?: number; // how much of the ring is sewn
  bare?: boolean; // only the fur
  lights?: { x: number; y: number; big: boolean }[]; // the sky, in parts of the picture's width and height
};

const family = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v) || "sans-serif";
/* the colours of a place, from globals.css */
const NAMES = ["ink", "soft", "satin", "edge", "sew", "tape", "name", "felt", "thread", "shade", "done", "mark"] as const;
type Colours = Record<(typeof NAMES)[number], string>;
function colours(world: World, night: boolean) {
  const el = document.createElement("div"); el.dataset.world = world; if (night) el.dataset.night = ""; document.body.append(el);
  const css = getComputedStyle(el), out = Object.fromEntries(NAMES.map((n) => [n, css.getPropertyValue(`--${n}`).trim()])); el.remove();
  return out as Colours;
}

/* the label, made of what it's made of in that place (as in globals.css). HEAD: the room its upper edge needs */
const HEAD: Partial<Record<World, number>> = { window: 20, sequins: 26, snow: 5 }, ROUND: Partial<Record<World, number>> = { snow: 7, cave: 3, petals: 14, sequins: 20 };
const TORN = [4, 2, 4, 1, 3, 2, 5, 2, 3, 0, 3, 2, 4, 1, 3, 2, 5, 2, 3, 1, 4, 2];
const CAP = "M4 13C1 4 14 1 30 3C70-1 110 4 150 2C200-1 250 5 300 2C350 0 400 4 430 2C446 2 451 7 446 14C440 21 428 15 414 14C398 13 392 21 376 19C360 17 352 12 330 13C300 14 296 22 272 19C250 16 240 12 214 13C190 14 184 19 164 17C144 15 130 12 108 14C90 16 84 22 64 19C46 16 38 13 24 17C14 20 7 20 4 13Z";
function drawLabel(c: CanvasRenderingContext2D, world: World, night: boolean, x: number, y: number, w: number, h: number, scale: number, v: Colours) {
  const p = new Path2D(), r = x + w, b = y + h, line = (d: string, col: string, lw: number, dash: number[] = []) => { c.strokeStyle = col; c.lineWidth = lw; c.setLineDash(dash); c.stroke(new Path2D(d)); c.setLineDash([]); };
  if (world === "window") { p.moveTo(x, y); p.lineTo(r, y); p.arc(r, y + 29, 9, -Math.PI / 2, Math.PI / 2, true); p.lineTo(r, b); p.lineTo(x, b); p.arc(x, y + 29, 9, Math.PI / 2, -Math.PI / 2, true); }
  else if (world === "sand") { const n = Math.round(w / 10); for (let i = 0; i <= n; i++) p.lineTo(x + (w * i) / n, y - 6 + TORN[i % 22]); for (let i = n; i >= 0; i--) p.lineTo(x + (w * i) / n, b + 6 - TORN[(i * 5 + 3) % 22]); }
  else if (ROUND[world] && "roundRect" in p) p.roundRect(x, y, w, h, ROUND[world]); else p.rect(x, y, w, h);
  c.save(); c.shadowColor = `rgb(${v.shade} / .65)`; c.shadowBlur = 22 * scale; c.shadowOffsetY = 12 * scale; c.fillStyle = v.satin; c.fill(p); c.restore();
  c.save(); c.clip(p); c.lineCap = "butt";
  const inner = () => { c.strokeStyle = v.edge; c.lineWidth = 1.6; const q = new Path2D(), k = Math.max(0, (ROUND[world] ?? 0) - 4); if (k && "roundRect" in q) q.roundRect(x + 8, y + 8, w - 16, h - 16, k); else q.rect(x + 8, y + 8, w - 16, h - 16); c.stroke(q); };
  if (world === "fur") {
    const sheen = c.createLinearGradient(x, y, r, y + h * 0.3); for (const [at, a] of [[0.12, 0], [0.31, night ? 0.1 : 0.85], [0.47, 0], [1, 0]]) sheen.addColorStop(at, `rgba(255,255,255,${a})`);
    c.fillStyle = sheen; c.fillRect(x, y, w, h);
    c.fillStyle = v.edge; c.fillRect(x, y, 4, h); c.fillRect(r - 4, y, 4, h);
    c.fillStyle = night ? "rgba(0,0,0,.1)" : "rgba(40,10,0,.035)"; for (let i = y; i < b; i += 3) c.fillRect(x, i, w, 1);
    c.lineCap = "round"; line(`M${x + 12} ${y + 12}H${r - 12}`, v.sew, 2.4, [8, 7]);
  } else if (world === "window") {
    for (let i = x + 24, k = 0; i < r - 26; k++) { const bar = [2, 1, 3, 1][k % 4]; c.fillStyle = v.ink; c.globalAlpha = 0.85; c.fillRect(i, y + 9, bar, 11); i += bar + [3, 4, 2, 5][k % 4]; }
    c.globalAlpha = 1; line(`M${x + 16} ${y + 29}H${r - 16}`, v.edge, 2, [6, 5]);
  } else if (world === "petals") { const g = c.createLinearGradient(x, y, x + w * 0.2, b); g.addColorStop(0, "rgba(255,255,255,.17)"); g.addColorStop(0.36, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(x, y, w, h); inner(); }
  else if (world === "heat") for (const [a, d, i, j] of [[x + 8, y + 8, 1, 1], [r - 8, y + 8, -1, 1], [x + 8, b - 8, 1, -1], [r - 8, b - 8, -1, -1]]) line(`M${a + 22 * i} ${d}H${a}V${d + 22 * j}`, v.edge, 2.2);
  else if (world === "sequins") {
    const g = c.createLinearGradient(x, y, r, y + 30); ["#ffd6e8", "#c9f4ff", "#fff3bf", "#e3ccff", "#c8ffe6", "#ffd6e8"].forEach((col, i) => g.addColorStop(i / 5, col)); c.fillStyle = g; c.fillRect(x, y, w, 36);
    c.fillStyle = `rgb(${v.shade} / .8)`; c.beginPath(); c.ellipse(x + w / 2, y + 18, 44, 7.5, 0, 0, 7); c.fill();
  } else if (world !== "sand") inner();
  if (world === "cave") { c.fillStyle = "#a98b63"; for (const [a, d] of [[x + 20, y + 20], [r - 20, y + 20], [x + 20, b - 20], [r - 20, b - 20]]) { c.beginPath(); c.arc(a, d, 3.6, 0, 7); c.fill(); } }
  c.restore();
  if (world === "snow") { c.save(); c.translate(x - 5, y - 10); c.scale((w + 10) / 450, 1.15); c.shadowColor = "rgba(20,40,80,.35)"; c.shadowBlur = 3 * scale; c.shadowOffsetY = 2 * scale; c.fillStyle = "#fff"; c.fill(new Path2D(CAP)); c.restore(); }
}

export async function drawCard(card: Card, w = 540, h = 675, scale = 2): Promise<HTMLCanvasElement> {
  const wide = w > h, night = card.kind === "sky", icon = card.kind === "icon", ground = card.ground ?? HOME, { world } = ground;
  // the hands' place: below the label, or beside it when the picture is wide
  const cx = icon ? w / 2 : wide ? w * 0.73 : w / 2, cy = icon ? h / 2 : wide ? h * 0.5 : h * 0.67 + (HEAD[world] ?? 0) * 0.5, size = icon ? w : wide ? h * 0.84 : w * 0.65;
  const hand = (m: Partial<Mark> & { dx?: number; dy?: number }): Mark => ({ shape: "hand", depth: 1, still: true, ...m, x: cx + (m.dx ?? 0) * size, y: cy + (m.dy ?? 0) * size, size: (m.size ?? 0.7) * size });
  const marks: Mark[] = card.bare ? [] : {
    hold: [hand({ dx: 0.015, turn: 0.08 })],
    icon: [hand({ dx: 0.02, dy: 0.01, size: 0.72, turn: 0.08 })],
    live: [hand({ size: 0.47, dx: -0.225, turn: 0.1, flip: true }), hand({ size: 0.47, dx: 0.225, turn: -0.1 })],
    hug: [0, 1, 2, 3, 4].map((i) => { const a = (i * 144 + 38) * (Math.PI / 180); return hand({ size: 0.5, dx: Math.sin(a) * 0.39, dy: -Math.cos(a) * 0.39, turn: a + Math.PI, flip: i % 2 === 1, depth: 1 - i * 0.08 }); }),
    heart: [hand({ shape: "heart", size: 0.56, dy: 0.02, depth: 0.9, glow: 0.95 })],
    sky: [],
  }[card.kind];

  const el = document.createElement("canvas"), fur = new Fur(el, { first: world, still: true, ratio: scale });
  if (!fur.ok) throw new Error("no fur here");
  const lights: Light[] = (card.lights ?? []).map((l) => ({ x: l.x * w, y: l.y * h, r: l.big ? 78 : 48, a: l.big ? 1 : 0.66 }));
  fur.go(ground); fur.setNight(night); fur.setRed(card.kind === "heart"); fur.setLights(lights);
  marks.forEach((m, i) => fur.mark(`m${i}`, m));
  const beach = world === "sand"; // when the wave is out, and the sea mostly below the picture
  fur.resize(w, beach ? h + 75 : h); await fur.still(beach ? (3.96 - ground.seed) * 9.5 : 20 + ground.seed * 60);

  const out = document.createElement("canvas"); out.width = w * scale; out.height = h * scale;
  const c = out.getContext("2d")!;
  c.drawImage(el, 0, 0); fur.destroy();
  c.scale(scale, scale);
  if (icon) { // seen small: a deeper print than real fur would have
    c.filter = `blur(${size * 0.012}px)`; c.globalAlpha = 0.62; c.fillStyle = c.strokeStyle = "#250800";
    for (const m of marks) draw(c, m.shape, m.x, m.y, m.size, m.turn, m.flip);
    return out;
  }

  // the lights' bright cores
  for (const l of lights) { const r = l.a === 1 ? 7 : 4, g = c.createRadialGradient(l.x, l.y, 0, l.x, l.y, r * 2.2); g.addColorStop(0, "#fff"); g.addColorStop(0.35, "#ffe2b0"); g.addColorStop(1, "rgba(255,183,101,0)"); c.fillStyle = g; c.beginPath(); c.arc(l.x, l.y, r * 2.2, 0, 7); c.fill(); }
  const v = colours(world, night), dim = (a: number) => `rgb(${v.shade} / ${a})`, dots = world !== "fur" && world !== "window" && world !== "heat";
  // the ring of stitches
  if (!night) {
    const R = size * 0.441, n = MAX_MS / 100, sewn = Math.round((card.ms ?? MAX_MS) / 100);
    c.lineCap = "round";
    for (const [dy, col, lw] of [[size * 0.007, dim(0.6), size * 0.02], [0, v.done, size * 0.019]] as const) {
      c.strokeStyle = col; c.lineWidth = dots ? lw * 1.6 : lw;
      for (let i = 0; i < sewn; i++) { const a = (i / n) * 2 * Math.PI - Math.PI / 2 + 0.03; c.beginPath(); c.arc(cx, cy + dy, R, a, a + (dots ? 0.001 : ((2 * Math.PI) / n) * 0.62)); c.stroke(); }
    }
  }

  // the label
  const lw = wide ? w * 0.43 : w - 56, lx = wide ? w * 0.045 : 28, font = (weight: number, px: number, v = "--woven") => { c.font = `${weight} ${px}px ${family(v)}`; };
  const wrap = (s: string, max: number) => { const lines: string[] = []; for (const word of s.split(" ")) { const t = lines.length ? `${lines[lines.length - 1]} ${word}` : word; if (lines.length && c.measureText(t).width <= max) lines[lines.length - 1] = t; else lines.push(word); } return lines; };
  const even = (s: string, max: number) => { let best = wrap(s, max); for (let m = max - 8; m > 80; m -= 8) { const t = wrap(s, m); if (t.length > best.length) break; best = t; } return best; }; // no lonely last word
  const big = wide ? 74 : 43, little = wide ? 29 : 19;
  let tp = big;
  font(700, big); const say = even(card.line, lw - 44);
  if (card.tape) { const t = card.tape.toUpperCase(); font(700, tp); while (c.measureText(t).width > lw - 76 && tp > 18) font(700, --tp); }
  font(400, little, "--text"); const small = card.small ? even(card.small, lw - 50) : [];
  const head = HEAD[world] ?? 0, lh = head + (wide ? 60 : 46) + say.length * big * 1.08 + (card.tape ? tp * 1.42 + 6 : 0) + (small.length ? 10 + small.length * little * 1.37 : 0) + (wide ? 26 : 12), ly = wide ? (h - lh) / 2 : 74;
  drawLabel(c, world, night, lx, ly, lw, lh, scale, v);
  c.textAlign = "center"; c.textBaseline = "alphabetic";
  let y = ly + head + (wide ? 46 : 32); const mid = lx + lw / 2;
  font(700, big); c.fillStyle = v.ink; for (const l of say) { y += big * 1.08; c.fillText(l, mid, y - big * 0.2); }
  if (card.tape) {
    font(700, tp); const t = card.tape.toUpperCase(), tw = c.measureText(t).width + tp * 0.8, th = tp * 1.2;
    y += 6; c.save(); c.shadowColor = dim(0.4); c.shadowBlur = 5 * scale; c.shadowOffsetY = 1.5 * scale; c.fillStyle = v.tape; c.fillRect(mid - tw / 2, y, tw, th); c.restore();
    c.fillStyle = v.name; c.fillText(t, mid, y + tp * 0.95); y += tp * 1.42;
  }
  if (small.length) { font(400, little, "--text"); c.fillStyle = v.soft; y += 6; for (const l of small) { y += little * 1.37; c.fillText(l, mid, y - 6); } }

  // the name, sewn into the fur or written on the ground, and where to find it
  const site = "punch-hold-on.vercel.app";
  { // sewn: big on wide pictures (link previews), which already come with the address below them
    c.save(); c.translate(wide ? lx - 6 : 28, wide ? 34 : 20); const k = wide ? 1.9 : 0.94; c.scale(k, k); c.lineCap = "round";
    if (world === "petals" || world === "sequins") { c.fillStyle = v.felt; c.fillRect(-10, -3, 184, 48); }
    if (world === "fur") c.setLineDash([5.4, 5.2]); c.lineWidth = 4.6;
    const word = new Path2D("M6 7V35M26 7V35M6 21H26M52 26A9 9 0 1 1 34 26A9 9 0 1 1 52 26M61.5 7V35M87 26A9 9 0 1 1 69 26A9 9 0 1 1 87 26M87 7V35M134.5 21A13.5 14 0 1 1 107.5 21A13.5 14 0 1 1 134.5 21M144 18V35M144 25C144 20 147.500 17.500 151 17.500S158 20 158 25V35");
    c.translate(0, 1.8); c.strokeStyle = dim(0.55); if (world === "fur" || night) c.stroke(word); c.translate(0, -1.8); c.strokeStyle = v.mark; c.stroke(word); c.restore();
  }
  if (wide) return out;
  font(700, 22); const sw = c.measureText(site).width + 26, sx = w / 2, sy = h - 46;
  c.fillStyle = v.felt; c.fillRect(sx - sw / 2, sy, sw, 32); c.fillStyle = v.thread; c.fillText(site, sx, sy + 23);
  return out;
}

export async function shareCard(card: Card): Promise<File | null> {
  try {
    await document.fonts?.ready;
    const c = await drawCard(card);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.88));
    return blob && new File([blob], "hold-on.jpg", { type: "image/jpeg" });
  } catch { return null; }
}
