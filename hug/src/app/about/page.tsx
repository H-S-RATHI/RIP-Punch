"use client";
/* What this is, what strangers see, what is kept, and your settings: the long care label. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useApp } from "../../components/app";
import { usePlace } from "../../components/fur";
import { Btn, Header, Icon, Label } from "../../components/ui";
import { call, get, set } from "../../lib/client";

const WAYS = [
  ["hold", "Hold", "A stranger left their hand here. Press it and hold on just as long. Then your hand waits, for someone else."],
  ["live", "Live", "Hold hands for 5 seconds with someone who is here right now. You each see the other's town, and one word."],
  ["hug", "Hug", "One hug for the whole world, passed from stranger to stranger. If nobody holds it for 24 hours, it breaks."],
  ["sky", "Sky", "Open Hold On between 10 at night and 5 in the morning and you're a light. Hold someone else's to send them warmth."],
  ["heart", "Heart", "Feel a stranger's real heartbeat for 5 seconds, and let them feel yours."],
] as const;

export default function About() {
  const { uid } = useApp();
  const [tap, setTap] = useState(false);
  const [sound, setSound] = useState(true);
  const [still, setStill] = useState(false);
  const [linked, setLinked] = useState("");
  const [gone, setGone] = useState<"" | "sure" | "going" | "failed">("");
  useEffect(() => { setTap(get("tap", false)); setSound(get("sound", true)); setStill(get("still", false)); }, []);
  usePlace(still ? "still" : null); // back to the plush right away

  const copy = async () => {
    const ok = await navigator.clipboard?.writeText(`${location.origin}/#me=${uid}`).then(() => true, () => false);
    setLinked(ok ? "Copied. Open it on your other device, and don't share it: whoever opens it counts as you." : "Couldn't copy the link here. Try your phone's own browser.");
  };
  const forget = async () => {
    if (gone !== "sure") return setGone("sure");
    setGone("going");
    const r = await call("/api/forget", { uid });
    if (!r?.ok) return setGone("failed");
    try { localStorage.clear(); (await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription())?.unsubscribe(); } catch { /* nothing kept here */ }
    location.href = "/";
  };

  return (
    <main className="stage long">
      <Header />
      <Label className="tall">
        <h1>A plush the whole world holds on to</h1>
        <p>Punch was a baby macaque at Ichikawa City Zoo in Japan. His mother left him, the other monkeys pushed him away, and he held on to an orange plush orangutan. People all over the world held on with him. He died on 11 December 2026, sixteen months old.</p>
        <p>This is a plush for everyone who needs something to hold on to, and someone at the other end. <a href="https://rip-punch.vercel.app/">Read Punch's story</a></p>

        <h2>Five ways to hold on</h2>
        <ul className="ways">{WAYS.map(([icon, name, what]) => { const I = Icon[icon]; return <li key={icon}><I /><p><b>{name}.</b> {what}</p></li>; })}</ul>

        <h2>Always somewhere else</h2>
        <p>It begins in the fur, and then every hand waits in a place of its own: in the snow, in wet sand, on a misty window at night. When you press it, that's where the two of you are. Your own hand stays <Link href="/you">where you left it</Link> until someone finds it, or until you take it back.</p>

        <h2>Settings</h2>
        <label className="set"><span><b>A new place every time</b>Off: always the orange fur.</span><input type="checkbox" role="switch" checked={!still} onChange={(e) => { setStill(!e.target.checked); set("still", !e.target.checked); }} /></label>
        <label className="set"><span><b>Tap instead of press</b>One tap starts a hold, the next one lets go.</span><input type="checkbox" role="switch" checked={tap} onChange={(e) => { setTap(e.target.checked); set("tap", e.target.checked); }} /></label>
        <label className="set"><span><b>Heartbeat sound</b>A soft thump with every beat you feel.</span><input type="checkbox" role="switch" checked={sound} onChange={(e) => { setSound(e.target.checked); set("sound", e.target.checked); }} /></label>
        <div className="set"><span><b>Another phone or computer</b>{linked || "Link it, so your own holds don't come back to you as a stranger's."}</span><Btn quiet onClick={copy}>Copy link</Btn></div>

        <h2>What strangers see</h2>
        <p>Your town, and how long you held. In a live hold also the word you picked, or how fast your heart beats. Never your name or your exact place, and there is nowhere to type a message. A hand you send to someone as a link opens for whoever has the link.</p>
        <h2>What is kept</h2>
        <p>No account, no name, no email, no ads. Your browser makes up a random number, and that is all we know you by. So that you can see what you left and who held on with you, we keep a list of it, which only your browser can open. Your phone's location is rounded to about a kilometre, used once to find the nearest town, and never kept with your holds. The camera picture for your heartbeat stays on your phone; only the number of beats is sent. When you stop coming, everything tied to that number is gone within two months; the holds you left stay, with only a town and a time. Vercel runs the site and Upstash keeps the data, both in the USA.</p>
        <div className="set"><span><b>Delete everything about me</b>{gone === "sure" ? "Your holds, heartbeats, lights and notifications will be gone for good." : gone === "failed" ? "That didn't work. Check your connection and try again." : "From this device and from our server."}</span><Btn quiet onClick={forget} disabled={gone === "going"}>{gone === "sure" ? "Yes, delete" : gone === "going" ? "Deleting" : "Delete"}</Btn></div>

        <h2>If tonight is hard</h2>
        <p>A hold from a stranger can help, but it can't replace a person to talk to. <a href="https://findahelpline.com" target="_blank" rel="noreferrer">Find a free helpline in your country</a>.</p>

        <p className="note">The heartbeat is for feeling close, not for medical use. Town names: <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Map: Natural Earth. Made with love for Punch; not connected to the zoo.</p>
      </Label>
    </main>
  );
}
