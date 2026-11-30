// Service worker du site Novely : garde l'application disponible hors connexion.
// Les tomes téléchargés sont conservés par l'application elle-même (IndexedDB).
const CACHE = 'novely-__CACHE_VERSION__';
const BASE = '__BASE__';
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('novely-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function store(request, response) {
  if (response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;

  // Page et catalogue : réseau d'abord (nouvelle version dès qu'elle est publiée), cache hors connexion.
  if (request.mode === 'navigate' || url.pathname === BASE || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/library/catalogue.json')) {
    event.respondWith(
      fetch(request)
        .then((response) => store(request, response))
        .catch(() =>
          caches
            .match(request, { ignoreSearch: true })
            .then((hit) => hit || caches.match(BASE)),
        ),
    );
    return;
  }

  // Fichiers de l'application : cache d'abord.
  event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((response) => store(request, response))));
});
