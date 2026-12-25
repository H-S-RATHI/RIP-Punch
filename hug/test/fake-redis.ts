/* A tiny in-memory stand-in for Upstash's REST pipeline: only the commands Hold On uses.
   The tests use it, and `node test/fake-redis.ts` runs it on port 8799 to try the app without a database:
   KV_REST_API_URL=http://localhost:8799 KV_REST_API_TOKEN=x pnpm dev */
import { createServer } from "node:http";

type V = string | string[] | Map<string, string> | Set<string>;
export const db = new Map<string, V>();
export const dies = new Map<string, number>(); // key → when it expires
export const used = { n: 0, log: [] as string[] };

const get = <T extends V>(k: string, make?: () => T): T | undefined => {
  if ((dies.get(k) ?? Infinity) <= Date.now()) { db.delete(k); dies.delete(k); }
  if (!db.has(k) && make) db.set(k, make());
  return db.get(k) as T | undefined;
};
const list = (k: string) => get<string[]>(k) ?? [];
const cut = <T,>(a: T[], from: number, to: number) => a.slice(from < 0 ? Math.max(0, a.length + from) : from, to < 0 ? a.length + to + 1 : to + 1);
const ranked = (k: string) => [...(get<Map<string, string>>(k) ?? new Map<string, string>())].sort((a, b) => +a[1] - +b[1] || (a[0] < b[0] ? -1 : 1));
const score = (s: string) => (s === "-inf" ? -Infinity : s === "+inf" ? Infinity : +s);

export function run(cmd: (string | number)[]): unknown {
  const [c, k, ...a] = cmd.map(String);
  used.n++; used.log.push(`${c} ${k}`);
  if (k === undefined) throw new Error(`ERR wrong number of arguments for '${c}'`);
  switch (c) {
    case "GET": return get<string>(k) ?? null;
    case "MGET": return [k, ...a].map((x) => get<string>(x) ?? null);
    case "SET": {
      if (a.includes("NX") && get(k) !== undefined) return null;
      db.set(k, a[0]); dies.delete(k);
      const ex = a.indexOf("EX"); if (ex > 0) dies.set(k, Date.now() + +a[ex + 1] * 1000);
      return "OK";
    }
    case "DEL": return [k, ...a].filter((x) => db.delete(x)).length;
    case "INCR": { const n = +(get<string>(k) ?? 0) + 1; db.set(k, String(n)); return n; }
    case "EXPIRE": if (get(k) === undefined) return 0; dies.set(k, Date.now() + +a[0] * 1000); return 1;
    case "LPUSH": return get<string[]>(k, () => [])!.unshift(...a.reverse());
    case "LPOP": return list(k).shift() ?? null;
    case "LTRIM": if (db.has(k)) db.set(k, cut(list(k), +a[0], +a[1])); return "OK";
    case "LRANGE": return cut(list(k), +a[0], +a[1]);
    case "HSET": { const h = get<Map<string, string>>(k, () => new Map())!; for (let i = 0; i < a.length; i += 2) h.set(a[i], a[i + 1]); return 1; }
    case "HGET": return get<Map<string, string>>(k)?.get(a[0]) ?? null;
    case "HGETALL": return [...(get<Map<string, string>>(k) ?? [])].flat();
    case "HVALS": return [...(get<Map<string, string>>(k)?.values() ?? [])];
    case "HDEL": return get<Map<string, string>>(k)?.delete(a[0]) ? 1 : 0;
    case "HINCRBY": { const h = get<Map<string, string>>(k, () => new Map())!; const n = +(h.get(a[0]) ?? 0) + +a[1]; h.set(a[0], String(n)); return n; }
    case "SADD": { const s = get<Set<string>>(k, () => new Set())!; const n = s.size; a.forEach((x) => s.add(x)); return s.size - n; }
    case "SREM": return get<Set<string>>(k)?.delete(a[0]) ? 1 : 0;
    case "SRANDMEMBER": return [...(get<Set<string>>(k) ?? [])].slice(0, +a[0]);
    case "ZADD": {
      const xx = a[0] === "XX"; if (xx) a.shift();
      if (xx && get(k) === undefined) return 0;
      const z = get<Map<string, string>>(k, () => new Map())!; let added = 0;
      for (let i = 0; i < a.length; i += 2) { const has = z.has(a[i + 1]); if (xx && !has) continue; if (!has) added++; z.set(a[i + 1], a[i]); }
      return added;
    }
    case "ZREM": return a.filter((m) => get<Map<string, string>>(k)?.delete(m)).length;
    case "ZRANGE": { const r = cut(ranked(k), +a[0], +a[1]); return a[2] === "WITHSCORES" ? r.flat() : r.map((x) => x[0]); }
    case "ZREVRANGE": { const r = cut(ranked(k).reverse(), +a[0], +a[1]); return a[2] === "WITHSCORES" ? r.flat() : r.map((x) => x[0]); }
    case "ZCOUNT": return ranked(k).filter(([, s]) => +s >= score(a[0]) && +s <= score(a[1])).length;
    case "ZREMRANGEBYSCORE": { const x = ranked(k).filter(([, s]) => +s >= score(a[0]) && +s <= score(a[1])); x.forEach(([m]) => get<Map<string, string>>(k)!.delete(m)); return x.length; }
    case "ZREMRANGEBYRANK": { const x = cut(ranked(k), +a[0], +a[1]); x.forEach(([m]) => get<Map<string, string>>(k)!.delete(m)); return x.length; }
  }
  throw new Error(`ERR unknown command '${c}'`);
}

export const full = { on: false }; // pretend the month's free commands are used up
export const server = createServer((q, r) => {
  let b = "";
  q.on("data", (c) => (b += c));
  q.on("end", () => r.end(JSON.stringify(JSON.parse(b).map((x: (string | number)[]) => {
    if (full.on) return { error: "ERR max requests limit exceeded. Limit: 500000, Usage: 500000." };
    try { return { result: run(x) }; } catch (e) { console.error("fake redis:", x.join(" "), (e as Error).message); return { error: (e as Error).message }; }
  }))));
});

if (process.argv[1]?.endsWith("fake-redis.ts")) server.listen(8799, () => console.log("fake Redis on http://localhost:8799"));
