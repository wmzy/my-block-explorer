import type { RpcBlock, RpcTransaction } from '@/util/blockRpcData';
import {
  getBlockByNumber,
  getLatestBlocks,
  getLatestTransactions,
  getTransactionByHash,
} from '@/util/blockRpcData';
import { DEFAULT_STALE_TIME } from '@/util/loaderCache';
import { parseBlockNumberParam } from '@/util/chainParam';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import { useConditionalPolling, useQueryComposition, type PolledQueryResult } from './polledQuery';

type LatestBlocksPage = {
  blocks: RpcBlock[];
  latestBlockNumber: bigint;
};

type LatestTransactionsPage = {
  transactions: RpcTransaction[];
  latestBlockNumber: bigint;
  hasMore: boolean;
  nextCursor: bigint | undefined;
};

async function fetchLatestBlocks(
  chainId: number,
  limit: number,
  beforeBlockStr?: string,
  signal?: AbortSignal,
): Promise<LatestBlocksPage | undefined> {
  if (!(chainId > 0) || limit <= 0) return undefined;
  const beforeBlock = beforeBlockStr !== undefined ? BigInt(beforeBlockStr) : undefined;
  void signal;
  return getLatestBlocks(chainId, limit, beforeBlock);
}

async function fetchLatestTransactions(
  chainId: number,
  limit: number,
  cursorStr?: string,
  signal?: AbortSignal,
): Promise<LatestTransactionsPage | undefined> {
  if (!(chainId > 0) || limit <= 0) return undefined;
  const cursor = cursorStr !== undefined ? BigInt(cursorStr) : undefined;
  void signal;
  return getLatestTransactions(chainId, limit, cursor);
}

async function fetchBlockByNumber(
  chainId: number,
  blockNumberStr: string,
  signal?: AbortSignal,
): Promise<RpcBlock | undefined> {
  void signal;
  const parsed = parseBlockNumberParam(blockNumberStr);
  if (!(chainId > 0) || parsed === null) return undefined;
  return getBlockByNumber(chainId, BigInt(blockNumberStr));
}

async function fetchTransactionByHash(
  chainId: number,
  txHash: string,
  signal?: AbortSignal,
): Promise<RpcTransaction | undefined> {
  void signal;
  if (!(chainId > 0) || txHash.length === 0) return undefined;
  return getTransactionByHash(chainId, txHash);
}

const latestBlocksCache = createQueryCache<
  LatestBlocksPage | undefined,
  [number, number, string | undefined]
>('rpc-latest-blocks');

const latestTransactionsCache = createQueryCache<
  LatestTransactionsPage | undefined,
  [number, number, string | undefined]
>('rpc-latest-transactions');

const blockCache = createQueryCache<RpcBlock | undefined, [number, string]>('rpc-block');

const transactionCache = createQueryCache<RpcTransaction | undefined, [number, string]>(
  'rpc-transaction',
);

const useLatestBlocksQuery = createQueryHook({
  queryFn: bindQueryFn(fetchLatestBlocks, latestBlocksCache),
});

const useLatestTransactionsQuery = createQueryHook({
  queryFn: bindQueryFn(fetchLatestTransactions, latestTransactionsCache),
});

const useBlockQuery = createQueryHook({
  queryFn: bindQueryFn(fetchBlockByNumber, blockCache),
});

const queryTransactionByHash = bindQueryFn(fetchTransactionByHash, transactionCache);

const PENDING_TX_POLL_INTERVAL = 6_000;

export function useLatestBlocks(chainId: number, limit: number, beforeBlock?: bigint) {
  return useLatestBlocksQuery([
    chainId,
    limit,
    beforeBlock !== undefined ? beforeBlock.toString() : undefined,
  ]);
}

export function useLatestTransactions(chainId: number, limit: number, cursor?: bigint) {
  return useLatestTransactionsQuery([
    chainId,
    limit,
    cursor !== undefined ? cursor.toString() : undefined,
  ]);
}

export function useBlockByNumber(chainId: number, blockNumberStr: string) {
  return useBlockQuery([chainId, blockNumberStr]);
}

export function useTransactionByHash(
  chainId: number,
  txHash: string,
): PolledQueryResult<RpcTransaction | undefined> {
  const { injectable, result } = useQueryComposition(
    queryTransactionByHash,
    DEFAULT_STALE_TIME,
    [chainId, txHash],
  );
  // Poll only while the transaction is pending (status -1: no receipt yet).
  useConditionalPolling(
    injectable,
    result.data?.status === -1,
    PENDING_TX_POLL_INTERVAL,
    [chainId, txHash] as unknown as Parameters<typeof injectable>,
  );
  return result;
}
