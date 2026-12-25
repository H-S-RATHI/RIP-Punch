/* Web Push: notify a holder's browsers/phones even when the site is closed.
   Subscriptions live in a hash per person, pushes:<uid> (endpoint → subscription), so linked devices all get it.
   The set "pushers" lists everyone with notifications on, so a few of them can be asked to come and hold on.
   Needs NEXT_PUBLIC_VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (see .env.local). Without them, pushes are skipped.
   At night (their clock) the service worker shows them without sound. */
import * as webpush from "web-push";
import { redis, MONTH } from "./redis.ts";

const PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, PRIV = process.env.VAPID_PRIVATE_KEY;
if (PUB && PRIV) webpush.setVapidDetails("https://punch-hold-on.vercel.app", PUB, PRIV);

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
type Note = { title: string; body: string; url?: string };

export const remember = (uid: string, sub: Sub) =>
  redis(["HSET", `pushes:${uid}`, sub.endpoint, JSON.stringify(sub)], ["EXPIRE", `pushes:${uid}`, MONTH], ["SADD", "pushers", uid]);

/* a slow push service never holds up the page that caused the push: 3 seconds at most, and a failure is never an error */
const patiently = (p: Promise<unknown>) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);

/* ttl = how long the push service keeps trying to deliver it (an invite is stale in a minute) */
async function send(uid: string, note: Note, ttl: number, raw: string[]) {
  if (!PUB || !PRIV) return;
  await Promise.all(raw.map(async (r) => {
    const sub = JSON.parse(r) as Sub;
    try {
      await webpush.sendNotification(sub, JSON.stringify(note), { TTL: ttl, timeout: 3000, urgency: ttl < 3600 ? "high" : "normal" });
    } catch (e) {
      // 404/410 = they turned notifications off or the browser dropped the subscription
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await redis(["HDEL", `pushes:${uid}`, sub.endpoint]);
    }
  }));
}

/* Tell one person something happened to them. At most one push every 30 minutes: the app shows them all of it anyway. */
export const notify = (uid: string, note: Note) => patiently((async () => {
  const [subs] = await redis(["HVALS", `pushes:${uid}`]);
  if (!(subs as string[] | null)?.length) return;
  const [first] = await redis(["SET", `nudged:${uid}`, 1, "EX", 1800, "NX"]);
  if (first === "OK") await send(uid, note, 86400, subs as string[]);
})());

/* Ask these people to come. `what` + `every` = nobody is asked the same thing more often. → how many were asked */
export async function ask(who: string[], what: string, every: number, note: Note, ttl: number): Promise<number> {
  const free = await redis(...who.map((x) => ["SET", `${what}:${x}`, 1, "EX", every, "NX"]));
  const now = who.filter((_, i) => free[i] === "OK"), subs = await redis(...now.map((x) => ["HVALS", `pushes:${x}`]));
  await patiently(Promise.all(now.map(async (x, i) => {
    const s = (subs[i] as string[] | null) ?? [];
    if (!s.length) await redis(["SREM", "pushers", x]); // their subscriptions expired: stop asking them
    else await send(x, note, ttl, s).catch(() => {});
  })));
  return subs.filter((s) => (s as string[] | null)?.length).length;
}

/* …or a few random ones with notifications on */
export const invite = (from: string, count: number, what: string, every: number, note: Note, ttl: number) => patiently((async () => {
  const [who] = await redis(["SRANDMEMBER", "pushers", count + 1]);
  await ask(((who as string[] | null) ?? []).filter((x) => x !== from).slice(0, count), what, every, note, ttl);
})());
