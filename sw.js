'use strict';

const root = self.registration.scope;
const cacheName = 'pulse-shell-v1:' + root;
const local = file => new URL(file, root).href;
const types = new Map([
  [root, 'text/html'],
  [local('manifest.webmanifest'), 'application/manifest+json'],
  [local('icon-192.png'), 'image/png'],
  [local('icon-512.png'), 'image/png']
]);

// Only cache the static shell. Avoid caching sign-in redirects and error pages.
function usable(key, response) {
  if (response.status !== 200 || response.redirected) return false;
  const type = (response.headers.get('content-type') || '').split(';')[0];
  if (key === local('manifest.webmanifest')) {
    return ['application/manifest+json', 'application/json', 'application/octet-stream'].includes(type);
  }
  return type === types.get(key);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await Promise.all([...types.keys()].map(async key => {
      const response = await fetch(key, { cache: 'no-store' });
      if (usable(key, response)) await cache.put(key, response);
      else if (key === root) throw new Error('Pulse app unavailable');
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  url.search = '';
  const key = url.href === local('index.html') ? root : url.href;
  if (!types.has(key)) return;
  // Let the separate download page fetch the original file directly.
  if (key === root && request.mode !== 'navigate') return;

  // Refresh the offline copy on every successful load, even if sw.js is unchanged.
  const online = fetch(request, { cache: 'no-cache' });
  event.waitUntil(online.then(response => {
    if (!usable(key, response)) return;
    const copy = response.clone();
    return caches.open(cacheName).then(cache => cache.put(key, copy));
  }).catch(() => {}));

  event.respondWith(online.catch(async error => {
    const cache = await caches.open(cacheName);
    const saved = await cache.match(key, { ignoreVary: true });
    if (!saved) throw error;
    return saved;
  }));
});
