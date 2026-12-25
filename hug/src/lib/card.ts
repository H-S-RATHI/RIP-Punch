/* A picture to share: the same place, the same hands, and a label saying what happened. Drawn on the phone. */
import { Fur, type Light, type Mark } from "./fur";
import { HOME, type Ground } from "./worlds";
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
function colours(world: string, night: boolean, ...names: string[]) {
  const el = document.createElement("div"); el.dataset.world = world; if (night) el.dataset.night = ""; document.body.append(el);
  const css = getComputedStyle(el), out = names.map((n) => css.getPropertyValue(`--${n}`).trim()); el.remove();
  return out;
}

export async function drawCard(card: Card, w = 540, h = 675, scale = 2): Promise<HTMLCanvasElement> {
  const wide = w > h, night = card.kind === "sky", icon = card.kind === "icon", ground = card.ground ?? HOME, plush = ground.world === "fur";
  // the hands' place: below the label, or beside it when the picture is wide
  const cx = icon ? w / 2 : wide ? w * 0.73 : w / 2, cy = icon ? h / 2 : wide ? h * 0.5 : h * 0.67, size = icon ? w : wide ? h * 0.84 : w * 0.65;
  const hand = (m: Partial<Mark> & { dx?: number; dy?: number }): Mark => ({ shape: "hand", depth: 1, still: true, ...m, x: cx + (m.dx ?? 0) * size, y: cy + (m.dy ?? 0) * size, size: (m.size ?? 0.7) * size });
  const marks: Mark[] = card.bare ? [] : {
    hold: [hand({ dx: 0.015, turn: 0.08 })],
    icon: [hand({ dx: 0.02, dy: 0.01, size: 0.72, turn: 0.08 })],
    live: [hand({ size: 0.47, dx: -0.225, turn: 0.1, flip: true }), hand({ size: 0.47, dx: 0.225, turn: -0.1 })],
    hug: [0, 1, 2, 3, 4].map((i) => { const a = (i * 144 + 38) * (Math.PI / 180); return hand({ size: 0.5, dx: Math.sin(a) * 0.39, dy: -Math.cos(a) * 0.39, turn: a + Math.PI, flip: i % 2 === 1, depth: 1 - i * 0.08 }); }),
    heart: [hand({ shape: "heart", size: 0.56, dy: 0.02, depth: 0.9, glow: 0.95 })],
    sky: [],
  }[card.kind];

  const el = document.createElement("canvas"), fur = new Fur(el, { still: true, ratio: scale });
  if (!fur.ok) throw new Error("no fur here");
  const lights: Light[] = (card.lights ?? []).map((l) => ({ x: l.x * w, y: l.y * h, r: l.big ? 78 : 48, a: l.big ? 1 : 0.66 }));
  fur.go(ground); fur.setNight(night); fur.setRed(card.kind === "heart"); fur.setLights(lights);
  marks.forEach((m, i) => fur.mark(`m${i}`, m));
  fur.resize(w, h); fur.still(20 + ground.seed * 60);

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
  const [ink, soft, satin, edge, sew, tapeBg, name, felt, thread, shade] = colours(ground.world, night, "ink", "soft", "satin", "edge", "sew", "tape", "name", "felt", "thread", "shade"), dim = (a: number) => `rgb(${shade} / ${a})`;
  // the ring of stitches
  if (!night) {
    const R = size * 0.441, n = MAX_MS / 100, sewn = Math.round((card.ms ?? MAX_MS) / 100);
    c.lineCap = "round";
    for (const [dy, col, lw] of [[size * 0.007, dim(0.6), size * 0.02], [0, thread, size * 0.019]] as const) {
      c.strokeStyle = col; c.lineWidth = lw;
      for (let i = 0; i < sewn; i++) { const a = (i / n) * 2 * Math.PI - Math.PI / 2 + 0.03; c.beginPath(); c.arc(cx, cy + dy, R, a, a + ((2 * Math.PI) / n) * 0.62); c.stroke(); }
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
  const lh = (wide ? 60 : 46) + say.length * big * 1.08 + (card.tape ? tp * 1.42 + 6 : 0) + (small.length ? 10 + small.length * little * 1.37 : 0) + (wide ? 26 : 12), ly = wide ? (h - lh) / 2 : 74;
  c.save(); c.shadowColor = dim(0.65); c.shadowBlur = 22 * scale; c.shadowOffsetY = 12 * scale; c.fillStyle = satin; c.fillRect(lx, ly, lw, lh); c.restore();
  if (plush) {
  const sheen = c.createLinearGradient(lx, ly, lx + lw, ly + lh * 0.3); for (const [at, a] of [[0.12, 0], [0.31, night ? 0.1 : 0.85], [0.47, 0], [1, 0]]) sheen.addColorStop(at, `rgba(255,255,255,${a})`);
  c.fillStyle = sheen; c.fillRect(lx, ly, lw, lh);
  c.fillStyle = edge; c.fillRect(lx, ly, 4, lh); c.fillRect(lx + lw - 4, ly, 4, lh);
  c.fillStyle = night ? "rgba(0,0,0,.1)" : "rgba(40,10,0,.035)"; for (let y = ly; y < ly + lh; y += 3) c.fillRect(lx, y, lw, 1);
  c.strokeStyle = sew; c.lineWidth = 2.4; c.lineCap = "round"; c.setLineDash([8, 7]); c.beginPath(); c.moveTo(lx + 12, ly + 12); c.lineTo(lx + lw - 12, ly + 12); c.stroke(); c.setLineDash([]);
  } else { c.strokeStyle = edge; c.lineWidth = 1.5; c.strokeRect(lx + 7, ly + 7, lw - 14, lh - 14); }
  c.textAlign = "center"; c.textBaseline = "alphabetic";
  let y = ly + (wide ? 46 : 32); const mid = lx + lw / 2;
  font(700, big); c.fillStyle = ink; for (const l of say) { y += big * 1.08; c.fillText(l, mid, y - big * 0.2); }
  if (card.tape) {
    font(700, tp); const t = card.tape.toUpperCase(), tw = c.measureText(t).width + tp * 0.8, th = tp * 1.2;
    y += 6; c.save(); c.shadowColor = dim(0.4); c.shadowBlur = 5 * scale; c.shadowOffsetY = 1.5 * scale; c.fillStyle = tapeBg; c.fillRect(mid - tw / 2, y, tw, th); c.restore();
    c.fillStyle = name; c.fillText(t, mid, y + tp * 0.95); y += tp * 1.42;
  }
  if (small.length) { font(400, little, "--text"); c.fillStyle = soft; y += 6; for (const l of small) { y += little * 1.37; c.fillText(l, mid, y - 6); } }

  // the name, sewn into the fur, and where to find it
  const site = "punch-hold-on.vercel.app";
  { // sewn: big on wide pictures (link previews), which already come with the address below them
    c.save(); c.translate(wide ? lx - 6 : 28, wide ? 34 : 20); const k = wide ? 1.9 : 0.94; c.scale(k, k); c.lineCap = "round"; if (plush) c.setLineDash([5.4, 5.2]); c.lineWidth = 4.6;
    const word = new Path2D("M6 7V35M26 7V35M6 21H26M52 26A9 9 0 1 1 34 26A9 9 0 1 1 52 26M61.5 7V35M87 26A9 9 0 1 1 69 26A9 9 0 1 1 87 26M87 7V35M134.5 21A13.5 14 0 1 1 107.5 21A13.5 14 0 1 1 134.5 21M144 18V35M144 25C144 20 147.500 17.500 151 17.500S158 20 158 25V35");
    c.translate(0, 1.8); c.strokeStyle = dim(0.55); c.stroke(word); c.translate(0, -1.8); c.strokeStyle = thread; c.stroke(word); c.restore();
  }
  if (wide) return out;
  font(700, 22); const sw = c.measureText(site).width + 26, sx = w / 2, sy = h - 46;
  c.fillStyle = felt; c.fillRect(sx - sw / 2, sy, sw, 32); c.fillStyle = thread; c.fillText(site, sx, sy + 23);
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
