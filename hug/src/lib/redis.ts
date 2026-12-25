/* Upstash Redis over REST (no SDK). Vercel Marketplace → Upstash sets KV_REST_API_URL / KV_REST_API_TOKEN.
   The free plan allows 500,000 commands a month, so every route is written to use as few as it can. */
const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
export const READY = Boolean(URL_ && TOKEN);
export const MONTH = 30 * 86400;

/* thrown when the month's free commands are used up: the pages then say so calmly and keep holds on the device */
export class Full extends Error {}
const fail = (text: string) => (/max requests limit|exceed/i.test(text) ? new Full(text) : new Error(`redis: ${text.slice(0, 200)}`));

export async function redis(...cmds: (string | number)[][]): Promise<unknown[]> {
  if (!cmds.length) return [];
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(cmds),
    cache: "no-store",
  });
  if (!r.ok) throw fail(`${r.status} ${await r.text().catch(() => "")}`);
  const out = (await r.json()) as { result?: unknown; error?: string }[];
  const broken = out.find((x) => x.error);
  if (broken) throw fail(broken.error!);
  return out.map((x) => x.result);
}

/* HGETALL comes back over REST as [field, value, field, value, …] */
export const fields = (r: unknown): Record<string, string> => {
  if (!Array.isArray(r)) return (r as Record<string, string> | null) ?? {};
  const o: Record<string, string> = {};
  for (let i = 0; i + 1 < r.length; i += 2) o[r[i]] = r[i + 1];
  return o;
};

export const parse = <T,>(s: unknown): T | null => { try { return typeof s === "string" ? (JSON.parse(s) as T) : null; } catch { return null; } };
export const parseAll = <T,>(r: unknown): T[] => (Array.isArray(r) ? r.map((s) => parse<T>(s)).filter((x): x is T => x !== null) : []);
