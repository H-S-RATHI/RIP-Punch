/* The rules of holding on, shared by the pages and the server so they can never disagree. */
export const MIN_MS = 1000; // a hold counts from 1 second
export const MAX_MS = 5000; // and up to 5: longer is boring, so it finishes by itself
export const SLACK_MS = 300; // tolerance for timers and slow networks

export const HUG_LIFE_MS = 24 * 3600e3; // a hug breaks when nobody has held it for 24 hours
export const HUG_AGAIN_MS = 12 * 3600e3; // the same person can hold it again after 12

export const AWAKE_MS = 150e3; // a light is "here now" for 2½ minutes after it was last seen
export const isNight = (hour: number) => hour >= 22 || hour < 5;

export const BPM = { min: 40, max: 200 };
export const isBpm = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= BPM.min && n <= BPM.max;

// the word you give a stranger comes from this list only, so nobody can send anything hurtful
export const WORDS = ["hope", "love", "peace", "courage", "home", "joy", "calm", "strength"];

/* One line of your diary (kept on the server until you haven't been here for a month). Without `me` a stranger did it, for
   you; with `me` you did it yourself. id = one of the hands (or heartbeats) you left here: with `me` it's the moment you
   left it, or took it back (`back`); without, the moment a stranger held on with it. A hug with `back` was given back. line = you stood in line for a live
   hold (1) or left the line (0). */
export type News = { k?: "hold" | "beat" | "live" | "warm" | "hug"; me?: 1; id?: string; back?: 1; line?: 0 | 1; heart?: 1; city: string; country: string; ms?: number; bpm?: number; word?: string; at: number };

/* the hands (or heartbeats) you left that no stranger has held yet and you haven't taken back. There's at most one of each:
   while one waits, holding again doesn't leave a second one. */
export const waiting = (diary: News[], k: "hold" | "beat") => diary.filter((x) => x.me && x.id && !x.back && x.k === k && !diary.some((y) => y !== x && y.id === x.id));
/* since when you've been in line for a live hold; 0 = you aren't. It ends when you hold hands with someone, or after a day. */
export const LINE_MS = 24 * 3600e3;
export function inLine(diary: News[], heart: boolean, now: number) {
  const last = diary.find((x) => x.k === "live" && x.me && !!x.heart === heart); // newest first
  return last?.line && now - last.at < LINE_MS ? last.at : 0;
}

/* a stranger's saved hold; m = the salted mark its maker's own browser recognises; bpm = it carries a heartbeat; free =
   nobody has held on with it yet */
export type Echo = { id: string; city: string; country: string; ms: number; at: number; m: string; bpm?: number; free?: 1 };
/* back = the one who took it from them gave it back */
export type Hug = { n: number; start: number; last: number; people: number; lands: number; holds: number; city: string; country: string; m?: string; back?: 1 };
export type Stop = [city: string, country: string, lat: number | null, lon: number | null, at: number]; // a town it has been in
export type PastHug = { n: number; start: number; end: number; people: number; lands: number };
