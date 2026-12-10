// JoachimKantola PT – tar emot pushaviseringar (lagchatten). Ingen cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'JK PT', {
      body: d.body || '',
      icon: 'icon-192-v3.png',
      badge: 'icon-192-v3.png',
      tag: d.tag || undefined,
      renotify: !!d.tag,
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url: d.url || '/app/', chat: d.chat || null, go: d.go || null, name: d.name || null },
    });
    try {
      if (self.navigator.setAppBadge) {
        const n = (await self.registration.getNotifications()).length;
        await self.navigator.setAppBadge(n);
      }
    } catch (x) {}
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url, chat, go, name } = e.notification.data || {};
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of cs) {
      if (c.url.includes('/app/')) {
        await c.focus();
        if (chat || go) c.postMessage({ chat, go, name });
        return;
      }
    }
    await self.clients.openWindow(url || '/app/');
  })());
});
