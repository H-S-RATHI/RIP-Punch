"use client";
/* Echo Hold, the home page: a stranger pressed their hand into the fur a while ago. Press it and hold just as long. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../components/app";
import { Btn, Header, Label, Pad, Someone, Tape, useHold } from "../components/ui";
import { find, matched, Saving, Share, Tell } from "../components/holds";
import { ago, inWhere, many, secs, set, where } from "../lib/client";
import { MAX_MS, MIN_MS, type Echo, type News } from "../lib/rules";

const did = { hold: "held on with you", beat: "felt your heartbeat", warm: "sent warmth to your light", hug: "took the hug from you" };

export default function Home() {
  const app = useApp();
  const { uid } = app;
  const [echo, setEcho] = useState<Echo | null | undefined>(); // undefined = still looking
  const [done, setDone] = useState<{ ms: number; echo: Echo | null } | null>(null);
  const [early, setEarly] = useState(0);
  const busy = useRef(false);

  const look = async () => { const e = await find(uid, "pool"); if (!busy.current) setEcho((was) => e ?? was ?? null); };
  useEffect(() => { if (uid) look(); }, [uid]);
  // nobody was waiting: look again now and then, so a stranger's hand appears by itself
  useEffect(() => {
    if (echo !== null || done) return;
    const t = setInterval(() => { if (document.visibilityState === "visible" && !busy.current) look(); }, 15000);
    return () => clearInterval(t);
  }, [echo, done]);

  const hold = useHold({
    need: echo?.ms ?? MIN_MS,
    ready: !!uid && echo !== undefined && !done,
    start: () => { busy.current = true; setEarly(0); app.clearNews(); app.clearSave(); },
    early: (ms) => { busy.current = false; setEarly(ms); },
    done: (ms) => {
      busy.current = false;
      setDone({ ms, echo: echo ?? null });
      if (echo) set("matched", [echo.id, ...matched()].slice(0, 80));
      app.send("/api/hold", { ms, echoId: echo?.id });
    },
  });
  const again = () => { setDone(null); setEcho(undefined); setEarly(0); hold.reset(); app.clearSave(); look(); };

  const news = !hold.on && !done && !early ? app.news : [];
  const turn = hold.on ? "on" : done ? "done" : early ? "early" : news.length ? "news" : echo ? echo.id : String(echo);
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
            <p className="more">{done.echo ? `${secs(done.ms)} seconds, together.` : "The next stranger will hold on with it."} <Saving /></p>
          </>
        ) : early ? (
          <>
            <p className="say">You let go at {secs(early)}.</p>
            <p className="more">{echo ? `They held on for ${secs(echo.ms)} seconds. Start again from the beginning.` : "Hold on for at least 1 second."}</p>
          </>
        ) : news.length ? (
          <NewsList news={news} />
        ) : echo ? (
          <>
            <p className="say"><Someone big at={echo} /> held on for {secs(echo.ms)} seconds.</p>
            <p className="more">Press their hand and hold just as long.</p>
          </>
        ) : echo === null ? (
          <>
            <p className="say">No one else is waiting right now.</p>
            <p className="more">Press and hold for up to 5 seconds. Your hand stays here for the next stranger.</p>
          </>
        ) : (
          <p className="say">Looking for a stranger's hand</p>
        )}
      </Label>
      <Pad
        id="echo" label={echo ? `Press and hold for ${secs(echo.ms)} seconds` : "Press and hold"} grip={hold.grip} disabled={!!done || echo === undefined}
        need={echo?.ms ?? MAX_MS} ms={hold.ms}
        prints={done ? [{ shape: "hand", size: 0.7, dx: 0.015, turn: 0.08, depth: done.echo ? 0.55 : 1, still: true }] : echo ? [{ shape: "hand", size: 0.7, dx: 0.015, turn: 0.08, depth: 1, still: hold.on }] : echo === null ? [{ shape: "hand", size: 0.7, dx: 0.015, turn: 0.08, depth: 0.45 }] : []}
      />
      <div className="tray">
        {done ? <><Tell /><div className="row">
          {done.echo && <Share card={{ kind: "hold", line: "I held on with a stranger in", tape: where(done.echo), small: `${secs(done.ms)} seconds, together.`, ms: done.ms }} text={`I held on for ${secs(done.ms)} seconds with a stranger ${inWhere(done.echo)}. #HangInTherePunch`} />}
          <Btn quiet={!!done.echo} onClick={again}>{done.echo ? "Another hand" : "Hold again"}</Btn></div></>
          : app.near.hand && !hold.on ? <Btn href="/live">Someone is here right now. Hold hands</Btn>
          : <><Strip />{!hold.on && <a className="strip note" href="https://rip-punch.vercel.app/">In memory of Punch</a>}</>}
      </div>
    </main>
  );
}

function NewsList({ news }: { news: News[] }) {
  const app = useApp();
  useEffect(app.sawNews, [news]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <p className="say">{news.length === 1 ? `Someone ${did[news[0].k ?? "hold"]}.` : `${news.length} strangers were here for you.`}</p>
      <ul className="tapes">{news.slice(0, 3).map((h) => <li key={h.at}><Tape at={h} /><span className="note">{news.length > 1 && `${did[h.k ?? "hold"]}, `}{ago(app.now() - h.at)}</span></li>)}</ul>
      <p className="more">Now hold on with someone else.</p>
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
