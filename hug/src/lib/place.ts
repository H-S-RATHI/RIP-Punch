/* Where a request comes from, always as a real town from our own list (GeoNames, 64,000 towns), so nobody can put their
   own words in front of a stranger, and no map company ever sees where people are. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type Place = { city: string; country: string };
export type Spot = Place & { lat?: number; lon?: number };
type Town = { id: number; city: string; country: string; lat: number; lon: number; reach: number };

let list: Town[] | null = null;
let byId: Map<number, Town>;
function towns() {
  if (!list) {
    let raw = "";
    try { raw = readFileSync(join(process.cwd(), "src/data/towns.tsv"), "utf8").trimEnd(); } catch (e) { console.error(e); } // without it, holds still work: the connection's own town is used
    list = raw ? raw.split("\n").map((l) => {
      const [id, city, country, lat, lon, reach] = l.split("\t");
      return { id: +id, city, country, lat: +lat, lon: +lon, reach: +reach };
    }) : [];
    byId = new Map(list.map((t) => [t.id, t]));
  }
  return list;
}
export const town = (id: unknown) => (typeof id === "number" && towns() ? byId.get(id) ?? null : null);

/* The town you're in: the nearest one, where big cities reach further than villages (reach = km, from population).
   Farther than 150 km from every town (a ship, a desert) = none. */
export function nearest(lat: number, lon: number, country = ""): Town | null {
  const k = Math.cos((lat * Math.PI) / 180);
  let best: Town | null = null, score = Infinity;
  for (const t of towns()) {
    if (country && t.country !== country) continue;
    const dy = (t.lat - lat) * 111, dx = ((((t.lon - lon + 540) % 360) + 360) % 360 - 180) * 111 * k;
    const s = Math.sqrt(dx * dx + dy * dy) / t.reach;
    if (s < score && s * t.reach < 150) { score = s; best = t; }
  }
  return best;
}

/* A rough guess from the connection: Vercel adds these headers. Locally they're missing: "somewhere". */
export function place(req: Request): Spot {
  const h = (k: string) => req.headers.get(`x-vercel-ip-${k}`) ?? "";
  const country = /^[A-Z]{2}$/.test(h("country")) ? h("country") : "";
  const lat = parseFloat(h("latitude")), lon = parseFloat(h("longitude"));
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    const t = nearest(lat, lon, country);
    if (t) return { city: t.city, country: t.country, lat: t.lat, lon: t.lon };
  }
  let city = "";
  try { city = decodeURIComponent(h("city")).slice(0, 60); } catch { /* odd header */ }
  return { city: city || "somewhere", country };
}

/* the town the browser found (when location is allowed), else the guess */
export function spot(req: Request, body: Record<string, unknown>): Spot {
  const t = town(body.town);
  return t ? { city: t.city, country: t.country, lat: t.lat, lon: t.lon } : place(req);
}
export const pub = ({ city, country }: Place): Place => ({ city, country });
