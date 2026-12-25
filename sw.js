/* 涂库网页版 · 离线缓存（在线时优先取新版本，离线时回退缓存） */
const CACHE = 'tuku-web-v28';
const SEMANTIC_RUNTIME_CACHE = 'tuku-semantic-runtime-v1';
const SEMANTIC_MODEL_CACHE = 'tuku-semantic-model-v1';
const ASSETS = [
  './',
  './index.html',
  './css/styles.css?v=28',
  './icons/favicon.ico?v=28&i=2',
  './icons/favicon-16x16.png?v=28&i=2',
  './icons/favicon-32x32.png?v=28&i=2',
  './icons/apple-touch-icon.png?v=28&i=2',
  './icons/icon-192.png?v=28&i=2',
  './icons/icon-512.png?v=28&i=2',
  './vendor/sql-wasm.js',
  './vendor/sql-wasm.wasm',
  './vendor/fflate.js',
  './js/storage.js?v=28',
  './js/theme.js?v=28',
  './js/widgets.js?v=28',
  './js/semantic.js?v=28',
  './js/semantic_search.js?v=28',
  './js/workers/semantic.worker.js?v=28',
  './js/app.js?v=28',
  './js/userdata.js?v=28',
  './js/canvas_link.js?v=28',
  './js/pages/gallery.js?v=28',
  './js/pages/image_manage.js?v=28',
  './js/pages/detail.js?v=28',
  './js/pages/edit.js?v=28',
  './js/pages/import.js?v=28',
  './js/pages/search.js?v=28',
  './js/pages/settings.js?v=28',
  './js/pages/tag_manage.js?v=28',
  './canvas.html',
  './css/canvas.css?v=28',
  './vendor/konva.min.js',
  './js/pages/canvas.js?v=28',
];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== CACHE && k !== SEMANTIC_RUNTIME_CACHE && k !== SEMANTIC_MODEL_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) {
    // 模型由页面自己写入 tuku-semantic-model-v1，这里不再重复缓存。
    if (url.pathname.includes('/models/')) return;
    // 模型运行时按需加载，随后放进稳定缓存，跨应用版本保留。
    if (url.pathname.includes('/vendor/semantic/')) {
      event.respondWith((async () => {
        const cache = await caches.open(SEMANTIC_RUNTIME_CACHE);
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const resp = await fetch(event.request);
        if (resp && resp.ok) cache.put(event.request, resp.clone()).catch(() => {});
        return resp;
      })());
      return;
    }
  }
  event.respondWith(
    fetch(event.request, { cache: 'no-store' }).then((resp) => {
      if (resp && resp.status === 200) {
        const copy = resp.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
      }
      return resp;
    }).catch(() => caches.match(event.request).then((cached) => cached || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
