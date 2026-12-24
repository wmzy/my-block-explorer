import { describe, it, expect, vi, afterEach } from 'vitest';
import { resetIndexedSourceCache } from '@/config/indexedSources';
import {
  createAddressIndexSourceService,
  type AddressIndexSourceServiceDeps,
} from '@/services/AddressIndexSourceService';

const { table } = vi.hoisted(() => ({
  table: {
    chainId: { name: 'chainId' },
    baseUrl: { name: 'baseUrl' },
    host: { name: 'host' },
    createdAt: { name: 'createdAt' },
    updatedAt: { name: 'updatedAt' },
  },
}));

vi.mock('@/database/init', () => ({
  db: {},
  addressIndexSources: table,
}));

const PROBE_URL = 'https://indexer.example/api';
const PROBE_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
const DEFAULT_PROBE_ADDRESS = '0x000000000000000000000000000000000000dEaD';

type Row = {
  chainId: number;
  baseUrl: string;
  host: string;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
};

const isStringChunk = (chunk: unknown): boolean =>
  typeof chunk === 'object' &&
  chunk !== null &&
  Array.isArray((chunk as { value?: unknown }).value);

// Drizzle's eq() yields SQL chunks [StringChunk, column, StringChunk, value, StringChunk].
// The fake evaluates the condition against the fake table, so a query bound to the wrong
// column or the wrong value fails the test instead of silently matching every row.
const conditionParts = (cond: unknown): { column: unknown; value: unknown } => {
  const chunks = ((cond as { queryChunks?: unknown[] } | null)?.queryChunks ?? []).filter(
    chunk => !isStringChunk(chunk),
  );
  expect(chunks).toHaveLength(2);
  const right = chunks[1];
  const value = typeof right === 'object' && right !== null && 'value' in right ? right.value : right;
  return { column: chunks[0], value };
};

const createFakeDb = (seed: Row[] = []) => {
  const rows = new Map<number, Row>(seed.map(row => [row.chainId, { ...row }]));
  const matching = (cond: unknown): Row[] => {
    const { column, value } = conditionParts(cond);
    expect(column).toBe(table.chainId);
    return [...rows.values()].filter(row => row.chainId === value);
  };
  const from = () =>
    Object.assign(Promise.resolve([...rows.values()]), {
      where: (cond: unknown) => ({
        limit: async (count: number) => matching(cond).slice(0, count),
      }),
    });

  const db = {
    select: vi.fn(() => ({ from })),
    insert: vi.fn(() => ({
      values: vi.fn(async (values: Row) => {
        rows.set(values.chainId, { ...values });
      }),
    })),
    update: vi.fn(() => ({
      set: (values: Partial<Row>) => ({
        where: async (cond: unknown) => {
          for (const row of matching(cond)) Object.assign(row, values);
        },
      }),
    })),
    delete: vi.fn(() => ({
      where: async (cond: unknown) => {
        for (const row of matching(cond)) rows.delete(row.chainId);
      },
    })),
  };
  return { db, rows };
};

const makeService = (seed: Row[] = [], now?: () => number) => {
  const { db, rows } = createFakeDb(seed);
  const service = createAddressIndexSourceService({
    db: db as unknown as AddressIndexSourceServiceDeps['db'],
    ...(now ? { now } : {}),
  });
  return { service, db, rows };
};

const respond = (body: unknown, status = 200): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(typeof body === 'string' ? body : JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    ),
  );
};

const ROWS_BODY = {
  status: '1',
  result: [
    {
      hash: `0x${'ab'.repeat(32)}`,
      blockNumber: '1',
      timeStamp: '1759324000',
      from: PROBE_ADDRESS,
      to: PROBE_ADDRESS,
      value: '0',
      input: '0x',
    },
  ],
};
const EMPTY_BODY = {
  status: '0',
  message: 'No transactions found',
  result: 'No transactions found',
};
const NOTOK_BODY = { status: '0', message: 'NOTOK', result: 'Invalid API Key' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetIndexedSourceCache();
});

describe('AddressIndexSourceService.probe', () => {
  it('queries the Etherscan txlist contract and measures latency with the injected clock', async () => {
    let clock = 1_000;
    const { service } = makeService([], () => clock);
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
      clock += 42;
      return new Response(JSON.stringify(ROWS_BODY), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await service.probe(PROBE_URL);

    expect(result).toEqual({ ok: true, latencyMs: 42 });
    const requested = new URL(fetchMock.mock.calls[0][0]);
    expect(requested.origin + requested.pathname).toBe(PROBE_URL);
    expect(requested.searchParams.get('module')).toBe('account');
    expect(requested.searchParams.get('action')).toBe('txlist');
    expect(requested.searchParams.get('address')).toBe(DEFAULT_PROBE_ADDRESS);
    expect(requested.searchParams.get('page')).toBe('1');
    expect(requested.searchParams.get('offset')).toBe('1');
    expect(requested.searchParams.get('sort')).toBe('desc');
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ accept: 'application/json' });
  });

  it('uses a caller-supplied probe address', async () => {
    respond(ROWS_BODY);
    const { service } = makeService();

    await expect(service.probe(PROBE_URL, PROBE_ADDRESS)).resolves.toMatchObject({ ok: true });
    const requested = new URL(vi.mocked(fetch).mock.calls[0][0] as string);
    expect(requested.searchParams.get('address')).toBe(PROBE_ADDRESS);
  });

  it('accepts an honest empty answer', async () => {
    respond(EMPTY_BODY);
    const { service } = makeService();

    await expect(service.probe(PROBE_URL)).resolves.toMatchObject({ ok: true });
  });

  it('rejects a NOTOK envelope with the provider message', async () => {
    respond(NOTOK_BODY);
    const { service } = makeService();

    const result = await service.probe(PROBE_URL);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain('NOTOK');
      expect(result.reason).toContain('Invalid API Key');
    }
  });

  it('rejects a non-2xx HTTP response', async () => {
    respond({ status: '1', result: [] }, 500);
    const { service } = makeService();

    expect(await service.probe(PROBE_URL)).toEqual({ ok: false, reason: 'HTTP 500' });
  });

  it('rejects a non-JSON body', async () => {
    respond('not json at all');
    const { service } = makeService();

    expect(await service.probe(PROBE_URL)).toEqual({
      ok: false,
      reason: 'Response was not valid JSON',
    });
  });

  it('rejects a network error with its message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:443');
      }),
    );
    const { service } = makeService();

    expect(await service.probe(PROBE_URL)).toEqual({
      ok: false,
      reason: 'connect ECONNREFUSED 127.0.0.1:443',
    });
  });

  it('rejects an unparseable URL without issuing a request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { service } = makeService();

    expect(await service.probe('not a url')).toEqual({
      ok: false,
      reason: 'url must be a valid absolute URL',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a non-http(s) URL without issuing a request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { service } = makeService();

    expect(await service.probe('ftp://indexer.example/api')).toEqual({
      ok: false,
      reason: 'url must use the http or https protocol',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('AddressIndexSourceService.upsert', () => {
  it('stores nothing when the probe fails', async () => {
    respond(NOTOK_BODY);
    const { service, db, rows } = makeService();

    const result = await service.upsert(137, PROBE_URL);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('Invalid API Key');
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it('creates a row and reports action "created"', async () => {
    respond(EMPTY_BODY);
    const timestamp = new Date('2026-12-24T10:00:00.000Z');
    const { service, db, rows } = makeService([], () => timestamp.getTime());

    const result = await service.upsert(137, PROBE_URL);

    expect(result).toEqual({
      ok: true,
      action: 'created',
      source: {
        chainId: 137,
        baseUrl: PROBE_URL,
        host: 'indexer.example',
        origin: 'db',
        updatedAt: '2026-12-24T10:00:00.000Z',
      },
    });
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(db.update).not.toHaveBeenCalled();
    expect(rows.get(137)).toEqual({
      chainId: 137,
      baseUrl: PROBE_URL,
      host: 'indexer.example',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  });

  it('replaces an existing row, deriving the host and preserving createdAt', async () => {
    respond(EMPTY_BODY);
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const timestamp = new Date('2026-12-24T10:00:00.000Z');
    const { service, db, rows } = makeService(
      [
        {
          chainId: 31337,
          baseUrl: 'https://old.example/api',
          host: 'old.example',
          createdAt,
          updatedAt: createdAt,
        },
      ],
      () => timestamp.getTime(),
    );

    const result = await service.upsert(31337, 'http://localhost:4000/api');

    expect(result).toEqual({
      ok: true,
      action: 'replaced',
      source: {
        chainId: 31337,
        baseUrl: 'http://localhost:4000/api',
        host: 'localhost:4000',
        origin: 'db',
        updatedAt: '2026-12-24T10:00:00.000Z',
      },
    });
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.insert).not.toHaveBeenCalled();
    expect(rows.get(31337)).toEqual({
      chainId: 31337,
      baseUrl: 'http://localhost:4000/api',
      host: 'localhost:4000',
      createdAt,
      updatedAt: timestamp,
    });
  });
});

describe('AddressIndexSourceService.listEffective', () => {
  it('merges DB rows over env entries and sorts by chain id', async () => {
    vi.stubEnv(
      'INDEXER_TX_APIS',
      JSON.stringify({
        137: 'https://env-137.example/api',
        10: 'https://env-10.example/api',
      }),
    );
    const updatedAt = new Date('2026-12-24T10:00:00.000Z');
    const { service } = makeService([
      {
        chainId: 137,
        baseUrl: 'https://db-137.example/api',
        host: 'db-137.example',
        createdAt: updatedAt,
        updatedAt,
      },
    ]);

    const sources = await service.listEffective();

    expect(sources).toEqual([
      {
        chainId: 10,
        baseUrl: 'https://env-10.example/api',
        host: 'env-10.example',
        origin: 'env',
      },
      {
        chainId: 137,
        baseUrl: 'https://db-137.example/api',
        host: 'db-137.example',
        origin: 'db',
        updatedAt: '2026-12-24T10:00:00.000Z',
      },
    ]);
  });

  it('normalizes a naive DuckDB datetime string as UTC and omits a missing timestamp', async () => {
    const { service } = makeService([
      {
        chainId: 1,
        baseUrl: 'https://eth.example/api',
        host: 'eth.example',
        updatedAt: '2026-12-24 10:00:00',
      },
      {
        chainId: 2,
        baseUrl: 'https://bsc.example/api',
        host: 'bsc.example',
        updatedAt: null,
      },
    ]);

    const sources = await service.listEffective();

    expect(sources).toEqual([
      {
        chainId: 1,
        baseUrl: 'https://eth.example/api',
        host: 'eth.example',
        origin: 'db',
        updatedAt: '2026-12-24T10:00:00.000Z',
      },
      {
        chainId: 2,
        baseUrl: 'https://bsc.example/api',
        host: 'bsc.example',
        origin: 'db',
      },
    ]);
    expect('updatedAt' in sources[1]).toBe(false);
  });
});

describe('AddressIndexSourceService.sourceForChain', () => {
  it('prefers the DB row over the env entry for the same chain', async () => {
    vi.stubEnv('INDEXER_TX_APIS', JSON.stringify({ 137: 'https://env-137.example/api' }));
    const { service } = makeService([
      { chainId: 137, baseUrl: 'https://db-137.example/api', host: 'db-137.example' },
    ]);

    expect(await service.sourceForChain(137)).toEqual({
      baseUrl: 'https://db-137.example/api',
      host: 'db-137.example',
    });
  });

  it('falls back to the env entry when the chain has no DB row', async () => {
    vi.stubEnv('INDEXER_TX_APIS', JSON.stringify({ 137: 'https://env-137.example/api' }));
    const { service } = makeService([
      { chainId: 1, baseUrl: 'https://db-1.example/api', host: 'db-1.example' },
    ]);

    expect(await service.sourceForChain(137)).toEqual({
      baseUrl: 'https://env-137.example/api',
      host: 'env-137.example',
    });
  });

  it('returns null when neither a DB row nor an env entry exists', async () => {
    const { service } = makeService();

    expect(await service.sourceForChain(10)).toBeNull();
  });

  it('falls back to env when the DB read throws', async () => {
    vi.stubEnv('INDEXER_TX_APIS', JSON.stringify({ 137: 'https://env-137.example/api' }));
    const service = createAddressIndexSourceService({
      db: {
        select: () => {
          throw new Error('db down');
        },
      } as unknown as AddressIndexSourceServiceDeps['db'],
    });

    expect(await service.sourceForChain(137)).toEqual({
      baseUrl: 'https://env-137.example/api',
      host: 'env-137.example',
    });
    expect(await service.sourceForChain(10)).toBeNull();
  });
});

describe('AddressIndexSourceService.remove', () => {
  it('deletes a DB row and reports it removed', async () => {
    const { service, db, rows } = makeService([
      { chainId: 137, baseUrl: 'https://db-137.example/api', host: 'db-137.example' },
    ]);

    expect(await service.remove(137)).toEqual({ removed: true, envManaged: false });
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(rows.size).toBe(0);
  });

  it('reports removed: false for a chain whose source is env-managed', async () => {
    vi.stubEnv('INDEXER_TX_APIS', JSON.stringify({ 137: 'https://env-137.example/api' }));
    const { service, db } = makeService();

    expect(await service.remove(137)).toEqual({ removed: false, envManaged: true });
    expect(db.delete).not.toHaveBeenCalled();
  });

  it('reports neither removed nor env-managed when nothing is configured', async () => {
    const { service } = makeService();

    expect(await service.remove(10)).toEqual({ removed: false, envManaged: false });
  });
});
