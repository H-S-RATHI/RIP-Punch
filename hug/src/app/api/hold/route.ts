/* Echo Hold: save a finished hold. When you press, you hold along with a stranger's saved hold; when you let go, yours is
   saved for someone else, and the stranger learns that someone in your town held on with them.
   Rule: to count, you must hold at least as long as the stranger did. Let go early = nothing saved, start again.
   With a heartbeat (bpm) the same thing happens with saved heartbeats instead of saved hands.
   Who is "you": a random uid kept in the browser (devices linked with a /#me= link share it). Never sent to others.
   IP addresses are NOT used to recognise people: mobile networks share them between thousands of users and rotate them. */
import { redis, parse, MONTH } from "../../../lib/redis.ts";
import { bad, json, mark, read, route, UUID } from "../../../lib/server.ts";
import { notify } from "../../../lib/push.ts";
import { pub, spot } from "../../../lib/place.ts";
import { MATCHED } from "../../../lib/pool.ts";
import { isBpm, MAX_MS, MIN_MS, SLACK_MS, type Echo, type News } from "../../../lib/rules.ts";

type Owner = { uid: string; ms: number; m?: string; bpm?: 1 }; // m = the saved hold exactly as it is in its pool

/* POST { uid, holdId, ms, echoId?, town?, bpm? }. holdId makes retries safe: on a slow connection the page re-sends the
   same hold, and it is saved once. */
export const POST = route(async (req) => {
  const b = await read(req, "holdId");
  const echoId = b?.echoId ?? null, ms = Math.round(Number(b?.ms));
  if (!b || (echoId !== null && !(typeof echoId === "string" && UUID.test(echoId)))) return bad("bad id");
  if (!(ms >= MIN_MS)) return bad("Hold a little longer.");

  const claim = `hold:${b.holdId}`;
  const [claimed, rawOwner] = await redis(["SET", claim, 1, "EX", 3600, "NX"], ["GET", `owner:${echoId ?? "none"}`]);
  // ponytail: a retry that arrives while the first copy is still saving gets "ok" early; if that first copy then
  // fails, the hold is lost. Rare (needs a Redis error mid-save); add a "saved" marker if it ever shows up.
  if (claimed !== "OK") return json({ ok: true, again: true }, 201);
  const release = () => redis(["DEL", claim]).catch(() => {});

  const owner = parse<Owner>(rawOwner);
  if (owner && ms + SLACK_MS < Math.min(owner.ms, MAX_MS)) { await release(); return bad("You let go too early. Start again."); }

  const now = Date.now(), id = crypto.randomUUID(), at = pub(spot(req, b)), bpm = isBpm(b.bpm) ? b.bpm : undefined;
  const held = Math.min(ms, MAX_MS);
  const m = JSON.stringify({ id, ...at, ms: held, at: now, m: mark(id, b.uid), bpm } satisfies Echo);
  const tell = owner && owner.uid !== b.uid ? owner.uid : null;
  let news: unknown;
  try {
    [, , , news] = await redis(
      ["ZADD", bpm ? "beats" : "pool", now, m],
      ["SET", `owner:${id}`, JSON.stringify({ uid: b.uid, ms: held, m, ...(bpm && { bpm: 1 }) } satisfies Owner), "EX", MONTH],
      ["INCR", "total"],
      ...(tell ? [["LPUSH", `held:${tell}`, JSON.stringify({ k: bpm ? "beat" : "hold", ...at, ms: held, at: now } satisfies News)], ["EXPIRE", `held:${tell}`, MONTH]] : []),
      ...(owner?.m ? [["ZADD", owner.bpm ? "beats" : "pool", "XX", MATCHED + now, owner.m]] : []), // to the back of the queue
    );
  } catch (e) {
    await release(); // so the page's retry can save it
    throw e;
  }
  if (tell) {
    if (Number(news) > 60) await redis(["LTRIM", `held:${tell}`, 0, 49]);
    const town = at.city === "somewhere" ? "somewhere in the world" : `in ${at.city}`;
    await notify(tell, bpm
      ? { title: "Someone felt your heartbeat", body: `A stranger ${town} held on to your heartbeat.`, url: "/heart" }
      : { title: "Someone held on with you", body: `A stranger ${town} matched your hold.`, url: "/" });
  }
  return json({ ok: true, id }, 201);
}, 60);
