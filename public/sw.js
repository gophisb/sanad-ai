/*
 * COMMANDER AI service worker — offline shell ONLY.
 * Security: it never caches API responses or authenticated pages. Navigations
 * always go to the network; only when the server is unreachable is the static
 * offline page shown.
 */
const CACHE = "commander-shell-v1";
const SHELL = ["/offline.html", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  event.respondWith(
    fetch(request).catch(() =>
      caches.match("/offline.html").then((cached) => cached || new Response("offline", { status: 503 })),
    ),
  );
});
