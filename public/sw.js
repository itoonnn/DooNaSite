// DooNaSite offline cache. Static build files are cached for good (their names
// change every build). Pages are network-first and fall back to the last copy
// this device opened, so the capture screen still opens without signal. Private
// media and API calls are never cached. The page cache is cleared on the login
// page (sign-out or account switch).
const STATIC = "static-v1";
const PAGES = "pages-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (![STATIC, PAGES].includes(name)) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (event) => {
  if (event.data === "clear-pages") event.waitUntil(caches.delete(PAGES));
});

const OFFLINE_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DooNaSite</title><body style="font-family:system-ui,sans-serif;padding:24px;color:#172b4d">
<h1 style="font-size:1.3rem">ไม่มีอินเทอร์เน็ต · Offline</h1>
<p>หน้านี้ยังไม่เคยเปิดในเครื่องนี้ รายการที่บันทึกไว้ยังอยู่ในเครื่อง จะส่งเองเมื่อมีเน็ต</p>
<p><a href="/workspace">กลับหน้าแรก</a> · <a href="/outbox">รายการในเครื่อง</a></p></body>`;

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") || url.searchParams.has("_rsc") || req.headers.get("RSC")) return;

  if (url.pathname.startsWith("/_next/static/") || /\.(?:woff2?|svg|png|ico)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(PAGES);
      try {
        const res = await fetch(req);
        if (res.ok && !res.redirected && new URL(res.url).pathname === url.pathname) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }))
          || new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      }
    })());
  }
});
