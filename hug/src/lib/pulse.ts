/* Finding a heartbeat. With a fingertip over the camera, each beat makes the skin a little darker for a moment.
   Everything here is plain arithmetic on the average colour of each frame, on the phone itself: no picture is kept,
   and nothing is sent anywhere. Not a medical device: good enough to feel, not to diagnose. */
import { BPM } from "./rules.ts";

export type Sample = { t: number; r: number; g: number; b: number }; // time in ms, average colour 0-255
const HZ = 30, WINDOW = 8; // look at the last 8 seconds, 30 values a second

/* is a fingertip covering the lens? Skin lit from behind is red, whatever the light. */
export const covered = (s: Sample) => s.r > 24 && s.r > s.g * 1.35 && s.r > s.b * 1.35;

/* evenly spaced values, with slow drift removed and flicker smoothed away */
function steady(s: Sample[], c: "r" | "g"): number[] {
  const end = s[s.length - 1].t, start = Math.max(s[0].t, end - WINDOW * 1000), v: number[] = [];
  for (let t = start, i = 0; t <= end; t += 1000 / HZ) {
    while (i < s.length - 2 && s[i + 1].t < t) i++;
    const a = s[i], b = s[i + 1], k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
    v.push(a[c] + (b[c] - a[c]) * k);
  }
  const mean = (i: number, r: number) => { let x = 0, n = 0; for (let j = Math.max(0, i - r); j <= Math.min(v.length - 1, i + r); j++) { x += v[j]; n++; } return x / n; };
  return v.map((_, i) => mean(i, 2) - mean(i, HZ * 0.6));
}

/* beats per minute and how sure (0 to 1), from how well the signal repeats itself; null until there's enough of it */
export function measure(s: Sample[]): { bpm: number; sure: number; wave: number[] } | null {
  if (s.length < 60 || s[s.length - 1].t - s[0].t < 4000) return null;
  // with the lamp on, red is often so bright it's flat: then green carries the beat
  const best = (["r", "g"] as const).map((c) => {
    const v = steady(s, c), n = v.length;
    const at = (lag: number) => { let x = 0, a = 0, b = 0; for (let i = lag; i < n; i++) { x += v[i] * v[i - lag]; a += v[i] ** 2; b += v[i - lag] ** 2; } return x / (Math.sqrt(a * b) || 1); };
    const lo = Math.floor((HZ * 60) / BPM.max), hi = Math.min(Math.ceil((HZ * 60) / BPM.min), Math.floor(n / 2)), r: number[] = [];
    for (let l = lo - 1; l <= hi + 1; l++) r[l] = at(l);
    let top = 0;
    for (let l = lo; l <= hi; l++) if (r[l] > r[l - 1] && r[l] >= r[l + 1]) top = Math.max(top, r[l]);
    // the signal also repeats every 2nd and 3rd beat: the first repeat that's nearly as good as the best is the beat
    for (let l = lo; l <= hi; l++) if (r[l] > r[l - 1] && r[l] >= r[l + 1] && r[l] > top * 0.82) {
      const d = (r[l - 1] - r[l + 1]) / (2 * (r[l - 1] - 2 * r[l] + r[l + 1]) || 1); // between two values: a finer answer
      return { bpm: Math.round((HZ * 60) / (l + d)), sure: Math.max(0, r[l]), wave: v };
    }
    return { bpm: 0, sure: 0, wave: v };
  }).sort((a, b) => b.sure - a.sure)[0];
  return best.bpm >= BPM.min && best.bpm <= BPM.max ? best : { ...best, sure: 0 };
}

/* tapping along instead: the average of the middle gaps between taps, so one early or late tap doesn't matter */
export function tapped(times: number[]): number | null {
  const gaps = times.slice(1).map((t, i) => t - times[i]).filter((g) => g > 250 && g < 1700).sort((a, b) => a - b);
  if (gaps.length < 5) return null;
  const mid = gaps.slice(gaps.length >> 2, Math.ceil(gaps.length * 0.75)), bpm = Math.round((60000 * mid.length) / mid.reduce((a, b) => a + b));
  return bpm >= BPM.min && bpm <= BPM.max ? bpm : null;
}
