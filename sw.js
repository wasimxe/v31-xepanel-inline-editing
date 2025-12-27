const CACHE_NAME = `xe-panel-cache-${new URL(self.location).searchParams.get("version") || 'v1'}`;
const TEST_MODE = self.location.search.includes('testMode=true');
const EXCLUDED_URLS = [
    '/api/',
    '/login',
    '/logout',
    'analytics',
    'tracking'
];

self.addEventListener('install', event => {
    if (TEST_MODE) {
        self.skipWaiting();
        return;
    }
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(cacheNames => Promise.all(
                cacheNames
                    .filter(name => name.startsWith('xe-panel-') && name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            ))
            .then(() => {
                self.clients.claim();
                return self.clients.matchAll();
            })
            .then(clients => {
                clients.forEach(client => client.postMessage({ type: 'SW_UPDATED' }));
            })
    );
});

self.addEventListener('fetch', event => {
    if (TEST_MODE) {
        event.respondWith(
            fetch(event.request, { cache: 'no-store' })
                .catch(() => caches.match(event.request))
        );
        return;
    }

    if (event.request.method !== 'GET') return;

    const requestUrl = new URL(event.request.url);
    const shouldExclude = EXCLUDED_URLS.some(excludedUrl =>
        requestUrl.pathname.includes(excludedUrl) || requestUrl.href.includes(excludedUrl)
    );

    if (shouldExclude) {
        event.respondWith(fetch(event.request));
        return;
    }

    event.respondWith(
        caches.match(event.request)
            .then(cachedResponse => cachedResponse || fetch(event.request).then(networkResponse => {
                if (networkResponse.status === 200) {
                    const responseClone = networkResponse.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
                }
                return networkResponse;
            }))
    );
});