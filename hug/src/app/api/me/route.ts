/* POST { uid, town?, h?, all? } → what strangers did for you: held on with you, felt your heartbeat, warmed your light or
   took the hug from you; plus your rough town. all = your whole diary too, with what you did and left here yourself (asked
   once per visit and after you hold). h = the hour on your clock: at night, being here makes you a light in the sky. */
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
  const [raw, light] = await Promise.all([redis(["LRANGE", `held:${b.uid}`, 0, b.all ? 149 : 39]), lit ? shine(b.uid, at, hour, now) : null]);
  const diary = parseAll<News>(raw[0]);
  if (diary.length === 150) await redis(["LTRIM", `held:${b.uid}`, 0, 99]);
  return json({ now, news: diary.filter((x) => !x.me).slice(0, 20), ...(b.all ? { diary } : {}), you: pub(at), light });
});
