/* Web Push: notify a holder's browsers/phones even when the site is closed.
   Subscriptions live in a hash per person, pushes:<uid> (endpoint → subscription), so linked devices all get it.
   Needs NEXT_PUBLIC_VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (see .env.local). Without them, pushes are skipped. */
import * as webpush from "web-push";
import { redis, MONTH } from "./redis.ts";

const PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, PRIV = process.env.VAPID_PRIVATE_KEY;
if (PUB && PRIV) webpush.setVapidDetails("https://punch-hold-on.vercel.app", PUB, PRIV);

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };

export const remember = (uid: string, sub: Sub) =>
  redis(["HSET", `pushes:${uid}`, sub.endpoint, JSON.stringify(sub)], ["EXPIRE", `pushes:${uid}`, MONTH]);

export async function notify(uid: string, title: string, body: string) {
  if (!PUB || !PRIV) return;
  const key = `pushes:${uid}`;
  const [subs] = await redis(["HVALS", key]);
  await Promise.all(
    ((subs as string[] | null) ?? []).map(async (raw) => {
      const sub = JSON.parse(raw) as Sub;
      try {
        // at most 3s per device: a slow push service must never hold up saving the hold
        await webpush.sendNotification(sub, JSON.stringify({ title, body }), { TTL: 86400, timeout: 3000 });
      } catch (e) {
        // 404/410 = they turned notifications off or the browser dropped the subscription
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await redis(["HDEL", key, sub.endpoint]);
      }
    }),
  );
}
