const CACHE = "jobsflow-visit-offline-v4";

function isVisitShell(url) {
  const pathname = url.pathname;
  if (/^\/schedule\/[^/]+\/?$/.test(pathname)) return true;
  const job = pathname.match(/^\/jobs\/([^/]+)\/?$/);
  if (!job) return false;
  return job[1] !== "new";
}

function shouldCache(request, url) {
  if (request.method !== "GET") return false;
  if (url.origin !== self.location.origin) return false;
  if (url.searchParams.has("_rsc")) return false;
  if (request.headers.get("RSC") === "1") return false;
  if (request.headers.get("Next-Router-State-Tree")) return false;
  if (url.pathname.startsWith("/api/")) return false;
  if (url.pathname.startsWith("/portal")) return false;
  if (url.pathname.startsWith("/auth")) return false;
  if (url.pathname.startsWith("/_next/static/")) return true;
  if (request.mode === "navigate" && isVisitShell(url)) return true;
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE)
          .map((key) => caches.delete(key)),
      ),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data !== "jobsflow-visit-offline-clear") return;
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (!shouldCache(request, url)) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const fallback = await caches.match(url.pathname);
          if (fallback) return fallback;
        }
        throw new Error("Offline and not cached");
      }),
  );
});
