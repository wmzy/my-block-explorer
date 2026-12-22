import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, View, createRoutes, useRouter } from '@native-router/react';
import { navigate } from '@native-router/core';

import {
  IMMUTABLE_ASSET_CACHE_CONTROL,
  createOgMetaMiddleware,
  createSpaFallback,
  createStaticFrontendHandler,
  injectShareMeta,
  staticCacheControl,
} from '@/middleware/og-meta';
import { deriveDocumentTitle, deriveMetaDescription } from '@/util/metaDescribe';
import { injectSameOriginMarker } from '@/util/sameOriginMarker';
import { DocumentTitle } from '@/views';

const TX_HASH = '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd';
const ADDRESS = '0x9876543210abcdef9876543210abcdef9876543210';

const MINIMAL_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My Block Explorer</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const PLACEHOLDER_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My Block Explorer</title>
    <meta property="og:title" content="PLACEHOLDER TITLE" />
    <meta property="og:description" content="PLACEHOLDER DESCRIPTION" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta content="PLACEHOLDER TYPE" property="og:type" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5';

let tempDir = '';

const buildApp = async (html: string) => {
  tempDir = await mkdtemp(join(tmpdir(), 'ogmeta-'));
  const indexHtmlPath = join(tempDir, 'index.html');
  await writeFile(indexHtmlPath, html);
  const app = new Hono();
  app.use('*', createOgMetaMiddleware({ indexHtmlPath }));
  app.use('*', serveStatic({ root: tempDir }));
  app.use('*', createSpaFallback({ indexHtmlPath }));
  app.all('*', c => c.text('fell-through', 404));
  return app;
};

afterEach(async () => {
  cleanup();
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  tempDir = '';
});

const countOccurrences = (html: string, needle: string): number => html.split(needle).length - 1;

const metaContent = (html: string, attribute: 'name' | 'property', key: string): string | null => {
  const tag = html.match(new RegExp(`<meta\\b[^>]*\\s${attribute}=["']${key}["'][^>]*>`, 'i'));
  if (!tag) return null;
  const content = tag[0].match(/\scontent\s*=\s*"([^"]*)"/i);
  return content?.[1] ?? null;
};

describe('injectShareMeta (pure)', () => {
  it('adds the full share-tag set and replaces the placeholder title', () => {
    const out = injectShareMeta(
      MINIMAL_HTML,
      `Tx ${TX_HASH.slice(0, 10)}… · Ethereum`,
      `View transaction ${TX_HASH.slice(0, 10)}… on Ethereum — block, gas, status and decoded calls.`,
    );

    expect(out).toContain(`<title>Tx ${TX_HASH.slice(0, 10)}… · Ethereum</title>`);
    expect(out).not.toContain('My Block Explorer</title>');
    expect(countOccurrences(out, '<title>')).toBe(1);

    expect(metaContent(out, 'property', 'og:title')).toBe(`Tx ${TX_HASH.slice(0, 10)}… · Ethereum`);
    expect(metaContent(out, 'property', 'og:description')).toBe(
      `View transaction ${TX_HASH.slice(0, 10)}… on Ethereum — block, gas, status and decoded calls.`,
    );
    expect(metaContent(out, 'property', 'og:type')).toBe('website');
    expect(metaContent(out, 'name', 'twitter:card')).toBe('summary');

    expect(countOccurrences(out, 'property="og:title"')).toBe(1);
    expect(countOccurrences(out, 'property="og:description"')).toBe(1);
    expect(countOccurrences(out, 'property="og:type"')).toBe(1);
    expect(countOccurrences(out, 'name="twitter:card"')).toBe(1);
  });

  it('replaces existing placeholder tags in place instead of duplicating them', () => {
    const out = injectShareMeta(
      PLACEHOLDER_HTML,
      'Polygon Explorer',
      'Explore Polygon: latest blocks, transactions, gas and chain stats.',
    );

    expect(out).not.toContain('PLACEHOLDER');
    expect(metaContent(out, 'property', 'og:title')).toBe('Polygon Explorer');
    expect(metaContent(out, 'property', 'og:description')).toBe(
      'Explore Polygon: latest blocks, transactions, gas and chain stats.',
    );
    expect(out).toContain('<meta content="website" property="og:type" />');
    expect(metaContent(out, 'name', 'twitter:card')).toBe('summary');
    expect(countOccurrences(out, 'property="og:title"')).toBe(1);
    expect(countOccurrences(out, '<title>')).toBe(1);
  });

  it('escapes HTML-special characters in both element text and attributes', () => {
    const out = injectShareMeta(MINIMAL_HTML, 'Block <1> & "q"', 'Desc <b>&</b> "x"');
    expect(out).toContain('<title>Block &lt;1&gt; &amp; &quot;q&quot;</title>');
    expect(metaContent(out, 'property', 'og:title')).toBe('Block &lt;1&gt; &amp; &quot;q&quot;');
    expect(metaContent(out, 'property', 'og:description')).toBe(
      'Desc &lt;b&gt;&amp;&lt;/b&gt; &quot;x&quot;',
    );
  });

  it('is idempotent: applying it twice yields the same document', () => {
    const once = injectShareMeta(MINIMAL_HTML, 'Base Blocks', 'Browse the latest blocks on Base.');
    const twice = injectShareMeta(once, 'Base Blocks', 'Browse the latest blocks on Base.');
    expect(twice).toBe(once);
  });
});

describe('og-meta middleware', () => {
  it('serves an entity route with meta derived by the shared functions', async () => {
    const app = await buildApp(MINIMAL_HTML);
    const path = `/chain/1/tx/${TX_HASH}`;
    const res = await app.request(path, { headers: { accept: HTML_ACCEPT } });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');

    const body = await res.text();
    expect(body).toContain(`<title>${deriveDocumentTitle(path, '')}</title>`);
    expect(metaContent(body, 'property', 'og:title')).toBe(deriveDocumentTitle(path, ''));
    expect(metaContent(body, 'property', 'og:description')).toBe(deriveMetaDescription(path, ''));
    expect(metaContent(body, 'name', 'twitter:card')).toBe('summary');
  });

  it('covers list routes and query-carrying search navigations', async () => {
    const app = await buildApp(MINIMAL_HTML);

    const list = await app.request('/chain/137', { headers: { accept: HTML_ACCEPT } });
    expect(metaContent(await list.text(), 'property', 'og:title')).toBe('Polygon Explorer');

    const search = await app.request('/search?chain=137', { headers: { accept: HTML_ACCEPT } });
    const searchBody = await search.text();
    expect(metaContent(searchBody, 'property', 'og:title')).toBe('Search · Polygon');
    expect(metaContent(searchBody, 'property', 'og:description')).toBe(
      'Search blocks, transactions, addresses and contracts on Polygon.',
    );
  });

  it('replaces placeholder tags the static file already carries', async () => {
    const app = await buildApp(PLACEHOLDER_HTML);
    const res = await app.request(`/chain/8453/address/${ADDRESS}`, {
      headers: { accept: HTML_ACCEPT },
    });
    const body = await res.text();
    expect(body).not.toContain('PLACEHOLDER');
    expect(countOccurrences(body, 'property="og:title"')).toBe(1);
    expect(metaContent(body, 'property', 'og:title')).toBe(
      `Address ${ADDRESS.slice(0, 10)}… · Base`,
    );
  });

  it('answers HEAD navigations with the same headers and an empty body', async () => {
    const app = await buildApp(MINIMAL_HTML);
    const res = await app.request(`/chain/1/tx/${TX_HASH}`, {
      method: 'HEAD',
      headers: { accept: HTML_ACCEPT },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
  });

  it('never touches the API subtree, non-HTML Accept, other methods, or non-derivable shapes', async () => {
    const app = await buildApp(MINIMAL_HTML);

    const apiPath = await app.request('/api/search?q=0xdead', { headers: { accept: HTML_ACCEPT } });
    expect(await apiPath.text()).toBe('fell-through');
    const apiRoot = await app.request('/api', { headers: { accept: HTML_ACCEPT } });
    expect(await apiRoot.text()).toBe('fell-through');

    const jsonAccept = await app.request(`/chain/1/tx/${TX_HASH}`, {
      headers: { accept: 'application/json' },
    });
    expect(await jsonAccept.text()).toBe('fell-through');
    const wildcard = await app.request(`/chain/1/tx/${TX_HASH}`, {
      headers: { accept: '*/*' },
    });
    expect(await wildcard.text()).toBe('fell-through');

    const post = await app.request(`/chain/1/tx/${TX_HASH}`, {
      method: 'POST',
      headers: { accept: HTML_ACCEPT },
    });
    expect(await post.text()).toBe('fell-through');

    const markerHtml = injectSameOriginMarker(MINIMAL_HTML);
    const unknown = await app.request('/chain/1/unknown-section', {
      headers: { accept: HTML_ACCEPT },
    });
    expect(unknown.status).toBe(200);
    expect(await unknown.text()).toBe(markerHtml);
    const local = await app.request('/sql', { headers: { accept: HTML_ACCEPT } });
    expect(local.status).toBe(200);
    expect(await local.text()).toBe(markerHtml);
  });

  it('serves built assets as files, untouched by the meta injection', async () => {
    const app = await buildApp(MINIMAL_HTML);
    await mkdir(join(tempDir, 'assets'));
    await writeFile(join(tempDir, 'assets', 'app.js'), 'console.warn("asset")');

    const res = await app.request('/assets/app.js', { headers: { accept: '*/*' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('console.warn("asset")');
    expect(res.headers.get('content-type')).toContain('javascript');
  });
});

describe('spa fallback', () => {
  it('serves the plain document for non-derivable HTML navigations', async () => {
    const app = await buildApp(MINIMAL_HTML);
    const res = await app.request('/', { headers: { accept: HTML_ACCEPT } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toBe(MINIMAL_HTML);
  });

  it('passes through non-HTML Accept instead of serving the document', async () => {
    const app = await buildApp(MINIMAL_HTML);
    const res = await app.request('/sql', { headers: { accept: 'application/json' } });
    expect(await res.text()).toBe('fell-through');
  });
});

describe('static frontend handler (composed, as wired in server.ts)', () => {
  const buildComposed = async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'ogmeta-'));
    await writeFile(join(tempDir, 'index.html'), MINIMAL_HTML);
    await mkdir(join(tempDir, 'assets'));
    await writeFile(join(tempDir, 'assets', 'app.js'), 'console.warn("asset")');

    const api = new Hono();
    api.get('/api/health', c => c.json({ status: 'ok' }));
    api.post('/api/echo', c => c.text('api-echo', 201));
    api.notFound(c => c.json({ error: 'api-404' }, 404));

    const handler = createStaticFrontendHandler({
      staticDir: tempDir,
      apiFetch: api.fetch,
    });
    return (path: string, init?: RequestInit) =>
      handler(new Request(`http://localhost${path}`, init));
  };

  it('delegates API traffic untouched, including the API 404 body', async () => {
    const request = await buildComposed();

    const health = await request('/api/health', { headers: { accept: HTML_ACCEPT } });
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok' });

    const echo = await request('/api/echo', { method: 'POST', body: 'x' });
    expect(echo.status).toBe(201);
    expect(await echo.text()).toBe('api-echo');

    const unknownApi = await request('/api/nope', { headers: { accept: 'application/json' } });
    expect(unknownApi.status).toBe(404);
    expect(await unknownApi.json()).toEqual({ error: 'api-404' });
  });

  it('serves the SPA with meta for derivable routes and plain otherwise', async () => {
    const request = await buildComposed();
    const path = `/chain/1/tx/${TX_HASH}`;

    const injected = await request(path, { headers: { accept: HTML_ACCEPT } });
    expect(await injected.text()).toContain(`<title>${deriveDocumentTitle(path, '')}</title>`);

    const plain = await request('/', { headers: { accept: HTML_ACCEPT } });
    expect(await plain.text()).toBe(injectSameOriginMarker(MINIMAL_HTML));

    const asset = await request('/assets/app.js', { headers: { accept: '*/*' } });
    expect(await asset.text()).toBe('console.warn("asset")');

    const delegated = await request('/sql', { headers: { accept: 'application/json' } });
    expect(delegated.status).toBe(404);
    expect(await delegated.json()).toEqual({ error: 'api-404' });
  });

  it('applies the cache contract: immutable fingerprinted assets, no-cache sw/manifest/documents', async () => {
    const request = await buildComposed();
    await mkdir(join(tempDir, 'assets'), { recursive: true });
    await writeFile(join(tempDir, 'assets', 'app-MIDeasQ7.js'), 'console.warn("hashed")');
    await writeFile(join(tempDir, 'sw.js'), 'self.addEventListener("install",()=>{})');
    await writeFile(join(tempDir, 'manifest.webmanifest'), '{}');

    const asset = await request('/assets/app-MIDeasQ7.js', { headers: { accept: '*/*' } });
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toBe(IMMUTABLE_ASSET_CACHE_CONTROL);

    const plainAsset = await request('/assets/app.js', { headers: { accept: '*/*' } });
    expect(plainAsset.headers.get('cache-control')).toBeNull();

    expect((await request('/sw.js', { headers: { accept: '*/*' } })).headers.get('cache-control')).toBe(
      'no-cache',
    );
    expect(
      (await request('/manifest.webmanifest', { headers: { accept: '*/*' } })).headers.get(
        'cache-control',
      ),
    ).toBe('no-cache');

    for (const [path, accept] of [
      ['/', HTML_ACCEPT],
      ['/chain/137', HTML_ACCEPT],
      ['/sql', HTML_ACCEPT],
    ] as const) {
      const res = await request(path, { headers: { accept } });
      expect(res.status, path).toBe(200);
      expect(res.headers.get('cache-control'), path).toBe('no-cache');
    }
  });

  it('re-reads index.html per request — a rebuild is served without restarting', async () => {
    const request = await buildComposed();
    await writeFile(
      join(tempDir, 'index.html'),
      MINIMAL_HTML.replace('</head>', '  <meta name="build" content="second" />\n  </head>'),
    );
    const res = await request('/', { headers: { accept: HTML_ACCEPT } });
    expect(await res.text()).toContain('content="second"');

    const derivable = await request('/chain/1', { headers: { accept: HTML_ACCEPT } });
    expect(await derivable.text()).toContain('content="second"');
  });
});

describe('staticCacheControl (pure)', () => {
  it('marks only fingerprinted /assets/ files answered as non-HTML 200/206 as immutable', () => {
    expect(staticCacheControl('/assets/app-MIDeasQ7.js', 200, 'text/javascript')).toBe(
      IMMUTABLE_ASSET_CACHE_CONTROL,
    );
    expect(staticCacheControl('/assets/Broadcast-DME2I-KY.css', 200, 'text/css')).toBe(
      IMMUTABLE_ASSET_CACHE_CONTROL,
    );
    expect(staticCacheControl('/assets/font-MIDeasQ7.woff2', 206, 'font/woff2')).toBe(
      IMMUTABLE_ASSET_CACHE_CONTROL,
    );

    expect(staticCacheControl('/assets/app.js', 200, 'text/javascript')).toBeNull();
    expect(staticCacheControl('/assets/app-MIDeasQ7.js', 404, 'text/javascript')).toBeNull();
    expect(
      staticCacheControl('/assets/app-MIDeasQ7.js', 200, 'text/html; charset=utf-8'),
    ).toBeNull();
    expect(staticCacheControl('/', 200, 'text/html')).toBeNull();
    expect(staticCacheControl('/chain/1', 200, 'text/html')).toBeNull();
  });

  it('revalidates the stable public/ URLs and the manifest', () => {
    for (const path of ['/sw.js', '/manifest.webmanifest', '/manifest.json']) {
      expect(staticCacheControl(path, 200, 'application/json'), path).toBe('no-cache');
    }
  });
});

const seedServerInjectedTags = (title: string, description: string): void => {
  const seeded = injectShareMeta('<head></head>', title, description);
  document.head.insertAdjacentHTML('afterbegin', seeded.replace(/<\/?head>/g, ''));
};

const makeNavigateStub = (to: string) =>
  function NavigateStub() {
    const router = useRouter();
    return (
      <button type="button" onClick={() => void navigate(router, to).catch(() => undefined)}>
        go
      </button>
    );
  };

function renderTitleHarness(initial: string, navTarget: string) {
  const stub = makeNavigateStub(navTarget);
  const routes = createRoutes([
    { path: '/chain/:chainId', component: () => stub },
    { path: '/chain/:chainId/tx/:txHash', component: () => stub },
  ]);
  return render(
    <MemoryRouter routes={routes} initialEntries={[initial]}>
      <DocumentTitle />
      <View />
    </MemoryRouter>,
  );
}

describe('DocumentTitle × server-injected tags', () => {
  beforeEach(() => {
    document.title = '';
    document.head
      .querySelectorAll('meta[property^="og:"], meta[name="twitter:card"], title')
      .forEach(tag => tag.remove());
  });

  it('adopts the server-injected tags in place — no duplicates after hydration', () => {
    const serverTitle = deriveDocumentTitle(`/chain/1/tx/${TX_HASH}`, '');
    const serverDescription = deriveMetaDescription(`/chain/1/tx/${TX_HASH}`, '');
    seedServerInjectedTags(serverTitle, serverDescription);

    renderTitleHarness(`/chain/1/tx/${TX_HASH}`, '/chain/137');

    expect(document.title).toBe(serverTitle);
    expect(document.head.querySelectorAll('meta[property="og:title"]')).toHaveLength(1);
    expect(document.head.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content).toBe(
      serverTitle,
    );
    expect(document.head.querySelectorAll('meta[property="og:description"]')).toHaveLength(1);
    expect(
      document.head.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content,
    ).toBe(serverDescription);
    expect(document.head.querySelectorAll('meta[property="og:type"]')).toHaveLength(1);
    expect(document.head.querySelectorAll('meta[name="twitter:card"]')).toHaveLength(1);
  });

  it('keeps exactly one tag set across an in-app navigation from a server-injected state', async () => {
    seedServerInjectedTags(
      deriveDocumentTitle(`/chain/1/tx/${TX_HASH}`, ''),
      deriveMetaDescription(`/chain/1/tx/${TX_HASH}`, ''),
    );

    renderTitleHarness(`/chain/1/tx/${TX_HASH}`, '/chain/137');
    fireEvent.click(await screen.findByRole('button', { name: 'go' }));

    await waitFor(() => expect(document.title).toBe('Polygon Explorer'));
    expect(document.head.querySelectorAll('meta[property="og:title"]')).toHaveLength(1);
    expect(document.head.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content).toBe(
      'Polygon Explorer',
    );
    expect(document.head.querySelectorAll('meta[property="og:description"]')).toHaveLength(1);
    expect(
      document.head.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content,
    ).toBe('Explore Polygon: latest blocks, transactions, gas and chain stats.');
    expect(document.head.querySelectorAll('meta[name="twitter:card"]')).toHaveLength(1);
  });
});
