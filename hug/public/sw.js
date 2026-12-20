/* Hold On service worker: shows "someone held on with you" pushes, and opens the app when tapped. */
self.addEventListener("push", (e) => {
  const d = e.data ? e.data.json() : { title: "Hold On", body: "Someone held on with you 🧡" };
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: "/icon-192.png", badge: "/icon-192.png", tag: "held" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) return c.navigate("/").then((w) => (w || c).focus());
      return clients.openWindow("/");
    }),
  );
});
