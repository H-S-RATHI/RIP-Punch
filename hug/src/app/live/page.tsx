"use client";
/* Two Strangers: hold hands live, for 5 seconds, with someone who is on Hold On right now.
   Nobody comes within a minute → hold with a saved hold instead (Echo Hold, the home page). */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { cachedPlace, call, fmt, holdable, inWhere, locate, myId, share, sleep, where } from "../../lib/client";
import { LIVE_MS, WORDS } from "../../lib/live";
import type { Place } from "../../lib/place";

type Them = Place & { word: string };
type Hand = Them & { at: number };
type Phase = "waiting" | "paired" | "done" | "gone" | "alone";
const WAIT_MS = 60000; // nobody within a minute: offer a saved hold instead

/* hands you've held, newest first, kept on this device */
const hands = (): Hand[] => { try { return JSON.parse(localStorage.getItem("hands") ?? "[]"); } catch { return []; } };

export default function Live() {
  const [round, setRound] = useState(0); // each round is a new search with a new ticket
  const [phase, setPhase] = useState<Phase>("waiting");
  const [word, setWord] = useState(WORDS[0]);
  const [them, setThem] = useState<Them | null>(null);
  const [theyHold, setTheyHold] = useState(false);
  const [slow, setSlow] = useState(false);
  const [holding, setHolding] = useState(false);
  const [shown, setShown] = useState(0); // how long you've held hands so far, counted on between server answers
  const [mine, setMine] = useState<Hand[]>([]);
  const [note, setNote] = useState("");
  // refs for values the poll loop reads after an await (state there would be stale)
  const wordRef = useRef(word);
  const placeRef = useRef<Place | null>(null);
  const holdingRef = useRef(false);
  const start = useRef(0);
  const together = useRef({ ms: 0, at: 0 }); // the server's last "held together so far", and when it came
  const kick = useRef(() => {}); // wake the poll loop now: you pressed, let go, or reached 5 seconds

  useEffect(() => {
    const w = localStorage.getItem("word");
    if (w && WORDS.includes(w)) { setWord(w); wordRef.current = w; }
    setMine(hands());
    placeRef.current = cachedPlace();
    locate().then((g) => { if (typeof g !== "string") placeRef.current = g; });
  }, []);

  /* one search: wait for a stranger, then report your hold every second until it's done or someone leaves */
  useEffect(() => {
    const uid = myId()[0];
    const t = crypto.randomUUID();
    let on = true;
    const bye = () => { if (on) navigator.sendBeacon("/api/live", JSON.stringify({ uid, t, bye: true })); };
    const post = () =>
      call("/api/live", {
        method: "POST",
        body: JSON.stringify({ uid, t, word: wordRef.current, ...placeRef.current, ms: holdingRef.current ? performance.now() - start.current : 0 }),
      }, 1, 10000);
    (async () => {
      const t0 = Date.now();
      let paired = false;
      while (on) {
        const d = await (await post())?.json().catch(() => null);
        if (!on) return;
        if (d?.state === "paired") {
          paired = true;
          setPhase("paired"); setTheyHold(d.holding); setSlow(d.slow);
          together.current = { ms: d.together, at: performance.now() };
        } else if (d?.state === "done") {
          on = false;
          const list = [{ ...d.them, at: Date.now() }, ...hands()].slice(0, 100);
          localStorage.setItem("hands", JSON.stringify(list));
          holdingRef.current = false;
          setMine(list); setThem(d.them); setHolding(false); setPhase("done");
          navigator.vibrate?.([80, 60, 80]);
          return;
        } else if (d?.state === "gone") {
          on = false; holdingRef.current = false;
          setHolding(false); setPhase("gone");
          return;
        } else if (!paired && Date.now() - t0 > WAIT_MS) {
          bye(); on = false;
          setPhase("alone");
          return;
        }
        await Promise.race([sleep(paired ? 1000 : 2500), new Promise<void>((r) => (kick.current = r))]);
      }
    })();
    addEventListener("pagehide", bye);
    return () => { bye(); on = false; removeEventListener("pagehide", bye); };
  }, [round]);

  /* the ring fills while you both hold; between server answers it counts on by itself */
  useEffect(() => {
    if (!holding || !theyHold) { setShown(0); return; }
    let raf = 0, asked = false;
    const tick = () => {
      const v = Math.min(together.current.ms + performance.now() - together.current.at, LIVE_MS);
      setShown(v);
      if (v >= LIVE_MS && !asked) { asked = true; kick.current(); } // 5 seconds: ask the server now, not in a second
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [holding, theyHold]);

  const press = () => {
    if (phase !== "paired" || holdingRef.current) return;
    holdingRef.current = true;
    start.current = performance.now();
    together.current = { ms: 0, at: start.current };
    setHolding(true);
    kick.current();
  };
  const release = () => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    setHolding(false);
    kick.current();
  };
  const pick = (w: string) => { setWord(w); wordRef.current = w; localStorage.setItem("word", w); };
  const again = () => { setPhase("waiting"); setThem(null); setTheyHold(false); setSlow(false); setNote(""); setRound((r) => r + 1); };
  const shareIt = async () => {
    if (them && (await share(`I held hands with a stranger ${inWhere(them)} for 5 seconds 🧡 #HangInTherePunch`))) setNote("Copied. Paste it anywhere.");
  };

  const status =
    phase === "waiting"
      ? "Looking for someone who's here right now…"
      : phase !== "paired"
        ? ""
        : holding
          ? theyHold ? "Holding hands 🧡 Don't let go." : slow ? "Their connection is slow… keep holding." : "Holding… waiting for them to press."
          : theyHold ? "They're holding on. Press and hold with them!" : "A stranger is here 🟢 Press and hold together for 5 seconds.";

  return (
    <main>
      <h1>Two strangers</h1>

      {phase === "done" && them ? (
        <div className="card" aria-live="polite">
          <p className="timer">{fmt(LIVE_MS)}</p>
          <p>You held hands with a stranger {inWhere(them)} 🧡</p>
          <p className="dim">Their word for you: <b>{them.word}</b></p>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn" onClick={shareIt}>Share</button>
            <button className="btn ghost" onClick={again}>Hold another hand</button>
          </div>
        </div>
      ) : phase === "gone" || phase === "alone" ? (
        <div className="card" aria-live="polite">
          <p>{phase === "gone" ? "The stranger had to go." : "No one came this time."}</p>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn" onClick={again}>Try again</button>
            <Link className="btn ghost" href="/">Hold with a saved hold</Link>
          </div>
        </div>
      ) : (
        <>
          <button
            className={`hold ${holding ? "on" : ""}`}
            style={{ "--p": shown / LIVE_MS } as React.CSSProperties}
            aria-label="Press and hold"
            disabled={phase !== "paired"}
            {...holdable(press, release)}
          >
            🤝
          </button>
          <p className="timer" aria-hidden>{fmt(shown)}</p>
        </>
      )}

      {status && <p className="status" aria-live="polite">{status}</p>}
      {phase === "waiting" && (
        <div className="card">
          <p className="small">If you hold hands, they'll see your town and this word:</p>
          <div className="chips">
            {WORDS.map((w) => (
              <button key={w} className={w === word ? "on" : ""} aria-pressed={w === word} onClick={() => pick(w)}>{w}</button>
            ))}
          </div>
        </div>
      )}
      {note && <p className="dim small" role="status">{note}</p>}

      {mine.length > 0 && (
        <div className="card">
          <p className="small"><b>Hands you&apos;ve held: {mine.length}</b></p>
          <ul className="held dim small">{mine.slice(0, 5).map((h) => <li key={h.at}>{where(h)} · {h.word}</li>)}</ul>
        </div>
      )}

      <footer className="dim">
        <p><Link href="/">← Back to Hold On</Link></p>
      </footer>
    </main>
  );
}
