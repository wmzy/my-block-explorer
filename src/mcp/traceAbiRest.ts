import type { Abi } from 'viem';
import { isAddressShape } from '@/util/address';
import { errorMessage } from '@/util/errorHandler';
import { redactUrlsInText } from '@/util/redactUrlText';
import {
  abiHasFunctionSelector,
  collectTraceAbiTargets,
  type TraceAbiCandidate,
  type TraceAbiLookup,
} from '@/util/traceDecode';
import type { CallTraceNode } from '@/util/traceFormat';
import { createTtlLruCache } from '@/util/ttlLruCache';
import { McpApiError, McpBackendUnreachableError, type ExplorerApi } from './rest';

/** What the trace decoding ABI lookup found, for the honesty field on trace results. */
export type TraceAbiSummary = {
  addressesChecked: number;
  addressesWithAbi: number;
  errors: string[];
};

export type TraceAbiResolution = {
  lookup: TraceAbiLookup;
  summary: TraceAbiSummary;
};

/** Addresses looked up per trace before giving up (rest are left undecoded). */
export const MAX_TRACE_ABI_ADDRESSES = 25;

/**
 * One contract source read from the explorer backend:
 * - `found`: the backend knows the contract (its parsed ABI may still be null);
 * - `missing`: no source row (404 / not a contract);
 * - `error`: backend unreachable or unexpected failure (message already redacted).
 */
type ExplorerAbiFound = {
  kind: 'found';
  abi: Abi | null;
  name: string | null;
  status: string | null;
  implementationAddress: string | null;
};

export type ExplorerAbiResult =
  ExplorerAbiFound | { kind: 'missing' } | { kind: 'error'; message: string };

type SourceRow = {
  contractSource: {
    abi?: unknown;
    name?: unknown;
    verificationStatus?: unknown;
    implementationAddress?: unknown;
    implementationAddresses?: unknown;
  } | null;
};

type CacheEntry = {
  result: ExplorerAbiResult;
  /** True when the failure came from an unreachable backend (stop further lookups). */
  unreachable: boolean;
};

const ABI_CACHE_TTL_MS = 60_000;
const ABI_CACHE_MAX_ENTRIES = 256;
const MAX_RECORDED_ABI_ERRORS = 5;

const abiCache = createTtlLruCache<CacheEntry>({
  ttlMs: ABI_CACHE_TTL_MS,
  maxEntries: ABI_CACHE_MAX_ENTRIES,
});
const inFlight = new Map<string, Promise<CacheEntry>>();

const cacheKeyFor = (chainId: number, address: string): string =>
  `${chainId}:${address.toLowerCase()}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const parseAbi = (raw: unknown): Abi | null => {
  if (Array.isArray(raw)) return raw as Abi;
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as Abi) : null;
    } catch {
      return null;
    }
  }
  return null;
};

/** `implementationAddress` when it is a valid 0x address, else the first valid entry of `implementationAddresses`. */
const implementationAddressOf = (source: Record<string, unknown>): string | null => {
  const list: unknown[] = Array.isArray(source.implementationAddresses)
    ? source.implementationAddresses
    : [];
  for (const candidate of [source.implementationAddress, ...list]) {
    if (typeof candidate === 'string' && isAddressShape(candidate)) return candidate;
  }
  return null;
};

const fromSourceRow = (row: SourceRow | null | undefined): ExplorerAbiResult => {
  const source = row?.contractSource ?? null;
  if (source === null) {
    return { kind: 'found', abi: null, name: null, status: null, implementationAddress: null };
  }
  const record: Record<string, unknown> = isRecord(source) ? source : {};
  return {
    kind: 'found',
    abi: parseAbi(record.abi),
    name: stringOrNull(record.name),
    status: stringOrNull(record.verificationStatus),
    implementationAddress: implementationAddressOf(record),
  };
};

async function loadExplorerAbi(
  api: ExplorerApi,
  chainId: number,
  address: string,
): Promise<CacheEntry> {
  const key = cacheKeyFor(chainId, address);
  try {
    const row = await api.get<SourceRow>(`/api/chains/${chainId}/contracts/${address}/source`);
    const entry: CacheEntry = { result: fromSourceRow(row), unreachable: false };
    abiCache.set(key, entry);
    return entry;
  } catch (error) {
    if (error instanceof McpApiError && (error.code === 'not_a_contract' || error.status === 404)) {
      const entry: CacheEntry = { result: { kind: 'missing' }, unreachable: false };
      abiCache.set(key, entry);
      return entry;
    }
    // Never cache errors: the next call retries the backend.
    abiCache.delete(key);
    return {
      result: { kind: 'error', message: redactUrlsInText(errorMessage(error)) },
      unreachable: error instanceof McpBackendUnreachableError,
    };
  }
}

function lookupExplorerAbi(
  api: ExplorerApi,
  chainId: number,
  address: string,
): Promise<CacheEntry> {
  const key = cacheKeyFor(chainId, address);
  const cached = abiCache.get(key);
  if (cached !== undefined) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending !== undefined) return pending;
  const request = loadExplorerAbi(api, chainId, address).finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
}

/**
 * Cached (60 s) contract-source read from `/api/chains/:id/contracts/:address/source`.
 * Parses `contractSource.abi` into a viem ABI array (null when absent or invalid).
 * Settled `found` / `missing` results are cached; backend errors are not cached.
 */
export async function fetchExplorerAbi(
  api: ExplorerApi,
  chainId: number,
  address: string,
): Promise<ExplorerAbiResult> {
  const entry = await lookupExplorerAbi(api, chainId, address);
  return entry.result;
}

const shortAddress = (address: string): string =>
  address.length > 10 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;

/** An ABI usable for trace decoding: at least one function item with an inputs array. */
const hasFunctionAbi = (abi: Abi | null): abi is Abi =>
  Array.isArray(abi) &&
  abi.some(item => isRecord(item) && item.type === 'function' && Array.isArray(item.inputs));

/**
 * Resolve ABIs for the call trace's target addresses from the explorer backend
 * (verified sources + their proxy implementations) and return a synchronous
 * lookup for `decodeTrace`. Never throws: backend failures are reported in
 * `summary.errors` and decoding degrades to selector-only.
 */
export async function resolveTraceAbiLookup(
  api: ExplorerApi,
  chainId: number,
  root: CallTraceNode,
): Promise<TraceAbiResolution> {
  const errors: string[] = [];
  const summary: TraceAbiSummary = { addressesChecked: 0, addressesWithAbi: 0, errors };
  const candidatesByAddress = new Map<string, TraceAbiCandidate[]>();
  let recordedFetchErrors = 0;
  const recordError = (message: string): void => {
    if (recordedFetchErrors >= MAX_RECORDED_ABI_ERRORS) return;
    recordedFetchErrors += 1;
    errors.push(message);
  };

  try {
    const allTargets = collectTraceAbiTargets(root);
    const targets = allTargets.slice(0, MAX_TRACE_ABI_ADDRESSES);
    if (allTargets.length > MAX_TRACE_ABI_ADDRESSES) {
      errors.push(
        `Only the first ${MAX_TRACE_ABI_ADDRESSES} of ${allTargets.length} addresses were looked up`,
      );
    }
    let backendDown = false;
    for (const target of targets) {
      if (backendDown) break;
      summary.addressesChecked += 1;
      const own = await lookupExplorerAbi(api, chainId, target.address);
      if (own.unreachable) backendDown = true;
      if (own.result.kind === 'error') {
        recordError(`ABI lookup failed for ${shortAddress(target.address)}: ${own.result.message}`);
        continue;
      }
      if (own.result.kind !== 'found') continue;

      const candidates: TraceAbiCandidate[] = [];
      const ownAbi = own.result.abi;
      if (hasFunctionAbi(ownAbi)) {
        candidates.push({ abi: ownAbi, kind: 'verified', label: own.result.status ?? 'verified' });
      }
      const implementation = own.result.implementationAddress;
      const uncovered =
        ownAbi === null ||
        target.selectors.some(selector => !abiHasFunctionSelector(ownAbi, selector));
      if (uncovered && implementation !== null && implementation.toLowerCase() !== target.address) {
        const impl = await lookupExplorerAbi(api, chainId, implementation);
        if (impl.unreachable) backendDown = true;
        if (impl.result.kind === 'error') {
          recordError(
            `ABI lookup failed for implementation ${shortAddress(implementation)} of ${shortAddress(target.address)}: ${impl.result.message}`,
          );
        } else if (impl.result.kind === 'found' && hasFunctionAbi(impl.result.abi)) {
          candidates.push({
            abi: impl.result.abi,
            kind: 'implementation',
            label: `implementation ${shortAddress(implementation)}`,
          });
        }
      }

      if (candidates.length > 0) {
        candidatesByAddress.set(target.address, candidates);
        summary.addressesWithAbi += 1;
      }
    }
  } catch (error) {
    recordError(`ABI lookup failed: ${redactUrlsInText(errorMessage(error))}`);
  }

  return {
    lookup: addressLower => candidatesByAddress.get(addressLower.toLowerCase()),
    summary,
  };
}
