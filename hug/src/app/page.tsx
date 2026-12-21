"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { PublicEcho, HeldBy } from "./api/hold/route";
import type { Place } from "../lib/place";
import { ago, cachedPlace, call, fmt, holdable, inWhere, locate, myId, share, sleep, where } from "../lib/client";

const MIN_MS = 1000;
const MAX_MS = 5000; // a hold counts up to 5 seconds, then it finishes by itself (same as the server)
const SLACK_MS = 300; // same tolerance as the server
const POLL_MS = 20000; // live updates while the page is open; each check costs 2 database commands
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const MEMORIAL = "https://rip-punch.vercel.app/";

/* strangers' holds you already matched (newest 50), so "Hold again" brings someone new */
const matched = (): string[] => { try { return JSON.parse(localStorage.getItem("matched") ?? "[]"); } catch { return []; } };
const addMatched = (id: string) => localStorage.setItem("matched", JSON.stringify([id, ...matched().filter((x) => x !== id)].slice(0, 50)));

/* Outbox: holds on their way to the server, kept on this device so a frozen or dropped connection never loses one.
   Sending one twice is safe: each hold has a holdId and the server saves it once. */
type Pending = { body: { holdId: string } & Record<string, unknown>; at: number };
const outbox = (): Pending[] => { try { return JSON.parse(localStorage.getItem("outbox") ?? "[]"); } catch { return []; } };
const setOutbox = (o: Pending[]) => localStorage.setItem("outbox", JSON.stringify(o.slice(-20)));
const unqueue = (holdId: string) => setOutbox(outbox().filter((p) => p.body.holdId !== holdId));
const DAY = 86400000;
const STILL_SAVING = "Still saving… the connection to Hold On is slow right now. Your hold is kept safe on this device and will be sent by itself.";

/* Push: register the service worker, subscribe, and give the server this browser's address. */
async function subscribe(uid: string) {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID }));
  await call("/api/push", { method: "POST", body: JSON.stringify({ uid, sub: sub.toJSON() }) });
}
const canPush = () => Boolean(VAPID) && typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

type Done = { ms: number; echo: PublicEcho | null };
type Data = { total: number; heldBy: HeldBy[]; liveWaiting: boolean; echo?: PublicEcho | null; you?: Place };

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
  const [liveWaiting, setLiveWaiting] = useState(false); // a stranger is on /live right now, waiting to hold hands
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
    setLiveWaiting(d.liveWaiting);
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
  const shareIt = async () => { if (await share(shareText)) setNote("Copied. Paste it anywhere."); };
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

      {liveWaiting && !holding && (
        <div className="card" aria-live="polite">
          <p><b>🟢 A stranger is here right now, waiting to hold hands.</b></p>
          <p style={{ marginTop: 12 }}><Link className="btn" href="/live">Hold hands with them</Link></p>
        </div>
      )}

      {done ? (
        <div className="card" aria-live="polite">
          <p className="timer">{fmt(done.ms)}</p>
          <p>{done.echo ? `You held on with a stranger ${inWhere(done.echo)}.` : "Your hold will wait here for a stranger."}</p>
          <div style={{ margin: "10px 0 16px" }}>
            {bell === "default" ? (
              <button className="btn ghost" onClick={askBell}>🔔 Notify me when a stranger holds on with me</button>
            ) : (
              <p className="dim small">
                {bell === "granted"
                  ? "We'll notify you when a stranger holds on with yours, or is waiting to hold hands with you."
                  : bell === "denied"
                    ? "Notifications are blocked. Tap the 🔒 next to the address bar to allow them. We'll still show you here."
                    : /iPhone|iPad/.test(navigator.userAgent)
                      ? "On iPhone: tap Share → Add to Home Screen, open Hold On from there, and you can turn on notifications."
                      : "Keep this page open: we'll show you here when someone holds on with yours."}
              </p>
            )}
          </div>
          <div className="row">
            <button className="btn" onClick={shareIt}>Share</button>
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
            {...holdable(press, release)}
          >
            🐒
          </button>
          <p className="timer" aria-hidden>{fmt(ms)}</p>
        </>
      )}

      {status && <p className="status" aria-live="polite">{status}</p>}
      {note && <p className="dim small" role="status" style={{ maxWidth: "40ch" }}>{note}</p>}
      {total > 0 && <p className="dim small">{total.toLocaleString()} {total === 1 ? "hold" : "holds"} so far, all over the world</p>}
      {!holding && !liveWaiting && <Link className="btn ghost" href="/live">🤝 Hold hands live with a stranger</Link>}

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
