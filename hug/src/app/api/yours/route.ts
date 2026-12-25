/* POST { uid, back? } → the hands and heartbeats you left that strangers can still find here, and whether they're still
   waiting for their first one. back = ids of holds to take back: they're gone for good, and only their own maker can do it.
   Reads the whole pools, so it's asked only when somebody opens their own page (/you) or takes something back. */
import { redis } from "../../../lib/redis.ts";
import { bad, json, read, route } from "../../../lib/server.ts";
import { MATCHED, theirs, write } from "../../../lib/pool.ts";
import type { News } from "../../../lib/rules.ts";

export type Yours = News & { id: string; waits: boolean };

export const POST = route(async (req) => {
  const b = await read(req);
  if (!b) return bad("bad uid");
  const back = new Set(Array.isArray(b.back) ? b.back : []), holds: Yours[] = [], gone: { set: string; raw: string; line: News }[] = [], now = Date.now();
  const sets = (await redis(["ZRANGE", "pool", 0, -1, "WITHSCORES"], ["ZRANGE", "beats", 0, -1, "WITHSCORES"])) as string[][];
  sets.forEach((all, s) => {
    for (let i = 0; i + 1 < all.length; i += 2) {
      const e = theirs(all[i], b.uid), k = s ? "beat" : "hold";
      if (!e) continue;
      if (back.has(e.id)) gone.push({ set: s ? "beats" : "pool", raw: all[i], line: { k, me: 1, back: 1, id: e.id, city: "", country: "", at: now } });
      else holds.push({ k, id: e.id, city: e.city, country: e.country, ms: e.ms, bpm: e.bpm, at: e.at, waits: Number(all[i + 1]) < MATCHED });
    }
  });
  if (gone.length) await redis(...gone.map((g) => ["ZREM", g.set, g.raw]), ["DEL", ...gone.map((g) => `owner:${g.line.id}`)], ...write(b.uid, ...gone.map((g) => g.line)));
  return json({ holds: holds.sort((a, c) => c.at - a.at) });
}, 60);
