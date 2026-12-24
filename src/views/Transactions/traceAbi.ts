import type { Abi } from 'viem';

import { fetchContractAbi } from '@/services/contracts';
import { detectedProxyImplementations } from '@/util/proxyDetection';
import { createTtlLruCache } from '@/util/ttlLruCache';
import {
  abiHasFunctionSelector,
  type TraceAbiCandidate,
  type TraceAbiTarget,
} from '@/util/traceDecode';
import { TimeoutError, withTimeout } from '@/util/withTimeout';
import { resolveProxyImplementation } from '@/views/Contract/resolveProxyImplementation';
import { readStoredCustomAbi } from '@/views/Contract/useStoredCustomAbi';
import { truncatedAddress } from '@/views/Transactions/methodColumn';

export const TRACE_ABI_BUDGET_MS = 10_000;

export type TraceAbiResolution = {
  resolved: Map<string, readonly TraceAbiCandidate[]>;
  timedOut: string[];
};

type ResolveTraceAbiOptions = {
  budgetMs?: number;
  onResolved?: (addressLower: string, candidates: readonly TraceAbiCandidate[]) => void;
};

const MAX_CONCURRENCY = 4;
const MAX_IMPLEMENTATION_CANDIDATES = 10;
const LOOKUP_LABEL = 'Trace ABI lookup';

const cache = createTtlLruCache<readonly TraceAbiCandidate[]>({
  ttlMs: 5 * 60_000,
  maxEntries: 500,
});
const inflight = new Map<string, Promise<readonly TraceAbiCandidate[]>>();

export function resetTraceAbiCacheForTests(): void {
  cache.clear();
  inflight.clear();
}

const parseAbiList = (raw: unknown): Abi | null => {
  if (Array.isArray(raw)) return raw as Abi;
  if (typeof raw !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Abi) : null;
  } catch {
    return null;
  }
};

const hasFunctionItem = (abi: Abi): boolean => {
  const items: readonly unknown[] = abi;
  return items.some(item => {
    if (typeof item !== 'object' || item === null) return false;
    const record = item as Record<string, unknown>;
    return record.type === 'function' && Array.isArray(record.inputs);
  });
};

const fetchCandidates = async (
  chainId: number,
  address: string,
  selectors: readonly string[],
): Promise<readonly TraceAbiCandidate[]> => {
  const candidates: TraceAbiCandidate[] = [];
  const response = await fetchContractAbi(chainId, address).catch(() => undefined);
  const ownAbi = parseAbiList(response?.abi);
  const status =
    typeof response?.verificationStatus === 'string' ? response.verificationStatus : 'unknown';
  if (ownAbi !== null && hasFunctionItem(ownAbi)) {
    candidates.push({ abi: ownAbi, kind: 'verified', label: status });
  }

  const uncovered =
    ownAbi === null || selectors.some(selector => !abiHasFunctionSelector(ownAbi, selector));
  if (candidates.length === 0 || uncovered) {
    const detected = await resolveProxyImplementation(chainId, address).catch(() => null);
    const implementations = detectedProxyImplementations(detected).slice(
      0,
      MAX_IMPLEMENTATION_CANDIDATES,
    );
    const implResponses = await Promise.all(
      implementations.map(implementation =>
        fetchContractAbi(chainId, implementation).catch(() => undefined),
      ),
    );
    implementations.forEach((implementation, index) => {
      const implAbi = parseAbiList(implResponses[index]?.abi);
      if (implAbi !== null && hasFunctionItem(implAbi)) {
        candidates.push({
          abi: implAbi,
          kind: 'implementation',
          label: `implementation ${truncatedAddress(implementation)}`,
        });
      }
    });
  }

  if (candidates.length === 0) {
    let stored: string | null;
    try {
      stored = readStoredCustomAbi(chainId, address);
    } catch {
      stored = null;
    }
    const customAbi = parseAbiList(stored);
    if (customAbi !== null && hasFunctionItem(customAbi)) {
      candidates.push({ abi: customAbi, kind: 'custom', label: 'custom ABI' });
    }
  }
  return candidates;
};

const startLookup = (
  chainId: number,
  target: TraceAbiTarget,
): Promise<readonly TraceAbiCandidate[]> => {
  const key = `${chainId}:${target.address}`;
  const existing = inflight.get(key);
  if (existing !== undefined) return existing;
  const job = fetchCandidates(chainId, target.address, target.selectors)
    .catch((): readonly TraceAbiCandidate[] => [])
    .then(candidates => {
      cache.set(key, candidates);
      if (inflight.get(key) === job) inflight.delete(key);
      return candidates;
    });
  inflight.set(key, job);
  return job;
};

const mergeTargets = (targets: readonly TraceAbiTarget[]): TraceAbiTarget[] => {
  const merged = new Map<string, TraceAbiTarget>();
  for (const target of targets) {
    const address = target.address.toLowerCase();
    let entry = merged.get(address);
    if (entry === undefined) {
      entry = { address, selectors: [] };
      merged.set(address, entry);
    }
    for (const selector of target.selectors) {
      const normalized = selector.toLowerCase();
      if (!entry.selectors.includes(normalized)) entry.selectors.push(normalized);
    }
  }
  return [...merged.values()];
};

export async function resolveTraceAbis(
  chainId: number,
  targets: readonly TraceAbiTarget[],
  options: ResolveTraceAbiOptions = {},
): Promise<TraceAbiResolution> {
  const budgetMs = options.budgetMs ?? TRACE_ABI_BUDGET_MS;
  const resolved = new Map<string, readonly TraceAbiCandidate[]>();
  const pending = new Set<string>();
  const report = (address: string, candidates: readonly TraceAbiCandidate[]): void => {
    resolved.set(address, candidates);
    pending.delete(address);
    options.onResolved?.(address, candidates);
  };

  const toFetch: TraceAbiTarget[] = [];
  const waits: Promise<void>[] = [];
  for (const target of mergeTargets(targets)) {
    const key = `${chainId}:${target.address}`;
    const cached = cache.get(key);
    if (cached !== undefined) {
      report(target.address, cached);
      continue;
    }
    pending.add(target.address);
    const shared = inflight.get(key);
    if (shared !== undefined) {
      waits.push(shared.then(candidates => report(target.address, candidates)));
    } else {
      toFetch.push(target);
    }
  }

  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < toFetch.length) {
      const target = toFetch[next];
      next += 1;
      const candidates = await startLookup(chainId, target);
      report(target.address, candidates);
    }
  };
  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, toFetch.length) }, worker);

  try {
    await withTimeout(Promise.all([...waits, ...workers]), budgetMs, LOOKUP_LABEL);
  } catch (error) {
    // Past the budget the workers keep running: late answers still land in the
    // cache and reach onResolved, they just are not reported as resolved here.
    if (!(error instanceof TimeoutError)) throw error;
  }
  return { resolved, timedOut: [...pending] };
}
