/* Runs four times a day (vercel.json; the free plan allows each job once a day, so there are four):
   sweeps out what's too old, and when the hug is close to breaking, asks people to come and hold it.
   Harmless if anyone else calls it: everybody is asked at most once per 20 hours. */
import { redis } from "../../../../lib/redis.ts";
import { bad, json, route } from "../../../../lib/server.ts";
import { invite } from "../../../../lib/push.ts";
import { alive, toHug } from "../../../../lib/hug.ts";
import { HUG_LIFE_MS } from "../../../../lib/rules.ts";

export const GET = route(async (req) => {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return bad("no", 401);
  const now = Date.now();
  const [raw] = await redis(
    ["HGETALL", "hug"],
    ["ZREMRANGEBYSCORE", "sky", "-inf", now - 2 * 86400e3],
    ["LTRIM", "sky:threads", 0, 299],
    ["ZREMRANGEBYRANK", "pool", 2000, -1], // the most recently matched go first; holds still waiting are never dropped
    ["ZREMRANGEBYRANK", "beats", 500, -1],
  );
  const h = toHug(raw), left = h ? h.last + HUG_LIFE_MS - now : 0;
  const people = h && `${h.people.toLocaleString("en")} ${h.people === 1 ? "person" : "people"}`;
  if (h && alive(h, now) && left < 9 * 3600e3) {
    const hours = Math.max(1, Math.round(left / 3600e3));
    await invite("", 50, "sos", 20 * 3600, { title: "The hug is about to break", body: `${people} kept it alive. It has ${hours} ${hours === 1 ? "hour" : "hours"} left. Can you hold it for 5 seconds?`, url: "/hug" }, Math.round(left / 1000));
  } else if (h && !alive(h, now)) {
    const [first] = await redis(["SET", `hug:told:${h.n}`, 1, "EX", 7 * 86400, "NX"]);
    if (first === "OK") await invite("", 50, "sos", 20 * 3600, { title: "The hug broke", body: `It passed through ${people}. Start a new one?`, url: "/hug" }, 86400);
  }
  return json({ ok: true });
}, 10);
