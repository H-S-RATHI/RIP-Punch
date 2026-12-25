/* GET ?lat=30.84&lon=76.94 → the town there. The page sends coordinates rounded to about 1 km; they are not saved, and
   no other company sees them. The answer never changes, so the edge keeps it for a month. */
import { bad, json } from "../../../lib/server.ts";
import { nearest } from "../../../lib/place.ts";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const lat = parseFloat(q.get("lat") ?? ""), lon = parseFloat(q.get("lon") ?? "");
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return bad("bad coordinates");
  const t = nearest(lat, lon);
  return json(t ? { id: t.id, city: t.city, country: t.country } : { id: null }, 200, { "Cache-Control": "public, max-age=86400, s-maxage=2592000" });
}
