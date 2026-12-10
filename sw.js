// Keeps the app's own files on the phone. Pages and files try the internet first, then the saved copy.
const CACHE = 'livepin-1.0.0-1796919300436';
const FILES = ["./","app-icons/app-icon-192.png","app-icons/app-icon-512.png","app-icons/app-icon.ico","app-icons/apple-touch-icon.png","app.js","assets/mymp-wordmark.png","bales.js","income.js","index.html","label.js","manifest.webmanifest","phone.js","server-routes.js","shipping.js","style.css","trends.js","vendor/lucide.js","vendor/niimbluelib.js","vendor/pdf-lib.js","vendor/pdf.mjs","vendor/pdf.worker.mjs","vendor/qrcode.js"];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
