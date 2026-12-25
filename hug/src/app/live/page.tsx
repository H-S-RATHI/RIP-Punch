"use client";
/* Two Strangers: hold hands live, for 5 seconds, with someone who is on Hold On right now.
   Nobody within a minute → stand in line, or hold a hand that was left here earlier (Echo Hold, the home page). */
import { useEffect, useState } from "react";
import { placeOf } from "../../components/fur";
import { Share } from "../../components/holds";
import { Together, useLine } from "../../components/together";
import { Btn, Header, Label, Pad, Someone, Tape } from "../../components/ui";
import { ago, get, inWhere, many, raw, secs, setRaw, where } from "../../lib/client";
import { WORDS } from "../../lib/rules";
import type { Place } from "../../lib/place";

type Hand = Place & { word: string; at: number };

export default function Live() {
  const [word, setWord] = useState(WORDS[0]);
  const [mine, setMine] = useState<Hand[]>([]);
  useEffect(() => { const w = raw("word"); if (w && WORDS.includes(w)) setWord(w); setMine(get("hands", [])); }, []);
  const line = useLine(false);
  const pick = (w: string) => { setWord(w); setRaw("word", w); };

  return (
    <Together kind="hand" say={{ word }} keep="hands" onDone={() => setMine(get("hands", []))}>
      {({ phase, lost, called, match, them, holding, theyHold, slow, ms, grip, again }) => (
        <main className="stage">
          <Header />
          <Label turn={phase === "paired" ? `p${holding}${holding && theyHold}` : `${phase}${lost}${!!called}${phase === "alone" && !!line.since}`}>
            {phase === "waiting" ? (
              <><p className="say">{lost ? "They had to go. Looking for someone else" : called ? `We've told ${many(called, "person", "people")} in line` : "Looking for someone who's here right now"}</p><p className="more">{called ? "They wanted to be told when someone comes. Give them a moment to get here." : "You'll hold hands for 5 seconds. Then you each see the other's town, and one word."}</p></>
            ) : phase === "done" && them ? (
              <><p className="say">You held hands with <Someone at={them} /></p><p className="more">Their word for you: <b>{them.word}</b></p></>
            ) : phase === "gone" ? (
              <><p className="say">The stranger had to go.</p><p className="more">It happens. Someone else may be here.</p></>
            ) : phase === "alone" ? (
              <><p className="say">{line.say}</p><p className="more">{line.more}</p></>
            ) : holding && theyHold ? (
              <><p className="time" aria-hidden>{secs(ms)}<small>seconds</small></p><p className="more">You're holding hands. Don't let go.</p></>
            ) : holding ? (
              <><p className="say">Keep holding.</p><p className="more">{slow ? "Their connection is slow. Give them a moment." : "Waiting for them to press."}</p></>
            ) : theyHold ? (
              <><p className="say">They're holding on. Take their hand.</p><p className="more">Press and hold, 5 seconds together.</p></>
            ) : (
              <><p className="say">A stranger is here.</p><p className="more">Press and hold, both of you, for 5 seconds.</p></>
            )}
          </Label>
          <Pad
            id="live" label="Press and hold hands for 5 seconds" grip={grip} disabled={phase !== "paired"} ms={phase === "done" ? 5000 : ms}
            prints={[
              // theirs on the left, as deep as they're pressing right now; yours on the right
              ...(phase === "paired" || phase === "done" ? [{ shape: "hand" as const, size: 0.47, dx: -0.225, dy: 0.02, turn: 0.1, flip: true, depth: theyHold || phase === "done" ? 1 : 0.42, still: theyHold }] : []),
              { shape: "hand", size: 0.47, dx: 0.225, dy: 0.02, turn: -0.1, depth: holding || phase === "done" ? 1 : phase === "waiting" ? 0.62 : 0.42, still: phase !== "waiting" },
            ]}
          />
          <div className="tray">
            {phase === "waiting" ? (
              <div className="strip words">
                <p>Your word for them</p>
                <div role="group" aria-label="Your word for the stranger">{WORDS.map((w) => <button key={w} type="button" aria-pressed={w === word} onClick={() => pick(w)}>{w}</button>)}</div>
              </div>
            ) : phase === "done" ? (
              <>{mine.length > 1 && <p className="strip note">{many(mine.length, "hand")} held so far. Before this: <Tape at={mine[1]} /> {ago(Date.now() - mine[1].at)}</p>}<div className="row">
                {them && <Share card={{ kind: "live", ground: placeOf(match), line: "I held hands with a stranger in", tape: where(them), small: `Their word for me: ${them.word}` }} text={`I held hands, live, with a stranger ${inWhere(them)}. Their word for me: ${them.word}. #HangInTherePunch`} />}
                <Btn quiet onClick={again}>Another hand</Btn></div></>
            ) : phase === "gone" ? (
              <div className="row"><Btn onClick={again}>Look again</Btn><Btn quiet href="/">Hold a hand they left</Btn></div>
            ) : phase === "alone" ? (
              <div className="row">{line.button}<Btn quiet onClick={again}>Look again</Btn><Btn quiet href="/">Hold a hand somebody left</Btn></div>
            ) : null}
          </div>
        </main>
      )}
    </Together>
  );
}
