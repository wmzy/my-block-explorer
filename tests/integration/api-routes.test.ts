import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import app, { API_ENDPOINT_DIRECTORY } from '@/api-app';

const packageVersion: string = createRequire(import.meta.url)('../../package.json').version;

vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  return {
    ...actual,
    db: {
      select: vi.fn(() => ({ from: vi.fn().mockResolvedValue([]) })),
    },
  };
});

describe('API routes', () => {
  describe('GET /api', () => {
    it('returns API info', async () => {
      const response = await app.request('/api', { method: 'GET' });

      expect(response.status).toBe(200);

      const data = await response.json();
      expect(data).toMatchObject({
        name: 'My Block Explorer API',
        version: packageVersion,
        description: 'A modern blockchain explorer API',
      });
      expect(data).toHaveProperty('endpoints');
      expect(data).toHaveProperty('timestamp');
    });

    it('advertises only real mounted routes', async () => {
      const response = await app.request('/api', { method: 'GET' });
      expect(response.status).toBe(200);

      const data = await response.json();
      expect(data.endpoints).toEqual([...API_ENDPOINT_DIRECTORY]);
      for (const bogus of ['/api/blocks', '/api/transactions', '/api/addresses']) {
        expect(data.endpoints).not.toContain(bogus);
      }

      const mountedGetPaths = new Set(
        app.routes.filter(r => r.method === 'GET').map(r => r.path),
      );
      for (const template of API_ENDPOINT_DIRECTORY) {
        const honoPath = template.split('?')[0].replaceAll(/\{(\w+)\}/g, ':$1');
        expect(
          mountedGetPaths,
          `directory entry is not a mounted GET route: ${template}`,
        ).toContain(honoPath);
      }
    });
  });

  describe('GET /api/health', () => {
    it('returns healthy status with deployment posture flags', async () => {
      const response = await app.request('/api/health', { method: 'GET' });

      expect(response.status).toBe(200);

      const data = await response.json();
      expect(data).toMatchObject({
        status: 'ok',
        version: packageVersion,
      });
      expect(typeof data.adminTokenConfigured).toBe('boolean');
      expect(typeof data.debugApiEnabled).toBe('boolean');
      expect(data).toHaveProperty('timestamp');
    });
  });

  describe('GET /nonexistent', () => {
    it('returns 404 with unified error format', async () => {
      const response = await app.request('/nonexistent', { method: 'GET' });

      expect(response.status).toBe(404);

      const data = await response.json();
      expect(data).toHaveProperty('error');
      expect(data).toHaveProperty('message');
      expect(data).toHaveProperty('statusCode', 404);
      expect(data).toHaveProperty('timestamp');
      expect(data.details).toEqual({ availableEndpoints: [...API_ENDPOINT_DIRECTORY] });
    });
  });

  describe('thrown validation errors use the unified JSON envelope', () => {
    it('wraps an unsupported-chain throw (addresses route)', async () => {
      const response = await app.request(
        '/api/chains/999999/addresses/0x1111111111111111111111111111111111111111',
      );

      expect(response.status).toBe(400);
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(await response.json()).toEqual({
        error: 'Unsupported chain',
        message: 'Unsupported chain',
        statusCode: 400,
        timestamp: expect.any(String),
      });
    });

    it('wraps a malformed-address throw (addresses route)', async () => {
      const response = await app.request('/api/chains/1/addresses/not-an-address');

      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.error).toBe('Invalid address format');
      expect(body.message).toBe('Invalid address format');
      expect(body.statusCode).toBe(400);
      expect(typeof body.timestamp).toBe('string');
    });

    it('keeps the checksum-failure tier distinguishable via message', async () => {
      const response = await app.request(
        '/api/chains/1/addresses/0xAaBbccDDeeFF00112233445566778899aabbccdd',
      );

      expect(response.status).toBe(400);
      expect((await response.json()).message).toBe('Invalid address checksum');
    });
  });

  describe('admin gating (no env vars)', () => {
    beforeEach(() => {
      vi.stubEnv('ADMIN_TOKEN', '');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('serves GET /api/rpc-configs without a token (open read)', async () => {
      const response = await app.request('/api/rpc-configs', { method: 'GET' });

      expect(response.status).toBe(200);

      const data = await response.json();
      expect(Array.isArray(data.configs)).toBe(true);
    });

    it('lets GET /api/rpc-configs through with a matching x-admin-token', async () => {
      vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');

      const response = await app.request('/api/rpc-configs', {
        method: 'GET',
        headers: { 'x-admin-token': 'test-admin-token' },
      });

      expect(response.status).toBe(200);

      const data = await response.json();
      expect(Array.isArray(data.configs)).toBe(true);
    });

    it('passes POST /api/rpc-configs through the open gate to validation (zero-config saves work)', async () => {
      const response = await app.request('/api/rpc-configs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe('missing_fields');
    });

    it('rejects POST /api/rpc-configs without the token once ADMIN_TOKEN is set', async () => {
      vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');

      const response = await app.request('/api/rpc-configs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chainId: 1, name: 'n', url: 'https://rpc' }),
      });

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toBe('Forbidden');
      expect(body.message).toBe('Invalid admin token.');
    });

    it('rejects DELETE /api/rpc-configs/:chainId with a wrong token once ADMIN_TOKEN is set', async () => {
      vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');

      const response = await app.request('/api/rpc-configs/1', {
        method: 'DELETE',
        headers: { 'x-admin-token': 'not-the-token' },
      });

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toBe('Forbidden');
      expect(body.message).toBe('Invalid admin token.');
    });

    it('rejects GET /api/sql/tables (strict subtree gated)', async () => {
      const response = await app.request('/api/sql/tables');

      expect(response.status).toBe(403);
      expect((await response.json()).error).toBe('Forbidden');
    });

    (process.env.ENABLE_DEBUG_API === '1' ? it.skip : it)(
      'returns 404 for /debug/db/query (routes unmounted)',
      async () => {
        const response = await app.request('/debug/db/query', { method: 'POST' });

        expect(response.status).toBe(404);
      },
    );

    it('lets a matching x-admin-token through', async () => {
      vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');

      const response = await app.request('/api/sql/query', {
        method: 'POST',
        headers: { 'x-admin-token': 'test-admin-token' },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(400);
      const data = await response.json();
      expect(data.error).toBe('invalid_query');
    });
  });
});
