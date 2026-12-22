import { rpcRequest } from '@/util/callTraceRpc';
import { withTimeout } from '@/util/withTimeout';
import { isRecord } from '@/util/isRecord';
import { parseQuantity } from '@/util/strictInteger';
import { errorChainText } from '@/util/traceFormat';
import { bindQueryFn, createQueryCache } from '@/util/useQuery';
import { createPolledQueryHook, type PolledQueryResult } from './polledQuery';

export const TXPOOL_DISPLAY_CAP = 200;

const TXPOOL_INTERVAL = 5_000;

export type PoolEntry = {
  hash: string;
  from: string;
  to: string | null;
  value: bigint;
  gasPrice?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  nonce: number;
  account: string;
  accountNonce: number;
};

export type TxPoolResult =
  | {
    status: 'ok';
    chainId: number;
    pending: PoolEntry[];
    pendingCount: number;
    queuedCount: number;
    truncated: boolean;
  }
  | { status: 'unsupported'; chainId: number; message: string }
  | { status: 'failed'; chainId: number; message: string };

type PoolSnapshot = {
  pending: PoolEntry[];
  pendingCount: number;
  queuedCount: number;
  truncated: boolean;
};

const nonEmptyString = (raw: unknown): string | null =>
  typeof raw === 'string' && raw !== '' ? raw : null;

const parseNonceKey = (key: string): number | null => {
  if (!/^\d+$/.test(key)) return null;
  const value = Number(key);
  return Number.isSafeInteger(value) ? value : null;
};

const normalizeEntry = (
  raw: unknown,
  account: string,
  accountNonce: number | null,
): PoolEntry | null => {
  if (!isRecord(raw) || accountNonce === null) return null;
  const tx = raw;
  const hash = nonEmptyString(tx.hash);
  const from = nonEmptyString(tx.from);
  if (!hash || !from) return null;
  const value = parseQuantity(tx.value);
  const nonce = parseQuantity(tx.nonce);
  if (value === null || nonce === null) return null;
  const nonceNumber = Number(nonce);
  if (!Number.isSafeInteger(nonceNumber)) return null;
  const entry: PoolEntry = {
    hash,
    from,
    to: nonEmptyString(tx.to),
    value,
    nonce: nonceNumber,
    account,
    accountNonce,
  };
  const gasPrice = parseQuantity(tx.gasPrice);
  if (gasPrice !== null) entry.gasPrice = gasPrice;
  const maxFeePerGas = parseQuantity(tx.maxFeePerGas);
  if (maxFeePerGas !== null) entry.maxFeePerGas = maxFeePerGas;
  const maxPriorityFeePerGas = parseQuantity(tx.maxPriorityFeePerGas);
  if (maxPriorityFeePerGas !== null) entry.maxPriorityFeePerGas = maxPriorityFeePerGas;
  return entry;
};

export function buildPoolSnapshot(raw: unknown): PoolSnapshot {
  const root = isRecord(raw) ? raw : null;
  const pendingEntries: PoolEntry[] = [];
  let queuedCount = 0;

  const pendingMap = root !== null && isRecord(root.pending) ? root.pending : null;
  if (pendingMap !== null) {
    for (const [account, byNonce] of Object.entries(pendingMap)) {
      if (!isRecord(byNonce)) continue;
      for (const [nonceKey, txRaw] of Object.entries(byNonce)) {
        const entry = normalizeEntry(txRaw, account, parseNonceKey(nonceKey));
        if (entry) pendingEntries.push(entry);
      }
    }
  }

  const queuedMap = root !== null && isRecord(root.queued) ? root.queued : null;
  if (queuedMap !== null) {
    for (const byNonce of Object.values(queuedMap)) {
      if (!isRecord(byNonce)) continue;
      for (const txRaw of Object.values(byNonce)) {
        if (isRecord(txRaw) && nonEmptyString(txRaw.hash) && nonEmptyString(txRaw.from)) {
          queuedCount += 1;
        }
      }
    }
  }

  pendingEntries.sort((a, b) => {
    const lowerA = a.account.toLowerCase();
    const lowerB = b.account.toLowerCase();
    if (lowerA !== lowerB) return lowerA < lowerB ? -1 : 1;
    if (a.account !== b.account) return a.account < b.account ? -1 : 1;
    return a.accountNonce - b.accountNonce;
  });

  const pendingCount = pendingEntries.length;
  return {
    pending: pendingEntries.slice(0, TXPOOL_DISPLAY_CAP),
    pendingCount,
    queuedCount,
    truncated: pendingCount > TXPOOL_DISPLAY_CAP,
  };
}

const TXPOOL_UNSUPPORTED_MESSAGE =
  'This RPC does not expose the transaction pool (txpool_* is not supported)';

const TXPOOL_UNSUPPORTED_PATTERN =
  /(method[^\n]*not[^\n]*(found|exist|available|support))|not[^\n]*supported|does not exist|unimplemented/i;

export function isTxPoolUnsupportedError(error: unknown): boolean {
  const text = typeof error === 'string' ? error : errorChainText(error);
  return TXPOOL_UNSUPPORTED_PATTERN.test(text) || text.includes('-32601');
}

const TXPOOL_REQUEST_BUDGET_MS = 8_000;

export async function fetchPendingTransactions(chainId: number): Promise<TxPoolResult> {
  if (!Number.isFinite(chainId) || chainId <= 0) {
    return { status: 'failed', chainId, message: 'Unknown chain' };
  }
  try {
    const raw = await withTimeout(
      rpcRequest(chainId, { method: 'txpool_content', params: [] }),
      TXPOOL_REQUEST_BUDGET_MS,
      'txpool_content',
    );
    if (!isRecord(raw)) {
      return {
        status: 'failed',
        chainId,
        message: 'txpool_content returned an unexpected shape',
      };
    }
    return { status: 'ok', chainId, ...buildPoolSnapshot(raw) };
  } catch (error) {
    if (isTxPoolUnsupportedError(error)) {
      return { status: 'unsupported', chainId, message: TXPOOL_UNSUPPORTED_MESSAGE };
    }
    return { status: 'failed', chainId, message: 'Failed to fetch the transaction pool' };
  }
}

const txpoolCache = createQueryCache<TxPoolResult, [number]>('txpool');

const queryTxPool = bindQueryFn(fetchPendingTransactions, txpoolCache);

const useTxPoolQuery = createPolledQueryHook({
  queryFn: queryTxPool,
  interval: TXPOOL_INTERVAL,
});

export function usePendingTransactions(chainId: number): PolledQueryResult<TxPoolResult> {
  return useTxPoolQuery([chainId]);
}
