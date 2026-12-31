const CACHE_NAME = 'cp101-lab-v8';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './program.css',
  './program.js',
  './manifest.webmanifest',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first with cache fallback: online devices get new releases on the next open.
// Weak Wi-Fi can connect but never answer, so fall back to the cached copy after a short wait.
// The slow request keeps running and refreshes the cache for next time.
const NETWORK_TIMEOUT_MS = 3000;
// Cancel dead requests eventually, or they hold connections open and block recovery.
const ABORT_MS = 10000;
// After one timeout, skip the wait for the page's other files instead of stalling on each in turn.
const SLOW_NETWORK_MS = 30000;
let slowUntil = 0;

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).origin !== self.location.origin) return;

  const controller = new AbortController();
  const network = fetch(event.request, { cache: 'no-cache', signal: controller.signal }).then(async resp => {
    slowUntil = 0;
    if (resp.status === 200 && resp.type === 'basic') {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(event.request, resp.clone());
      } catch (_) { /* storage full: still serve the page */ }
    }
    return resp;
  });
  event.waitUntil(network.catch(() => {}));

  event.respondWith((async () => {
    const cached = await caches.match(event.request) ||
      (event.request.mode === 'navigate' ? await caches.match('./index.html') : undefined);
    if (!cached) return network;
    const abortTimer = setTimeout(() => controller.abort(), ABORT_MS);
    network.catch(() => {}).finally(() => clearTimeout(abortTimer));
    if (Date.now() < slowUntil) return cached;
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => {
        slowUntil = Date.now() + SLOW_NETWORK_MS;
        resolve(cached);
      }, NETWORK_TIMEOUT_MS);
    });
    const fresh = network.then(resp => (resp.status >= 500 ? cached : resp), () => cached)
      .finally(() => clearTimeout(timer));
    return Promise.race([fresh, timeout]);
  })());
});
