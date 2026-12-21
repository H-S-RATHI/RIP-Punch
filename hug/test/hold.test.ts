/* Hold On API check against an in-memory fake of Upstash's REST pipeline. Run: pnpm test */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

const kv: Record<string, string> = {}, lists: Record<string, string[]> = {}, hashes: Record<string, Record<string, string>> = {};
const sets: Record<string, Set<string>> = {};
const run = ([c, ...a]: (string | number)[]): unknown => {
  const k = String(a[0]);
  switch (String(c).toUpperCase()) {
    case "SET": if (a.includes("NX") && k in kv) return null; kv[k] = String(a[1]); return "OK";
    case "GET": return kv[k] ?? null;
    case "DEL": return delete kv[k] ? 1 : 0;
    case "INCR": return (kv[k] = String(Number(kv[k] ?? 0) + 1)), Number(kv[k]);
    case "EXPIRE": return 1;
    case "LPUSH": (lists[k] ??= []).unshift(String(a[1])); return lists[k].length;
    case "LTRIM": lists[k] = (lists[k] ?? []).slice(Number(a[1]), Number(a[2]) + 1); return "OK";
    case "LRANGE": return (lists[k] ?? []).slice(Number(a[1]), Number(a[2]) + 1);
    case "LLEN": return (lists[k] ?? []).length;
    case "LINDEX": return (lists[k] ?? [])[Number(a[1])] ?? null;
    case "HSET": (hashes[k] ??= {})[String(a[1])] = String(a[2]); return 1;
    case "HVALS": return Object.values(hashes[k] ?? {});
    case "HDEL": return delete (hashes[k] ?? {})[String(a[1])] ? 1 : 0;
    case "HGETALL": return Object.entries(hashes[k] ?? {}).flat(); // Upstash REST: [field, value, …]
    case "HSETNX": if (String(a[1]) in (hashes[k] ??= {})) return 0; hashes[k][String(a[1])] = String(a[2]); return 1;
    case "SADD": (sets[k] ??= new Set()).add(String(a[1])); return 1;
    case "SREM": return sets[k]?.delete(String(a[1])) ? 1 : 0;
    case "SRANDMEMBER": return [...(sets[k] ?? [])].slice(0, Number(a[1]));
  }
  throw new Error(`fake redis: ${c}`);
};
const srv = createServer((q, r) => { let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => r.end(JSON.stringify(JSON.parse(b).map((x: never) => ({ result: run(x) }))))); });
await new Promise<void>((ok) => srv.listen(0, ok));
process.env.KV_REST_API_URL = `http://localhost:${(srv.address() as { port: number }).port}`;
process.env.KV_REST_API_TOKEN = "x";
// push: real VAPID keys + a fake push service that counts connection attempts
// (web-push always speaks https; reaching the right endpoint is what we check, encryption is the library's job)
const webpush = await import("web-push");
const vapid = webpush.generateVAPIDKeys();
process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
const pushed: string[] = [];
// a push service that accepts the connection and then never answers
const silent = (await import("node:net")).createServer(() => { /* say nothing */ });
await new Promise<void>((ok) => silent.listen(0, ok));
const pushSrv = (await import("node:net")).createServer((sock) => { pushed.push("hit"); sock.destroy(); });
await new Promise<void>((ok) => pushSrv.listen(0, ok));
const { createECDH, randomBytes } = await import("node:crypto");
const pushPort = (pushSrv.address() as { port: number }).port;
const fakeSub = (device: string) => {
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  return { endpoint: `https://localhost:${pushPort}/${device}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } };
};
const { GET, POST } = await import("../src/app/api/hold/route.ts");
const push = await import("../src/app/api/push/route.ts");
const live = await import("../src/app/api/live/route.ts");
after(() => { srv.close(); pushSrv.close(); silent.close(); });

const A = crypto.randomUUID(), B = crypto.randomUUID();
const req = (url: string, init: RequestInit = {}) => new Request(`http://x${url}`, init);
const get = async (uid: string, extra = "") => (await GET(req(`/api/hold?uid=${uid}${extra}`, { headers: { "x-vercel-ip-city": "Amb%C4%81la", "x-vercel-ip-country": "IN" } }))).json();
const post = (body: object, ip: string, city = "Tokyo", country = "JP") =>
  POST(req("/api/hold", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": ip, "x-vercel-ip-city": city, "x-vercel-ip-country": country } }));
const minute = () => Math.floor(Date.now() / 60000);

test("hold on", async () => {
  // --- first visit
  const first = await get(A);
  assert.equal(first.echo, null, "empty world has no echo");
  assert.deepEqual(first.you, { city: "Ambāla", country: "IN" }, "rough city from the connection");
  assert.equal((await post({ uid: A, ms: 500 }, "1.1.1.1")).status, 400, "under 1 second");
  assert.equal((await post({ uid: "nope", ms: 5000 }, "1.1.1.1")).status, 400, "bad uid");

  // --- a slow connection re-sends the same hold: saved once
  const H1 = crypto.randomUUID();
  assert.equal((await post({ uid: A, ms: 5000, holdId: H1 }, "1.1.1.1")).status, 201);
  assert.equal((await post({ uid: A, ms: 5000, holdId: H1 }, "1.1.1.1")).status, 201, "retry says ok");
  assert.equal(lists.echoes.length, 1, "retry not saved twice");
  assert.equal(kv.total, "1");

  // --- identity is the browser id, not the IP (mobile networks share and rotate IPs)
  assert.equal((await get(A)).echo, null, "never served your own echo");
  const b = await get(B);
  assert.equal(b.echo.city, "Tokyo", "a different person sees it, even from the same IP");
  assert.deepEqual(Object.keys(b.echo).sort(), ["at", "city", "country", "id", "ms"], "nothing private leaks");
  assert.equal(b.total, 1);

  // --- live updates: lite = total + who held with you, no echo
  const lite = await get(B, "&lite=1");
  assert.deepEqual(Object.keys(lite).sort(), ["heldBy", "liveWaiting", "total"]);

  // --- A has two linked devices with notifications on
  const badSub = await push.POST(req("/api/push", { method: "POST", body: JSON.stringify({ uid: A, sub: { endpoint: "http://evil" } }) }));
  assert.equal(badSub.status, 400);
  for (const device of ["phone", "pc"]) {
    const r = await push.POST(req("/api/push", { method: "POST", body: JSON.stringify({ uid: A, sub: fakeSub(device) }) }));
    assert.equal(r.status, 200);
  }
  // our fake push service speaks plain TCP: point the stored https endpoints at it
  for (const [k, v] of Object.entries(hashes[`pushes:${A}`])) hashes[`pushes:${A}`][k] = v.replace("https://", "http://");

  // --- A held 5s: B letting go at 3s doesn't count, nothing saved, A not told
  assert.equal((await post({ uid: B, ms: 3000, echoId: b.echo.id, holdId: crypto.randomUUID() }, "1.1.1.1", "Lagos", "NG")).status, 400, "let go too early");
  assert.equal(lists.echoes.length, 1);
  assert.equal(pushed.length, 0);
  assert.equal((await post({ uid: B, ms: 5000, echoId: b.echo.id, holdId: crypto.randomUUID() }, "1.1.1.1", "Lagos", "NG")).status, 201, "matched");
  assert.equal(pushed.length, 2, "both of A's devices notified");
  assert.deepEqual((await get(A, "&lite=1")).heldBy.map((h: { city: string }) => h.city), ["Lagos"], "A learns Lagos held with them");

  // --- a push service that never answers can't hold up saving a hold
  const quietId = crypto.randomUUID(), quietOwner = crypto.randomUUID();
  kv[`owner:${quietId}`] = JSON.stringify({ uid: quietOwner, ms: 1000 });
  hashes[`pushes:${quietOwner}`] = { x: JSON.stringify({ ...fakeSub("x"), endpoint: `http://localhost:${(silent.address() as { port: number }).port}/x` }) };
  const t0 = Date.now();
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 1500, echoId: quietId }, "8.8.8.8")).status, 201);
  assert.ok(Date.now() - t0 < 4500, `save waited ${Date.now() - t0}ms for a silent push service`);

  // --- browser-found city wins; junk falls back to the connection's city
  await post({ uid: crypto.randomUUID(), ms: 4000, city: "Ikeja", country: "NG" }, "3.3.3.3", "Lagos", "NG");
  await post({ uid: crypto.randomUUID(), ms: 4000, city: "<script>", country: "NG" }, "4.4.4.4", "Abuja", "NG");
  assert.deepEqual(lists.echoes.slice(0, 2).map((x) => JSON.parse(x).city), ["Abuja", "Ikeja"], "browser city used, junk city rejected");

  // --- older data formats still work
  const old = crypto.randomUUID(), oldOwner = crypto.randomUUID();
  kv[`owner:${old}`] = oldOwner; // bare uid, before the matching rule
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 2000, echoId: old }, "5.5.5.5")).status, 201, "old-format owner");
  assert.equal(lists[`held:${oldOwner}`].length, 1);
  kv[`owner:${old}`] = "{not json";
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 2000, echoId: old }, "6.6.6.6")).status, 201, "junk owner");

  // --- echoes that can't be served: over 5 minutes, junk, an old one with an ip hash
  const saved = lists.echoes;
  const hugeId = crypto.randomUUID(), hugeOwner = crypto.randomUUID();
  lists.echoes = ["DELETE", JSON.stringify({ id: hugeId, uid: hugeOwner, city: "Huge", country: "IN", ms: 3600000, at: 1 })];
  kv[`owner:${hugeId}`] = JSON.stringify({ uid: hugeOwner, ms: 3600000 });
  for (let i = 0; i < 5; i++) assert.equal((await get(crypto.randomUUID())).echo.ms, 5000, "old 1-hour hold is a 5s challenge; junk skipped");
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 3000, echoId: hugeId }, "7.7.7.1")).status, 400, "3s is short of 5s");
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 5000, echoId: hugeId }, "7.7.7.2")).status, 201, "5s is enough");
  assert.equal(JSON.parse(lists.echoes[0]).ms, 5000);
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 9000 }, "7.7.7.3")).status, 201);
  assert.equal(JSON.parse(lists.echoes[0]).ms, 5000, "longer holds are saved as 5s");
  lists.echoes = [JSON.stringify({ id: crypto.randomUUID(), uid: crypto.randomUUID(), net: "abc", city: "Old", country: "IN", ms: 2000, at: 1 })];
  assert.equal((await get(crypto.randomUUID())).echo.net, undefined, "old ip hash never leaks");
  // a short list with one of yours and one stranger's: always find the stranger
  const mineE = JSON.stringify({ id: crypto.randomUUID(), uid: A, city: "Mine", country: "IN", ms: 2000, at: 1 });
  const theirs = JSON.stringify({ id: crypto.randomUUID(), uid: B, city: "Theirs", country: "IN", ms: 2000, at: 1 });
  lists.echoes = [mineE, mineE, mineE, mineE, theirs];
  for (let i = 0; i < 10; i++) assert.equal((await get(A)).echo?.city, "Theirs", "stranger found every time");
  // once you've matched someone, "Hold again" doesn't bring the same hold back
  const theirsId = JSON.parse(theirs).id;
  assert.equal((await get(A, `&skip=${theirsId},not-an-id`)).echo, null, "already matched: skipped");
  lists.echoes = saved;

  // --- per-network limit: generous, and a blocked hold can be retried later
  for (const m of [minute(), minute() + 1]) kv[`rl:9.9.9.9:${m}`] = "60";
  const H2 = crypto.randomUUID(), C = crypto.randomUUID(), before = lists.echoes.length;
  assert.equal((await post({ uid: C, ms: 2000, holdId: H2 }, "9.9.9.9")).status, 429, "61st hold this minute from one network");
  for (const m of [minute(), minute() + 1]) delete kv[`rl:9.9.9.9:${m}`];
  assert.equal((await post({ uid: C, ms: 2000, holdId: H2 }, "9.9.9.9")).status, 201, "same hold saved once the minute passes");
  assert.equal(lists.echoes.length, before + 1);
});

test("two strangers, live", async () => {
  const go = (uid: string, t: string, more: object = {}, city = "Tokyo", country = "JP") =>
    live.POST(req("/api/live", { method: "POST", body: JSON.stringify({ uid, t, ...more }), headers: { "x-vercel-ip-city": city, "x-vercel-ip-country": country } })).then((r) => r.json());
  const id = () => crypto.randomUUID();
  const [P, Q, R, S] = [id(), id(), id(), id()];
  const [tp, tq, tr, ts, tp2] = [id(), id(), id(), id(), id()];
  const totalBefore = Number(kv.total ?? 0);

  // --- pairing
  assert.equal((await go(P, tp, { word: "love" })).state, "waiting", "the first one waits");
  assert.equal((await go(P, tp2)).state, "waiting", "never paired with your own other device");
  assert.equal((await go(P, tp, { word: "love" })).state, "waiting", "nor with yourself");
  assert.equal((await go(Q, tq, { word: "<b>hi</b>" }, "Lagos", "NG")).state, "paired", "the next one takes the one waiting");
  assert.equal((await go(P, tp)).state, "paired", "and the waiting one learns it");
  assert.equal((await go(R, tr)).state, "waiting", "a third waits for someone new");
  assert.equal(kv[`pair:${tp}`], kv[`pair:${tq}`]);

  // --- holding hands: only together counts, from the later press
  const mid = kv[`pair:${tp}`];
  const m = JSON.parse(kv[`live:${mid}`]); m.at -= 10000; kv[`live:${mid}`] = JSON.stringify(m); // as if paired 10s ago
  let r = await go(P, tp, { ms: 6000 });
  assert.deepEqual([r.state, r.together], ["paired", 0], "holding alone doesn't count");
  r = await go(Q, tq, { ms: 2000 });
  assert.equal(r.holding, true, "Q sees P holding");
  assert.ok(r.together >= 1900 && r.together < 2600, `together counts from Q's press, got ${r.together}`);
  r = await go(Q, tq, { ms: 0 });
  assert.equal(r.together, 0, "letting go starts it from zero");
  r = await go(Q, tq, { ms: 5000 });
  assert.equal(r.state, "done", "5 seconds together");
  assert.deepEqual(r.them, { city: "Tokyo", country: "JP", word: "love" }, "Q sees P's town and word, nothing else");
  r = await go(P, tp);
  assert.deepEqual(r.them, { city: "Lagos", country: "NG", word: "hope" }, "P sees Q's; a word not on the list becomes hope");
  await go(Q, tq);
  assert.equal(Number(kv.total), totalBefore + 1, "counted in the world total once");

  // --- leaving
  assert.equal((await go(S, ts)).state, "paired", "S takes R, who was waiting");
  assert.equal((await go(R, tr, { bye: true })).state, "gone");
  assert.equal((await go(S, ts)).state, "gone", "S is told R left");
  const [V, tv] = [id(), id()];
  await go(V, tv);
  assert.ok(kv.lobby, "V waits");
  assert.equal((await get(A, "&lite=1")).liveWaiting, true, "the home page shows a stranger is waiting");
  assert.equal((await get(V, "&lite=1")).liveWaiting, false, "but not to the one waiting");
  await go(V, tv, { bye: true });
  assert.equal(kv.lobby, undefined, "leaving frees the spot");

  // --- nobody came in 5 seconds: people with notifications on are invited, not too often
  const [W, X, Y, Z, tx, ty] = [id(), id(), id(), id(), id(), id()];
  assert.equal((await push.POST(req("/api/push", { method: "POST", body: JSON.stringify({ uid: W, sub: fakeSub("w") }) }))).status, 200);
  for (const [k, v] of Object.entries(hashes[`pushes:${W}`])) hashes[`pushes:${W}`][k] = v.replace("https://", "http://");
  assert.ok(sets.pushers.has(W), "subscribing adds you to the invite list");
  sets.pushers = new Set([W, X, Z]); // Z's notifications expired long ago (no subscriptions left)
  const hits = pushed.length;
  await go(X, tx);
  assert.equal(pushed.length, hits, "no invites in the first 5 seconds");
  const l = JSON.parse(kv.lobby); l.since -= 6000; kv.lobby = JSON.stringify(l);
  await go(X, tx);
  assert.equal(pushed.length, hits + 1, "W invited; X never invites themselves");
  assert.ok(!sets.pushers.has(Z), "someone with no subscriptions left is dropped from the list");
  await go(X, tx);
  await go(X, tx);
  assert.equal(pushed.length, hits + 1, "one invite per wait");
  await go(X, tx, { bye: true });
  await go(Y, ty);
  const l2 = JSON.parse(kv.lobby); l2.since -= 6000; kv.lobby = JSON.stringify(l2);
  await go(Y, ty);
  assert.equal(pushed.length, hits + 1, "W isn't invited again within 3 hours");
  assert.equal((await go(X, id())).state, "paired", "X comes back and finds Y");
  assert.equal((await go(X, "nope")).error, "bad id");
});
