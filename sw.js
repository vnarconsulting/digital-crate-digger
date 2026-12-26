/* Keeps a copy of the app so it opens without a connection. New versions are picked up on the next visit. */
const CACHE = 'crate-v2';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'art.js', 'artists.js', 'core.js', 'vendor/qrcode.js', 'manifest.webmanifest', 'icons/icon-192.png', 'fonts/archivo-latin.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request; // a shared link in the address is never stored
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
    return r;
  }).catch(() => caches.match(key)));
});
