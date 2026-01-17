/*
  Service Worker untuk KK Ai
  - Tahan banting: install tetap sukses walau ada file yang gagal dicache.
  - Path mengikuti struktur project: /css dan /js
*/

const CACHE_NAME = "kkai-cache-v2";
const APP_SHELL = "./index.html";

// NOTE:
// Jangan masukkan "./" (folder root) karena beberapa hosting tidak melayani request itu (bisa 404)
// dan akan membuat cache.addAll gagal total.
const ASSETS = [
  APP_SHELL,
  "./css/styles.css",
  "./js/main.js",
  "./js/dom.js",
  "./js/vision.js",
  "./manifest.webmanifest",
];

async function safePrecache() {
  const cache = await caches.open(CACHE_NAME);

  // Cache satu per satu supaya tidak gagal total.
  await Promise.allSettled(
    ASSETS.map(async (url) => {
      try {
        // cache:'reload' supaya versi baru langsung keambil saat install
        await cache.add(new Request(url, { cache: "reload" }));
      } catch (err) {
        // Jangan throw — biar install tetap jalan
        console.warn("[SW] Gagal cache:", url, err);
      }
    })
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await safePrecache();
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigasi: network-first, fallback ke app shell
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const resp = await fetch(req);
          const cache = await caches.open(CACHE_NAME);
          cache.put(APP_SHELL, resp.clone());
          return resp;
        } catch {
          return (await caches.match(APP_SHELL)) || Response.error();
        }
      })()
    );
    return;
  }

  // Asset: cache-first, lalu simpan versi terbaru di belakang (stale-while-revalidate ringan)
  event.respondWith(
    (async () => {
      const cached = await caches.match(req);
      const fetchPromise = fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return resp;
        })
        .catch(() => null);

      return cached || (await fetchPromise) || Response.error();
    })()
  );
});
