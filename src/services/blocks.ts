import { createRpcClient } from '@/util/realTimeData';
import { bindQueryFn, createQueryCache } from '@/util/useQuery';

import { createPolledQueryHook } from './polledQuery';

const FINALITY_HEADS_INTERVAL = 30_000;

type FinalityHeads = {
  safe?: number;
  finalized?: number;
};

const warnedTags = new Set<string>();

const warnTagUnavailable = (chainId: number, tag: 'safe' | 'finalized', reason: unknown) => {
  const key = `${chainId}:${tag}`;
  if (warnedTags.has(key)) return;
  warnedTags.add(key);
  console.warn(
    `Finality tag "${tag}" unavailable on chain ${chainId}: ${tag} labels stay hidden for this chain.`,
    reason,
  );
};

async function getBlockTagNumbers(chainId: number): Promise<FinalityHeads> {
  if (!(chainId > 0)) return {};

  const client = await createRpcClient(chainId).catch(reason => {
    warnTagUnavailable(chainId, 'safe', reason);
    warnTagUnavailable(chainId, 'finalized', reason);
    return undefined;
  });
  if (!client) return {};

  const head = async (tag: 'safe' | 'finalized'): Promise<number | undefined> => {
    try {
      const block = await client.getBlock({ blockTag: tag });
      return Number(block.number);
    } catch (reason) {
      warnTagUnavailable(chainId, tag, reason);
      return undefined;
    }
  };

  const [safe, finalized] = await Promise.all([head('safe'), head('finalized')]);
  return { safe, finalized };
}

const finalityHeadsCache = createQueryCache<FinalityHeads, [number]>('finality-heads');

const queryFinalityHeads = bindQueryFn(getBlockTagNumbers, finalityHeadsCache);

const useFinalityHeadsQuery = createPolledQueryHook({
  queryFn: queryFinalityHeads,
  interval: FINALITY_HEADS_INTERVAL,
});

export function useFinalityHeads(chainId: number) {
  return useFinalityHeadsQuery([chainId]);
}

type FinalityLabel = 'finalized' | 'safe';

export function finalityLabelFor(
  heads: FinalityHeads | undefined,
  blockNumber: number,
): FinalityLabel | undefined {
  if (heads?.finalized !== undefined && blockNumber <= heads.finalized) return 'finalized';
  if (heads?.safe !== undefined && blockNumber <= heads.safe) return 'safe';
  return undefined;
}
