"use client";
/* The one plush behind every page (lib/fur.ts), and the hooks pages use to press things into it. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { Fur, type Mark } from "../lib/fur";
import { get, set } from "../lib/client";

let fur: Fur | null = null;
const ready = new Set<() => void>();
export const theFur = () => fur;

export function FurCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current!, calm = matchMedia("(prefers-reduced-motion: reduce)");
    const was = get<{ t: number; at: number } | null>("fur", null); // how much fur this phone could draw smoothly, tried again every week
    const f = new Fur(el, { tier: was && Date.now() - was.at < 7 * 86400e3 ? was.t : 0, onTier: (t) => set("fur", { t, at: Date.now() }) });
    if (!f.ok) { document.documentElement.dataset.nofur = ""; return; } // no WebGL2 here: a picture of the fur instead
    fur = f;
    f.calm = calm.matches;
    const size = () => f.resize(el.clientWidth, el.clientHeight);
    size(); setOn(true); ready.forEach((r) => r());
    const ro = new ResizeObserver(size); ro.observe(el);
    // you can stroke it anywhere
    let px = 0, py = 0;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY;
      if ((e.pointerType === "mouse" || e.buttons) && Math.abs(dx) + Math.abs(dy) > 1 && Math.abs(dx) + Math.abs(dy) < 160) f.stroke(e.clientX + scrollX, e.clientY + scrollY, dx, dy);
    };
    const down = (e: PointerEvent) => { px = e.clientX; py = e.clientY; };
    const seen = () => (document.hidden ? f.sleep() : f.wake());
    const mode = () => { f.calm = calm.matches; f.wake(); };
    addEventListener("pointermove", move, { passive: true }); addEventListener("pointerdown", down, { passive: true });
    document.addEventListener("visibilitychange", seen); calm.addEventListener?.("change", mode);
    return () => {
      ro.disconnect(); removeEventListener("pointermove", move); removeEventListener("pointerdown", down);
      document.removeEventListener("visibilitychange", seen); calm.removeEventListener?.("change", mode);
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
