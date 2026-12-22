import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetClient = vi.hoisted(() => vi.fn());
vi.mock('@/services/RpcManager', () => ({ rpcManager: { getClient: mockGetClient } }));

const mockDb = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  return { ...actual, db: mockDb };
});

import { ContractSourceService } from '@/services/ContractSourceService';
import type { Address } from 'viem';

const CHAIN_ID = 1;
const CONTRACT = '0xabc0000000000000000000000000000000000001' as Address;

const IMPL = '0x1111111111111111111111111111111111111111' as Address;

const service = new ContractSourceService();

const writeFailure = () =>
  new Error(
    'Failed query: update "contract_sources" set "proxy" = $1, "implementation" = $2, "last_updated" = $3',
  );

const timestampConversionFailure = () =>
  new Error(
    'Failed query: update "contract_sources" set "last_updated" = $1\nparams: Wed Oct 01 2025 21:20:23 GMT+0800',
  );

const sourcifyHit = (proxyResolution?: Record<string, unknown>) =>
  new Response(
    JSON.stringify({
      match: 'match',
      abi: [{ type: 'function', name: 'transfer', inputs: [], outputs: [] }],
      compilation: { name: 'X', compilerVersion: 'v0.8.20' },
      sources: {},
      ...(proxyResolution ? { proxyResolution } : {}),
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

const blockscanMiss = () => new Response('{}', { status: 404 });

beforeEach(() => {
  vi.clearAllMocks();
  mockGetClient.mockResolvedValue({
    getCode: vi.fn(async () => '0x6080'),
    getStorageAt: vi.fn(async () => `0x${'0'.repeat(64)}`),
    readContract: vi.fn(async () => {
      throw new Error('execution reverted');
    }),
  });
  mockDb.delete.mockReturnValue({ where: () => Promise.resolve() });
  mockDb.insert.mockReturnValue({
    values: () => ({ onConflictDoUpdate: () => Promise.resolve() }),
  });
  mockDb.select.mockImplementation(() => {
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit', 'groupBy']) {
      node[method] = () => node;
    }
    node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve([]).then(resolve, reject);
    return node;
  });
});

describe('ContractSourceService — a failed cache write is not a failed lookup', () => {
  it('serves the Sourcify source when the proxy-info write fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) =>
        String(url).includes('sourcify.dev')
          ?
          String(url).toLowerCase().includes(IMPL.toLowerCase())
            ? sourcifyHit()
            : sourcifyHit({
                isProxy: true,
                proxyType: 'EIP1967Proxy',
                implementations: [{ address: IMPL }],
              })
          : blockscanMiss(),
      ),
    );
    mockDb.update.mockImplementation(() => {
      throw writeFailure();
    });

    const result = await service.getContractSource(CHAIN_ID, CONTRACT);

    expect(result?.verificationStatus).toBe('verified');
  });

  it('serves the Sourcify source when the write dies on a TIMESTAMP_MS conversion', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sourcifyHit()));
    mockDb.update.mockImplementation(() => {
      throw timestampConversionFailure();
    });

    await expect(service.getContractSource(CHAIN_ID, CONTRACT)).resolves.toMatchObject({
      verificationStatus: 'verified',
    });
  });

  it('still reports a failed READ, which no cache write can fix', async () => {
    mockDb.select.mockImplementation(() => {
      throw new Error('Failed query: Catalog Error: Table with address does not exist');
    });

    await expect(service.getContractSource(CHAIN_ID, CONTRACT)).rejects.toThrow();
  });
});
