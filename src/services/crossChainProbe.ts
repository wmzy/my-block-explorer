import { POPULAR_CHAINS } from '@/config/chains';
import { listCustomChains } from '@/config/customChains';
import type { CustomChain } from '@/config/customChains';
import { ensureCustomChainsLoaded } from '@/services/customChains';
import { createRpcClient } from '@/util/realTimeData';
import { codeVerdict } from '@/util/address';
import { errorMessage } from '@/util/errorHandler';
import { withTimeout } from '@/util/withTimeout';
import { runBoundedPool } from '@/util/boundedPool';

export const PROBE_POPULAR_CHAIN_COUNT = 5;

export const PROBE_MAX_CHAINS = 6;

const PROBE_CONCURRENCY = 3;

export const PROBE_CALL_BUDGET_MS = 4_000;

export type ProbeOk = {
  status: 'ok';
  chainId: number;
  balance: bigint;
  isContract: boolean;
};

export type ProbeFailed = {
  status: 'failed';
  chainId: number;
  reason: string;
};

export type ProbeOutcome = ProbeOk | ProbeFailed;

export function selectProbeChains(
  currentChainId: number,
  customChains: readonly CustomChain[],
): number[] {
  const selected: number[] = [];
  const seen = new Set<number>([currentChainId]);
  for (const chain of POPULAR_CHAINS) {
    if (selected.length >= PROBE_POPULAR_CHAIN_COUNT) break;
    if (seen.has(chain.id)) continue;
    seen.add(chain.id);
    selected.push(chain.id);
  }
  const customsById = [...customChains].sort((a, b) => a.chainId - b.chainId);
  for (const custom of customsById) {
    if (selected.length >= PROBE_MAX_CHAINS) break;
    if (seen.has(custom.chainId)) continue;
    seen.add(custom.chainId);
    selected.push(custom.chainId);
  }
  return selected;
}

const withinBudget = async <T>(call: () => Promise<T>): Promise<T> =>
  withTimeout(call(), PROBE_CALL_BUDGET_MS, 'Probe call');

export async function probeAddressOnChain(
  chainId: number,
  address: `0x${string}`,
): Promise<ProbeOutcome> {
  try {
    const client = await withinBudget(() => createRpcClient(chainId));
    const [balance, code] = await Promise.all([
      withinBudget(() => client.getBalance({ address })),
      withinBudget(() => client.getCode({ address })),
    ]);
    return {
      status: 'ok',
      chainId,
      balance,
      isContract: codeVerdict(code ?? '0x') !== 'eoa',
    };
  } catch (error) {
    return { status: 'failed', chainId, reason: errorMessage(error) };
  }
}

type ProbeOptions = { concurrency?: number };

export async function probeAddressAcrossChains(
  currentChainId: number,
  address: `0x${string}`,
  options: ProbeOptions = {},
): Promise<ProbeOutcome[]> {
  try {
    await ensureCustomChainsLoaded();
    const chainIds = selectProbeChains(currentChainId, listCustomChains());
    const concurrency = Math.max(1, Math.floor(options.concurrency ?? PROBE_CONCURRENCY));
    return await runBoundedPool(chainIds, concurrency, chainId =>
      probeAddressOnChain(chainId, address),
    );
  } catch {
    return [];
  }
}

export function orderProbeResults(
  outcomes: readonly ProbeOutcome[],
  usdOf: (chainId: number) => number | null,
): ProbeOutcome[] {
  const knownUsd = (outcome: ProbeOutcome): number | null => {
    if (outcome.status !== 'ok') return null;
    const usd = usdOf(outcome.chainId);
    return usd !== null && Number.isFinite(usd) ? usd : null;
  };
  return outcomes.slice().sort((a, b) => {
    const aUsd = knownUsd(a);
    const bUsd = knownUsd(b);
    if (aUsd !== null && bUsd !== null && aUsd !== bUsd) return bUsd - aUsd;
    if (aUsd !== null && bUsd === null) return -1;
    if (aUsd === null && bUsd !== null) return 1;
    return a.chainId - b.chainId;
  });
}
