"use client";
/* The one ground behind every page (lib/fur.ts): the plush, or one of the other places it can turn into (lib/worlds.ts),
   and the hooks pages use to press things into it. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { Fur, type Mark } from "../lib/fur";
import { groundOf, HOME, WHERE, type Ground, type World } from "../lib/worlds";
import { get, set, uuid } from "../lib/client";

let fur: Fur | null = null;
const ready = new Set<() => void>();
export const theFur = () => fur;

/* --- places --- */
let here: Ground = HOME;
const html = () => document.documentElement;
/* the place a hand waits in follows from its id, so it's the same for everybody. Only fur: if you asked for one look
   (About page), or when this browser can't draw the others. */
export const placeOf = (key: string): Ground => (get("still", false) || html().dataset.nofur !== undefined ? HOME : groundOf(key));
export const seen = () => get<World[]>("places", []); // the latest last
export const inPlace = (key: string) => WHERE[placeOf(key).world]; // "in the snow"
/* an id for your own hand, in a place you haven't seen lately: the ground changes under it every time. Ask for it when the
   hold starts, so that place is ready when it ends. */
export function elsewhere() {
  const late = seen().slice(-4); let id = uuid();
  for (let i = 0; i < 40 && late.includes(placeOf(id).world); i++) id = uuid();
  fur?.prepare(placeOf(id).world);
  return id;
}
/* the bar at the top of the phone takes the place's colour too */
export const tint = () => { const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'); if (bar) bar.content = getComputedStyle(html()).getPropertyValue("--fur").trim(); };
function look(w: World) { if (w === "fur") delete html().dataset.world; else html().dataset.world = w; tint(); }
/* go to a hand's place: the ground changes from the middle of the pad outwards, and the labels when it reaches them */
export function usePlace(key: string | null | undefined) {
  useEffect(() => {
    if (!key) return;
    const to = placeOf(key), r = document.querySelector(".pad")?.getBoundingClientRect(), labels = () => look(to.world);
    if (to.world === here.world && to.seed === here.seed) return;
    here = to; set("places", [...seen().filter((w) => w !== to.world), to.world]);
    if (fur) fur.go(to, r && r.left + scrollX + r.width / 2, r && r.top + scrollY + r.height / 2, labels); else labels();
    return () => look(here.world);
  }, [key]);
}

export function FurCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current!, calm = matchMedia("(prefers-reduced-motion: reduce)");
    const was = get<{ t: number; at: number } | null>("fur", null); // how much fur this phone could draw smoothly, tried again every week
    const none = () => { html().dataset.nofur = ""; here = HOME; look("fur"); }; // this browser can't draw it: a picture of the fur instead
    const first = (html().dataset.world as World | undefined) ?? "fur"; // FIRST_PLACE picked it before the page was painted
    const f = new Fur(el, { first, tier: was && Date.now() - was.at < 7 * 86400e3 ? was.t : 0, onTier: (t) => set("fur", { t, at: Date.now() }), ready: () => setOn(true), fail: () => { fur = null; none(); setOn(false); } });
    if (!f.ok) return none();
    fur = f;
    f.calm = calm.matches;
    here = { world: first, seed: Math.random() };
    f.go(here); look(here.world);
    const size = () => f.resize(el.clientWidth, el.clientHeight);
    size(); ready.forEach((r) => r());
    const ro = new ResizeObserver(size); ro.observe(el);
    // you can stroke it anywhere
    let px = 0, py = 0;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY;
      if ((e.pointerType === "mouse" || e.buttons) && Math.abs(dx) + Math.abs(dy) > 1 && Math.abs(dx) + Math.abs(dy) < 160) f.stroke(e.clientX + scrollX, e.clientY + scrollY, dx, dy);
    };
    const down = (e: PointerEvent) => { px = e.clientX; py = e.clientY; };
    const shown = () => (document.hidden ? f.sleep() : f.wake());
    const mode = () => { f.calm = calm.matches; f.wake(); };
    addEventListener("pointermove", move, { passive: true }); addEventListener("pointerdown", down, { passive: true });
    document.addEventListener("visibilitychange", shown); calm.addEventListener?.("change", mode);
    return () => {
      ro.disconnect(); removeEventListener("pointermove", move); removeEventListener("pointerdown", down);
      document.removeEventListener("visibilitychange", shown); calm.removeEventListener?.("change", mode);
      fur = null; f.sleep();
    };
  }, []);
  return <canvas ref={ref} className="fur" data-on={on || undefined} aria-hidden />;
}

/* run f with the fur now, or as soon as it's there */
export function useFur(f: (fur: Fur) => void | (() => void), deps: unknown[]) {
  useEffect(() => {
    let undo: void | (() => void);
    const go = () => { if (fur) undo = f(fur); };
    go(); ready.add(go);
    return () => { ready.delete(go); undo?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export type Print = Omit<Mark, "x" | "y" | "size"> & { dx?: number; dy?: number; size: number }; // positions and size as parts of the pad's width

/* press shapes into the fur at an element's place, and keep them there when the layout moves */
export function usePrints(key: string, el: RefObject<HTMLElement | null>, prints: Print[]) {
  const last = useRef(0), json = JSON.stringify(prints);
  useFur((f) => {
    const put = () => {
      const r = el.current?.getBoundingClientRect();
      if (!r?.width) return;
      const list = JSON.parse(json) as Print[], x = r.left + scrollX + r.width / 2, y = r.top + scrollY + r.height / 2;
      list.forEach((p, i) => f.mark(`${key}${i}`, { ...p, x: x + (p.dx ?? 0) * r.width, y: y + (p.dy ?? 0) * r.width, size: p.size * r.width }));
      for (let i = list.length; i < last.current; i++) f.mark(`${key}${i}`, null);
      last.current = list.length;
    };
    put();
    const ro = new ResizeObserver(put);
    ro.observe(document.body); if (el.current) ro.observe(el.current);
    const later = setTimeout(put, 400); // once fonts have settled
    addEventListener("resize", put);
    return () => { ro.disconnect(); clearTimeout(later); removeEventListener("resize", put); };
  }, [key, json]);
  useEffect(() => () => { for (let i = 0; i < last.current; i++) fur?.mark(`${key}${i}`, null); last.current = 0; }, [key]);
}
