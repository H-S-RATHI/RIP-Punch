/* Two Strangers and the Heartbeat Handshake: two people who are here at the same moment hold on together for 5 seconds,
   then see each other's town and word (or heartbeat).
   Pairing uses one waiting spot per kind, "lobby:hand" and "lobby:heart". Each poll from a waiting page either takes the
   stranger in the spot (an NX claim on their ticket, so two people can never take the same one) or keeps itself there.
   Holding: each side reports how long it has been holding; the server judges "together" from both reports, so nobody
   can finish alone. A ticket (t) is a random id per search, known only to its own page; the other side only ever sees a
   mark of it (o), enough to read that side's grip but not to write it. uids never reach the other side.
   If nobody comes within 5 seconds, people who are standing in line are told (they asked to be), then a few others with
   notifications on (rate-limited both ways). The line: "line:hand" and "line:heart", uid → since when, for a day at most.
   Two people holding on together also carry the world's one hug (lib/hug.ts). */
import { redis, parse } from "../../../lib/redis.ts";
import { bad, json, mark, read, route, UUID } from "../../../lib/server.ts";
import { ask, invite } from "../../../lib/push.ts";
import { write } from "../../../lib/pool.ts";
import { pub, spot, type Spot } from "../../../lib/place.ts";
import { pass } from "../../../lib/hug.ts";
import { isBpm, LINE_MS, MAX_MS, SLACK_MS, WORDS, type News } from "../../../lib/rules.ts";

const TTL = 300; // a match is kept for 5 minutes
const LOBBY_S = 15; // the waiting spot is kept 15s after it was last refreshed…
const REFRESH_MS = 5000; // …and is refreshed only every 5s or more, so waiting stays cheap
const INVITE_AFTER_MS = 5000; // nobody came within 5s: ask people who have notifications on
const FRESH_MS = 6000; // a side counts as holding only if it reported in the last 6s
const GONE_MS = 20000; // no word from the other side for 20s = they left (some mobile networks freeze for 5-30s)

export type Waiting = Spot & { t: string; uid: string; since: number; seen: number; word: string; bpm?: number; invited?: boolean; called?: number }; // called = how many who stood in line have been told
type Match = { heart: boolean; a: Waiting; b: Waiting; at: number };
type Grip = { s: number; seen: number; bye?: 1 }; // s = when this side started holding (server clock), 0 = not holding

/* POST { uid, t, kind: "hand" | "heart", word?, bpm?, town?, ms?, m?, o?, bye? } → { state: "waiting" | "paired" | "done" | "gone", … }
   ms = how long this page has been holding right now (0 = not holding); m + o = the match, as told by the first "paired" answer
   POST { uid, kind, line: true | false } → stand in line, or leave it */
export const POST = route(async (req) => {
  const body = await read(req);
  if (body && typeof body.line === "boolean") {
    const key = body.kind === "heart" ? "line:heart" : "line:hand", now = Date.now(), at = pub(spot(req, body));
    await redis(body.line ? ["ZADD", key, now, body.uid] : ["ZREM", key, body.uid], ...write(body.uid, { k: "live", me: 1, line: body.line ? 1 : 0, ...(body.kind === "heart" && { heart: 1 }), ...at, at: now }));
    return json({ ok: true, at: now });
  }
  const b = body && typeof body.t === "string" && UUID.test(body.t) ? body : null;
  if (!b) return bad("bad id");
  const t = b.t as string, now = Date.now(), heart = b.kind === "heart", lobby = heart ? "lobby:heart" : "lobby:hand";
  if (heart && !b.bye && !isBpm(b.bpm)) return bad("no heartbeat");
  let m = typeof b.m === "string" && UUID.test(b.m) ? b.m : null;
  // leaving is remembered for a minute: on a slow network a poll sent before it can arrive after it, and would put this
  // person back in the waiting spot when nobody is there any more
  if (b.bye) await redis(["SET", `gone:${t}`, 1, "EX", 60]);

  if (!m) {
    const [[pair, raw, left]] = (await redis(["MGET", `pair:${t}`, lobby, `gone:${t}`])) as [unknown[]];
    const there = parse<Waiting>(raw), mine = there?.t === t;
    m = typeof pair === "string" ? pair : null;
    if (!m && left) {
      if (mine) await redis(["DEL", lobby]);
      return json({ state: "gone" });
    }
    if (!m) {
      const me: Waiting = {
        t, uid: b.uid, ...spot(req, b), since: mine ? there.since : now, seen: now, invited: mine && there.invited, called: mine ? there.called : 0,
        word: WORDS.includes(String(b.word)) ? String(b.word) : WORDS[0], ...(heart && { bpm: b.bpm as number }),
      };
      if (there && !mine && there.uid !== b.uid) {
        // take the stranger who's waiting; NX so two people can never take the same one
        const id = crypto.randomUUID();
        const [, claimed] = await redis(
          ["SET", `live:${id}`, JSON.stringify({ heart, a: there, b: me, at: now } satisfies Match), "EX", TTL],
          ["SET", `pair:${there.t}`, id, "EX", TTL, "NX"],
        );
        if (claimed === "OK") {
          await redis(["SET", `pair:${t}`, id, "EX", TTL], ["DEL", lobby]);
          m = id;
        }
      }
      if (!m) {
        const asks = !me.invited && now - me.since >= INVITE_AFTER_MS;
        if (asks) me.invited = true;
        if (asks || !mine || now - there.seen >= REFRESH_MS) await redis(["SET", lobby, JSON.stringify(me), "EX", LOBBY_S]);
        if (asks && (me.called = await call(b.uid, heart))) await redis(["SET", lobby, JSON.stringify(me), "EX", LOBBY_S]);
        return json({ state: "waiting", called: me.called });
      }
    }
  }

  const held = Math.min(Math.max(Number(b.ms) || 0, 0), 60000);
  const bye: Grip = { s: 0, seen: now, bye: 1 }, grip: Grip = b.bye ? bye : { s: held > 0 ? now - held : 0, seen: now };
  const save = (g: Grip) => ["SET", `grip:${m}:${mark(m!, t)}`, JSON.stringify(g), "EX", 60];
  const o = typeof b.o === "string" && /^[0-9a-f]{12}$/.test(b.o) ? b.o : "none";
  const [[rawMatch, rawTheirs, done, left]] = (await redis(["MGET", `live:${m}`, `grip:${m}:${o}`, `done:${m}`, `gone:${t}`], save(grip))) as [unknown[]];
  if (left && !b.bye) await redis(save(bye)); // this poll was overtaken by its own goodbye
  const match = parse<Match>(rawMatch);
  const them = match?.a.t === t ? match.b : match?.b.t === t ? match.a : null;
  if (left || !match || !them) return json({ state: "gone" });
  const other = mark(m, them.t);
  const theirs = o === other ? parse<Grip>(rawTheirs) : null; // nobody can pass off their own grip as the other side's
  const holds = (x: Grip | null): x is Grip => !!x && !x.bye && x.s > 0 && now - x.seen < FRESH_MS;
  // together = since the later of the two presses (never before the match began); letting go starts it from zero
  const together = holds(grip) && holds(theirs) ? now - Math.max(grip.s, theirs.s, match.at) : 0;
  if (done || together + SLACK_MS >= MAX_MS) {
    if (!done) {
      const [first] = await redis(["SET", `done:${m}`, 1, "EX", TTL, "NX"]);
      // once per match: it counts as a hold in the world total, and the hug passes through both of them
      if (first === "OK") {
        const met = (x: Waiting): News => ({ k: "live", me: 1, ...(heart && { heart: 1 }), ...pub(x), word: heart ? undefined : x.word, bpm: x.bpm, at: now });
        await redis(["INCR", "total"], ["ZREM", heart ? "line:heart" : "line:hand", match.a.uid, match.b.uid], ...write(match.a.uid, met(match.b)), ...write(match.b.uid, met(match.a)));
        await pass(match.a.uid, match.a, now).then(() => pass(match.b.uid, match.b, now, false)).catch(console.error); // a knows where it went
      }
    }
    // built field by field: the other side's uid and ticket never leave the server
    return json({ state: "done", them: { ...pub(them), word: them.word, bpm: them.bpm } });
  }
  const quiet = now - (theirs?.seen ?? match.at);
  return json({
    state: theirs?.bye || quiet > GONE_MS ? "gone" : "paired",
    m, o: other, holding: holds(theirs), slow: quiet >= FRESH_MS, together, bpm: them.bpm,
  });
});

/* Nobody came: tell the ones who have stood in line the longest (at most every 15 minutes each), or if there are none, ask
   up to 5 others (at most once every 3 hours each). Each waiting person can cause this at most once every 10 minutes. */
async function call(uid: string, heart: boolean) {
  const line = heart ? "line:heart" : "line:hand", url = heart ? "/heart" : "/live";
  const [first, , queue] = await redis(["SET", `invites-from:${uid}`, 1, "EX", 600, "NX"], ["ZREMRANGEBYSCORE", line, "-inf", Date.now() - LINE_MS], ["ZRANGE", line, 0, 5]);
  if (first !== "OK") return 0;
  const body = heart ? "Someone wants to share a heartbeat with you. It takes 5 seconds." : "Someone on Hold On wants to hold hands with you for 5 seconds.";
  const told = await ask((queue as string[]).filter((x) => x !== uid), "called", 900, { title: "Someone came. It's your turn", body, url }, 60);
  if (!told) await invite(uid, 5, "invited", 3 * 3600, { title: "A stranger is here", body, url }, 60);
  return told;
}
