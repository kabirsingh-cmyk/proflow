const CACHE = "jobsflow-visit-offline-v5";
const TECH_FLAG = "/jobsflow-visit-offline-tech";

function isVisitShell(url) {
  const pathname = url.pathname;
  if (/^\/schedule\/[^/]+\/?$/.test(pathname)) return true;
  const job = pathname.match(/^\/jobs\/([^/]+)\/?$/);
  if (!job) return false;
  return job[1] !== "new";
}

function isNeverCached(url) {
  return (
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/portal" ||
    url.pathname.startsWith("/portal/") ||
    url.pathname === "/auth" ||
    url.pathname.startsWith("/auth/") ||
    url.pathname === "/f" ||
    url.pathname.startsWith("/f/")
  );
}

function isSavedPage(url) {
  const pathname = url.pathname;
  if (pathname === "/" || pathname === "/jobs") return true;
  return isVisitShell(url);
}

function pageAssets(html) {
  const urls = [];
  const seen = new Set();
  const pattern = /(?:src|href)="(\/_next\/static\/[^"]+)"/g;
  let match = pattern.exec(html);
  while (match) {
    if (!seen.has(match[1])) {
      seen.add(match[1]);
      urls.push(match[1]);
    }
    match = pattern.exec(html);
  }
  return urls;
}

async function cacheFlag(cache, path, value) {
  await cache.put(path, new Response(value));
}

async function readFlag(cache, path) {
  const hit = await cache.match(path);
  if (!hit) return "";
  return hit.text();
}

async function techEnabled(cache) {
  return (await readFlag(cache, TECH_FLAG)) === "1";
}

async function matchSaved(request, url) {
  const cached =
    (await caches.match(request)) ||
    (await caches.match(url.href)) ||
    (await caches.match(url.pathname + url.search)) ||
    (await caches.match(url.pathname));
  return cached || null;
}

async function savedScriptsPresent(cache, html) {
  const assets = pageAssets(html);
  for (const asset of assets) {
    const hit = await cache.match(asset);
    if (!hit) return false;
  }
  return true;
}

async function offlinePage() {
  const home = await caches.match("/");
  const link = home
    ? '<p><a href="/">Today\'s stops</a></p>'
    : "";
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>You're offline</title></head><body><p>You're offline</p>${link}</body></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

async function fetchScript(asset) {
  const href = new URL(asset, self.location.origin).href;
  const response = await fetch(href);
  if (!response.ok || response.redirected) {
    throw new Error("Script was not saved");
  }
  return response;
}

async function cachePage(cache, path) {
  const url = new URL(path, self.location.origin);
  if (isNeverCached(url) || !isSavedPage(url)) return false;
  const response = await fetch(url.pathname, {
    credentials: "same-origin",
  });
  if (!response.ok || response.redirected) return false;
  const finalUrl = new URL(response.url || url.href);
  if (isNeverCached(finalUrl) || !isSavedPage(finalUrl)) return false;
  const html = await response.clone().text();
  const assets = pageAssets(html);
  const loaded = [];
  try {
    for (const asset of assets) {
      loaded.push([asset, await fetchScript(asset)]);
    }
  } catch {
    return false;
  }
  for (const pair of loaded) {
    await cache.put(pair[0], pair[1].clone());
  }
  await cache.put(url.pathname, response.clone());
  return true;
}

async function warmTechPages(paths) {
  const cache = await caches.open(CACHE);
  await cacheFlag(cache, TECH_FLAG, "1");
  const list = Array.isArray(paths) ? paths : [];
  for (const path of list) {
    try {
      await cachePage(cache, path);
    } catch {
      // Keep any page that did save.
    }
  }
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
  if (event.data === "jobsflow-visit-offline-clear") {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))),
    );
    return;
  }
  if (!event.data || event.data.type !== "jobsflow-visit-offline-tech") return;
  event.waitUntil(warmTechPages(event.data.paths));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  if (isNeverCached(url)) return;

  const navigate = request.mode === "navigate";
  const staticFile = url.pathname.startsWith("/_next/static/");
  if (!navigate && !staticFile) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const tech = await techEnabled(cache);
      try {
        const response = await fetch(request);
        if (staticFile && response.ok && !response.redirected) {
          void cache.put(request, response.clone());
        }
        return response;
      } catch {
        if (staticFile) {
          const cachedScript = await matchSaved(request, url);
          if (cachedScript) return cachedScript;
          throw new Error("Offline and not cached");
        }
        if (tech) {
          const cached = await matchSaved(request, url);
          if (cached) {
            const html = await cached.clone().text();
            if (await savedScriptsPresent(cache, html)) return cached;
          }
        }
        return offlinePage();
      }
    })(),
  );
});
