import { describe, it, expect, afterEach, vi } from 'vitest';
import { Hono } from 'hono';
import sqlRoutes from '@/routes/sql';
import opsRoutes from '@/routes/ops';
import etherscanRoutes from '@/routes/etherscan';

const compose = (...subApps: Array<{ fetch: Hono['fetch'] }>) => {
  const parent = new Hono();
  for (const sub of subApps) parent.route('/api', sub as unknown as Hono);
  return parent;
};

const dummy = (): Hono => {
  const app = new Hono();
  app.get('/sibling-route', c => c.json({ sibling: true }));
  return app;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('mount gate isolation', () => {
  it('sql gate does not swallow a sibling mounted after it (zero-config)', async () => {
    const app = compose(sqlRoutes, dummy());
    const res = await app.request('/api/sibling-route');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sibling: true });
  });

  it('sql endpoints themselves stay strictly gated (fail closed, no token)', async () => {
    const app = compose(sqlRoutes, dummy());
    const res = await app.request('/api/sql/tables');
    expect(res.status).toBe(403);
    const body = (await res.json()) as { message?: string };
    expect(body.message).toContain('ADMIN_TOKEN');
  });

  it('ops gate does not swallow a sibling mounted after it (zero-config)', async () => {
    const app = compose(opsRoutes, dummy());
    const res = await app.request('/api/sibling-route');
    expect(res.status).toBe(200);
  });

  it('ops uninstall pair fails closed (403) without swallowing siblings', async () => {
    const app = compose(opsRoutes, dummy());
    const execute = await app.request('/api/ops/uninstall', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'uninstall' }),
    });
    expect(execute.status).toBe(403);
    expect(((await execute.json()) as { message?: string }).message).toContain('ADMIN_TOKEN');

    const preview = await app.request('/api/ops/uninstall/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(preview.status).toBe(403);

    expect((await app.request('/api/sibling-route')).status).toBe(200);
    expect((await app.request('/api/does-not-exist')).status).toBe(404);
  });

  it('unknown /api paths 404 instead of being swallowed by a hoisted gate', async () => {
    const app = compose(sqlRoutes, opsRoutes, dummy());
    const res = await app.request('/api/does-not-exist');
    expect(res.status).toBe(404);
  });

  it('etherscan apikey gate answers an envelope inside its handler and leaves siblings reachable', async () => {
    vi.stubEnv('ADMIN_TOKEN', 'secret');
    const app = compose(etherscanRoutes, dummy());
    const verify = await app.request(
      '/api/chains/1/etherscan?module=contract&action=verifysourcecode',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          apikey: 'wrong',
          contractaddress: '0x1111111111111111111111111111111111111111',
          sourceCode: 'contract Counter {}',
          compilerversion: '0.8.20',
        }).toString(),
      },
    );
    expect(verify.status).toBe(200);
    expect(await verify.json()).toEqual({
      status: '0',
      message: 'NOTOK',
      result: 'Invalid API Key',
    });
    expect((await app.request('/api/sibling-route')).status).toBe(200);
    expect((await app.request('/api/does-not-exist')).status).toBe(404);
  });
});
