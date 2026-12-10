// JoachimKantola PT – pushaviseringar och offline-läge.
// Appen hämtas alltid från nätet först (så uppdateringar kommer direkt) och sparas som reserv när det saknas täckning.
const CACHE = 'jkpt-v1';
const CORE = ['./', './index.html', './manifest-v2.webmanifest', './icon-192-v3.png', './icon-512-v3.png', './apple-touch-icon-v3.png',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => {}))))); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const same = u.origin === self.location.origin, cdn = u.hostname === 'cdn.jsdelivr.net';
  if (!same && !cdn) return; // Supabase m.m. går alltid direkt mot nätet
  if (same && !u.pathname.startsWith('/app')) return;
  const isPage = r.mode === 'navigate' || u.pathname.endsWith('/app/') || u.pathname.endsWith('index.html');
  if (isPage) {
    e.respondWith((async () => {
      try { const res = await fetch(r); const c = await caches.open(CACHE); c.put('./index.html', res.clone()); return res; }
      catch (_) { return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error(); }
    })());
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(r);
    const net = fetch(r).then(async (res) => { if (res.ok) { const c = await caches.open(CACHE); c.put(r, res.clone()); } return res; }).catch(() => null);
    return hit || (await net) || Response.error();
  })());
});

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
