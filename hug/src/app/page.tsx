"use client";
import { useEffect, useRef, useState } from "react";
import type { PublicEcho, HeldBy, Place } from "./api/hold/route";

const MIN_MS = 1000;
const MAX_MS = 5000; // a hold counts up to 5 seconds, then it finishes by itself (same as the server)
const SLACK_MS = 300; // same tolerance as the server
const POLL_MS = 20000; // live updates while the page is open; each check costs 2 database commands
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const MEMORIAL = "https://rip-punch.vercel.app/";

const fmt = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
const where = (p: Place) => `${p.city === "somewhere" ? "somewhere in the world" : p.city} ${flag(p.country)}`.trim();
const inWhere = (p: Place) => (p.city === "somewhere" ? "somewhere in the world" : `in ${where(p)}`); // "in Lagos 🇳🇬"
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

/* "You" = a random id kept in this browser. Opening /#me=<id> makes another device count as you too. */
function myId(): [string, boolean] {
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

/* strangers' holds you already matched (newest 50), so "Hold again" brings someone new */
const matched = (): string[] => { try { return JSON.parse(localStorage.getItem("matched") ?? "[]"); } catch { return []; } };
const addMatched = (id: string) => localStorage.setItem("matched", JSON.stringify([id, ...matched().filter((x) => x !== id)].slice(0, 50)));

/* fetch with a time limit, tried again on a timeout or dropped connection (slow mobile hotspots) */
async function call(url: string, init?: RequestInit, tries = 3, timeoutMs = 8000): Promise<Response | null> {
  for (let i = 0; i < tries; i++) {
    try { return await fetch(url, { ...init, signal: AbortSignal.timeout?.(timeoutMs) }); } catch { /* try again */ }
  }
  return null;
}

/* Outbox: holds on their way to the server, kept on this device so a frozen or dropped connection never loses one.
   Sending one twice is safe: each hold has a holdId and the server saves it once. */
type Pending = { body: { holdId: string } & Record<string, unknown>; at: number };
const outbox = (): Pending[] => { try { return JSON.parse(localStorage.getItem("outbox") ?? "[]"); } catch { return []; } };
const setOutbox = (o: Pending[]) => localStorage.setItem("outbox", JSON.stringify(o.slice(-20)));
const unqueue = (holdId: string) => setOutbox(outbox().filter((p) => p.body.holdId !== holdId));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;
const STILL_SAVING = "Still saving… the connection to Hold On is slow right now. Your hold is kept safe on this device and will be sent by itself.";

/* Where you are: the browser's position → a town name from a free lookup. Coordinates are rounded to ~1 km
   for the lookup and then dropped; only the town name is kept (for a day, so holds made right away have it). */
type LocateResult = Place | "denied" | "unavailable";
function cachedPlace(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem("place") ?? "null");
    return p && Date.now() - p.at < 86400000 ? { city: p.city, country: p.country } : null;
  } catch { return null; }
}
function locate(): Promise<LocateResult> {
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

/* Push: register the service worker, subscribe, and give the server this browser's address. */
async function subscribe(uid: string) {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID }));
  await call("/api/push", { method: "POST", body: JSON.stringify({ uid, sub: sub.toJSON() }) });
}
const canPush = () => Boolean(VAPID) && typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

type Done = { ms: number; echo: PublicEcho | null };
type Data = { total: number; heldBy: HeldBy[]; echo?: PublicEcho | null; you?: Place };

export default function Home() {
  const [uid, setUid] = useState("");
  const [echo, setEcho] = useState<PublicEcho | null>(null);
  const [total, setTotal] = useState(0);
  const [news, setNews] = useState<HeldBy[]>([]);
  const [closed, setClosed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [holding, setHolding] = useState(false);
  const [ms, setMs] = useState(0);
  const [done, setDone] = useState<Done | null>(null);
  const [note, setNote] = useState("");
  const [geo, setGeo] = useState<Place | null>(null); // your town, from your device's location
  const [geoState, setGeoState] = useState<"" | "denied" | "unavailable">("");
  const [you, setYou] = useState<Place | null>(null); // the server's rough guess, from your connection
  const [waiting, setWaiting] = useState(0); // time of your last hold, if no stranger has matched it yet
  const [bell, setBell] = useState<NotificationPermission | "unsupported">("unsupported");
  const start = useRef(0);
  const raf = useRef(0);
  // refs for values read by timers and by async code after an await (state there would be stale)
  const echoRef = useRef<PublicEcho | null>(null);
  const holdingRef = useRef(false);
  const holdEcho = useRef<PublicEcho | null>(null); // the stranger you pressed for, fixed for the whole hold
  const geoRef = useRef<Place | null>(null);
  const geoWait = useRef<Promise<unknown>>(Promise.resolve());
  const flushing = useRef(false);

  /* live = a background check while the page is open: cheap (no new stranger unless you have none) and silent on errors */
  const load = async (id: string, live = false) => {
    const lite = live && echoRef.current !== null;
    const r = await call(`/api/hold?uid=${id}${lite ? "&lite=1" : `&skip=${matched().join(",")}`}`, undefined, live ? 1 : 3);
    if (r?.status === 503) return setClosed(true);
    if (!r?.ok) { if (!live) setOffline(true); return; }
    const d = (await r.json()) as Data;
    setOffline(false);
    setTotal(d.total);
    if (d.you) setYou(d.you);
    // never swap the stranger under someone's finger
    if (!lite && !holdingRef.current) { echoRef.current = d.echo ?? null; setEcho(d.echo ?? null); }
    // strangers who held on with you that this device hasn't shown yet
    const seen = Number(localStorage.getItem("seen") ?? 0);
    const fresh = d.heldBy.filter((h) => h.at > seen);
    if (fresh.length) {
      localStorage.setItem("seen", String(Math.max(...fresh.map((h) => h.at))));
      setNews((n) => (live ? [...fresh, ...n] : fresh));
      setWaiting(0);
    } else if (!live) {
      const last = Number(localStorage.getItem("lastHold") ?? 0);
      setWaiting(last && !d.heldBy.some((h) => h.at > last) ? last : 0);
    }
  };

  /* Send what's in the outbox, patiently. Connections from some mobile networks to Hold On freeze for 5-30s at
     times, so each try waits up to 20s, with a growing pause between tries. Pauses while the page is hidden and
     carries on when it's back, when the internet comes back, or on the next visit. */
  const flush = async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      for (let fails = 0; outbox().length > 0 && document.visibilityState === "visible"; ) {
        const next = outbox()[0];
        if (Date.now() - next.at > DAY) { unqueue(next.body.holdId); continue; } // a day old: let it go
        const slowNote = setTimeout(() => setNote(STILL_SAVING), 6000);
        const r = await call("/api/hold", { method: "POST", body: JSON.stringify(next.body) }, 1, 20000);
        clearTimeout(slowNote);
        if (r && r.status !== 429 && r.status < 500) {
          unqueue(next.body.holdId); // saved, or refused for good (and the server says why)
          fails = 0;
          if (r.ok) {
            setTotal((t) => t + 1);
            localStorage.setItem("lastHold", String(next.at));
            setNote(outbox().length ? "Saving…" : "Saved ✓");
          } else {
            setNote((await r.json().catch(() => null))?.error ?? "This hold couldn't be saved.");
          }
          continue;
        }
        fails++;
        setNote(STILL_SAVING);
        await sleep(Math.min(5000 * fails, 15000));
      }
    } finally {
      flushing.current = false;
    }
  };

  useEffect(() => {
    const [id, linked] = myId();
    setUid(id); load(id);
    flush(); // holds left over from last time
    if (linked) setNote("✓ Linked. This device now counts as you, so your own holds won't show up here.");
    if (canPush()) {
      setBell(Notification.permission);
      if (Notification.permission === "granted") subscribe(id).catch(() => {}); // keep the server's copy fresh
    }
    // live updates: check every few seconds while the page is on screen, and right away when you come back to it
    // (or when the internet comes back); each time, also send any holds still waiting in the outbox
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      flush();
      if (!holdingRef.current) load(id, true);
    };
    const t = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); window.removeEventListener("online", tick); };
  }, []);

  /* Ask for location on every visit until it's allowed (once allowed, the browser stops asking). */
  useEffect(() => {
    const cached = cachedPlace();
    if (cached) { geoRef.current = cached; setGeo(cached); }
    geoWait.current = locate().then((g) => {
      if (typeof g === "string") setGeoState(g);
      else { geoRef.current = g; setGeo(g); setGeoState(""); }
    });
  }, []);

  const askBell = async () => {
    const perm = await Notification.requestPermission();
    setBell(perm);
    if (perm === "granted") await subscribe(uid).catch(() => setNote("Couldn't turn on notifications. Try again later."));
  };

  const press = () => {
    if (holding || closed || done) return;
    holdingRef.current = true;
    holdEcho.current = echo;
    setHolding(true); setNote(""); setNews([]); setWaiting(0);
    start.current = performance.now();
    let buzzed = false;
    const tick = () => {
      const t = performance.now() - start.current;
      if (t >= MAX_MS) { setMs(MAX_MS); release(); return; } // 5 seconds is the most that counts: finish for them
      setMs(t);
      if (!buzzed && t + SLACK_MS >= (echo?.ms ?? MIN_MS)) { buzzed = true; navigator.vibrate?.(60); } // matched
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  };
  const release = async () => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    cancelAnimationFrame(raf.current);
    setHolding(false);
    const held = Math.min(performance.now() - start.current, MAX_MS);
    const them = holdEcho.current;
    const need = them?.ms ?? MIN_MS;
    if (held + SLACK_MS < need) {
      // let go too early: nothing counts, back to zero
      setMs(0);
      return setNote(them ? `You let go at ${fmt(held)}. They held ${fmt(need)}. Start again from zero.` : "Hold on for at least 1 second.");
    }
    setMs(held);
    setDone({ ms: held, echo: them });
    if (them) addMatched(them.id);
    setNote("Saving…");
    // only if your town isn't known yet: give the location lookup a moment, so strangers see your real town
    if (!geoRef.current) await Promise.race([geoWait.current, new Promise((r) => setTimeout(r, 2500))]);
    const body = { uid, holdId: crypto.randomUUID(), ms: held, echoId: them?.id, ...geoRef.current };
    setOutbox([...outbox(), { body, at: Date.now() }]); // kept on this device until the server has it
    flush();
  };
  const again = () => { setDone(null); setMs(0); setNote(""); load(uid); };

  const shareText = done
    ? `I held on for ${fmt(done.ms)}${done.echo ? ` with a stranger ${inWhere(done.echo)}` : ""} 🧡 #HangInTherePunch`
    : "";
  const share = async () => {
    const data = { text: shareText, url: location.origin };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(`${shareText} ${location.origin}`); setNote("Copied. Paste it anywhere."); }
    } catch { /* share sheet closed */ }
  };
  const linkDevice = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/#me=${uid}`);
      setNote("Link copied. Send it to yourself (for example on WhatsApp) and open it on your other device. Don't share it with anyone else: whoever opens it counts as you.");
    } catch {
      setNote("Couldn't copy the link. Try again.");
    }
  };

  // the ring fills toward the stranger's time, or toward 5 seconds when there's no stranger yet
  const target = echo?.ms ?? MAX_MS;
  const p = holding ? Math.min(ms / target, 1) : done ? 1 : 0;
  const status = closed
    ? "Hold On opens soon."
    : done
      ? "" // the card above says how it went; nothing to ask here
      : holding
        ? echo
          ? ms + SLACK_MS < echo.ms
            ? `Holding on with someone ${inWhere(echo)}. Match their ${fmt(echo.ms)}. Don't let go.`
            : "Matched 🧡 You can let go now."
          : "You're one of the first. Hold up to 5 seconds, and your hold will wait here for a stranger."
        : echo
          ? `Someone ${inWhere(echo)} held on for ${fmt(echo.ms)}. Press and hold just as long.`
          : "Press and hold.";
  const me = geo ?? you;

  return (
    <main>
      <h1>Hold On</h1>

      {offline && <p className="card small">Can't reach Hold On. Check your internet. We'll keep trying.</p>}

      {news.length > 0 && !holding && (
        <div className="card" aria-live="polite">
          <p><b>{news.length === 1 ? "A stranger" : `${news.length} strangers`} held on with you 🧡</b></p>
          <ul className="held dim small">
            {news.slice(0, 5).map((h) => <li key={`${h.at}-${h.city}`}>{where(h)} · {fmt(h.ms)} · {ago(h.at)}</li>)}
          </ul>
        </div>
      )}

      {waiting > 0 && news.length === 0 && !holding && !done && (
        <div className="card">
          <p>Your hold from {ago(waiting)} is still waiting for a stranger.</p>
        </div>
      )}

      {done ? (
        <div className="card" aria-live="polite">
          <p className="timer">{fmt(done.ms)}</p>
          <p>{done.echo ? `You held on with a stranger ${inWhere(done.echo)}.` : "Your hold will wait here for a stranger."}</p>
          <div style={{ margin: "10px 0 16px" }}>
            {bell === "default" ? (
              <button className="btn ghost" onClick={askBell}>🔔 Notify me when a stranger matches my hold</button>
            ) : (
              <p className="dim small">
                {bell === "granted"
                  ? "We'll send you a notification when a stranger holds on with yours."
                  : bell === "denied"
                    ? "Notifications are blocked. Tap the 🔒 next to the address bar to allow them. We'll still show you here."
                    : /iPhone|iPad/.test(navigator.userAgent)
                      ? "On iPhone: tap Share → Add to Home Screen, open Hold On from there, and you can turn on notifications."
                      : "Keep this page open: we'll show you here when someone holds on with yours."}
              </p>
            )}
          </div>
          <div className="row">
            <button className="btn" onClick={share}>Share</button>
            <button className="btn ghost" onClick={again}>Hold again</button>
          </div>
        </div>
      ) : (
        <>
          <button
            className={`hold ${holding ? "on" : ""}`}
            style={{ "--p": p } as React.CSSProperties}
            aria-label="Press and hold"
            disabled={closed}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); press(); }}
            onPointerUp={release}
            onPointerCancel={release}
            onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); press(); } }}
            onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") release(); }}
            onContextMenu={(e) => e.preventDefault()}
          >
            🐒
          </button>
          <p className="timer" aria-hidden>{fmt(ms)}</p>
        </>
      )}

      {status && <p className="status" aria-live="polite">{status}</p>}
      {note && <p className="dim small" role="status" style={{ maxWidth: "40ch" }}>{note}</p>}
      {total > 0 && <p className="dim small">{total.toLocaleString()} {total === 1 ? "hold" : "holds"} so far, all over the world</p>}

      {me && me.city !== "somewhere" && (
        <p className="dim small">
          📍 Strangers will see you in {where(me)}{geo ? "" : " (a rough guess from your internet connection)"}
        </p>
      )}
      {!geo && geoState && (
        <p className="dim small" style={{ maxWidth: "40ch" }}>
          {geoState === "denied"
            ? "Location is blocked. Tap the 🔒 next to the address bar → Location → Allow, then reload."
            : "Couldn't find your exact location. Turn on Location in your phone's settings, or on Windows: Settings → Privacy & security → Location."}
        </p>
      )}

      <footer className="dim">
        <p className="small">
          Using Hold On on another phone or computer too? <button className="link" onClick={linkDevice}>Link it</button> so your own holds don't show up there.
        </p>
        <p>In memory of Punch, the little monkey who never let go. <a href={MEMORIAL}>Read his story</a></p>
      </footer>
    </main>
  );
}
