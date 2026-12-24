// Local dev-node console service layer (plan 8.3). The Dev page and the contract Write
// panel code against these exports. Every function talks straight to the user's selected
// chain RPC (ADR-0001 / ADR-0007) — no backend routes, nothing persisted server-side.
//
// Method maps were probed against Anvil 1.7.1 and Hardhat 2.22.17 (EDR 0.3.5): Anvil also
// answers the hardhat_* aliases except hardhat_setAutomine, Hardhat rejects anvil_* and
// uses evm_* for mining controls. Fallbacks run only when a method is 'unsupported'.
import { useEffect, useState } from 'react';
import { getAddress, isAddress, isHex, pad, toHex, type Hex } from 'viem';
import { createRpcClient } from '@/util/realTimeData';
import { DEV_IMPERSONATED_STORAGE_PREFIX, DEV_SNAPSHOTS_STORAGE_PREFIX } from '@/util/storageKeys';
import { readStorageItem, removeStorageItem, writeStorageItem } from '@/util/storageAccess';
import {
  acknowledgeChainReset,
  clearChainCachedData,
  type ClearedChainCacheData,
} from './chainReset';

export type DevNodeKind = 'anvil' | 'hardhat';

export type DevNodeProbe =
  | { status: 'dev'; kind: DevNodeKind; clientVersion: string; chainId: number }
  | { status: 'not-dev'; clientVersion: string | null; chainId: number }
  | { status: 'error'; message: string; chainId: number };

export type DevRpcErrorKind = 'unsupported' | 'timeout' | 'rejected' | 'unknown';

export class DevRpcError extends Error {
  readonly method: string;
  readonly kind: DevRpcErrorKind;
  readonly code: number | undefined;

  constructor(message: string, options: { method: string; kind: DevRpcErrorKind; code?: number }) {
    super(message);
    this.name = 'DevRpcError';
    this.method = options.method;
    this.kind = options.kind;
    this.code = options.code;
  }
}

export const DEV_RPC_TIMEOUT_MS = 8000;
/** NavLinks probes every chain it renders, so a silent RPC must not eat the full budget. */
export const DEV_PROBE_TIMEOUT_MS = 5000;
export const DEV_PROBE_TTL_MS = 30_000;
export const DEV_MAX_MINE_BLOCKS = 100;
/** evm_mine mines one block per call; larger counts are refused rather than under-mined. */
const EVM_MINE_FALLBACK_MAX = 20;
const DEV_ACCOUNTS_CAP = 50;
const DEV_POOL_CAP = 100;

export type DevAccount = {
  address: `0x${string}`;
  balanceWei: bigint;
  nonce: number;
  codeSize: number;
  impersonated: boolean;
};

export type DevSnapshot = {
  id: string;
  label: string;
  createdAt: number;
};

export type DevPoolTx = {
  hash: `0x${string}`;
  from: string;
  to: string | null;
  nonce: number;
  valueWei: bigint;
  gas: bigint;
  data: string;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  gasPrice?: bigint;
  status: 'pending' | 'queued';
};

export type DevPoolResult = {
  supported: boolean;
  transactions: DevPoolTx[];
  reason?: string;
};

export type DevTransactionInput = {
  from: `0x${string}`;
  to: string;
  data?: string;
  valueWei?: bigint;
  nonce?: number;
  gas?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
};

export type DevResetResult = {
  newHead: number;
  cleared: ClearedChainCacheData | null;
  clearError: string | null;
};

// Raw JSON-RPC method names are outside viem's typed client schema; call through this view.
type RpcRequester = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const readText = (holder: Record<string, unknown>, key: string): string | null => {
  const value = holder[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
};

const UNSUPPORTED_CODES: readonly number[] = [-32601, -32004];
const UNSUPPORTED_METHOD_RE = /method .*not (found|supported)|not supported/i;

// The node's own wording first; viem wraps it with "RPC Request failed." and docs links.
const nodeWording = (holder: Record<string, unknown>): string | null =>
  readText(holder, 'details') ?? readText(holder, 'shortMessage') ?? readText(holder, 'message');

function toDevRpcError(error: unknown, method: string): DevRpcError {
  if (error instanceof DevRpcError) return error;
  const seen = new Set<unknown>();
  let code: number | undefined;
  let nodeText: string | null = null;
  let outermostText: string | null = null;
  let unsupported = false;
  let timedOut = false;
  let current: unknown = error;
  for (let depth = 0; isRecord(current) && !seen.has(current) && depth < 8; depth += 1) {
    seen.add(current);
    const wording = nodeWording(current);
    if (depth === 0) outermostText = wording ?? String(error);
    if (wording !== null && UNSUPPORTED_METHOD_RE.test(wording)) unsupported = true;
    if (current.name === 'TimeoutError') timedOut = true;
    if (typeof current.code === 'number') {
      // Deepest coded object wins: on viem's chain that is the node's own error object.
      code = current.code;
      nodeText = wording;
      if (UNSUPPORTED_CODES.includes(current.code)) unsupported = true;
    }
    current = current.cause;
  }
  const kind: DevRpcErrorKind = timedOut
    ? 'timeout'
    : unsupported
      ? 'unsupported'
      : code === undefined
        ? 'unknown'
        : 'rejected';
  return new DevRpcError(nodeText ?? outermostText ?? `RPC method ${method} failed`, {
    method,
    kind,
    code,
  });
}

async function requestRaw(chainId: number, method: string, params: unknown[]): Promise<unknown> {
  const client: unknown = await createRpcClient(chainId);
  const request = isRecord(client)
    ? (client.request as RpcRequester['request'] | undefined)
    : undefined;
  if (typeof request !== 'function') {
    throw new DevRpcError(
      `The browser RPC client for chain ${chainId} cannot send raw JSON-RPC requests (${method}).`,
      { method, kind: 'unknown' },
    );
  }
  return request.call(client, { method, params });
}

export async function devRpc(
  chainId: number,
  method: string,
  params: unknown[],
  timeoutMs: number = DEV_RPC_TIMEOUT_MS,
): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      requestRaw(chainId, method, params),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new DevRpcError(`${method} did not answer within ${timeoutMs} ms`, {
              method,
              kind: 'timeout',
            }),
          );
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    throw toDevRpcError(error, method);
  } finally {
    clearTimeout(timer);
  }
}

type ProbeCacheEntry = { probedAt: number; probe: DevNodeProbe };

const probeCache = new Map<number, ProbeCacheEntry>();
const probeInFlight = new Map<number, Promise<DevNodeProbe>>();
let probeGeneration = 0;

const freshProbe = (chainId: number): DevNodeProbe | null => {
  const entry = probeCache.get(chainId);
  return entry !== undefined && Date.now() - entry.probedAt < DEV_PROBE_TTL_MS ? entry.probe : null;
};

const classifyClientVersion = (clientVersion: string | null): DevNodeKind | null => {
  const normalized = clientVersion?.toLowerCase() ?? '';
  if (normalized.includes('anvil')) return 'anvil';
  if (normalized.includes('hardhat')) return 'hardhat';
  return null;
};

const probeFailure = (error: unknown): string =>
  error instanceof Error && error.message.trim() !== ''
    ? error.message
    : 'The dev-node probe failed.';

async function probeUncached(chainId: number): Promise<DevNodeProbe> {
  let rawVersion: unknown;
  try {
    rawVersion = await devRpc(chainId, 'web3_clientVersion', [], DEV_PROBE_TIMEOUT_MS);
  } catch (error) {
    return { status: 'error', message: probeFailure(error), chainId };
  }
  const clientVersion =
    typeof rawVersion === 'string' && rawVersion.trim() !== '' ? rawVersion : null;
  const kind = classifyClientVersion(clientVersion);
  if (kind !== null && clientVersion !== null) {
    return { status: 'dev', kind, clientVersion, chainId };
  }
  // Unrecognized name: Anvil answers anvil_nodeInfo, real networks reject it as unsupported.
  try {
    await devRpc(chainId, 'anvil_nodeInfo', [], DEV_PROBE_TIMEOUT_MS);
    return { status: 'dev', kind: 'anvil', clientVersion: clientVersion ?? 'unknown', chainId };
  } catch (error) {
    if (error instanceof DevRpcError && error.kind === 'unsupported') {
      return { status: 'not-dev', clientVersion, chainId };
    }
    return { status: 'error', message: probeFailure(error), chainId };
  }
}

export async function probeDevNode(chainId: number): Promise<DevNodeProbe> {
  const cached = freshProbe(chainId);
  if (cached !== null) return cached;
  const inFlight = probeInFlight.get(chainId);
  if (inFlight !== undefined) return inFlight;
  const generation = probeGeneration;
  const pending = probeUncached(chainId)
    .then(probe => {
      if (generation === probeGeneration) {
        probeCache.set(chainId, { probedAt: Date.now(), probe });
      }
      return probe;
    })
    .finally(() => {
      if (probeInFlight.get(chainId) === pending) probeInFlight.delete(chainId);
    });
  probeInFlight.set(chainId, pending);
  return pending;
}

export function clearDevNodeProbeCache(): void {
  probeGeneration += 1;
  probeCache.clear();
  probeInFlight.clear();
}

export function useDevNode(chainId: number): { checking: boolean; probe: DevNodeProbe | null } {
  const [resolved, setResolved] = useState<{ chainId: number; probe: DevNodeProbe } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void probeDevNode(chainId).then(probe => {
      if (!cancelled) setResolved({ chainId, probe });
    });
    return () => {
      cancelled = true;
    };
  }, [chainId]);

  const cached = freshProbe(chainId);
  const probe =
    cached ?? (resolved !== null && resolved.chainId === chainId ? resolved.probe : null);
  return { checking: probe === null, probe };
}

const toQuantity = (value: unknown): bigint | null => {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)) return BigInt(value);
  return null;
};

const toNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const quantity = toQuantity(value);
  return quantity === null ? null : Number(quantity);
};

const requireQuantity = (value: unknown, method: string): bigint => {
  const quantity = toQuantity(value);
  if (quantity === null) {
    throw new DevRpcError(`${method} answered without a numeric quantity`, {
      method,
      kind: 'unknown',
    });
  }
  return quantity;
};

const requireHex = (value: unknown, method: string): Hex => {
  if (!isHex(value)) {
    throw new DevRpcError(`${method} answered without hex data`, { method, kind: 'unknown' });
  }
  return value;
};

const isTxHash = (value: unknown): value is `0x${string}` =>
  typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);

const requireAddress = (address: string, label = 'Address'): `0x${string}` => {
  try {
    return getAddress(address);
  } catch {
    throw new Error(`${label} "${address}" is not a valid EVM address`);
  }
};

const requireNonNegative = (value: bigint, label: string): bigint => {
  if (value < 0n) throw new Error(`${label} cannot be negative`);
  return value;
};

const requireWholeNumber = (value: number, label: string): number => {
  if (!Number.isInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new Error(`${label} must be a non-negative whole number`);
  }
  return value;
};

const toStorageWord = (value: string, label: string): Hex => {
  if (!isHex(value)) throw new Error(`${label} must be a 0x-prefixed hex string`);
  if (value.length > 66) throw new Error(`${label} must fit in one 32-byte word`);
  return pad(value, { size: 32, dir: 'left' });
};

export async function fetchDevHead(chainId: number): Promise<number> {
  const raw = await devRpc(chainId, 'eth_blockNumber', []);
  const head = toQuantity(raw);
  if (head === null) {
    throw new DevRpcError('eth_blockNumber answered without a block number', {
      method: 'eth_blockNumber',
      kind: 'unknown',
    });
  }
  return Number(head);
}

const impersonatedStorageKey = (chainId: number): string =>
  `${DEV_IMPERSONATED_STORAGE_PREFIX}${chainId}`;

const snapshotsStorageKey = (chainId: number): string =>
  `${DEV_SNAPSHOTS_STORAGE_PREFIX}${chainId}`;

const parseAddressList = (raw: string | null): `0x${string}`[] => {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const list: `0x${string}`[] = [];
  for (const entry of parsed) {
    if (typeof entry !== 'string' || !isAddress(entry)) continue;
    const checksummed = getAddress(entry);
    const key = checksummed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(checksummed);
  }
  return list;
};

export function readImpersonatedAccounts(chainId: number): string[] {
  return parseAddressList(readStorageItem(impersonatedStorageKey(chainId)));
}

const writeImpersonatedAccounts = (chainId: number, list: readonly string[]): void => {
  if (list.length === 0) {
    removeStorageItem(impersonatedStorageKey(chainId));
    return;
  }
  writeStorageItem(impersonatedStorageKey(chainId), JSON.stringify(list));
};

export function clearImpersonatedAccounts(chainId: number): void {
  removeStorageItem(impersonatedStorageKey(chainId));
}

export async function impersonateAccount(
  chainId: number,
  kind: DevNodeKind,
  address: `0x${string}`,
): Promise<void> {
  const checksummed = requireAddress(address);
  await devRpc(chainId, `${kind}_impersonateAccount`, [checksummed]);
  const current = readImpersonatedAccounts(chainId);
  if (!current.some(existing => existing.toLowerCase() === checksummed.toLowerCase())) {
    writeImpersonatedAccounts(chainId, [...current, checksummed]);
  }
}

export async function stopImpersonatingAccount(
  chainId: number,
  kind: DevNodeKind,
  address: `0x${string}`,
): Promise<void> {
  const checksummed = requireAddress(address);
  await devRpc(chainId, `${kind}_stopImpersonatingAccount`, [checksummed]);
  const remaining = readImpersonatedAccounts(chainId).filter(
    existing => existing.toLowerCase() !== checksummed.toLowerCase(),
  );
  writeImpersonatedAccounts(chainId, remaining);
}

export async function fetchDevAccounts(chainId: number): Promise<DevAccount[]> {
  const rawAccounts = await devRpc(chainId, 'eth_accounts', []);
  if (!Array.isArray(rawAccounts)) {
    throw new DevRpcError('eth_accounts answered without a list of accounts', {
      method: 'eth_accounts',
      kind: 'unknown',
    });
  }
  const impersonated = readImpersonatedAccounts(chainId);
  const seen = new Set<string>();
  const addresses: `0x${string}`[] = [];
  for (const entry of [...rawAccounts, ...impersonated]) {
    if (typeof entry !== 'string' || !isAddress(entry)) continue;
    const checksummed = getAddress(entry);
    const key = checksummed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    addresses.push(checksummed);
  }
  const impersonatedKeys = new Set(impersonated.map(address => address.toLowerCase()));
  return Promise.all(
    addresses.slice(0, DEV_ACCOUNTS_CAP).map(async address => {
      const [balance, nonce, code] = await Promise.all([
        devRpc(chainId, 'eth_getBalance', [address, 'latest']),
        devRpc(chainId, 'eth_getTransactionCount', [address, 'latest']),
        devRpc(chainId, 'eth_getCode', [address, 'latest']),
      ]);
      const codeHex = requireHex(code, 'eth_getCode');
      return {
        address,
        balanceWei: requireQuantity(balance, 'eth_getBalance'),
        nonce: Number(requireQuantity(nonce, 'eth_getTransactionCount')),
        codeSize: (codeHex.length - 2) / 2,
        impersonated: impersonatedKeys.has(address.toLowerCase()),
      };
    }),
  );
}

async function callFirstSupported(
  chainId: number,
  methods: readonly string[],
  params: unknown[],
): Promise<unknown> {
  for (let index = 0; index < methods.length; index += 1) {
    const method = methods[index];
    try {
      return await devRpc(chainId, method, params);
    } catch (error) {
      const isLast = index === methods.length - 1;
      if (!(error instanceof DevRpcError) || error.kind !== 'unsupported' || isLast) throw error;
    }
  }
  throw new Error('callFirstSupported needs at least one RPC method');
}

const otherKind = (kind: DevNodeKind): DevNodeKind => (kind === 'anvil' ? 'hardhat' : 'anvil');

const callKindMethod = (
  chainId: number,
  kind: DevNodeKind,
  name: string,
  params: unknown[],
): Promise<unknown> =>
  callFirstSupported(chainId, [`${kind}_${name}`, `${otherKind(kind)}_${name}`], params);

export async function setAccountBalance(
  chainId: number,
  kind: DevNodeKind,
  address: `0x${string}`,
  wei: bigint,
): Promise<void> {
  const value = requireNonNegative(wei, 'Balance');
  await callKindMethod(chainId, kind, 'setBalance', [
    requireAddress(address),
    toHex(value, { size: 32 }),
  ]);
}

export async function setAccountNonce(
  chainId: number,
  kind: DevNodeKind,
  address: `0x${string}`,
  nonce: number,
): Promise<void> {
  const value = requireWholeNumber(nonce, 'Nonce');
  await callKindMethod(chainId, kind, 'setNonce', [
    requireAddress(address),
    toHex(value, { size: 32 }),
  ]);
}

export async function setAccountCode(
  chainId: number,
  kind: DevNodeKind,
  address: `0x${string}`,
  code: `0x${string}`,
): Promise<void> {
  if (!isHex(code)) throw new Error('Contract code must be a 0x-prefixed hex string');
  await callKindMethod(chainId, kind, 'setCode', [requireAddress(address), code]);
}

export async function setAccountStorage(
  chainId: number,
  kind: DevNodeKind,
  address: `0x${string}`,
  slot: `0x${string}`,
  value: `0x${string}`,
): Promise<void> {
  // Nodes reject unpadded storage words (-32602 invalid string length on Anvil).
  await callKindMethod(chainId, kind, 'setStorageAt', [
    requireAddress(address),
    toStorageWord(slot, 'Storage slot'),
    toStorageWord(value, 'Storage value'),
  ]);
}

export async function mineBlocks(chainId: number, kind: DevNodeKind, count: number): Promise<void> {
  if (!Number.isInteger(count) || count < 1 || count > DEV_MAX_MINE_BLOCKS) {
    throw new Error(`Block count must be a whole number between 1 and ${DEV_MAX_MINE_BLOCKS}`);
  }
  try {
    await devRpc(chainId, `${kind}_mine`, [toHex(count)]);
    return;
  } catch (error) {
    if (!(error instanceof DevRpcError) || error.kind !== 'unsupported') throw error;
  }
  if (count > EVM_MINE_FALLBACK_MAX) {
    throw new Error(
      `This node does not support ${kind}_mine, and the evm_mine fallback is limited to ${EVM_MINE_FALLBACK_MAX} blocks per request`,
    );
  }
  for (let mined = 0; mined < count; mined += 1) {
    await devRpc(chainId, 'evm_mine', []);
  }
}

export async function getAutomine(chainId: number, kind: DevNodeKind): Promise<boolean | null> {
  try {
    const result = await devRpc(chainId, `${kind}_getAutomine`, []);
    return typeof result === 'boolean' ? result : null;
  } catch (error) {
    if (error instanceof DevRpcError && error.kind === 'unsupported') return null;
    throw error;
  }
}

export async function setAutomine(
  chainId: number,
  kind: DevNodeKind,
  enabled: boolean,
): Promise<void> {
  const methods = kind === 'anvil' ? ['anvil_setAutomine', 'evm_setAutomine'] : ['evm_setAutomine'];
  await callFirstSupported(chainId, methods, [enabled]);
}

export async function getIntervalMining(
  chainId: number,
  kind: DevNodeKind,
): Promise<number | null> {
  try {
    const result = await callFirstSupported(
      chainId,
      [`${kind}_getIntervalMining`, 'evm_getIntervalMining'],
      [],
    );
    // Anvil answers whole seconds (null while off); this service speaks milliseconds.
    const raw = toNumber(result);
    if (kind === 'anvil') return raw === null ? 0 : raw * 1000;
    return raw;
  } catch (error) {
    if (error instanceof DevRpcError && error.kind === 'unsupported') return null;
    throw error;
  }
}

export async function setIntervalMining(
  chainId: number,
  kind: DevNodeKind,
  ms: number | null,
): Promise<void> {
  if (ms !== null && (!Number.isInteger(ms) || ms < 0 || ms > Number.MAX_SAFE_INTEGER)) {
    throw new Error(
      'Mining interval must be a whole number of milliseconds (or null to turn it off)',
    );
  }
  // Hardhat's evm_setIntervalMining takes milliseconds; Anvil's anvil_setIntervalMining takes
  // whole seconds (fractions are rejected with -32602), so round up to at least one second.
  if (kind === 'anvil') {
    const seconds = ms === null ? 0 : Math.max(1, Math.ceil(ms / 1000));
    try {
      await devRpc(chainId, 'anvil_setIntervalMining', [seconds]);
      return;
    } catch (error) {
      if (!(error instanceof DevRpcError) || error.kind !== 'unsupported') throw error;
    }
  }
  await devRpc(chainId, 'evm_setIntervalMining', [ms ?? 0]);
}

export async function increaseTime(chainId: number, seconds: number): Promise<number> {
  if (
    !Number.isInteger(seconds) ||
    seconds < -Number.MAX_SAFE_INTEGER ||
    seconds > Number.MAX_SAFE_INTEGER
  ) {
    throw new Error('Seconds must be a whole number');
  }
  const result = await devRpc(chainId, 'evm_increaseTime', [seconds]);
  const offset = toNumber(result);
  if (offset === null) {
    throw new DevRpcError('evm_increaseTime answered without a number of seconds', {
      method: 'evm_increaseTime',
      kind: 'unknown',
    });
  }
  return offset;
}

export async function setNextBlockTimestamp(
  chainId: number,
  timestampSeconds: number,
): Promise<void> {
  const timestamp = requireWholeNumber(timestampSeconds, 'Next block timestamp');
  await devRpc(chainId, 'evm_setNextBlockTimestamp', [timestamp]);
}

export function readSnapshots(chainId: number): DevSnapshot[] {
  const raw = readStorageItem(snapshotsStorageKey(chainId));
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const snapshots: DevSnapshot[] = [];
  for (const entry of parsed) {
    if (!isRecord(entry)) continue;
    const { id, label, createdAt } = entry;
    if (
      typeof id !== 'string' ||
      typeof label !== 'string' ||
      typeof createdAt !== 'number' ||
      !Number.isFinite(createdAt)
    ) {
      continue;
    }
    snapshots.push({ id, label, createdAt });
  }
  return snapshots;
}

const writeSnapshots = (chainId: number, snapshots: readonly DevSnapshot[]): void => {
  if (snapshots.length === 0) {
    removeStorageItem(snapshotsStorageKey(chainId));
    return;
  }
  writeStorageItem(snapshotsStorageKey(chainId), JSON.stringify(snapshots));
};

export async function takeSnapshot(chainId: number, label?: string): Promise<DevSnapshot> {
  const raw = await devRpc(chainId, 'evm_snapshot', []);
  const id =
    typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'bigint'
      ? String(raw)
      : '';
  if (id.trim() === '') {
    throw new DevRpcError('evm_snapshot answered without a snapshot id', {
      method: 'evm_snapshot',
      kind: 'unknown',
    });
  }
  const snapshots = readSnapshots(chainId);
  const trimmedLabel = label?.trim() ?? '';
  const snapshot: DevSnapshot = {
    id,
    label: trimmedLabel !== '' ? trimmedLabel : `Snapshot ${snapshots.length + 1}`,
    createdAt: Date.now(),
  };
  writeSnapshots(chainId, [...snapshots, snapshot]);
  return snapshot;
}

export async function revertSnapshot(chainId: number, snapshotId: string): Promise<void> {
  const result = await devRpc(chainId, 'evm_revert', [snapshotId]);
  if (result !== true) {
    throw new DevRpcError(
      `The node rejected the revert to snapshot ${snapshotId} — it was already consumed or is unknown to the node`,
      { method: 'evm_revert', kind: 'rejected' },
    );
  }
  const snapshots = readSnapshots(chainId);
  const index = snapshots.findIndex(snapshot => snapshot.id === snapshotId);
  if (index === -1) return;
  // Reverting invalidates the reverted snapshot and every one taken after it.
  writeSnapshots(chainId, snapshots.slice(0, index));
}

export function clearSnapshots(chainId: number): void {
  removeStorageItem(snapshotsStorageKey(chainId));
}

function parsePoolTx(
  entry: unknown,
  status: DevPoolTx['status'],
  sender: string,
  nonceKey: string,
): DevPoolTx | null {
  if (!isRecord(entry) || !isTxHash(entry.hash)) return null;
  const nonce = /^\d+$/.test(nonceKey) ? Number(nonceKey) : toNumber(entry.nonce);
  const valueWei = toQuantity(entry.value);
  const gas = toQuantity(entry.gas);
  if (nonce === null || valueWei === null || gas === null) return null;
  const data = isHex(entry.input) ? entry.input : isHex(entry.data) ? entry.data : '0x';
  const maxFeePerGas = toQuantity(entry.maxFeePerGas);
  const maxPriorityFeePerGas = toQuantity(entry.maxPriorityFeePerGas);
  const gasPrice = toQuantity(entry.gasPrice);
  return {
    hash: entry.hash,
    from: typeof entry.from === 'string' ? entry.from : sender,
    to: typeof entry.to === 'string' && isAddress(entry.to) ? entry.to : null,
    nonce,
    valueWei,
    gas,
    data,
    status,
    ...(maxFeePerGas === null ? {} : { maxFeePerGas }),
    ...(maxPriorityFeePerGas === null ? {} : { maxPriorityFeePerGas }),
    ...(gasPrice === null ? {} : { gasPrice }),
  };
}

const POOL_ORDER: Record<DevPoolTx['status'], number> = { pending: 0, queued: 1 };

export async function fetchPendingPool(chainId: number): Promise<DevPoolResult> {
  let raw: unknown;
  try {
    raw = await devRpc(chainId, 'txpool_content', []);
  } catch (error) {
    if (error instanceof DevRpcError && error.kind === 'unsupported') {
      return {
        supported: false,
        transactions: [],
        reason: 'This node does not expose its transaction pool (txpool_content is not supported).',
      };
    }
    throw error;
  }
  const transactions: DevPoolTx[] = [];
  const buckets: readonly DevPoolTx['status'][] = ['pending', 'queued'];
  const root = isRecord(raw) ? raw : {};
  for (const status of buckets) {
    const bySender = root[status];
    if (!isRecord(bySender)) continue;
    for (const [sender, byNonce] of Object.entries(bySender)) {
      if (!isRecord(byNonce)) continue;
      for (const [nonceKey, entry] of Object.entries(byNonce)) {
        const tx = parsePoolTx(entry, status, sender, nonceKey);
        if (tx !== null) transactions.push(tx);
      }
    }
  }
  transactions.sort(
    (left, right) =>
      POOL_ORDER[left.status] - POOL_ORDER[right.status] ||
      left.nonce - right.nonce ||
      left.from.localeCompare(right.from),
  );
  return { supported: true, transactions: transactions.slice(0, DEV_POOL_CAP) };
}

export async function dropTransaction(
  chainId: number,
  kind: DevNodeKind,
  txHash: `0x${string}`,
): Promise<void> {
  if (!isTxHash(txHash)) throw new Error('Transaction hash must be a 32-byte 0x-prefixed hash');
  const result = await callKindMethod(chainId, kind, 'dropTransaction', [txHash]);
  if (result === false) {
    throw new DevRpcError(`The node did not drop ${txHash} — it is no longer in the pool`, {
      method: `${kind}_dropTransaction`,
      kind: 'rejected',
    });
  }
}

function buildTransactionParams(tx: DevTransactionInput): Record<string, Hex> {
  const data = tx.data ?? '0x';
  if (!isHex(data)) throw new Error('Calldata must be a 0x-prefixed hex string');
  const params: Record<string, Hex> = {
    from: requireAddress(tx.from, 'From address'),
    data,
  };
  const to = tx.to.trim();
  if (to !== '') params.to = requireAddress(to, 'To address');
  if (tx.valueWei !== undefined) {
    params.value = toHex(requireNonNegative(tx.valueWei, 'Value'), { size: 32 });
  }
  if (tx.nonce !== undefined) {
    params.nonce = toHex(requireWholeNumber(tx.nonce, 'Nonce'), { size: 32 });
  }
  if (tx.gas !== undefined) {
    params.gas = toHex(requireNonNegative(tx.gas, 'Gas limit'), { size: 32 });
  }
  if (tx.maxFeePerGas !== undefined) {
    params.maxFeePerGas = toHex(requireNonNegative(tx.maxFeePerGas, 'Max fee per gas'), {
      size: 32,
    });
  }
  if (tx.maxPriorityFeePerGas !== undefined) {
    params.maxPriorityFeePerGas = toHex(
      requireNonNegative(tx.maxPriorityFeePerGas, 'Max priority fee per gas'),
      { size: 32 },
    );
  }
  return params;
}

export async function sendFromNodeAccount(
  chainId: number,
  tx: DevTransactionInput,
): Promise<`0x${string}`> {
  const raw = await devRpc(chainId, 'eth_sendTransaction', [buildTransactionParams(tx)]);
  if (!isTxHash(raw)) {
    throw new DevRpcError('eth_sendTransaction answered without a transaction hash', {
      method: 'eth_sendTransaction',
      kind: 'unknown',
    });
  }
  return raw;
}

export async function replaceTransaction(
  chainId: number,
  kind: DevNodeKind,
  tx: DevTransactionInput & { nonce: number },
): Promise<`0x${string}`> {
  const nonce = requireWholeNumber(tx.nonce, 'Replacement nonce');
  try {
    return await sendFromNodeAccount(chainId, { ...tx, nonce });
  } catch (error) {
    if (error instanceof DevRpcError && error.kind === 'rejected') {
      throw new DevRpcError(
        `${kind} rejected the replacement transaction for nonce ${nonce}: ${error.message}`,
        { method: error.method, kind: 'rejected', code: error.code },
      );
    }
    throw error;
  }
}

export async function resetNode(
  chainId: number,
  kind: DevNodeKind,
  forkUrl?: string,
): Promise<DevResetResult> {
  const jsonRpcUrl = forkUrl?.trim() ?? '';
  const params: unknown[] = jsonRpcUrl === '' ? [] : [{ forking: { jsonRpcUrl } }];
  await callKindMethod(chainId, kind, 'reset', params);
  clearSnapshots(chainId);
  clearImpersonatedAccounts(chainId);
  // The reset itself already succeeded; if the head cannot be read, report 0 and let the page re-read it.
  const newHead = await fetchDevHead(chainId).catch(() => 0);
  acknowledgeChainReset(chainId, newHead);
  let cleared: ClearedChainCacheData | null = null;
  let clearError: string | null = null;
  try {
    cleared = await clearChainCachedData(chainId);
  } catch (error) {
    clearError =
      error instanceof Error && error.message.trim() !== '' ? error.message : String(error);
  }
  return { newHead, cleared, clearError };
}
