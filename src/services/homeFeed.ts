import { useEffect } from 'react';
import { createRpcClient } from '@/util/realTimeData';
import {
  getLatestBlocks,
  getLatestTransactions,
  type RpcBlock,
  type RpcTransaction,
} from '@/util/blockRpcData';

import { bindQueryFn, createQueryCache } from '@/util/useQuery';

import { createPolledQueryHook } from './polledQuery';

export const HOME_FEED_ITEMS = 10;

const HOME_FEED_INTERVAL = 12_000;

type LatestBlocksFeed = {
  blocks: RpcBlock[];
  latestBlockNumber: bigint;
  gasPrice: bigint | null;
};

async function fetchLatestBlocksFeed(
  chainId: number,
): Promise<LatestBlocksFeed | undefined> {
  if (!(chainId > 0)) return undefined;
  const client = await createRpcClient(chainId);
  const gasPrice = await client.getGasPrice().catch(() => null);
  const { blocks, latestBlockNumber } = await getLatestBlocks(chainId, HOME_FEED_ITEMS);
  return { blocks, latestBlockNumber, gasPrice };
}

async function fetchLatestTransactionsFeed(
  chainId: number,
): Promise<RpcTransaction[] | undefined> {
  if (!(chainId > 0)) return undefined;
  const { transactions } = await getLatestTransactions(chainId, HOME_FEED_ITEMS);
  return transactions;
}

const latestBlocksFeedCache = createQueryCache<LatestBlocksFeed | undefined, [number]>(
  'home-blocks-feed',
);

const latestTransactionsFeedCache = createQueryCache<RpcTransaction[] | undefined, [number]>(
  'home-transactions-feed',
);

const queryLatestBlocksFeed = bindQueryFn(fetchLatestBlocksFeed, latestBlocksFeedCache);
const queryLatestTransactionsFeed = bindQueryFn(
  fetchLatestTransactionsFeed,
  latestTransactionsFeedCache,
);

const useLatestBlocksFeedQuery = createPolledQueryHook({
  queryFn: queryLatestBlocksFeed,
  interval: HOME_FEED_INTERVAL,
});

const useLatestTransactionsFeedQuery = createPolledQueryHook({
  queryFn: queryLatestTransactionsFeed,
  interval: HOME_FEED_INTERVAL,
});

function useRefetchOnVisible(refetch: () => void | Promise<unknown>): void {
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void Promise.resolve(refetch()).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refetch]);
}

export function useLatestBlocksFeed(chainId: number) {
  const feed = useLatestBlocksFeedQuery([chainId]);
  useRefetchOnVisible(feed.refetch);
  return feed;
}

export function useLiveHeadGap(
  chainId: number,
  anchorHead: bigint | null,
): { liveHead: bigint | null; newBlockCount: bigint | null } {
  const feed = useLatestBlocksFeed(chainId);
  const liveHead = feed.data?.latestBlockNumber ?? null;
  const newBlockCount =
    anchorHead !== null && liveHead !== null && liveHead > anchorHead
      ? liveHead - anchorHead
      : null;
  return { liveHead, newBlockCount };
}

export function useLatestTransactionsFeed(chainId: number) {
  const feed = useLatestTransactionsFeedQuery([chainId]);
  useRefetchOnVisible(feed.refetch);
  return feed;
}
