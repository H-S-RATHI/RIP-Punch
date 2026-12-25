/* The Unbroken Hug: one hug for the whole world, passed from stranger to stranger. It lives as long as someone holds it
   at least every 24 hours. When nobody does, it breaks for everyone, and the next person to hold starts a new one.
   Keys: hug (hash: this hug), hug:tail (its last 200 towns), hug:<n>:who / :lands (sets: people, countries), hug:past
   (hugs that broke). Nothing has to run on a timer: a hug is broken when its last hold is too old. */
import { redis, fields, parse, parseAll } from "./redis.ts";
import { mark } from "./server.ts";
import { write } from "./pool.ts";
import { HUG_LIFE_MS, type Hug, type News, type Stop } from "./rules.ts";
import { pub, type Spot } from "./place.ts";

export const alive = (h: { last: number; people: number }, now = Date.now()) => h.people > 0 && now - h.last < HUG_LIFE_MS;
export function toHug(raw: unknown): (Hug & { uid: string }) | null {
  const h = fields(raw), n = (k: string) => Number(h[k] ?? 0);
  return h.n ? { n: n("n"), start: n("start"), last: n("last"), people: n("people"), lands: n("lands"), holds: n("holds"), city: h.city ?? "", country: h.country ?? "", uid: h.uid ?? "", ...(h.was === "" && { back: 1 as const }) } : null;
}

/* how it was before the one who has it now: so they can give it back. p, l = they were a new person, from a new country */
type Was = { city: string; country: string; uid: string; p: number; l: string };

/* Pass the hug to this person, and tell whoever had it. from = the hug as it was just before (whose arms it came from), or
   null if they started it; people = how many have held it now. */
export async function pass(uid: string, at: Spot, now = Date.now(), tell = true): Promise<{ from: (Hug & { uid: string }) | null; people: number }> {
  let h = toHug((await redis(["HGETALL", "hug"]))[0]);
  let from = h && alive(h, now) ? h : null;
  if (!from) {
    const n = (h?.n ?? 0) + 1;
    const [won] = await redis(["SET", `hug:new:${n}`, 1, "EX", 10, "NX"]); // two people at once: only one starts it
    if (won === "OK") {
      await redis(
        ...(h?.people ? [
          ["LPUSH", "hug:past", JSON.stringify({ n: h.n, start: h.start, end: h.last + HUG_LIFE_MS, people: h.people, lands: h.lands })],
          ["LTRIM", "hug:past", 0, 49],
          ...["who", "lands"].map((x) => ["EXPIRE", `hug:${h!.n}:${x}`, 7 * 86400]),
        ] : []),
        ["DEL", "hug:tail"],
        ["HSET", "hug", "n", n, "start", now, "last", now, "people", 0, "lands", 0, "holds", 0, "city", "", "country", "", "uid", ""],
      );
      h = { n, start: now, last: now, people: 0, lands: 0, holds: 0, city: "", country: "", uid: "" };
    } else {
      await new Promise((r) => setTimeout(r, 400));
      h = from = toHug((await redis(["HGETALL", "hug"]))[0]);
      if (!h || h.n !== n) throw new Error("the new hug isn't there yet"); // the page tries again by itself
    }
  }
  const key = `hug:${h!.n}`;
  const [newPerson, newLand] = await redis(
    ["SADD", `${key}:who`, mark(key, uid)],
    ["SADD", `${key}:lands`, at.country || "?"],
    ["LPUSH", "hug:tail", JSON.stringify([at.city, at.country, at.lat ?? null, at.lon ?? null, now])],
    ["HSET", "hug", "last", now, "city", at.city, "country", at.country, "uid", uid],
    ["HINCRBY", "hug", "holds", 1],
  );
  const was: Was = { city: h!.city, country: h!.country, uid: h!.uid, p: newPerson === 1 ? 1 : 0, l: newLand === 1 ? at.country : "" };
  const [people] = await redis(
    ["HINCRBY", "hug", "people", was.p],
    ["HSET", "hug", "was", JSON.stringify(was)],
    ...(was.l ? [["HINCRBY", "hug", "lands", 1]] : []),
    ...((h!.holds + 1) % 50 === 0 ? [["LTRIM", "hug:tail", 0, 199]] : []),
    ...write(uid, { k: "hug", me: 1, city: from?.city ?? "", country: from?.country ?? "", at: now }),
    ...(tell && from?.uid && from.uid !== uid ? write(from.uid, { k: "hug", ...pub(at), at: now }) : []),
  );
  return { from, people: Number(people) };
}

/* Changed their mind: the hug goes back to whoever they took it from, who is told (or there is none, if they had just
   started it). Only while it's still with them. They did hold it, so its 24 hours go on from their hold: giving it back
   never breaks it.
   ponytail: someone taking it in the same tenth of a second would lose it again; a Lua script if that ever happens */
export async function giveBack(uid: string, now = Date.now()): Promise<boolean> {
  const [raw, tail, top] = await redis(["HGETALL", "hug"], ["LRANGE", "hug:tail", 1, -1], ["LRANGE", `held:${uid}`, 0, 0]);
  const h = fields(raw), key = `hug:${h.n}`, before = parseAll<Stop>(tail), [did] = parseAll<News>(top);
  if (h.uid !== uid) return did?.k === "hug" && !!did.me && !!did.back; // done already: a slow connection sent it twice
  // no note of how it was (it had come back to them, or it's older than the notes): then from the towns it has been in
  const was = parse<Was>(h.was) ?? { city: before[0]?.[0] ?? "", country: before[0]?.[1] ?? "", uid: "", p: Number(h.holds) <= Number(h.people) ? 1 : 0, l: before.some((s) => s[1] === h.country) ? "" : h.country };
  await redis(
    ["HSET", "hug", "city", was.city, "country", was.country, "uid", was.uid, "was", ""],
    ["HINCRBY", "hug", "holds", -1],
    ...(was.p ? [["HINCRBY", "hug", "people", -1], ["SREM", `${key}:who`, mark(key, uid)]] : []),
    ...(was.l ? [["HINCRBY", "hug", "lands", -1], ["SREM", `${key}:lands`, was.l]] : []),
    ["LPOP", "hug:tail"], ["DEL", `hugged:${uid}`],
    ...write(uid, { k: "hug", me: 1, back: 1, city: was.city, country: was.country, at: now }),
    ...(was.uid ? write(was.uid, { k: "hug", back: 1, city: h.city, country: h.country, at: now }) : []),
  );
  return true;
}
