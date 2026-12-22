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

type OgMetaOptions = {
  indexHtmlPath: string;
};

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const upsertTitleElement = (html: string, title: string): string => {
  const escaped = escapeHtml(title);
  if (/<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(html)) {
    return html.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/i, `<title>${escaped}</title>`);
  }
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, match => `${match}\n    <title>${escaped}</title>`);
  }
  return `<title>${escaped}</title>\n${html}`;
};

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
  return `${fresh}\n${replaced}`;
};

export function injectShareMeta(html: string, title: string, description: string): string {
  let out = upsertTitleElement(html, title);
  out = upsertMetaTag(out, 'property', 'og:title', title);
  out = upsertMetaTag(out, 'property', 'og:description', description);
  out = upsertMetaTag(out, 'property', 'og:type', 'website');
  out = upsertMetaTag(out, 'name', 'twitter:card', 'summary');
  return out;
}

const isHtmlNavigation = (accept: string | undefined): boolean =>
  accept?.split(',').some(part => part.split(';')[0]?.trim().toLowerCase() === 'text/html') ??
  false;

const isEligibleNavigation = (
  method: string,
  pathname: string,
  accept: string | undefined,
): boolean =>
  (method === 'GET' || method === 'HEAD') &&
  !pathname.startsWith('/api/') &&
  pathname !== '/api' &&
  isHtmlNavigation(accept);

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
  const marked = injectSameOriginMarker(body);
  c.header('Content-Type', 'text/html; charset=utf-8');
  c.header('Cache-Control', 'no-cache');
  if (c.req.method === 'HEAD') {
    return c.body(null, 200);
  }
  return c.body(marked, 200);
};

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

function createRootDocument(options: OgMetaOptions): MiddlewareHandler {
  return async (c, next) => {
    const url = new URL(c.req.url);
    if (url.pathname !== '/' && url.pathname !== '/index.html') return next();
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next();
    return serveIndexHtml(c, next, options.indexHtmlPath, html => html);
  };
}

export function createSpaFallback(options: OgMetaOptions): MiddlewareHandler {
  return async (c, next) => {
    const url = new URL(c.req.url);
    if (!isEligibleNavigation(c.req.method, url.pathname, c.req.header('accept'))) {
      return next();
    }
    return serveIndexHtml(c, next, options.indexHtmlPath, html => html);
  };
}

export const IMMUTABLE_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const NO_CACHE_CACHE_CONTROL = 'no-cache';

const FINGERPRINTED_ASSET = /^\/assets\/.+-[A-Za-z0-9_-]{8}(?:\.[A-Za-z0-9]+)+$/;

const NO_CACHE_PATHS = new Set(['/sw.js', '/manifest.webmanifest', '/manifest.json']);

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

const applyStaticCachePolicy: MiddlewareHandler = async (c, next) => {
  await next();
  const policy = staticCacheControl(
    new URL(c.req.url).pathname,
    c.res.status,
    c.res.headers.get('content-type'),
  );
  if (policy !== null) c.res.headers.set('Cache-Control', policy);
};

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
