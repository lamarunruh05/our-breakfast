// Service worker: shows push notifications even when the app is closed.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const orderId = d.orderId || null;
  e.waitUntil(self.registration.showNotification(d.title || 'Our Breakfast', {
    body: d.body || '',
    tag: d.tag,
    renotify: true,
    icon: '/icon-192.png?v=2',
    badge: '/badge-96.png?v=2',
    vibrate: [120, 60, 120],
    actions: orderId ? [{ action: 'out', title: 'Out of stock' }, { action: 'unavailable', title: 'Not today' }] : [],
    data: { url: d.url || '/', orderId },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url, orderId } = e.notification.data || {};
  let target = url || '/';
  if (orderId) target = '/?order=' + encodeURIComponent(orderId) + (e.action ? '&reply=' + e.action : '') + '#order';
  const full = new URL(target, self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        c.postMessage({ type: 'open', url: target });
        return c.focus();
      }
    }
    return self.clients.openWindow(full);
  })());
});

self.addEventListener('fetch', () => {});
