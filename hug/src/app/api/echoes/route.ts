/* GET → strangers' saved holds to hold on with, the same for everybody: { pool } (hands), or { beats } (heartbeats) with
   ?k=beats. Both are sorted by score: holds nobody has matched yet come first, the longest
   waiting at the very front, then matched ones, least recently matched first. So every hold gets its stranger. */
import { redis, parseAll } from "../../../lib/redis.ts";
import { mark, route, shared } from "../../../lib/server.ts";
import { MATCHED } from "../../../lib/pool.ts";
import { MAX_MS, type Echo } from "../../../lib/rules.ts";

export const GET = route((req) => {
  const k = new URL(req.url).searchParams.get("k") === "beats" ? "beats" : "pool";
  return shared(k, async () => {
    let [list] = (await redis(["ZRANGE", k, 0, 39])) as string[][];
    if (k === "pool" && !list?.length) list = await moveOldHolds();
    return { [k]: parseAll<Echo>(list) };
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
