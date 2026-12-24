/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createAddressService, addressService } from '@/services/AddressService';
import { resetIndexedSourceCache } from '@/config/indexedSources';
import type { PhishingFlag } from '@/types/metadata';

describe('AddressService - Basic Tests', () => {
  describe('factory', () => {
    it('should create AddressService instance via factory', () => {
      const service = createAddressService({
        db: {} as any,
        indexedAddresses: {} as any,
        rpcManager: {} as any,
        contractSourceService: {} as any,
      });
      expect(service).toBeDefined();
      expect(typeof service.getPersistentAddressData).toBe('function');
    });
  });

  describe('type definitions', () => {
    it('should have proper method signatures', () => {
      expect(typeof addressService.getPersistentAddressData).toBe('function');
      expect(typeof addressService.getAddressInfo).toBe('function');
    });
  });
});

const TEST_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678' as const;

// lookupPhishing is faked default-null so these service tests stay hermetic (no per-worker
// DuckDB touch); individual tests override it to exercise the flagged/error paths.
const makeServiceWithClient = (
  client: Record<string, unknown>,
  extra: { lookupPhishing?: (address: string) => Promise<PhishingFlag | null> } = {},
) =>
  createAddressService({
    db: {} as any,
    indexedAddresses: {} as any,
    rpcManager: { getClient: vi.fn().mockResolvedValue(client) } as any,
    contractSourceService: {} as any,
    lookupPhishing: vi.fn(async () => null),
    ...extra,
  });

describe('AddressService - getAddressTransactions coverage mapping', () => {
  it('reports partial/no-outgoing-transactions when the RPC nonce is zero', async () => {
    const getTransactionCount = vi.fn().mockResolvedValue(0);
    const service = makeServiceWithClient({
      getTransactionCount,
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance: vi.fn().mockResolvedValue(1n),
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result).toMatchObject({
      transactions: [],
      total: 0,
      method: 'binary-search',
      coverage: 'partial',
      reason: 'no-outgoing-transactions',
    });
    expect(result.searchWindowBlocks).toBeUndefined();
  });

  it('reports none/zero-balance with total 0 — no search ran, nothing was discovered', async () => {
    const service = makeServiceWithClient({
      getTransactionCount: vi.fn().mockResolvedValue(7),
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance: vi.fn().mockResolvedValue(0n),
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result).toMatchObject({
      transactions: [],
      total: 0,
      method: 'binary-search-skipped',
      coverage: 'none',
      reason: 'zero-balance',
    });
  });

  it('reports none/search-failed when the RPC probes reject', async () => {
    const service = makeServiceWithClient({
      getTransactionCount: vi.fn().mockRejectedValue(new Error('rpc down')),
      getBlockNumber: vi.fn().mockRejectedValue(new Error('rpc down')),
      getBalance: vi.fn().mockRejectedValue(new Error('rpc down')),
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result).toMatchObject({
      transactions: [],
      total: 0,
      method: 'fallback',
      coverage: 'none',
      reason: 'search-failed',
    });
  });

  it('reports partial with the default search window; total is the discovered count', async () => {
    const service = makeServiceWithClient({
      getTransactionCount: vi.fn().mockResolvedValue(3),
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance: vi.fn().mockResolvedValue(1_000_000_000_000_000_000n),
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result).toMatchObject({
      transactions: [],
      total: 0,
      method: 'binary-search',
      coverage: 'partial',
    });
    expect(result.searchWindowBlocks).toBe(2_500_000);
  });
});

describe('AddressService - getAddressTransactions result cache', () => {
  const latestBlock = 128n;
  const txBlocks = [100n, 60n, 20n];
  const hashAt = (block: bigint) => `0xtx-${block.toString()}`;

  const makeDiscoveryService = () => {
    const getTransactionCount = vi.fn().mockResolvedValue(5);
    const getBlockNumber = vi.fn().mockResolvedValue(latestBlock);
    const getBalance = vi.fn(async ({ blockNumber }: { blockNumber?: bigint }) => {
      if (blockNumber === undefined || blockNumber >= 100n) return 3n;
      if (blockNumber >= 60n) return 2n;
      if (blockNumber >= 20n) return 1n;
      return 0n;
    });
    const getBlock = vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
      number: blockNumber,
      timestamp: 1_700_000_000n,
      transactions: txBlocks.includes(blockNumber)
        ? [
            {
              hash: hashAt(blockNumber),
              from: TEST_ADDRESS,
              to: '0x9999999999999999999999999999999999999999',
              value: blockNumber * 1_000n,
            },
          ]
        : [],
    }));
    const service = makeServiceWithClient({
      getTransactionCount,
      getBlockNumber,
      getBalance,
      getBlock,
    });
    return { service, getTransactionCount, getBlockNumber, getBalance, getBlock };
  };

  const rpcCallTotals = (mocks: {
    getTransactionCount: ReturnType<typeof vi.fn>;
    getBlockNumber: ReturnType<typeof vi.fn>;
    getBalance: ReturnType<typeof vi.fn>;
    getBlock: ReturnType<typeof vi.fn>;
  }) => ({
    nonce: mocks.getTransactionCount.mock.calls.length,
    head: mocks.getBlockNumber.mock.calls.length,
    balance: mocks.getBalance.mock.calls.length,
    block: mocks.getBlock.mock.calls.length,
  });

  it('serves consecutive pages from one cached canonical list — no second search', async () => {
    const mocks = makeDiscoveryService();

    const page1 = await mocks.service.getAddressTransactions(1, TEST_ADDRESS, 2, 0);
    expect(page1.total).toBe(3);
    expect(page1.transactions.map(tx => tx.hash)).toEqual([hashAt(100n), hashAt(60n)]);

    const afterFirst = rpcCallTotals(mocks);

    const page2 = await mocks.service.getAddressTransactions(1, TEST_ADDRESS, 2, 2);
    expect(page2.total).toBe(3);
    expect(page2.transactions.map(tx => tx.hash)).toEqual([hashAt(20n)]);

    const page3 = await mocks.service.getAddressTransactions(1, TEST_ADDRESS, 2, 4);
    expect(page3.transactions).toEqual([]);
    expect(page3.total).toBe(3);

    expect(rpcCallTotals(mocks)).toEqual(afterFirst);
    expect(mocks.getTransactionCount).toHaveBeenCalledTimes(1);
    expect(mocks.getBlockNumber).toHaveBeenCalledTimes(1);
  });

  it('re-runs the search once the TTL expires', async () => {
    vi.useFakeTimers();
    try {
      const mocks = makeDiscoveryService();

      await mocks.service.getAddressTransactions(1, TEST_ADDRESS, 2, 0);
      expect(mocks.getTransactionCount).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(61_000);

      await mocks.service.getAddressTransactions(1, TEST_ADDRESS, 2, 0);
      expect(mocks.getTransactionCount).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('evicts the least recently used entry beyond 20 cached searches', async () => {
    const getTransactionCount = vi.fn().mockResolvedValue(0);
    const service = makeServiceWithClient({
      getTransactionCount,
      getBlockNumber: vi.fn().mockResolvedValue(128n),
      getBalance: vi.fn().mockResolvedValue(1n),
    });

    const addressN = (i: number) =>
      `0x${(i + 1).toString(16).padStart(40, '0')}` as typeof TEST_ADDRESS;

    for (let i = 0; i < 21; i++) {
      await service.getAddressTransactions(1, addressN(i));
    }
    expect(getTransactionCount).toHaveBeenCalledTimes(21);

    await service.getAddressTransactions(1, addressN(0));
    expect(getTransactionCount).toHaveBeenCalledTimes(22);

    await service.getAddressTransactions(1, addressN(0));
    expect(getTransactionCount).toHaveBeenCalledTimes(22);

    await service.getAddressTransactions(1, addressN(1));
    expect(getTransactionCount).toHaveBeenCalledTimes(23);
  });
});

describe('AddressService - getAddressTransactions window override', () => {
  it('widens the search range and echoes the effective window', async () => {
    const getBalance = vi.fn().mockResolvedValue(1n);
    const service = makeServiceWithClient({
      getTransactionCount: vi.fn().mockResolvedValue(3),
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance,
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS, 20, 0, 10_000_000);

    expect(result.searchWindowBlocks).toBe(10_000_000);
    const probedBlocks = getBalance.mock.calls.map(
      ([arg]) => (arg as { blockNumber: bigint }).blockNumber,
    );
    expect(probedBlocks).toContain(8_500_000n);
  });

  it('clamps an oversized window to 50_000_000 blocks', async () => {
    const service = makeServiceWithClient({
      getTransactionCount: vi.fn().mockResolvedValue(3),
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance: vi.fn().mockResolvedValue(1n),
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS, 20, 0, 99_999_999);

    expect(result.searchWindowBlocks).toBe(50_000_000);
  });

  it('clamps a sub-unit window up to 1 block', async () => {
    const service = makeServiceWithClient({
      getTransactionCount: vi.fn().mockResolvedValue(3),
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance: vi.fn().mockResolvedValue(1n),
      getBlock: vi.fn().mockResolvedValue({ number: 18_499_999n, timestamp: 1n, transactions: [] }),
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS, 20, 0, 0);

    expect(result.searchWindowBlocks).toBe(1);
    expect(result.total).toBe(0);
  });

  it('keys the cache per window: a different window re-searches', async () => {
    const getTransactionCount = vi.fn().mockResolvedValue(3);
    const service = makeServiceWithClient({
      getTransactionCount,
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance: vi.fn().mockResolvedValue(1n),
    });

    await service.getAddressTransactions(1, TEST_ADDRESS);
    await service.getAddressTransactions(1, TEST_ADDRESS);
    expect(getTransactionCount).toHaveBeenCalledTimes(1);

    await service.getAddressTransactions(1, TEST_ADDRESS, 20, 0, 10_000_000);
    expect(getTransactionCount).toHaveBeenCalledTimes(2);
  });
});

describe('AddressService - getAddressInfo payload contract', () => {
  it('carries persistent fields only — no fake balance/transactionCount', async () => {
    const service = makeServiceWithClient({
      getCode: vi.fn().mockResolvedValue('0x'),
    });

    const result = await service.getAddressInfo(1, TEST_ADDRESS);

    expect(result).toMatchObject({
      chainId: 1,
      address: TEST_ADDRESS,
      isContract: false,
    });
    expect('balance' in result).toBe(false);
    expect('transactionCount' in result).toBe(false);
  });

  it('attaches the phishing flag when the lookup returns one', async () => {
    const flag: PhishingFlag = { tag: 'Fake_Phishing3901', labels: 'phish-hack', sourceChainId: 1 };
    const lookupPhishing = vi.fn(async () => flag);
    const service = makeServiceWithClient(
      { getCode: vi.fn().mockResolvedValue('0x') },
      { lookupPhishing },
    );

    const result = await service.getAddressInfo(1, TEST_ADDRESS);

    expect(lookupPhishing).toHaveBeenCalledWith(TEST_ADDRESS);
    expect(result.phishing).toEqual(flag);
  });

  it('omits the phishing property entirely when the address is unflagged', async () => {
    const lookupPhishing = vi.fn(async () => null);
    const service = makeServiceWithClient(
      { getCode: vi.fn().mockResolvedValue('0x') },
      { lookupPhishing },
    );

    const result = await service.getAddressInfo(1, TEST_ADDRESS);

    expect(lookupPhishing).toHaveBeenCalledWith(TEST_ADDRESS);
    expect('phishing' in result).toBe(false);
    expect(Object.hasOwn(result, 'phishing')).toBe(false);
  });

  it('omits the phishing property when the lookup throws — the lookup is advisory', async () => {
    const lookupPhishing = vi.fn(async () => {
      throw new Error('phishing table missing');
    });
    const service = makeServiceWithClient(
      { getCode: vi.fn().mockResolvedValue('0x') },
      { lookupPhishing },
    );

    const result = await service.getAddressInfo(1, TEST_ADDRESS);

    expect(result).toMatchObject({ chainId: 1, address: TEST_ADDRESS, isContract: false });
    expect('phishing' in result).toBe(false);
  });
});

describe('AddressService - discovery single-flight', () => {
  it('shares one walk between concurrent tx-list and balance-history requests', async () => {
    const client = {
      getTransactionCount: vi.fn().mockResolvedValue(0),
      getBlockNumber: vi.fn().mockResolvedValue(18_500_000n),
      getBalance: vi.fn().mockResolvedValue(0n),
    };
    const service = makeServiceWithClient(client);

    const [list, history] = await Promise.all([
      service.getAddressTransactions(1, TEST_ADDRESS, 10, 0),
      service.getAddressTransactions(1, TEST_ADDRESS, 50, 0, undefined, {
        includeBalancePoints: true,
      }),
    ]);

    expect(client.getTransactionCount).toHaveBeenCalledTimes(1);
    expect(client.getBlockNumber).toHaveBeenCalledTimes(1);
    expect(client.getBalance).toHaveBeenCalledTimes(1);
    expect(list.transactions).toEqual([]);
    expect(history.balancePoints).toEqual([]);
  });
});

describe('AddressService - indexed source resolution and fallback', () => {
  const INDEXED_SOURCE = { baseUrl: 'https://indexer.example/api', host: 'indexer.example' };

  const jsonResponse = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

  const fetchMockFor = (body: unknown) => vi.fn(async (_url: string) => jsonResponse(body));

  const indexedRow = () => ({
    hash: `0x${'ab'.repeat(32)}`,
    blockNumber: '100',
    timeStamp: '1759324000',
    from: '0x1111111111111111111111111111111111111111',
    to: '0x2222222222222222222222222222222222222222',
    value: '1000',
    input: '0xa9059cbb0000',
  });
  const indexedPage = { status: '1', result: [indexedRow()] };
  const notok = { status: '0', message: 'NOTOK', result: 'Invalid API Key' };
  const honestEmpty = {
    status: '0',
    message: 'No transactions found',
    result: 'No transactions found',
  };

  const makeHeuristicClient = () => ({
    getTransactionCount: vi.fn().mockResolvedValue(5),
    getBlockNumber: vi.fn().mockResolvedValue(128n),
    getBalance: vi.fn(async ({ blockNumber }: { blockNumber?: bigint }) => {
      if (blockNumber === undefined || blockNumber >= 100n) return 3n;
      if (blockNumber >= 60n) return 2n;
      if (blockNumber >= 20n) return 1n;
      return 0n;
    }),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
      number: blockNumber,
      timestamp: 1_700_000_000n,
      transactions: [100n, 60n, 20n].includes(blockNumber)
        ? [
            {
              hash: `0xtx-${blockNumber.toString()}`,
              from: TEST_ADDRESS,
              to: '0x9999999999999999999999999999999999999999',
              value: blockNumber * 1_000n,
            },
          ]
        : [],
    })),
  });

  const makeIndexedService = (
    client: Record<string, unknown>,
    resolveIndexedSource: (chainId: number) => Promise<{ baseUrl: string; host: string } | null>,
  ) =>
    createAddressService({
      db: {} as any,
      indexedAddresses: {} as any,
      rpcManager: { getClient: vi.fn().mockResolvedValue(client) } as any,
      contractSourceService: {} as any,
      resolveIndexedSource,
    });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetIndexedSourceCache();
  });

  it('serves an indexed page as method "indexed", partial coverage and the source host', async () => {
    const fetchMock = fetchMockFor(indexedPage);
    vi.stubGlobal('fetch', fetchMock);
    const client = makeHeuristicClient();
    const service = makeIndexedService(client, async () => INDEXED_SOURCE);

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result.method).toBe('indexed');
    expect(result.coverage).toBe('partial');
    expect(result.source).toEqual({ kind: 'indexer', host: 'indexer.example' });
    expect(result.indexerFallback).toBeUndefined();
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].blockNumber).toBe(100n);
    expect(client.getTransactionCount).not.toHaveBeenCalled();
    const requested = new URL(fetchMock.mock.calls[0][0]);
    expect(requested.origin + requested.pathname).toBe('https://indexer.example/api');
    expect(requested.searchParams.get('action')).toBe('txlist');
    expect(requested.searchParams.get('address')).toBe(TEST_ADDRESS);
  });

  it('serves an honest empty indexer answer as indexed — no heuristic fallback', async () => {
    vi.stubGlobal('fetch', fetchMockFor(honestEmpty));
    const client = makeHeuristicClient();
    const service = makeIndexedService(client, async () => INDEXED_SOURCE);

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result).toMatchObject({
      transactions: [],
      total: 0,
      method: 'indexed',
      coverage: 'partial',
      source: { kind: 'indexer', host: 'indexer.example' },
    });
    expect(result.indexerFallback).toBeUndefined();
    expect(client.getTransactionCount).not.toHaveBeenCalled();
  });

  it('marks the heuristic answer when the indexer fails, and the cache keeps the marker', async () => {
    const fetchMock = fetchMockFor(notok);
    vi.stubGlobal('fetch', fetchMock);
    const client = makeHeuristicClient();
    const service = makeIndexedService(client, async () => INDEXED_SOURCE);

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result.method).toBe('binary-search');
    expect(result.coverage).toBe('partial');
    expect(result.indexerFallback).toEqual({ host: 'indexer.example' });
    expect(result.source).toBeUndefined();
    expect(result.transactions.length).toBeGreaterThan(0);

    const getBlockCalls = client.getBlock.mock.calls.length;
    const cached = await service.getAddressTransactions(1, TEST_ADDRESS);
    expect(cached.method).toBe('binary-search');
    expect(cached.indexerFallback).toEqual({ host: 'indexer.example' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(client.getBlock).toHaveBeenCalledTimes(getBlockCalls);
  });

  it('keeps the marker on a search-failed answer after an indexer failure', async () => {
    vi.stubGlobal('fetch', fetchMockFor(notok));
    const client = {
      getTransactionCount: vi.fn().mockRejectedValue(new Error('rpc down')),
      getBlockNumber: vi.fn().mockRejectedValue(new Error('rpc down')),
      getBalance: vi.fn().mockRejectedValue(new Error('rpc down')),
    };
    const service = makeIndexedService(client, async () => INDEXED_SOURCE);

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result).toMatchObject({
      method: 'fallback',
      coverage: 'none',
      reason: 'search-failed',
      indexerFallback: { host: 'indexer.example' },
    });
  });

  it('leaves the heuristic result untouched when no source is configured', async () => {
    const fetchMock = fetchMockFor(indexedPage);
    vi.stubGlobal('fetch', fetchMock);
    const client = makeHeuristicClient();
    const service = makeIndexedService(client, async () => null);

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result.method).toBe('binary-search');
    expect('source' in result).toBe(false);
    expect('indexerFallback' in result).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('default resolver prefers the DB-configured source over INDEXER_TX_APIS', async () => {
    vi.stubEnv('INDEXER_TX_APIS', JSON.stringify({ 1: 'https://env.example/api' }));
    const fetchMock = fetchMockFor(indexedPage);
    vi.stubGlobal('fetch', fetchMock);
    const db = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(async () => [
              { baseUrl: 'https://db.example/api', host: 'db.example' },
            ]),
          })),
        })),
      })),
    };
    const service = createAddressService({
      db: db as any,
      indexedAddresses: {} as any,
      rpcManager: { getClient: vi.fn() } as any,
      contractSourceService: {} as any,
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result.source).toEqual({ kind: 'indexer', host: 'db.example' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('https://db.example/api');
  });

  it('default resolver degrades to INDEXER_TX_APIS when the DB is unreadable', async () => {
    vi.stubEnv('INDEXER_TX_APIS', JSON.stringify({ 1: 'https://env.example/api' }));
    const fetchMock = fetchMockFor(indexedPage);
    vi.stubGlobal('fetch', fetchMock);
    const service = createAddressService({
      db: undefined as any,
      indexedAddresses: {} as any,
      rpcManager: { getClient: vi.fn() } as any,
      contractSourceService: {} as any,
    });

    const result = await service.getAddressTransactions(1, TEST_ADDRESS);

    expect(result.source).toEqual({ kind: 'indexer', host: 'env.example' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('https://env.example/api');
  });
});
