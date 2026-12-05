/* ANTOO · Service Worker
 * - HTML/JS/CSS/JSON del sitio: red primero (siempre la versión nueva) con copia local si no hay conexión.
 * - Fuentes, íconos e imágenes: caché primero (casi nunca cambian).
 * - Nunca toca la API, el video (peticiones Range) ni otros orígenes salvo las imágenes de TMDB.
 */
const VERSION = 'antoo-v1';
const SHELL = `${VERSION}-shell`;
const STATIC = `${VERSION}-static`;
const IMAGES = `${VERSION}-images`;
const MAX_IMAGES = 300;
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then(cache => cache.addAll(['/', '/antoopelis/', '/assets/fonts/fonts.css']))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (!key.startsWith(VERSION)) await caches.delete(key);
      await self.clients.claim();
    })()
  );
});

const isStaticAsset = url => /\.(?:woff2?|png|webp|jpe?g|svg|ico)$/i.test(url.pathname);

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
    const response = await fetch(request, { signal: controller.signal });
    clearTimeout(timer);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = (await cache.match(request)) || (await caches.match(request, { ignoreSearch: true }));
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const fallback = await cache.match(new URL(request.url).pathname.startsWith('/antoopelis') ? '/antoopelis/' : '/');
      if (fallback) return fallback;
    }
    throw error;
  }
}

async function cacheFirst(request, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') {
    cache.put(request, response.clone());
    if (limit) trim(cache, limit);
  }
  return response;
}

async function trim(cache, limit) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin === 'https://image.tmdb.org') {
    event.respondWith(cacheFirst(request, IMAGES, MAX_IMAGES));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request, STATIC));
  else event.respondWith(networkFirst(request, SHELL));
});
