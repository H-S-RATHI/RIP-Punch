/* Echo Hold: save a finished hold. When you press, you hold along with a stranger's saved hold; when you let go, yours is
   saved for someone else, and the stranger learns that someone in your town held on with them.
   Rule: to count, you must hold at least as long as the stranger did. Let go early = nothing saved, start again.
   Only one hand of yours waits here at a time: while it does, holding again leaves no second one (so nobody has to wonder
   whether they should, and one person can't fill the queue).
   With a heartbeat (bpm) the same thing happens with saved heartbeats instead of saved hands.
   Who is "you": a random uid kept in the browser (devices linked with a /#me= link share it). Never sent to others.
   IP addresses are NOT used to recognise people: mobile networks share them between thousands of users and rotate them. */
import { redis, parse, parseAll, MONTH } from "../../../lib/redis.ts";
import { bad, json, mark, read, route, UUID } from "../../../lib/server.ts";
import { notify } from "../../../lib/push.ts";
import { pub, spot } from "../../../lib/place.ts";
import { MATCHED, write } from "../../../lib/pool.ts";
import { isBpm, MAX_MS, MIN_MS, SLACK_MS, waiting, type Echo, type News } from "../../../lib/rules.ts";

type Owner = { uid: string; ms: number; m?: string; bpm?: 1 }; // m = the saved hold exactly as it is in its pool

/* POST { uid, holdId, ms, echoId?, town?, bpm? } → { id }: your hand that is waiting here now. holdId is the hold's own id
   and makes retries safe: on a slow connection the page re-sends the same hold, and it is saved once. */
export const POST = route(async (req) => {
  const b = await read(req, "holdId");
  const echoId = b?.echoId ?? null, ms = Math.round(Number(b?.ms));
  if (!b || (echoId !== null && !(typeof echoId === "string" && UUID.test(echoId)))) return bad("bad id");
  if (!(ms >= MIN_MS)) return bad("Hold a little longer.");

  const now = Date.now(), id = String(b.holdId).toLowerCase(), at = pub(spot(req, b)), bpm = isBpm(b.bpm) ? b.bpm : undefined;
  const held = Math.min(ms, MAX_MS), k = bpm ? "beat" : "hold", key = `owner:${id}`;
  const m = JSON.stringify({ id, ...at, ms: held, at: now, m: mark(id, b.uid), bpm } satisfies Echo);
  // NX: a retry finds it there already, and nobody can take over the id of somebody else's hold
  const [claimed, rawOwner, rawDiary] = await redis(
    ["SET", key, JSON.stringify({ uid: b.uid, ms: held, m, ...(bpm && { bpm: 1 }) } satisfies Owner), "EX", MONTH, "NX"],
    ["GET", `owner:${echoId ?? "none"}`],
    ["LRANGE", `held:${b.uid}`, 0, 99],
  );
  const mine = waiting(parseAll<News>(rawDiary), k)[0];
  // ponytail: a retry that arrives while the first copy is still saving gets "ok" early; if that first copy then
  // fails, the hold is lost. Rare (needs a Redis error mid-save); add a "saved" marker if it ever shows up.
  if (claimed !== "OK") return json({ ok: true, again: true, id: mine?.id ?? id }, 201);
  const release = () => redis(["DEL", key]).catch(() => {});

  const found = parse<Owner>(rawOwner), owner = found?.uid === b.uid ? null : found; // your own hand isn't a stranger's
  if (owner && ms + SLACK_MS < Math.min(owner.ms, MAX_MS)) { await release(); return bad("You let go too early. Start again."); }

  const them = parse<Echo>(owner?.m);
  try {
    await redis(
      ...(owner || !mine ? [["INCR", "total"]] : []),
      ...(mine ? [["EXPIRE", key, 3600]] : [["ZADD", bpm ? "beats" : "pool", now, m]]),
      ...write(b.uid,
        ...(them ? [{ k, me: 1, ...pub(them), ms: held, bpm: them.bpm, at: now } satisfies News] : []),
        ...(mine ? [] : [{ k, me: 1, id, ...at, ms: held, bpm, at: now } satisfies News])),
      ...(owner ? write(owner.uid, { k: owner.bpm ? "beat" : "hold", id: echoId as string, ...at, ms: held, at: now }) : []),
      ...(owner?.m ? [["ZADD", owner.bpm ? "beats" : "pool", "XX", MATCHED + now, owner.m]] : []), // to the back of the queue
    );
  } catch (e) {
    await release(); // so the page's retry can save it
    throw e;
  }
  if (owner) {
    const town = at.city === "somewhere" ? "somewhere in the world" : `in ${at.city}`;
    await notify(owner.uid, owner.bpm
      ? { title: "Someone felt your heartbeat", body: `A stranger ${town} held on to your heartbeat.`, url: "/heart" }
      : { title: "Someone held on with you", body: `A stranger ${town} matched your hold.`, url: "/" });
  }
  return json({ ok: true, id: mine?.id ?? id }, 201);
}, 60);
