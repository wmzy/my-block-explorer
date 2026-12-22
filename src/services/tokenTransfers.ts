import { get, longRunningApi, withSignal } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

export type TokenTransferStandard = 'erc20-or-erc721' | 'erc1155-single' | 'erc1155-batch';

export type TransferScanMode = 'participant' | 'token';

export type TokenTransfer = {
  txHash: string;
  blockNumber: number;
  logIndex: number;
  token: string;
  standard: TokenTransferStandard;
  logStandard?: 'erc20' | 'erc721' | 'erc1155';
  from: string;
  to: string;
  value: string;
  tokenIds?: string[];
  amounts?: string[];
  direction: 'in' | 'out' | 'none';
};

export type TokenTransferPage = {
  transfers: TokenTransfer[];
  nextCursor: string | null;
  coverage: 'complete' | 'partial';
  windowBlocks: number;
  scannedAt?: string;
  mode?: TransferScanMode;
};

let armedRefreshKey: string | null = null;

const refreshKeyFor = (
  chainId: number,
  address: string,
  windowBlocks: number | undefined,
  mode: TransferScanMode,
): string => `${chainId}:${address.toLowerCase()}:${windowBlocks ?? 'default'}:${mode}`;

export function requestTokenTransfersRefresh(
  chainId: number,
  address: string,
  windowBlocks?: number,
  mode: TransferScanMode = 'participant',
): void {
  armedRefreshKey = refreshKeyFor(chainId, address, windowBlocks, mode);
}

export function fetchTokenTransfers(
  chainId: number,
  address: string,
  cursor: string,
  limit: number,
  window?: number,
  mode: TransferScanMode = 'participant',
  signal?: AbortSignal,
): Promise<TokenTransferPage | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  const requestKey = refreshKeyFor(chainId, address, window, mode);
  const refresh = armedRefreshKey === requestKey;
  if (refresh) armedRefreshKey = null;
  return get<TokenTransferPage>(
    `/api/chains/${chainId}/addresses/${address}/transfers`,
    {
      cursor,
      limit,
      window,
      mode: mode === 'token' ? 'token' : undefined,
      refresh: refresh ? '1' : undefined,
    },
    withSignal(longRunningApi, signal),
  );
}

const tokenTransfersCache = createQueryCache<
  TokenTransferPage | undefined,
  [number, string, string, number, number | undefined, TransferScanMode]
>('token-transfers');

const queryTokenTransfers = bindQueryFn(fetchTokenTransfers, tokenTransfersCache);

const useTokenTransfersQuery = createQueryHook({ queryFn: queryTokenTransfers });

export function useTokenTransfers(
  chainId: number,
  address: string,
  cursor: string,
  limit: number,
  window?: number,
  mode: TransferScanMode = 'participant',
) {
  return useTokenTransfersQuery([chainId, address, cursor, limit, window, mode]);
}
