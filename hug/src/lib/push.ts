/* Web Push: notify a holder's browser/phone even when the site is closed.
   Needs NEXT_PUBLIC_VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (see .env.local). Without them, pushes are skipped. */
import * as webpush from "web-push";
import { redis } from "./redis.ts";

const PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, PRIV = process.env.VAPID_PRIVATE_KEY;
if (PUB && PRIV) webpush.setVapidDetails("https://punch-hold-on.vercel.app", PUB, PRIV);

export async function notify(uid: string, title: string, body: string) {
  if (!PUB || !PRIV) return;
  const [raw] = await redis(["GET", `push:${uid}`]);
  if (typeof raw !== "string") return;
  try {
    await webpush.sendNotification(JSON.parse(raw), JSON.stringify({ title, body }), { TTL: 86400 });
  } catch (e) {
    // 404/410 = they turned notifications off or the browser dropped the subscription
    const code = (e as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) await redis(["DEL", `push:${uid}`]);
  }
}
