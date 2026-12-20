/* Echo Hold API check against an in-memory fake of Upstash's REST pipeline. Run: pnpm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

const kv: Record<string, string> = {}, lists: Record<string, string[]> = {};
const run = ([c, ...a]: (string | number)[]): unknown => {
  const k = String(a[0]);
  switch (String(c).toUpperCase()) {
    case "SET": if (a.includes("NX") && k in kv) return null; kv[k] = String(a[1]); return "OK";
    case "GET": return kv[k] ?? null;
    case "INCR": return (kv[k] = String(Number(kv[k] ?? 0) + 1)), Number(kv[k]);
    case "EXPIRE": return 1;
    case "LPUSH": (lists[k] ??= []).unshift(String(a[1])); return lists[k].length;
    case "LTRIM": lists[k] = (lists[k] ?? []).slice(Number(a[1]), Number(a[2]) + 1); return "OK";
    case "LRANGE": return (lists[k] ?? []).slice(Number(a[1]), Number(a[2]) + 1);
    case "LLEN": return (lists[k] ?? []).length;
    case "LINDEX": return (lists[k] ?? [])[Number(a[1])] ?? null;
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
const pushSrv = (await import("node:net")).createServer((sock) => { pushed.push("hit"); sock.destroy(); });
await new Promise<void>((ok) => pushSrv.listen(0, ok));
const { createECDH, randomBytes } = await import("node:crypto");
const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
const fakeSub = { endpoint: `http://localhost:${(pushSrv.address() as { port: number }).port}/p`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } };
const { GET, POST, ipBlock } = await import("../src/app/api/hold/route.ts");
const NextRequest = Request;

const A = crypto.randomUUID(), B = crypto.randomUUID();
const get = async (uid: string) => (await GET(new NextRequest(`http://x/api/hold?uid=${uid}`))).json();
const post = (body: object, ip: string, city = "Tokyo", country = "JP") =>
  POST(new NextRequest("http://x/api/hold", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": ip, "x-vercel-ip-city": city, "x-vercel-ip-country": country } }));

test("same IPv6 block counts as the same connection", () => {
  assert.equal(ipBlock("2409:40d6:1a2b:3c4d:aaaa:bbbb:cccc:dddd"), ipBlock("2409:40d6:1a2b:3c4d:1111:2222:3333:4444"), "rotating temporary address");
  assert.equal(ipBlock("2409:40d6:1a2b:3c4d::1"), "2409:40d6:1a2b:3c4d::/64");
  assert.equal(ipBlock("2409:40d6::5"), "2409:40d6:0:0::/64");
  assert.notEqual(ipBlock("2409:40d6:1a2b:3c4d::1"), ipBlock("2409:40d6:1a2b:9999::1"), "a different home");
  assert.equal(ipBlock("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(ipBlock("1.2.3.4"), "1.2.3.4");
});

test("echo hold flow", async (t) => {
  t.after(() => { srv.close(); pushSrv.close(); });
  assert.equal((await get(A)).echo, null, "empty world has no echo");
  assert.equal((await post({ uid: A, ms: 500 }, "1.1.1.1")).status, 400, "under 1 second");
  assert.equal((await post({ uid: "nope", ms: 5000 }, "1.1.1.1")).status, 400, "bad uid");
  assert.equal((await post({ uid: A, ms: 5000 }, "1.1.1.1")).status, 201);
  assert.equal((await post({ uid: A, ms: 5000 }, "1.1.1.1")).status, 429, "rate limited");

  assert.equal((await get(A)).echo, null, "never served your own echo");
  const otherBrowser = await GET(new NextRequest(`http://x/api/hold?uid=${crypto.randomUUID()}`, { headers: { "x-forwarded-for": "1.1.1.1" } }));
  assert.equal((await otherBrowser.json()).echo, null, "your other device on the same connection is still you");
  const b = await get(B);
  assert.equal(b.echo.city, "Tokyo");
  assert.equal(b.echo.uid, undefined, "owner uid never leaked");
  assert.equal(b.echo.net, undefined, "ip hash never leaked");
  assert.equal(b.total, 1);

  kv[`push:${A}`] = JSON.stringify(fakeSub); // A turned on notifications
  // A held 5s: B letting go at 3s doesn't count, nothing saved, A not told
  assert.equal((await post({ uid: B, ms: 3000, echoId: b.echo.id }, "2.2.2.2", "Lagos", "NG")).status, 400, "let go too early");
  assert.equal(lists.echoes.length, 1);
  assert.equal(pushed.length, 0);
  assert.equal((await post({ uid: B, ms: 5000, echoId: b.echo.id }, "2.2.2.2", "Lagos", "NG")).status, 201, "matched");
  assert.equal(pushed.length, 1, "A got a push notification");
  // browser-found city wins; junk falls back to the connection's city
  const C = crypto.randomUUID(), D = crypto.randomUUID();
  await post({ uid: C, ms: 4000, city: "Ikeja", country: "NG" }, "3.3.3.3", "Lagos", "NG");
  await post({ uid: D, ms: 4000, city: "<script>", country: "NG" }, "4.4.4.4", "Abuja", "NG");
  const saved = lists.echoes.slice(0, 2).map((x) => JSON.parse(x).city);
  assert.deepEqual(saved, ["Abuja", "Ikeja"], "browser city used, junk city rejected");
  // holds saved by the old version stored owner:<id> as a bare uid: still saves, still tells the owner
  const old = crypto.randomUUID(), oldOwner = crypto.randomUUID();
  kv[`owner:${old}`] = oldOwner;
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 2000, echoId: old }, "5.5.5.5")).status, 201, "old-format echo");
  assert.equal(lists[`held:${oldOwner}`].length, 1);
  // junk in owner: still saves
  kv[`owner:${old}`] = "{not json";
  assert.equal((await post({ uid: crypto.randomUUID(), ms: 2000, echoId: old }, "6.6.6.6")).status, 201, "junk owner");
  // an over-long echo (saved before the 5-minute cap) is never served
  lists.echoes = [JSON.stringify({ id: crypto.randomUUID(), uid: crypto.randomUUID(), city: "Huge", country: "IN", ms: 3600000, at: 1 })];
  for (let i = 0; i < 5; i++) assert.equal((await get(crypto.randomUUID())).echo, null, "1-hour echo skipped");
  const Z = crypto.randomUUID(), saveList = lists.echoes;
  lists.echoes = [];
  assert.equal((await post({ uid: Z, ms: 2000 }, "2409:40d6:1a2b:3c4d:aaaa:bbbb:cccc:dddd")).status, 201);
  const later = await GET(new NextRequest(`http://x/api/hold?uid=${crypto.randomUUID()}`, { headers: { "x-forwarded-for": "2409:40d6:1a2b:3c4d:1111:2222:3333:4444" } }));
  assert.equal((await later.json()).echo, null, "same PC after its IPv6 rotated: still you");
  lists.echoes = saveList;
  const a = await get(A);
  assert.deepEqual(a.heldBy.map((h: { city: string }) => h.city), ["Lagos"], "A learns Lagos held with them");
  assert.equal((await get(B)).heldBy.length, 0);
});
