/* Hold On service worker: shows pushes ("someone held on with you", "a stranger is waiting"), opens the right page when tapped. */
self.addEventListener("install", () => self.skipWaiting()); // a new version takes over right away
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  const d = e.data ? e.data.json() : { title: "Hold On", body: "Someone held on with you 🧡" };
  const url = d.url || "/";
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: "/icon-192.png", badge: "/icon-192.png", tag: url === "/" ? "held" : "live", data: url }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data || "/";
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) return c.navigate(url).then((w) => (w || c).focus());
      return clients.openWindow(url);
    }),
  );
});
