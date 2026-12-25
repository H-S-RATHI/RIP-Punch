/* Hold On's API against an in-memory stand-in for the database. Run: pnpm test */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { createECDH, randomBytes } from "node:crypto";
import * as webpush from "web-push";
import { db, full, server, used } from "./fake-redis.ts";

const listen = (s: { listen: (p: number, f: () => void) => unknown; address: () => unknown }) =>
  new Promise<number>((ok) => s.listen(0, () => ok((s.address() as { port: number }).port)));
process.env.KV_REST_API_URL = `http://localhost:${await listen(server)}`;
process.env.KV_REST_API_TOKEN = "x";
// push: real VAPID keys, one fake push service that counts connections and one that never answers
const vapid = webpush.generateVAPIDKeys();
process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
let pushed = 0;
const pushSrv = createServer((s) => { pushed++; s.destroy(); }), silent = createServer(() => {});
const [pushPort, silentPort] = [await listen(pushSrv), await listen(silent)];
after(() => { server.close(); pushSrv.close(); silent.close(); });

const api = (name: string) => import(`../src/app/api/${name}/route.ts`);
const [world, echoes, me, hold, live, hug, sky, place, push, forget, yours, cron] = await Promise.all(["world", "echoes", "me", "hold", "live", "hug", "sky", "place", "push", "forget", "yours", "cron/[slot]"].map(api));
const { waiting, inLine } = await import("../src/lib/rules.ts");
const { MATCHED } = await import("../src/lib/pool.ts");
const { mark, kept } = await import("../src/lib/server.ts");

const id = () => crypto.randomUUID();
let net = 0; // each request comes from its own network, unless told otherwise
const LAGOS = { "x-vercel-ip-city": "Lagos", "x-vercel-ip-country": "NG", "x-vercel-ip-latitude": "6.45", "x-vercel-ip-longitude": "3.39" };
const TOKYO = { "x-vercel-ip-city": "Tokyo", "x-vercel-ip-country": "JP" }; // no coordinates: the header's city is used
type Mod = { GET: (r: Request) => Promise<Response>; POST: (r: Request) => Promise<Response> };
const GET = async (m: Mod, q = "") => (kept.clear(), await m.GET(new Request(`http://x/api${q}`, { headers: { "x-forwarded-for": `n${net++}` } }))).json();
const send = (m: Mod, body: object, from: Record<string, string> = LAGOS, ip = `n${net++}`) =>
  m.POST(new Request("http://x/api", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": ip, ...from } }));
const POST = async (m: Mod, body: object, from?: Record<string, string>) => (await send(m, body, from)).json();
const real = Date.now;
let shift = 0;
Date.now = () => real() + shift;
const later = (hours: number) => { shift += hours * 3600e3; };
const KALKA = 1268381;

const subscribe = (uid: string, device: string, port = pushPort) => {
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  const sub = { endpoint: `http://localhost:${port}/${device}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } };
  const h = (db.get(`pushes:${uid}`) as Map<string, string>) ?? new Map();
  h.set(sub.endpoint, JSON.stringify(sub));
  db.set(`pushes:${uid}`, h);
  const all = (db.get("pushers") as Set<string>) ?? new Set();
  db.set("pushers", all.add(uid));
};
const noUid = (x: unknown, ...uids: string[]) => { for (const u of uids) assert.ok(!JSON.stringify(x).includes(u), "a uid leaked"); };

test("echo hold", async () => {
  const [A, B] = [id(), id()];
  assert.deepEqual((await GET(echoes)).pool, [], "an empty world has nobody to hold with");
  assert.equal((await send(hold, { uid: A, holdId: id(), ms: 500 })).status, 400, "under 1 second");
  assert.equal((await send(hold, { uid: "nope", holdId: id(), ms: 5000 })).status, 400, "bad uid");
  assert.equal((await send(hold, { uid: A, ms: 5000 })).status, 400, "no hold id");

  // a slow connection re-sends the same hold: saved once
  const h1 = id();
  assert.equal((await send(hold, { uid: A, holdId: h1, ms: 9000 }, TOKYO)).status, 201);
  assert.equal((await send(hold, { uid: A, holdId: h1, ms: 9000 }, TOKYO)).status, 201, "a retry says ok");
  const { pool } = await GET(echoes);
  assert.equal(pool.length, 1);
  assert.deepEqual([pool[0].city, pool[0].country, pool[0].ms], ["Tokyo", "JP", 5000], "longer holds are saved as 5 seconds");
  noUid(pool, A);
  assert.equal(pool[0].m, mark(pool[0].id, A), "its maker's browser can recognise it");
  assert.equal((await GET(world)).total, 1);

  // A held 5 s: B letting go at 3 s doesn't count, nothing saved, A not told
  subscribe(A, "phone"); subscribe(A, "pc");
  assert.equal((await send(hold, { uid: B, holdId: id(), ms: 3000, echoId: pool[0].id })).status, 400, "let go too early");
  assert.equal(pushed, 0);
  assert.equal((await send(hold, { uid: B, holdId: id(), ms: 5000, echoId: pool[0].id })).status, 201, "matched");
  assert.equal(pushed, 2, "both of A's devices are told");
  const mine = await POST(me, { uid: A }, TOKYO);
  assert.deepEqual(mine.news.map((n: { k: string; city: string }) => [n.k, n.city]), [["hold", "Lagos"]]);
  assert.deepEqual(mine.you, { city: "Tokyo", country: "JP" });
  noUid(mine, B);

  // holds still waiting come before ones already matched
  const now = (await GET(echoes)).pool;
  assert.deepEqual(now.map((e: { city: string }) => e.city), ["Lagos", "Tokyo"], "B's waiting hold first, A's matched one last");
  assert.ok(+(db.get("pool") as Map<string, string>).get(JSON.stringify(now[1]))! > MATCHED);

  // a second match within 30 minutes: in the news, but no second push
  await send(hold, { uid: id(), holdId: id(), ms: 5000, echoId: pool[0].id });
  assert.equal(pushed, 2, "at most one push every 30 minutes");
  assert.equal((await POST(me, { uid: A })).news.length, 2);

  // a push service that never answers can't hold up saving a hold
  const Q = id(), q = id();
  await send(hold, { uid: Q, holdId: q, ms: 1200 });
  const theirs = (await GET(echoes)).pool.find((e: { ms: number }) => e.ms === 1200);
  subscribe(Q, "silent", silentPort);
  const t0 = real();
  assert.equal((await send(hold, { uid: id(), holdId: id(), ms: 1500, echoId: theirs.id })).status, 201);
  assert.ok(real() - t0 < 4500, `the save waited ${real() - t0} ms for a silent push service`);

  // your town: only from our own list; anything else falls back to the connection
  await send(hold, { uid: id(), holdId: id(), ms: 1000, town: KALKA });
  await send(hold, { uid: id(), holdId: id(), ms: 1001, town: "<script>", city: "Buy my coin", country: "NG" });
  const cities = (await GET(echoes)).pool.filter((e: { ms: number }) => e.ms <= 1001).map((e: { city: string }) => e.city);
  assert.deepEqual(cities, ["Kalka", "Lagos"]);

  // heartbeats have their own pool, and a normal hold never gets one
  const H = id();
  await send(hold, { uid: H, holdId: id(), ms: 5000, bpm: 72 });
  await send(hold, { uid: H, holdId: id(), ms: 5000, bpm: 9999 });
  const all = await GET(echoes, "?k=beats");
  assert.deepEqual(all.beats.map((e: { bpm: number }) => e.bpm), [72]);
  await send(hold, { uid: id(), holdId: id(), ms: 5000, bpm: 80, echoId: all.beats[0].id });
  assert.equal((await POST(me, { uid: H })).news[0].k, "beat");

  // one network can't flood it, but thousands can share one
  const C = id();
  for (let i = 0; i < 60; i++) await send(hold, { uid: C, holdId: id(), ms: 1 }, LAGOS, "9.9.9.9");
  assert.equal((await send(hold, { uid: C, holdId: id(), ms: 2000 }, LAGOS, "9.9.9.9")).status, 429);
});

test("your hand waits: only one, you can see it, and take it back", async () => {
  const saved = new Map(db); db.clear();
  const [A, B, h1] = [id(), id(), id()], diary = async (uid: string) => (await POST(me, { uid, all: true })).diary;
  const pool = async () => (await GET(echoes)).pool as { id: string; m: string; free?: 1 }[];

  // alone: hold again and again, and still only the first hand waits
  assert.equal((await POST(hold, { uid: A, holdId: h1, ms: 5000 })).id, h1, "the hold keeps the id the page gave it");
  assert.equal((await POST(hold, { uid: A, holdId: id(), ms: 5000 })).id, h1, "a second one doesn't leave another");
  assert.deepEqual((await pool()).map((e) => [e.id, e.free]), [[h1, 1]]);
  assert.equal((await GET(world)).total, 1, "and doesn't count as another hold");
  assert.deepEqual(waiting(await diary(A), "hold").map((x) => [x.id, x.city]), [[h1, "Lagos"]]);
  assert.deepEqual((await POST(me, { uid: A })).news, [], "what you did yourself isn't news");
  await POST(hold, { uid: A, holdId: id(), ms: 5000, bpm: 70 });
  assert.equal(waiting(await diary(A), "beat").length, 1, "a heartbeat waits beside it");
  assert.deepEqual((await GET(echoes, `?id=${h1}`)).echo.city, "Lagos", "a link to this very hand");

  // nobody else can take it back, or take over its id
  assert.deepEqual((await POST(yours, { uid: B, back: [h1] })).holds, []);
  await POST(hold, { uid: B, holdId: h1, ms: 5000 });
  assert.equal((await pool()).length, 1);
  assert.equal((await pool())[0].m, mark(h1, A));

  // its maker can
  assert.deepEqual((await POST(yours, { uid: A })).holds.map((x: { k: string; waits: boolean }) => [x.k, x.waits]).sort(), [["beat", true], ["hold", true]]);
  assert.deepEqual((await POST(yours, { uid: A, back: [h1] })).holds.map((x: { k: string }) => x.k), ["beat"]);
  assert.deepEqual(await pool(), []);
  assert.deepEqual(waiting(await diary(A), "hold"), []);
  assert.equal((await GET(echoes, `?id=${h1}`)).echo, null);
  assert.equal((await POST(hold, { uid: B, holdId: id(), ms: 2000, echoId: h1 })).ok, true, "someone was just holding it: theirs is saved, nobody is told");
  assert.deepEqual((await POST(me, { uid: A })).news, []);

  // a stranger holds the next one: it stops waiting, and says who it was
  const h2 = id();
  await POST(hold, { uid: A, holdId: h2, ms: 1500 }, TOKYO);
  await POST(hold, { uid: B, holdId: id(), ms: 1500, echoId: h2 });
  assert.deepEqual(waiting(await diary(A), "hold"), []);
  assert.deepEqual((await POST(me, { uid: A })).news.map((x: { id: string; city: string }) => [x.id, x.city]), [[h2, "Lagos"]]);
  assert.deepEqual((await diary(B))[0].city, "Tokyo", "B remembers whose hand it was");
  assert.equal((await POST(yours, { uid: A })).holds.find((x: { id: string }) => x.id === h2).waits, false);
  assert.equal(waiting(await diary(B), "hold").length, 1, "B's own first hand is still the one that waits");
  noUid(await diary(B), A);
  db.clear(); saved.forEach((v, k) => db.set(k, v));
});

test("holds from before the pools move over once", async () => {
  const saved = new Map(db); db.clear();
  const [O, o] = [id(), id()];
  db.set("echoes", [JSON.stringify({ id: o, uid: O, city: "Ambāla", country: "IN", ms: 11000, at: 5 }), "DELETE", JSON.stringify({ id: id(), city: "x" })]);
  const { pool } = await GET(echoes);
  assert.deepEqual(pool, [{ id: o, city: "Ambāla", country: "IN", ms: 5000, at: 5, m: mark(o, O) }]);
  await send(hold, { uid: id(), holdId: id(), ms: 5000, echoId: o });
  assert.equal((await POST(me, { uid: O })).news.length, 1, "their makers still hear about it");
  db.clear(); saved.forEach((v, k) => db.set(k, v));
});

test("two strangers, live", async () => {
  type Go = { state: string; m?: string; o?: string; [k: string]: unknown };
  const side = (uid = id(), t = id(), from = TOKYO as Record<string, string>) => {
    let m: string | undefined, o: string | undefined;
    const go = async (more: object = {}): Promise<Go> => { const r = await POST(live, { uid, t, kind: "hand", m, o, ...more }, from); m = r.m ?? m; o = r.o ?? o; return r; };
    return { uid, t, go };
  };
  const P = side(), Q = side(id(), id(), LAGOS), R = side(), S = side();
  const total = (await GET(world)).total;

  assert.equal((await P.go({ word: "love" })).state, "waiting");
  assert.equal((await side(P.uid).go()).state, "waiting", "never paired with your own other device");
  assert.equal((await P.go({ word: "love" })).state, "waiting", "nor with yourself");
  const w = (await GET(world)).hand;
  assert.equal(w.m, mark(w.s, P.uid), "home shows someone is waiting, and P's own devices know it's P");
  noUid(await GET(world), P.uid, P.t);
  const first = await Q.go({ word: "<b>hi</b>" });
  assert.equal(first.state, "paired");
  noUid(first, P.uid, P.t);
  assert.equal((await P.go()).state, "paired", "the waiting one learns it");
  assert.equal((await R.go()).state, "waiting", "a third waits for someone new");

  later(0.001);
  let r = await P.go({ ms: 3000 });
  assert.deepEqual([r.state, r.together], ["paired", 0], "holding alone doesn't count");
  r = await Q.go({ ms: 2000 });
  assert.equal(r.holding, true);
  assert.ok((r.together as number) >= 1900 && (r.together as number) < 2600, `counts from the later press, got ${r.together}`);
  assert.equal((await Q.go({ ms: 0 })).together, 0, "letting go starts it from zero");
  assert.equal((await Q.go({ ms: 5000, o: mark((first.m)!, Q.t) })).together, 0, "you can't pass your own hand off as theirs");
  later(0.002);
  await P.go({ ms: 9000 });
  r = await Q.go({ ms: 5000, o: first.o });
  assert.deepEqual([r.state, r.them], ["done", { city: "Tokyo", country: "JP", word: "love" }]);
  r = await P.go();
  assert.deepEqual(r.them, { city: "Lagos", country: "NG", word: "hope" }, "a word that isn't on the list becomes hope");
  await Q.go();
  const after = await GET(world);
  assert.equal(after.total, total + 1, "one more hold in the world, once");
  assert.equal((await GET(hug)).hug.people, 2, "and the hug passed through both of them");

  assert.equal((await S.go()).state, "paired", "S takes R, who was waiting");
  await S.go();
  assert.equal((await R.go({ bye: true })).state, "gone");
  assert.equal((await S.go()).state, "gone", "S is told R left");
  const V = side();
  await V.go();
  await V.go({ bye: true });
  assert.equal((await GET(world)).hand, null, "leaving frees the spot");
  assert.equal((await V.go()).state, "gone", "a poll that arrives after its own goodbye doesn't bring them back");
  assert.equal((await GET(world)).hand, null, "so nobody is paired with someone who isn't there");
  const [G, K] = [side(), side()];
  await G.go(); await K.go();
  const late = await G.go();
  assert.equal(late.state, "paired");
  await G.go({ bye: true });
  assert.equal((await G.go({ ms: 2000 })).state, "gone");
  assert.equal((await K.go()).state, "gone", "nor does a late poll bring them back once paired");

  // heartbeats: a separate spot; you feel theirs as soon as you're paired
  const X = side(), Y = side();
  assert.equal((await X.go({ kind: "heart" })).error, "no heartbeat");
  await X.go({ kind: "heart", bpm: 60 });
  assert.equal((await V.go({ t: id() })).state, "waiting", "hands never meet hearts");
  assert.equal((await Y.go({ kind: "heart", bpm: 90 })).bpm, 60);
  assert.equal((await X.go({ kind: "heart", bpm: 60 })).bpm, 90);

  // nobody came in 5 seconds: people with notifications on are asked, not too often
  const W = id(), Z = id(), N = side();
  db.set("pushers", new Set([N.uid, Z])); // Z's subscriptions expired long ago
  subscribe(W, "w");
  db.delete("lobby:hand");
  const hits = pushed;
  await N.go();
  assert.equal(pushed, hits, "nobody is asked in the first 5 seconds");
  later(0.0017);
  await N.go();
  assert.equal(pushed, hits + 1, "W is asked; N never asks themselves");
  assert.ok(!(db.get("pushers") as Set<string>).has(Z), "someone with no subscriptions left is dropped");
  await N.go({ bye: true });
  const M = side();
  await M.go(); later(0.0017); await M.go();
  assert.equal(pushed, hits + 1, "W isn't asked again within 3 hours");
  assert.equal((await send(live, { uid: W, t: "nope" })).status, 400);

  // standing in line: the ones who asked are told first, instead of random people
  const [L, E] = [id(), side()];
  subscribe(L, "line");
  await POST(live, { uid: L, kind: "hand", line: true });
  assert.ok(inLine((await POST(me, { uid: L, all: true })).diary, false, Date.now()) > 0);
  assert.equal(inLine((await POST(me, { uid: L, all: true })).diary, true, Date.now()), 0, "not in line for a heartbeat");
  db.delete("lobby:hand"); db.delete(`invited:${W}`);
  const before = pushed;
  await E.go(); later(0.0017); await E.go();
  assert.equal(pushed, before + 1, "only the one in line is told");
  const l = side(L);
  const joined = await l.go();
  assert.equal(joined.state, "paired");
  await E.go({ ms: 9000 }); await l.go({ ms: 9000 }); later(0.002); await E.go({ ms: 9000 });
  assert.equal((await l.go({ ms: 9000 })).state, "done");
  const lines = (await POST(me, { uid: L, all: true })).diary;
  assert.equal(inLine(lines, false, Date.now()), 0, "holding hands with someone ends the wait");
  const with_ = lines.find((x: { k: string }) => x.k === "live");
  assert.deepEqual([with_.city, with_.word], ["Tokyo", "hope"]);
  await POST(live, { uid: L, kind: "heart", line: true });
  await POST(live, { uid: L, kind: "heart", line: false });
  assert.equal(inLine((await POST(me, { uid: L, all: true })).diary, true, Date.now()), 0);
  assert.equal((db.get("line:heart") as Map<string, string>).size, 0);
});

test("the unbroken hug", async () => {
  for (const k of ["hug", "hug:tail", "hug:new:1", "hug:1:who", "hug:1:lands"]) db.delete(k);
  const [A, B, C] = [id(), id(), id()], h = id();
  assert.equal((await GET(hug)).hug, null);
  assert.equal((await send(hug, { uid: A, holdId: h, ms: 3000 })).status, 400, "it needs all 5 seconds");
  assert.deepEqual(await POST(hug, { uid: A, holdId: h, ms: 5000, town: 1 }), { ok: true, from: null, people: 1 }, "A starts it");
  assert.equal((await send(hug, { uid: A, holdId: h, ms: 5000 })).status, 200, "a retry is fine");
  assert.equal((await send(hug, { uid: A, holdId: id(), ms: 5000 })).status, 409, "a second hold has to wait");
  assert.deepEqual((await POST(hug, { uid: B, holdId: id(), ms: 5000 })).from, { city: "Ichikawa", country: "JP" }, "B takes it from A");
  assert.equal((await POST(me, { uid: A })).news[0].k, "hug");
  let g = await GET(hug);
  assert.deepEqual([g.hug.n, g.hug.people, g.hug.lands, g.hug.holds, g.hug.city], [1, 2, 2, 2, "Lagos"]);
  assert.deepEqual(g.tail.map((s: unknown[]) => s.slice(0, 4)), [["Lagos", "NG", 6.45, 3.39], ["Ichikawa", "JP", 35.72, 139.93]]);
  noUid(g, A, B);

  // still with B? Only B's own browser can tell, and only B can give it back
  assert.equal(g.hug.m, mark(g.hug.last, B));
  assert.equal((await POST(hug, { uid: A, back: true })).ok, false);
  const { last } = g.hug;
  assert.equal((await POST(hug, { uid: B, back: true })).ok, true);
  assert.equal((await POST(hug, { uid: B, back: true })).ok, true, "a retry on a slow connection is fine");
  g = await GET(hug);
  assert.deepEqual([g.hug.people, g.hug.lands, g.hug.holds, g.hug.city, g.tail.length], [1, 1, 1, "Ichikawa", 1], "as if B had never held it");
  assert.equal(g.hug.last, last, "but its 24 hours go on from B's hold: giving it back never breaks it");
  assert.deepEqual([g.hug.m, g.hug.back], [mark(last, A), 1]);
  const [told] = (await POST(me, { uid: A })).news;
  assert.deepEqual([told.k, told.back, told.city], ["hug", 1, "Lagos"], "A is told it came back");
  assert.deepEqual((await POST(hug, { uid: B, holdId: id(), ms: 5000 })).from, { city: "Ichikawa", country: "JP" }, "and B can take it again");
  g = await GET(hug);

  later(13);
  await POST(hug, { uid: A, holdId: id(), ms: 5000, town: 1 });
  g = await GET(hug);
  assert.deepEqual([g.hug.people, g.hug.lands, g.hug.holds], [2, 2, 3], "after 12 hours you can hold it again; you're still one person");

  // the very first one changes their mind: there is no hug
  const keep = new Map(db), S = id();
  for (const k of ["hug", "hug:tail", "hug:1:who", "hug:1:lands", "hug:new:1"]) db.delete(k);
  await POST(hug, { uid: S, holdId: id(), ms: 5000 });
  await POST(hug, { uid: S, back: true });
  g = await GET(hug);
  assert.deepEqual([g.hug, g.tail], [null, []]);
  assert.equal((await POST(hug, { uid: S, holdId: id(), ms: 5000 })).people, 1);
  assert.deepEqual((await GET(hug)).past, [], "a hug nobody held isn't remembered as broken");
  // it came back to somebody who doesn't want it either
  const [T, U] = [id(), id()];
  await POST(hug, { uid: T, holdId: id(), ms: 5000, town: 1 }); await POST(hug, { uid: U, holdId: id(), ms: 5000, town: 1 });
  assert.deepEqual([(await POST(hug, { uid: U, back: true })).ok, (await POST(hug, { uid: T, back: true })).ok], [true, true]);
  g = await GET(hug);
  assert.deepEqual([g.hug.people, g.hug.lands, g.hug.holds, g.hug.city, g.tail.length], [1, 1, 1, "Lagos", 1], "then it's with the one before them");
  // a hug from before the notes of who had it (`was`) were kept
  for (const k of ["hug", "hug:tail", "hug:2:who", "hug:2:lands", "hug:new:1", "hug:new:2", "hug:new:3"]) db.delete(k);
  await POST(hug, { uid: U, holdId: id(), ms: 5000 }); (db.get("hug") as Map<string, string>).delete("was");
  assert.equal((await POST(hug, { uid: U, back: true })).ok, true);
  assert.equal((await GET(hug)).hug, null);
  db.clear(); keep.forEach((v, k) => db.set(k, v));

  // nobody for 24 hours: it breaks, and the next person starts a new one
  subscribe(A, "a");
  db.delete(`nudged:${A}`);
  later(16);
  let hits = pushed;
  await GET(cron);
  assert.ok(pushed > hits, "8 hours left: people are asked to come");
  hits = pushed;
  await GET(cron);
  assert.equal(pushed, hits, "once");
  later(9);
  const both = await Promise.all([POST(hug, { uid: C, holdId: id(), ms: 5000 }), POST(hug, { uid: B, holdId: id(), ms: 5000 })]);
  g = await GET(hug);
  assert.deepEqual([g.hug.n, g.hug.people, g.tail.length], [2, 2, 2], "two people at once start only one new hug");
  assert.equal(both.filter((x) => x.from === null).length >= 1, true);
  assert.deepEqual(g.past.map((p: { n: number; people: number }) => [p.n, p.people]), [[1, 2]], "the broken one is remembered");
});

test("the 3am sky", async () => {
  const [N, F, D] = [id(), id(), id()];
  // local hour for a clock 5½ hours ahead of UTC, wherever the test runs: move time to 21:40 UTC = 3:10 there
  shift += (21 * 60 + 40 - (new Date(Date.now()).getUTCHours() * 60 + new Date(Date.now()).getUTCMinutes())) * 60e3;
  const h = 3 + 10 / 60;
  const n = await POST(me, { uid: N, h, town: KALKA }), f = await POST(me, { uid: F, h });
  assert.equal((await POST(me, { uid: D, h: 14 })).light, null, "in the daytime you aren't a light");
  await POST(me, { uid: N, h, town: KALKA });
  let s = await GET(sky);
  assert.equal(s.awake, 2);
  const l = s.lights.find((x: { l: unknown[] }) => x.l[0] === n.light).l;
  assert.deepEqual(l.slice(1), ["Kalka", "IN", 30.84, 76.94, 330]);
  noUid(s, N, F);

  assert.equal((await POST(sky, { uid: F, holdId: id(), to: n.light, ms: 2000, h })).from, f.light);
  assert.equal((await POST(sky, { uid: F, holdId: id(), to: n.light, ms: 2000, h })).again, true, "once a night");
  assert.equal((await POST(sky, { uid: D, holdId: id(), to: n.light, ms: 1000, h: 14 })).from, null, "warmth from the day side has no light");
  assert.equal((await POST(sky, { uid: N, holdId: id(), to: n.light, ms: 1000, h })).gone, true, "not to yourself");
  assert.equal((await send(sky, { uid: D, to: "x", ms: 1000 })).status, 400);
  assert.deepEqual((await POST(me, { uid: N })).news.map((x: { k: string }) => x.k), ["warm", "warm"]);
  s = await GET(sky);
  assert.deepEqual(s.threads.map((t: unknown[]) => t.slice(0, 2)), [[null, n.light], [f.light, n.light]]);
  assert.deepEqual((await POST(me, { uid: F, all: true })).diary.map((x: { k: string; me: number; city: string }) => [x.k, x.me, x.city]), [["warm", 1, "Kalka"]], "F remembers whose light it was");
  assert.equal((await send(sky, { uid: F, off: true })).status, 200);
  assert.equal((await GET(sky)).lights.some((x: { l: unknown[] }) => x.l[0] === f.light), false, "F's light is off");
  assert.equal((await GET(sky)).awake, 1);
  later(0.1);
  assert.equal((await GET(sky)).awake, 0, "gone quiet: still in the sky, no longer counted as awake");
  assert.notEqual((await POST(me, { uid: N, h: 3.3 + 24 % 24 })).light, null);
  later(24);
  assert.notEqual((await POST(me, { uid: N, h, town: KALKA })).light, n.light, "a new night, a new light");
});

test("places, push addresses, forgetting, and a full database", async () => {
  assert.deepEqual(await GET(place, "?lat=30.84&lon=76.94"), { id: KALKA, city: "Kalka", country: "IN" });
  assert.equal((await GET(place, "?lat=35.72&lon=139.93")).city, "Ichikawa");
  assert.equal((await GET(place, "?lat=0&lon=-30")).id, null, "the middle of the ocean");
  assert.equal((await GET(place, "?lat=999&lon=0")).error, "bad coordinates");

  const U = id(), keys = { p256dh: "a", auth: "b" };
  for (const endpoint of ["http://fcm.googleapis.com/x", "https://evil.example/x", "https://googleapis.com.evil.example/x", "nope"])
    assert.equal((await send(push, { uid: U, sub: { endpoint, keys } })).status, 400, endpoint);
  for (const endpoint of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/x"])
    assert.equal((await send(push, { uid: U, sub: { endpoint, keys } })).status, 200, endpoint);

  await send(hold, { uid: U, holdId: id(), ms: 2345 });
  await POST(me, { uid: U, h: 3 });
  await POST(live, { uid: U, kind: "hand", line: true });
  await POST(hug, { uid: U, holdId: id(), ms: 5000 }); await POST(hug, { uid: id(), holdId: id(), ms: 5000 });
  assert.ok([...db].some(([, v]) => JSON.stringify(v instanceof Map || v instanceof Set ? [...v] : v).includes(U)));
  assert.equal((await send(forget, { uid: U })).status, 200);
  assert.ok(!(await GET(echoes)).pool.some((e: { ms: number }) => e.ms === 2345), "their hold is gone");
  for (const [k, v] of db) assert.ok(!k.includes(U) && !JSON.stringify(v instanceof Map || v instanceof Set ? [...v] : v).includes(U), `${k} still has them`);

  full.on = true;
  const r = await send(hold, { uid: U, holdId: id(), ms: 2000 });
  assert.deepEqual([r.status, (await r.json()).full], [503, true], "the month's free commands are used up: say so, calmly");
  full.on = false;
});

test("it stays cheap: the free database allows 500,000 commands a month", async () => {
  const cost = async (f: () => Promise<unknown>) => { const n = used.n; await f(); return used.n - n; };
  const [A, B] = [id(), id()];
  await send(hold, { uid: A, holdId: id(), ms: 1500 });
  const e = (await GET(echoes)).pool.find((x: { m: string; id: string }) => x.m === mark(x.id, A));
  assert.equal(await cost(() => GET(world)), 1);
  assert.equal(await cost(() => world.GET(new Request("http://x/api"))), 0, "asked again within 4 seconds: answered from memory");
  assert.equal(await cost(() => GET(echoes)), 1);
  assert.ok(await cost(() => GET(sky)) <= 2);
  assert.ok(await cost(() => POST(me, { uid: B })) <= 1);
  assert.ok(await cost(() => POST(me, { uid: B, all: true })) <= 1);
  assert.ok(await cost(() => send(hold, { uid: B, holdId: id(), ms: 1500, echoId: e.id })) <= 12);
  db.delete("lobby:hand");
  const [p, q] = [{ uid: A, t: id() }, { uid: B, t: id() }];
  await POST(live, p);
  assert.equal(await cost(() => POST(live, p)), 1, "waiting");
  const m = await POST(live, q);
  assert.equal(await cost(() => POST(live, { ...q, m: m.m, o: m.o, ms: 100 })), 2, "holding hands");
});
