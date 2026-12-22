import { detectSearchType, sanitizeInput } from '@/util/validation';
import { isBackendUnreachable } from '@/util/http';
import { createRpcClient } from '@/util/realTimeData';
import { fetchChainSearch } from '@/services/search';
import { resolveEnsAddress, ensDestinations, type EnsDestinations } from '@/services/ensForward';
import { recordSearchHistoryEntry, type SearchHistoryEntry } from '@/services/searchHistory';

type ChainSearchResponse = {
  found?: boolean;
  type?: string;
  degraded?: boolean | null;
  data?: { number?: string | number } | null;
};

export type SearchNotice =
  | { kind: 'miss'; query: string }
  | { kind: 'block-miss'; query: string }
  | { kind: 'failed'; query: string }
  | { kind: 'unreachable'; query: string; fallbackNote?: boolean }
  | { kind: 'ens-resolved'; query: string; address: string; destinations: EnsDestinations }
  | { kind: 'ens-not-found'; query: string }
  | { kind: 'ens-failed'; query: string };

type EnsSearchResolution =
  | { status: 'resolved'; address: `0x${string}`; destinations: EnsDestinations }
  | { status: 'not-found' }
  | { status: 'failed' }
  | { status: 'no-rpc' };

export async function resolveEnsForSearch(
  name: string,
  viewingChainId: number | null | undefined,
): Promise<EnsSearchResolution> {
  const outcome = await resolveEnsAddress(name);
  if (outcome.status !== 'resolved') return outcome;
  return {
    status: 'resolved',
    address: outcome.address,
    destinations: ensDestinations(viewingChainId ?? undefined),
  };
}

export function openEnsSearchDestination(
  resolution: { name: string; address: string },
  targetChainId: number,
  navigate: (to: string) => void,
): SearchHistoryEntry[] {
  const history = recordSearchHistoryEntry(resolution.name, targetChainId);
  navigate(`/chain/${targetChainId}/address/${resolution.address}`);
  return history;
}

export function recordSearchAtClick(
  rawQuery: string,
  chainId: number,
): SearchHistoryEntry[] | null {
  const query = sanitizeInput(rawQuery.trim());
  const searchType = detectSearchType(query);
  if (searchType === 'ens' || searchType === 'unknown') return null;
  return recordSearchHistoryEntry(query, chainId);
}

export function recordSearchLanding(query: string, chainId: number): SearchHistoryEntry[] {
  return recordSearchHistoryEntry(query, chainId);
}

async function tryRpcProbe<T>(probe: () => Promise<T>): Promise<T | null> {
  try {
    return await probe();
  } catch {
    return null;
  }
}

async function searchViaChainRpc(
  chainId: number,
  query: string,
  searchType: 'block' | 'hash',
  ports: SearchDispatchPorts,
): Promise<'navigated' | 'missed' | 'skipped'> {
  let client: Awaited<ReturnType<typeof createRpcClient>>;
  try {
    client = await createRpcClient(chainId);
  } catch {
    return 'skipped';
  }

  if (searchType === 'block') {
    const blockNumber = BigInt(query);
    const head = await tryRpcProbe(() => client.getBlockNumber());
    if (head !== null && head >= blockNumber) {
      ports.onHistory(recordSearchLanding(query, chainId));
      ports.navigate(`/chain/${chainId}/block/${String(blockNumber)}`);
      return 'navigated';
    }
    return 'missed';
  }

  const hash = query as `0x${string}`;
  const tx = await tryRpcProbe(() => client.getTransaction({ hash }));
  if (tx !== null) {
    ports.onHistory(recordSearchLanding(query, chainId));
    ports.navigate(`/chain/${chainId}/tx/${query}`);
    return 'navigated';
  }
  const block = await tryRpcProbe(() => client.getBlock({ blockHash: hash }));
  if (block !== null) {
    ports.onHistory(recordSearchLanding(query, chainId));
    ports.navigate(`/chain/${chainId}/block/${String(block.number)}`);
    return 'navigated';
  }
  return 'missed';
}

export type SearchDispatchPorts = {
  navigate: (to: string) => void;
  onNotice: (notice: SearchNotice) => void;
  onHistory: (history: SearchHistoryEntry[]) => void;
};

// Fetches the chain search; on an unreachable backend it falls back to the chain RPC and
// reports the outcome to the ports. Null means the notice was already emitted.
const fetchChainSearchOrFallback = async (
  chainId: number,
  query: string,
  kind: 'block' | 'hash',
  ports: SearchDispatchPorts,
): Promise<ChainSearchResponse | undefined | null> => {
  try {
    return (await fetchChainSearch(chainId, query)) as ChainSearchResponse | undefined;
  } catch (error) {
    if (isBackendUnreachable(error)) {
      const outcome = await searchViaChainRpc(chainId, query, kind, ports);
      if (outcome !== 'navigated') {
        ports.onNotice({ kind: 'unreachable', query, fallbackNote: outcome === 'missed' });
      }
    } else {
      ports.onNotice({ kind: 'failed', query });
    }
    return null;
  }
};

export async function runSearchDispatch(
  rawQuery: string,
  chainId: number,
  ports: SearchDispatchPorts,
): Promise<void> {
  const query = sanitizeInput(rawQuery.trim());
  const searchType = detectSearchType(query);

  if (searchType === 'address') {
    ports.onHistory(recordSearchLanding(query, chainId));
    ports.navigate(`/chain/${chainId}/address/${query}`);
    return;
  }

  if (searchType === 'block') {
    const payload = await fetchChainSearchOrFallback(chainId, query, 'block', ports);
    if (payload === null) return;

    if (payload?.found && payload.type === 'block' && payload.data?.number !== undefined) {
      ports.onHistory(recordSearchLanding(query, chainId));
      ports.navigate(`/chain/${chainId}/block/${String(payload.data.number)}`);
      return;
    }

    ports.onNotice(payload?.degraded ? { kind: 'failed', query } : { kind: 'block-miss', query });
    return;
  }

  if (searchType === 'hash') {
    const payload = await fetchChainSearchOrFallback(chainId, query, 'hash', ports);
    if (payload === null) return;

    if (payload?.found) {
      if (payload.type === 'transaction') {
        ports.onHistory(recordSearchLanding(query, chainId));
        ports.navigate(`/chain/${chainId}/tx/${query}`);
        return;
      }
      if (payload.type === 'block' && payload.data?.number !== undefined) {
        ports.onHistory(recordSearchLanding(query, chainId));
        ports.navigate(`/chain/${chainId}/block/${String(payload.data.number)}`);
        return;
      }
    }

    ports.onNotice(payload?.degraded ? { kind: 'failed', query } : { kind: 'miss', query });
    return;
  }

  if (searchType === 'ens') {
    const outcome = await resolveEnsForSearch(query, chainId);
    if (outcome.status === 'resolved') {
      ports.onNotice({
        kind: 'ens-resolved',
        query,
        address: outcome.address,
        destinations: outcome.destinations,
      });
      return;
    }
    ports.onNotice(
      outcome.status === 'not-found' ? { kind: 'ens-not-found', query } : { kind: 'ens-failed', query },
    );
    return;
  }

  ports.navigate(`/search?q=${encodeURIComponent(query)}&chain=${chainId}`);
}
