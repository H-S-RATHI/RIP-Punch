/* Echo Hold. Every hold is saved as an "echo". When you press, you hold along with a stranger's echo;
   when you let go, your hold becomes an echo for someone else, and that stranger later sees
   "someone in <your city> held on with you".
   Rule: to count, you must hold at least as long as the stranger did. Let go early = nothing saved, start again.
   Who is "you": a random uid kept in the browser (devices linked with a /#me= link share it). Never sent to others.
   IP addresses are NOT used to recognise people: mobile networks (Jio's NAT64, carrier NAT) share them between
   thousands of users and rotate them, so they mis-match both ways. */
/* plain Web Request/Response and relative .ts imports, so the test can load this file directly */
import { redis, READY, MONTH, UUID } from "../../../lib/redis.ts";
import { notify } from "../../../lib/push.ts";

const KEEP = 1000; // ponytail: random pick from the newest 1000 echoes; weight by region/time if it feels samey
const PICKS = 5; // random echoes looked at per visit, in one round trip, to find one that isn't yours
const MIN_MS = 1000;
const MAX_MS = 5000; // a hold counts up to 5 seconds (longer is boring); longer and older holds become 5s challenges
const SLACK_MS = 300; // tolerance for timer/network jitter when matching a stranger's time
const PER_IP_PER_MIN = 60; // generous on purpose: one mobile-network IP can be shared by thousands of people

type Echo = { id: string; uid: string; city: string; country: string; ms: number; at: number };
export type PublicEcho = Omit<Echo, "uid">;
export type HeldBy = { city: string; country: string; ms: number; at: number };
export type Place = { city: string; country: string };

const closed = () => Response.json({ error: "Hold On is not open yet." }, { status: 503 });
const bad = (error: string, status = 400) => Response.json({ error }, { status });
const parse = <T,>(s: unknown): T | null => { try { return typeof s === "string" ? (JSON.parse(s) as T) : null; } catch { return null; } };
/* Vercel adds these headers for free: a rough city from the connection. Locally they're missing: "somewhere". */
const place = (req: Request): Place => ({
  city: decodeURIComponent(req.headers.get("x-vercel-ip-city") ?? "").slice(0, 60) || "somewhere",
  country: (req.headers.get("x-vercel-ip-country") ?? "").slice(0, 2),
});
/* city the browser found (when location is allowed); anything odd falls back to the connection's city */
const placeFrom = (req: Request, body: { city?: unknown; country?: unknown }): Place => {
  const city = typeof body.city === "string" ? body.city.normalize().trim() : "";
  const country = typeof body.country === "string" ? body.country : "";
  return /^[\p{L}\p{M} .'’-]{1,60}$/u.test(city) && /^[A-Z]{2}$/.test(country) ? { city, country } : place(req);
};
const ip = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";

/* GET ?uid=…&skip=… → a stranger's echo to hold with (not one you already matched: skip = their ids),
                       the world total, who held with you, and your rough city
   GET ?uid=…&lite=1 → just the total and who held with you (the page polls this for live updates: 2 commands) */
export async function GET(req: Request) {
  if (!READY) return closed();
  const q = new URL(req.url).searchParams;
  const uid = q.get("uid") ?? "";
  if (!UUID.test(uid)) return bad("bad uid");
  const lite = q.has("lite");
  const skip = new Set((q.get("skip") ?? "").split(",").filter((s) => UUID.test(s)).slice(0, 50));

  const [total, held, len] = await redis(["GET", "total"], ["LRANGE", `held:${uid}`, 0, 19], ...(lite ? [] : [["LLEN", "echoes"]]));
  const live = {
    total: Number(total ?? 0),
    heldBy: (held as string[]).map((s) => parse<HeldBy>(s)).filter((h): h is HeldBy => h !== null),
  };
  if (lite) return Response.json(live);

  const n = Number(len);
  // a short list is read whole, so a stranger's hold is always found; a long one is sampled
  const idx = n <= PICKS ? [...Array(n).keys()] : Array.from({ length: PICKS }, () => Math.floor(Math.random() * n));
  const picks = idx.length ? await redis(...idx.map((i) => ["LINDEX", "echoes", i])) : [];
  const ok = picks.map((raw) => parse<Echo>(raw)).filter((x): x is Echo => !!x && x.uid !== uid && !skip.has(x.id));
  const e = ok[Math.floor(Math.random() * ok.length)];
  // built field by field, so nothing private (uid, or anything older versions stored) can leak
  const echo: PublicEcho | null = e ? { id: e.id, city: e.city, country: e.country, ms: Math.min(e.ms, MAX_MS), at: e.at } : null;
  return Response.json({ ...live, echo, you: place(req) });
}

/* owner:<id> is JSON {uid, ms}; holds saved before the matching rule stored just the uid */
const parseOwner = (raw: unknown): { uid: string; ms: number } | null => {
  if (typeof raw !== "string") return null;
  if (UUID.test(raw)) return { uid: raw, ms: 0 };
  const o = parse<{ uid?: unknown; ms?: unknown }>(raw);
  return typeof o?.uid === "string" ? { uid: o.uid, ms: Number(o.ms) || 0 } : null;
};

/* POST { uid, ms, echoId?, holdId?, city?, country? } → save your hold as a new echo, tell the echo's owner.
   holdId makes retries safe: on a slow connection the page re-sends the same hold, and it is saved once. */
export async function POST(req: Request) {
  if (!READY) return closed();
  const body = await req.json().catch(() => ({}));
  const uid = String(body.uid ?? "");
  const ms = Math.round(Number(body.ms));
  const echoId = body.echoId == null ? null : String(body.echoId);
  const holdId = body.holdId == null ? null : String(body.holdId);
  if (!UUID.test(uid) || (echoId && !UUID.test(echoId)) || (holdId && !UUID.test(holdId))) return bad("bad id");
  if (!Number.isFinite(ms) || ms < MIN_MS) return bad("Hold a little longer.");

  // one round trip: who made that echo, the per-network limit, and "is this a retry of a hold we already saved?"
  const bucket = `rl:${ip(req)}:${Math.floor(Date.now() / 60000)}`;
  const claim = holdId ? `hold:${holdId}` : null;
  const [rawOwner, count, , claimed] = await redis(
    ["GET", echoId ? `owner:${echoId}` : "owner:none"],
    ["INCR", bucket],
    ["EXPIRE", bucket, 120],
    ...(claim ? [["SET", claim, 1, "EX", 3600, "NX"]] : []),
  );
  // ponytail: a retry that arrives while the first copy is still saving gets "ok" early; if that first copy then
  // fails, the hold is lost. Rare (needs a Redis error mid-save); add a "saved" marker if it ever shows up.
  if (claim && claimed !== "OK") return Response.json({ ok: true, again: true }, { status: 201 });
  const release = async () => { if (claim) await redis(["DEL", claim]).catch(() => {}); };

  const owner = parseOwner(rawOwner);
  if (owner && ms + SLACK_MS < Math.min(owner.ms, MAX_MS)) { await release(); return bad("You let go too early. Start again."); }
  if (Number(count) > PER_IP_PER_MIN) { await release(); return bad("Lots of holds from your network right now. Try again in a minute.", 429); }

  const where = placeFrom(req, body);
  const echo: Echo = { id: crypto.randomUUID(), uid, ...where, ms: Math.min(ms, MAX_MS), at: Date.now() };
  const tell = owner && owner.uid !== uid ? owner.uid : null;
  const note: HeldBy = { ...where, ms: echo.ms, at: echo.at };
  try {
    await redis(
      ["LPUSH", "echoes", JSON.stringify(echo)],
      ["LTRIM", "echoes", 0, KEEP - 1],
      ["SET", `owner:${echo.id}`, JSON.stringify({ uid, ms: echo.ms }), "EX", MONTH],
      ["INCR", "total"],
      ...(tell ? [["LPUSH", `held:${tell}`, JSON.stringify(note)], ["LTRIM", `held:${tell}`, 0, 49], ["EXPIRE", `held:${tell}`, MONTH]] : []),
    );
  } catch (e) {
    await release(); // so the page's retry can save it
    throw e;
  }
  if (tell) {
    const town = where.city === "somewhere" ? "somewhere in the world" : `in ${where.city}`;
    // a failed or slow notification must never lose or hold up the hold itself: 3 seconds at most
    const sent = notify(tell, "Someone held on with you 🧡", `A stranger ${town} matched your hold.`).catch(() => {});
    await Promise.race([sent, new Promise((r) => setTimeout(r, 3000))]);
  }
  return Response.json({ ok: true }, { status: 201 });
}
