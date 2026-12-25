/* GET  → the hug, the towns it has been in (newest 60), and the hugs that broke; the same for everybody. m = a mark only
          the browser of the person who has it now recognises (salted with when they took it).
   POST { uid, holdId, ms, town? } → take the hug from the stranger who has it now, after a full 5-second hold.
   POST { uid, back: true } → give it back, while it's still with you. */
import { redis, parseAll } from "../../../lib/redis.ts";
import { bad, json, mark, read, route, shared, UUID } from "../../../lib/server.ts";
import { pub, spot } from "../../../lib/place.ts";
import { giveBack, pass, toHug } from "../../../lib/hug.ts";
import { HUG_AGAIN_MS, MAX_MS, SLACK_MS, type PastHug } from "../../../lib/rules.ts";

export type Stop = [city: string, country: string, lat: number | null, lon: number | null, at: number];

export const GET = route(() => shared("hug", async () => {
  const [raw, tail, past] = await redis(["HGETALL", "hug"], ["LRANGE", "hug:tail", 0, 59], ["LRANGE", "hug:past", 0, 9]);
  const h = toHug(raw);
  return { now: Date.now(), hug: h?.people ? { ...h, uid: undefined, m: mark(h.last, h.uid) } : null, tail: parseAll<Stop>(tail), past: parseAll<PastHug>(past) }; // uid never leaves
}));

export const POST = route(async (req) => {
  const b = await read(req);
  if (b?.back === true) return json({ ok: await giveBack(b.uid) });
  if (!b || typeof b.holdId !== "string" || !UUID.test(b.holdId)) return bad("bad id");
  if (!(Number(b.ms) + SLACK_MS >= MAX_MS)) return bad("The hug needs all 5 seconds.");
  const now = Date.now(), lock = `hugged:${b.uid}`;
  const [won, mine] = await redis(["SET", lock, `${b.holdId} ${now}`, "EX", HUG_AGAIN_MS / 1000, "NX"], ["GET", lock]);
  const [holdId, since] = String(mine).split(" ");
  if (won !== "OK") {
    // a retry of the same hold on a slow connection is fine; a second hold has to wait
    return holdId === b.holdId ? json({ ok: true, again: true }) : json({ error: "You've already held this hug.", until: Number(since) + HUG_AGAIN_MS }, 409);
  }
  try {
    const { from, people } = await pass(b.uid, spot(req, b), now);
    return json({ ok: true, from: from && from.city ? pub(from) : null, people }, 201);
  } catch (e) {
    await redis(["DEL", lock]).catch(() => {}); // so the page's retry can save it
    throw e;
  }
}, 120);
