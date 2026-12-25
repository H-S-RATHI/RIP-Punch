/* The Unbroken Hug: one hug for the whole world, passed from stranger to stranger. It lives as long as someone holds it
   at least every 24 hours. When nobody does, it breaks for everyone, and the next person to hold starts a new one.
   Keys: hug (hash: this hug), hug:tail (its last 200 towns), hug:<n>:who / :lands (sets: people, countries), hug:past
   (hugs that broke). Nothing has to run on a timer: a hug is broken when its last hold is too old. */
import { redis, fields } from "./redis.ts";
import { mark } from "./server.ts";
import { HUG_LIFE_MS, type Hug } from "./rules.ts";
import type { Spot } from "./place.ts";

export const alive = (h: { last: number }, now = Date.now()) => now - h.last < HUG_LIFE_MS;
export function toHug(raw: unknown): (Hug & { uid: string }) | null {
  const h = fields(raw), n = (k: string) => Number(h[k] ?? 0);
  return h.n ? { n: n("n"), start: n("start"), last: n("last"), people: n("people"), lands: n("lands"), holds: n("holds"), city: h.city ?? "", country: h.country ?? "", uid: h.uid ?? "" } : null;
}

/* Pass the hug to this person. from = the hug as it was just before (whose arms it came from), or null if they started it;
   people = how many have held it now. */
export async function pass(uid: string, at: Spot, now = Date.now()): Promise<{ from: (Hug & { uid: string }) | null; people: number }> {
  let h = toHug((await redis(["HGETALL", "hug"]))[0]);
  let from = h && alive(h, now) ? h : null;
  if (!from) {
    const n = (h?.n ?? 0) + 1;
    const [won] = await redis(["SET", `hug:new:${n}`, 1, "EX", 10, "NX"]); // two people at once: only one starts it
    if (won === "OK") {
      await redis(
        ...(h ? [
          ["LPUSH", "hug:past", JSON.stringify({ n: h.n, start: h.start, end: h.last + HUG_LIFE_MS, people: h.people, lands: h.lands })],
          ["LTRIM", "hug:past", 0, 49],
          ...["who", "lands"].map((k) => ["EXPIRE", `hug:${h!.n}:${k}`, 7 * 86400]),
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
  const [people] = await redis(
    ["HINCRBY", "hug", "people", newPerson === 1 ? 1 : 0],
    ...(newLand === 1 && at.country ? [["HINCRBY", "hug", "lands", 1]] : []),
    ...((h!.holds + 1) % 50 === 0 ? [["LTRIM", "hug:tail", 0, 199]] : []),
  );
  return { from, people: Number(people) };
}
