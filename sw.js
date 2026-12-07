const CACHE = 'tw-finals-v4';
const SHELL = ["./","index.html","player-search.js","core.js","core.css","app.css","court.jpg","app.js","member.js","eventinfo.js","region.js","config.js","chicks.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png"];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(path => new Request(path, {cache:'reload'})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const cached = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, {cache:'no-cache'}).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!cached) return net;
    const slow = new Promise(res => setTimeout(() => res(cached), 3000));
    return Promise.race([net.catch(() => cached), slow]);
  })());
});
