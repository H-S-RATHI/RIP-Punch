/* Browser helpers shared by the pages. */
import type { Place } from "./place";

/* Storage that never throws. Private windows and some in-app browsers (Instagram, TikTok) forbid it: then things last
   until the page closes. */
const memory = new Map<string, string>();
export const raw = (k: string): string | null => { try { return localStorage.getItem(k) ?? memory.get(k) ?? null; } catch { return memory.get(k) ?? null; } };
export const setRaw = (k: string, v: string) => { memory.set(k, v); try { localStorage.setItem(k, v); } catch { /* memory only */ } };
export const get = <T,>(k: string, or: T): T => { try { return (JSON.parse(raw(k) ?? "null") as T) ?? or; } catch { return or; } };
export const set = (k: string, v: unknown) => setRaw(k, JSON.stringify(v));

/* crypto.randomUUID is missing in older phones' browsers */
export const uuid = (): string =>
  crypto.randomUUID?.() ??
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));

/* "You" = a random id kept in this browser. */
export function myId(): string {
  let id = raw("uid");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) setRaw("uid", (id = uuid()));
  return id;
}
/* is this shared thing mine? Same formula as mark() in server.ts */
export async function isMine(salt: string | number, mark: string, uid: string): Promise<boolean> {
  if (!crypto.subtle) return false;
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${uid.toLowerCase()}`));
  return [...new Uint8Array(h)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("") === mark;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* fetch with a time limit, tried again on a timeout or dropped connection (slow mobile networks) */
export async function call(url: string, body?: object, tries = 3, timeoutMs = 8000): Promise<Response | null> {
  const init: RequestInit = body ? { method: "POST", body: JSON.stringify(body) } : {};
  for (let i = 0; i < tries; i++) {
    try { return await fetch(url, { ...init, signal: AbortSignal.timeout?.(timeoutMs) }); } catch { /* try again */ }
  }
  return null;
}

/* --- saying things --- */
export const secs = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1); // "4.0"
export const n = (x: number) => x.toLocaleString("en");
export const many = (x: number, one: string, more = `${one}s`) => `${n(x)} ${x === 1 ? one : more}`;
let names: Intl.DisplayNames | undefined;
export const land = (cc: string) => { try { return cc ? (names ??= new Intl.DisplayNames(["en"], { type: "region" })).of(cc) ?? cc : ""; } catch { return cc; } };
export const somewhere = (p: Place) => !p.city || p.city === "somewhere";
export const where = (p: Place) => (somewhere(p) ? land(p.country) || "somewhere in the world" : [p.city, land(p.country)].filter(Boolean).join(", "));
export const inWhere = (p: Place) => (somewhere(p) && !p.country ? "somewhere in the world" : `in ${where(p)}`);
export const ago = (ms: number) => {
  const m = Math.round(Math.max(0, ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${many(Math.round(m / 1440), "day")} ago`;
};
export const lasted = (ms: number) => ago(ms).replace("just now", "a moment").replace(" ago", ""); // "for 12 min"
export const left = (ms: number) => {
  const m = Math.max(0, Math.ceil(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
};
export const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
/* browsers only allow it once the page has been touched */
export const buzz = (p: number | number[]) => { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* not allowed here */ } };

/* Where you are: the browser's position → our own server's list of towns. Coordinates are rounded to about 1 km, used
   for that one lookup and not kept; only the town is (for a day, so holds made right away have it). */
export type Town = Place & { id: number };
export type LocateResult = Town | "denied" | "unavailable";
export function cachedTown(): Town | null {
  const p = get<(Town & { at: number }) | null>("place", null);
  return p?.id && Date.now() - p.at < 86400000 ? { id: p.id, city: p.city, country: p.country } : null;
}
export function locate(): Promise<LocateResult> {
  return new Promise((done) => {
    if (!navigator.geolocation) return done("unavailable");
    navigator.geolocation.getCurrentPosition(
      async ({ coords: c }) => {
        // a computer with no GPS/Wi-Fi location only guesses from the internet connection: no better than ours
        if (c.accuracy > 20000) return done("unavailable");
        const r = await call(`/api/place?lat=${c.latitude.toFixed(2)}&lon=${c.longitude.toFixed(2)}`, undefined, 2);
        const t = (await r?.json().catch(() => null)) as Town | null;
        if (!t?.id) return done("unavailable");
        set("place", { ...t, at: Date.now() });
        done(t);
      },
      (e) => done(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { timeout: 20000, maximumAge: 10 * 60 * 1000 },
    );
  });
}
