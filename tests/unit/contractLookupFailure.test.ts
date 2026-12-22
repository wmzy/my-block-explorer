import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetClient = vi.hoisted(() => vi.fn());
vi.mock('@/services/RpcManager', () => ({ rpcManager: { getClient: mockGetClient } }));

const mockDb = vi.hoisted(() => ({
  query: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  delete: vi.fn(),
  update: vi.fn(),
}));
vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  return { ...actual, db: mockDb };
});

import { ContractSourceService } from '@/services/ContractSourceService';
import type { Address } from 'viem';

const CHAIN_ID = 1;
const CONTRACT = '0xabc0000000000000000000000000000000000001' as Address;

const service = new ContractSourceService();

const dbFailure = () => new Error('Failed query: Catalog Error: Table with address does not exist');

const unverifiedRow = (): Record<string, unknown> => ({
  chainId: CHAIN_ID,
  address: CONTRACT,
  sourceCode: '',
  sourceFiles: null,
  abi: '[]',
  contractName: null,
  compilerVersion: null,
  optimizationUsed: null,
  isVerified: false,
  isProxy: false,
  proxyType: null,
  implementationAddress: null,
  verificationSource: 'unknown',
  lastChecked: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
  compilerSettings: null,
});

const selectRows = (rows: unknown[] | (() => never)) => {
  mockDb.select.mockImplementation(() => {
    if (typeof rows === 'function') rows();
    const node: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit', 'groupBy']) node[method] = () => node;
    node.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(typeof rows === 'function' ? [] : rows).then(resolve, reject);
    return node;
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  mockGetClient.mockResolvedValue({ getCode: vi.fn(async () => '0x60'), getStorageAt: vi.fn() });
  mockDb.insert.mockReturnValue({ values: () => ({ onConflictDoUpdate: () => undefined }) });
  mockDb.delete.mockReturnValue({ where: () => Promise.resolve() });
});

describe('getContractSource — a failed lookup is not an EOA verdict', () => {
  it('still answers null (and only null) for an address without deployed code', async () => {
    selectRows([]);
    mockGetClient.mockResolvedValue({ getCode: vi.fn(async () => '0x'), getStorageAt: vi.fn() });

    await expect(service.getContractSource(CHAIN_ID, CONTRACT)).resolves.toBeNull();
  });

  it('reports a failed source read instead of answering "not a contract"', async () => {
    selectRows(() => {
      throw dbFailure();
    });

    await expect(service.getContractSource(CHAIN_ID, CONTRACT)).rejects.toThrow();
  });

  it('serves the fetched answer when only the cache write fails', async () => {
    selectRows([]);
    mockDb.insert.mockImplementation(() => {
      throw dbFailure();
    });

    const result = await service.getContractSource(CHAIN_ID, CONTRACT);

    expect(result).not.toBeNull();
    expect(result?.verificationStatus).toBe('unverified');
  });
});

describe('getContractFunctions — an unreadable ABI is not an empty contract', () => {
  it('parses the function list of a real contract', async () => {
    selectRows([
      unverifiedRow(),
    ]);

    const result = await service.getContractFunctions(CHAIN_ID, CONTRACT);

    expect(result.functions).toEqual([]);
  });

  it('reports a failed source read instead of answering "no functions"', async () => {
    selectRows(() => {
      throw dbFailure();
    });

    await expect(service.getContractFunctions(CHAIN_ID, CONTRACT)).rejects.toThrow();
  });

  it('reports unparseable stored ABI JSON instead of answering "no functions"', async () => {
    const broken = {
      ...unverifiedRow(),
      verificationStatus: 'verified',
      sourceCode: 'contract X {}',
      abi: '{not json',
    };
    const sourceSpy = vi.spyOn(service, 'getContractSource').mockResolvedValue(broken as never);

    await expect(service.getContractFunctions(CHAIN_ID, CONTRACT)).rejects.toThrow();

    sourceSpy.mockRestore();
  });
});

describe('getContractStats — an unreadable directory is not an empty chain', () => {
  it('reports a failed count instead of answering zero contracts', async () => {
    selectRows(() => {
      throw dbFailure();
    });

    await expect(service.getContractStats(CHAIN_ID)).rejects.toThrow();
  });

  it('still counts a readable directory', async () => {
    selectRows([
      { isVerified: true, count: '2' },
      { isVerified: false, count: '5' },
    ]);

    await expect(service.getContractStats(CHAIN_ID)).resolves.toEqual({
      total: 7,
      verified: 2,
      unverified: 5,
      partial: 0,
    });
  });
});
