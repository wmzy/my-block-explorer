'use strict';

/* global self, caches, fetch */

// Only the app shell is cached. /api (REST + SSE), cross-origin and non-GET
// requests bypass this worker; live data is never served stale.
const VERSION = 'v1';
const SHELL_CACHE = `be-shell-${VERSION}`;
const STATIC_CACHE = `be-static-${VERSION}`;

const BASE = new URL('./', self.registration.scope).pathname;
const SHELL_KEY = new URL('./', self.registration.scope).href;

const isApiPath = (pathname) => pathname === `${BASE}api` || pathname.startsWith(`${BASE}api/`);
const isAssetPath = (pathname) => pathname.startsWith(`${BASE}assets/`);

const offlineDocument = () =>
  new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>My Block Explorer — offline</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
         font-family: system-ui, sans-serif; background: #101319; color: #e6e9ef; }
  main { max-width: 32rem; padding: 2rem; text-align: center; }
  h1 { font-size: 1.25rem; margin: 0 0 .75rem; }
  p { color: #9aa3b2; line-height: 1.5; margin: 0 0 1.5rem; }
  button { font: inherit; padding: .5rem 1.25rem; border-radius: .5rem; border: 0;
           background: #0075ff; color: #fff; cursor: pointer; }
</style>
</head>
<body>
<main>
  <h1>You are offline</h1>
  <p>The explorer shell is not cached yet, and no page can be loaded without
     a network connection. Reconnect and retry — blockchain data is always
     read live, never served stale.</p>
  <button onclick="location.reload()">Retry</button>
</main>
</body>
</html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );

async function handleNavigation(request) {
  try {
    const fresh = await fetch(request);
    if (fresh?.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(SHELL_KEY, fresh.clone());
    }
    return fresh;
  } catch {
    const cached = await caches.match(SHELL_KEY);
    return cached ?? offlineDocument();
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh?.ok) {
    const cache = await caches.open(STATIC_CACHE);
    await cache.put(request, fresh.clone());
  }
  return fresh;
}

async function staleWhileRevalidate(request, revalidating) {
  const cached = await caches.match(request);
  if (cached) {
    await revalidating;
    return cached;
  }
  const fresh = await revalidating;
  return fresh ?? new Response('offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isApiPath(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
  } else if (isAssetPath(url.pathname)) {
    event.respondWith(cacheFirst(request));
  } else {
    const revalidating = fetch(request)
      .then((response) => {
        if (response?.ok) {
          return caches
            .open(STATIC_CACHE)
            .then((cache) => cache.put(request, response.clone()))
            .then(() => response);
        }
        return response;
      })
      .catch(() => undefined);
    event.waitUntil(revalidating);
    event.respondWith(staleWhileRevalidate(request, revalidating));
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name !== SHELL_CACHE && name !== STATIC_CACHE).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
