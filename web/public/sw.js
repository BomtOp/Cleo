// Shows Cleo's messages through the computer or phone while the site is open in another tab, and opens the right page when tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const to = new URL(e.notification.data || '/inbox', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => (tabs[0] ? tabs[0].focus().then((t) => t.navigate(to)) : self.clients.openWindow(to))));
});
