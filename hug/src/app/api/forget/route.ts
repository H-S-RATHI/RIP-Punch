/* POST { uid } → delete everything this person has on Hold On: their holds, heartbeats and lights, what happened to them,
   and their notifications. Counts (how many holds, how many people held the hug) stay: they don't say who. */
import { redis, parse } from "../../../lib/redis.ts";
import { bad, json, mark, read, route } from "../../../lib/server.ts";
import type { Echo } from "../../../lib/rules.ts";
import type { Light } from "../../../lib/sky.ts";

export const POST = route(async (req) => {
  const b = await read(req);
  if (!b) return bad("bad uid");
  const { uid } = b;
  const night = Math.floor(Date.now() / 86400e3), nights = new Set([-2, -1, 0, 1].map((d) => mark(`night ${night + d}`, uid)));
  const [pool, beats, sky, last] = (await redis(["ZRANGE", "pool", 0, -1], ["ZRANGE", "beats", 0, -1], ["ZRANGE", "sky", 0, -1], ["HGET", "hug", "uid"])) as [string[], string[], string[], string];
  const mine = (all: string[]) => all.filter((s) => { const e = parse<Echo>(s); return e?.m === mark(e?.id ?? "", uid); });
  const gone = { pool: mine(pool), beats: mine(beats), sky: sky.filter((s) => nights.has(parse<Light>(s)?.[0] ?? "")) };
  await redis(
    ...Object.entries(gone).filter(([, m]) => m.length).map(([k, m]) => ["ZREM", k, ...m]),
    ["DEL", `held:${uid}`, `pushes:${uid}`, `nudged:${uid}`, `hugged:${uid}`, ...[...gone.pool, ...gone.beats].map((s) => `owner:${parse<Echo>(s)!.id}`), ...[...nights].map((n) => `light:${n}`)],
    ["SREM", "pushers", uid],
    ...(last === uid ? [["HSET", "hug", "uid", ""]] : []),
  );
  return json({ ok: true });
}, 6);
