/* GET → what's happening on Hold On right now, the same for everybody: holds so far, and whether a stranger is waiting live.
   Every open page asks this every 20 seconds, so it must cost only one database command. */
import { redis, parse } from "../../../lib/redis.ts";
import { mark, route, shared } from "../../../lib/server.ts";
import type { Waiting } from "../live/route.ts";

/* s + m let the waiting person's own other devices know it's them, not a stranger */
const who = (raw: unknown) => { const w = parse<Waiting>(raw); return w && { s: w.since, m: mark(w.since, w.uid) }; };

export const GET = route(() => shared("world", async () => {
  const [[total, hand, heart]] = (await redis(["MGET", "total", "lobby:hand", "lobby:heart"])) as [unknown[]];
  return { now: Date.now(), total: Number(total ?? 0), hand: who(hand), heart: who(heart) };
}));
