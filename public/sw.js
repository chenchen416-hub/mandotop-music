const SHELL_CACHE = 'mandotop-shell-__BUILD_HASH__';
const IMAGE_CACHE = 'mandotop-artwork-v2';

const BASE_URL = new URL('./', self.location.href).href;
const PRECACHE_REL_PATHS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/favicon.svg',
  /*__PRECACHE_ASSETS__*/
];

const PRECACHE_URLS = PRECACHE_REL_PATHS.map((p) => new URL(p, BASE_URL).href);
const INDEX_URL = new URL('./index.html', BASE_URL).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== IMAGE_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const AUDIO_EXT_RE = /\.(m4a|mp3|flac|wav|aac|ogg|opus)(\?|$)/i;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept Range requests, audio streams, library manifest, or dynamic APIs (prevents iOS Safari <audio> seeking issues & stale track lists)
  if (
    request.headers.has('range') ||
    request.destination === 'audio' ||
    AUDIO_EXT_RE.test(url.pathname) ||
    url.pathname.includes('/audio/') ||
    url.pathname.endsWith('/library.json') ||
    url.pathname.includes('/api/') ||
    url.pathname.includes('stream.view') ||
    url.pathname.includes('/Audio/')
  ) {
    return;
  }

  // Cache cover artwork images (stale-while-revalidate, including Cloud R2/OSS/COS covers)
  if (
    request.destination === 'image' &&
    (url.hostname.includes('mzstatic.com') ||
      url.pathname.includes('getCoverArt') ||
      url.pathname.includes('/covers/'))
  ) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res.ok || res.type === 'opaque') {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      }),
    );
    return;
  }

  // Only handle same-origin app shell assets within our scope
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(BASE_URL)) return;

  // Navigation requests: fast network race (1.8s timeout) with instant offline shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(INDEX_URL);
        const netPromise = fetch(request)
          .then((res) => {
            if (res.ok) {
              cache.put(INDEX_URL, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (!cached) {
          const fresh = await netPromise;
          return fresh || new Response('Offline', { status: 503 });
        }

        const timeoutPromise = new Promise((resolve) =>
          setTimeout(() => resolve(null), 1800),
        );
        const winner = await Promise.race([netPromise, timeoutPromise]);
        return winner || cached;
      })(),
    );
    return;
  }

  // Static JS/CSS/icons: cache-first with background refresh for instant offline shell launch
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((res) => {
          if (res.ok) {
            cache.put(request, res.clone());
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkPromise;
    }),
  );
});
