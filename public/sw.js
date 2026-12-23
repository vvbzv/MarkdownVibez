/* MarkdownVibez service worker: precaches every built file so the app opens offline after one visit.
 * Pages are network-first (updates arrive when online); hashed assets are cache-first. */
// The build replaces this list with every emitted file and bumps the cache name (see vite.config.ts).
// The page is stored as '/': hosts redirect /index.html there, and browsers reject a redirected page offline.
const PRECACHE = ['/'];
const CACHE_NAME = 'markdownvibez-dev';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      if (request.mode === 'navigate') {
        try {
          const response = await fetch(request);
          if (response.ok && url.pathname === '/') cache.put('/', response.clone());
          return response;
        } catch (err) {
          const shell = await cache.match('/');
          if (shell) return shell;
          throw err;
        }
      }
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') cache.put(request, response.clone());
      return response;
    })
  );
});
