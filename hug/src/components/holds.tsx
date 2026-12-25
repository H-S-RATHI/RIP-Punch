"use client";
/* Small pieces several pages use around a hold. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "./app";
import { Btn } from "./ui";
import { shareCard, type Card } from "../lib/card";
import { call, get, isMine } from "../lib/client";
import type { Echo } from "../lib/rules";

/* strangers' holds you already matched (newest 80), so "Another hand" always brings someone new */
export const matched = () => get<string[]>("matched", []);

/* a stranger's hold for you: never your own, never one you matched; from the ones that have waited longest */
export async function find(uid: string, kind: "pool" | "beats"): Promise<Echo | null | undefined> {
  const d = await (await call(`/api/echoes?k=${kind}`))?.json().catch(() => null);
  if (!d?.[kind]) return undefined; // couldn't look
  const had = new Set(matched()), free: Echo[] = [];
  for (const e of d[kind] as Echo[]) if (!had.has(e.id) && !(await isMine(e.id, e.m, uid)) && free.push(e) === 8) break;
  return free[Math.floor(Math.random() * free.length)] ?? null;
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
  return <p className="strip note">{bell === "granted" ? "You'll get a notification when someone holds on with you." : bell === "denied" ? "Notifications are blocked. You can allow them in your browser's site settings." : /iPhone|iPad/.test(navigator.userAgent) ? "On iPhone: Share, then Add to Home Screen. Open Hold On from there to get notifications." : "We'll show you here when someone holds on with you."}</p>;
}

/* Share: a picture made on this device, handed to the phone's own share sheet. Drawn as soon as there's something to
   share, so the sheet opens the moment you tap. On computers the picture is saved and the words are copied. */
export function Share({ card, text }: { card: Card; text: string }) {
  const made = useRef<Promise<File | null>>(null), [said, setSaid] = useState("");
  const key = JSON.stringify(card);
  useEffect(() => { const t = setTimeout(() => { made.current = shareCard(JSON.parse(key)); }, 500); return () => clearTimeout(t); }, [key]);
  const go = async () => {
    const file = await (made.current ??= shareCard(card)), url = location.origin, all = `${text} ${url}`;
    try {
      if (file && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], text: all });
      if (navigator.share) return await navigator.share({ text, url });
    } catch (e) { if ((e as Error).name === "AbortError") return; /* closed the sheet */ }
    if (file) { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    const copied = await navigator.clipboard?.writeText(all).then(() => true, () => false);
    setSaid(file ? (copied ? "Picture saved, words copied" : "Picture saved") : copied ? "Copied" : "Couldn't share here");
    setTimeout(() => setSaid(""), 3000);
  };
  return <Btn onClick={go}>{said || "Share"}</Btn>;
}
