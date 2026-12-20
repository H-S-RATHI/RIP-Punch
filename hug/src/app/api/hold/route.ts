/* Echo Hold. Every hold is saved as an "echo". When you press, you hold along with a stranger's echo;
   when you let go, your hold becomes an echo for someone else, and that stranger later sees
   "someone in <your city> held on with you".
   Storage: Upstash Redis over REST (no SDK). Vercel Marketplace → Upstash sets KV_REST_API_URL / KV_REST_API_TOKEN.
   Visitors are anonymous: a random uid kept in their browser. Uids are never sent back to other people. */
/* plain Web Request/Response: no Next import, so the test can load this file directly */

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
const KEEP = 1000; // ponytail: random pick from the newest 1000 echoes; weight by region/time if it feels samey
const MIN_MS = 3000, MAX_MS = 60 * 60 * 1000;
const MONTH = 30 * 86400;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* net = short hash of the IP, so your other devices/browsers on the same connection count as you too */
type Echo = { id: string; uid: string; net?: string; city: string; country: string; ms: number; at: number };
export type PublicEcho = Omit<Echo, "uid" | "net">;
export type HeldBy = { city: string; country: string; ms: number; at: number };

async function redis(...cmds: (string | number)[][]): Promise<unknown[]> {
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(cmds),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return ((await r.json()) as { result: unknown }[]).map((x) => x.result);
}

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
// ponytail: same-IP = same person; people sharing wifi won't meet each other. Fine while the app is small.
const net = async (req: Request) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`hold-on:${ip(req)}`))).toString("hex").slice(0, 16);

/* GET ?uid=…  → a stranger's echo to hold with, the world total, and who held with you lately */
export async function GET(req: Request) {
  if (!URL_ || !TOKEN) return closed();
  const uid = new URL(req.url).searchParams.get("uid") ?? "";
  if (!UUID.test(uid)) return bad("bad uid");

  const [len, total, held] = await redis(["LLEN", "echoes"], ["GET", "total"], ["LRANGE", `held:${uid}`, 0, 19]);
  const mine = await net(req);
  let echo: PublicEcho | null = null;
  // a few random tries to skip your own echoes (this browser, or another device on your connection)
  for (let i = 0; i < 3 && Number(len) > 0 && !echo; i++) {
    const [raw] = await redis(["LINDEX", "echoes", Math.floor(Math.random() * Number(len))]);
    const e = raw ? (JSON.parse(raw as string) as Echo) : null;
    if (e && e.uid !== uid && e.net !== mine) { const { uid: _u, net: _n, ...pub } = e; echo = pub; }
  }
  return Response.json({
    echo,
    total: Number(total ?? 0),
    heldBy: (held as string[]).map((s) => JSON.parse(s) as HeldBy),
  });
}

/* POST { uid, ms, echoId? } → save your hold as a new echo, and tell the echo's owner you held with them */
export async function POST(req: Request) {
  if (!URL_ || !TOKEN) return closed();
  const body = await req.json().catch(() => ({}));
  const uid = String(body.uid ?? "");
  const ms = Math.round(Number(body.ms));
  const echoId = body.echoId == null ? null : String(body.echoId);
  if (!UUID.test(uid) || (echoId && !UUID.test(echoId))) return bad("bad id");
  if (!Number.isFinite(ms) || ms < MIN_MS) return bad("Hold a little longer.");

  const [first] = await redis(["SET", `rl:${ip(req)}`, 1, "EX", 3, "NX"]);
  if (first !== "OK") return bad("Slow down a little.", 429);

  const where = placeFrom(req, body);
  const echo: Echo = { id: crypto.randomUUID(), uid, net: await net(req), ...where, ms: Math.min(ms, MAX_MS), at: Date.now() };
  const [, , , , owner] = await redis(
    ["LPUSH", "echoes", JSON.stringify(echo)],
    ["LTRIM", "echoes", 0, KEEP - 1],
    ["SET", `owner:${echo.id}`, uid, "EX", MONTH],
    ["INCR", "total"],
    ["GET", echoId ? `owner:${echoId}` : "owner:none"],
  );
  if (typeof owner === "string" && owner !== uid) {
    const note: HeldBy = { ...where, ms: echo.ms, at: echo.at };
    await redis(["LPUSH", `held:${owner}`, JSON.stringify(note)], ["LTRIM", `held:${owner}`, 0, 49], ["EXPIRE", `held:${owner}`, MONTH]);
  }
  return Response.json({ ok: true }, { status: 201 });
}
