/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockGetClient = vi.hoisted(() => vi.fn());

vi.mock('@/services/RpcManager', () => ({
  rpcManager: {
    getClient: mockGetClient,
  },
}));

const mockDb = vi.hoisted(() => ({
  query: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('@/database/init', async importOriginal => {
  const actual = await importOriginal<typeof import('@/database/init')>();
  return {
    ...actual,
    db: mockDb,
  };
});

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('@/server/logger', async importOriginal => {
  const actual = await importOriginal<typeof import('@/server/logger')>();
  return {
    ...actual,
    createLogger: () => mockLogger,
  };
});

import { ContractSourceService } from '@/services/ContractSourceService';
import {
  PROXY_CACHE_TTL_HOURS,
  UNVERIFIED_CACHE_TTL_HOURS,
  VERIFIED_CACHE_TTL_HOURS,
  CREATION_FAILURE_CACHE_TTL_HOURS,
  MAX_PROXY_RESOLUTION_DEPTH,
  type ContractSource,
  type ContractCreationInfo,
} from '@/services/ContractSourceService';
import { checksumAddress } from '@/util/address';
import type { DetectedProxySignal } from '@/util/proxyDetection';
import type { Address } from 'viem';

describe('ContractSourceService - Proxy Detection', () => {
  const EIP1967_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
  const EIP1822_SLOT = '0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7';
  const ZERO_SLOT = '0x0000000000000000000000000000000000000000000000000000000000000000';
  const SAFE_BYTECODE =
    '0x608060405273ffffffffffffffffffffffffffffffffffffffff60005416a619486e5c60da1b';
  const PLAIN_BYTECODE = '0x608060405234801561001057600080fd5b50';
  const slotValue = (address: string) => `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;

  let contractSourceService: ContractSourceService;
  let mockClient: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockClient = {
      getStorageAt: vi.fn(),
      getBytecode: vi.fn(),
      getCode: vi.fn(),
      readContract: vi.fn(),
    };

    mockGetClient.mockResolvedValue(mockClient);

    contractSourceService = new ContractSourceService();
  });

  describe('detectProxy', () => {
    it('should detect EIP-1967 transparent proxy correctly', async () => {
      const proxyAddress = '0x83358A7241A8EEBaF488F7560f2c2eb5EE05f4ca';
      const implementationAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const chainId = 5000;

      const implementationSlotData =
        '0x000000000000000000000000ef6958d7067013251100ce96a1181f7398ad52b5';
      const emptySlotData = '0x0000000000000000000000000000000000000000000000000000000000000000';

      mockClient.getStorageAt
        .mockResolvedValueOnce(implementationSlotData)
        .mockResolvedValueOnce(emptySlotData);

      mockClient.getBytecode.mockResolvedValue('0x608060405234801561001057600080fd5b50...');
      mockClient.getCode.mockResolvedValue('0x608060405234801561001057600080fd5b50...');

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'transparent',
        implementationAddress: checksumAddress(implementationAddress),
      });

      expect(mockClient.getStorageAt).toHaveBeenCalledWith({
        address: proxyAddress,
        slot: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
      });

      expect(mockClient.getCode).toHaveBeenCalledWith({
        address: checksumAddress(implementationAddress),
      });
    });

    it('should return false for non-proxy contracts', async () => {
      const contractAddress = '0x1234567890123456789012345678901234567890';
      const chainId = 1;

      mockClient.getStorageAt
        .mockResolvedValueOnce('0x0000000000000000000000000000000000000000000000000000000000000000')
        .mockResolvedValueOnce(
          '0x0000000000000000000000000000000000000000000000000000000000000000',
        );

      const result = await (contractSourceService as any).detectProxy(chainId, contractAddress);

      expect(result).toEqual({
        isProxy: false,
      });
    });

    it('should detect beacon proxy correctly', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const beaconAddress = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';
      const beaconImplAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const chainId = 1;

      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);
      mockClient.getCode.mockResolvedValue(PLAIN_BYTECODE);

      mockClient.getStorageAt
        .mockResolvedValueOnce('0x0000000000000000000000000000000000000000000000000000000000000000')
        .mockResolvedValueOnce(
          '0x000000000000000000000000abcdefabcdefabcdefabcdefabcdefabcdefabcd',
        );

      mockClient.readContract.mockResolvedValue(beaconImplAddress);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'beacon',
        implementationAddress: checksumAddress(beaconImplAddress),
      });

      expect(mockClient.readContract).toHaveBeenCalledWith(
        expect.objectContaining({
          address: checksumAddress(beaconAddress),
          functionName: 'implementation',
        }),
      );
    });

    it('should fall back to the beacon address when implementation() fails', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const beaconAddress = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';
      const chainId = 1;

      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);
      mockClient.getCode.mockResolvedValue(PLAIN_BYTECODE);

      mockClient.getStorageAt
        .mockResolvedValueOnce('0x0000000000000000000000000000000000000000000000000000000000000000')
        .mockResolvedValueOnce(
          '0x000000000000000000000000abcdefabcdefabcdefabcdefabcdefabcdefabcd',
        );

      mockClient.readContract.mockRejectedValue(new Error('execution reverted'));

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'beacon',
        implementationAddress: checksumAddress(beaconAddress),
      });
    });

    it('should handle invalid implementation address', async () => {
      const proxyAddress = '0x83358A7241A8EEBaF488F7560f2c2eb5EE05f4ca';
      const chainId = 5000;

      const implementationSlotData =
        '0x000000000000000000000000ef6958d7067013251100ce96a1181f7398ad52b5';
      const emptySlotData = '0x0000000000000000000000000000000000000000000000000000000000000000';

      mockClient.getStorageAt
        .mockResolvedValueOnce(implementationSlotData)
        .mockResolvedValueOnce(emptySlotData);
      mockClient.getBytecode.mockResolvedValue('0x');
      mockClient.getCode.mockResolvedValue('0x');

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: false,
      });
    });

    it('should handle RPC errors gracefully', async () => {
      const proxyAddress = '0x83358A7241A8EEBaF488F7560f2c2eb5EE05f4ca';
      const chainId = 5000;

      mockClient.getStorageAt.mockRejectedValue(new Error('RPC Error'));

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: false,
      });
    });

    it('should detect slotless proxies via implementation() ABI fallback', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const implementationAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const chainId = 1;

      mockClient.getStorageAt.mockResolvedValue(
        '0x0000000000000000000000000000000000000000000000000000000000000000',
      );
      mockClient.getCode.mockResolvedValue(
        '0x608060405234801561001057600080fd5b50635c60da1b60005260206000f3',
      );

      mockClient.readContract.mockResolvedValue(implementationAddress);

      const isContractSpy = vi
        .spyOn(contractSourceService as any, 'isContractAddress')
        .mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'unknown',
        implementationAddress: checksumAddress(implementationAddress),
      });
      expect(isContractSpy).toHaveBeenCalledWith(chainId, checksumAddress(implementationAddress));
    });

    it('should detect Gnosis Safe proxies via masterCopy() ABI fallback', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const masterCopyAddress = '0xd9db270c1b5e3bd161e8c8503c55ceabee709552';
      const chainId = 1;

      mockClient.getStorageAt.mockResolvedValue(
        '0x0000000000000000000000000000000000000000000000000000000000000000',
      );
      mockClient.getCode.mockResolvedValue(SAFE_BYTECODE);

      mockClient.readContract
        .mockRejectedValueOnce(new Error('execution reverted'))
        .mockResolvedValueOnce(masterCopyAddress);

      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'gnosis-safe',
        implementationAddress: checksumAddress(masterCopyAddress),
      });
      expect(mockClient.readContract).toHaveBeenCalledWith(
        expect.objectContaining({ address: proxyAddress, functionName: 'masterCopy' }),
      );
    });

    it('should return false when ABI fallback yields no valid address', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const chainId = 1;

      mockClient.getStorageAt.mockResolvedValue(
        '0x0000000000000000000000000000000000000000000000000000000000000000',
      );
      mockClient.getCode.mockResolvedValue(SAFE_BYTECODE);

      mockClient.readContract.mockResolvedValueOnce('0xdeadbeef').mockResolvedValueOnce(undefined);

      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: false,
      });
    });

    it('maps the EIP-1822 PROXIABLE slot to uups', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const implementationAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const chainId = 1;

      mockClient.getCode.mockResolvedValue(PLAIN_BYTECODE);
      mockClient.getStorageAt.mockImplementation(async ({ slot }: { slot: string }) =>
        slot === EIP1822_SLOT ? slotValue(implementationAddress) : ZERO_SLOT,
      );
      mockClient.readContract.mockResolvedValue(undefined);
      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'uups',
        implementationAddress: checksumAddress(implementationAddress),
      });
    });

    it('detects clones-with-immutable-args bytecode as eip1167', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const implementationAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const chainId = 1;
      const cwiaBytecode =
        `0x363d3d373d3d3d363d73${implementationAddress.slice(2)}` +
        '5af43d82803e903d91602b57fd5bf3aabb';

      mockClient.getCode.mockResolvedValue(cwiaBytecode);
      mockClient.getStorageAt.mockResolvedValue(ZERO_SLOT);
      mockClient.readContract.mockResolvedValue(undefined);
      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'eip1167',
        implementationAddress: checksumAddress(implementationAddress),
      });
    });

    it('detects an EIP-7702 delegation designator as eip7702', async () => {
      const delegatedEoa = '0x1234567890123456789012345678901234567890';
      const delegateAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const chainId = 1;

      mockClient.getCode.mockResolvedValue(`0xef0100${delegateAddress.slice(2).toLowerCase()}`);
      mockClient.getStorageAt.mockResolvedValue(ZERO_SLOT);
      mockClient.readContract.mockResolvedValue(undefined);

      const result = await (contractSourceService as any).detectProxy(chainId, delegatedEoa);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'eip7702',
        implementationAddress: checksumAddress(delegateAddress),
      });
    });

    it('collects diamond facets via facetAddresses()', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const chainId = 1;
      const F0 = '0xfac0000000000000000000000000000000000000';
      const F1 = '0xfac1111111111111111111111111111111111111';

      mockClient.getCode.mockResolvedValue(
        '0x608060405234801561001057600080fd5b506352ef6b2c60005260206000f3',
      );
      mockClient.getStorageAt.mockResolvedValue(ZERO_SLOT);
      mockClient.readContract.mockImplementation(
        async ({ functionName }: { functionName: string }) =>
          functionName === 'facetAddresses' ? [F0, F1] : undefined,
      );
      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'diamond',
        implementationAddress: checksumAddress(F0),
        implementationAddresses: [checksumAddress(F0), checksumAddress(F1)],
      });
    });

    it('reports conflicting implementation signals when storage slots disagree', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const chainId = 1;
      const impl1967 = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const impl1822 = '0xd9db270c1b5e3bd161e8c8503c55ceabee709552';

      mockClient.getCode.mockResolvedValue(PLAIN_BYTECODE);
      mockClient.getStorageAt.mockImplementation(async ({ slot }: { slot: string }) => {
        if (slot === EIP1967_SLOT) return slotValue(impl1967);
        if (slot === EIP1822_SLOT) return slotValue(impl1822);
        return ZERO_SLOT;
      });
      mockClient.readContract.mockResolvedValue(undefined);
      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'transparent',
        implementationAddress: checksumAddress(impl1967),
        conflictingImplementations: [
          {
            kind: 'eip1967',
            via: 'storage-slot',
            implementation: checksumAddress(impl1967),
            slot: EIP1967_SLOT,
          },
          {
            kind: 'eip1822',
            via: 'storage-slot',
            implementation: checksumAddress(impl1822),
            slot: EIP1822_SLOT,
          },
        ],
      });
    });

    it('treats agreeing implementations as one proxy with no conflicts', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const chainId = 1;
      const implementationAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';

      mockClient.getCode.mockResolvedValue(PLAIN_BYTECODE);
      mockClient.getStorageAt.mockImplementation(async ({ slot }: { slot: string }) =>
        slot === EIP1967_SLOT || slot === EIP1822_SLOT
          ? slotValue(implementationAddress)
          : ZERO_SLOT,
      );
      mockClient.readContract.mockResolvedValue(undefined);
      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'transparent',
        implementationAddress: checksumAddress(implementationAddress),
      });
    });

    it('falls back to slot 0 when a Safe-shaped proxy masterCopy() getter fails', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const chainId = 1;
      const singleton = '0xd9db270c1b5e3bd161e8c8503c55ceabee709552';

      mockClient.getCode.mockResolvedValue(SAFE_BYTECODE);
      mockClient.getStorageAt.mockImplementation(async ({ slot }: { slot: string }) =>
        slot === ZERO_SLOT ? slotValue(singleton) : ZERO_SLOT,
      );
      mockClient.readContract.mockRejectedValue(new Error('execution reverted'));
      vi.spyOn(contractSourceService as any, 'isContractAddress').mockResolvedValue(true);

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: true,
        proxyType: 'gnosis-safe',
        implementationAddress: checksumAddress(singleton),
      });
    });

    it('filters an implementation candidate that fails the contract check', async () => {
      const proxyAddress = '0x1234567890123456789012345678901234567890';
      const chainId = 1;
      const candidate = '0xef6958d7067013251100ce96a1181f7398ad52b5';

      mockClient.getCode.mockResolvedValue(PLAIN_BYTECODE);
      mockClient.getStorageAt.mockImplementation(async ({ slot }: { slot: string }) =>
        slot === EIP1967_SLOT ? slotValue(candidate) : ZERO_SLOT,
      );
      mockClient.readContract.mockResolvedValue(undefined);
      vi.spyOn(contractSourceService as any, 'isContractAddress').mockImplementation(
        (async (_chainId: number, address: string) =>
          address.toLowerCase() !== candidate.toLowerCase()) as any,
      );

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result).toEqual({
        isProxy: false,
      });
    });
  });

  describe('Real-world test case', () => {
    it('should correctly identify Mantle proxy contract', async () => {
      const proxyAddress = '0x83358A7241A8EEBaF488F7560f2c2eb5EE05f4ca';
      const implementationAddress = '0xef6958d7067013251100ce96a1181f7398ad52b5';
      const chainId = 5000;

      const implementationSlotData =
        '0x000000000000000000000000ef6958d7067013251100ce96a1181f7398ad52b5';
      const emptySlotData = '0x0000000000000000000000000000000000000000000000000000000000000000';

      mockClient.getStorageAt
        .mockResolvedValueOnce(implementationSlotData)
        .mockResolvedValueOnce(emptySlotData);
      mockClient.getBytecode.mockResolvedValue('0x608060405234801561001057600080fd5b50...');
      mockClient.getCode.mockResolvedValue('0x608060405234801561001057600080fd5b50...');

      const result = await (contractSourceService as any).detectProxy(chainId, proxyAddress);

      expect(result.isProxy).toBe(true);
      expect(result.proxyType).toBe('transparent');
      expect(result.implementationAddress).toBe(checksumAddress(implementationAddress));
    });
  });

  describe('fetchFromSourcify proxy facets', () => {
    const chainId = 1;
    const diamondAddress = '0xabc1111111111111111111111111111111111111';
    const F0 = '0xfac0000000000000000000000000000000000000';
    const F1 = '0xfac1111111111111111111111111111111111111';
    const F2 = '0xfac2222222222222222222222222222222222222';

    const jsonResponse = (payload: unknown) => ({
      ok: true,
      status: 200,
      json: async () => payload,
    });

    const verifiedFacetPayload = {
      match: 'match',
      abi: [],
      compilation: { name: 'DiamondLoupeFacet', compilerVersion: 'v0.8.20' },
      sources: {},
    };

    const stubSourcifyFetch = (diamondPayload: unknown) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: unknown) =>
          String(url).includes(diamondAddress)
            ? jsonResponse(diamondPayload)
            : jsonResponse(verifiedFacetPayload),
        ),
      );

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('keeps every facet of a diamond proxy, facet[0] as implementationAddress', async () => {
      mockClient.getStorageAt.mockResolvedValue(
        '0x0000000000000000000000000000000000000000000000000000000000000000',
      );
      mockClient.getCode.mockResolvedValue('0x608060405234801561001057600080fd5b50');
      mockClient.readContract.mockRejectedValue(new Error('execution reverted'));

      stubSourcifyFetch({
        match: 'match',
        abi: [],
        compilation: { name: 'Diamond', compilerVersion: 'v0.8.0' },
        sources: {},
        proxyResolution: {
          isProxy: true,
          proxyType: 'DiamondProxy',
          implementations: [{ address: F0 }, { address: F1 }, { address: F2 }],
        },
      });

      const result = await (contractSourceService as any).fetchFromSourcify(
        chainId,
        diamondAddress,
      );

      expect(result.isProxy).toBe(true);
      expect(result.proxyType).toBe('diamond');
      expect(result.implementationAddress).toBe(F0);
      expect(result.implementationAddresses).toEqual([F0, F1, F2]);
    });

    it('stores Sourcify runtime/creation source maps with their normalized source ids', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          jsonResponse({
            match: 'match',
            abi: [],
            compilation: { name: 'Counter', compilerVersion: '0.8.24' },
            sources: { 'src/Counter.sol': { content: 'contract Counter {}' } },
            sourceIds: { 'src/Counter.sol': { id: 0 } },
            runtimeBytecode: { sourceMap: '0:15:0:-:0' },
            creationBytecode: { sourceMap: '0:30:0:-:0' },
          }),
        ),
      );

      const result = await (contractSourceService as any).fetchFromSourcify(
        chainId,
        diamondAddress,
      );

      expect(result.sourceMap).toEqual({
        runtime: '0:15:0:-:0',
        creation: '0:30:0:-:0',
        sourceIds: { 'src/Counter.sol': 0 },
      });
    });

    it('omits the source map when Sourcify returns none or no source ids', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          jsonResponse({
            match: 'match',
            abi: [],
            compilation: { name: 'Counter', compilerVersion: '0.8.24' },
            sources: { 'src/Counter.sol': { content: 'contract Counter {}' } },
            runtimeBytecode: {},
          }),
        ),
      );

      const result = await (contractSourceService as any).fetchFromSourcify(
        chainId,
        diamondAddress,
      );

      expect(result.sourceMap).toBeUndefined();
    });

    it('exposes a single implementation as a one-entry facet list', async () => {
      mockClient.getStorageAt.mockResolvedValue(
        '0x0000000000000000000000000000000000000000000000000000000000000000',
      );
      mockClient.getCode.mockResolvedValue('0x608060405234801561001057600080fd5b50');
      mockClient.readContract.mockRejectedValue(new Error('execution reverted'));

      stubSourcifyFetch({
        match: 'match',
        abi: [],
        compilation: { name: 'Proxy', compilerVersion: 'v0.8.0' },
        sources: {},
        proxyResolution: {
          isProxy: true,
          proxyType: 'EIP1967Proxy',
          implementations: [{ address: F0 }],
        },
      });

      const result = await (contractSourceService as any).fetchFromSourcify(
        chainId,
        diamondAddress,
      );

      expect(result.implementationAddress).toBe(F0);
      expect(result.implementationAddresses).toEqual([F0]);
    });
  });
});

describe('ContractSourceService - cache TTL policy', () => {
  const MS_PER_HOUR = 1000 * 60 * 60;
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * MS_PER_HOUR);

  const makeSource = (overrides: Partial<ContractSource> = {}): ContractSource => ({
    chainId: 1,
    address: '0x1234567890123456789012345678901234567890',
    sourceCode: '// source',
    abi: '[]',
    verificationStatus: 'verified',
    verificationSource: 'sourcify',
    lastChecked: new Date(),
    ...overrides,
  });

  type ServiceInternals = {
    isCacheValid: (source: ContractSource) => boolean;
    getCachedCreationInfo: (
      chainId: number,
      address: Address,
    ) => Promise<ContractCreationInfo | null>;
    isContractAddress: (chainId: number, address: Address) => Promise<boolean>;
  };
  const internals = (service: ContractSourceService) => service as unknown as ServiceInternals;

  describe('isCacheValid tiers', () => {
    let service: ContractSourceService;

    beforeEach(() => {
      service = new ContractSourceService();
    });

    it('keeps a verified non-proxy source valid for 30 days', () => {
      const { isCacheValid } = internals(service);

      expect(
        isCacheValid(makeSource({ lastChecked: hoursAgo(VERIFIED_CACHE_TTL_HOURS - 1) })),
      ).toBe(true);
      expect(
        isCacheValid(makeSource({ lastChecked: hoursAgo(VERIFIED_CACHE_TTL_HOURS + 1) })),
      ).toBe(false);
    });

    it('expires a proxy source after 24 hours even when verified', () => {
      const { isCacheValid } = internals(service);

      const proxySource = makeSource({
        isProxy: true,
        proxyType: 'transparent',
        lastChecked: hoursAgo(PROXY_CACHE_TTL_HOURS - 1),
      });
      expect(isCacheValid(proxySource)).toBe(true);

      expect(
        isCacheValid(
          makeSource({
            isProxy: true,
            proxyType: 'transparent',
            lastChecked: hoursAgo(PROXY_CACHE_TTL_HOURS + 1),
          }),
        ),
      ).toBe(false);
    });

    it('expires an unverified source after 1 hour', () => {
      const { isCacheValid } = internals(service);

      expect(
        isCacheValid(
          makeSource({
            verificationStatus: 'unverified',
            lastChecked: hoursAgo(UNVERIFIED_CACHE_TTL_HOURS - 1),
          }),
        ),
      ).toBe(true);
      expect(
        isCacheValid(
          makeSource({
            verificationStatus: 'unverified',
            lastChecked: hoursAgo(UNVERIFIED_CACHE_TTL_HOURS + 1),
          }),
        ),
      ).toBe(false);
    });

    it('keeps unverified proxies on the 1-hour unverified tier', () => {
      const { isCacheValid } = internals(service);

      expect(
        isCacheValid(
          makeSource({
            isProxy: true,
            verificationStatus: 'unverified',
            lastChecked: hoursAgo(2),
          }),
        ),
      ).toBe(false);

      expect(
        isCacheValid(
          makeSource({
            isProxy: true,
            verificationStatus: 'verified',
            lastChecked: hoursAgo(2),
          }),
        ),
      ).toBe(true);
    });
  });

  describe('contract creation failure cache expiry', () => {
    const address = '0x1234567890123456789012345678901234567890' as Address;

    const failureRow = (lastUpdated: Date) => ({
      chainId: 1,
      address,
      creationTxHash: null,
      creationBlockNumber: null,
      creatorAddress: null,
      factoryAddress: null,
      creationMethod: 'not_a_contract',
      lastUpdated,
    });

    let service: ContractSourceService;
    let selectQueue: Array<Array<unknown>>;

    beforeEach(() => {
      vi.clearAllMocks();
      service = new ContractSourceService();
      selectQueue = [];

      mockDb.select.mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: async () => (selectQueue.length > 0 ? selectQueue.shift() : []),
          }),
        }),
      }));
      mockDb.delete.mockImplementation(() => ({ where: async () => undefined }));
      mockDb.insert.mockImplementation(() => ({ values: async () => undefined }));
    });

    it('signals a fresh failure row as CACHED_FAILURE', async () => {
      selectQueue.push([failureRow(hoursAgo(CREATION_FAILURE_CACHE_TTL_HOURS - 1))]);

      await expect(internals(service).getCachedCreationInfo(1, address)).rejects.toThrow(
        'CACHED_FAILURE:not_a_contract',
      );
    });

    it('short-circuits the search for a fresh failure row', async () => {
      selectQueue.push([failureRow(hoursAgo(CREATION_FAILURE_CACHE_TTL_HOURS - 1))]);
      const isContractSpy = vi
        .spyOn(internals(service), 'isContractAddress')
        .mockResolvedValue(false);

      const result = await service.getContractCreationInfo(1, address);

      expect(result).toBeNull();
      expect(isContractSpy).not.toHaveBeenCalled();
    });

    it('deletes an expired failure row and reruns the search', async () => {
      selectQueue.push([failureRow(hoursAgo(CREATION_FAILURE_CACHE_TTL_HOURS + 1))], []);
      const isContractSpy = vi
        .spyOn(internals(service), 'isContractAddress')
        .mockResolvedValue(false);

      const result = await service.getContractCreationInfo(1, address);

      expect(result).toBeNull();
      expect(mockDb.delete).toHaveBeenCalledTimes(1);
      expect(isContractSpy).toHaveBeenCalledTimes(1);
      expect(mockDb.insert).toHaveBeenCalledTimes(1);
    });
  });
});

describe('ContractSourceService - not-a-contract gate & facet persistence', () => {
  const chainId = 1;
  const eoaAddress = '0x00000000000000000000000000000000000dead' as Address;
  const D0 = '0xfac0000000000000000000000000000000000000' as Address;
  const D1 = '0xfac1111111111111111111111111111111111111' as Address;
  const D2 = '0xfac2222222222222222222222222222222222222' as Address;
  const diamondAddress = '0xabc1111111111111111111111111111111111111' as Address;

  let service: ContractSourceService;
  let mockClient: { getCode: ReturnType<typeof vi.fn> };
  let selectQueue: Array<Array<unknown>>;
  let insertValues: Array<Record<string, unknown>>;

  const notFoundFetch = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404 })),
    );

  beforeEach(() => {
    vi.clearAllMocks();

    mockClient = { getCode: vi.fn() };
    mockGetClient.mockResolvedValue(mockClient);

    selectQueue = [];
    insertValues = [];

    mockDb.select.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => (selectQueue.length > 0 ? selectQueue.shift() : []),
        }),
      }),
    }));
    mockDb.insert.mockImplementation(() => ({
      values: (v: Record<string, unknown>) => {
        insertValues.push(v);
        return { onConflictDoUpdate: async () => undefined };
      },
    }));
    mockDb.delete.mockImplementation(() => ({ where: async () => undefined }));
    (mockDb as Record<string, unknown>).update = vi.fn(() => ({
      set: () => ({ where: async () => undefined }),
    }));

    service = new ContractSourceService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('getContractSource not-a-contract gate (P1-2)', () => {
    it('returns null without caching when the address has no deployed code', async () => {
      selectQueue.push([]);
      notFoundFetch();
      mockClient.getCode.mockResolvedValue('0x');

      const result = await service.getContractSource(chainId, eoaAddress);

      expect(result).toBeNull();
      expect(mockClient.getCode).toHaveBeenCalledWith({ address: eoaAddress });
      expect(mockDb.insert).not.toHaveBeenCalled();
      expect(mockDb.delete).toHaveBeenCalledTimes(1);
    });

    it('self-heals a stale unverified row written before the fix', async () => {
      selectQueue.push([
        {
          chainId,
          address: eoaAddress,
          sourceCode: '',
          sourceFiles: null,
          abi: '[]',
          contractName: null,
          compilerVersion: null,
          optimizationUsed: null,
          runs: null,
          constructorArguments: null,
          evmVersion: null,
          proxy: null,
          implementation: null,
          implementationAddresses: null,
          isVerified: false,
          verificationSource: 'unknown',
          verificationDate: null,
          lastUpdated: new Date(),
        },
      ]);
      notFoundFetch();
      mockClient.getCode.mockResolvedValue('0x');

      const result = await service.getContractSource(chainId, eoaAddress);

      expect(result).toBeNull();
      expect(mockDb.delete).toHaveBeenCalledTimes(1);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it('keeps the unverified fallback when the code check itself fails', async () => {
      selectQueue.push([]);
      notFoundFetch();
      mockClient.getCode.mockRejectedValue(new Error('node unreachable'));

      const result = await service.getContractSource(chainId, eoaAddress);

      expect(result).not.toBeNull();
      expect(result?.verificationStatus).toBe('unverified');
      expect(mockDb.delete).not.toHaveBeenCalled();
      expect(insertValues).toHaveLength(1);
      expect(insertValues[0]?.isVerified).toBe(false);
    });
  });

  describe('diamond facet persistence (B4)', () => {
    const diamondRow = {
      chainId,
      address: diamondAddress,
      sourceCode: '// diamond proxy',
      sourceFiles: null,
      abi: '[]',
      contractName: 'Diamond',
      compilerVersion: 'v0.8.0',
      optimizationUsed: null,
      runs: null,
      constructorArguments: null,
      evmVersion: null,
      proxy: 'diamond',
      implementation: D0,
      implementationAddresses: JSON.stringify([D0, D1, D2]),
      isVerified: true,
      verificationSource: 'sourcify',
      verificationDate: new Date(),
      lastUpdated: new Date(),
    };

    it('serves the full facet list from a cache hit', async () => {
      selectQueue.push([diamondRow], []);
      notFoundFetch();
      mockClient.getCode.mockResolvedValue('0x');

      const result = await service.getContractSource(chainId, diamondAddress);

      expect(result?.isProxy).toBe(true);
      expect(result?.proxyType).toBe('diamond');
      expect(result?.implementationAddresses).toEqual([D0, D1, D2]);
    });

    it('persists the facet list into the cache row', async () => {
      await (
        service as unknown as {
          saveToDatabase: (s: ContractSource) => Promise<void>;
        }
      ).saveToDatabase({
        chainId,
        address: diamondAddress,
        sourceCode: '// diamond proxy',
        abi: '[]',
        verificationStatus: 'verified',
        verificationSource: 'sourcify',
        lastChecked: new Date(),
        isProxy: true,
        proxyType: 'diamond',
        implementationAddress: D0,
        implementationAddresses: [D0, D1, D2],
      });

      expect(insertValues).toHaveLength(1);
      expect(insertValues[0]?.implementationAddresses).toBe(JSON.stringify([D0, D1, D2]));
      expect(insertValues[0]?.proxy).toBe('diamond');
    });

    it('reads pre-column rows (NULL facets) back as undefined, not an error', async () => {
      const legacyRow = { ...diamondRow, implementationAddresses: null };
      selectQueue.push([legacyRow], []);
      notFoundFetch();
      mockClient.getCode.mockResolvedValue('0x');

      const result = await service.getContractSource(chainId, diamondAddress);

      expect(result?.implementationAddresses).toBeUndefined();
    });

    it('ignores malformed facet JSON instead of failing the cache hit', async () => {
      const brokenRow = { ...diamondRow, implementationAddresses: '{not json' };
      selectQueue.push([brokenRow], []);
      notFoundFetch();
      mockClient.getCode.mockResolvedValue('0x');

      const result = await service.getContractSource(chainId, diamondAddress);

      expect(result).not.toBeNull();
      expect(result?.implementationAddresses).toBeUndefined();
    });
  });
});

describe('ContractSourceService - proxy conflicts & EIP-7702 delegation', () => {
  const chainId = 1;
  const contractAddress = '0xabc2222222222222222222222222222222222222' as Address;
  const delegatedEoa = '0xabc3333333333333333333333333333333333333' as Address;
  const implA = '0x1111111111111111111111111111111111111111' as Address;
  const implB = '0x2222222222222222222222222222222222222222' as Address;
  const delegateAddress = '0x3333333333333333333333333333333333333333' as Address;
  const EIP1967_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
  const EIP1822_SLOT = '0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7';
  const ZERO_SLOT = `0x${'0'.repeat(64)}`;
  const slotValue = (address: Address) => `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;
  const conflicts: DetectedProxySignal[] = [
    { kind: 'eip1967', via: 'storage-slot', implementation: implA, slot: EIP1967_SLOT },
    { kind: 'eip1822', via: 'storage-slot', implementation: implB, slot: EIP1822_SLOT },
  ];

  let service: ContractSourceService;
  let mockClient: {
    getCode: ReturnType<typeof vi.fn>;
    getStorageAt: ReturnType<typeof vi.fn>;
    readContract: ReturnType<typeof vi.fn>;
  };
  let selectQueue: Array<Array<unknown>>;
  let insertValues: Array<Record<string, unknown>>;
  let updateSets: Array<Record<string, unknown>>;

  const jsonResponse = (payload: unknown) => ({
    ok: true,
    status: 200,
    json: async () => payload,
  });

  beforeEach(() => {
    vi.clearAllMocks();

    mockClient = {
      getCode: vi.fn(),
      getStorageAt: vi.fn(),
      readContract: vi.fn(),
    };
    mockGetClient.mockResolvedValue(mockClient);

    selectQueue = [];
    insertValues = [];
    updateSets = [];

    mockDb.select.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => (selectQueue.length > 0 ? selectQueue.shift() : []),
        }),
      }),
    }));
    mockDb.insert.mockImplementation(() => ({
      values: (v: Record<string, unknown>) => {
        insertValues.push(v);
        return { onConflictDoUpdate: async () => undefined };
      },
    }));
    mockDb.delete.mockImplementation(() => ({ where: async () => undefined }));
    (mockDb as Record<string, unknown>).update = vi.fn(() => ({
      set: (v: Record<string, unknown>) => {
        updateSets.push(v);
        return { where: async () => undefined };
      },
    }));

    service = new ContractSourceService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists detected conflicts through saveProxyInfo and returns them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        const s = String(url);
        if (s.includes('sourcify.dev') && s.toLowerCase().includes(contractAddress.toLowerCase())) {
          return jsonResponse({
            match: 'match',
            abi: [],
            compilation: { name: 'Proxied', compilerVersion: 'v0.8.20' },
            sources: { 'Proxied.sol': { content: 'contract Proxied {}' } },
          });
        }
        return { ok: false, status: 404 };
      }),
    );
    mockClient.getCode.mockResolvedValue('0x608060405234801561001057600080fd5b50');
    mockClient.getStorageAt.mockImplementation(async ({ slot }: { slot: string }) => {
      if (slot === EIP1967_SLOT) return slotValue(implA);
      if (slot === EIP1822_SLOT) return slotValue(implB);
      return ZERO_SLOT;
    });
    mockClient.readContract.mockResolvedValue(undefined);

    const result = await service.getContractSource(chainId, contractAddress);

    expect(result?.isProxy).toBe(true);
    expect(result?.proxyType).toBe('transparent');
    expect(result?.implementationAddress).toBe(checksumAddress(implA));
    expect(result?.conflictingImplementations).toEqual(conflicts);
    expect(updateSets[0]).toMatchObject({
      proxy: 'transparent',
      implementation: checksumAddress(implA),
      implementationAddresses: null,
      conflictingImplementations: JSON.stringify(conflicts),
    });
  });

  it('writes conflicts in saveToDatabase and reads them back via getStoredSource', async () => {
    await (service as any).saveToDatabase({
      chainId,
      address: contractAddress,
      sourceCode: '// proxy',
      abi: '[]',
      verificationStatus: 'verified',
      verificationSource: 'sourcify',
      lastChecked: new Date(),
      isProxy: true,
      proxyType: 'transparent',
      implementationAddress: implA,
      conflictingImplementations: conflicts,
    });
    expect(insertValues[0]?.conflictingImplementations).toBe(JSON.stringify(conflicts));

    selectQueue.push([{ ...insertValues[0] }]);
    const read = await service.getStoredSource(chainId, contractAddress);

    expect(read?.conflictingImplementations).toEqual(conflicts);
    expect(read?.implementationAddress).toBe(checksumAddress(implA));
    expect(read?.proxyType).toBe('transparent');
  });

  it('ignores malformed conflict entries instead of failing the read', async () => {
    selectQueue.push([
      {
        chainId,
        address: contractAddress,
        sourceCode: '// proxy',
        sourceFiles: null,
        abi: '[]',
        contractName: null,
        compilerVersion: null,
        optimizationUsed: null,
        runs: null,
        constructorArguments: null,
        evmVersion: null,
        proxy: 'transparent',
        implementation: implA,
        implementationAddresses: null,
        conflictingImplementations: JSON.stringify([
          { kind: 'not-a-kind', via: 'storage-slot', implementation: implA },
          { kind: 'eip1967', via: 'not-a-via', implementation: implA },
          { kind: 'eip1967', via: 'storage-slot', implementation: 'not-an-address' },
          {
            kind: 'eip1967',
            via: 'storage-slot',
            implementation: implB,
            slot: EIP1967_SLOT,
            inferred: true,
          },
        ]),
        isVerified: false,
        verificationSource: 'unknown',
        verificationDate: null,
        lastUpdated: new Date(),
      },
    ]);

    const read = await service.getStoredSource(chainId, contractAddress);

    expect(read?.conflictingImplementations).toEqual([
      {
        kind: 'eip1967',
        via: 'storage-slot',
        implementation: implB,
        slot: EIP1967_SLOT,
        inferred: true,
      },
    ]);
  });

  it('leaves facet and conflict columns untouched when saveProxyInfo gets no extras', async () => {
    await (service as any).saveProxyInfo(chainId, contractAddress, 'transparent', implA);

    expect(updateSets).toHaveLength(1);
    expect(updateSets[0]).not.toHaveProperty('implementationAddresses');
    expect(updateSets[0]).not.toHaveProperty('conflictingImplementations');
  });

  it('carries cached conflicts when reusing cached proxy info', async () => {
    selectQueue.push(
      [
        {
          chainId,
          address: contractAddress,
          sourceCode: '// verified proxy',
          sourceFiles: null,
          abi: '[]',
          contractName: 'Proxied',
          compilerVersion: 'v0.8.20',
          optimizationUsed: null,
          runs: null,
          constructorArguments: null,
          evmVersion: null,
          proxy: 'transparent',
          implementation: checksumAddress(implA),
          implementationAddresses: null,
          conflictingImplementations: JSON.stringify(conflicts),
          isVerified: true,
          verificationSource: 'sourcify',
          verificationDate: new Date(),
          lastUpdated: new Date(),
        },
      ],
      [],
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404 })),
    );
    mockClient.getCode.mockResolvedValue('0x');

    const result = await service.getContractSource(chainId, contractAddress);

    expect(result?.conflictingImplementations).toEqual(conflicts);
    expect(result?.implementationContract).toBeUndefined();
    expect(updateSets[0]?.conflictingImplementations).toBe(JSON.stringify(conflicts));
  });

  it('reads an EIP-7702 delegated EOA via its delegate implementation', async () => {
    const designator = `0xef0100${delegateAddress.slice(2).toLowerCase()}`;
    mockClient.getCode.mockImplementation(async ({ address }: { address: string }) =>
      address.toLowerCase() === delegatedEoa.toLowerCase()
        ? designator
        : '0x608060405234801561001057600080fd5b50',
    );
    mockClient.getStorageAt.mockResolvedValue(ZERO_SLOT);
    mockClient.readContract.mockRejectedValue(new Error('execution reverted'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        const s = String(url);
        if (s.includes('sourcify.dev') && s.toLowerCase().includes(delegateAddress.toLowerCase())) {
          return jsonResponse({
            match: 'match',
            abi: [{ type: 'function', name: 'ping', inputs: [], outputs: [] }],
            compilation: { name: 'Delegate', compilerVersion: 'v0.8.20' },
            sources: { 'Delegate.sol': { content: 'contract Delegate {}' } },
          });
        }
        return { ok: false, status: 404 };
      }),
    );

    const result = await service.getContractSource(chainId, delegatedEoa);

    expect(result).not.toBeNull();
    expect(result?.isProxy).toBe(true);
    expect(result?.proxyType).toBe('eip7702');
    expect(result?.implementationAddress).toBe(delegateAddress);
    expect(result?.verificationStatus).toBe('unverified');
    expect(result?.verificationSource).toBe('unknown');
    expect(result?.sourceCode).toBe('');
    expect(result?.abi).toBe('[]');
    expect(result?.implementationContract?.address).toBe(delegateAddress);
    expect(result?.implementationContract?.name).toBe('Delegate');
    expect(result?.implementationContract?.verificationStatus).toBe('verified');
    expect(result?.implementationContract?.implementationContract).toBeUndefined();
    expect(
      insertValues.some(
        row =>
          row.address === delegatedEoa &&
          row.proxy === 'eip7702' &&
          row.implementation === delegateAddress,
      ),
    ).toBe(true);
  });
});

describe('ContractSourceService - manual (local-trust) verification', () => {
  const chainId = 1;
  const contractAddress = '0x9991111111111111111111111111111111111111' as Address;
  const ABI = '[{"type":"function","name":"get","inputs":[],"outputs":[{"type":"uint256"}]}]';

  let service: ContractSourceService;
  let selectQueue: Array<Array<unknown>>;
  let insertValues: Array<Record<string, unknown>>;
  let updateSets: Array<Record<string, unknown>>;
  let fetchSpy: ReturnType<typeof vi.fn>;

  const notFoundFetch = () => {
    const stub = vi.fn(async () => ({ ok: false, status: 404 }));
    vi.stubGlobal('fetch', stub);
    return stub;
  };

  const manualRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    chainId,
    address: contractAddress,
    contractName: 'C',
    compilerVersion: null,
    optimizationUsed: null,
    runs: null,
    sourceCode: '',
    sourceFiles: null,
    abi: ABI,
    constructorArguments: null,
    evmVersion: null,
    proxy: null,
    implementation: null,
    implementationAddresses: null,
    isVerified: true,
    verificationSource: 'manual',
    verificationDate: new Date(),
    lastUpdated: new Date(),
    ...overrides,
  });

  const sourcifyHitFetch = () => {
    const stub = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        match: 'match',
        abi: [{ type: 'function', name: 'get', inputs: [], outputs: [] }],
        compilation: { name: 'Remote', compilerVersion: '0.8.20' },
        sources: { 'Remote.sol': { content: 'contract Remote {}' } },
      }),
    }));
    vi.stubGlobal('fetch', stub);
    return stub;
  };

  beforeEach(() => {
    vi.clearAllMocks();

    selectQueue = [];
    insertValues = [];
    updateSets = [];

    mockDb.select.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => (selectQueue.length > 0 ? selectQueue.shift() : []),
        }),
      }),
    }));
    mockDb.insert.mockImplementation(() => ({
      values: (v: Record<string, unknown>) => {
        insertValues.push(v);
        return { onConflictDoUpdate: async () => undefined };
      },
    }));
    mockDb.delete.mockImplementation(() => ({ where: async () => undefined }));
    (mockDb as Record<string, unknown>).update = vi.fn(() => ({
      set: (v: Record<string, unknown>) => {
        updateSets.push(v);
        return { where: async () => undefined };
      },
    }));

    fetchSpy = notFoundFetch();

    service = new ContractSourceService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('saveManualVerification', () => {
    it('upserts a verified manual row with the pasted payload and null proxy fields', async () => {
      const result = await service.saveManualVerification(chainId, contractAddress, {
        abi: ABI,
        sourceCode: 'contract C {}',
        name: 'C',
      });

      expect(result.verificationStatus).toBe('verified');
      expect(result.verificationSource).toBe('manual');
      expect(result.abi).toBe(ABI);
      expect(result.name).toBe('C');

      expect(insertValues).toHaveLength(1);
      const row = insertValues[0];
      expect(row.chainId).toBe(chainId);
      expect(row.address).toBe(contractAddress);
      expect(row.isVerified).toBe(true);
      expect(row.verificationSource).toBe('manual');
      expect(row.contractName).toBe('C');
      expect(row.sourceCode).toBe('contract C {}');
      expect(row.abi).toBe(ABI);
      expect(row.proxy).toBeNull();
      expect(row.implementation).toBeNull();
      expect(row.implementationAddresses).toBeNull();
      expect(row.lastUpdated).toBeInstanceOf(Date);
    });

    it('round-trips: a saved manual row reads back as the served source', async () => {
      await service.saveManualVerification(chainId, contractAddress, { abi: ABI, name: 'C' });
      const written = { ...insertValues[0] };
      selectQueue.push([written]);

      const read = await service.getContractSource(chainId, contractAddress);

      expect(read).not.toBeNull();
      expect(read?.verificationStatus).toBe('verified');
      expect(read?.verificationSource).toBe('manual');
      expect(read?.abi).toBe(ABI);
      expect(read?.name).toBe('C');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('serves an ABI-only mark (empty sourceCode) from the DB shortcut', async () => {
      selectQueue.push([manualRow({ sourceCode: null })]);

      const read = await service.getContractSource(chainId, contractAddress);

      expect(read?.verificationSource).toBe('manual');
      expect(read?.verificationStatus).toBe('verified');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(insertValues).toHaveLength(0);
    });
  });

  describe('source map persistence', () => {
    it('saves compiler source maps with local-compile verification and reads them back', async () => {
      const sourceMap = {
        runtime: '0:12:0:-:0',
        creation: '0:24:0:-:0',
        sourceIds: { 'C.sol': 0 },
      };
      await service.saveLocalCompileVerification(chainId, contractAddress, {
        name: 'C',
        abi: ABI,
        sourceFiles: [{ filename: 'C.sol', content: 'contract C {}' }],
        sourceCode: 'contract C {}',
        sourceMap,
        compilerVersion: '0.8.24+commit.e11b9ed9',
      });

      expect(insertValues).toHaveLength(1);
      expect(insertValues[0]?.sourceMap).toBe(JSON.stringify(sourceMap));

      selectQueue.push([{ ...insertValues[0] }]);
      const read = await service.getStoredSource(chainId, contractAddress);
      expect(read?.sourceMap).toEqual(sourceMap);
    });

    it('ignores malformed sourceMap JSON in legacy rows', async () => {
      selectQueue.push([manualRow({ sourceMap: '{not json' })]);

      const read = await service.getStoredSource(chainId, contractAddress);

      expect(read?.sourceMap).toBeUndefined();
    });
  });

  describe('manual-vs-remote precedence', () => {
    it('re-probes Sourcify once a manual mark exceeds the unverified TTL; a hit supersedes it', async () => {
      fetchSpy = sourcifyHitFetch();
      vi.spyOn(service as any, 'detectProxy').mockResolvedValue({ isProxy: false });
      selectQueue.push([manualRow({ lastUpdated: new Date(Date.now() - 2 * 60 * 60 * 1000) })]);

      const result = await service.getContractSource(chainId, contractAddress);

      expect(result?.verificationSource).toBe('sourcify');
      expect(result?.verificationStatus).toBe('verified');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(insertValues).toHaveLength(1);
      expect(insertValues[0]?.verificationSource).toBe('sourcify');
      expect(insertValues[0]?.isVerified).toBe(true);
    });

    it('keeps the manual mark on a remote miss and refreshes its TTL window', async () => {
      selectQueue.push([manualRow({ lastUpdated: new Date(Date.now() - 2 * 60 * 60 * 1000) })]);

      const result = await service.getContractSource(chainId, contractAddress);

      expect(result?.verificationSource).toBe('manual');
      expect(result?.verificationStatus).toBe('verified');
      expect(insertValues).toHaveLength(0);
      expect(mockGetClient).not.toHaveBeenCalled();
      expect(updateSets).toHaveLength(1);
      expect(updateSets[0]?.lastUpdated).toBeInstanceOf(Date);
      expect(result?.lastChecked.getTime()).toBeGreaterThan(Date.now() - 60 * 1000);
    });
  });

  describe('deleteManualVerification', () => {
    it('deletes a manual row via the cache clear and reports true', async () => {
      selectQueue.push([manualRow()]);

      const removed = await service.deleteManualVerification(chainId, contractAddress);

      expect(removed).toBe(true);
      expect(mockDb.delete).toHaveBeenCalledTimes(1);
    });

    it('refuses to delete a sourcify-verified row (reports false, row intact)', async () => {
      selectQueue.push([manualRow({ verificationSource: 'sourcify' })]);

      const removed = await service.deleteManualVerification(chainId, contractAddress);

      expect(removed).toBe(false);
      expect(mockDb.delete).not.toHaveBeenCalled();
    });

    it('reports false when no row exists', async () => {
      selectQueue.push([]);

      const removed = await service.deleteManualVerification(chainId, contractAddress);

      expect(removed).toBe(false);
      expect(mockDb.delete).not.toHaveBeenCalled();
    });
  });
});

describe('ContractSourceService - proxy resolution recursion guard', () => {
  const chainId = 1;
  const hexAddress = (hex: string): Address => `0x${hex}`;
  const A = hexAddress('aa'.repeat(20));
  const A_CHECKSUMMED = hexAddress('Aa'.repeat(20));
  const B = hexAddress('bb'.repeat(20));
  const P = Array.from({ length: 7 }, (_, i): Address =>
    hexAddress((i + 1).toString(16).padStart(40, '0')),
  );

  let service: ContractSourceService;
  let fetchUrls: string[];

  const proxyPayload = (name: string, impl: Address) => ({
    match: 'match',
    abi: [],
    compilation: { name, compilerVersion: 'v0.8.20' },
    sources: { [`${name}.sol`]: { content: `// ${name}` } },
    proxyResolution: {
      isProxy: true,
      proxyType: 'EIP1967Proxy',
      implementations: [{ address: impl }],
    },
  });

  const plainPayload = (name: string) => ({
    match: 'match',
    abi: [],
    compilation: { name, compilerVersion: 'v0.8.20' },
    sources: { [`${name}.sol`]: { content: `// ${name}` } },
  });

  const stubSourcifyByAddress = (payloads: Map<string, unknown>) => {
    fetchUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        const s = String(url);
        fetchUrls.push(s);
        const marker = '/contract/';
        if (s.includes('sourcify.dev') && s.includes(marker)) {
          const addr = s.split(marker)[1]?.split('?')[0]?.split('/')[1]?.toLowerCase();
          const payload = addr ? payloads.get(addr) : undefined;
          if (payload) {
            return { ok: true, status: 200, json: async () => payload };
          }
        }
        return { ok: false, status: 404 };
      }),
    );
  };

  const guardWarns = () =>
    mockLogger.warn.mock.calls.filter(([, msg]) => String(msg).includes('resolution stopped'));

  const level = (source: ContractSource | null, n: number): ContractSource | undefined => {
    let cur: ContractSource | undefined | null = source;
    for (let i = 0; i < n && cur; i++) {
      cur = cur.implementationContract;
    }
    return cur ?? undefined;
  };

  beforeEach(() => {
    vi.clearAllMocks();

    const mockClient = {
      getStorageAt: vi.fn(),
      getCode: vi.fn(),
      readContract: vi.fn(),
    };
    mockGetClient.mockResolvedValue(mockClient);

    service = new ContractSourceService();

    mockDb.select.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    }));
    mockDb.insert.mockImplementation(() => ({
      values: () => ({ onConflictDoUpdate: async () => undefined }),
    }));
    mockDb.delete.mockImplementation(() => ({ where: async () => undefined }));
    (mockDb as Record<string, unknown>).update = vi.fn(() => ({
      set: () => ({ where: async () => undefined }),
    }));

    vi.spyOn(service as any, 'detectProxy').mockResolvedValue({ isProxy: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns proxy-level data (no implementationContract) for a self-referential proxy A→A', async () => {
    stubSourcifyByAddress(new Map([[A, proxyPayload('CyclicProxyA', A_CHECKSUMMED)]]));

    const result = await service.getContractSource(chainId, A);

    expect(result).not.toBeNull();
    expect(result?.isProxy).toBe(true);
    expect(result?.implementationAddress?.toLowerCase()).toBe(A);
    expect(result?.implementationContract).toBeUndefined();
    expect(guardWarns().length).toBeGreaterThan(0);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'cycle', resolutionPath: expect.arrayContaining([`${chainId}:${A}`]) }),
      expect.stringContaining('resolution stopped'),
    );
    expect(fetchUrls).toHaveLength(1);
  });

  it('terminates an A→B→A cycle with both proxy levels rendered', async () => {
    stubSourcifyByAddress(
      new Map([
        [A, proxyPayload('CyclicProxyA', B)],
        [B, proxyPayload('CyclicProxyB', A)],
      ]),
    );

    const result = await service.getContractSource(chainId, A);

    expect(result).not.toBeNull();
    expect(result?.isProxy).toBe(true);
    expect(result?.implementationAddress).toBe(B);
    expect(result?.implementationContract?.address).toBe(B);
    expect(result?.implementationContract?.implementationAddress).toBe(A);
    expect(result?.implementationContract?.implementationContract).toBeUndefined();
    expect(guardWarns().length).toBeGreaterThan(0);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'cycle' }),
      expect.stringContaining('resolution stopped'),
    );
    expect(fetchUrls.length).toBeLessThan(10);
  });

  it('still resolves a legitimate 2-level proxy chain end to end', async () => {
    stubSourcifyByAddress(
      new Map([
        [A, proxyPayload('UpgradeableProxy', B)],
        [B, plainPayload('Implementation')],
      ]),
    );

    const result = await service.getContractSource(chainId, A);

    expect(result?.isProxy).toBe(true);
    expect(result?.implementationAddress).toBe(B);
    expect(result?.implementationContract?.address).toBe(B);
    expect(result?.implementationContract?.sourceCode).toContain('// Implementation');
    expect(result?.implementationContract?.isProxy).toBeFalsy();
    expect(guardWarns()).toHaveLength(0);
  });

  it(`caps resolution at ${MAX_PROXY_RESOLUTION_DEPTH} hops on a deep non-cyclic chain`, async () => {
    const payloads = new Map<string, unknown>([
      [P[6], plainPayload('DeepImpl')],
    ]);
    for (let i = 0; i < 6; i++) {
      payloads.set(P[i], proxyPayload(`DeepProxy${i}`, P[i + 1]));
    }
    stubSourcifyByAddress(payloads);

    const result = await service.getContractSource(chainId, P[0]);

    expect(result).not.toBeNull();
    for (let i = 0; i <= 4; i++) {
      expect(level(result, i)?.address).toBe(P[i]);
    }
    const p4 = level(result, 4);
    expect(p4?.implementationAddress).toBe(P[5]);
    expect(p4?.implementationContract).toBeUndefined();
    expect(level(result, 5)).toBeUndefined();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'depth_cap',
        depth: MAX_PROXY_RESOLUTION_DEPTH,
        address: P[5],
      }),
      expect.stringContaining('resolution stopped'),
    );
    expect(fetchUrls.length).toBeLessThan(50);
  });
});

describe('fetchFromBlockscan source bundle convention', () => {
  const chainId = 1;
  const address = '0x1234567890123456789012345678901234567890' as `0x${string}`;
  let service: ContractSourceService;

  const blockscanFetch = (sources: Record<string, { content: string }>) => {
    const stub = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        status: '1',
        contractName: 'Remote',
        result: JSON.stringify({
          language: 'Solidity',
          sources,
          compilerVersion: 'v0.8.20+commit.a1b79de6',
        }),
      }),
    }));
    vi.stubGlobal('fetch', stub);
    return stub;
  };

  beforeEach(() => {
    service = new ContractSourceService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serves a single .sol file bare — no `// File:` header (Sourcify parity)', async () => {
    blockscanFetch({ 'Remote.sol': { content: 'contract Remote {}' } });

    const result = await (service as any).fetchFromBlockscan(chainId, address);

    expect(result).not.toBeNull();
    expect(result.sourceCode).toBe('contract Remote {}');
    expect(result.sourceFiles).toBeUndefined();
  });

  it('joins multi-file payloads with `// File:` headers and populates sourceFiles', async () => {
    blockscanFetch({
      'A.sol': { content: 'contract A {}' },
      'B.sol': { content: 'contract B {}' },
    });

    const result = await (service as any).fetchFromBlockscan(chainId, address);

    expect(result.sourceCode).toBe('// File: A.sol\ncontract A {}\n\n// File: B.sol\ncontract B {}');
    expect(result.sourceFiles).toEqual([
      { filename: 'A.sol', content: 'contract A {}' },
      { filename: 'B.sol', content: 'contract B {}' },
    ]);
  });

  it('keeps an empty source set an honest empty bundle', async () => {
    blockscanFetch({ 'README.md': { content: 'not solidity' } });

    const result = await (service as any).fetchFromBlockscan(chainId, address);

    expect(result.sourceCode).toBe('');
    expect(result.sourceFiles).toBeUndefined();
  });
});
