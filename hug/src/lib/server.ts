/* What every API route shares: answers, limits, and who is asking.
   Routes use plain Web Request/Response and relative .ts imports, so the tests can load them directly. */
import { createHash } from "node:crypto";
import { Full, READY } from "./redis.ts";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const json = (d: object, status = 200, headers?: HeadersInit) => Response.json(d, { status, headers });
export const bad = (error: string, status = 400) => json({ error }, status);

/* Answers that are the same for everybody are kept at Vercel's edge for 8 seconds and in this server's memory for 4: however
   many people are here, in however many parts of the world, the database is asked only once every few seconds. Short
   enough that two people testing together see each other's holds. */
export const kept = new Map<string, { at: number; d: object }>();
export async function shared(key: string, make: () => Promise<object>) {
  let m = kept.get(key);
  if (!m || Date.now() - m.at > 4000) kept.set(key, (m = { at: Date.now(), d: await make() }));
  return json(m.d, 200, { "Cache-Control": "public, max-age=0, s-maxage=8" });
}

/* A public mark that lets a browser recognise its own things in a shared list, without ever showing who made them:
   the uid is random, the mark is salted with the thing's own id, so nobody else can link or reverse it.
   Same formula in client.ts. */
export const mark = (salt: string | number, uid: string) => createHash("sha256").update(`${salt}:${uid.toLowerCase()}`).digest("hex").slice(0, 12);

/* Requests per minute per network, counted in this server's memory (no database commands).
   Generous on purpose: one mobile-network address can be shared by thousands of people.
   ponytail: each server instance counts for itself; add a Vercel Firewall rate-limit rule if someone attacks for real */
const seen = new Map<string, number>();
let minute = 0;
export function tooMany(req: Request, what: string, perMin: number) {
  const now = Math.floor(Date.now() / 60000);
  if (now !== minute) { seen.clear(); minute = now; }
  const key = `${what} ${req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local"}`;
  const n = (seen.get(key) ?? 0) + 1;
  seen.set(key, n);
  return n > perMin;
}

/* Wraps a route: not open yet, too many requests, the month's quota used up, or a crash → a clear answer, never a blank 500 */
export const route = (fn: (req: Request) => Promise<Response>, perMin = 600) => async (req: Request): Promise<Response> => {
  if (!READY) return bad("Hold On is not open yet.", 503);
  if (tooMany(req, new URL(req.url).pathname, perMin)) return bad("Lots of holds from your network right now. Try again in a minute.", 429);
  try {
    return await fn(req);
  } catch (e) {
    if (e instanceof Full) return json({ error: "So many people are holding on that Hold On needs a rest.", full: true }, 503);
    console.error(e);
    return bad("Something went wrong on our side.", 500);
  }
};

/* the JSON body, or null when the uid (and any other ids named) aren't real ids */
export async function read(req: Request, ...ids: string[]): Promise<(Record<string, unknown> & { uid: string }) | null> {
  const b = await req.json().catch(() => null);
  return b && typeof b === "object" && ["uid", ...ids].every((k) => typeof b[k] === "string" && UUID.test(b[k])) ? b : null;
}
