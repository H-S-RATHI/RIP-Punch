/* GET → strangers' saved holds to hold on with, the same for everybody: { pool } (hands), or { beats } (heartbeats) with
   ?k=beats. Both are sorted by score: holds nobody has matched yet come first (free), the longest
   waiting at the very front, then matched ones, least recently matched first. So every hold gets its stranger.
   GET ?id= → { echo }: one hand, for someone who was sent a link to it; null if it isn't here any more. */
import { redis, parse, parseAll } from "../../../lib/redis.ts";
import { json, mark, route, shared, UUID } from "../../../lib/server.ts";
import { MATCHED } from "../../../lib/pool.ts";
import { MAX_MS, type Echo } from "../../../lib/rules.ts";

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams, one = q.get("id"), k = q.get("k") === "beats" ? "beats" : "pool";
  if (one) return json({ echo: UUID.test(one) ? parse<Echo>(parse<{ m: string }>((await redis(["GET", `owner:${one.toLowerCase()}`]))[0])?.m) : null });
  return shared(k, async () => {
    let [list] = (await redis(["ZRANGE", k, 0, 39, "WITHSCORES"])) as string[][];
    if (k === "pool" && !list?.length) list = (await moveOldHolds()).flatMap((m) => [m, String(MATCHED)]);
    return { [k]: list.flatMap((m, i) => { const e = i % 2 ? null : parse<Echo>(m); return e ? [{ ...e, ...(Number(list[i + 1]) < MATCHED && { free: 1 }) }] : []; }) };
  });
});

/* Once: holds saved before the pools existed move over from the "echoes" list, and keep their makers. */
async function moveOldHolds(): Promise<string[]> {
  const old = parseAll<Echo & { uid: string }>((await redis(["LRANGE", "echoes", 0, 299]))[0]).filter((e) => e?.id && e.uid && e.ms >= 1000);
  if (!old.length) return [];
  const made = old.map((e) => {
    const m = JSON.stringify({ id: e.id, city: e.city, country: e.country, ms: Math.min(e.ms, MAX_MS), at: e.at, m: mark(e.id, e.uid) } satisfies Echo);
    return { m, e };
  });
  await redis(
    ["ZADD", "pool", ...made.flatMap(({ m, e }) => [MATCHED + e.at, m])],
    ...made.map(({ m, e }) => ["SET", `owner:${e.id}`, JSON.stringify({ uid: e.uid, ms: Math.min(e.ms, MAX_MS), m }), "EX", 30 * 86400]),
  );
  return made.slice(0, 40).map((x) => x.m);
}
