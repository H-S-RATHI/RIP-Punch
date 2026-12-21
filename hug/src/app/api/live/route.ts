/* Two Strangers: two people on Hold On at the same moment hold hands for 5 seconds, then see each other's town and word.
   Pairing uses one waiting spot, "lobby". Each poll from a waiting page either takes the stranger in the lobby (an NX
   claim on their ticket, so two people can never take the same one) or puts itself there for 10 seconds.
   Holding: each side reports how long it has been holding; the server judges "together" from both reports, so nobody
   can finish alone. A ticket is a random id per search, known only to its own page; uids never reach the other side.
   If nobody comes within 5 seconds, a few people with notifications on are invited (rate-limited both ways).
   Plain Web Request/Response and relative .ts imports, so the test can load this file directly. */
import { redis, READY, UUID } from "../../../lib/redis.ts";
import { notify } from "../../../lib/push.ts";
import { parse, placeFrom, type Place } from "../../../lib/place.ts";
import { LIVE_MS, WORDS } from "../../../lib/live.ts";

const TTL = 300; // a match is kept for 5 minutes
const LOBBY_S = 10; // the waiting spot is kept 10s after the waiting page's last poll
const INVITE_AFTER_MS = 5000; // nobody came within 5s: invite people who have notifications on
const FRESH_MS = 5000; // a side counts as holding only if it reported in the last 5s
const GONE_MS = 20000; // no word from the other side for 20s = they left (some mobile networks freeze for 5-30s)
const SLACK_MS = 300; // same tolerance as Echo Hold

type Side = Place & { t: string; uid: string; word: string; since: number; invited?: boolean };
type Match = { a: Side; b: Side; at: number };
type Grip = { s: number; seen: number; bye?: 1 }; // s = when this side started holding (server clock), 0 = not holding

const json = (d: object, status = 200) => Response.json(d, { status });
/* HGETALL comes back over REST as [field, value, field, value, …] */
const fields = (r: unknown): Record<string, string> => {
  if (!Array.isArray(r)) return (r as Record<string, string> | null) ?? {};
  const o: Record<string, string> = {};
  for (let i = 0; i + 1 < r.length; i += 2) o[r[i]] = r[i + 1];
  return o;
};

/* POST { uid, t, word?, city?, country?, ms?, bye? } → { state: "waiting" | "paired" | "done" | "gone", … }
   t = this search's ticket; ms = how long this page has been holding right now (0 = not holding); bye = leaving */
export async function POST(req: Request) {
  if (!READY) return json({ error: "Hold On is not open yet." }, 503);
  const body = await req.json().catch(() => ({}));
  const uid = String(body.uid ?? ""), t = String(body.t ?? "");
  if (!UUID.test(uid) || !UUID.test(t)) return json({ error: "bad id" }, 400);
  const now = Date.now();

  const [pair, rawLobby] = await redis(["GET", `pair:${t}`], ["GET", "lobby"]);
  let id = typeof pair === "string" ? pair : null;
  if (!id) {
    const lobby = parse<Side>(rawLobby);
    if (body.bye) {
      if (lobby?.t === t) await redis(["DEL", "lobby"]);
      return json({ state: "gone" });
    }
    const word = WORDS.includes(String(body.word)) ? String(body.word) : WORDS[0];
    const again = lobby?.t === t; // still in the spot from this page's last poll
    const me: Side = { t, uid, word, ...placeFrom(req, body), since: again ? lobby.since : now, invited: again && lobby.invited };
    if (lobby && !again && lobby.uid !== uid) {
      // take the stranger who's waiting; NX so two people can never take the same one
      const nid = crypto.randomUUID();
      const [, claimed] = await redis(
        ["SET", `live:${nid}`, JSON.stringify({ a: lobby, b: me, at: now }), "EX", TTL],
        ["SET", `pair:${lobby.t}`, nid, "EX", TTL, "NX"],
      );
      if (claimed === "OK") {
        await redis(["SET", `pair:${t}`, nid, "EX", TTL], ["DEL", "lobby"]);
        id = nid;
      }
    }
    if (!id) {
      const ask = !me.invited && now - me.since >= INVITE_AFTER_MS;
      if (ask) me.invited = true;
      await redis(["SET", "lobby", JSON.stringify(me), "EX", LOBBY_S]);
      if (ask) await invite(uid);
      return json({ state: "waiting" });
    }
  }

  const ms = Math.min(Math.max(Number(body.ms) || 0, 0), 60000);
  const grip: Grip = body.bye ? { s: 0, seen: now, bye: 1 } : { s: ms > 0 ? now - ms : 0, seen: now };
  const [rawMatch, , rawGrips] = await redis(
    ["GET", `live:${id}`],
    ["HSET", `m:${id}`, t, JSON.stringify(grip)],
    ["HGETALL", `m:${id}`],
    ["EXPIRE", `m:${id}`, TTL],
  );
  const match = parse<Match>(rawMatch);
  if (body.bye || !match) return json({ state: "gone" });
  const them = match.a.t === t ? match.b : match.a;
  const g = fields(rawGrips);
  const theirs = parse<Grip>(g[them.t]);
  // built field by field: the other side's uid and ticket never leave the server
  const reveal = { city: them.city, country: them.country, word: them.word };
  const holds = (x: Grip | null): x is Grip => !!x && !x.bye && x.s > 0 && now - x.seen < FRESH_MS;
  // together = since the later of the two presses (never before the match began); letting go starts it from zero
  const together = holds(grip) && holds(theirs) ? now - Math.max(grip.s, theirs.s, match.at) : 0;
  if (g.done || together + SLACK_MS >= LIVE_MS) {
    if (!g.done) {
      const [first] = await redis(["HSETNX", `m:${id}`, "done", now]);
      if (first === 1) await redis(["INCR", "total"]); // counts as a hold in the world total, once
    }
    return json({ state: "done", them: reveal });
  }
  const quiet = now - (theirs?.seen ?? match.at);
  return json({ state: theirs?.bye || quiet > GONE_MS ? "gone" : "paired", holding: holds(theirs), slow: quiet >= FRESH_MS, together });
}

/* Nobody came: invite up to 5 people who have notifications on. Each person gets at most one invite every 3 hours,
   and each waiting person can send invites at most once every 10 minutes. */
async function invite(uid: string) {
  const [first, who] = await redis(["SET", `invites-from:${uid}`, 1, "EX", 600, "NX"], ["SRANDMEMBER", "pushers", 6]);
  if (first !== "OK") return;
  const picks = ((who as string[] | null) ?? []).filter((x) => x !== uid).slice(0, 5);
  if (!picks.length) return;
  const free = await redis(...picks.map((x) => ["SET", `invited:${x}`, 1, "EX", 3 * 3600, "NX"]));
  const sent = Promise.all(
    picks
      .filter((_, i) => free[i] === "OK")
      .map((x) => notify(x, "A stranger is waiting for you 🟢", "Someone is on Hold On right now. Hold hands with them for 5 seconds.", { url: "/live", ttl: 60 }).catch(() => {})),
  );
  await Promise.race([sent, new Promise((r) => setTimeout(r, 3000))]); // a slow push service never holds up the page
}
