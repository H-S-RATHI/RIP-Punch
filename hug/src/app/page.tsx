"use client";
import { useEffect, useRef, useState } from "react";
import type { PublicEcho, HeldBy } from "./api/hold/route";

const MIN_MS = 3000;
const MEMORIAL = "https://rip-punch.vercel.app/";

const fmt = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
const where = (p: { city: string; country: string }) => `${p.city === "somewhere" ? "somewhere in the world" : p.city} ${flag(p.country)}`.trim();

function myId() {
  let id = localStorage.getItem("uid");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("uid", id); }
  return id;
}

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
  };
  useEffect(() => { const id = myId(); setUid(id); load(id); }, []);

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
    setHolding(true); setNote(""); setNews([]);
    start.current = performance.now();
    const tick = () => { setMs(performance.now() - start.current); raf.current = requestAnimationFrame(tick); };
    tick();
  };
  const release = async () => {
    if (!holding) return;
    cancelAnimationFrame(raf.current);
    setHolding(false);
    const held = performance.now() - start.current;
    setMs(held);
    if (held < MIN_MS) return setNote("Hold on a little longer. At least 3 seconds.");
    setDone({ ms: held, echo });
    const r = await fetch("/api/hold", { method: "POST", body: JSON.stringify({ uid, ms: held, echoId: echo?.id, ...geo }) }).catch(() => null);
    if (r?.ok) setTotal((t) => t + 1);
    else setNote("Your hold couldn't be saved. Check your connection.");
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
        ? ms < target ? `Holding on with someone in ${where(echo)}. They held ${fmt(target)}.` : `You've held longer than them. Keep going 🧡`
        : "You're one of the first. Your hold will wait here for a stranger."
      : echo
        ? `Someone in ${where(echo)} is waiting. Press and hold.`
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

      {done ? (
        <div className="card" aria-live="polite">
          <p className="timer">{fmt(done.ms)}</p>
          <p>{done.echo ? `You held on with a stranger in ${where(done.echo)}.` : "Your hold is saved. A stranger will hold on with it soon."}</p>
          <p className="dim small" style={{ margin: "6px 0 16px" }}>We'll tell you when someone holds on with yours.</p>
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
