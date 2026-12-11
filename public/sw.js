/* AI加词 PWA：只缓存文件名含内容哈希的 Next.js 静态资源。 */
const VERSION = "aiword-v4";
const STATIC_DIR = /^\/_next\/static\/(?:chunks|css|media)\//;
// 例如 page-a1b2c3d4.js、a1b2c3d4.css、a1b2c3d4-s.p.woff2。
const HASHED_FILE = /(?:^|[.-])[a-f0-9]{8,}(?:-s)?(?:\.p)?\.[a-z0-9]+$/i;

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => /^aiword-v\d+$/.test(name) && name !== VERSION).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !STATIC_DIR.test(url.pathname)) return;
  const filename = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  if (!HASHED_FILE.test(filename)) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    if (res.ok && !/\bno-store\b/i.test(res.headers.get("Cache-Control") ?? "")) {
      await cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  })());
});
