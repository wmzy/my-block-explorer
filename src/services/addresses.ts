import type { Transaction } from '@/types/blockchain';
import type { AddressContractSnapshot } from '@/types/address';
import type { PhishingFlag } from '@/types/metadata';

import { api, get, longRunningApi, withSignal } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import type { ScanJob } from './addressScan';
import {
  addressTransactionPageSchema,
  type AddressTxFilters,
  type TxCoverage,
  type TxUnavailabilityReason,
} from '@/types/addressTransactions';

type AddressTransactionPage = {
  transactions: Transaction[];
  total: number;
  method?: string;
  coverage?: TxCoverage;
  reason?: TxUnavailabilityReason;
  source?: { kind: 'indexer'; host: string };
  indexerFallback?: { host: string };
  searchWindowBlocks?: number;
  window?: number;
  filtersApplied?: AddressTxFilters;
  deepScan?: ScanJob;
};

export type AddressInfoResponse = {
  chainId: number;
  chainName: string;
  timestamp: string;
  address: AddressContractSnapshot<string> & {
    address: string;
    lastQueried?: string;
    /** Present only when the installed phishing pack flags this address — absent is not a safety claim. */
    phishing?: PhishingFlag;
  };
};

export function fetchAddressInfo(
  chainId: number,
  address: string,
  signal?: AbortSignal,
): Promise<AddressInfoResponse | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  return get<AddressInfoResponse>(
    `/api/chains/${chainId}/addresses/${address}`,
    undefined,
    withSignal(api, signal),
  );
}

export function fetchAddressTransactions(
  chainId: number,
  address: string,
  limit: number,
  offset: number,
  searchWindow?: number,
  filters?: AddressTxFilters,
  signal?: AbortSignal,
): Promise<AddressTransactionPage | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  return get<unknown>(
    `/api/chains/${chainId}/addresses/${address}/transactions`,
    {
      limit,
      offset,
      window: searchWindow,
      ...(filters ?? {}),
    },
    withSignal(longRunningApi, signal),
  ).then(raw => {
    if (raw === undefined) return undefined;
    const parsed = addressTransactionPageSchema.safeParse(raw);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map(issue => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ');
      throw new Error(`Unexpected address transaction payload (${detail})`);
    }
    return raw as AddressTransactionPage;
  });
}

const addressInfoCache = createQueryCache<AddressInfoResponse | undefined, [number, string]>(
  'addresses-info',
);

const addressTransactionsCache = createQueryCache<
  AddressTransactionPage | undefined,
  [number, string, number, number, number | undefined, AddressTxFilters?]
>('addresses-transactions');

const queryAddressInfo = bindQueryFn(fetchAddressInfo, addressInfoCache);
const queryAddressTransactions = bindQueryFn(fetchAddressTransactions, addressTransactionsCache);

const useAddressInfoQuery = createQueryHook({ queryFn: queryAddressInfo });
const useAddressTransactionsQuery = createQueryHook({
  queryFn: queryAddressTransactions,
});

export function useAddressInfo(chainId: number, address: string) {
  return useAddressInfoQuery([chainId, address]);
}

export function useAddressTransactions(
  chainId: number,
  address: string,
  limit: number,
  offset: number,
  searchWindow?: number,
  filters?: AddressTxFilters,
) {
  return useAddressTransactionsQuery([chainId, address, limit, offset, searchWindow, filters]);
}

/** Drops every cached address transaction page — call when the address-history index source
 * changes, so a list never mixes pages from two sources. */
export function clearAddressTransactionsCache(): void {
  addressTransactionsCache.clear();
}

/** Drops every cached address info record — call after a pack install/remove changes
 * label provenance or phishing flags. */
export function clearAddressInfoCache(): void {
  addressInfoCache.clear();
}
