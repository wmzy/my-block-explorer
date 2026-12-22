import { api, get, withSignal } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import type { CachedContractSummary } from '@/types/contractDirectory';

export const CONTRACT_DIRECTORY_PAGE_SIZE = 50;

type ContractDirectoryPage = {
  chainId: number;
  chainName: string;
  contracts: CachedContractSummary[];
  total: number;
  q: string | null;
  offset: number;
};

export function fetchContractDirectory(
  chainId: number,
  q?: string,
  offset?: number,
  signal?: AbortSignal,
): Promise<ContractDirectoryPage | undefined> {
  if (!(chainId > 0)) return Promise.resolve(undefined);
  const trimmed = q?.trim();
  const needle = trimmed === '' ? undefined : trimmed;
  return get<ContractDirectoryPage>(
    `/api/chains/${chainId}/contracts`,
    { q: needle, offset, limit: CONTRACT_DIRECTORY_PAGE_SIZE },
    withSignal(api, signal),
  );
}

const contractDirectoryCache = createQueryCache<
  ContractDirectoryPage | undefined,
  [number, string, number]
>('contract-directory');

const useContractDirectoryQuery = createQueryHook({
  queryFn: bindQueryFn(fetchContractDirectory, contractDirectoryCache),
});

export function useContractDirectory(chainId: number, q: string | undefined, offset: number) {
  return useContractDirectoryQuery([chainId, q ?? '', offset]);
}
