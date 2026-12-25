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

/* something that happened to you while you were away (kept on the server for a month) */
export type News = { k?: "hold" | "beat" | "warm" | "hug"; city: string; country: string; ms?: number; at: number };
/* a stranger's saved hold; m = the salted mark its maker's own browser recognises; bpm = it carries a heartbeat */
export type Echo = { id: string; city: string; country: string; ms: number; at: number; m: string; bpm?: number };
export type Hug = { n: number; start: number; last: number; people: number; lands: number; holds: number; city: string; country: string };
export type PastHug = { n: number; start: number; end: number; people: number; lands: number };
