// Same-origin mode: the API-served document must not scan ports, show the
// setup screen, or refuse its own /api requests. The marker meta tag is the
// contract shared by the CLI's static handler (og-meta) and the Vite dev
// bridge plugin.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

import { injectSameOriginMarker } from '@/utils/sameOriginMarker';

const HEALTH = `${window.location.origin}/api/health`;

function installHealthFetch(version = '9.9.9') {
  const spy = vi.fn(async (input: RequestInfo | URL) => {
    expect(String(input)).toBe(HEALTH);
    return new Response(JSON.stringify({ status: 'ok', version }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

beforeEach(() => {
  document.head.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('injectSameOriginMarker', () => {
  it('adds the marker before </head> and is idempotent', () => {
    const html = '<html><head><title>x</title></head><body></body></html>';
    const once = injectSameOriginMarker(html);
    expect(once).toContain('<meta name="explorer-api" content="same-origin" />');
    expect(injectSameOriginMarker(once)).toBe(once);
  });

  it('never adds a second tag for the same meta name', () => {
    const html = '<head><meta name="explorer-api" content="elsewhere" /></head>';
    const out = injectSameOriginMarker(html);
    expect(out).toBe(html);
  });
});

describe('same-origin bootstrap', () => {
  it('detects the marker at module load and seeds the API base', async () => {
    document.head.innerHTML = '<meta name="explorer-api" content="same-origin" />';
    vi.resetModules();
    const apiBase = await import('@/util/apiBase');
    expect(apiBase.getSameOriginApiBase()).toBe(window.location.origin);
    expect(apiBase.getApiBase()).toBe(window.location.origin);
  });

  it('stays in discovery mode without the marker', async () => {
    vi.resetModules();
    const apiBase = await import('@/util/apiBase');
    expect(apiBase.getSameOriginApiBase()).toBeNull();
    expect(apiBase.getApiBase()).toBe('');
  });
});

describe('useAutoDiscovery in same-origin mode', () => {
  it('is found immediately, probes only its own /api/health, and never scans ports', async () => {
    document.head.innerHTML = '<meta name="explorer-api" content="same-origin" />';
    const fetchSpy = installHealthFetch('9.9.9');
    vi.resetModules();
    const [{ useAutoDiscovery }, apiBase] = await Promise.all([
      import('@/hooks/useAutoDiscovery'),
      import('@/util/apiBase'),
    ]);

    const { result } = renderHook(() => useAutoDiscovery());
    // Synchronous initializer: no scanning gate flash.
    expect(result.current.status).toBe('found');
    expect(result.current.serviceInfo?.url).toBe(window.location.origin);

    await waitFor(() => expect(result.current.serviceInfo?.version).toBe('9.9.9'));

    expect(apiBase.getApiBase()).toBe(window.location.origin);
    expect(fetchSpy.mock.calls.every(([url]) => String(url) === HEALTH)).toBe(true);

    // Reconnect keeps the same origin even with a stale stored manual base.
    vi.stubGlobal('localStorage', localStorage);
    localStorage.setItem('my-block-explorer-api-url', 'http://192.168.1.9:9999');
    await result.current.reconnect();
    expect(result.current.status).toBe('found');
    expect(apiBase.getApiBase()).toBe(window.location.origin);
  });
});
