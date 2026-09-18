const CACHE_NAME = 'lefran-cache-v9';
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
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        // Se o ficheiro já estiver no cache, devolve imediatamente
        if (response) {
          return response;
        }
        
        // Se não estiver, vai buscar à internet
        return fetch(event.request).then(networkResponse => {
          // Se for um áudio do GitHub, guarda uma cópia no cache para a próxima vez! (Offline Real)
          if (event.request.url.includes('raw.githubusercontent.com') && event.request.url.endsWith('.mp3')) {
            let cacheCopy = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, cacheCopy);
            });
          }
          return networkResponse;
        }).catch(() => {
          // Fallback seguro caso esteja totalmente sem internet
          console.warn("Offline: Ficheiro não encontrado no cache.");
        });
      })
  );
});