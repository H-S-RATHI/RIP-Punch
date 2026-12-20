/* Echo Hold. Every hold is saved as an "echo". When you press, you hold along with a stranger's echo;
   when you let go, your hold becomes an echo for someone else, and that stranger later sees
   "someone in <your city> held on with you".
   Rule: to count, you must hold at least as long as the stranger did. Let go early = nothing saved, start again.
   Visitors are anonymous: a random uid kept in their browser. Uids are never sent back to other people. */
/* plain Web Request/Response and relative .ts imports, so the test can load this file directly */
import { redis, READY, MONTH, UUID } from "../../../lib/redis.ts";
import { notify } from "../../../lib/push.ts";

const KEEP = 1000; // ponytail: random pick from the newest 1000 echoes; weight by region/time if it feels samey
const MIN_MS = 1000;
const MAX_MS = 5 * 60 * 1000; // longest challenge a stranger can be asked to match; longer holds are saved as 5:00
const SLACK_MS = 300; // tolerance for timer/network jitter when matching a stranger's time

/* net = short hash of the IP, so your other devices/browsers on the same connection count as you too */
type Echo = { id: string; uid: string; net?: string; city: string; country: string; ms: number; at: number };
export type PublicEcho = Omit<Echo, "uid" | "net">;
export type HeldBy = { city: string; country: string; ms: number; at: number };

const closed = () => Response.json({ error: "Hold On is not open yet." }, { status: 503 });
const bad = (error: string, status = 400) => Response.json({ error }, { status });
/* Vercel adds these headers for free; locally they're missing and we say "somewhere". */
const place = (req: Request) => ({
  city: decodeURIComponent(req.headers.get("x-vercel-ip-city") ?? "").slice(0, 60) || "somewhere",
  country: (req.headers.get("x-vercel-ip-country") ?? "").slice(0, 2),
});
/* city the browser found (when location is allowed); anything odd falls back to the connection's city */
const placeFrom = (req: Request, body: { city?: unknown; country?: unknown }) => {
  const city = typeof body.city === "string" ? body.city.normalize().trim() : "";
  const country = typeof body.country === "string" ? body.country : "";
  return /^[\p{L}\p{M} .'’-]{1,60}$/u.test(city) && /^[A-Z]{2}$/.test(country) ? { city, country } : place(req);
};
const ip = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
/* The stable part of an address. IPv6 devices (Windows, phones, Jio…) rotate the last 64 bits every few hours,
   so we use the first 64 bits (the home/phone's own block). IPv4 is used whole. */
export const ipBlock = (a: string) => {
  if (!a.includes(":")) return a;
  if (a.includes(".")) return a.slice(a.lastIndexOf(":") + 1); // ::ffff:1.2.3.4 is really IPv4
  const [h, t] = a.split("::");
  const head = h ? h.split(":") : [], tail = t ? t.split(":") : [];
  const full = t === undefined ? head : [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail];
  return full.slice(0, 4).map((x) => parseInt(x || "0", 16).toString(16)).join(":") + "::/64";
};
// ponytail: same connection = same person; people sharing wifi/one mobile block won't meet each other. Fine while small.
const net = async (req: Request) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`hold-on:${ipBlock(ip(req))}`))).toString("hex").slice(0, 16);

/* GET ?uid=…  → a stranger's echo to hold with, the world total, and who held with you lately */
export async function GET(req: Request) {
  if (!READY) return closed();
  const uid = new URL(req.url).searchParams.get("uid") ?? "";
  if (!UUID.test(uid)) return bad("bad uid");

  const [len, total, held] = await redis(["LLEN", "echoes"], ["GET", "total"], ["LRANGE", `held:${uid}`, 0, 19]);
  const mine = await net(req);
  let echo: PublicEcho | null = null;
  // a few random tries to skip your own echoes (this browser, or another device on your connection)
  for (let i = 0; i < 3 && Number(len) > 0 && !echo; i++) {
    const [raw] = await redis(["LINDEX", "echoes", Math.floor(Math.random() * Number(len))]);
    const e = raw ? (JSON.parse(raw as string) as Echo) : null;
    if (e && e.uid !== uid && e.net !== mine && e.ms <= MAX_MS) { const { uid: _u, net: _n, ...pub } = e; echo = pub; }
  }
  return Response.json({
    echo,
    total: Number(total ?? 0),
    heldBy: (held as string[]).map((s) => JSON.parse(s) as HeldBy),
  });
}

/* owner:<id> is JSON {uid, ms}; holds saved before the matching rule stored just the uid */
const parseOwner = (raw: unknown): { uid: string; ms: number } | null => {
  if (typeof raw !== "string") return null;
  if (UUID.test(raw)) return { uid: raw, ms: 0 };
  try { const o = JSON.parse(raw); return typeof o?.uid === "string" ? { uid: o.uid, ms: Number(o.ms) || 0 } : null; } catch { return null; }
};

/* POST { uid, ms, echoId? } → save your hold as a new echo, and tell the echo's owner you held with them */
export async function POST(req: Request) {
  if (!READY) return closed();
  const body = await req.json().catch(() => ({}));
  const uid = String(body.uid ?? "");
  const ms = Math.round(Number(body.ms));
  const echoId = body.echoId == null ? null : String(body.echoId);
  if (!UUID.test(uid) || (echoId && !UUID.test(echoId))) return bad("bad id");
  if (!Number.isFinite(ms) || ms < MIN_MS) return bad("Hold a little longer.");

  // owner:<echoId> = who made that echo and how long they held
  const [rawOwner] = echoId ? await redis(["GET", `owner:${echoId}`]) : [null];
  const owner = parseOwner(rawOwner);
  if (owner && ms + SLACK_MS < owner.ms) return bad("You let go too early. Start again.");

  const [first] = await redis(["SET", `rl:${ip(req)}`, 1, "EX", 3, "NX"]);
  if (first !== "OK") return bad("Slow down a little.", 429);

  const where = placeFrom(req, body);
  const echo: Echo = { id: crypto.randomUUID(), uid, net: await net(req), ...where, ms: Math.min(ms, MAX_MS), at: Date.now() };
  await redis(
    ["LPUSH", "echoes", JSON.stringify(echo)],
    ["LTRIM", "echoes", 0, KEEP - 1],
    ["SET", `owner:${echo.id}`, JSON.stringify({ uid, ms: echo.ms }), "EX", MONTH],
    ["INCR", "total"],
  );
  if (owner && owner.uid !== uid) {
    const note: HeldBy = { ...where, ms: echo.ms, at: echo.at };
    const h = `held:${owner.uid}`;
    await redis(["LPUSH", h, JSON.stringify(note)], ["LTRIM", h, 0, 49], ["EXPIRE", h, MONTH]);
    const town = where.city === "somewhere" ? "somewhere in the world" : where.city;
    // a failed notification must never lose the hold itself
    await notify(owner.uid, "Someone held on with you 🧡", `A stranger in ${town} matched your hold.`).catch(() => {});
  }
  return Response.json({ ok: true }, { status: 201 });
}
