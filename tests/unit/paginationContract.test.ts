// The unified list-pagination contract: `offset`+`limit` everywhere for
// list endpoints (the transfers feed keeps `cursor` — a scan position, not
// a page). The shared zod schema owns parsing defaults and the OpenAPI
// parameters are GENERATED from it, so spec and code cannot drift.
import { describe, it, expect } from 'vitest';
import { listPaginationSchema, parsePaginationParams } from '@/util/validation';
import { openApiDocument } from '@/routes/openapi';

describe('listPaginationSchema', () => {
  it('defaults to offset 0 / limit 20', () => {
    expect(listPaginationSchema.parse({})).toEqual({ offset: 0, limit: 20 });
    expect(listPaginationSchema.parse({ offset: 40, limit: 50 })).toEqual({ offset: 40, limit: 50 });
  });

  it('rejects negative offsets and non-positive limits', () => {
    expect(listPaginationSchema.safeParse({ offset: -1 }).success).toBe(false);
    expect(listPaginationSchema.safeParse({ limit: 0 }).success).toBe(false);
  });
});

describe('parsePaginationParams (zod-backed)', () => {
  it('keeps the strict-decimal and clamp/reject semantics', () => {
    expect(parsePaginationParams('10', '25')).toEqual({ offset: 10, limit: 25 });
    expect(parsePaginationParams('1e5', '20')).toEqual({ offset: null, limit: 20 });
    expect(parsePaginationParams('-5', '20')).toEqual({ offset: 0, limit: 20 });
    expect(parsePaginationParams('-5', '20', { negativeOffset: 'reject' })).toEqual({
      offset: null,
      limit: 20,
    });
    expect(parsePaginationParams(undefined, '999', { maxLimit: 50 })).toEqual({
      offset: 0,
      limit: 50,
    });
    expect(parsePaginationParams(undefined, '999', { maxLimit: 50, limitOverCap: 'reject' })).toEqual(
      { offset: 0, limit: null },
    );
  });
});

describe('generated OpenAPI pagination params', () => {
  it('documents the address list page from the zod contract', () => {
    const op = (openApiDocument.paths as Record<string, unknown>)[
      '/chains/{chainId}/addresses/{address}/transactions'
    ] as {
      get: { parameters: Array<{ name: string; schema: Record<string, unknown> }> };
    };
    const offset = op.get.parameters.find(p => p.name === 'offset');
    const limit = op.get.parameters.find(p => p.name === 'limit');
    expect(offset?.schema).toMatchObject({ type: 'integer', minimum: 0, default: 0 });
    expect(limit?.schema).toMatchObject({ type: 'integer', minimum: 1, maximum: 50, default: 20 });
  });
});
