"use client";
/* Small pieces several pages use around a hold. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "./app";
import { inPlace, placeOf, seen } from "./fur";
import { Btn } from "./ui";
import { shareCard, type Card } from "../lib/card";
import { call, get, isMine, secs, set, sleep } from "../lib/client";
import type { Echo } from "../lib/rules";

/* strangers' holds you already matched (newest 80), so "Another hand" always brings someone new */
export const matched = () => get<string[]>("matched", []);

/* A stranger's hold for you: never your own, never one you matched. The ones nobody has held yet come first.
   Somebody sent you a link to their hand (#h=): then it's that one.
   → the hold; null = nobody's hand is here; undefined = couldn't look. */
export async function find(uid: string, kind: "pool" | "beats"): Promise<Echo | null | undefined> {
  const sent = location.hash.match(/^#h=([0-9a-f-]{36})$/i)?.[1];
  if (sent) {
    const d = await (await call(`/api/echoes?id=${sent}`))?.json().catch(() => null);
    if (d) history.replaceState(null, "", location.pathname);
    if (d?.echo && !!d.echo.bpm === (kind === "beats") && !(await isMine(d.echo.id, d.echo.m, uid))) return d.echo;
  }
  const net = call(`/api/echoes?k=${kind}`).then(async (r) => { const list = (await r?.json().catch(() => null))?.[kind]; if (list) set(kind, list); return list as Echo[] | undefined; });
  // some mobile networks freeze for up to half a minute: after 1.5 seconds, start with the hands that were here last time
  const had = get<Echo[] | null>(kind, null), list = (had?.length ? await Promise.race([net, sleep(1500)]) : await net) ?? had;
  if (!list) return undefined;
  const done = new Set(matched()), free: Echo[] = [];
  for (const e of list) if (!done.has(e.id) && !(await isMine(e.id, e.m, uid)) && free.push(e) === 8) break;
  const first = free.filter((e) => e.free), all = first.length ? first : free, late = seen().slice(-5);
  const fresh = all.filter((e) => !late.includes(placeOf(e.id).world)), from = fresh.length ? fresh : all; // rather somewhere you haven't been lately
  return from[Math.floor(Math.random() * from.length)] ?? null;
}

export function Saving() {
  const { save } = useApp();
  return <span role="status">{save.s === "saving" ? "Saving." : save.s === "saved" ? "Saved." : save.s === "refused" ? save.why : save.s === "slow" ? "Still sending: the connection is slow. It's safe on this device and will be sent by itself." : ""}</span>;
}

/* asked only after a hold, when there is something to be told about; explained once per visit */
let told = false;
export function Tell() {
  const { bell, askBell } = useApp(), [again] = useState(told);
  useEffect(() => { told = true; }, []);
  if (bell !== "default" && again) return null;
  if (bell === "default") return <Btn quiet onClick={askBell}>Tell me when someone holds on with me</Btn>;
  return <p className="strip note">{bell === "granted" ? "You'll get a notification when someone holds on with you." : bell === "denied" ? "Notifications are off in your browser's settings." : /iPhone|iPad/.test(navigator.userAgent) ? "On iPhone: Share, then Add to Home Screen. Open Hold On from there to get notifications." : "We'll show you here when someone holds on with you."}</p>;
}

/* Share: a picture made on this device, handed to the phone's own share sheet. Drawn as soon as there's something to share
   and the ground has settled, so the sheet opens the moment you tap. On computers the picture is saved and the words are copied.
   path = the page it opens for whoever gets it, for example your own waiting hand. */
export function Share({ card, text, path = "", children = "Share" }: { card: Card; text: string; path?: string; children?: string }) {
  const made = useRef<Promise<File | null>>(null), [said, setSaid] = useState("");
  const key = JSON.stringify(card);
  useEffect(() => { made.current = null; const t = setTimeout(() => { made.current ??= shareCard(JSON.parse(key)); }, 1900); return () => clearTimeout(t); }, [key]);
  const go = async () => {
    const file = await (made.current ??= shareCard(card)), url = location.origin + path, all = `${text} ${url}`;
    try {
      if (file && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], text: all });
      if (navigator.share) return await navigator.share({ text, url });
    } catch (e) { if ((e as Error).name === "AbortError") return; /* closed the sheet */ }
    if (file) { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    const copied = await navigator.clipboard?.writeText(all).then(() => true, () => false);
    setSaid(file ? (copied ? "Picture saved, words copied" : "Picture saved") : copied ? "Copied" : "Couldn't share here");
    setTimeout(() => setSaid(""), 3000);
  };
  return <Btn onClick={go}>{said || children}</Btn>;
}

/* nobody has found your hand yet: send it to somebody yourself. The link opens this very hand. */
export const SendOwn = ({ id, ms, bpm }: { id: string; ms: number; bpm?: number }) => (
  <Share
    path={`${bpm ? "/heart" : "/"}#h=${id}`} children="Send it to someone"
    card={bpm ? { kind: "heart", ground: placeOf(id), line: "My heartbeat is waiting here for you.", small: "Press it, and feel it for 5 seconds." } : { kind: "hold", ground: placeOf(id), line: "My hand is waiting here for you.", small: `Press it, and hold on for ${secs(ms)} seconds.`, ms }}
    text={bpm ? "I left my heartbeat here for you. Press it, and feel it for 5 seconds." : `I left my hand ${inPlace(id)} for you. Press it, and hold on for ${secs(ms)} seconds.`}
  />
);
