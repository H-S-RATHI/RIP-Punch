"use client";
/* A heart in the fur that beats: lub-dub, at a real person's rate. While you hold it you also feel it (Android phones
   vibrate) and hear it, softly (iPhones don't let websites vibrate, so there the sound and the light carry it). */
import { useEffect, useRef, type RefObject } from "react";
import { theFur, useFur } from "./fur";
import { buzz, get } from "../lib/client";

let audio: AudioContext | null = null;
/* must be called from a press: browsers only allow sound after one */
export function wakeSound() { try { audio ??= new AudioContext(); audio.resume(); } catch { /* no sound here */ } }
function thump(at: number, hz: number, loud: number) {
  if (!audio) return;
  const t = audio.currentTime + at, o = audio.createOscillator(), g = audio.createGain();
  o.frequency.setValueAtTime(hz * 1.7, t); o.frequency.exponentialRampToValueAtTime(hz, t + 0.05);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.2);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.22);
}

/* bpm 0 = a resting heart. feel = you're holding it: feel and hear every beat. */
export function useHeart(el: RefObject<HTMLElement | null>, bpm: number, feel: boolean) {
  const now = useRef({ bpm, feel }); now.current = { bpm, feel };
  useFur((f) => { f.setRed(true); return () => { f.setRed(false); f.mark("heart", null); }; }, []);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>, on = true;
    const put = (depth: number, glow: number) => {
      const r = el.current?.getBoundingClientRect();
      if (r) theFur()?.mark("heart", { shape: "heart", x: r.left + scrollX + r.width / 2, y: r.top + scrollY + r.height * 0.52, size: r.width * 0.56, depth: theFur()?.calm ? 0.75 : depth, glow, still: true }); // reduced motion: only the light beats
    };
    const beat = () => {
      if (!on) return;
      const { bpm, feel } = now.current;
      if (!bpm) { put(0.62, 0.22); t = setTimeout(beat, 300); return; }
      const T = 60000 / bpm, dub = Math.min(230, T * 0.32);
      put(0.95, 1); // lub
      if (feel) { buzz([42, dub - 42, 26]); if (get("sound", true)) { thump(0, 46, 0.5); thump(dub / 1000, 60, 0.28); } }
      setTimeout(() => on && put(0.5, 0.3), 110);
      setTimeout(() => on && put(0.75, 0.62), dub); // dub
      setTimeout(() => on && put(0.45, 0.14), dub + 110);
      t = setTimeout(beat, T);
    };
    const start = setTimeout(beat, 60);
    return () => { on = false; clearTimeout(t); clearTimeout(start); };
  }, [el]);
}
