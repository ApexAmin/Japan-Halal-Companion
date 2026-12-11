// Japan Halal Companion - service worker: offline app shell, libraries, visited map tiles, API fallbacks
const VERSION = 'v28';
const SHELL = 'jhc-shell-' + VERSION;
const RUNTIME = 'jhc-runtime-' + VERSION;
const TILES = 'jhc-tiles-v1';
const TILE_CAP = 700;
const SAME_ORIGIN = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
const LIBRARIES = [
  "https://cdn.tailwindcss.com",
  "https://cdn.jsdelivr.net/npm/maplibre-gl@2.2.1/dist/maplibre-gl.css",
  "https://cdn.jsdelivr.net/npm/maplibre-gl@2.2.1/dist/maplibre-gl.js",
  "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",
  "https://fonts.googleapis.com",
  "https://fonts.gstatic.com",
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap"
];
const CDN_HOSTS = ['cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'tessdata.projectnaptha.com'];
const API_HOSTS = ['api.open-meteo.com', 'geocoding-api.open-meteo.com', 'api.aladhan.com', 'nominatim.openstreetmap.org', 'world.openfoodfacts.org'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.allSettled(SAME_ORIGIN.map(u => cache.add(u)));
    await Promise.allSettled(LIBRARIES.map(async u => { const r = await fetch(new Request(u, { mode: 'no-cors' })); await cache.put(u, r); }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== RUNTIME && k !== TILES) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function put(name, req, res, allowOpaque) {
  if (res && (res.ok || (allowOpaque && res.type === 'opaque'))) { try { await (await caches.open(name)).put(req, res.clone()); } catch (err) {} }
}
function timeout(p, ms) {
  return new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('timeout')), ms); p.then(v => { clearTimeout(t); resolve(v); }, er => { clearTimeout(t); reject(er); }); });
}
async function networkFirst(req, name, ms) {
  try {
    const res = await (ms ? timeout(fetch(req), ms) : fetch(req));
    await put(name, req, res, false);
    return res;
  } catch (err) {
    const hit = await caches.match(req);
    if (hit) return hit;
    if (req.mode === 'navigate') { const shell = (await caches.match('./index.html')) || (await caches.match('./')); if (shell) return shell; }
    return Response.error();
  }
}
async function staleWhileRevalidate(e, req, name, allowOpaque) {
  const hit = await (await caches.open(name)).match(req);
  const net = fetch(req).then(async res => { await put(name, req, res, allowOpaque); return res; }).catch(() => null);
  if (hit) { e.waitUntil(net); return hit; }
  return (await net) || Response.error();
}
async function tileCacheFirst(req) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type !== 'opaque') {
      await cache.put(req, res.clone());
      const keys = await cache.keys();
      for (let i = 0; i < keys.length - TILE_CAP; i++) await cache.delete(keys[i]);
    }
    return res;
  } catch (err) { return Response.error(); }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') return e.respondWith(networkFirst(req, SHELL, 3500));
  if (url.origin === self.location.origin) return e.respondWith(staleWhileRevalidate(e, req, SHELL, false));
  if (url.hostname === 'tiles.openfreemap.org') {
    const doc = /\/(styles|fonts|sprites?)\//.test(url.pathname) || /\.json$/.test(url.pathname);
    return e.respondWith(doc ? staleWhileRevalidate(e, req, RUNTIME, false) : tileCacheFirst(req));
  }
  if (url.hostname === 'server.arcgisonline.com') return e.respondWith(tileCacheFirst(req));
  if (CDN_HOSTS.includes(url.hostname)) return e.respondWith(staleWhileRevalidate(e, req, SHELL, true));
  if (API_HOSTS.includes(url.hostname)) return e.respondWith(networkFirst(req, RUNTIME, 6000));
});
