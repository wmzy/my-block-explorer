import { getAddress, type PublicClient } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createRpcClient } from '@/util/realTimeData';
import {
  EIP1822_PROXIABLE_SLOT,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
  SAFE_SINGLETON_SLOT,
  ZEPPELINOS_IMPLEMENTATION_SLOT,
} from '@/util/proxyDetection';
import { resolveProxyImplementation } from '@/views/Contract/resolveProxyImplementation';

vi.mock('@/util/realTimeData', () => ({ createRpcClient: vi.fn() }));

const ADDRESS = '0xaaaa000000000000000000000000000000000001';
const IMPL = '0x1111000000000000000000000000000000001111';
const OTHER = '0x2222000000000000000000000000000000002222';
const BEACON = '0xbea000000000000000000000000000000000bea0';
const PLAIN_RUNTIME = '0x608060405234801561001157600080fd5b50';
const BEACON_BYTECODE_PREFIX = '0x60806040526040523615600b5760e01c8063';
const SAFE_V1_0_0_PREFIX = '0x608060405273ffffffffffffffffffffffffffffffffffffffff6000541636';
const ZERO_SLOT = `0x${'0'.repeat(64)}`;

const padded = (address: string) => `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;

const minimalRuntime = (implementation: string) =>
  `0x363d3d373d3d3d363d73${implementation.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3`;

type ReadRequest = { address: string; functionName?: string };

const rpcMock = (
  behavior: {
    code?: string;
    codeError?: Error;
    slots?: Record<string, string>;
    slotError?: Error;
    readError?: Error;
    reads?: Record<string, unknown>;
  } = {},
) => {
  const getCode = vi.fn(async () => {
    if (behavior.codeError) throw behavior.codeError;
    return behavior.code ?? PLAIN_RUNTIME;
  });
  const getStorageAt = vi.fn(async ({ slot }: { slot: string }) => {
    if (behavior.slotError) throw behavior.slotError;
    return behavior.slots?.[slot] ?? ZERO_SLOT;
  });
  const readContract = vi.fn(async (request: ReadRequest) => {
    if (behavior.readError) throw behavior.readError;
    const key = `${request.address.toLowerCase()}:${request.functionName ?? ''}`;
    const byTarget = behavior.reads?.[key];
    if (byTarget !== undefined) return byTarget;
    const byFunction = behavior.reads?.[request.functionName ?? ''];
    return byFunction ?? '0x';
  });
  vi.mocked(createRpcClient).mockResolvedValue({
    getCode,
    getStorageAt,
    readContract,
  } as unknown as PublicClient);
  return { getCode, getStorageAt, readContract };
};

describe('resolveProxyImplementation (browser)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads the EIP-1967 implementation slot after probing every slot', async () => {
    const client = rpcMock({ slots: { [EIP1967_IMPLEMENTATION_SLOT]: padded(IMPL) } });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'eip1967',
      implementation: getAddress(IMPL),
      via: 'storage-slot',
      slot: EIP1967_IMPLEMENTATION_SLOT,
    });
    expect(client.getStorageAt).toHaveBeenCalledTimes(4);
  });

  it('detects the EIP-1822 PROXIABLE slot', async () => {
    rpcMock({ slots: { [EIP1822_PROXIABLE_SLOT]: padded(IMPL) } });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'eip1822',
      implementation: getAddress(IMPL),
      via: 'storage-slot',
      slot: EIP1822_PROXIABLE_SLOT,
    });
  });

  it('detects the ZeppelinOS implementation slot', async () => {
    rpcMock({ slots: { [ZEPPELINOS_IMPLEMENTATION_SLOT]: padded(IMPL) } });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'zeppelinos',
      implementation: getAddress(IMPL),
      via: 'storage-slot',
      slot: ZEPPELINOS_IMPLEMENTATION_SLOT,
    });
  });

  it('resolves a beacon proxy by calling implementation() on the beacon', async () => {
    const client = rpcMock({
      slots: { [EIP1967_BEACON_SLOT]: padded(BEACON) },
      reads: { implementation: IMPL },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'beacon',
      implementation: getAddress(IMPL),
      via: 'beacon-slot',
      slot: EIP1967_BEACON_SLOT,
    });
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ address: getAddress(BEACON), functionName: 'implementation' }),
    );
  });

  it('keeps the beacon slot result with no implementation when the beacon call fails', async () => {
    rpcMock({ slots: { [EIP1967_BEACON_SLOT]: padded(BEACON) }, readError: new Error('revert') });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'beacon',
      implementation: null,
      via: 'beacon-slot',
      slot: EIP1967_BEACON_SLOT,
    });
  });

  it('answers the beacon bytecode prefix when no slot resolves', async () => {
    rpcMock({ code: `${BEACON_BYTECODE_PREFIX}515afa` });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({ kind: 'beacon', implementation: null, via: 'bytecode' });
  });

  it('decodes an exact EIP-1167 clone from bytecode but still probes all slots', async () => {
    const client = rpcMock({ code: minimalRuntime(IMPL) });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'eip1167',
      implementation: getAddress(IMPL),
      via: 'bytecode',
    });
    expect(client.getStorageAt).toHaveBeenCalledTimes(4);
  });

  it('decodes an OpenZeppelin clone with immutable args as inferred EIP-1167', async () => {
    rpcMock({ code: `${minimalRuntime(IMPL)}ff` });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'eip1167',
      implementation: getAddress(IMPL),
      via: 'bytecode',
      inferred: true,
    });
  });

  it('decodes a Solady clone with immutable args as inferred EIP-1167', async () => {
    const code = `0x363d3d373d3d3d363d73${IMPL.slice(2).toLowerCase()}5af43d3d93803e602a57fd5bf3aabb`;
    rpcMock({ code });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'eip1167',
      implementation: getAddress(IMPL),
      via: 'bytecode',
      inferred: true,
    });
  });

  it('decodes an EIP-7702 delegation designator to the delegate', async () => {
    rpcMock({ code: `0xef0100${IMPL.slice(2).toLowerCase()}` });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'eip7702',
      implementation: getAddress(IMPL),
      via: 'bytecode',
    });
  });

  it('detects a Gnosis Safe proxy via the masterCopy() getter', async () => {
    const client = rpcMock({
      code: `0x608060405263a619486e60003514${'00'.repeat(8)}`,
      reads: { masterCopy: IMPL },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'gnosis-safe',
      implementation: getAddress(IMPL),
      via: 'getter',
    });
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ address: ADDRESS, functionName: 'masterCopy' }),
    );
  });

  it('falls back to storage slot 0 when the Safe masterCopy() getter reverts', async () => {
    const client = rpcMock({
      code: `0x608060405263a619486e60003514${'00'.repeat(8)}`,
      slots: { [SAFE_SINGLETON_SLOT]: padded(IMPL) },
      reads: { masterCopy: '0x' },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'gnosis-safe',
      implementation: getAddress(IMPL),
      via: 'slot-zero',
      slot: SAFE_SINGLETON_SLOT,
    });
    expect(client.getStorageAt).toHaveBeenCalledWith(
      expect.objectContaining({ slot: SAFE_SINGLETON_SLOT }),
    );
  });

  it('reads storage slot 0 for a Safe v1.0.0 proxy whose bytecode has no getter selector', async () => {
    const client = rpcMock({
      code: SAFE_V1_0_0_PREFIX,
      slots: { [SAFE_SINGLETON_SLOT]: padded(IMPL) },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'gnosis-safe',
      implementation: getAddress(IMPL),
      via: 'slot-zero',
      slot: SAFE_SINGLETON_SLOT,
    });
    expect(client.readContract).not.toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'masterCopy' }),
    );
  });

  it('detects a getter-based proxy via implementation()', async () => {
    const client = rpcMock({
      code: `0x6080604052635c60da1b60003514${'00'.repeat(8)}`,
      reads: { implementation: IMPL },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'implementation-getter',
      implementation: getAddress(IMPL),
      via: 'getter',
    });
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ address: ADDRESS, functionName: 'implementation' }),
    );
  });

  it('falls back to storage slot 0 when the implementation() getter fails', async () => {
    rpcMock({
      code: `0x6080604052635c60da1b60003514${'00'.repeat(8)}`,
      slots: { [SAFE_SINGLETON_SLOT]: padded(IMPL) },
      reads: { implementation: '0x' },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'implementation-getter',
      implementation: getAddress(IMPL),
      via: 'slot-zero',
      slot: SAFE_SINGLETON_SLOT,
    });
  });

  it('does not call getters when their selectors are absent from the bytecode', async () => {
    const client = rpcMock();

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toBeNull();
    expect(client.readContract).toHaveBeenCalledTimes(1);
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'facetAddresses' }),
    );
    expect(client.getStorageAt).toHaveBeenCalledTimes(4);
  });

  it('detects a diamond proxy from facetAddresses()', async () => {
    rpcMock({ reads: { facetAddresses: [IMPL, OTHER] } });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'diamond',
      implementation: getAddress(IMPL),
      via: 'loupe',
      facets: [getAddress(IMPL), getAddress(OTHER)],
    });
  });

  it('ignores malformed facetAddresses() results', async () => {
    rpcMock({ reads: { facetAddresses: ['not-an-address'] } });

    expect(await resolveProxyImplementation(1, ADDRESS)).toBeNull();
  });

  it('reports conflicting implementations from the EIP-1967 and EIP-1822 slots', async () => {
    rpcMock({
      slots: {
        [EIP1967_IMPLEMENTATION_SLOT]: padded(IMPL),
        [EIP1822_PROXIABLE_SLOT]: padded(OTHER),
      },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result?.kind).toBe('eip1967');
    expect(result?.implementation).toBe(getAddress(IMPL));
    expect(result?.conflicts).toEqual([
      {
        kind: 'eip1967',
        via: 'storage-slot',
        implementation: getAddress(IMPL),
        slot: EIP1967_IMPLEMENTATION_SLOT,
      },
      {
        kind: 'eip1822',
        via: 'storage-slot',
        implementation: getAddress(OTHER),
        slot: EIP1822_PROXIABLE_SLOT,
      },
    ]);
  });

  it('does not report a conflict when agreeing signals point at the same implementation', async () => {
    rpcMock({
      slots: {
        [EIP1967_IMPLEMENTATION_SLOT]: padded(IMPL),
        [EIP1822_PROXIABLE_SLOT]: padded(IMPL),
      },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result).toEqual({
      kind: 'eip1967',
      implementation: getAddress(IMPL),
      via: 'storage-slot',
      slot: EIP1967_IMPLEMENTATION_SLOT,
    });
  });

  it('reports a conflict when forged bytecode disagrees with a storage slot', async () => {
    rpcMock({
      code: minimalRuntime(IMPL),
      slots: { [EIP1967_IMPLEMENTATION_SLOT]: padded(OTHER) },
    });

    const result = await resolveProxyImplementation(1, ADDRESS);

    expect(result?.kind).toBe('eip1167');
    expect(result?.implementation).toBe(getAddress(IMPL));
    expect(result?.conflicts?.map(signal => signal.kind)).toEqual(['eip1167', 'eip1967']);
  });

  it('returns null for EOAs without probing any slot', async () => {
    const client = rpcMock({ code: '0x' });

    expect(await resolveProxyImplementation(1, ADDRESS)).toBeNull();
    expect(client.getStorageAt).not.toHaveBeenCalled();
    expect(client.readContract).not.toHaveBeenCalled();
  });

  it('returns null when the bytecode read fails or no RPC client is available', async () => {
    rpcMock({ codeError: new Error('rpc down') });
    expect(await resolveProxyImplementation(1, ADDRESS)).toBeNull();

    vi.mocked(createRpcClient).mockRejectedValueOnce(new Error('no rpc'));
    expect(await resolveProxyImplementation(1, ADDRESS)).toBeNull();
  });

  it('returns null when every probe fails (no throw)', async () => {
    rpcMock({
      slotError: new Error('rpc error'),
      readError: new Error('rpc error'),
    });

    expect(await resolveProxyImplementation(1, ADDRESS)).toBeNull();
  });
});
