"use client";
/* Heartbeat Handshake. First your own pulse: a fingertip on the back camera, or tapping along with it. Then a stranger who
   is here right now: hold on together for 5 seconds and feel each other's heart. Nobody here → a heartbeat somebody left. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../components/app";
import { useHeart, wakeSound } from "../../components/beat";
import { find, matched, Saving, Share, Tell } from "../../components/holds";
import { Together } from "../../components/together";
import { Btn, Header, holdable, Label, Ring, Someone, useHold, type Grip } from "../../components/ui";
import { buzz, get, inWhere, secs, set, where } from "../../lib/client";
import { covered, measure, tapped, type Sample } from "../../lib/pulse";
import { MAX_MS, type Echo } from "../../lib/rules";
import { HEART } from "../../lib/shapes";
import type { Place } from "../../lib/place";

type Step = "ask" | "camera" | "tap" | "live" | "left";

export default function Heart() {
  const [step, setStep] = useState<Step>("ask");
  const [bpm, setBpm] = useState(0);
  const [why, setWhy] = useState("");
  const [desk, setDesk] = useState(false); // a computer: no camera to rest a finger on
  useEffect(() => setDesk(!matchMedia("(pointer: coarse)").matches), []);
  // measured in the last 10 minutes: no need to do it again
  useEffect(() => { const h = get<{ bpm: number; at: number } | null>("heart", null); if (h && Date.now() - h.at < 600e3) { setBpm(h.bpm); setStep("live"); } }, []);
  const got = (b: number) => { set("heart", { bpm: b, at: Date.now() }); setBpm(b); setStep("live"); buzz([80, 60, 80]); };
  const again = () => { set("heart", null); setBpm(0); setWhy(""); setStep("ask"); };

  if (step === "camera") return <Camera got={got} give={(w) => { setWhy(w); setStep("tap"); }} />;
  if (step === "tap") return <Tapping got={got} why={why} camera={desk ? undefined : () => setStep("camera")} />;
  if (step === "live") return <Live bpm={bpm} left={() => setStep("left")} again={again} />;
  if (step === "left") return <Left bpm={bpm} live={() => setStep("live")} />;
  const by = (s: Step) => () => { wakeSound(); setStep(s); };
  return (
    <main className="stage">
      <Header />
      <Label turn="ask"><p className="say">Share a heartbeat with a stranger.</p><p className="more">{desk ? "First, yours. Find your pulse and tap along with it, ten times." : "First, yours. Rest a fingertip over the back camera and its light for about 10 seconds. The picture never leaves your phone."}</p></Label>
      <Heartpad bpm={0} />
      <div className="tray"><div className="row">{desk ? <Btn onClick={by("tap")}>Tap along</Btn> : <><Btn onClick={by("camera")}>Use the camera</Btn><Btn quiet onClick={by("tap")}>Tap along instead</Btn></>}</div></div>
    </main>
  );
}

function Heartpad({ bpm, feel = false, ms = 0, grip, label = "", disabled, tap }: { bpm: number; feel?: boolean; ms?: number; grip?: Grip; label?: string; disabled?: boolean; tap?: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  useHeart(el, bpm, feel);
  return (
    <div className="pad" ref={el}>
      <Ring need={MAX_MS} ms={ms} />
      <svg className="flat heart" viewBox="-100 -100 200 200" style={bpm ? { ["--beat" as string]: `${60 / bpm}s` } : undefined} aria-hidden><path d={HEART} fill="currentColor" transform="translate(0 4) scale(1.08)" /></svg>
      {grip && <button type="button" className="press" aria-label={label} aria-disabled={disabled || undefined} {...holdable(grip)} />}
      {tap && <button type="button" className="press" aria-label="Tap each time your heart beats" onPointerDown={tap} onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); tap(); } }} />}
    </div>
  );
}

/* --- your own pulse --- */
function Camera({ got, give }: { got: (bpm: number) => void; give: (why: string) => void }) {
  const [seen, setSeen] = useState<{ on: boolean; done: number; bpm: number; wave: number[] }>({ on: false, done: 0, bpm: 0, wave: [] });
  const cb = useRef({ got, give }); cb.current = { got, give };
  useEffect(() => {
    let on = true, stream: MediaStream | null = null, timer: ReturnType<typeof setInterval>, frame = 0;
    const stop = () => { on = false; clearInterval(timer); cancelAnimationFrame(frame); stream?.getTracks().forEach((t) => t.stop()); };
    const out = (why: string) => { if (on) { stop(); cb.current.give(why); } };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return out("This browser doesn't let websites use the camera. This works just as well.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } } });
      } catch { return out("The camera isn't available. This works just as well."); }
      if (!on) return stop();
      const video = document.createElement("video");
      Object.assign(video, { muted: true, playsInline: true, srcObject: stream });
      await video.play().catch(() => {});
      // the phone's own lamp shines through the fingertip; not every phone lets websites turn it on, and it works without
      const lamp = () => stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] }).catch(() => {});
      lamp(); setTimeout(lamp, 700);
      const c = document.createElement("canvas"); c.width = c.height = 24;
      const x = c.getContext("2d", { willReadFrequently: true })!;
      let samples: Sample[] = [], since = 0, last = 0, steady = 0; const t0 = performance.now();
      const look = () => {
        if (!on) return;
        frame = requestAnimationFrame(look);
        const t = performance.now();
        if (video.readyState < 2 || t - last < 28) return; // about 30 looks a second
        last = t;
        x.drawImage(video, 0, 0, 24, 24);
        const d = x.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        const s = { t, r: r / 576, g: g / 576, b: b / 576 };
        if (!covered(s)) { samples = []; since = 0; return; }
        since ||= s.t;
        if (s.t - since > 900) samples.push(s); // the camera needs a moment to get used to the finger
        while (samples[0]?.t < t - 10000) samples.shift(); // the last 10 seconds
      };
      look();
      timer = setInterval(() => {
        const m = samples.length > 30 ? measure(samples) : null, sure = !!m && m.sure > 0.6;
        steady = sure ? steady + 1 : Math.max(0, steady - 1);
        const long = samples.length ? samples[samples.length - 1].t - samples[0].t : 0;
        setSeen({ on: since > 0, done: Math.min(1, (long / 9000) * 0.6 + (steady / 8) * 0.4), bpm: sure ? m!.bpm : 0, wave: m ? m.wave.slice(-150) : [] });
        if (sure && long > 7000 && steady >= 8) { stop(); cb.current.got(m!.bpm); }
        else if (performance.now() - t0 > (since ? 45000 : 30000)) out("Your pulse was hard to see. This works just as well.");
      }, 400);
    })();
    return stop;
  }, []);
  return (
    <main className="stage">
      <Header />
      <Label turn={`cam${seen.on}`}>
        {seen.on
          ? <><p className="say">{seen.bpm ? "There it is. Hold still." : "Hold still."}</p><Wave v={seen.wave} /></>
          : <><p className="say">Cover the back camera with a fingertip.</p><p className="more">Cover its light too, and press only lightly.</p></>}
      </Label>
      <Heartpad bpm={seen.bpm} feel={!!seen.bpm} ms={seen.done * MAX_MS} />
      <div className="tray"><div className="row"><Btn quiet onClick={() => give("")}>Tap along instead</Btn></div></div>
    </main>
  );
}
/* your pulse, sewn across the label as it comes in */
function Wave({ v }: { v: number[] }) {
  const top = Math.max(...v.map(Math.abs), 0.001);
  return <svg className="wave" viewBox="0 0 300 54" preserveAspectRatio="none" aria-hidden><path d={v.length ? v.map((y, i) => `${i ? "L" : "M"}${(i * 2).toFixed(0)} ${(27 + (y / top) * 22).toFixed(1)}`).join("") : "M0 27H300"} /></svg>;
}

function Tapping({ got, why, camera }: { got: (bpm: number) => void; why: string; camera?: () => void }) {
  const taps = useRef<number[]>([]);
  const [count, setCount] = useState(0);
  const NEED = 10;
  const tap = () => {
    const now = performance.now(), t = taps.current;
    if (t.length && now - t[t.length - 1] > 2500) t.length = 0; // lost it: start again
    t.push(now); buzz(18); setCount(t.length);
    const bpm = t.length >= NEED ? tapped(t) : null;
    if (bpm) got(bpm); else if (t.length > 24) { t.length = 0; setCount(0); }
  };
  return (
    <main className="stage">
      <Header />
      <Label turn={count ? "count" : "tap"}>
        {count ? <><p className="time" aria-hidden>{Math.max(0, NEED - count)}<small>more</small></p><p className="more">One tap for every beat.</p></> : <><p className="say">Find your pulse, and tap along.</p><p className="more">Two fingers on the side of your neck, under the jaw. Tap the heart each time it beats.</p></>}
      </Label>
      <Heartpad bpm={0} ms={(Math.min(count, NEED) / NEED) * MAX_MS} tap={tap} />
      <div className="tray">{why ? <p className="strip">{why}</p> : camera && <div className="row"><Btn quiet onClick={camera}>Use the camera</Btn></div>}</div>
    </main>
  );
}

const Felt = ({ at, bpm }: { at: Place; bpm?: number }) => <Share card={{ kind: "heart", line: "I felt a heartbeat in", tape: where(at), small: `${bpm} beats a minute.` }} text={`I felt a stranger's heartbeat ${inWhere(at)}. #HangInTherePunch`} />;

/* --- somebody else's --- */
function Live({ bpm, left, again }: { bpm: number; left: () => void; again: () => void }) {
  return (
    <Together kind="heart" say={{ bpm }} keep="hearts">
      {({ phase, lost, them, bpm: theirs, holding, theyHold, slow, ms, grip, again: next }) => {
        const both = holding && theyHold, beat = phase === "paired" ? theirs : phase === "done" ? them?.bpm ?? 0 : bpm;
        return (
          <main className="stage">
            <Header />
            <Label turn={phase === "paired" ? `p${holding}${both}` : `${phase}${lost}`}>
              {phase === "waiting" ? (
                <><p className="say">This is your heart, at {bpm} beats a minute.</p><p className="more">{lost ? "They had to go. Looking for someone else who wants to feel it." : "Looking for someone who's here right now and wants to feel it."}</p></>
              ) : phase === "done" && them ? (
                <><p className="say">You felt the heartbeat of <Someone at={them} /></p><p className="more">{them.bpm} beats a minute. They felt yours: {bpm}.</p></>
              ) : phase === "gone" ? (
                <><p className="say">The stranger had to go.</p><p className="more">Someone else may be here, and others left their heartbeat for you.</p></>
              ) : phase === "alone" ? (
                <><p className="say">No one came this time.</p><p className="more">But strangers have left their heartbeats here, and you can leave yours.</p></>
              ) : both ? (
                <><p className="time" aria-hidden>{secs(ms)}<small>seconds</small></p><p className="more">That's their heart you're feeling. Don't let go.</p></>
              ) : holding ? (
                <><p className="say">Keep holding.</p><p className="more">{slow ? "Their connection is slow. Give them a moment." : "Waiting for them to press."}</p></>
              ) : (
                <><p className="say">{theyHold ? "They're holding on. Join them." : "A stranger's heart is here."}</p><p className="more">Press and hold, both of you, for 5 seconds.</p></>
              )}
            </Label>
            <Heartpad bpm={beat} feel={both} ms={phase === "done" ? MAX_MS : ms} grip={{ ...grip, press: (x, y) => { wakeSound(); grip.press(x, y); } }} label="Press and hold to share your heartbeat for 5 seconds" disabled={phase !== "paired"} />
            <div className="tray">
              {phase === "waiting" ? <div className="row"><Btn onClick={left}>Feel one somebody left</Btn><Btn quiet onClick={again}>Measure again</Btn></div>
                : phase === "done" && them ? <div className="row"><Felt at={them} bpm={them.bpm} /><Btn quiet onClick={next}>Another heart</Btn></div>
                : phase === "gone" || phase === "alone" ? <div className="row"><Btn onClick={left}>Feel one somebody left</Btn><Btn quiet onClick={next}>Look again</Btn></div>
                : null}
            </div>
          </main>
        );
      }}
    </Together>
  );
}

/* a heartbeat somebody left here earlier; yours stays for the next one */
function Left({ bpm, live }: { bpm: number; live: () => void }) {
  const app = useApp();
  const [echo, setEcho] = useState<Echo | null | undefined>();
  const [done, setDone] = useState(false);
  const [early, setEarly] = useState(0);
  const look = () => find(app.uid, "beats").then((e) => setEcho(e ?? null));
  useEffect(() => { if (app.uid) look(); }, [app.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const hold = useHold({
    need: MAX_MS, ready: echo !== undefined && !done,
    start: () => { setEarly(0); wakeSound(); app.clearSave(); },
    early: setEarly,
    done: (ms) => { setDone(true); if (echo) set("matched", [echo.id, ...matched()].slice(0, 80)); app.send("/api/hold", { ms, bpm, echoId: echo?.id }); },
  });
  const next = () => { setDone(false); setEcho(undefined); hold.reset(); app.clearSave(); look(); };
  return (
    <main className="stage">
      <Header />
      <Label turn={hold.on ? "on" : done ? "done" : early ? "early" : echo?.id ?? String(echo)}>
        {hold.on ? <><p className="time" aria-hidden>{secs(hold.ms)}<small>seconds</small></p><p className="more">{echo ? "That's their heart. Don't let go." : "Leaving your heartbeat here."}</p></>
          : done ? <><p className="say">{echo ? <>You felt the heartbeat of <Someone at={echo} /></> : "Your heartbeat is waiting here."}</p><p className="more">{echo ? "Yours is here now, for the next stranger." : "The next stranger will feel it."} <Saving /></p></>
          : early ? <><p className="say">You let go at {secs(early)}.</p><p className="more">A heartbeat needs all 5 seconds. Start again from the beginning.</p></>
          : echo ? <><p className="say"><Someone big at={echo} /> left their heartbeat.</p><p className="more">{echo.bpm} beats a minute. Press and hold to feel it for 5 seconds.</p></>
          : echo === null ? <><p className="say">No heartbeats are waiting right now.</p><p className="more">Press and hold for 5 seconds to leave yours for the next stranger.</p></>
          : <p className="say">Listening for a heart</p>}
      </Label>
      <Heartpad bpm={echo?.bpm ?? bpm} feel={hold.on} ms={hold.ms} grip={hold.grip} disabled={done} label="Press and hold for 5 seconds to feel their heartbeat" />
      <div className="tray">
        {done ? <><Tell /><div className="row">{echo ? <Felt at={echo} bpm={echo.bpm} /> : <Btn onClick={live}>Find someone live</Btn>}<Btn quiet onClick={next}>Another heart</Btn></div></> : !hold.on && <div className="row"><Btn quiet onClick={live}>Find someone live</Btn></div>}
      </div>
    </main>
  );
}
