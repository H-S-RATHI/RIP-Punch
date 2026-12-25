"use client";
/* Holding on live with a stranger: finds one, keeps both sides in step, and says when 5 seconds together are done.
   Shared by Two Strangers (hands) and the Heartbeat Handshake (hearts); each page draws it its own way. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "./app";
import { elsewhere, theFur, usePlace } from "./fur";
import { Btn, type Grip } from "./ui";
import { buzz, call, get, lasted, set, sleep, uuid } from "../lib/client";
import { inLine, MAX_MS } from "../lib/rules";
import type { Place } from "../lib/place";

export type Them = Place & { word: string; bpm?: number };
type Phase = "waiting" | "paired" | "done" | "gone" | "alone";
type View = {
  phase: Phase; them: Them | null; bpm: number; holding: boolean; theyHold: boolean; slow: boolean; ms: number; // ms = held together so far
  lost: boolean; // the last stranger left before you held on, so it's already looking for another
  match: string; // the match's id: where the two of you are
  called: number; // how many people who stood in line have just been told to come
  grip: Grip; again: () => void;
};
const WAIT_MS = 60000, CALLED_MS = 150000; // nobody within a minute (longer when people in line are on their way): offer something else

/* say = what the stranger gets from you (a word, or your heartbeat); keep = where this device remembers who it was */
export function Together({ kind, say, keep, onDone, children }: { kind: "hand" | "heart"; say: { word?: string; bpm?: number }; keep: string; onDone?: (t: Them) => void; children: (v: View) => ReactNode }) {
  const { uid, town, pulse, placed } = useApp();
  const [round, setRound] = useState(0); // each round is a new search with a new ticket
  const [lost, setLost] = useState(false);
  const [called, setCalled] = useState(0);
  const [match, setMatch] = useState(""); // both of you are in the same place: it follows from the match
  const [mine, setMine] = useState(""); // while you wait: somewhere new every visit
  useEffect(() => setMine(elsewhere()), []);
  usePlace(match || mine);
  const [phase, setPhase] = useState<Phase>("waiting");
  const [them, setThem] = useState<Them | null>(null);
  const [bpm, setBpm] = useState(0);
  const [theyHold, setTheyHold] = useState(false);
  const [slow, setSlow] = useState(false);
  const [holding, setHolding] = useState(false);
  const [ms, setMs] = useState(0);
  // refs for values the poll loop reads after an await (state there would be stale)
  const now = useRef({ say, town, holding: false, t0: 0, phase: "waiting" as Phase, onDone });
  Object.assign(now.current, { say, town, onDone });
  const together = useRef({ ms: 0, at: 0 }); // the server's last "held together so far", and when it came
  const kick = useRef(() => {}); // wake the poll loop now: you pressed, let go, or reached 5 seconds
  const to = (p: Phase) => { now.current.phase = p; setPhase(p); };

  /* one search: wait for a stranger, then report your hold until it's done or someone leaves */
  useEffect(() => {
    if (!uid) return;
    const s = now.current, t = uuid();
    let on = !document.hidden, m: string | undefined, o: string | undefined;
    const end = (p: Phase) => { on = false; s.holding = false; setHolding(false); theFur()?.lift(); to(p); };
    const bye = () => { if (on) navigator.sendBeacon?.("/api/live", JSON.stringify({ uid, t, kind, m, o, bye: true })); };
    (async () => {
      const t0 = Date.now();
      s.town ??= await placed();
      while (on) {
        const r = await call("/api/live", { uid, t, kind, m, o, ...s.say, town: s.town?.id, ms: s.holding ? performance.now() - s.t0 : 0 }, 1, 10000);
        const d = await r?.json().catch(() => null);
        if (!on) return;
        if (d?.state === "paired") {
          if (!m) { buzz([40, 60, 40]); to("paired"); setMatch(d.m); }
          ({ m, o } = d);
          setTheyHold(d.holding); setSlow(d.slow); setBpm(d.bpm ?? 0);
          together.current = { ms: d.together, at: performance.now() };
        } else if (d?.state === "done") {
          set(keep, [{ ...d.them, at: Date.now() }, ...get<object[]>(keep, [])].slice(0, 100));
          end("done"); setThem(d.them); s.onDone?.(d.them); pulse();
          return buzz([80, 60, 80]);
        } else if (d?.state === "gone") {
          if (m && s.holding) return end("gone");
          on = false; return again(!!m); // they left before you held on: look for someone else right away
        }
        else if (!m) {
          if (d?.called) setCalled(d.called);
          if (Date.now() - t0 > (d?.called ? CALLED_MS : WAIT_MS)) { bye(); return end("alone"); }
        }
        // waiting: every 3s. Paired: every 1.5s, and right away when you press, let go or get there.
        await Promise.race([sleep(m ? 1500 : 3000), new Promise<void>((r) => (kick.current = r))]);
      }
    })();
    // nobody should wait for someone who isn't looking: stop searching while the page is hidden, start again when it's back
    const seen = () => { if (document.hidden) { if (!m) { bye(); on = false; } } else if (!on && s.phase === "waiting") again(); };
    addEventListener("pagehide", bye); document.addEventListener("visibilitychange", seen);
    return () => { bye(); on = false; theFur()?.lift(); removeEventListener("pagehide", bye); document.removeEventListener("visibilitychange", seen); };
  }, [uid, round, kind, keep]);

  /* the thread grows while you both hold; between server answers it goes on by itself */
  useEffect(() => {
    if (!holding || !theyHold) { if (now.current.phase !== "done") setMs(0); return; }
    let raf = 0, asked = false;
    const tick = () => {
      const v = Math.min(together.current.ms + performance.now() - together.current.at, MAX_MS);
      setMs(Math.floor(v / 100) * 100);
      if (v >= MAX_MS && !asked) { asked = true; kick.current(); } // 5 seconds: ask the server now
      raf = requestAnimationFrame(tick);
    };
    tick(); buzz(30); theFur()?.squeeze(true);
    return () => { cancelAnimationFrame(raf); theFur()?.squeeze(false); };
  }, [holding, theyHold]);

  const grip: Grip = {
    press: (x, y) => {
      const s = now.current;
      if (s.phase !== "paired" || s.holding) return;
      s.holding = true; s.t0 = performance.now(); together.current = { ms: 0, at: s.t0 };
      setHolding(true); buzz(12); theFur()?.touch(x + scrollX, y + scrollY); kick.current();
    },
    move: (x, y) => theFur()?.touch(x + scrollX, y + scrollY),
    release: () => {
      const s = now.current;
      if (!s.holding) return;
      s.holding = false; setHolding(false); theFur()?.lift(); kick.current();
    },
    held: () => now.current.holding,
  };
  const again = (lost = false) => { to("waiting"); setLost(lost); setCalled(0); setThem(null); setTheyHold(false); setSlow(false); setMs(0); setBpm(0); setRound((r) => r + 1); };
  return children({ phase, lost, called, match, them, bpm, holding, theyHold, slow, ms, grip, again: () => again() });
}

/* Nobody came: instead of looking again and again, stand in line. Whoever comes next, you're told the moment they do. */
export function useLine(heart: boolean) {
  const { diary, now, bell, askBell, stand } = useApp(), [busy, setBusy] = useState(false);
  const since = inLine(diary ?? [], heart, now()), what = heart ? "to share a heartbeat" : "to hold hands";
  const go = async (on: boolean) => { setBusy(on); if (on && bell === "default") await askBell(); await stand(heart, on); setBusy(false); };
  return {
    since,
    say: since ? "You're in line." : "No one came this time.",
    more: busy ? "Getting you in line. On a slow connection this can take a moment." : !since ? "Stand in line, and we'll tell you the moment someone comes. No need to keep looking."
      : bell === "granted" ? `You've been in line for ${lasted(now() - since)}. You'll get a notification the moment someone comes ${what}. You can close Hold On.`
      : `Notifications are off, so keep Hold On open: ${heart ? "Heart" : "Live"} gets a red knot the moment someone comes ${what}.`,
    button: <Btn quiet={!!since} disabled={busy} onClick={() => go(!since)}>{since ? "Leave the line" : "Stand in line"}</Btn>,
  };
}
