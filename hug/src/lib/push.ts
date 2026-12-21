/* Web Push: notify a holder's browsers/phones even when the site is closed.
   Subscriptions live in a hash per person, pushes:<uid> (endpoint → subscription), so linked devices all get it.
   The set "pushers" lists everyone with notifications on, so live hand-holding can invite a few of them.
   Needs NEXT_PUBLIC_VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (see .env.local). Without them, pushes are skipped. */
import * as webpush from "web-push";
import { redis, MONTH } from "./redis.ts";

const PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, PRIV = process.env.VAPID_PRIVATE_KEY;
if (PUB && PRIV) webpush.setVapidDetails("https://punch-hold-on.vercel.app", PUB, PRIV);

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };

export const remember = (uid: string, sub: Sub) =>
  redis(["HSET", `pushes:${uid}`, sub.endpoint, JSON.stringify(sub)], ["EXPIRE", `pushes:${uid}`, MONTH], ["SADD", "pushers", uid]);

/* url = the page a tap opens; ttl = how long the push service keeps trying to deliver it (an invite is stale in a minute) */
export async function notify(uid: string, title: string, body: string, { url = "/", ttl = 86400 } = {}) {
  if (!PUB || !PRIV) return;
  const key = `pushes:${uid}`;
  const [subs] = await redis(["HVALS", key]);
  const list = (subs as string[] | null) ?? [];
  if (!list.length) { await redis(["SREM", "pushers", uid]); return; } // their subscriptions expired: stop inviting them
  await Promise.all(
    list.map(async (raw) => {
      const sub = JSON.parse(raw) as Sub;
      try {
        // at most 3s per device: a slow push service must never hold up saving the hold
        await webpush.sendNotification(sub, JSON.stringify({ title, body, url }), { TTL: ttl, timeout: 3000, urgency: ttl < 3600 ? "high" : "normal" });
      } catch (e) {
        // 404/410 = they turned notifications off or the browser dropped the subscription
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await redis(["HDEL", key, sub.endpoint]);
      }
    }),
  );
}
