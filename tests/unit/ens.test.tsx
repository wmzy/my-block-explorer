import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { PublicClient } from 'viem';

import { clearAllCaches } from '@/util/useQuery';
import { fetchEnsAvatar, fetchEnsName, useEnsAvatar, useEnsName } from '@/services/ens';
import { resolveEnsAddress } from '@/services/ensForward';
import { createRpcClient } from '@/util/realTimeData';

vi.mock('@/util/realTimeData');

const mockedCreateRpcClient = vi.mocked(createRpcClient);

const testAddress = '0x1234567890123456789012345678901234567890';

const letteredAddress = '0xAbCdEf0123456789AbCdEf0123456789AbCdEf01';

const clientWith = (
  actions:
    | { getEnsName?: PublicClient['getEnsName']; getEnsAddress?: PublicClient['getEnsAddress'] }
    | PublicClient['getEnsName'],
): PublicClient => {
  const { getEnsName, getEnsAddress } =
    typeof actions === 'function' ? { getEnsName: actions, getEnsAddress: undefined } : actions;
  return {
    getEnsName,
    getEnsAddress: getEnsAddress ?? vi.fn().mockResolvedValue(testAddress),
  } as unknown as PublicClient;
};

describe('fetchEnsName', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('invalid args resolve undefined without touching the RPC', async () => {
    expect(await fetchEnsName(undefined)).toBeUndefined();
    expect(await fetchEnsName('')).toBeUndefined();
    expect(mockedCreateRpcClient).not.toHaveBeenCalled();
  });

  it('a reverse-lookup RPC failure settles as null, without a forward lookup', async () => {
    const getEnsAddress = vi.fn();
    mockedCreateRpcClient.mockResolvedValue(
      clientWith({
        getEnsName: vi.fn().mockRejectedValue(new Error('reverse resolver down')),
        getEnsAddress,
      }),
    );

    expect(await fetchEnsName(testAddress)).toBeNull();
    expect(getEnsAddress).not.toHaveBeenCalled();
  });

  it('an address with no reverse record settles as null, without a forward lookup', async () => {
    const getEnsAddress = vi.fn();
    mockedCreateRpcClient.mockResolvedValue(
      clientWith({ getEnsName: vi.fn().mockResolvedValue(null), getEnsAddress }),
    );

    expect(await fetchEnsName(testAddress)).toBeNull();
    expect(getEnsAddress).not.toHaveBeenCalled();
  });

  it('a name whose forward record points back at the address is returned', async () => {
    const getEnsAddress = vi.fn().mockResolvedValue(testAddress);
    mockedCreateRpcClient.mockResolvedValue(
      clientWith({ getEnsName: vi.fn().mockResolvedValue('vitalik.eth'), getEnsAddress }),
    );

    expect(await fetchEnsName(testAddress)).toBe('vitalik.eth');
    expect(getEnsAddress).toHaveBeenCalledWith({ name: 'vitalik.eth' });
    expect(mockedCreateRpcClient).toHaveBeenCalledTimes(1);
    expect(mockedCreateRpcClient).toHaveBeenCalledWith(1);
  });

  it('a forward record in different letter case still verifies the name', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWith({
        getEnsName: vi.fn().mockResolvedValue('letters.eth'),
        getEnsAddress: vi.fn().mockResolvedValue(letteredAddress.toLowerCase()),
      }),
    );

    expect(await fetchEnsName(letteredAddress)).toBe('letters.eth');
  });

  it('a forward-lookup RPC failure settles as null, not the unverified name', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWith({
        getEnsName: vi.fn().mockResolvedValue('vitalik.eth'),
        getEnsAddress: vi.fn().mockRejectedValue(new Error('forward resolver down')),
      }),
    );

    expect(await fetchEnsName(testAddress)).toBeNull();
  });

  it('a name without a forward record settles as null', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWith({
        getEnsName: vi.fn().mockResolvedValue('expired.eth'),
        getEnsAddress: vi.fn().mockResolvedValue(null),
      }),
    );

    expect(await fetchEnsName(testAddress)).toBeNull();
  });

  it('a name owned by a different address settles as null (blocks spoofed reverse records)', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWith({
        getEnsName: vi.fn().mockResolvedValue('vitalik.eth'),
        getEnsAddress: vi.fn().mockResolvedValue('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'),
      }),
    );

    expect(await fetchEnsName(testAddress)).toBeNull();
  });
});

describe('resolveEnsAddress', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const clientWithGetEnsAddress = (getEnsAddress: PublicClient['getEnsAddress']): PublicClient =>
    ({ getEnsAddress }) as unknown as PublicClient;

  it('resolves against mainnet — where the ENS registry lives', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWithGetEnsAddress(
        vi.fn().mockResolvedValue('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'),
      ),
    );

    const outcome = await resolveEnsAddress('vitalik.eth');

    expect(outcome).toEqual({
      status: 'resolved',
      address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    });
    expect(mockedCreateRpcClient).toHaveBeenCalledWith(1);
  });

  it('passes the lowercased name to the resolver', async () => {
    const getEnsAddress = vi.fn().mockResolvedValue('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045');
    mockedCreateRpcClient.mockResolvedValue(clientWithGetEnsAddress(getEnsAddress));

    await resolveEnsAddress('Vitalik.ETH');

    expect(getEnsAddress).toHaveBeenCalledWith({ name: 'vitalik.eth' });
  });

  it('a null answer settles as not-found (definitive)', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWithGetEnsAddress(vi.fn().mockResolvedValue(null)),
    );

    expect(await resolveEnsAddress('nosuchname.eth')).toEqual({ status: 'not-found' });
  });

  it('an RPC error settles as failed (retryable), not not-found', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWithGetEnsAddress(vi.fn().mockRejectedValue(new Error('resolver down'))),
    );

    expect(await resolveEnsAddress('vitalik.eth')).toEqual({ status: 'failed' });
  });

  it('client construction failure settles as no-rpc (non-retryable)', async () => {
    mockedCreateRpcClient.mockRejectedValue(new Error('no mainnet RPC'));

    expect(await resolveEnsAddress('vitalik.eth')).toEqual({ status: 'no-rpc' });
  });
});

describe('useEnsName', () => {
  beforeEach(() => {
    clearAllCaches();
    vi.clearAllMocks();
  });

  afterEach(() => {
    clearAllCaches();
  });

  it('starts in the initial-load state and settles the resolved name', async () => {
    const getEnsName = vi.fn().mockResolvedValue('vitalik.eth');
    mockedCreateRpcClient.mockResolvedValue(clientWith(getEnsName));

    const { result } = renderHook(() => useEnsName(testAddress, 1));

    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBe('vitalik.eth');
    expect(getEnsName).toHaveBeenCalledWith({ address: testAddress });
  });

  it('resolves against mainnet regardless of the viewing chain', async () => {
    const getEnsName = vi.fn().mockResolvedValue(null);
    mockedCreateRpcClient.mockResolvedValue(clientWith(getEnsName));

    const { result } = renderHook(() => useEnsName(testAddress, 137));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockedCreateRpcClient).toHaveBeenCalledWith(1);
    expect(mockedCreateRpcClient).not.toHaveBeenCalledWith(137);
  });

  it('unregistered reverse record settles as null, not an error', async () => {
    const getEnsName = vi.fn().mockResolvedValue(null);
    mockedCreateRpcClient.mockResolvedValue(clientWith(getEnsName));

    const { result } = renderHook(() => useEnsName(testAddress, 1));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
  });

  it('RPC failure settles as null — the hook never throws', async () => {
    const getEnsName = vi.fn().mockRejectedValue(new Error('ENS resolver down'));
    mockedCreateRpcClient.mockResolvedValue(clientWith(getEnsName));

    const { result } = renderHook(() => useEnsName(testAddress, 1));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
  });

  it('client construction failure also settles as null', async () => {
    mockedCreateRpcClient.mockRejectedValue(new Error('no mainnet RPC'));

    const { result } = renderHook(() => useEnsName(testAddress, 1));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
  });

  it('a gated key (no address) never touches the RPC and reads as null', async () => {
    const { result } = renderHook(() => useEnsName(undefined, 1));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(mockedCreateRpcClient).not.toHaveBeenCalled();
  });
});

describe('fetchEnsAvatar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const clientWithAvatar = (getEnsAvatar: PublicClient['getEnsAvatar']): PublicClient =>
    ({ getEnsAvatar }) as unknown as PublicClient;

  it('an absent name resolves undefined without touching the RPC', async () => {
    expect(await fetchEnsAvatar(undefined)).toBeUndefined();
    expect(await fetchEnsAvatar('')).toBeUndefined();
    expect(mockedCreateRpcClient).not.toHaveBeenCalled();
  });

  it('a name with an avatar text record returns the resolved image URL', async () => {
    const getEnsAvatar = vi.fn().mockResolvedValue('https://example.test/avatar.png');
    mockedCreateRpcClient.mockResolvedValue(clientWithAvatar(getEnsAvatar));

    expect(await fetchEnsAvatar('vitalik.eth')).toBe('https://example.test/avatar.png');
    expect(mockedCreateRpcClient).toHaveBeenCalledWith(1);
    expect(getEnsAvatar).toHaveBeenCalledWith({
      name: 'vitalik.eth',
      assetGatewayUrls: { ipfs: 'https://ipfs.io' },
    });
  });

  it('a name without an avatar settles as null', async () => {
    mockedCreateRpcClient.mockResolvedValue(clientWithAvatar(vi.fn().mockResolvedValue(null)));

    expect(await fetchEnsAvatar('nobody.eth')).toBeNull();
  });

  it('an RPC failure settles as null — the lookup never throws', async () => {
    mockedCreateRpcClient.mockResolvedValue(
      clientWithAvatar(vi.fn().mockRejectedValue(new Error('ENS resolver down'))),
    );

    expect(await fetchEnsAvatar('vitalik.eth')).toBeNull();
  });
});

describe('useEnsAvatar', () => {
  beforeEach(() => {
    clearAllCaches();
    vi.clearAllMocks();
  });

  afterEach(() => {
    clearAllCaches();
  });

  it('settles the resolved avatar URI for a resolved name', async () => {
    const getEnsAvatar = vi.fn().mockResolvedValue('https://example.test/avatar.png');
    mockedCreateRpcClient.mockResolvedValue({ getEnsAvatar } as unknown as PublicClient);

    const { result } = renderHook(() => useEnsAvatar('vitalik.eth'));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBe('https://example.test/avatar.png');
    expect(getEnsAvatar).toHaveBeenCalledTimes(1);
  });

  it('an unresolved ENS name (null or empty) never resolves an avatar or touches the RPC', async () => {
    const { result } = renderHook(() => useEnsAvatar(null));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(mockedCreateRpcClient).not.toHaveBeenCalled();

    const empty = renderHook(() => useEnsAvatar(''));
    await waitFor(() => expect(empty.result.current.loading).toBe(false));
    expect(empty.result.current.data).toBeNull();
    expect(mockedCreateRpcClient).not.toHaveBeenCalled();
  });

  it('a name without an avatar settles as null', async () => {
    mockedCreateRpcClient.mockResolvedValue({
      getEnsAvatar: vi.fn().mockResolvedValue(null),
    } as unknown as PublicClient);

    const { result } = renderHook(() => useEnsAvatar('nobody.eth'));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
  });
});
