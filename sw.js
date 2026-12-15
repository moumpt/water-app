// 오프라인에서도 열리도록 앱 파일과 픽셀 글꼴을 저장해 둔다.
// 파일을 고치면 VERSION을 올려야 휴대폰에 새 버전이 반영된다.
const VERSION = 'water-v4';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/icon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 네트워크를 먼저 쓰고, 연결이 없으면 저장본을 보여준다.
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const cacheable = url.origin === location.origin || url.hostname === 'cdn.jsdelivr.net';
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (cacheable && (response.ok || response.type === 'opaque')) {
          const copy = response.clone();
          caches.open(VERSION).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then(hit => hit || (event.request.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});
