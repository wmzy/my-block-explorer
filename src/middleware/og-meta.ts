// Server-side share-card meta injection for the statically served SPA.
//
// The SPA's per-route <title>/og:title/og:description/twitter:card are
// maintained client-side by the DocumentTitle component — which never runs
// for crawlers and link unfurlers. When the built frontend is served from
// this server (SERVE_STATIC_DIR, wired in src/server.ts), HTML navigations
// to derive-able routes get the SAME derivations (src/util/metaDescribe)
// injected into the served index.html, so a JS-less request sees honest
// per-entity meta instead of the generic placeholders.
//
// Idempotent by construction: tags are maintained by their attribute key
// (property/name) exactly like the client's setMetaContent — an index.html
// that already carries placeholder tags gets them replaced in place, never
// duplicated, and the hydrated client later updates those same tags in
// place too (pinned by tests/unit/ogMeta.test.tsx).
//
// Path policy (honesty first): only GET/HEAD navigations whose Accept
// header asks for text/html, and never /api/*. Non-matching paths and
// non-HTML Accept pass through untouched — the wiring in server.ts then
// hands them to the API app, whose behavior stays byte-identical to an
// API-only deployment.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Hono } from 'hono';
import type { Context, MiddlewareHandler, Next } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import {
  deriveDocumentTitle,
  deriveMetaDescription,
  isDerivableMetaPath,
} from '../util/metaDescribe';
import { injectSameOriginMarker } from '../util/sameOriginMarker';

export type OgMetaOptions = {
  /** Path of the built SPA's index.html (absolute or cwd-relative). */
  indexHtmlPath: string;
};

// index.html is re-read per request: it is a few KB, so the read is free,
// and a rebuild (`pnpm build:client` while the server runs) then serves the
// NEW fingerprinted asset URLs. The process-lifetime promise cache this
// replaces pinned the first build's hashes forever (a stale index.html
// pointing at deleted asset hashes = a blank page until restart). A failed
// read still fails open to the static path below.

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Maintains the <title> element: replaces the first one in place (browsers
// and crawlers honor the first), inserts one after <head> when absent.
const upsertTitleElement = (html: string, title: string): string => {
  const escaped = escapeHtml(title);
  if (/<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(html)) {
    return html.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/i, `<title>${escaped}</title>`);
  }
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, match => `${match}\n    <title>${escaped}</title>`);
  }
  // No <head> at all: prepend, mirroring the meta-tag fallback below.
  return `<title>${escaped}</title>\n${html}`;
};

// Maintains one <meta> tag keyed by its name/property attribute: replaces
// the content attribute of the FIRST matching tag in place (whatever the
// attribute order), appends a content attribute when the placeholder tag
// carries none, or inserts a fresh tag before </head> when absent. Never
// duplicates a tag.
const upsertMetaTag = (
  html: string,
  attribute: 'name' | 'property',
  key: string,
  content: string,
): string => {
  const escaped = escapeHtml(content);
  const keyPattern = new RegExp(`${attribute}\\s*=\\s*["']${escapeRegExp(key)}["']`, 'i');
  let matched = false;
  const replaced = html.replace(/<meta\b[^>]*>/gi, tag => {
    if (matched || !keyPattern.test(tag)) return tag;
    matched = true;
    if (/\scontent\s*=\s*(?:"[^"]*"|'[^']*')/i.test(tag)) {
      return tag.replace(/\scontent\s*=\s*(?:"[^"]*"|'[^']*')/i, ` content="${escaped}"`);
    }
    return tag.replace(/\s*\/?>\s*$/, ` content="${escaped}">`);
  });
  if (matched) return replaced;
  const fresh = `    <meta ${attribute}="${key}" content="${escaped}" />`;
  if (/<\/head\s*>/i.test(replaced)) {
    return replaced.replace(/<\/head\s*>/i, `${fresh}\n  </head>`);
  }
  if (/<head\b[^>]*>/i.test(replaced)) {
    return replaced.replace(/<head\b[^>]*>/i, match => `${match}\n${fresh}`);
  }
  // No <head> at all: prepend so the tags still precede any body content.
  return `${fresh}\n${replaced}`;
};

// The exact tag set the hydrated client's DocumentTitle maintains — same
// keys, same values — so hydration updates the server-injected tags in
// place instead of adding siblings.
export function injectShareMeta(html: string, title: string, description: string): string {
  let out = upsertTitleElement(html, title);
  out = upsertMetaTag(out, 'property', 'og:title', title);
  out = upsertMetaTag(out, 'property', 'og:description', description);
  out = upsertMetaTag(out, 'property', 'og:type', 'website');
  out = upsertMetaTag(out, 'name', 'twitter:card', 'summary');
  return out;
}

// A navigation request asks for a document; API/script/image requests do
// not. Only exact text/html media types count (with or without q params) —
// a bare */* (curl) deliberately does not opt in.
const isHtmlNavigation = (accept: string | undefined): boolean =>
  accept?.split(',').some(part => part.split(';')[0]?.trim().toLowerCase() === 'text/html') ??
  false;

// Guards shared by both middlewares: document navigations only, never the
// API subtree (exact /api included — an API base URL must never leak HTML).
const isEligibleNavigation = (
  method: string,
  pathname: string,
  accept: string | undefined,
): boolean =>
  (method === 'GET' || method === 'HEAD') &&
  !pathname.startsWith('/api/') &&
  pathname !== '/api' &&
  isHtmlNavigation(accept);

// The serve tail both middlewares share: read index.html, render it (the
// og middleware injects the derived share meta; the SPA fallback passes
// the plain document through), then answer the navigation. A failed read
// fails OPEN to the static path below (the SPA still loads; only the
// injected meta is lost; the wiring's startup check makes this
// unreachable in a correct deployment).
const serveIndexHtml = async (
  c: Context,
  next: Next,
  indexHtmlPath: string,
  render: (html: string) => string,
): Promise<Response | void> => {
  let html: string;
  try {
    html = await readFile(indexHtmlPath, 'utf8');
  } catch (error) {
    console.error(`og-meta: cannot read ${indexHtmlPath}:`, error);
    return next();
  }
  const body = render(html);
  // Tell the client it is already talking to the API that served this
  // document: it must not scan localhost ports or ask for a URL.
  const marked = injectSameOriginMarker(body);
  c.header('Content-Type', 'text/html; charset=utf-8');
  // The served document differs per route while the file is shared:
  // shared caches must revalidate, or one route's unfurl data poisons
  // every other route.
  c.header('Cache-Control', 'no-cache');
  if (c.req.method === 'HEAD') {
    return c.body(null, 200);
  }
  return c.body(marked, 200);
};

// Derivable HTML navigations get index.html with the shared derivations
// injected. Everything else — non-HTML Accept, other methods, /api/*, and
// shapes the derivations cannot name (they fall back to the static
// placeholders) — passes through untouched.
export function createOgMetaMiddleware(options: OgMetaOptions): MiddlewareHandler {
  return async (c, next) => {
    const url = new URL(c.req.url);
    if (!isEligibleNavigation(c.req.method, url.pathname, c.req.header('accept'))) {
      return next();
    }
    const search = url.search;
    if (!isDerivableMetaPath(url.pathname, search)) return next();

    return serveIndexHtml(c, next, options.indexHtmlPath, html =>
      injectShareMeta(
        html,
        deriveDocumentTitle(url.pathname, search),
        deriveMetaDescription(url.pathname, search),
      ),
    );
  };
}

// Root document: serve `/` and `/index.html` ourselves, BEFORE the static
// middleware. serveStatic's directory index would otherwise answer `/`
// with the raw file — no same-origin marker, so the client would fall back
// to port scanning even though this process is its backend. The content is
// the plain document plus the marker (the hydrated client specializes the
// title).
export function createRootDocument(options: OgMetaOptions): MiddlewareHandler {
  return async (c, next) => {
    const url = new URL(c.req.url);
    if (url.pathname !== '/' && url.pathname !== '/index.html') return next();
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next();
    return serveIndexHtml(c, next, options.indexHtmlPath, html => html);
  };
}

// SPA fallback for the remaining HTML navigations (non-derivable shapes
// like /sql or /ops): the plain index.html with its static placeholders,
// which the hydrated client then specializes. Non-HTML Accept and
// non-GET/HEAD pass through to the API app.
export function createSpaFallback(options: OgMetaOptions): MiddlewareHandler {
  return async (c, next) => {
    const url = new URL(c.req.url);
    if (!isEligibleNavigation(c.req.method, url.pathname, c.req.header('accept'))) {
      return next();
    }
    return serveIndexHtml(c, next, options.indexHtmlPath, html => html);
  };
}

// Cache policy for the statically served documents and assets — the same
// split the Docker web target's nginx config applies (Dockerfile:
// add_header Cache-Control "public, max-age=31536000, immutable").
//
// Vite content-hashes every build output under /assets/ (observed on
// dist/client: Address-MIDeasQ7.js, Address-DQvpUT0d.css), so those URLs
// can be cached forever; public/ files keep stable URLs and MUST
// revalidate, or a rebuilt service worker never installs. index.html and
// the SPA fallback already answer no-cache in serveIndexHtml (the document
// differs per route while the file is shared).
export const IMMUTABLE_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const NO_CACHE_CACHE_CONTROL = 'no-cache';

// Vite's default asset name is `[name]-[hash][extname]` with an 8-char
// base64url hash (`-`/`_` included — Broadcast-DME2I-KY.css). A file under
// /assets/ WITHOUT that fingerprint (a hand-made static dir) deliberately
// gets no header: "immutable" on an unhashed URL pins stale content for a
// year.
const FINGERPRINTED_ASSET = /^\/assets\/.+-[A-Za-z0-9_-]{8}(?:\.[A-Za-z0-9]+)+$/;

// Stable public/ URLs that must revalidate: the service worker controls
// the whole origin's offline behavior, and the manifest is fetched on
// install/update.
const NO_CACHE_PATHS = new Set(['/sw.js', '/manifest.webmanifest', '/manifest.json']);

/**
 * The Cache-Control value for one static response, or null to leave it
 * alone. Exported for tests. `status`/`contentType` matter because a
 * missing hashed asset must never be pinned for a year — and neither must
 * the SPA fallback answering an asset URL with HTML (Accept: text/html).
 */
export function staticCacheControl(
  pathname: string,
  status: number,
  contentType: string | null,
): string | null {
  if (NO_CACHE_PATHS.has(pathname)) return NO_CACHE_CACHE_CONTROL;
  if (!FINGERPRINTED_ASSET.test(pathname)) return null;
  if (status !== 200 && status !== 206) return null;
  if ((contentType ?? '').toLowerCase().startsWith('text/html')) return null;
  return IMMUTABLE_ASSET_CACHE_CONTROL;
}

// Registered BEFORE serveStatic: serveStatic answers a hit without calling
// next(), so this middleware reads the response it produced after
// `await next()` (the secureHeaders pattern).
const applyStaticCachePolicy: MiddlewareHandler = async (c, next) => {
  await next();
  const policy = staticCacheControl(
    new URL(c.req.url).pathname,
    c.res.status,
    c.res.headers.get('content-type'),
  );
  if (policy !== null) c.res.headers.set('Cache-Control', policy);
};

// The full static-hosting stack behind SERVE_STATIC_DIR (wired in
// src/server.ts), composed so the layering is unit-testable without the
// database-bearing server module:
//   1. cache policy — fingerprinted /assets/* immutable, sw.js + manifest
//      no-cache (the nginx contract, applied in-process);
//   2. og-meta middleware — derivable HTML navigations get meta injected;
//   3. root document — "/" and "/index.html" served WITH the same-origin
//      marker (serveStatic's directory index would skip the marker);
//   4. serveStatic — built assets (hashed /assets/*, public/ files) as-is;
//   5. SPA fallback — remaining HTML navigations get the plain document;
//   6. delegation — everything left (non-HTML Accept, non-GET/HEAD — i.e.
//      API traffic) hit the frontend app's 404 and is re-dispatched to
//      `apiFetch` with the original request, env and execution context,
//      so API behavior (routing, error bodies, SSE streaming) stays
//      byte-identical to an API-only server.
//
// Assumes a root-mounted SPA (Vite base '/', like the nginx web target):
// a subpath deploy derives from subpath-prefixed paths and falls back to
// the static placeholders.
//
// The wiring in server.ts validates that <staticDir>/index.html exists
// before calling this; serve-static additionally warns when the root is
// missing.
export function createStaticFrontendHandler(options: {
  staticDir: string;
  apiFetch: Hono['fetch'];
}): Hono['fetch'] {
  const indexHtmlPath = join(options.staticDir, 'index.html');
  const frontend = new Hono();
  frontend.use('*', applyStaticCachePolicy);
  frontend.use('*', createOgMetaMiddleware({ indexHtmlPath }));
  frontend.use('*', createRootDocument({ indexHtmlPath }));
  frontend.use('*', serveStatic({ root: options.staticDir }));
  frontend.use('*', createSpaFallback({ indexHtmlPath }));
  return async (request, env, executionCtx) => {
    const response = await frontend.fetch(request, env, executionCtx);
    if (response.status === 404) {
      return options.apiFetch(request, env, executionCtx);
    }
    return response;
  };
}
