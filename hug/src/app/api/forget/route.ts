/* POST { uid } → delete everything this person has on Hold On: their holds, heartbeats and lights, their diary, their place
   in line, and their notifications. Counts (how many holds, how many people held the hug) stay: they don't say who. */
import { redis, parse } from "../../../lib/redis.ts";
import { bad, json, read, route } from "../../../lib/server.ts";
import { theirs } from "../../../lib/pool.ts";
import type { Echo } from "../../../lib/rules.ts";
import { dim } from "../../../lib/sky.ts";

export const POST = route(async (req) => {
  const b = await read(req);
  if (!b) return bad("bad uid");
  const { uid } = b;
  const [pool, beats, last, rawWas] = (await redis(["ZRANGE", "pool", 0, -1], ["ZRANGE", "beats", 0, -1], ["HGET", "hug", "uid"], ["HGET", "hug", "was"])) as [string[], string[], string, string];
  const mine = (all: string[]) => all.filter((s) => theirs(s, uid)), was = parse<{ uid: string }>(rawWas);
  const gone = { pool: mine(pool), beats: mine(beats) };
  await dim(uid, Date.now());
  await redis(
    ...Object.entries(gone).filter(([, m]) => m.length).map(([k, m]) => ["ZREM", k, ...m]),
    ["DEL", `held:${uid}`, `pushes:${uid}`, `nudged:${uid}`, `hugged:${uid}`, ...[...gone.pool, ...gone.beats].map((s) => `owner:${parse<Echo>(s)!.id}`)],
    ["SREM", "pushers", uid], ["ZREM", "line:hand", uid], ["ZREM", "line:heart", uid],
    ...(last === uid ? [["HSET", "hug", "uid", ""]] : []),
    ...(was?.uid === uid ? [["HSET", "hug", "was", JSON.stringify({ ...was, uid: "" })]] : []),
  );
  return json({ ok: true });
}, 6);
