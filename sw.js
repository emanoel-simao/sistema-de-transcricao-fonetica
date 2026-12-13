const CACHE_NAME = 'lefran-cache-v30';
const MEDIA_CACHE_NAME = 'lefran-media-v29';
const urlsToCache = [
  './',
  './index.html',
  './css/style.css',
  './js/script.js',
  './manifest.json'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        return cache.addAll(urlsToCache);
      })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cache => {
          if (cache !== CACHE_NAME && cache !== MEDIA_CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  const isMediaRequest =
    requestUrl.pathname.includes('/video/') ||
    requestUrl.pathname.includes('/audio/');

  if (isMediaRequest) {
    event.respondWith(
      caches.open(MEDIA_CACHE_NAME).then(async mediaCache => {
        const cachedResponse = await mediaCache.match(event.request);
        if (cachedResponse) {
          return cachedResponse;
        }

        const networkResponse = await fetch(event.request);
        if (networkResponse && networkResponse.status === 200) {
          mediaCache.put(event.request, networkResponse.clone());
        }
        return networkResponse;
      }).catch(() => fetch(event.request))
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const cacheCopy = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, cacheCopy);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then(response => {
          if (response) {
            return response;
          }
          console.warn("Offline: Ficheiro não encontrado no cache.");
        });
      })
  );
});