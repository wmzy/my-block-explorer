import type { StorageLayoutResponse as StorageLayoutEnvelope } from '@/types/storage';

import { isChainSupported } from '@/config/chains';
import { api, get, longRunningApi, withSignal } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import { MS_PER_DAY } from '@/util/time';

export const IMMUTABLE_CACHE_TIME = MS_PER_DAY;

type ContractSource = Record<string, unknown>;
type ContractAbi = Record<string, unknown>;
type ContractCreation = Record<string, unknown>;

type StorageLayoutResponse = Omit<StorageLayoutEnvelope, 'error'>;

export function fetchContractSource(
  chainId: number,
  address: string,
  signal?: AbortSignal,
): Promise<ContractSource | undefined> {
  if (!(chainId > 0) || !isChainSupported(chainId) || address.length === 0) {
    return Promise.resolve(undefined);
  }
  return get<ContractSource>(
    `/api/chains/${chainId}/contracts/${address}/source`,
    undefined,
    withSignal(longRunningApi, signal),
  );
}

export function fetchContractAbi(
  chainId: number,
  address: string,
  signal?: AbortSignal,
): Promise<ContractAbi | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  return get<ContractAbi>(
    `/api/chains/${chainId}/contracts/${address}/abi`,
    undefined,
    withSignal(api, signal),
  );
}

function fetchContractCreation(
  chainId: number,
  address: string,
  signal?: AbortSignal,
): Promise<ContractCreation | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  return get<ContractCreation>(
    `/api/chains/${chainId}/contracts/${address}/creation`,
    undefined,
    withSignal(api, signal),
  );
}

export function fetchStorageLayout(
  chainId: number,
  address: string,
  signal?: AbortSignal,
): Promise<StorageLayoutResponse | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  return get<StorageLayoutResponse>(
    `/api/chains/${chainId}/contracts/${address}/storage-layout`,
    undefined,
    withSignal(longRunningApi, signal),
  );
}

export const contractSourceCache = createQueryCache<ContractSource | undefined, [number, string]>(
  'contracts-source',
  IMMUTABLE_CACHE_TIME,
);

const contractCreationCache = createQueryCache<
  ContractCreation | undefined,
  [number, string]
>('contracts-creation', IMMUTABLE_CACHE_TIME);

const storageLayoutCache = createQueryCache<
  StorageLayoutResponse | undefined,
  [number, string]
>('contracts-storage-layout', IMMUTABLE_CACHE_TIME);

const queryContractSource = bindQueryFn(fetchContractSource, contractSourceCache);
const queryContractCreation = bindQueryFn(fetchContractCreation, contractCreationCache);
const queryStorageLayout = bindQueryFn(fetchStorageLayout, storageLayoutCache);

const useContractSourceQuery = createQueryHook({ queryFn: queryContractSource });
const useContractCreationQuery = createQueryHook({
  queryFn: queryContractCreation,
});
const useStorageLayoutQuery = createQueryHook({
  queryFn: queryStorageLayout,
  staleTime: IMMUTABLE_CACHE_TIME,
});

export function useContractSource(chainId: number, address: string) {
  return useContractSourceQuery([chainId, address]);
}

export function useContractCreation(chainId: number, address: string) {
  return useContractCreationQuery([chainId, address]);
}

export function useStorageLayout(chainId: number, address: string) {
  return useStorageLayoutQuery([chainId, address]);
}
