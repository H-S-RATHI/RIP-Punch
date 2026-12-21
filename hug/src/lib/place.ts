/* Shared by the API routes: where a request comes from, and safe reading of stored JSON. */
export type Place = { city: string; country: string };

export const parse = <T,>(s: unknown): T | null => { try { return typeof s === "string" ? (JSON.parse(s) as T) : null; } catch { return null; } };

/* Vercel adds these headers for free: a rough city from the connection. Locally they're missing: "somewhere". */
export const place = (req: Request): Place => ({
  city: decodeURIComponent(req.headers.get("x-vercel-ip-city") ?? "").slice(0, 60) || "somewhere",
  country: (req.headers.get("x-vercel-ip-country") ?? "").slice(0, 2),
});

/* city the browser found (when location is allowed); anything odd falls back to the connection's city */
export const placeFrom = (req: Request, body: { city?: unknown; country?: unknown }): Place => {
  const city = typeof body.city === "string" ? body.city.normalize().trim() : "";
  const country = typeof body.country === "string" ? body.country : "";
  return /^[\p{L}\p{M} .'’-]{1,60}$/u.test(city) && /^[A-Z]{2}$/.test(country) ? { city, country } : place(req);
};
