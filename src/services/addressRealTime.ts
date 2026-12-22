import { getContractCode, getRealTimeAddressData } from '@/util/realTimeData';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

import { IMMUTABLE_CACHE_TIME } from './contracts';

export type RealTimeAddressData = {
  chainId: number;
  balance: string;
  balanceWei: string;
  transactionCount: number;
  latestBlock: number;
  lastUpdatedAt: number;
};

type ContractCode = Awaited<ReturnType<typeof getContractCode>>;

export async function fetchRealTimeAddressData(
  chainId: number,
  address: string,
): Promise<RealTimeAddressData | undefined> {
  if (!(chainId > 0) || address.length === 0) return undefined;
  const data = await getRealTimeAddressData(chainId, address);
  return { ...data, chainId, lastUpdatedAt: Date.now() };
}

export async function fetchContractCode(
  chainId: number,
  address: string,
): Promise<ContractCode | undefined> {
  if (!(chainId > 0) || address.length === 0) return Promise.resolve(undefined);
  const code = await getContractCode(chainId, address);
  return code ?? '0x';
}

const realTimeAddressCache = createQueryCache<
  RealTimeAddressData | undefined,
  [number, string]
>('address-realtime');

const contractCodeCache = createQueryCache<ContractCode | undefined, [number, string]>(
  'address-contract-code',
  IMMUTABLE_CACHE_TIME,
);

const queryRealTimeAddressData = bindQueryFn(fetchRealTimeAddressData, realTimeAddressCache);
const queryContractCode = bindQueryFn(fetchContractCode, contractCodeCache);

const useRealTimeAddressDataQuery = createQueryHook({
  queryFn: queryRealTimeAddressData,
});
const useContractCodeQuery = createQueryHook({ queryFn: queryContractCode });

export function useRealTimeAddressData(chainId: number, address: string) {
  return useRealTimeAddressDataQuery([chainId, address]);
}

export function useContractCode(chainId: number, address: string) {
  return useContractCodeQuery([chainId, address]);
}
