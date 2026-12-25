/* Hold On service worker.
   Opens fast and works offline: a page comes from the network if it answers within 3 seconds, else from the copy kept here
   (some mobile networks freeze for 5-30 s at times). Every new version of the site gets its own name (?v=, see
   components/app.tsx), so it keeps fresh copies and throws the old ones away.
   Notifications: shown without a sound at night, and open the right page when tapped. */
const V = new URL(self.location).searchParams.get("v") || "0";
const PAGES = ["/", "/live", "/hug", "/sky", "/heart", "/you", "/about"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(V), files = new Set(["/felt.png"]);
    for (const p of PAGES) {
      const r = await fetch(p, { cache: "no-cache" });
      if (!r.ok) continue;
      await c.put(p, r.clone());
      for (const [f] of (await r.text()).matchAll(/\/_next\/static\/[\w./~-]+\.(?:js|css|woff2)/g)) files.add(f);
    }
    await Promise.all([...files].map((f) => c.add(f).catch(() => {})));
  })().catch(() => {})); // offline while installing: pages are kept as they're opened
});
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  // the version before this one stays too: a page that's still open may need more of its files
  for (const k of (await caches.keys()).filter((k) => k !== V).slice(0, -1)) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin || u.pathname.startsWith("/api/")) return;
  if (u.pathname.startsWith("/_next/static/") || u.pathname === "/felt.png") e.respondWith(kept(r));
  else if (r.mode === "navigate") e.respondWith(page(e, r, u.pathname));
});
/* built files never change: once is enough */
async function kept(r) {
  const had = await caches.match(r);
  if (had) return had;
  const got = await fetch(r);
  if (got.ok) (await caches.open(V)).put(r, got.clone());
  return got;
}
async function page(e, r, path) {
  const c = await caches.open(V), had = await c.match(path);
  const net = fetch(r).then((got) => { if (got.ok && PAGES.includes(path)) c.put(path, got.clone()); return got; });
  e.waitUntil(net.catch(() => {}));
  if (!had) return net.catch(async () => (await c.match("/")) || Response.error());
  return Promise.race([net.catch(() => had), new Promise((ok) => setTimeout(ok, 3000, had))]);
}

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* an empty push */ }
  const url = d.url || "/", hour = new Date().getHours(), night = hour >= 22 || hour < 8;
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "Hold On", { body: d.body || "Someone held on with you.", icon: "/icon-192.png", badge: "/badge.png", tag: url, renotify: !night, silent: night, data: url }),
    self.clients.matchAll({ type: "window" }).then((open) => open.forEach((w) => w.postMessage("news"))), // an open page shows it right away
  ]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data || "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (open) => {
    for (const w of open) try { await w.navigate(url); return await w.focus(); } catch { /* not ours to steer: try the next */ }
    return self.clients.openWindow(url);
  }));
});
