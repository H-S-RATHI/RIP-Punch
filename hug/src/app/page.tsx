"use client";
/* Echo Hold, the home page: a stranger pressed their hand into the ground a while ago. Press it and hold just as long.
   Then yours stays, for someone else. While yours is waiting and nobody else's is here, there's nothing to do again:
   the page shows your own hand, and lets you send it to someone or take it back. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../components/app";
import { elsewhere, inPlace, placeOf, usePlace } from "../components/fur";
import { Btn, Header, Label, Pad, Someone, Tape, useHold } from "../components/ui";
import { find, matched, Saving, SendOwn, Share, Tell } from "../components/holds";
import { ago, inWhere, many, secs, set, where } from "../lib/client";
import { MAX_MS, MIN_MS, type Echo, type News } from "../lib/rules";

const DID = { hold: "held on with you", beat: "felt your heartbeat", live: "held your hand", warm: "sent warmth to your light", hug: "took the hug from you" };
const did = (h: News) => (h.k === "hug" && h.back ? "gave the hug back to you" : DID[h.k ?? "hold"]);

export default function Home() {
  const app = useApp();
  const { uid } = app;
  const [echo, setEcho] = useState<Echo | null | undefined>(); // undefined = still looking
  const [done, setDone] = useState<{ ms: number; echo: Echo | null; id: string; had?: News } | null>(null);
  const [early, setEarly] = useState(0);
  const [back, setBack] = useState(false); // you just took your hand back
  const [slow, setSlow] = useState(false);
  const next = useRef(""); // the id of the hold you're making, which is also the place your hand will wait in

  const look = async () => { const e = await find(uid, "pool"); if (!hold.grip.held()) { setEcho((was) => (e === undefined ? was : e ?? was ?? null)); setSlow(e === undefined); } };
  useEffect(() => { if (uid) look(); }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps
  // nobody's hand is here (or the connection is frozen): look again now and then, so a stranger's hand appears by itself
  useEffect(() => {
    if (echo || done) return;
    const t = setInterval(() => { if (document.visibilityState === "visible" && !hold.grip.held()) look(); }, echo === null ? 15000 : 9000);
    return () => clearInterval(t);
  }, [echo, done]); // eslint-disable-line react-hooks/exhaustive-deps

  const own = app.own("hold"), rest = !echo && !!own; // rest: your own hand is waiting, and nobody else's is here
  const hold = useHold({
    need: echo?.ms ?? MIN_MS,
    ready: !!uid && !done && (!!echo || (echo === null && !rest && !!app.diary)),
    start: () => { next.current = elsewhere(); setEarly(0); setBack(false); app.clearNews(); app.clearSave(); },
    early: setEarly,
    done: (ms) => {
      const id = next.current;
      setDone({ ms, echo: echo ?? null, id, had: own });
      if (echo) set("matched", [echo.id, ...matched()].slice(0, 80));
      app.send("/api/hold", { ms, echoId: echo?.id }, id);
    },
  });
  const again = () => { setDone(null); setEcho(undefined); setEarly(0); hold.reset(); app.clearSave(); look(); };
  const takeBack = (id: string) => { setDone(null); setEcho(null); setEarly(0); hold.reset(); setBack(true); app.takeBack(id); document.querySelector<HTMLElement>(".press")?.focus({ preventScroll: true }); };

  const mine = done && !done.echo ? { id: done.id, ms: done.ms, at: 0 } : rest && !hold.on && !early ? own : undefined;
  usePlace(done?.id ?? echo?.id ?? own?.id);

  const news = !hold.on && !done && !early && !back ? app.news : [];
  const turn = hold.on ? "on" : done ? "done" : early ? "early" : news.length ? "news" : echo ? echo.id : rest ? "rest" : `${echo}${back}${slow}`;
  return (
    <main className="stage">
      <Header />
      <Label turn={turn}>
        {hold.on ? (
          <>
            <p className="time" aria-hidden>{secs(hold.ms)}<small>seconds</small></p>
            <p className="more">{!echo ? "Your hand will wait here for a stranger." : hold.met ? "You're holding on together. Let go when you like." : `Hold until ${secs(echo.ms)}. Don't let go.`}</p>
          </>
        ) : done ? (
          <>
            <p className="say">{done.echo ? <>You held on with <Someone at={done.echo} /></> : "Your hand is waiting here."}</p>
            <p className="more">{!done.echo ? `You left it ${inPlace(done.id)}. The next stranger will hold on with it.` : done.had ? `${secs(done.ms)} seconds, together. Your own hand is still waiting ${inPlace(done.had.id!)}.` : `${secs(done.ms)} seconds, together. Now yours waits ${inPlace(done.id)}, for someone else.`} <Saving /></p>
          </>
        ) : early ? (
          <>
            <p className="say">You let go at {secs(early)}.</p>
            <p className="more">{echo ? `They held on for ${secs(echo.ms)} seconds. Start again from the beginning.` : "Hold on for at least 1 second."}</p>
          </>
        ) : news.length ? (
          <NewsList news={news} next={echo ? "Now hold on with someone else." : rest ? `Your next hand is already waiting ${inPlace(own!.id!)}.` : "Press and hold to leave a new hand for someone."} />
        ) : echo ? (
          <>
            <p className="say"><Someone big at={echo} /> left their hand {inPlace(echo.id)}.</p>
            <p className="more">They held on for {secs(echo.ms)} seconds. Press it and hold just as long.</p>
          </>
        ) : rest ? (
          <>
            <p className="say">Your hand is still waiting here.</p>
            <p className="more">You left it {ago(app.now() - own!.at)}, {inPlace(own!.id!)}. No need to hold again: the next stranger will find it.</p>
          </>
        ) : echo === null && app.diary ? (
          <>
            <p className="say">{back ? "You took your hand back." : "No one else is here right now."}</p>
            <p className="more">Press and hold for up to 5 seconds, and your hand stays here for the next stranger.</p>
          </>
        ) : (
          <><p className="say">Looking for a stranger's hand</p>{slow && <p className="more">The connection is slow. Still trying.</p>}</>
        )}
      </Label>
      <Pad
        id="echo" label={echo ? `Press and hold for ${secs(echo.ms)} seconds` : "Press and hold"} grip={hold.grip} disabled={!!done || rest || echo === undefined}
        need={echo?.ms ?? (mine ? 0 : MAX_MS)} ms={mine ? mine.ms : hold.ms}
        prints={done ? [{ shape: "hand", size: 0.7, dx: 0.015, turn: 0.08, depth: 1, still: true }] : echo || rest ? [{ shape: "hand", size: 0.7, dx: 0.015, turn: 0.08, depth: 1, still: hold.on }] : echo === null ? [{ shape: "hand", size: 0.7, dx: 0.015, turn: 0.08, depth: 0.45 }] : []}
      />
      <div className="tray">
        {mine ? <>{app.near.hand ? <Btn href="/live">Someone is here right now. Hold hands</Btn> : <Tell />}<div className="row"><SendOwn id={mine.id!} ms={mine.ms!} /><Btn quiet onClick={() => takeBack(mine.id!)}>Take it back</Btn></div></>
          : done ? <><Tell /><div className="row">
            <Share card={{ kind: "hold", ground: placeOf(done.echo!.id), line: "I held on with a stranger in", tape: where(done.echo!), small: `${secs(done.ms)} seconds, together.`, ms: done.ms }} text={`I held on for ${secs(done.ms)} seconds with a stranger ${inWhere(done.echo!)}. #HangInTherePunch`} />
            <Btn quiet onClick={again}>Another hand</Btn></div></>
          : app.near.hand && !hold.on ? <Btn href="/live">Someone is here right now. Hold hands</Btn>
          : <><Strip />{!hold.on && <a className="strip note" href="https://rip-punch.vercel.app/">In memory of Punch</a>}</>}
      </div>
    </main>
  );
}

function NewsList({ news, next }: { news: News[]; next: string }) {
  const app = useApp();
  useEffect(app.sawNews, [news]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <p className="say">{news.length === 1 ? `Someone ${did(news[0])}.` : `${news.length} strangers were here for you.`}</p>
      <ul className="tapes">{news.slice(0, 3).map((h) => <li key={`${h.at}${h.k}`}><Tape at={h} /><span className="note">{news.length > 1 && `${did(h)}, `}{ago(app.now() - h.at)}</span></li>)}</ul>
      <p className="more">{next}</p>
    </>
  );
}

/* one quiet line: who strangers see, and how many holds there have been */
function Strip() {
  const { geo, you, town, world } = useApp();
  return (
    <p className="strip">
      {you ? <>Strangers will see <Tape at={you} />{!town && geo ? " (a guess; allow location for your real town)" : ""}</> : world?.total ? `${many(world.total, "hold")} so far, all over the world` : "Hold on with someone you'll never meet"}
    </p>
  );
}
