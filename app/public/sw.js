// Service worker Finora: cache cangkang statis (network-first, jatuh ke cache bila offline). API TIDAK PERNAH di-cache.
const CACHE = 'finora-shell-v4';
const SHELL = ['/', '/app.css?v=1', '/i18n.js?v=1', '/core.js?v=1', '/tx.js?v=1', '/screens.js?v=1', '/reports.js?v=1', '/settings.js?v=2', '/app.js?v=1', '/icon.svg', '/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return; // API: langsung ke jaringan
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') { const c = await caches.open(CACHE); c.put(req.mode === 'navigate' ? '/' : req, res.clone()).catch(() => {}); }
      return res;
    } catch (err) {
      const hit = await caches.match(req.mode === 'navigate' ? '/' : req, { ignoreSearch: false });
      if (hit) return hit;
      throw err;
    }
  })());
});
