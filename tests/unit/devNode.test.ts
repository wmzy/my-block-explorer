import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  DEV_IMPERSONATED_STORAGE_PREFIX,
  DEV_SNAPSHOTS_STORAGE_PREFIX,
  STORAGE_KEY_MANIFEST,
} from '@/util/storageKeys';
import {
  DEV_MAX_MINE_BLOCKS,
  DEV_RPC_TIMEOUT_MS,
  DevRpcError,
  clearDevNodeProbeCache,
  clearImpersonatedAccounts,
  clearSnapshots,
  devRpc,
  dropTransaction,
  fetchDevAccounts,
  fetchDevHead,
  fetchPendingPool,
  getAutomine,
  getIntervalMining,
  impersonateAccount,
  increaseTime,
  mineBlocks,
  probeDevNode,
  readImpersonatedAccounts,
  readSnapshots,
  replaceTransaction,
  resetNode,
  revertSnapshot,
  sendFromNodeAccount,
  setAccountBalance,
  setAccountCode,
  setAccountNonce,
  setAccountStorage,
  setAutomine,
  setIntervalMining,
  setNextBlockTimestamp,
  stopImpersonatingAccount,
  takeSnapshot,
  useDevNode,
} from '@/services/devNode';

const { mockCreateRpcClient, mockRequest, mockAcknowledgeChainReset, mockClearChainCachedData } =
  vi.hoisted(() => ({
    mockCreateRpcClient: vi.fn(),
    mockRequest: vi.fn(),
    mockAcknowledgeChainReset: vi.fn(),
    mockClearChainCachedData: vi.fn(),
  }));

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: (chainId: number) => mockCreateRpcClient(chainId),
}));

vi.mock('@/services/chainReset', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/chainReset')>();
  return {
    ...actual,
    acknowledgeChainReset: mockAcknowledgeChainReset,
    clearChainCachedData: mockClearChainCachedData,
  };
});

const CHAIN = 31337;
const ADDR_A = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ADDR_B = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const TX_HASH: `0x${string}` = `0x${'ab'.repeat(32)}`;

type RpcCall = { method: string; params?: unknown[] };
type RpcHandler = (params: unknown[]) => unknown;

const respond = (handlers: Record<string, RpcHandler>): void => {
  mockRequest.mockImplementation((args: RpcCall) => {
    const handler = handlers[args.method];
    if (handler === undefined) {
      return Promise.reject(Object.assign(new Error('Method not found'), { code: -32601 }));
    }
    return Promise.resolve().then(() => handler(args.params ?? []));
  });
};

const rpcFailure = (code: number, message: string, cause?: unknown): Error =>
  Object.assign(new Error(message), { code, cause });

const calls = (): RpcCall[] => mockRequest.mock.calls.map(call => call[0] as RpcCall);
const methodsCalled = (): string[] => calls().map(call => call.method);
const sentObject = (): Record<string, unknown> => {
  const params = calls().at(-1)?.params ?? [];
  return params[0] as Record<string, unknown>;
};

const captureDevRpcError = async (promise: Promise<unknown>): Promise<DevRpcError> => {
  const caught = await promise.then(
    () => new Error('expected the call to reject'),
    (error: unknown) => error,
  );
  if (!(caught instanceof DevRpcError)) {
    throw new Error(`expected a DevRpcError, got ${String(caught)}`);
  }
  return caught;
};

const deferred = <T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const word = (hex: string): string => `0x${hex.padStart(64, '0')}`;

beforeEach(() => {
  localStorage.clear();
  clearDevNodeProbeCache();
  mockCreateRpcClient.mockReset();
  mockRequest.mockReset();
  mockAcknowledgeChainReset.mockReset();
  mockClearChainCachedData.mockReset();
  mockCreateRpcClient.mockResolvedValue({ request: mockRequest });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('probeDevNode', () => {
  it('detects anvil from the client version', async () => {
    respond({ web3_clientVersion: () => 'anvil/v1.7.1' });
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'dev',
      kind: 'anvil',
      clientVersion: 'anvil/v1.7.1',
      chainId: CHAIN,
    });
    expect(methodsCalled()).toEqual(['web3_clientVersion']);
  });

  it('detects hardhat case-insensitively', async () => {
    respond({
      web3_clientVersion: () => 'HardhatNetwork/2.22.17/@nomicfoundation/edr/0.3.5',
    });
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'dev',
      kind: 'hardhat',
      clientVersion: 'HardhatNetwork/2.22.17/@nomicfoundation/edr/0.3.5',
      chainId: CHAIN,
    });
    clearDevNodeProbeCache();
    respond({ web3_clientVersion: () => 'HARDHAT/v2.22.17' });
    await expect(probeDevNode(CHAIN)).resolves.toMatchObject({ status: 'dev', kind: 'hardhat' });
  });

  it('reports a non-dev node once anvil_nodeInfo is unsupported', async () => {
    respond({
      web3_clientVersion: () => 'Geth/v1.14.11',
      anvil_nodeInfo: () => {
        throw rpcFailure(-32004, 'Method anvil_nodeInfo is not supported');
      },
    });
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'not-dev',
      clientVersion: 'Geth/v1.14.11',
      chainId: CHAIN,
    });
    expect(methodsCalled()).toEqual(['web3_clientVersion', 'anvil_nodeInfo']);
  });

  it('accepts anvil_nodeInfo success as an anvil fallback for an unknown client name', async () => {
    respond({
      web3_clientVersion: () => 'Ganache/v7.9.2',
      anvil_nodeInfo: () => ({ currentBlockNumber: '0x0' }),
    });
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'dev',
      kind: 'anvil',
      clientVersion: 'Ganache/v7.9.2',
      chainId: CHAIN,
    });
  });

  it('treats a missing client version string as unknown', async () => {
    respond({
      web3_clientVersion: () => 42,
      anvil_nodeInfo: () => {
        throw rpcFailure(-32601, 'Method not found');
      },
    });
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'not-dev',
      clientVersion: null,
      chainId: CHAIN,
    });
  });

  it('reports the client-version failure as an error status', async () => {
    respond({
      web3_clientVersion: () => {
        throw rpcFailure(-32000, 'rpc endpoint exploded');
      },
    });
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'error',
      message: 'rpc endpoint exploded',
      chainId: CHAIN,
    });
  });

  it('reports an error status when the anvil_nodeInfo fallback fails for a non-unsupported reason', async () => {
    respond({
      web3_clientVersion: () => 'Geth/v1.14.11',
      anvil_nodeInfo: () => {
        throw rpcFailure(-32000, 'internal failure');
      },
    });
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'error',
      message: 'internal failure',
      chainId: CHAIN,
    });
  });

  it('returns an error status quietly when the shared client has no request method', async () => {
    mockCreateRpcClient.mockResolvedValue({ getEnsAddress: vi.fn() });
    const probe = await probeDevNode(CHAIN);
    expect(probe.status).toBe('error');
    if (probe.status === 'error') {
      expect(probe.message).toContain('cannot send raw JSON-RPC requests');
    }
  });

  it('returns an error status when the client cannot be created', async () => {
    mockCreateRpcClient.mockRejectedValue(new Error('Unsupported chain ID: 999'));
    await expect(probeDevNode(CHAIN)).resolves.toEqual({
      status: 'error',
      message: 'Unsupported chain ID: 999',
      chainId: CHAIN,
    });
  });

  it('caches a probe for 30 seconds and re-probes once the TTL passes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    respond({ web3_clientVersion: () => 'anvil/v1.7.1' });
    await probeDevNode(CHAIN);
    await probeDevNode(CHAIN);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-01-01T00:00:29.000Z'));
    await probeDevNode(CHAIN);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-01-01T00:00:30.000Z'));
    await probeDevNode(CHAIN);
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('re-probes immediately after clearDevNodeProbeCache', async () => {
    respond({ web3_clientVersion: () => 'anvil/v1.7.1' });
    await probeDevNode(CHAIN);
    clearDevNodeProbeCache();
    await probeDevNode(CHAIN);
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('dedupes concurrent probes for the same chain', async () => {
    const pending = deferred<unknown>();
    mockRequest.mockReturnValue(pending.promise);
    const first = probeDevNode(CHAIN);
    const second = probeDevNode(CHAIN);
    await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(1));
    pending.resolve('anvil/v1.7.1');
    const [resolvedFirst, resolvedSecond] = await Promise.all([first, second]);
    expect(resolvedFirst).toEqual(resolvedSecond);
    expect(resolvedFirst).toMatchObject({ status: 'dev', kind: 'anvil', chainId: CHAIN });
  });
});

describe('devRpc', () => {
  it('forwards method and params to the shared client', async () => {
    mockRequest.mockResolvedValue('0x1a');
    await expect(devRpc(CHAIN, 'eth_blockNumber', [])).resolves.toBe('0x1a');
    expect(mockRequest).toHaveBeenCalledWith({ method: 'eth_blockNumber', params: [] });
  });

  it('times out after the given budget and clears the timer', async () => {
    vi.useFakeTimers();
    mockRequest.mockReturnValue(new Promise(() => {}));
    const settled = devRpc(CHAIN, 'eth_chainId', [], 1500).then(
      () => null,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(1500);
    const error = await settled;
    expect(error).toBeInstanceOf(DevRpcError);
    const timeout = error as DevRpcError;
    expect(timeout.kind).toBe('timeout');
    expect(timeout.method).toBe('eth_chainId');
    expect(timeout.code).toBeUndefined();
    expect(timeout.message).toContain('1500 ms');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the default budget when none is given', async () => {
    vi.useFakeTimers();
    mockRequest.mockReturnValue(new Promise(() => {}));
    const settled = devRpc(CHAIN, 'eth_chainId', []).then(
      () => null,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(DEV_RPC_TIMEOUT_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled).toBeInstanceOf(DevRpcError);
  });

  it('clears its timer when the node answers in time', async () => {
    vi.useFakeTimers();
    mockRequest.mockResolvedValue('0x2a');
    await expect(devRpc(CHAIN, 'eth_blockNumber', [])).resolves.toBe('0x2a');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('classifies -32601 as unsupported', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32601, 'Method not found'));
    const error = await captureDevRpcError(devRpc(CHAIN, 'anvil_nodeInfo', []));
    expect(error.kind).toBe('unsupported');
    expect(error.code).toBe(-32601);
    expect(error.message).toBe('Method not found');
  });

  it('classifies -32004 as unsupported', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32004, 'Method txpool_content is not supported'));
    const error = await captureDevRpcError(devRpc(CHAIN, 'txpool_content', []));
    expect(error.kind).toBe('unsupported');
    expect(error.code).toBe(-32004);
  });

  it('classifies a method-not-found message without a code as unsupported', async () => {
    mockRequest.mockRejectedValue(new Error('Method evm_setAutomine is not supported'));
    const error = await captureDevRpcError(devRpc(CHAIN, 'evm_setAutomine', [true]));
    expect(error.kind).toBe('unsupported');
    expect(error.code).toBeUndefined();
  });

  it('unwraps a viem error chain to the node message and code', async () => {
    const rpcRequestError = Object.assign(new Error('RPC Request failed.'), {
      details: 'Method not found',
      code: -32601,
      cause: { code: -32601, message: 'Method not found' },
    });
    mockRequest.mockRejectedValue({
      name: 'MethodNotFoundRpcError',
      message: 'The method "anvil_nodeInfo" does not exist / is not available.',
      shortMessage: 'The method "anvil_nodeInfo" does not exist / is not available.',
      code: -32601,
      cause: rpcRequestError,
    });
    const error = await captureDevRpcError(devRpc(CHAIN, 'anvil_nodeInfo', []));
    expect(error.kind).toBe('unsupported');
    expect(error.code).toBe(-32601);
    expect(error.message).toBe('Method not found');
  });

  it('classifies other node codes as rejected with the node message', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'execution reverted: nope'));
    const error = await captureDevRpcError(devRpc(CHAIN, 'eth_call', []));
    expect(error.kind).toBe('rejected');
    expect(error.code).toBe(-32000);
    expect(error.message).toBe('execution reverted: nope');
  });

  it('classifies an error without a code as unknown', async () => {
    mockRequest.mockRejectedValue(new Error('fetch failed'));
    const error = await captureDevRpcError(devRpc(CHAIN, 'eth_call', []));
    expect(error.kind).toBe('unknown');
    expect(error.code).toBeUndefined();
    expect(error.message).toBe('fetch failed');
  });

  it('passes an existing DevRpcError through unchanged', async () => {
    const original = new DevRpcError('custom failure', { method: 'eth_call', kind: 'timeout' });
    mockRequest.mockRejectedValue(original);
    await expect(captureDevRpcError(devRpc(CHAIN, 'eth_call', []))).resolves.toBe(original);
  });

  it('throws a readable unknown error when the client has no request method', async () => {
    mockCreateRpcClient.mockResolvedValue({});
    const error = await captureDevRpcError(devRpc(CHAIN, 'eth_call', []));
    expect(error.kind).toBe('unknown');
    expect(error.message).toContain('cannot send raw JSON-RPC requests');
  });

  it('classifies a client-creation failure as unknown', async () => {
    mockCreateRpcClient.mockRejectedValue(new Error('Unsupported chain ID: 9'));
    const error = await captureDevRpcError(devRpc(CHAIN, 'eth_call', []));
    expect(error.kind).toBe('unknown');
    expect(error.message).toBe('Unsupported chain ID: 9');
  });
});

describe('fetchDevHead', () => {
  it('reads the block number as a number', async () => {
    respond({ eth_blockNumber: () => '0x1a' });
    await expect(fetchDevHead(CHAIN)).resolves.toBe(26);
  });

  it('rejects a non-quantity answer', async () => {
    respond({ eth_blockNumber: () => null });
    const error = await captureDevRpcError(fetchDevHead(CHAIN));
    expect(error.kind).toBe('unknown');
  });
});

describe('impersonation store', () => {
  it('persists impersonated accounts checksummed and removes them on stop', async () => {
    respond({
      anvil_impersonateAccount: () => null,
      anvil_stopImpersonatingAccount: () => null,
    });
    await impersonateAccount(CHAIN, 'anvil', ADDR_A.toLowerCase() as `0x${string}`);
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'anvil_impersonateAccount',
      params: [ADDR_A],
    });
    expect(readImpersonatedAccounts(CHAIN)).toEqual([ADDR_A]);
    const key = `${DEV_IMPERSONATED_STORAGE_PREFIX}${CHAIN}`;
    expect(localStorage.getItem(key)).toBe(JSON.stringify([ADDR_A]));
    await impersonateAccount(CHAIN, 'anvil', ADDR_A);
    expect(readImpersonatedAccounts(CHAIN)).toEqual([ADDR_A]);
    await stopImpersonatingAccount(CHAIN, 'anvil', ADDR_A);
    expect(readImpersonatedAccounts(CHAIN)).toEqual([]);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('does not record an account the node refused to impersonate', async () => {
    respond({});
    const error = await captureDevRpcError(impersonateAccount(CHAIN, 'hardhat', ADDR_A));
    expect(error.kind).toBe('unsupported');
    expect(readImpersonatedAccounts(CHAIN)).toEqual([]);
  });

  it('reads corrupt or foreign impersonated storage as empty', () => {
    const key = `${DEV_IMPERSONATED_STORAGE_PREFIX}${CHAIN}`;
    localStorage.setItem(key, '{"addresses":["0x1"]}');
    expect(readImpersonatedAccounts(CHAIN)).toEqual([]);
    localStorage.setItem(key, 'not-json');
    expect(readImpersonatedAccounts(CHAIN)).toEqual([]);
    localStorage.setItem(key, JSON.stringify(['0x1234', 42, ADDR_A.toLowerCase(), ADDR_A, null]));
    expect(readImpersonatedAccounts(CHAIN)).toEqual([ADDR_A]);
    clearImpersonatedAccounts(CHAIN);
    expect(readImpersonatedAccounts(CHAIN)).toEqual([]);
  });
});

describe('fetchDevAccounts', () => {
  it('merges local impersonated accounts and reads balance, nonce and code size', async () => {
    respond({
      eth_accounts: () => [ADDR_A.toLowerCase()],
      eth_getBalance: ([address]) =>
        String(address).toLowerCase() === ADDR_A.toLowerCase() ? '0xde0b6b3a7640000' : '0x0',
      eth_getTransactionCount: ([address]) =>
        String(address).toLowerCase() === ADDR_A.toLowerCase() ? '0x5' : '0x0',
      eth_getCode: ([address]) =>
        String(address).toLowerCase() === ADDR_A.toLowerCase() ? '0x6080604052' : '0x',
    });
    localStorage.setItem(
      `${DEV_IMPERSONATED_STORAGE_PREFIX}${CHAIN}`,
      JSON.stringify([ADDR_B.toLowerCase()]),
    );
    await expect(fetchDevAccounts(CHAIN)).resolves.toEqual([
      {
        address: ADDR_A,
        balanceWei: 10n ** 18n,
        nonce: 5,
        codeSize: 5,
        impersonated: false,
      },
      { address: ADDR_B, balanceWei: 0n, nonce: 0, codeSize: 0, impersonated: true },
    ]);
  });

  it('dedupes an impersonated address that is also unlocked, case-insensitively', async () => {
    respond({
      eth_accounts: () => [ADDR_A.toLowerCase()],
      eth_getBalance: () => '0x1',
      eth_getTransactionCount: () => '0x0',
      eth_getCode: () => '0x',
    });
    localStorage.setItem(`${DEV_IMPERSONATED_STORAGE_PREFIX}${CHAIN}`, JSON.stringify([ADDR_A]));
    const accounts = await fetchDevAccounts(CHAIN);
    expect(accounts).toEqual([
      { address: ADDR_A, balanceWei: 1n, nonce: 0, codeSize: 0, impersonated: true },
    ]);
  });

  it('caps the account list at 50', async () => {
    const many = Array.from(
      { length: 55 },
      (_unused, index) => `0x${(index + 1).toString(16).padStart(40, '0')}`,
    );
    respond({
      eth_accounts: () => many,
      eth_getBalance: () => '0x0',
      eth_getTransactionCount: () => '0x0',
      eth_getCode: () => '0x',
    });
    const accounts = await fetchDevAccounts(CHAIN);
    expect(accounts).toHaveLength(50);
    expect(accounts[0].address).toBe(many[0].toLowerCase().replace(/^0x/, '0x'));
  });

  it('propagates a failed balance read instead of reporting zeros', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'eth_accounts') return Promise.resolve([ADDR_A.toLowerCase()]);
      if (args.method === 'eth_getBalance') {
        return Promise.reject(rpcFailure(-32005, 'rate limited'));
      }
      return Promise.resolve('0x0');
    });
    const error = await captureDevRpcError(fetchDevAccounts(CHAIN));
    expect(error.kind).toBe('rejected');
  });

  it('rejects a non-list eth_accounts answer', async () => {
    respond({ eth_accounts: () => 'nope' });
    const error = await captureDevRpcError(fetchDevAccounts(CHAIN));
    expect(error.kind).toBe('unknown');
  });
});

describe('account mutators', () => {
  it('sets the balance with a padded hex quantity', async () => {
    respond({ anvil_setBalance: () => null });
    await setAccountBalance(CHAIN, 'anvil', ADDR_A, 1000n);
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'anvil_setBalance',
      params: [ADDR_A, word('3e8')],
    });
  });

  it('falls back to the other node prefix only when the balance setter is unsupported', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'anvil_setBalance') {
        return Promise.reject(rpcFailure(-32601, 'Method not found'));
      }
      return Promise.resolve(true);
    });
    await setAccountBalance(CHAIN, 'anvil', ADDR_A, 1000n);
    expect(methodsCalled()).toEqual(['anvil_setBalance', 'hardhat_setBalance']);

    mockRequest.mockClear();
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'boom'));
    const error = await captureDevRpcError(setAccountBalance(CHAIN, 'anvil', ADDR_A, 1n));
    expect(error.kind).toBe('rejected');
    expect(methodsCalled()).toEqual(['anvil_setBalance']);
  });

  it('rejects a negative balance before calling the node', async () => {
    await expect(setAccountBalance(CHAIN, 'anvil', ADDR_A, -1n)).rejects.toThrow(
      'cannot be negative',
    );
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('sets the nonce with a padded hex quantity and validates it', async () => {
    respond({ hardhat_setNonce: () => true });
    await setAccountNonce(CHAIN, 'hardhat', ADDR_A, 5);
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'hardhat_setNonce',
      params: [ADDR_A, word('5')],
    });
    await expect(setAccountNonce(CHAIN, 'hardhat', ADDR_A, 1.5)).rejects.toThrow(
      'non-negative whole number',
    );
    await expect(setAccountNonce(CHAIN, 'hardhat', ADDR_A, -1)).rejects.toThrow(
      'non-negative whole number',
    );
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('sets contract code and rejects non-hex code', async () => {
    respond({ anvil_setCode: () => null });
    await setAccountCode(CHAIN, 'anvil', ADDR_A, '0x6001');
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'anvil_setCode',
      params: [ADDR_A, '0x6001'],
    });
    await expect(setAccountCode(CHAIN, 'anvil', ADDR_A, '0xzz')).rejects.toThrow(
      'Contract code must be a 0x-prefixed hex string',
    );
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('pads storage slot and value into 32-byte words', async () => {
    respond({ anvil_setStorageAt: () => true });
    await setAccountStorage(CHAIN, 'anvil', ADDR_A, '0x1', '0x2a');
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'anvil_setStorageAt',
      params: [ADDR_A, word('1'), word('2a')],
    });
  });

  it('rejects invalid storage words before calling the node', async () => {
    await expect(
      setAccountStorage(CHAIN, 'anvil', ADDR_A, 'slot' as `0x${string}`, '0x1'),
    ).rejects.toThrow('Storage slot must be a 0x-prefixed hex string');
    await expect(
      setAccountStorage(CHAIN, 'anvil', ADDR_A, '0x1', `0x${'ab'.repeat(33)}`),
    ).rejects.toThrow('Storage value must fit in one 32-byte word');
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('mining and time controls', () => {
  it('validates the requested block count', async () => {
    for (const count of [0, 1.5, DEV_MAX_MINE_BLOCKS + 1]) {
      await expect(mineBlocks(CHAIN, 'anvil', count)).rejects.toThrow(
        `between 1 and ${DEV_MAX_MINE_BLOCKS}`,
      );
    }
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('mines with the node-specific hex count', async () => {
    respond({ hardhat_mine: () => true });
    await mineBlocks(CHAIN, 'hardhat', 5);
    expect(mockRequest).toHaveBeenCalledWith({ method: 'hardhat_mine', params: ['0x5'] });
    mockRequest.mockClear();
    respond({ anvil_mine: () => null });
    await mineBlocks(CHAIN, 'anvil', 3);
    expect(mockRequest).toHaveBeenCalledWith({ method: 'anvil_mine', params: ['0x3'] });
  });

  it('falls back to one evm_mine call per block when the count method is unsupported', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'hardhat_mine') {
        return Promise.reject(rpcFailure(-32601, 'Method not found'));
      }
      return Promise.resolve('0x0');
    });
    await mineBlocks(CHAIN, 'hardhat', 3);
    expect(methodsCalled()).toEqual(['hardhat_mine', 'evm_mine', 'evm_mine', 'evm_mine']);
  });

  it('refuses counts above the evm_mine fallback cap instead of under-mining', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'hardhat_mine') {
        return Promise.reject(rpcFailure(-32601, 'Method not found'));
      }
      return Promise.resolve('0x0');
    });
    await expect(mineBlocks(CHAIN, 'hardhat', 21)).rejects.toThrow('limited to 20 blocks');
    expect(methodsCalled()).toEqual(['hardhat_mine']);
  });

  it('propagates non-unsupported mine failures without falling back', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'boom'));
    const error = await captureDevRpcError(mineBlocks(CHAIN, 'anvil', 1));
    expect(error.kind).toBe('rejected');
    expect(methodsCalled()).toEqual(['anvil_mine']);
  });

  it('reads automine from the node-specific getter', async () => {
    respond({ anvil_getAutomine: () => false });
    await expect(getAutomine(CHAIN, 'anvil')).resolves.toBe(false);
    expect(mockRequest).toHaveBeenCalledWith({ method: 'anvil_getAutomine', params: [] });
  });

  it('returns null when the automine getter is unsupported', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32601, 'Method not found'));
    await expect(getAutomine(CHAIN, 'hardhat')).resolves.toBeNull();
  });

  it('propagates non-unsupported automine getter failures', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'boom'));
    const error = await captureDevRpcError(getAutomine(CHAIN, 'anvil'));
    expect(error.kind).toBe('rejected');
  });

  it('sets automine with the kind-specific method order', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'anvil_setAutomine') {
        return Promise.reject(rpcFailure(-32601, 'Method not found'));
      }
      return Promise.resolve(null);
    });
    await setAutomine(CHAIN, 'anvil', false);
    expect(calls()).toEqual([
      { method: 'anvil_setAutomine', params: [false] },
      { method: 'evm_setAutomine', params: [false] },
    ]);
    mockRequest.mockClear();
    respond({ evm_setAutomine: () => true });
    await setAutomine(CHAIN, 'hardhat', true);
    expect(calls()).toEqual([{ method: 'evm_setAutomine', params: [true] }]);
  });

  it('does not fall back when the automine setter is rejected', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'paused'));
    const error = await captureDevRpcError(setAutomine(CHAIN, 'anvil', true));
    expect(error.kind).toBe('rejected');
    expect(methodsCalled()).toEqual(['anvil_setAutomine']);
  });

  it('reads the interval mining milliseconds and treats Anvil null as off (seconds -> ms)', async () => {
    respond({ anvil_getIntervalMining: () => 2 });
    await expect(getIntervalMining(CHAIN, 'anvil')).resolves.toBe(2000);
    respond({ anvil_getIntervalMining: () => null });
    await expect(getIntervalMining(CHAIN, 'anvil')).resolves.toBe(0);
  });

  it('returns null when no interval getter is supported', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32601, 'Method not found'));
    await expect(getIntervalMining(CHAIN, 'hardhat')).resolves.toBeNull();
    expect(methodsCalled()).toEqual(['hardhat_getIntervalMining', 'evm_getIntervalMining']);
  });

  it('converts Anvil milliseconds to whole seconds and turns null into 0', async () => {
    respond({ anvil_setIntervalMining: () => null });
    await setIntervalMining(CHAIN, 'anvil', 2500);
    await setIntervalMining(CHAIN, 'anvil', 400);
    await setIntervalMining(CHAIN, 'anvil', null);
    expect(calls()).toEqual([
      { method: 'anvil_setIntervalMining', params: [3] },
      { method: 'anvil_setIntervalMining', params: [1] },
      { method: 'anvil_setIntervalMining', params: [0] },
    ]);
  });

  it('falls back to evm_setIntervalMining on anvil (milliseconds) and uses it directly on hardhat', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'anvil_setIntervalMining') {
        return Promise.reject(rpcFailure(-32601, 'Method not found'));
      }
      return Promise.resolve(null);
    });
    await setIntervalMining(CHAIN, 'anvil', 500);
    expect(calls()).toEqual([
      { method: 'anvil_setIntervalMining', params: [1] },
      { method: 'evm_setIntervalMining', params: [500] },
    ]);
    mockRequest.mockClear();
    respond({ evm_setIntervalMining: () => null });
    await setIntervalMining(CHAIN, 'hardhat', 750);
    expect(calls()).toEqual([{ method: 'evm_setIntervalMining', params: [750] }]);
  });

  it('validates the mining interval', async () => {
    await expect(setIntervalMining(CHAIN, 'anvil', -1)).rejects.toThrow(
      'whole number of milliseconds',
    );
    await expect(setIntervalMining(CHAIN, 'anvil', 1.5)).rejects.toThrow(
      'whole number of milliseconds',
    );
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('increases time and returns the node offset', async () => {
    respond({ evm_increaseTime: () => 30 });
    await expect(increaseTime(CHAIN, 30)).resolves.toBe(30);
    expect(mockRequest).toHaveBeenCalledWith({ method: 'evm_increaseTime', params: [30] });
  });

  it('parses a hex time offset and rejects a non-numeric one', async () => {
    respond({ evm_increaseTime: () => '0x1e' });
    await expect(increaseTime(CHAIN, 30)).resolves.toBe(30);
    respond({ evm_increaseTime: () => null });
    const error = await captureDevRpcError(increaseTime(CHAIN, 30));
    expect(error.kind).toBe('unknown');
  });

  it('validates the time offset', async () => {
    await expect(increaseTime(CHAIN, 1.5)).rejects.toThrow('whole number');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('sets the next block timestamp as a JSON number', async () => {
    respond({ evm_setNextBlockTimestamp: () => null });
    await setNextBlockTimestamp(CHAIN, 1_700_000_000);
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'evm_setNextBlockTimestamp',
      params: [1_700_000_000],
    });
    await expect(setNextBlockTimestamp(CHAIN, -5)).rejects.toThrow('non-negative whole number');
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});

describe('snapshots', () => {
  const snapshotKey = `${DEV_SNAPSHOTS_STORAGE_PREFIX}${CHAIN}`;

  it('takes snapshots with trimmed labels and default numbering', async () => {
    let nextId = 0;
    respond({ evm_snapshot: () => `0x${(nextId++).toString(16)}` });
    const first = await takeSnapshot(CHAIN, '  before pay  ');
    const second = await takeSnapshot(CHAIN);
    expect(first).toMatchObject({ id: '0x0', label: 'before pay' });
    expect(second).toMatchObject({ id: '0x1', label: 'Snapshot 2' });
    expect(typeof first.createdAt).toBe('number');
    expect(readSnapshots(CHAIN)).toEqual([first, second]);
    expect(JSON.parse(localStorage.getItem(snapshotKey) ?? 'null')).toHaveLength(2);
  });

  it('removes the reverted snapshot and every newer one, keeping older ones', async () => {
    const ids = ['0x0', '0x1', '0x2'];
    let index = 0;
    respond({ evm_snapshot: () => ids[index++], evm_revert: () => true });
    await takeSnapshot(CHAIN);
    await takeSnapshot(CHAIN);
    await takeSnapshot(CHAIN);
    await revertSnapshot(CHAIN, '0x1');
    expect(mockRequest).toHaveBeenLastCalledWith({ method: 'evm_revert', params: ['0x1'] });
    expect(readSnapshots(CHAIN).map(snapshot => snapshot.id)).toEqual(['0x0']);
  });

  it('clears local snapshot state when the last snapshot is reverted', async () => {
    respond({ evm_snapshot: () => '0x0', evm_revert: () => true });
    await takeSnapshot(CHAIN);
    await revertSnapshot(CHAIN, '0x0');
    expect(readSnapshots(CHAIN)).toEqual([]);
    expect(localStorage.getItem(snapshotKey)).toBeNull();
  });

  it('rejects a snapshot revert the node refuses and keeps the local list', async () => {
    respond({ evm_snapshot: () => '0x0', evm_revert: () => false });
    await takeSnapshot(CHAIN);
    const error = await captureDevRpcError(revertSnapshot(CHAIN, '0x0'));
    expect(error.kind).toBe('rejected');
    expect(error.message).toContain('rejected the revert');
    expect(readSnapshots(CHAIN)).toHaveLength(1);
  });

  it('clears snapshots on demand', async () => {
    respond({ evm_snapshot: () => '0x0' });
    await takeSnapshot(CHAIN);
    clearSnapshots(CHAIN);
    expect(readSnapshots(CHAIN)).toEqual([]);
  });

  it('reads corrupt snapshot storage as an empty list and filters malformed entries', () => {
    localStorage.setItem(snapshotKey, '{not json');
    expect(readSnapshots(CHAIN)).toEqual([]);
    localStorage.setItem(snapshotKey, JSON.stringify({ id: '0x0' }));
    expect(readSnapshots(CHAIN)).toEqual([]);
    localStorage.setItem(
      snapshotKey,
      JSON.stringify([
        { id: '0x0', label: 'ok', createdAt: 1 },
        { id: 2, label: 'bad', createdAt: 2 },
        null,
        { id: '0x1', label: 'bad', createdAt: 'soon' },
      ]),
    );
    expect(readSnapshots(CHAIN)).toEqual([{ id: '0x0', label: 'ok', createdAt: 1 }]);
  });
});

describe('pending pool', () => {
  const poolTx = (overrides: Record<string, unknown>): Record<string, unknown> => ({
    hash: TX_HASH,
    from: ADDR_A.toLowerCase(),
    to: ADDR_B.toLowerCase(),
    nonce: '0x0',
    value: '0x0',
    gas: '0x5208',
    input: '0x',
    ...overrides,
  });

  it('parses pending and queued transactions, sorted pending-first then by nonce', async () => {
    const hashA = `0x${'aa'.repeat(32)}`;
    const hashB = `0x${'bb'.repeat(32)}`;
    const hashC = `0x${'cc'.repeat(32)}`;
    respond({
      txpool_content: () => ({
        pending: {
          [ADDR_A.toLowerCase()]: {
            '0x2': poolTx({
              hash: hashA,
              nonce: '0x2',
              value: '0x10',
              input: '0xa9059cbb',
              maxFeePerGas: '0x3b9aca00',
              maxPriorityFeePerGas: '0x3b9aca00',
              gasPrice: '0x77359400',
            }),
          },
          [ADDR_B.toLowerCase()]: {
            '0x0': poolTx({ hash: hashB, from: ADDR_B.toLowerCase(), to: null, nonce: '0x0' }),
          },
        },
        queued: {
          [ADDR_A.toLowerCase()]: {
            '0x5': poolTx({ hash: hashC, nonce: '0x5', gasPrice: '0x1' }),
          },
        },
      }),
    });
    const result = await fetchPendingPool(CHAIN);
    expect(result.supported).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.transactions.map(tx => [tx.status, tx.nonce, tx.from])).toEqual([
      ['pending', 0, ADDR_B.toLowerCase()],
      ['pending', 2, ADDR_A.toLowerCase()],
      ['queued', 5, ADDR_A.toLowerCase()],
    ]);
    const [first, second, third] = result.transactions;
    expect(first).toMatchObject({ hash: hashB, to: null, valueWei: 0n, gas: 21000n, data: '0x' });
    expect(second).toEqual({
      hash: hashA,
      from: ADDR_A.toLowerCase(),
      to: ADDR_B.toLowerCase(),
      nonce: 2,
      valueWei: 16n,
      gas: 21000n,
      data: '0xa9059cbb',
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
      gasPrice: 2_000_000_000n,
      status: 'pending',
    });
    expect(third).toMatchObject({ hash: hashC, gasPrice: 1n, status: 'queued' });
    expect(third.maxFeePerGas).toBeUndefined();
  });

  it('reports an honest unsupported result when the node rejects txpool_content', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32004, 'Method txpool_content is not supported'));
    await expect(fetchPendingPool(CHAIN)).resolves.toEqual({
      supported: false,
      transactions: [],
      reason: 'This node does not expose its transaction pool (txpool_content is not supported).',
    });
  });

  it('propagates non-unsupported pool failures', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'boom'));
    const error = await captureDevRpcError(fetchPendingPool(CHAIN));
    expect(error.kind).toBe('rejected');
  });

  it('sorts by nonce, skips malformed entries and caps the result at 100', async () => {
    const entries: Record<string, unknown> = {};
    for (let nonce = 0; nonce < 120; nonce += 1) {
      const hexNonce = `0x${nonce.toString(16)}`;
      entries[hexNonce] = poolTx({
        hash: `0x${nonce.toString(16).padStart(64, '0')}`,
        nonce: hexNonce,
      });
    }
    entries.bad = { hash: 'not-a-hash' };
    entries['0x200'] = poolTx({ hash: `0x${'ee'.repeat(32)}`, nonce: '0x200' });
    respond({
      txpool_content: () => ({ pending: { [ADDR_A.toLowerCase()]: entries }, queued: {} }),
    });
    const result = await fetchPendingPool(CHAIN);
    expect(result.supported).toBe(true);
    expect(result.transactions).toHaveLength(100);
    expect(result.transactions.map(tx => tx.nonce)).toEqual(
      Array.from({ length: 100 }, (_unused, nonce) => nonce),
    );
  });

  it('drops a pending transaction and validates the hash', async () => {
    respond({ anvil_dropTransaction: () => TX_HASH });
    await dropTransaction(CHAIN, 'anvil', TX_HASH);
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'anvil_dropTransaction',
      params: [TX_HASH],
    });
    await expect(dropTransaction(CHAIN, 'anvil', '0x1234')).rejects.toThrow(
      '32-byte 0x-prefixed hash',
    );
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('falls back to the other node prefix when drop is unsupported', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'anvil_dropTransaction') {
        return Promise.reject(rpcFailure(-32601, 'Method not found'));
      }
      return Promise.resolve(true);
    });
    await dropTransaction(CHAIN, 'anvil', TX_HASH);
    expect(methodsCalled()).toEqual(['anvil_dropTransaction', 'hardhat_dropTransaction']);
  });

  it('reports a false drop result as rejected', async () => {
    respond({ hardhat_dropTransaction: () => false });
    const error = await captureDevRpcError(dropTransaction(CHAIN, 'hardhat', TX_HASH));
    expect(error.kind).toBe('rejected');
    expect(error.message).toContain('did not drop');
  });
});

describe('sending and replacing transactions', () => {
  const sentHash = `0x${'cd'.repeat(32)}`;

  it('sends a full transaction body with padded hex quantities', async () => {
    respond({ eth_sendTransaction: () => sentHash });
    const hash = await sendFromNodeAccount(CHAIN, {
      from: ADDR_A,
      to: ADDR_B.toLowerCase(),
      data: '0x1234',
      valueWei: 5n,
      nonce: 3,
      gas: 21000n,
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    });
    expect(hash).toBe(sentHash);
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'eth_sendTransaction',
      params: [
        {
          from: ADDR_A,
          to: ADDR_B,
          data: '0x1234',
          value: word('5'),
          nonce: word('3'),
          gas: word('5208'),
          maxFeePerGas: word('2'),
          maxPriorityFeePerGas: word('1'),
        },
      ],
    });
  });

  it('omits optional fields and treats a blank to as contract creation', async () => {
    respond({ eth_sendTransaction: () => sentHash });
    await sendFromNodeAccount(CHAIN, { from: ADDR_A, to: '   ' });
    expect(sentObject()).toEqual({ from: ADDR_A, data: '0x' });
  });

  it('rejects a non-hash answer from eth_sendTransaction', async () => {
    respond({ eth_sendTransaction: () => '0x1234' });
    const error = await captureDevRpcError(
      sendFromNodeAccount(CHAIN, { from: ADDR_A, to: ADDR_B }),
    );
    expect(error.kind).toBe('unknown');
  });

  it('validates calldata and addresses before calling the node', async () => {
    await expect(
      sendFromNodeAccount(CHAIN, { from: ADDR_A, to: ADDR_B, data: 'hello' }),
    ).rejects.toThrow('Calldata must be a 0x-prefixed hex string');
    await expect(sendFromNodeAccount(CHAIN, { from: '0x1234', to: ADDR_B })).rejects.toThrow(
      'From address',
    );
    await expect(sendFromNodeAccount(CHAIN, { from: ADDR_A, to: '0x1234' })).rejects.toThrow(
      'To address',
    );
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('passes the nonce and fees through when replacing a transaction', async () => {
    respond({ eth_sendTransaction: () => sentHash });
    const hash = await replaceTransaction(CHAIN, 'hardhat', {
      from: ADDR_A,
      to: ADDR_B,
      data: '0x',
      nonce: 0,
      gas: 21000n,
      maxFeePerGas: 20n,
      maxPriorityFeePerGas: 2n,
    });
    expect(hash).toBe(sentHash);
    expect(sentObject()).toEqual({
      from: ADDR_A,
      to: ADDR_B,
      data: '0x',
      nonce: word('0'),
      gas: word('5208'),
      maxFeePerGas: word('14'),
      maxPriorityFeePerGas: word('2'),
    });
  });

  it('surfaces an underpriced replacement as rejected with the node message', async () => {
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'replacement transaction underpriced'));
    const error = await captureDevRpcError(
      replaceTransaction(CHAIN, 'hardhat', {
        from: ADDR_A,
        to: ADDR_B,
        nonce: 4,
        maxFeePerGas: 1n,
      }),
    );
    expect(error.kind).toBe('rejected');
    expect(error.method).toBe('eth_sendTransaction');
    expect(error.code).toBe(-32000);
    expect(error.message).toBe(
      'hardhat rejected the replacement transaction for nonce 4: replacement transaction underpriced',
    );
  });
});

describe('resetNode', () => {
  const clearedCounts = { contractSources: 2, storageLayouts: 1, blocks: 4, transactions: 9 };

  it('resets without fork params, clears local node state and acknowledges the new head', async () => {
    let snapshots = 0;
    respond({
      anvil_reset: () => null,
      eth_blockNumber: () => '0x5',
      evm_snapshot: () => `0x${(snapshots++).toString(16)}`,
      anvil_impersonateAccount: () => null,
    });
    mockClearChainCachedData.mockResolvedValue(clearedCounts);
    await takeSnapshot(CHAIN);
    await impersonateAccount(CHAIN, 'anvil', ADDR_A);
    mockRequest.mockClear();
    const result = await resetNode(CHAIN, 'anvil');
    expect(result).toEqual({ newHead: 5, cleared: clearedCounts, clearError: null });
    expect(methodsCalled()).toEqual(['anvil_reset', 'eth_blockNumber']);
    expect(mockRequest).toHaveBeenCalledWith({ method: 'anvil_reset', params: [] });
    expect(readSnapshots(CHAIN)).toEqual([]);
    expect(readImpersonatedAccounts(CHAIN)).toEqual([]);
    expect(mockAcknowledgeChainReset).toHaveBeenCalledWith(CHAIN, 5);
    expect(mockClearChainCachedData).toHaveBeenCalledWith(CHAIN);
  });

  it('sends the trimmed fork URL and falls back to the other prefix when unsupported', async () => {
    mockRequest.mockImplementation((args: RpcCall) => {
      if (args.method === 'anvil_reset') {
        return Promise.reject(rpcFailure(-32601, 'Method not found'));
      }
      if (args.method === 'eth_blockNumber') return Promise.resolve('0x0');
      return Promise.resolve(true);
    });
    mockClearChainCachedData.mockResolvedValue(clearedCounts);
    const result = await resetNode(CHAIN, 'anvil', '  http://127.0.0.1:8545  ');
    expect(result.newHead).toBe(0);
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'hardhat_reset',
      params: [{ forking: { jsonRpcUrl: 'http://127.0.0.1:8545' } }],
    });
    expect(methodsCalled().slice(0, 2)).toEqual(['anvil_reset', 'hardhat_reset']);
  });

  it('ignores a whitespace-only fork URL', async () => {
    respond({ hardhat_reset: () => true, eth_blockNumber: () => '0x0' });
    mockClearChainCachedData.mockResolvedValue(clearedCounts);
    await resetNode(CHAIN, 'hardhat', '   ');
    expect(mockRequest).toHaveBeenCalledWith({ method: 'hardhat_reset', params: [] });
  });

  it('keeps the reset successful when the cache clear fails', async () => {
    respond({ anvil_reset: () => null, eth_blockNumber: () => '0x3' });
    mockClearChainCachedData.mockRejectedValue(
      new Error('The cache-clear endpoint answered without a cleared-counts object.'),
    );
    const result = await resetNode(CHAIN, 'anvil');
    expect(result).toEqual({
      newHead: 3,
      cleared: null,
      clearError: 'The cache-clear endpoint answered without a cleared-counts object.',
    });
    expect(mockAcknowledgeChainReset).toHaveBeenCalledWith(CHAIN, 3);
  });

  it('falls back to head 0 when the post-reset head read fails', async () => {
    respond({ anvil_reset: () => null });
    mockClearChainCachedData.mockResolvedValue(clearedCounts);
    const result = await resetNode(CHAIN, 'anvil');
    expect(result).toEqual({ newHead: 0, cleared: clearedCounts, clearError: null });
    expect(mockAcknowledgeChainReset).toHaveBeenCalledWith(CHAIN, 0);
  });

  it('does not clear local state or acknowledge when the reset call itself fails', async () => {
    respond({ evm_snapshot: () => '0x0' });
    await takeSnapshot(CHAIN);
    mockRequest.mockRejectedValue(rpcFailure(-32000, 'fork failed'));
    const error = await captureDevRpcError(resetNode(CHAIN, 'anvil', 'http://127.0.0.1:1'));
    expect(error.kind).toBe('rejected');
    expect(readSnapshots(CHAIN)).toHaveLength(1);
    expect(mockAcknowledgeChainReset).not.toHaveBeenCalled();
    expect(mockClearChainCachedData).not.toHaveBeenCalled();
  });
});

describe('useDevNode', () => {
  it('returns a fresh cached probe synchronously without re-requesting', async () => {
    respond({ web3_clientVersion: () => 'anvil/v1.7.1' });
    const probed = await probeDevNode(CHAIN);
    mockRequest.mockClear();
    const { result } = renderHook(() => useDevNode(CHAIN));
    expect(result.current).toEqual({ checking: false, probe: probed });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('resolves to a quiet error probe when the client has no request method', async () => {
    mockCreateRpcClient.mockResolvedValue({});
    const { result } = renderHook(() => useDevNode(CHAIN));
    expect(result.current).toEqual({ checking: true, probe: null });
    await waitFor(() => expect(result.current.checking).toBe(false));
    const probe = result.current.probe;
    expect(probe).toMatchObject({ status: 'error', chainId: CHAIN });
    expect(probe?.status === 'error' ? probe.message : '').toContain(
      'cannot send raw JSON-RPC requests',
    );
  });

  it('discards a stale resolution after the chain changes', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const requestForChain: Record<
      number,
      (args: { method: string; params?: unknown[] }) => Promise<unknown>
    > = {
      1: () => first.promise,
      2: () => second.promise,
    };
    mockCreateRpcClient.mockImplementation(async (chainId: number) => ({
      request: requestForChain[chainId],
    }));
    const { result, rerender } = renderHook(
      ({ chainId }: { chainId: number }) => useDevNode(chainId),
      { initialProps: { chainId: 1 } },
    );
    expect(result.current).toEqual({ checking: true, probe: null });
    rerender({ chainId: 2 });
    expect(result.current).toEqual({ checking: true, probe: null });
    await act(async () => {
      second.resolve('HardhatNetwork/2.22.17/@nomicfoundation/edr/0.3.5');
    });
    await waitFor(() =>
      expect(result.current.probe).toMatchObject({ status: 'dev', kind: 'hardhat', chainId: 2 }),
    );
    await act(async () => {
      first.resolve('anvil/v1.7.1');
    });
    expect(result.current.probe).toMatchObject({ status: 'dev', kind: 'hardhat', chainId: 2 });
  });
});

describe('storage key manifest', () => {
  it('declares literal prefixes and non-backed-up manifest entries for the dev-node locals', () => {
    expect(DEV_SNAPSHOTS_STORAGE_PREFIX).toBe('be:devSnapshots:');
    expect(DEV_IMPERSONATED_STORAGE_PREFIX).toBe('be:devImpersonated:');
    const snapshotsEntry = STORAGE_KEY_MANIFEST.find(entry => entry.id === 'devSnapshots');
    expect(snapshotsEntry).toMatchObject({
      kind: 'prefix',
      prefix: 'be:devSnapshots:',
      owner: 'src/services/devNode.ts',
      includeInBackup: false,
    });
    const impersonatedEntry = STORAGE_KEY_MANIFEST.find(entry => entry.id === 'devImpersonated');
    expect(impersonatedEntry).toMatchObject({
      kind: 'prefix',
      prefix: 'be:devImpersonated:',
      owner: 'src/services/devNode.ts',
      includeInBackup: false,
    });
    expect(snapshotsEntry?.includeInBackup === false ? snapshotsEntry.excludeReason : '').toContain(
      'evm_snapshot',
    );
    expect(
      impersonatedEntry?.includeInBackup === false ? impersonatedEntry.excludeReason : '',
    ).toContain('impersonated');
  });
});
