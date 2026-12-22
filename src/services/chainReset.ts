import { useEffect, useState } from 'react';
import { del } from '@/util/http';
import { CHAIN_RESET_DISMISSED_PREFIX, LAST_HEAD_STORAGE_PREFIX } from '@/util/storageKeys';
import { readStorageItem, writeStorageItem } from '@/util/storageAccess';

export const CHAIN_RESET_THRESHOLD_BLOCKS = 5;

export type StoredChainHead = { blockNumber: number; updatedAt: number };

export function detectChainReset(stored: StoredChainHead | null, current: number | null): boolean {
  if (stored === null || current === null) return false;
  return stored.blockNumber - current >= CHAIN_RESET_THRESHOLD_BLOCKS;
}

export function lastHeadStorageKey(chainId: number): string {
  return `${LAST_HEAD_STORAGE_PREFIX}${chainId}`;
}

export function readStoredHead(chainId: number): StoredChainHead | null {
  const raw = readStorageItem(lastHeadStorageKey(chainId));
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { blockNumber, updatedAt } = parsed as Record<string, unknown>;
    if (
      typeof blockNumber !== 'number' ||
      !Number.isFinite(blockNumber) ||
      blockNumber < 0 ||
      typeof updatedAt !== 'number' ||
      !Number.isFinite(updatedAt)
    ) {
      return null;
    }
    return { blockNumber, updatedAt };
  } catch {
    return null;
  }
}

export function storeHead(chainId: number, blockNumber: number): void {
  writeStorageItem(
    lastHeadStorageKey(chainId),
    JSON.stringify({ blockNumber, updatedAt: Date.now() }),
  );
}

export function dismissalStorageKey(chainId: number, storedBlockNumber: number): string {
  return `${CHAIN_RESET_DISMISSED_PREFIX}${chainId}:${storedBlockNumber}`;
}

export function isResetDismissed(chainId: number, storedBlockNumber: number): boolean {
  return readStorageItem(dismissalStorageKey(chainId, storedBlockNumber)) !== null;
}

export function dismissChainReset(chainId: number, storedBlockNumber: number): void {
  writeStorageItem(dismissalStorageKey(chainId, storedBlockNumber), '1');
}

export function acknowledgeChainReset(chainId: number, currentBlockNumber: number): void {
  storeHead(chainId, currentBlockNumber);
}

export type ClearedChainIndexedCounts = {
  events: number;
  ranges: number;
  scans: number;
  scanFindings: number;
  scanInternalTxs: number;
};

export type ClearedChainCacheData = {
  contractSources: number;
  storageLayouts: number;
  blocks: number;
  transactions: number;
  indexed?: ClearedChainIndexedCounts;
};

export async function clearChainCachedData(chainId: number): Promise<ClearedChainCacheData> {
  const body = await del<unknown>(`/api/chains/${chainId}/cached-data`);
  const cleared =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>).cleared
      : undefined;
  if (typeof cleared !== 'object' || cleared === null) {
    throw new Error('The cache-clear endpoint answered without a cleared-counts object.');
  }
  const { contractSources, storageLayouts, blocks, transactions } = cleared as Record<
    string,
    unknown
  >;
  if (
    typeof contractSources !== 'number' ||
    typeof storageLayouts !== 'number' ||
    typeof blocks !== 'number' ||
    typeof transactions !== 'number'
  ) {
    throw new Error('The cache-clear endpoint answered without honest numeric counts.');
  }

  const isNum = (value: unknown): value is number => typeof value === 'number';
  const indexedRaw = (cleared as Record<string, unknown>).indexed;
  let indexed: ClearedChainIndexedCounts | undefined;
  if (indexedRaw !== undefined) {
    const { events, ranges, scans, scanFindings, scanInternalTxs } = (indexedRaw ??
      {}) as Record<string, unknown>;
    if (
      !isNum(events) ||
      !isNum(ranges) ||
      !isNum(scans) ||
      !isNum(scanFindings) ||
      !isNum(scanInternalTxs)
    ) {
      throw new Error('The cache-clear endpoint answered without honest indexed counts.');
    }
    indexed = { events, ranges, scans, scanFindings, scanInternalTxs };
  }

  return {
    contractSources,
    storageLayouts,
    blocks,
    transactions,
    ...(indexed === undefined ? {} : { indexed }),
  };
}

export type ChainResetState = {
  suspected: boolean;
  storedHead: StoredChainHead | null;
};

export function useChainResetDetection(chainId: number, head: bigint | null): ChainResetState {
  const [state, setState] = useState<ChainResetState>({
    suspected: false,
    storedHead: null,
  });

  useEffect(() => {
    if (head === null) return;
    const current = Number(head);
    const stored = readStoredHead(chainId);

    if (detectChainReset(stored, current)) {
      setState({ suspected: true, storedHead: stored });
      return;
    }

    if (stored === null || current > stored.blockNumber) {
      storeHead(chainId, current);
      setState({
        suspected: false,
        storedHead: { blockNumber: current, updatedAt: Date.now() },
      });
      return;
    }

    setState({ suspected: false, storedHead: stored });
  }, [chainId, head]);

  return state;
}
