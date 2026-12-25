/* POST { uid, town?, h? } → what happened to you: who held on with you, felt your heartbeat, warmed your light or took
   the hug from you; plus your rough town. h = the hour on your clock: at night, being here makes you a light in the sky. */
import { redis, parseAll } from "../../../lib/redis.ts";
import { bad, json, read, route } from "../../../lib/server.ts";
import { pub, spot } from "../../../lib/place.ts";
import { shine } from "../../../lib/sky.ts";
import { isNight, type News } from "../../../lib/rules.ts";

export const POST = route(async (req) => {
  const b = await read(req);
  if (!b) return bad("bad uid");
  const now = Date.now(), at = spot(req, b);
  const hour = typeof b.h === "number" && b.h >= 0 && b.h < 24 ? b.h : null;
  const lit = hour !== null && isNight(hour);
  const [news, light] = await Promise.all([redis(["LRANGE", `held:${b.uid}`, 0, 19]), lit ? shine(b.uid, at, hour, now) : null]);
  return json({ now, news: parseAll<News>(news[0]), you: pub(at), light });
});
