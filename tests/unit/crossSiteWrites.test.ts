import { describe, it, expect, afterEach, vi } from 'vitest';
import { Hono } from 'hono';

import { rejectCrossSiteWrites } from '@/middleware/cross-site-writes';
import apiApp from '@/api-app';

function testApp() {
  const app = new Hono();
  app.use('*', rejectCrossSiteWrites);
  app.get('/data', c => c.json({ ok: true }));
  app.post('/data', c => c.json({ ok: true }));
  app.put('/data', c => c.json({ ok: true }));
  app.delete('/data', c => c.json({ ok: true }));
  return app;
}

function write(method: 'POST' | 'PUT' | 'DELETE', headers: Record<string, string>) {
  return testApp().request('/data', { method, headers });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('rejectCrossSiteWrites', () => {
  it('passes non-browser writes (no Origin, no Sec-Fetch-Site)', async () => {
    const res = await write('POST', {});
    expect(res.status).toBe(200);
  });

  it('passes loopback origins (the local UI)', async () => {
    const res = await write('POST', { origin: 'http://localhost:5998' });
    expect(res.status).toBe(200);
  });

  it('passes explicitly allowlisted origins', async () => {
    vi.stubEnv('CORS_ALLOWED_ORIGINS', 'https://explorer.example.com');
    const res = await write('PUT', { origin: 'https://explorer.example.com' });
    expect(res.status).toBe(200);
  });

  it('rejects a foreign Origin on every mutating method', async () => {
    for (const method of ['POST', 'PUT', 'DELETE'] as const) {
      const res = await write(method, { origin: 'https://evil.example' });
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe('cross_site_write_rejected');
    }
  });

  it('rejects an Origin-less cross-site browser request via Sec-Fetch-Site', async () => {
    const res = await write('POST', { 'sec-fetch-site': 'cross-site' });
    expect(res.status).toBe(403);
  });

  it('leaves safe methods alone', async () => {
    const app = testApp();
    const res = await app.request('/data', {
      method: 'GET',
      headers: { origin: 'https://evil.example' },
    });
    expect(res.status).toBe(200);
  });

  it('is mounted on the real API app: a foreign Origin cannot rewrite an RPC config', async () => {
    // No ADMIN_TOKEN in this test env: the opt-in gate would pass, so only
    // the cross-site guard stands between a drive-by page and the write.
    vi.stubEnv('ADMIN_TOKEN', '');
    const res = await apiApp.request('/api/rpc-configs', {
      method: 'POST',
      headers: { 'origin': 'https://evil.example', 'content-type': 'text/plain' },
      body: JSON.stringify({ chainId: 1, name: 'drive-by', url: 'https://attacker.example/rpc' }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('cross_site_write_rejected');
  });
});
