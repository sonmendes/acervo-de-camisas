const CACHE = 'acervo-v39';
const ASSETS = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'icon.svg',
  'logo.png', 'logo-simbolo.png', 'icon-192.png', 'icon-512.png',
  'manifest.webmanifest', 'seed-camisas.json'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // API/Supabase/fotos remotas: sempre rede, nunca cache
  if (e.request.method !== 'GET' || url.origin !== location.origin ||
      url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
