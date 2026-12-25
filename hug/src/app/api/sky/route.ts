/* GET  → the sky, the same for everybody: the newest 150 lights of the last 24 hours
          and the threads of warmth sent between them.
   POST { uid, to, holdId, ms, h, town? } → send warmth to a light: it glows more for everyone, and its person is told.
   POST { uid, off: true } → turn your own light off. */
import { redis, parseAll, parse } from "../../../lib/redis.ts";
import { bad, json, mark, read, route, shared } from "../../../lib/server.ts";
import { pub, spot } from "../../../lib/place.ts";
import { notify } from "../../../lib/push.ts";
import { dim, lightOf, type Light } from "../../../lib/sky.ts";
import { write } from "../../../lib/pool.ts";
import { AWAKE_MS, isNight, MAX_MS, MIN_MS, SLACK_MS } from "../../../lib/rules.ts";

const DAY = 86400e3;

export const GET = route(() => shared("sky", async () => {
  const now = Date.now();
  const [raw, threads] = (await redis(["ZREVRANGE", "sky", 0, 149, "WITHSCORES"], ["LRANGE", "sky:threads", 0, 149])) as [string[], string[]];
  const lights: { l: Light; seen: number }[] = [], had = new Set<string>();
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const l = parse<Light>(raw[i]), seen = Number(raw[i + 1]);
    if (!l || had.has(l[0]) || now - seen > DAY) continue; // the same person in a new town: only the newest counts
    had.add(l[0]);
    lights.push({ l, seen });
  }
  let awake = lights.filter((x) => now - x.seen < AWAKE_MS).length;
  if (awake > 140) awake = Number((await redis(["ZCOUNT", "sky", now - AWAKE_MS, "+inf"]))[0]); // more than fit in the list
  return { now, awake, lights, threads: parseAll<[string | null, string, number]>(threads).filter((t) => now - t[2] < DAY) };
}));

export const POST = route(async (req) => {
  const b = await read(req);
  if (b?.off === true) { await dim(b.uid, Date.now()); return json({ ok: true }); }
  const to = String(b?.to ?? ""), ms = Number(b?.ms), hour = Number(b?.h);
  if (!b || !/^[0-9a-f]{12}$/.test(to)) return bad("bad light");
  if (!(ms + SLACK_MS >= MIN_MS)) return bad("Hold a little longer.");
  const now = Date.now();
  const from = isNight(hour) ? lightOf(b.uid, hour, now).id : null; // in the daytime you can send warmth, but you aren't a light
  const [raw, first] = await redis(["GET", `light:${to}`], ["SET", `warmed:${mark(to, b.uid)}`, 1, "EX", 43200, "NX"]);
  // lights that came on before this version kept only the uid; they're gone after two days
  const [owner, city, country] = parse<string[]>(raw) ?? [raw ? String(raw) : "", "somewhere", ""];
  if (!owner || owner === b.uid) return json({ ok: true, gone: true });
  if (first !== "OK") return json({ ok: true, again: true }); // once a night per light, and retries are harmless
  const at = pub(spot(req, b)), held = Math.min(Math.round(ms), MAX_MS);
  await redis(
    ["LPUSH", "sky:threads", JSON.stringify([from, to, now])],
    ...write(owner, { k: "warm", ...at, ms: held, at: now }), ...write(b.uid, { k: "warm", me: 1, city, country, ms: held, at: now }),
  );
  await notify(owner, { title: "Someone sent you warmth", body: `A stranger ${at.city === "somewhere" ? "far away" : `in ${at.city}`} held your light tonight.`, url: "/sky" });
  return json({ ok: true, from }, 201);
}, 120);
