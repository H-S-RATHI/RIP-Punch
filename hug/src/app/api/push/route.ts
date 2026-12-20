/* POST { uid, sub } → remember this browser's push subscription, so we can say "someone held on with you". */
import { redis, READY, MONTH, UUID } from "@/lib/redis";

export async function POST(req: Request) {
  if (!READY) return Response.json({ error: "not open" }, { status: 503 });
  const { uid, sub } = await req.json().catch(() => ({}));
  const ok =
    typeof uid === "string" && UUID.test(uid) &&
    typeof sub?.endpoint === "string" && sub.endpoint.startsWith("https://") && sub.endpoint.length < 1000 &&
    typeof sub.keys?.p256dh === "string" && sub.keys.p256dh.length < 200 &&
    typeof sub.keys?.auth === "string" && sub.keys.auth.length < 100;
  if (!ok) return Response.json({ error: "bad subscription" }, { status: 400 });
  const clean = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
  await redis(["SET", `push:${uid}`, JSON.stringify(clean), "EX", MONTH]);
  return Response.json({ ok: true });
}
