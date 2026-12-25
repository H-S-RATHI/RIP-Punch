/* The 3AM Sky: everyone with Hold On open at night (22:00 to 5:00 on their own clock) is a light.
   sky = a sorted set, one member per light, score = last seen. light:<id> → [uid, city, country], so warmth can reach its
   person, and the one who sent it can remember where it went.
   A light's id lasts one night (noon to noon, their time), so nobody can follow a person from night to night. */
import { parse, redis } from "./redis.ts";
import { mark } from "./server.ts";
import type { Spot } from "./place.ts";

/* [id, city, country, lat, lon, minutes their clock is ahead of UTC] */
export type Light = [string, string, string, number, number, number];

export function lightOf(uid: string, hour: number, now: number) {
  const utc = new Date(now);
  // hour carries minutes as a fraction; offset rounded to a quarter of an hour, between -12 and +14 hours
  let off = Math.round((hour * 60 - utc.getUTCHours() * 60 - utc.getUTCMinutes()) / 15) * 15;
  if (off > 840) off -= 1440;
  if (off < -720) off += 1440;
  const night = Math.floor((now + off * 60e3 - 12 * 3600e3) / 86400e3);
  return { id: mark(`night ${night}`, uid), off };
}

export async function shine(uid: string, at: Spot, hour: number, now: number): Promise<string> {
  const { id, off } = lightOf(uid, hour, now);
  const light: Light = [id, at.city, at.country, at.lat ?? 0, at.lon ?? off / 4, off]; // no town: their clock tells their longitude
  const [added] = await redis(["ZADD", "sky", now, JSON.stringify(light)]);
  if (added === 1) await redis(["SET", `light:${id}`, JSON.stringify([uid, at.city, at.country]), "EX", 2 * 86400]);
  return id;
}

/* turn someone's light off: out of tonight's sky, and last night's */
export const nightsOf = (uid: string, now: number) => { const day = Math.floor(now / 86400e3); return [-2, -1, 0, 1].map((d) => mark(`night ${day + d}`, uid)); };
export async function dim(uid: string, now: number) {
  const ids = nightsOf(uid, now), all = (await redis(["ZRANGE", "sky", 0, -1]))[0] as string[];
  const gone = all.filter((s) => ids.includes(parse<Light>(s)?.[0] ?? ""));
  await redis(...(gone.length ? [["ZREM", "sky", ...gone]] : []), ["DEL", ...ids.map((n) => `light:${n}`)]);
}
