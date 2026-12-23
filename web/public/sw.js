// Shows Cleo's messages through the computer or phone, even when the site is closed, and opens the right page when tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let n = { title: 'Cleo', body: '', link: '/inbox' };
  try { n = { ...n, ...e.data.json() }; } catch { /* an empty push still says something is waiting */ }
  // The same tag as the message an open tab shows, so one replaces the other.
  e.waitUntil(self.registration.showNotification(n.title, { body: n.body, icon: '/icon.png', tag: n.title, data: n.link }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const to = new URL(e.notification.data || '/inbox', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => (tabs[0] ? tabs[0].focus().then((t) => t.navigate(to)).catch(() => self.clients.openWindow(to)) : self.clients.openWindow(to))));
});
