// Service worker of the app. It only shows a friendly page when there is no internet connection.
// Pages, member data and videos are never stored, so members always get the latest version.
// OneSignal has its own worker in /push/onesignal/ and is not affected.
const CACHE = 'gop-offline-v1';
const FILES = ['/offline.html', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gop-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
  } else if (new URL(e.request.url).pathname === '/icons/icon-192.png') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/icons/icon-192.png')));
  }
});
