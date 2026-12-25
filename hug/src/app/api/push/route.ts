/* POST { uid, sub } → remember this browser's push subscription, so we can say "someone held on with you".
   Only the browsers' own push services are accepted, so our server can't be pointed at any other address. */
import { bad, json, read, route } from "../../../lib/server.ts";
import { remember } from "../../../lib/push.ts";

const SERVICES = /(^|\.)(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

export const POST = route(async (req) => {
  const b = await read(req);
  const sub = b?.sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
  const end = sub?.endpoint, p256dh = sub?.keys?.p256dh, auth = sub?.keys?.auth;
  if (!b || typeof end !== "string" || end.length > 1000 || !URL.canParse(end) || typeof p256dh !== "string" || p256dh.length > 200 || typeof auth !== "string" || auth.length > 100) return bad("bad subscription");
  const u = new URL(end);
  if (u.protocol !== "https:" || !SERVICES.test(u.hostname)) return bad("bad subscription");
  await remember(b.uid, { endpoint: end, keys: { p256dh, auth } });
  return json({ ok: true });
}, 60);
