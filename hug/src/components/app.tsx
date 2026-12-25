"use client";
/* What every page shares: who you are, where you are, what's happening in the world, what happened to you, and a safe way
   to send things on bad connections. Lives in the layout, so it stays while you move between pages. */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { cachedTown, call, get, hourNow, isMine, locate, myId, raw, set, setRaw, sleep, uuid, type Town } from "../lib/client";
import { waiting, type News } from "../lib/rules";
import type { Place } from "../lib/place";

type Who = { s: number; m: string } | null;
export type World = { now: number; total: number; hand: Who; heart: Who };
export type Answer = { ok: boolean; status: number; data: Record<string, unknown> };
type Item = { url?: string; body: { holdId: string; ms?: number; bpm?: number } & Record<string, unknown>; at: number };
type Bell = NotificationPermission | "unsupported";

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const DAY = 86400000;

/* Outbox: holds on their way to the server, kept on this device so a frozen or dropped connection never loses one.
   Sending one twice is safe: each has a holdId and the server saves it once. */
const outbox = () => get<Item[]>("outbox", []);
const unqueue = (holdId: string) => set("outbox", outbox().filter((p) => p.body.holdId !== holdId));

const canPush = () => Boolean(VAPID) && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/* give the server this browser's push address */
async function subscribe(uid: string) {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID }));
  await call("/api/push", { uid, sub: sub.toJSON() });
}

function useProvider() {
  const [uid, setUid] = useState("");
  const [town, setTown] = useState<Town | null>(null); // from your device's location
  const [guess, setGuess] = useState<Place | null>(null); // the server's rough guess, from your connection
  const [geo, setGeo] = useState<"" | "denied" | "unavailable">("");
  const [world, setWorld] = useState<World | null>(null);
  const [near, setNear] = useState({ hand: false, heart: false }); // a stranger (not another device of yours) is waiting live
  const [news, setNews] = useState<News[]>([]); // what happened that this device hasn't shown yet
  const [diary, setDiary] = useState<News[] | null>(null); // everything you did and left here, and what strangers did for you
  const [seenAt, setSeenAt] = useState(0); // news up to here has been on the screen
  const [light, setLight] = useState<string | null>(null); // your light in tonight's sky
  const [dark, setDark] = useState(false); // you turned it off
  const [state, setState] = useState<"ok" | "offline" | "closed" | "full">("ok");
  const [save, setSave] = useState<{ s: "" | "saving" | "slow" | "saved" | "refused"; why?: string }>({ s: "" });
  const [bell, setBell] = useState<Bell>("unsupported");
  const [link, setLink] = useState(""); // someone opened a "this device is me too" link: waiting for a yes
  const [skew, setSkew] = useState(0); // how far this device's clock is behind the server's
  const id = useRef(""), townRef = useRef<Town | null>(null), geoWait = useRef<Promise<unknown>>(Promise.resolve());
  const flushing = useRef(false), asking = useRef(new Map<string, (a: Answer) => void>());
  // when `diary` was asked for, and when it last changed: until it's complete again (a frozen connection), every look asks for all of it
  const diaryAt = useRef(0), changedAt = useRef(1);

  const api = useMemo(() => {
    const pulse = async () => {
      const r = await call("/api/world", undefined, 1);
      if (!r) return setState((s) => (s === "ok" && !navigator.onLine ? "offline" : s));
      const d = await r.json().catch(() => null);
      if (r.status === 503) return setState(d?.full ? "full" : "closed");
      if (!r.ok || !d) return;
      setState("ok"); setWorld(d); setSkew(d.now - Date.now());
      const not = async (w: Who) => !!w && !(await isMine(w.s, w.m, id.current));
      setNear({ hand: await not(d.hand), heart: await not(d.heart) });
    };
    /* what strangers did for you; all = and your whole diary. → false when the connection failed */
    const mine = async (all = false) => {
      if (!id.current) return true;
      const asked = Date.now(); all ||= diaryAt.current < changedAt.current;
      const off = get("dark", false), r = await call("/api/me", { uid: id.current, town: townRef.current?.id, h: off ? undefined : hourNow(), all }, all ? 2 : 1);
      const d = r?.ok ? await r.json().catch(() => null) : null;
      if (!d) return !!r;
      setGuess(d.you); setSkew(d.now - Date.now());
      if (!off) setLight(d.light); // turned off: still remember which one was yours, the shared sky shows it a few seconds longer
      if (d.diary && asked >= changedAt.current) { diaryAt.current = asked; setDiary(d.diary); }
      else setDiary((was) => was && [...(d.news as News[]).filter((h) => !was.some((x) => !x.me && x.at === h.at && x.k === h.k)), ...was]);
      const seen = Number(raw("seen") ?? 0);
      setNews((was) => { const fresh = (d.news as News[]).filter((h) => h.at > seen && !was.some((x) => x.at === h.at)); return fresh.length ? [...fresh, ...was].slice(0, 20) : was; });
      return true;
    };

    /* Send what's in the outbox, patiently: connections from some mobile networks to Hold On freeze for 5-30s at times,
       so each try waits up to 20s, with a growing pause between tries. Rests while the page is hidden and carries on when
       it's back, when the internet comes back, or on the next visit. */
    const flush = async () => {
      if (flushing.current) return;
      flushing.current = true;
      try {
        for (let fails = 0; outbox().length > 0 && document.visibilityState === "visible"; ) {
          const next = outbox()[0], done = (a: Answer) => { asking.current.get(next.body.holdId)?.(a); asking.current.delete(next.body.holdId); };
          if (Date.now() - next.at > DAY) { unqueue(next.body.holdId); done({ ok: false, status: 0, data: {} }); continue; } // a day old: let it go
          setSave((s) => (s.s === "slow" ? s : { s: "saving" }));
          const slow = setTimeout(() => setSave({ s: "slow" }), 6000);
          const r = await call(next.url ?? "/api/hold", next.body, 1, 20000);
          clearTimeout(slow);
          const data = ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown>;
          if (r && r.status !== 429 && r.status < 500) {
            unqueue(next.body.holdId); // saved, or refused for good (and the server says why)
            fails = 0;
            setSave(r.ok ? { s: outbox().length ? "saving" : "saved" } : { s: "refused", why: String(data.error ?? "This hold couldn't be saved.") });
            // your diary has it now: note it here too, in case that can't be fetched right away
            const { holdId, ms, bpm } = next.body;
            if (r.ok && data.id === holdId) setDiary((was) => was && [{ k: bpm ? "beat" : "hold", me: 1, id: holdId, ms, bpm, city: "", country: "", at: next.at }, ...was]);
            changedAt.current = Date.now();
            if (!outbox().length) await mine();
            done({ ok: r.ok, status: r.status, data });
            continue;
          }
          fails++;
          if (data.full) setState("full");
          setSave({ s: "slow" });
          await sleep(data.full ? 120000 : Math.min(5000 * fails, 15000));
        }
      } finally {
        flushing.current = false;
      }
    };
    /* only if your town isn't known yet: give the location lookup a moment, so strangers see your real town */
    const placed = async () => { if (!townRef.current) await Promise.race([geoWait.current, sleep(2500)]); return townRef.current; };
    /* resolves when the server has it: that can take a while, so never make anyone wait for it */
    const send = async (url: string, body: Record<string, unknown>, holdId: string = uuid()) => {
      setSave({ s: "saving" });
      await placed();
      const answer = new Promise<Answer>((ok) => asking.current.set(holdId, ok));
      set("outbox", [...outbox(), { url, body: { uid: id.current, holdId, town: townRef.current?.id, ...body }, at: Date.now() }].slice(-20));
      flush();
      return answer;
    };
    return { pulse, mine, flush, send, placed };
  }, []);

  useEffect(() => {
    setUid((id.current = myId()));
    const m = location.hash.match(/^#me=([0-9a-f-]{36})$/i);
    if (m) {
      history.replaceState(null, "", location.pathname); // so the private link never gets shared by accident
      if (m[1] !== id.current) setLink(m[1]);
    }
    // ask for location on every visit until it's allowed (once allowed, the browser stops asking)
    const cached = cachedTown();
    if (cached) setTown((townRef.current = cached));
    geoWait.current = locate().then((g) => { if (typeof g === "string") setGeo(g); else { setTown((townRef.current = g)); setGeo(""); } });

    setDark(get("dark", false)); setSeenAt(Number(raw("seen") ?? 0));
    // live updates: every 20-30 seconds while the page is on screen, slower when nobody touches it, never when hidden
    let touched = Date.now(), lastWorld = 0, lastMine = 0;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now(), idle = now - touched, k = idle > 3 * 60e3 ? 3 : 1;
      if (idle > 20 * 60e3) return;
      if (now - lastWorld >= 20e3 * k) { lastWorld = now; api.pulse(); }
      if (now - lastMine >= 30e3 * k) { api.mine(!lastMine).then((ok) => { if (!ok && lastMine === now) lastMine = 1; }); lastMine = now; } // failed: again in 5 seconds
      api.flush();
    };
    const back = () => { touched = Date.now(); lastWorld = lastMine = 0; tick(); };
    const touch = () => { const asleep = Date.now() - touched > 20 * 60e3; touched = Date.now(); if (asleep) back(); };
    tick();
    const t = setInterval(tick, 5000);
    const visible = () => { if (document.visibilityState === "visible") back(); };
    document.addEventListener("visibilitychange", visible);
    const lost = () => setState("offline");
    if (!navigator.onLine) lost();
    addEventListener("online", back); addEventListener("offline", lost); addEventListener("pointerdown", touch, { passive: true }); addEventListener("keydown", touch);

    // the service worker keeps the app on the device (opens fast, opens offline) and shows notifications
    const told = () => { lastMine = 0; tick(); };
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register(`/sw.js?v=${process.env.NEXT_PUBLIC_V}`).catch(() => {});
      navigator.serviceWorker.addEventListener("message", told);
      if (canPush()) {
        setBell(Notification.permission);
        if (Notification.permission === "granted") subscribe(id.current).catch(() => {}); // keep the server's copy fresh
      }
    }
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", visible);
      removeEventListener("online", back); removeEventListener("offline", lost); removeEventListener("pointerdown", touch); removeEventListener("keydown", touch);
      navigator.serviceWorker?.removeEventListener("message", told);
    };
  }, [api]);

  return {
    uid, town, geo, world, near, news, seenAt, diary, light, dark, state, save, bell, link, ...api,
    you: town ?? guess,
    now: () => Date.now() + skew,
    /* your hand (or heartbeat) that waits here for a stranger, even while it's still on its way to the server */
    own: (k: "hold" | "beat"): News | undefined => {
      const out = uid ? outbox() : [], back = new Set(out.flatMap((p) => (p.body.back as string[] | undefined) ?? []));
      const going = out.find((p) => p.url === "/api/hold" && !!p.body.bpm === (k === "beat"));
      return [...waiting(diary ?? [], k), ...(going ? [{ k, me: 1 as const, id: going.body.holdId, ms: going.body.ms as number, at: going.at, city: "", country: "" }] : [])].find((x) => !back.has(x.id!));
    },
    /* goes through the outbox like the hold itself, so it's never overtaken by it */
    takeBack: (...ids: string[]) => {
      setDiary((was) => [...ids.map((x): News => ({ k: "hold", me: 1, id: x, back: 1, city: "", country: "", at: Date.now() })), ...(was ?? [])]);
      return api.send("/api/yours", { back: ids });
    },
    /* stand in line for a live hold: you're told the moment someone comes. You're in it once the server says so. */
    stand: async (heart: boolean, on: boolean) => {
      const note = () => setDiary((was) => was && [{ k: "live", me: 1, line: on ? 1 : 0, ...(heart && { heart: 1 as const }), city: "", country: "", at: Date.now() + skew }, ...was]);
      if (!on) note(); // leaving shows right away
      const { ok } = await api.send("/api/live", { kind: heart ? "heart" : "hand", line: on });
      if (on && ok) note();
    },
    /* your light in the night sky, on or off */
    dim: (off: boolean) => { set("dark", off); setDark(off); if (off) api.send("/api/sky", { off }); else api.mine(); },
    sawNews: () => { if (news.length) { const at = Math.max(...news.map((h) => h.at)); setRaw("seen", String(at)); setSeenAt(at); } }, // it's on the screen: don't show it on the next visit
    clearNews: () => setNews([]),
    clearSave: () => setSave({ s: "" }),
    askBell: async () => {
      const p = await Notification.requestPermission();
      setBell(p);
      if (p === "granted") await subscribe(uid).catch(() => {});
    },
    answerLink: (yes: boolean) => {
      if (yes) { setRaw("uid", link); setUid((id.current = link)); setDiary(null); changedAt.current = Date.now(); api.mine(); }
      setLink("");
    },
  };
}

export type App = ReturnType<typeof useProvider>;
const Ctx = createContext<App>(null as unknown as App);
export const useApp = () => useContext(Ctx);
export function AppProvider({ children }: { children: React.ReactNode }) {
  return <Ctx.Provider value={useProvider()}>{children}</Ctx.Provider>;
}
