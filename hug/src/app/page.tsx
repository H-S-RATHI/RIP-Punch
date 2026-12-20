"use client";
import { useEffect, useRef, useState } from "react";
import type { PublicEcho, HeldBy } from "./api/hold/route";

const MIN_MS = 1000;
const SLACK_MS = 300; // same tolerance as the server
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const MEMORIAL = "https://rip-punch.vercel.app/";

const fmt = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
const where = (p: { city: string; country: string }) => `${p.city === "somewhere" ? "somewhere in the world" : p.city} ${flag(p.country)}`.trim();

function myId() {
  let id = localStorage.getItem("uid");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("uid", id); }
  return id;
}

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

/* Push: register the service worker, subscribe, and give the server this browser's address. */
async function subscribe(uid: string) {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID }));
  await fetch("/api/push", { method: "POST", body: JSON.stringify({ uid, sub: sub.toJSON() }) });
}
const canPush = () => Boolean(VAPID) && typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

type Done = { ms: number; echo: PublicEcho | null };

export default function Home() {
  const [uid, setUid] = useState("");
  const [echo, setEcho] = useState<PublicEcho | null>(null);
  const [total, setTotal] = useState(0);
  const [news, setNews] = useState<HeldBy[]>([]);
  const [closed, setClosed] = useState(false);
  const [holding, setHolding] = useState(false);
  const [ms, setMs] = useState(0);
  const [done, setDone] = useState<Done | null>(null);
  const [note, setNote] = useState("");
  const [geo, setGeo] = useState<{ city: string; country: string } | null>(null);
  const [geoOff, setGeoOff] = useState(false);
  const [waiting, setWaiting] = useState(0); // time of your last hold, if no stranger has matched it yet
  const [bell, setBell] = useState<NotificationPermission | "unsupported">("unsupported");
  const start = useRef(0);
  const raf = useRef(0);

  const load = async (id: string) => {
    const r = await fetch(`/api/hold?uid=${id}`).catch(() => null);
    if (!r?.ok) return setClosed(true);
    const d = (await r.json()) as { echo: PublicEcho | null; total: number; heldBy: HeldBy[] };
    setEcho(d.echo); setTotal(d.total);
    // "since your last visit": only show strangers you haven't seen yet
    const seen = Number(localStorage.getItem("seen") ?? 0);
    setNews(d.heldBy.filter((h) => h.at > seen));
    localStorage.setItem("seen", String(Date.now()));
    const last = Number(localStorage.getItem("lastHold") ?? 0);
    setWaiting(last && !d.heldBy.some((h) => h.at > last) ? last : 0);
  };
  useEffect(() => {
    const id = myId(); setUid(id); load(id);
    if (canPush()) {
      setBell(Notification.permission);
      if (Notification.permission === "granted") subscribe(id).catch(() => {}); // keep the server's copy fresh
    }
  }, []);
  const askBell = async () => {
    const perm = await Notification.requestPermission();
    setBell(perm);
    if (perm === "granted") await subscribe(uid).catch(() => setNote("Couldn't turn on notifications. Try again later."));
  };

  /* Ask for location on every visit until it's allowed (once allowed, the browser stops asking).
     Only the city name leaves this page: coordinates are rounded to ~1 km for the free city lookup, then dropped. */
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      async ({ coords: c }) => {
        setGeoOff(false);
        const r = await fetch(`https://api-bdc.io/data/reverse-geocode-client?latitude=${c.latitude.toFixed(2)}&longitude=${c.longitude.toFixed(2)}&localityLanguage=en`).catch(() => null);
        const d = await r?.json().catch(() => null);
        const city = d?.city || d?.locality;
        if (city) setGeo({ city, country: d.countryCode ?? "" });
      },
      (e) => setGeoOff(e.code === e.PERMISSION_DENIED),
      { timeout: 15000, maximumAge: 10 * 60 * 1000 },
    );
  }, []);

  const press = () => {
    if (holding || closed || done) return;
    setHolding(true); setNote(""); setNews([]); setWaiting(0);
    start.current = performance.now();
    let buzzed = false;
    const tick = () => {
      const t = performance.now() - start.current;
      setMs(t);
      if (!buzzed && t + SLACK_MS >= (echo?.ms ?? MIN_MS)) { buzzed = true; navigator.vibrate?.(60); } // matched
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  };
  const release = async () => {
    if (!holding) return;
    cancelAnimationFrame(raf.current);
    setHolding(false);
    const held = performance.now() - start.current;
    const need = echo?.ms ?? MIN_MS;
    if (held + SLACK_MS < need) {
      // let go too early: nothing counts, back to zero
      setMs(0);
      return setNote(echo ? `You let go at ${fmt(held)}. They held ${fmt(need)}. Start again from zero.` : "Hold on for at least 1 second.");
    }
    setMs(held);
    setDone({ ms: held, echo });
    const r = await fetch("/api/hold", { method: "POST", body: JSON.stringify({ uid, ms: held, echoId: echo?.id, ...geo }) }).catch(() => null);
    if (r?.ok) { setTotal((t) => t + 1); localStorage.setItem("lastHold", String(Date.now())); }
    else setNote((await r?.json().catch(() => null))?.error ?? "Your hold couldn't be saved. Check your connection.");
  };
  const again = () => { setDone(null); setMs(0); load(uid); };

  const shareText = done
    ? `I held on for ${fmt(done.ms)}${done.echo ? ` with a stranger in ${where(done.echo)}` : ""} 🧡 #HangInTherePunch`
    : "";
  const share = async () => {
    const data = { text: shareText, url: location.origin };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(`${shareText} ${location.origin}`); setNote("Copied. Paste it anywhere."); }
    } catch { /* share sheet closed */ }
  };

  const target = echo?.ms ?? 0;
  const p = holding && target ? Math.min(ms / target, 1) : done ? 1 : 0;
  const status = closed
    ? "Hold On opens soon."
    : holding
      ? echo
        ? ms + SLACK_MS < target
          ? `Holding on with someone in ${where(echo)}. Match their ${fmt(target)}. Don't let go.`
          : `Matched 🧡 Let go now, or keep holding to leave a longer hold for the next stranger.`
        : "You're one of the first. Your hold will wait here for a stranger."
      : echo
        ? `Someone in ${where(echo)} held on for ${fmt(echo.ms)}. Press and hold just as long.`
        : "Press and hold.";

  return (
    <main>
      <h1>Hold On</h1>

      {news.length > 0 && !holding && !done && (
        <div className="card" aria-live="polite">
          <p><b>{news.length === 1 ? "A stranger" : `${news.length} strangers`} held on with you</b></p>
          <ul className="held dim small">
            {news.slice(0, 5).map((h) => <li key={h.at}>{where(h)} · {fmt(h.ms)}</li>)}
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
          <p>{done.echo ? `You held on with a stranger in ${where(done.echo)}.` : "Your hold is saved. A stranger will hold on with it soon."}</p>
          <div style={{ margin: "10px 0 16px" }}>
            {bell === "default" ? (
              <button className="btn ghost" onClick={askBell}>🔔 Notify me when a stranger matches my hold</button>
            ) : (
              <p className="dim small">
                {bell === "granted"
                  ? "We'll send you a notification when a stranger holds on with yours."
                  : bell === "denied"
                    ? "Notifications are blocked. Tap the 🔒 next to the address bar to allow them. We'll still show you here next time."
                    : /iPhone|iPad/.test(navigator.userAgent)
                      ? "On iPhone: tap Share → Add to Home Screen, open Hold On from there, and you can turn on notifications."
                      : "We'll show you who held on with yours next time you visit."}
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

      <p className="status" aria-live="polite">{status}</p>
      {note && <p className="dim small" role="status">{note}</p>}
      {total > 0 && <p className="dim small">{total.toLocaleString()} {total === 1 ? "hold" : "holds"} so far, all over the world</p>}

      {geoOff && (
        <p className="dim small" style={{ maxWidth: "34ch" }}>
          Location is off, so strangers see a rough city. Tap the 🔒 next to the address bar → Location → Allow, then reload.
        </p>
      )}

      <footer className="dim">
        In memory of Punch, the little monkey who never let go. <a href={MEMORIAL}>Read his story</a>
      </footer>
    </main>
  );
}
