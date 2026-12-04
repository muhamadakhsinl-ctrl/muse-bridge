// Muse Bridge service worker: cache the app shell so the PWA works offline-ish
// and stays installable. API, SSE and health always go to the network.
const CACHE = 'muse-bridge-v2';
const SHELL = ['/chat', '/dashboard', '/board', '/manifest.json', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.pathname.startsWith('/api') || u.pathname === '/events' || u.pathname === '/health' || u.pathname === '/board.json') return; // network only
  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request)
          .then((net) => {
            const copy = net.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
            return net;
          })
          .catch(() => caches.match('/chat'))
    )
  );
});
