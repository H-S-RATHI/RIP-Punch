"use client";
/* Yours: what of yours is waiting for a stranger right now, in all five ways (and how to take each of them back), and
   everything that has happened: who held on with you, and whom you held on with. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useApp } from "../../components/app";
import { inPlace } from "../../components/fur";
import { SendOwn } from "../../components/holds";
import { Btn, Header, Icon, Label, Someone } from "../../components/ui";
import { ago, call, isMine, lasted, left, many, secs, set } from "../../lib/client";
import { HUG_LIFE_MS, inLine, waiting, type Hug, type News } from "../../lib/rules";
import type { Yours as Left } from "../api/yours/route";

export default function Yours() {
  const app = useApp(), { uid, diary } = app;
  const [holds, setHolds] = useState<Left[] | null>(null); // straight from the pools: also what you left before there was a diary
  const [hug, setHug] = useState<Hug | null>(null); // it's in your arms
  const [gone, setGone] = useState<string[]>([]); // taken back just now
  useEffect(app.sawNews, [app.news]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!uid) return;
    call("/api/yours", { uid }).then((r) => r?.json()).then((d) => { if (d?.holds) setHolds(d.holds); }).catch(() => {});
    call("/api/hug").then((r) => r?.json()).then(async (d) => { const h = d?.hug as Hug | null; setHug(h?.m && Date.now() - h.last < HUG_LIFE_MS && (await isMine(h.last, h.m, uid)) ? h : null); }).catch(() => {});
  }, [uid]);

  const now = app.now();
  const top = useRef<HTMLHeadingElement>(null); // the button you pressed is gone afterwards: the keyboard carries on from here
  const back = (...ids: string[]) => { setGone((g) => [...g, ...ids]); app.takeBack(...ids); top.current?.focus({ preventScroll: true }); };
  const found = new Set((diary ?? []).map((x) => (x.me ? "" : x.id))); // a stranger has come for these since
  // the pools know best; until they answer (or when they can't), the diary does
  const left_ = (holds?.filter((h) => h.waits && !found.has(h.id)) ?? [...waiting(diary ?? [], "hold"), ...waiting(diary ?? [], "beat")]).filter((h) => !gone.includes(h.id!));
  const extra = (["hold", "beat"] as const).map((k) => app.own(k)).filter((h): h is News => !!h && !gone.includes(h.id!) && !left_.some((x) => x.id === h.id)); // still on its way to the server
  const all = [...extra, ...left_], hands = all.filter((h) => h.k === "hold");
  const lines = ([false, true] as const).map((heart) => ({ heart, at: inLine(diary ?? [], heart, now) })).filter((l) => l.at);
  const light = !!app.light && !app.dark, any = all.length + lines.length + Number(!!hug) + Number(light) > 0;
  const past = (diary ?? []).filter((x) => x.line === undefined && !(x.me && x.id));

  return (
    <main className="stage long">
      <Header />
      <Label className="tall">
        <h1>Yours</h1>
        <h2 ref={top} tabIndex={-1}>Waiting for a stranger</h2>
        {!diary && !holds ? <p>Looking for what you left here</p> : !any && <p>Nothing of yours is waiting right now. <Link href="/">Leave your hand</Link> for someone.</p>}
        {any && <ul className="mine">
          {all.map((h) => (
            <Item key={h.id} icon={h.k === "beat" ? "heart" : "hold"} name={h.k === "beat" ? `Your heartbeat, ${h.bpm} a minute` : "Your hand"} what={`${h.k === "hold" ? `Held for ${secs(h.ms ?? 0)} seconds. ` : ""}Left ${ago(now - h.at)}, ${inPlace(h.id!)}.`}>
              <Btn quiet onClick={() => back(h.id!)}>Take it back</Btn>
              {all.length < 3 && <SendOwn id={h.id!} ms={h.ms ?? 1000} bpm={h.bpm} />}
            </Item>
          ))}
          {lines.map((l) => <Item key={`${l.heart}`} icon={l.heart ? "heart" : "live"} name={l.heart ? "Your place in line for a heartbeat" : "Your place in line to hold hands"} what={`For ${lasted(now - l.at)} now. We'll tell you when someone comes.`}><Btn quiet onClick={() => app.stand(l.heart, false)}>Leave the line</Btn></Item>)}
          {hug && <Item icon="hug" name="The world's one hug" what={`${hug.back ? "It came back to you." : `In your arms for ${lasted(now - hug.last)}.`} It breaks in ${left(hug.last + HUG_LIFE_MS - now)} unless someone takes it.`}><Btn quiet onClick={() => { setHug(null); set("hugged", null); app.send("/api/hug", { back: true }); }}>{hug.holds > 1 ? "Give it back" : "Let it go"}</Btn></Item>}
          {light && <Item icon="sky" name="Your light in the night sky" what="On while you're here at night. Anyone who's awake can send it warmth."><Btn quiet onClick={() => app.dim(true)}>Turn it off</Btn></Item>}
        </ul>}
        {hands.length > 1 && <div className="set"><span><b>{many(hands.length, "hand")} of yours are waiting</b>One is enough: from now on, only one waits at a time.</span><Btn onClick={() => back(...hands.map((h) => h.id!))}>Take all back</Btn></div>}

        <h2>What happened</h2>
        {diary && !past.length && <p>Nothing yet. When a stranger holds on with you, you'll see here where they were.</p>}
        <ul className="diary">{past.slice(0, 60).map((x, i) => { const I = Icon[icon(x)]; return <li key={i} className={x.me ? "me" : ""}><I /><p>{line(x)}</p><time className="note" dateTime={new Date(x.at).toISOString()}>{ago(now - x.at)}</time></li>; })}</ul>
        <p className="note">Kept until you haven't been here for a month. You can delete everything about you on the <Link href="/about">About</Link> page.</p>
      </Label>
    </main>
  );
}

const icon = (x: News) => (x.k === "beat" || x.heart ? "heart" : x.k === "warm" ? "sky" : x.k ?? "hold");
const Item = ({ icon, name, what, children }: { icon: keyof typeof Icon; name: string; what: string; children: ReactNode }) => {
  const I = Icon[icon];
  return <li><I /><p><b>{name}</b>{what}</p><div className="row">{children}</div></li>;
};

/* one line of the diary, in words */
function line(x: News): ReactNode {
  const them = <Someone at={x} />, Them = <Someone at={x} big />;
  if (!x.me) return x.k === "beat" ? <>{Them} felt your heartbeat.</> : x.k === "warm" ? <>{Them} sent warmth to your light.</> : x.k === "hug" ? <>{Them} {x.back ? "gave the hug back to you" : "took the hug from you"}.</> : <>{Them} held on with your hand.</>;
  if (x.k === "beat") return <>You felt the heartbeat of {them}{x.bpm ? `, ${x.bpm} beats a minute` : ""}.</>;
  if (x.k === "live") return x.heart ? <>You shared a heartbeat with {them}{x.bpm ? `, theirs at ${x.bpm} a minute` : ""}.</> : <>You held hands with {them}. Their word for you: <b>{x.word}</b></>;
  if (x.k === "warm") return <>You sent warmth to {them}.</>;
  if (x.k === "hug") return x.back ? (x.city || x.country ? <>You gave the hug back to {them}.</> : <>You let the hug go.</>) : x.city || x.country ? <>You took the hug from {them}.</> : <>You started a new hug.</>;
  return <>You held on with {them}{x.ms ? `, for ${secs(x.ms)} seconds` : ""}.</>;
}
