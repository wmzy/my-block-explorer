import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import app, { API_ENDPOINT_DIRECTORY } from '@/api-app';

// The version reported by /api and /api/health is the package.json field
// (src/version.ts) — pin the contract, not the literal, so releases don't
// break this test.
const packageVersion: string = createRequire(import.meta.url)('../../package.json').version;

// The rpc-configs GET is the only db-backed route this file exercises.
// DuckDB files are single-writer and other suite files may legitimately
// hold data/blockchain.db while this file runs in a parallel fork, so the
// db client is mocked (schema table exports stay real) to keep these
// tests deterministic and isolated from on-disk state.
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
      // The index once carried its own hand-maintained list, which drifted
      // to advertise /api/blocks, /api/transactions and /api/addresses —
      // paths that have never existed (the chain-scoped surface lives
      // under /api/chains/{chainId}). It now embeds the shared directory,
      // and every directory template is proven against the routes Hono
      // actually registered (curl-free: query strings stripped, {param}
      // placeholders rewritten to hono's :param form).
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
      // The hint quotes the same single directory the /api index serves.
      expect(data.details).toEqual({ availableEndpoints: [...API_ENDPOINT_DIRECTORY] });
    });
  });

  describe('thrown validation errors use the unified JSON envelope', () => {
    // Routes that let server/validation.ts's HTTPExceptions escape (blocks,
    // transactions, addresses, …) used to surface Hono's plain-text
    // exception page. The app-level onError now maps them onto the same
    // createApiError envelope as every other error path, because the
    // frontend (util/http.ts toApiError) only reads JSON bodies — a
    // plain-text 400 degraded to a bare "HTTP 400" with the reason lost.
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
      // Mixed-case with a wrong EIP-55 checksum: the frontend branches its
      // input guidance on this tier, so the message must survive verbatim.
      const response = await app.request(
        '/api/chains/1/addresses/0xAaBbccDDeeFF00112233445566778899aabbccdd',
      );

      expect(response.status).toBe(400);
      expect((await response.json()).message).toBe('Invalid address checksum');
    });
  });

  describe('admin gating (no env vars)', () => {
    // Gating model: rpc-config READS are open (endpoint URLs, no secrets).
    // rpc-config WRITES use the opt-in gate (requireAdminTokenIfConfigured):
    // without ADMIN_TOKEN a local zero-config session can save; with one
    // configured they reject. The performance subtree stays strictly
    // fail-closed, and the debug routes stay unmounted when
    // ENABLE_DEBUG_API is not opted in.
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

      // sql/query with an empty body reaches the handler's validation and
      // dies there with 400 (no DB touch), so it is a safe probe for the
      // authorized pass-through path — a 403 would mean the gate held.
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
