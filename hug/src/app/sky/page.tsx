"use client";
/* The 3AM Sky: the plush with the lights off. Every light is a real person with Hold On open at night. The sky goes from
   evening on the left to dawn on the right: people whose night is almost over are further to the right.
   Press and hold a light to send its person a little warmth; if you're a light too, a thread is sewn between you.
   Every night is somewhere else, the same place for everybody. You can turn your own light off. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../components/app";
import { placeOf, theFur, tint, useFur, usePlace } from "../../components/fur";
import { Share } from "../../components/holds";
import { Btn, Header, holdable, Label, Ring, Someone, useHold } from "../../components/ui";
import { call, get, hourNow, many, n, secs, set } from "../../lib/client";
import { AWAKE_MS, isNight, MIN_MS } from "../../lib/rules";
import type { Light } from "../../lib/sky";
import type { Place } from "../../lib/place";

type Data = { now: number; awake: number; lights: { l: Light; seen: number }[]; threads: [string | null, string, number][] };
type Star = Place & { id: string; x: number; y: number; awake: boolean; off: number; warm: number; me: boolean };

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/* where each light hangs, in a sky w × h: left to right by how far through its night it is, height from its own id */
function hang(d: Data, w: number, h: number, me: string | null): Star[] {
  const room = Math.max(12, Math.floor((w * h) / 4600)), stars: Star[] = [];
  const mine = d.lights.find((x) => x.l[0] === me);
  for (const { l: [id, city, country, , lon, off], seen } of mine ? [mine, ...d.lights.filter((x) => x !== mine)].slice(0, room) : d.lights.slice(0, room)) {
    const midnight = -15 * ((seen / 3600e3) % 24), through = (wrap(lon - midnight) + 40) / 125, r = parseInt(id.slice(0, 4), 16) / 65535, q = parseInt(id.slice(4, 8), 16) / 65535;
    const x = Math.max(0.07, Math.min(0.93, through * 0.86 + 0.07 + (q - 0.5) * 0.12));
    stars.push({ id, city, country, off, x: x * w, y: (0.06 + r * 0.86) * h, awake: d.now - seen < AWAKE_MS, warm: d.threads.filter((t) => t[1] === id).length, me: id === me });
  }
  for (let k = 0; k < 16; k++) { // nobody hangs on top of anybody, or off the edge
    for (const a of stars) for (const b of stars) {
      if (a === b) continue;
      const dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1, gap = Math.hypot(dx, dy), push = (40 - gap) / 2;
      if (push > 0) { a.x -= (dx / gap) * push; b.x += (dx / gap) * push; a.y -= (dy / gap) * push; b.y += (dy / gap) * push; }
    }
    for (const s of stars) { s.x = Math.max(24, Math.min(w - 24, s.x)); s.y = Math.max(20, Math.min(h - 24, s.y)); }
  }
  return stars;
}

/* the time where they are, from how far their clock is ahead */
const clockAt = (off: number, now: number) => new Date(now + off * 60e3).toLocaleTimeString("en", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });

export default function Sky() {
  const app = useApp();
  const el = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Data | null>(null);
  const [size, setSize] = useState([0, 0, 0, 0]); // width, height, and where it is on the page
  const [sel, setSel] = useState("");
  const [sent, setSent] = useState<{ to: string; at: number }[]>([]); // warmth you sent tonight
  const [just, setJust] = useState("");
  const [night, setNight] = useState<boolean | null>(null);

  useEffect(() => {
    document.documentElement.dataset.night = ""; tint();
    setNight(isNight(hourNow()));
    setSent(get<{ to: string; at: number }[]>("warmed", []).filter((w) => Date.now() - w.at < 12 * 3600e3));
    const load = async () => { const d = await (await call("/api/sky"))?.json().catch(() => null); if (d?.lights) setData(d); };
    load(); app.mine(); // your own light goes on right away
    const again = setTimeout(load, 1500), t = setInterval(() => { if (document.visibilityState === "visible") { load(); setNight(isNight(hourNow())); } }, 20000);
    const put = () => { const r = el.current!.getBoundingClientRect(); setSize([r.width, r.height, r.left + scrollX, r.top + scrollY]); };
    const ro = new ResizeObserver(put); ro.observe(el.current!); ro.observe(document.body);
    return () => { delete document.documentElement.dataset.night; tint(); clearInterval(t); clearTimeout(again); ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const today = `night ${Math.floor((Date.now() - 6 * 3600e3) / 86400e3)}`;
  usePlace(today);
  const [w, h, left, top] = size;
  const stars = useMemo(() => {
    if (!data || !w) return [];
    // your light is on the moment you arrive, even before the shared sky has caught up
    const late = app.light && !app.dark && app.you && !data.lights.some((x) => x.l[0] === app.light);
    const d = late ? { ...data, lights: [{ l: [app.light!, app.you!.city, app.you!.country, 0, -new Date().getTimezoneOffset() / 4, -new Date().getTimezoneOffset()] as Light, seen: data.now }, ...data.lights] } : data;
    return hang(app.dark ? { ...d, lights: d.lights.filter((x) => x.l[0] !== app.light) } : d, w, h, app.light);
  }, [data, w, h, app.light, app.dark, app.you]);
  const me = stars.find((s) => s.me), them = stars.find((s) => s.id === sel);

  const hold = useHold({
    need: MIN_MS, ready: !!app.uid,
    early: () => {}, // a tap: just shows who it is
    done: (ms) => {
      const w = [{ to: sel, at: Date.now() }, ...sent].slice(0, 200);
      setSent(w); set("warmed", w); setJust(sel);
      app.send("/api/sky", { to: sel, ms, h: hourNow() });
    },
  });
  const warmed = (id: string) => sent.some((s) => s.to === id);

  // each light shines through the fur around it; the one you hold grows under your finger
  useFur((f) => { f.setNight(true); return () => { f.setNight(false); f.setLights([]); }; }, []);
  useEffect(() => {
    theFur()?.setLights(stars.map((s) => {
      const on = hold.on && s.id === sel, extra = Math.min(s.warm + (warmed(s.id) ? 1 : 0), 8);
      return { x: left + s.x, y: top + s.y, r: (s.awake ? 52 : 28) + extra * 7 + (on ? 26 + hold.ms / 60 : 0) + (just === s.id ? 34 : 0), a: on ? 1 : s.awake ? 0.72 : 0.26 };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stars, left, top, hold.on, hold.ms, sel, sent, just]);

  const at = new Map(stars.map((s) => [s.id, s]));
  const threads = [...(data?.threads ?? []), ...(me ? sent.map((s) => [me.id, s.to, s.at] as [string, string, number]) : [])]
    .filter((t, i, all) => t[0] && at.has(t[0]) && at.has(t[1]) && all.findIndex((x) => x[0] === t[0] && x[1] === t[1]) === i);
  const counted = data?.lights.some((x) => x.l[0] === app.light && data.now - x.seen < AWAKE_MS); // you're one of them, even just after you turned your light off
  const others = stars.filter((s) => s.awake && !s.me).length, awake = data ? Math.max(0, data.awake - (counted ? 1 : 0), others) : 0;
  const now = app.now();
  return (
    <main className="stage">
      <Header />
      <Label turn={hold.on ? "on" : just && just === sel ? `sent${sel}` : them ? sel : data ? `${awake > 0}${night}` : "wait"}>
        {hold.on ? (
          <><p className="time" aria-hidden>{secs(hold.ms)}<small>seconds</small></p><p className="more">{hold.met ? "They'll feel it. Let go when you like." : "Hold their light."}</p></>
        ) : them && just === sel ? (
          <><p className="say">They'll feel that.</p><p className="more">Your warmth is on its way to <Someone at={them} />.</p></>
        ) : them?.me ? (
          <><p className="say">This light is you.</p><p className="more">{them.warm ? `${many(them.warm, "stranger")} held it tonight.` : "Your light waits here for anyone who's awake. They can hold it to send you warmth."}</p></>
        ) : them ? (
          <><p className="say"><Someone big at={them} /></p><p className="more">It's {clockAt(them.off, now)} there. {them.awake ? "They're awake now." : "They were here earlier tonight."} {warmed(sel) ? "You've sent them warmth." : "Press and hold their light."}</p></>
        ) : !data ? (
          <p className="say">Turning off the lights</p>
        ) : awake ? (
          <><p className="say">{n(awake)} {awake === 1 ? "person is" : "people are"} awake {night ? "with you" : "in the dark"} right now.</p><p className="more">{night ? "Each light is one of them." : "It's daytime where you are; come back tonight to be a light."} Press and hold one to send it warmth.</p></>
        ) : (
          <><p className="say">{night && me ? "You're the first one awake tonight." : "The sky is quiet right now."}</p><p className="more">{stars.length > (me ? 1 : 0) ? "The faint lights were here in the last day. Press and hold one: they'll see it when they're back." : night && me ? "Your light is on. There's nothing more to do: anyone else who's awake will see it, and we'll tell you if they send warmth." : night ? "Your light is off. Turn it on, and anyone else who's awake will see it." : "Come back after 10 at night, and you'll be a light in it."}</p></>
        )}
      </Label>
      <div className="sky" ref={el}>
        <svg aria-hidden>{threads.map(([a, b, t]) => { const p = at.get(a!)!, q = at.get(b)!; return <path key={a! + b} className={`warmth ${now - t < 90e3 ? "new" : ""}`} d={`M${p.x} ${p.y}Q${(p.x + q.x) / 2} ${(p.y + q.y) / 2 - 14} ${q.x} ${q.y}`} />; })}</svg>
        {stars.map((s) => (
          <button
            key={s.id} type="button" className={`light ${s.awake || s.me ? "" : "past"} ${s.id === sel ? "sel" : ""}`} style={{ left: s.x, top: s.y, ["--s" as string]: `${(s.awake ? 8 : 5) + Math.min(s.warm, 8)}px` }}
            aria-label={s.me ? "You: this light is yours" : `${s.city}, ${s.awake ? "awake now" : "here earlier"}. Press and hold to send warmth.`}
            {...holdable({ ...hold.grip, press: (x, y) => { if (hold.on) return; setSel(s.id); setJust(""); if (!s.me && !warmed(s.id)) hold.grip.press(left + s.x - scrollX, top + s.y - scrollY); }, move: undefined })}
          >
            {hold.on && s.id === sel && <Ring need={MIN_MS} ms={hold.ms} />}
            {s.me && <span className="tape">You</span>}
          </button>
        ))}
      </div>
      <div className="tray">
        {them && !hold.on ? <div className="row">{them.me && <Btn onClick={() => { setSel(""); app.dim(true); }}>Turn my light off</Btn>}<Btn quiet onClick={() => { setSel(""); setJust(""); }}>Back to the sky</Btn></div>
          : night && app.dark && !hold.on ? <div className="row"><Btn onClick={() => app.dim(false)}>Turn my light on</Btn></div>
          : night && awake > 0 && w > 0 && !hold.on ? <div className="row"><Share card={{ kind: "sky", ground: placeOf(today), line: `${many(awake, "person is", "people are")} awake with me right now.`, small: clockAt(-new Date().getTimezoneOffset(), Date.now()), lights: stars.map((s) => ({ x: s.x / w, y: 0.44 + (s.y / h) * 0.46, big: s.me })) }} text={`It's ${clockAt(-new Date().getTimezoneOffset(), Date.now())} and ${many(awake, "stranger is", "strangers are")} awake with me right now. #HangInTherePunch`} /></div> : null}
        <p className="strip note">Having a hard night? <a href="https://findahelpline.com" target="_blank" rel="noreferrer">Talk to someone, free</a></p>
      </div>
    </main>
  );
}
