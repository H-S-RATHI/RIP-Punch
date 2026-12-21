/* Browser helpers shared by the pages. */
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import type { Place } from "./place";

export const fmt = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
export const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
export const where = (p: Place) => `${p.city === "somewhere" ? "somewhere in the world" : p.city} ${flag(p.country)}`.trim();
export const inWhere = (p: Place) => (p.city === "somewhere" ? "somewhere in the world" : `in ${where(p)}`); // "in Lagos 🇳🇬"
export const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* "You" = a random id kept in this browser. Opening /#me=<id> makes another device count as you too. */
export function myId(): [string, boolean] {
  const m = location.hash.match(/^#me=([0-9a-f-]{36})$/i);
  if (m) {
    localStorage.setItem("uid", m[1]);
    history.replaceState(null, "", location.pathname); // so the private link never gets shared by accident
    return [m[1], true];
  }
  let id = localStorage.getItem("uid");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("uid", id); }
  return [id, false];
}

/* fetch with a time limit, tried again on a timeout or dropped connection (slow mobile hotspots) */
export async function call(url: string, init?: RequestInit, tries = 3, timeoutMs = 8000): Promise<Response | null> {
  for (let i = 0; i < tries; i++) {
    try { return await fetch(url, { ...init, signal: AbortSignal.timeout?.(timeoutMs) }); } catch { /* try again */ }
  }
  return null;
}

/* Where you are: the browser's position → a town name from a free lookup. Coordinates are rounded to ~1 km
   for the lookup and then dropped; only the town name is kept (for a day, so holds made right away have it). */
export type LocateResult = Place | "denied" | "unavailable";
export function cachedPlace(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem("place") ?? "null");
    return p && Date.now() - p.at < 86400000 ? { city: p.city, country: p.country } : null;
  } catch { return null; }
}
export function locate(): Promise<LocateResult> {
  return new Promise((done) => {
    if (!navigator.geolocation) return done("unavailable");
    navigator.geolocation.getCurrentPosition(
      async ({ coords: c }) => {
        // a computer with no GPS/Wi-Fi location only guesses from the internet connection: no better than ours
        if (c.accuracy > 20000) return done("unavailable");
        const r = await call(`https://api-bdc.io/data/reverse-geocode-client?latitude=${c.latitude.toFixed(2)}&longitude=${c.longitude.toFixed(2)}&localityLanguage=en`, undefined, 2);
        const d = await r?.json().catch(() => null);
        const city = d?.city || d?.locality;
        if (!city) return done("unavailable");
        localStorage.setItem("place", JSON.stringify({ city, country: d.countryCode ?? "", at: Date.now() }));
        done({ city, country: d.countryCode ?? "" });
      },
      (e) => done(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { timeout: 20000, maximumAge: 10 * 60 * 1000 },
    );
  });
}

/* press-and-hold for the big round button: finger, mouse, or keyboard (Space/Enter).
   Pointer capture keeps the hold going when the finger drifts off the button. */
export const holdable = (press: () => void, release: () => void) => ({
  onPointerDown: (e: PointerEvent<HTMLElement>) => { e.currentTarget.setPointerCapture(e.pointerId); press(); },
  onPointerUp: release,
  onPointerCancel: release,
  onKeyDown: (e: KeyboardEvent) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); press(); } },
  onKeyUp: (e: KeyboardEvent) => { if (e.key === " " || e.key === "Enter") release(); },
  onContextMenu: (e: MouseEvent) => e.preventDefault(),
});

/* the share sheet on phones; copied to the clipboard elsewhere (then it returns true, so the page can say so) */
export async function share(text: string): Promise<boolean> {
  try {
    if (navigator.share) await navigator.share({ text, url: location.origin });
    else { await navigator.clipboard.writeText(`${text} ${location.origin}`); return true; }
  } catch { /* share sheet closed */ }
  return false;
}
