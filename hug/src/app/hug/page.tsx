"use client";
/* The Unbroken Hug: one hug for the whole world. Everyone who holds it leaves a hand here; press in the middle for
   5 seconds to take it from the last stranger. If nobody does for 24 hours, it breaks. It moves to another place each time
   it's passed on, the same one for everybody. While it's in your arms the page says so, and lets you give it back. */
import { useEffect, useState } from "react";
import { useApp } from "../../components/app";
import { placeOf, usePlace } from "../../components/fur";
import { Saving, Share } from "../../components/holds";
import { Btn, Header, Label, Pad, Someone, Tape, useHold } from "../../components/ui";
import { ago, call, get, isMine, lasted, left, many, n, secs, set } from "../../lib/client";
import { LAND, MAP } from "../../data/land";
import { HUG_AGAIN_MS, HUG_LIFE_MS, MAX_MS, type Hug, type PastHug, type Stop } from "../../lib/rules";
import type { Place } from "../../lib/place";

type Data = { now: number; hug: Hug | null; tail: Stop[]; past: PastHug[] };
type Mine = { until: number; people: number; from: Place | null; fresh?: boolean };
/* it's somewhere else every time it's passed on */
const spotOf = (h: Hug | null, more = 0) => `hug ${h?.n ?? 0} ${(h?.holds ?? 0) + more}`;

export default function HugPage() {
  const app = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [held, setMine] = useState<Mine | null>(null); // you've held it here in the last 12 hours
  const [early, setEarly] = useState(0);
  const [with_, setWith] = useState(0); // it's in your arms, since this moment
  const [gave, setGave] = useState(""); // you gave it back (its mark): the shared answer still says it's with you, for a few seconds
  const [, tick] = useState(0); // the countdown moves

  const load = async () => { const d = await (await call("/api/hug"))?.json().catch(() => null) as Data | null; if (d?.tail) setData(d); };
  useEffect(() => { const h = data?.hug; if (h?.m && app.uid) isMine(h.last, h.m, app.uid).then((yes) => setWith(yes ? h.last : 0)); else setWith(0); }, [data, app.uid]);
  useEffect(() => {
    load();
    const m = get<Mine | null>("hugged", null);
    if (m && m.until > Date.now()) setMine({ ...m, fresh: false });
    const a = setInterval(() => { if (document.visibilityState === "visible") load(); }, 30000), b = setInterval(() => tick((x) => x + 1), 20000);
    return () => { clearInterval(a); clearInterval(b); };
  }, []);

  const hug = data?.hug ?? null, now = app.now(), stale = !!gave && hug?.m === gave;
  const lives = !!hug && now - hug.last < HUG_LIFE_MS, over = hug ? hug.last + HUG_LIFE_MS - now : 0;
  const mineNow = !!with_ && !stale && lives, before = data?.tail[1]; // whose arms it was in before yours
  const mine = held && held.until > Date.now() ? held : (mineNow && with_ + HUG_AGAIN_MS > now ? { until: with_ + HUG_AGAIN_MS, people: hug!.people, from: null } as Mine : null); // it came to you while you held hands live
  const keep = (m: Mine) => { setMine(m); set("hugged", m); };

  const hold = useHold({
    need: MAX_MS, ready: !!app.uid && !!data && !mine && !stale,
    start: () => { setEarly(0); app.clearSave(); },
    early: setEarly,
    done: async (ms) => {
      keep({ until: Date.now() + HUG_AGAIN_MS, people: lives ? hug!.people + 1 : 1, from: lives ? { city: hug!.city, country: hug!.country } : null, fresh: true });
      const a = await app.send("/api/hug", { ms });
      if (a.ok && !a.data.again) keep({ until: Date.now() + HUG_AGAIN_MS, people: Number(a.data.people), from: a.data.from as Place | null, fresh: true });
      else if (a.status === 409) keep({ until: Number(a.data.until), people: 0, from: null, fresh: false });
      setTimeout(load, 13000); // the shared answer is up to 12 seconds old
    },
  });
  const giveBack = async () => {
    setGave(hug!.m!); setMine(null); set("hugged", null); hold.reset();
    const a = await app.send("/api/hug", { back: true });
    if (!a.data.ok) setGave(""); // someone has just taken it
    setTimeout(load, a.data.ok ? 13000 : 0);
  };
  usePlace(data && spotOf(hug, mine?.fresh && !mineNow ? 1 : 0));

  // the last five who held it, all hands in: the newest deepest
  const hands = (lives && !stale) || mine?.fresh ? Math.min(5, Math.max(hug?.holds ?? 0, 1)) : 0;
  const prints = !hands ? [{ shape: "hand" as const, size: 0.7, dx: 0.015, turn: 0.08, depth: data ? 0.45 : 0 }] : Array.from({ length: hands }, (_, i) => { // nobody has it: a faint hand, where yours goes
    const a = (i * 144 + 38) * (Math.PI / 180); // far apart first, so even two or three look right
    return { shape: "hand" as const, size: 0.5, dx: Math.sin(a) * 0.39, dy: -Math.cos(a) * 0.39, turn: a + Math.PI, flip: i % 2 === 1, depth: 1 - i * 0.1, still: hold.on || !!mine?.fresh };
  });
  return (
    <>
      <main className="stage peek">
        <Header />
        <Label turn={hold.on ? "on" : stale ? "gave" : mine?.fresh ? "fresh" : early ? "early" : mineNow ? "with" : mine ? "mine" : !data ? "wait" : `${lives}`}>
          {hold.on ? (
            <><p className="time" aria-hidden>{secs(hold.ms)}<small>seconds</small></p><p className="more">The hug needs all 5. Don't let go.</p></>
          ) : stale ? (
            <><p className="say">{before ? "You gave the hug back." : "You let the hug go."}</p><p className="more">{before ? <>It's with <Someone at={{ city: before[0], country: before[1] }} /> again. <Saving /></> : <>Anyone can start a new one. <Saving /></>}</p></>
          ) : mine?.fresh ? (
            <><p className="say">The hug is with you now.</p><p className="more">{mine.from ? <>It came from <Someone at={mine.from} />. You're person {n(mine.people)} to hold it. </> : "You started a new one. "}<Saving /></p></>
          ) : early ? (
            <><p className="say">You let go at {secs(early)}.</p><p className="more">The hug needs all 5 seconds. Nothing is lost: take it again.</p></>
          ) : mineNow ? (
            <><p className="say">{hug!.back ? "The hug came back to you." : "The hug is still in your arms."}</p><p className="more">{mine ? `${hug!.back ? "The one who took it changed their mind." : `You've had it for ${lasted(now - with_)}.`} No need to hold again: it waits for the next stranger to take it.` : "Nobody has come for 12 hours. Press and hold for 5 seconds to keep it alive."}</p></>
          ) : mine ? (
            <><p className="say">The hug has moved on.</p><p className="more">{lives && hug!.last > mine.until - HUG_AGAIN_MS + 2000 ? <><Someone big at={hug!} /> took it {ago(now - hug!.last)}. </> : ""}You can hold it again in {left(mine.until - Date.now())}.</p></>
          ) : !data ? (
            <p className="say">Finding the hug</p>
          ) : lives ? (
            <><p className="say">This hug has passed through {many(hug!.people, "person", "people")}{hug!.lands > 1 && ` in ${many(hug!.lands, "country", "countries")}`}.</p><p className="more">It's with <Someone at={hug!} /> now. Press and hold for 5 seconds to take it.</p></>
          ) : (
            <><p className="say">{hug ? "The hug broke." : "There is no hug yet."}</p><p className="more">{hug ? `Nobody held it for 24 hours. It passed through ${many(hug.people, "person", "people")}. ` : ""}Press and hold for 5 seconds to start {hug ? "a new" : "the first"} one.</p></>
          )}
        </Label>
        <Pad id="hug" label="Press and hold for 5 seconds to take the hug" grip={hold.grip} disabled={!!mine || !data || stale} ms={mine?.fresh || (mineNow && mine) ? MAX_MS : hold.ms} prints={prints} />
        <div className="tray">
          {(mine || mineNow) && !hold.on && <div className="row">
            {hug && mineNow && <Share path="/hug" children="Ask someone to take it" card={{ kind: "hug", ground: placeOf(spotOf(hug)), line: "The world's one hug is in my arms.", small: "Take it from me, before it breaks." }} text={`One hug, passed from stranger to stranger around the world, is in my arms right now. If nobody takes it from me in ${left(over)}, it breaks. #HangInTherePunch`} />}
            {mineNow && <Btn quiet onClick={giveBack}>{before ? "Give it back" : "Let it go"}</Btn>}
            {hug && mine && !mineNow && <Share card={{ kind: "hug", ground: placeOf(spotOf(hug)), line: "I kept the hug alive.", small: `It has passed through ${many(Math.max(hug.people, mine.people), "person", "people")}${hug.lands > 1 ? ` in ${many(hug.lands, "country", "countries")}` : ""}.` }} text={`One hug, passed from stranger to stranger. I'm one of the ${many(Math.max(hug.people, mine.people), "person", "people")} who kept it alive. If nobody holds it for 24 hours, it breaks. #HangInTherePunch`} />}
            {!mineNow && <Btn quiet href="/live">Pass it on, live</Btn>}</div>}
          {lives && !stale && !hold.on && <p className="strip">{over < 6 * 3600e3 ? "It's about to break: " : "It breaks in "}{left(over)}{over < 6 * 3600e3 ? " left" : ""} unless someone holds it</p>}
        </div>
      </main>
      <section className="sheet" aria-label="Where the hug has been">
        <h2>{lives ? "Where this hug has been" : hug ? "Where the last hug went" : "One hug, passed from stranger to stranger"}</h2>
        <WorldMap tail={data?.tail ?? []} />
        {!!data?.tail.length && <ul className="tapes">{data.tail.slice(0, 6).map((s, i) => <li key={`${s[4]}${i}`}><Tape at={{ city: s[0], country: s[1] }} /><span className="note">{ago(now - s[4])}</span></li>)}</ul>}
        <p>Anyone can take it with a 5-second hold, once every 12 hours. If nobody holds it for 24 hours it breaks for everyone, and the next person starts a new one.</p>
        {!!data?.past.length && (
          <>
            <h3>Hugs that broke</h3>
            <ul className="past">{data.past.map((p) => <li key={p.n}><b>{many(p.people, "person", "people")}</b>, {many(p.lands, "country", "countries")}, held for {many(Math.max(1, Math.round((p.end - p.start) / 86400e3)), "day")}</li>)}</ul>
          </>
        )}
      </section>
    </>
  );
}

/* the world in felt, and one red thread through every town that held the hug, oldest to newest */
function WorldMap({ tail }: { tail: Stop[] }) {
  const at = tail.filter((s) => s[2] !== null && s[3] !== null).map((s) => [((s[3]! + 180) / 360) * MAP.w, ((MAP.top - Math.max(MAP.bottom, Math.min(MAP.top, s[2]!))) / (MAP.top - MAP.bottom)) * MAP.h] as const).reverse();
  const d = at.map(([x, y], i) => {
    if (!i) return `M${x} ${y}`;
    const [a, b] = at[i - 1], bend = Math.hypot(x - a, y - b) * 0.16;
    return `Q${(a + x) / 2} ${(b + y) / 2 - bend} ${x} ${y}`;
  }).join("");
  const last = at.at(-1);
  return (
    <svg className="map" viewBox={`20 6 ${MAP.w - 20} ${MAP.h - 20}`} role="img" aria-label={tail.length ? `The hug's way through ${tail.length} holds, most recently ${tail[0][0]}` : "A map of the world"}>
      <path className="land" d={LAND} />
      <path className="way" d={d} />
      {at.map(([x, y], i) => <path key={i} className="town" d={`M${x - 5} ${y - 5}l10 10M${x + 5} ${y - 5}l-10 10`} />)}
      {last && <circle className="knot" cx={last[0]} cy={last[1]} r="11" />}
    </svg>
  );
}
