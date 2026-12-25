"use client";
/* The parts every page is sewn from: the satin care label, woven name tapes, felt buttons, the ring of stitches you sew by
   holding, and the ribbon at the bottom. */
import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "./app";
import { theFur, usePrints, type Print } from "./fur";
import { buzz, get, land, somewhere } from "../lib/client";
import { MAX_MS, SLACK_MS } from "../lib/rules";
import { FINGERS, HEART, PALM } from "../lib/shapes";
import type { Place } from "../lib/place";

/* --- icons: the same hand and heart that press into the fur --- */
const Hand = ({ t = "" }: { t?: string }) => (
  <g transform={t} stroke="currentColor" fill="currentColor" strokeLinecap="round">
    <path d={PALM} strokeWidth="0" />
    {FINGERS.map(([a, b, c, d, w]) => <path key={a} d={`M${a} ${b}L${c} ${d}`} strokeWidth={w} />)}
  </g>
);
const box = { width: 28, height: 28, "aria-hidden": true, focusable: false } as const;
export const Icon = {
  hold: () => <svg {...box} viewBox="-90 -108 180 180"><Hand /></svg>,
  live: () => <svg {...box} viewBox="-90 -90 180 180"><Hand t="translate(-41 22) scale(-.6 .6)" /><Hand t="translate(41 22) scale(.6)" /></svg>,
  hug: () => <svg {...box} viewBox="-90 -90 180 180">{[0, 120, 240].map((r) => <Hand key={r} t={`rotate(${r}) translate(0 54) scale(.52)`} />)}</svg>,
  sky: () => <svg {...box} viewBox="-90 -90 180 180" fill="currentColor"><circle cx="-10" cy="10" r="26" /><circle cx="50" cy="-46" r="13" /><circle cx="-60" cy="-52" r="9" /><circle cx="60" cy="42" r="8" /><circle cx="-54" cy="66" r="6" /></svg>,
  heart: () => <svg {...box} viewBox="-90 -92 180 180"><path d={HEART} fill="currentColor" transform="scale(1.22)" /></svg>,
};

/* Hold On, sewn */
export const Wordmark = () => (
  <svg className="wordmark" viewBox="0 0 164 42" role="img" aria-label="Hold On">
    {["sh", "th"].map((c) => (
      <g key={c} className={c}>
        <path d="M6 7V35M26 7V35M6 21H26" /><circle cx="43" cy="26" r="9" /><path d="M61.500 7V35" /><circle cx="78" cy="26" r="9" /><path d="M87 7V35" />
        <ellipse cx="121" cy="21" rx="13.500" ry="14" /><path d="M144 18V35M144 25C144 20 147.500 17.500 151 17.500S158 20 158 25V35" />
      </g>
    ))}
  </svg>
);

const TROUBLE = {
  ok: "", closed: "Hold On opens soon.",
  offline: "You're offline. Your holds are kept on this device and sent when you're back.",
  full: "So many people are holding on that Hold On needs a rest. Your holds are safe on this device and will be sent later.",
};
export function Header() {
  const { state, news, seenAt } = useApp(), fresh = news.some((h) => h.at > seenAt), at = usePathname();
  return (
    <header className="top">
      <Link href="/" className="home"><Wordmark /></Link>
      <nav className="tags" aria-label="More">
        <Link href="/you" className="tagbtn" aria-current={at === "/you" ? "page" : undefined}>Yours{fresh && <em>, something happened</em>}</Link>
        <Link href="/about" className="tagbtn" aria-current={at === "/about" ? "page" : undefined}>About</Link>
      </nav>
      {state !== "ok" && <p className="strip" role="status">{TROUBLE[state]}</p>}
    </header>
  );
}

const TABS = [["/", "Hold", "hold"], ["/live", "Live", "live"], ["/hug", "Hug", "hug"], ["/sky", "Sky", "sky"], ["/heart", "Heart", "heart"]] as const;
export function Ribbon() {
  const at = usePathname(), { news, seenAt, near } = useApp();
  // a red knot: something is waiting for you there
  const knot: Record<string, string | false> = { "/": news.some((h) => h.at > seenAt) && "someone held on with you", "/live": near.hand && "someone is here right now", "/heart": near.heart && "someone is here right now" };
  return (
    <nav className="ribbon" aria-label="Ways to hold on">
      {TABS.map(([href, name, icon]) => {
        const I = Icon[icon];
        return <Link key={href} href={href} aria-current={at === href ? "page" : undefined}><I /><span>{name}</span>{at !== href && knot[href] && <em>, {knot[href]}</em>}</Link>;
      })}
    </nav>
  );
}

/* someone opened a "this device is me too" link (About page): ask first, since whoever says yes becomes that person */
export function LinkAsk() {
  const { link, answerLink } = useApp(), el = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (link) el.current?.showModal?.(); else el.current?.close?.(); }, [link]);
  return (
    <dialog ref={el} className="ask" onClose={() => answerLink(false)} aria-labelledby="ask">
      <Label>
        <p className="say" id="ask">Is this your other device?</p>
        <p className="more">Say yes only if you copied this link yourself. This device and that one will count as the same person.</p>
        <div className="row"><Btn onClick={() => answerLink(true)}>Yes, it's mine</Btn><Btn quiet onClick={() => answerLink(false)}>No</Btn></div>
      </Label>
    </dialog>
  );
}

/* the satin label sewn on the fur. `turn` = when it changes, the label turns over like a page. */
export function Label({ turn, children, className = "" }: { turn?: string | number; children: ReactNode; className?: string }) {
  return <section className={`label ${className}`} aria-live="polite"><div key={turn} className="page">{children}</div></section>;
}

/* a woven name tape, like the ones in school clothes: a stranger's town */
export const Tape = ({ at }: { at: Place }) => {
  const name = somewhere(at) ? land(at.country) || "far away" : [at.city, land(at.country)].filter(Boolean).join(", ");
  return <span className="tape" style={{ "--n": name.length } as CSSProperties}>{name}</span>; // --n: long names are written smaller
};
/* "someone in LAGOS, NIGERIA", or "someone far away" when their town isn't known */
export const Someone = ({ at, big }: { at: Place; big?: boolean }) => <>{big ? "Someone" : "someone"} {somewhere(at) && !at.country ? "far away" : <>in <Tape at={at} /></>}</>;

type BtnProps = { quiet?: boolean; href?: string } & ComponentProps<"button">;
export const Btn = ({ quiet, href, className = "", ...p }: BtnProps) => {
  const c = `btn ${quiet ? "quiet" : ""} ${className}`;
  return href ? <Link href={href} className={c}>{p.children}</Link> : <button type="button" {...p} className={c} />;
};

/* 50 stitches around the hand: one for every tenth of a second, five seconds all the way round.
   Chalk marks show how far the stranger held; thread shows how far you are. */
const STITCHES = MAX_MS / 100, R = 150;
const seam = Array.from({ length: STITCHES }, (_, i) => {
  const a = (i / STITCHES) * 2 * Math.PI - Math.PI / 2 + 0.03, b = a + (2 * Math.PI / STITCHES) * 0.64;
  const p = (t: number) => `${(R * Math.cos(t)).toFixed(1)} ${(R * Math.sin(t)).toFixed(1)}`;
  return `M${p(a)}L${p(b)}`;
});
export function Ring({ need, ms }: { need: number; ms: number }) {
  const goal = Math.round(need / 100), sewn = Math.min(STITCHES, Math.floor((ms + 40) / 100));
  return (
    <svg className="ring" viewBox="-170 -170 340 340" aria-hidden>
      {seam.map((d, i) => i >= sewn && <path key={i} d={d} className={i < goal ? "chalk" : "hole"} />)}
      <g className="thread">{seam.slice(0, sewn).map((d, i) => <path key={i} d={d} />)}</g>
    </svg>
  );
}

/* --- pressing and holding: finger, mouse, or keyboard (Space/Enter) ---
   Pointer capture keeps the hold going when the finger drifts off. Tap mode (About page) is for anyone who can't keep
   pressing: one tap starts the hold, the next one lets go. */
export type Grip = { press: (x: number, y: number) => void; move?: (x: number, y: number) => void; release: () => void; held: () => boolean };
export function holdable({ press, move, release, held }: Grip) {
  const tap = () => get("tap", false);
  const mid = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] as const; };
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return;
      if (tap() && held()) return release();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ }
      press(e.clientX, e.clientY);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => { if (held() && !tap()) move?.(e.clientX, e.clientY); },
    onPointerUp: () => { if (!tap()) release(); },
    onPointerCancel: () => { if (!tap()) release(); },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if ((e.key !== " " && e.key !== "Enter") || e.repeat) { if (e.key === " " || e.key === "Enter") e.preventDefault(); return; }
      e.preventDefault();
      if (tap() && held()) release(); else press(...mid(e.currentTarget));
    },
    onKeyUp: (e: KeyboardEvent) => { if ((e.key === " " || e.key === "Enter") && !tap()) release(); },
    onBlur: () => { if (held() && !tap()) release(); },
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
  };
}

/* One hold, from press to release. need = how long it has to be; done gets how long it was (never more than 5 s: it lets
   go by itself then); early = let go too soon, back to zero. */
export function useHold({ need, ready = true, start, done, early }: { need: number; ready?: boolean; start?: () => void; done: (ms: number) => void; early?: (ms: number) => void }) {
  const [on, setOn] = useState(false);
  const [ms, setMs] = useState(0);
  const now = useRef({ on: false, t0: 0, raf: 0, met: false, need });
  const cb = useRef({ done, early, start });
  cb.current = { done, early, start };
  const s = now.current;
  const release = () => {
    if (!s.on) return;
    s.on = false; cancelAnimationFrame(s.raf); setOn(false); theFur()?.lift();
    const held = Math.min(performance.now() - s.t0, MAX_MS);
    if (held + SLACK_MS < s.need) { cb.current.early?.(held); unravel(held, performance.now()); }
    else { setMs(held); cb.current.done(held); }
  };
  // let go too early: the thread comes undone
  const unravel = (from: number, t1: number) => {
    const left = from * (1 - (performance.now() - t1) / 320);
    setMs(Math.max(0, Math.floor(left / 100) * 100));
    if (left > 0) s.raf = requestAnimationFrame(() => unravel(from, t1));
  };
  const press = (x: number, y: number) => {
    if (s.on || !ready) return;
    cancelAnimationFrame(s.raf);
    Object.assign(s, { on: true, t0: performance.now(), met: false, need });
    setOn(true); setMs(0); cb.current.start?.(); buzz(12);
    theFur()?.touch(x + scrollX, y + scrollY);
    const tick = () => {
      const t = performance.now() - s.t0;
      setMs(Math.min(MAX_MS, Math.floor(t / 100) * 100)); // a stitch, and a render, every tenth of a second
      if (!s.met && t + 40 >= s.need) { s.met = true; buzz(60); theFur()?.squeeze(true); }
      if (t >= MAX_MS) { buzz([80, 60, 80]); return release(); }
      s.raf = requestAnimationFrame(tick);
    };
    tick();
  };
  useEffect(() => () => { cancelAnimationFrame(s.raf); if (s.on) { s.on = false; theFur()?.lift(); } }, [s]);
  const grip: Grip = { press, release, move: (x, y) => theFur()?.touch(x + scrollX, y + scrollY), held: () => s.on };
  return { on, ms, met: on && ms >= need, grip, reset: () => setMs(0) };
}

/* the round place on the fur where you press */
export function Pad({ id, prints, need = MAX_MS, ms = 0, disabled, label, grip }: { id: string; prints: Print[]; need?: number; ms?: number; disabled?: boolean; label: string; grip: Grip }) {
  const el = useRef<HTMLDivElement>(null);
  usePrints(id, el, prints);
  return (
    <div className="pad" ref={el}>
      <Ring need={need} ms={ms} />
      <svg className="flat" viewBox="-100 -100 200 200" aria-hidden>{prints.map((p, i) => <g key={i} opacity={p.depth * 0.75}><Hand t={`translate(${(p.dx ?? 0) * 200} ${(p.dy ?? 0) * 200}) rotate(${((p.turn ?? 0) * 180) / Math.PI}) scale(${(p.flip ? -1.3 : 1.3) * p.size} ${1.3 * p.size}) translate(0 18)`} /></g>)}</svg>
      <button type="button" className="press" aria-label={label} aria-disabled={disabled || undefined} {...holdable(grip)} />
    </div>
  );
}
