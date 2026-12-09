const VERSION = '20261209-exam-runtime-091';
const CACHE_NAME = 'damsan-exam-v' + VERSION;

// PWA-INSTALL-081A: all student runtime dependencies required before login
// are same-origin CORE_ASSETS. A public CDN outage must not prevent the PWA
// from installing or starting on a newly provisioned Android device.
const CORE_ASSETS = [
  './hoc_sinh.html',
  './hoc_sinh.js',
  './manifest.json',
  './icons/exam-192.png',
  './icons/exam-512.png',
  './icons/exam-installable.svg',
  './vendor/student/supabase-js-2.118.0.min.js',
  './vendor/student/dompurify-3.0.6.min.js',
  './vendor/student/crypto-js-4.1.1.min.js'
];

const OPTIONAL_ASSETS = [];

// 1. Cài đặt và lưu cache ban đầu
self.addEventListener('install', (event) => {
  // SUBMISSION-SAFETY-010A: Không gọi self.skipWaiting() vô điều kiện ở đây
  // để tránh kích hoạt và reload giữa chừng khi học sinh đang làm bài hoặc nộp bài.
  // Service Worker mới sẽ chờ tin nhắn SKIP_WAITING từ hoc_sinh.js khi an toàn.
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS.map(url => new Request(url, { cache: 'reload' })));
      await Promise.allSettled(
        OPTIONAL_ASSETS.map((url) => cache.add(url))
      );
    })
  );
});

// 2. KÃƒÂ­ch hoÃ¡ÂºÂ¡t vÃƒÂ  dÃ¡Â»Ân dÃ¡ÂºÂ¹p cache cÃ…Â©
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      // DÃ¡Â»Ân dÃ¡ÂºÂ¹p cache phiÃƒÂªn bÃ¡ÂºÂ£n cÃ…Â©
      caches.keys().then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cache) => {
            if (cache.startsWith('damsan-exam-v') && cache !== CACHE_NAME) {
              return caches.delete(cache);
            }
          })
        );
      }),
      // ChiÃ¡ÂºÂ¿m quyÃ¡Â»Ân Ã„â€˜iÃ¡Â»Âu khiÃ¡Â»Æ’n khÃƒÂ¡ch hÃƒÂ ng ngay lÃ¡ÂºÂ­p tÃ¡Â»Â©c
      self.clients.claim()
    ])
  );
});

// 3. LÃ¡ÂºÂ¯ng nghe lÃ¡Â»â€¡nh tÃ¡Â»Â« hoc_sinh.js
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// 4. ChiÃ¡ÂºÂ¿n lÃ†Â°Ã¡Â»Â£c Network First (Ã†Â¯u tiÃƒÂªn mÃ¡ÂºÂ¡ng, mÃ¡ÂºÂ¥t mÃ¡ÂºÂ¡ng mÃ¡Â»â€ºi dÃƒÂ¹ng cache)
// Ã„ÂÃ¡ÂºÂ·c biÃ¡Â»â€¡t: LuÃƒÂ´n fetch tÃ¡Â»Â« mÃ¡ÂºÂ¡ng trÃ†Â°Ã¡Â»â€ºc cho cÃƒÂ¡c file HTML/JS Ã„â€˜Ã¡Â»Æ’ Ã„â€˜Ã¡ÂºÂ£m bÃ¡ÂºÂ£o tÃƒÂ­nh mÃ¡Â»â€ºi nhÃ¡ÂºÂ¥t
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Let the browser send original API/auth/receipt requests directly.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const coreAsset = CORE_ASSETS.some(asset => new URL(asset, self.registration.scope).pathname === url.pathname);
  if (!coreAsset) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME).catch(() => null);
    try {
      const response = await fetch(request, { cache: 'no-store' });
      if (response.ok && cache) {
        try { await cache.put(request, response.clone()); } catch (_) { /* Preserve successful network response. */ }
      }
      if (response.status < 500) return response;
      const cached = cache && await cache.match(request).catch(() => null);
      return cached || response;
    } catch (_) {
      if (cache) {
        const exact = await cache.match(request).catch(() => null);
        if (exact) return exact;
        // Only fall back to unversioned core for the matching release.
        if (url.searchParams.get('v') === VERSION || !url.search) {
          const core = await cache.match(request, { ignoreSearch: true }).catch(() => null);
          if (core) return core;
        }
      }
      if (request.mode === 'navigate') {
        return new Response('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mất kết nối</title><p>Không tải được ứng dụng. Kiểm tra kết nối mạng và mở lại ứng dụng. Không xóa dữ liệu ứng dụng.</p></html>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      return new Response('Temporary network failure', { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  })());
});
