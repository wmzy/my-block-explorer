import { createRpcClient } from '@/util/realTimeData';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import { ENS_RESOLUTION_CHAIN_ID } from './ensForward';

export async function fetchEnsName(
  address: string | undefined,
  _chainId?: number,
): Promise<string | null | undefined> {
  if (!address) return undefined;
  try {
    const client = await createRpcClient(ENS_RESOLUTION_CHAIN_ID);
    const name = await client.getEnsName({ address: address as `0x${string}` });
    if (!name) return null;
    const forwardAddress = await client.getEnsAddress({ name });
    if (!forwardAddress) return null;
    return forwardAddress.toLowerCase() === address.toLowerCase() ? name : null;
  } catch {
    return null;
  }
}

const ensNameCache = createQueryCache<
  string | null | undefined,
  [string | undefined, number | undefined]
>('ens-name');

const queryEnsName = bindQueryFn(fetchEnsName, ensNameCache);

const useEnsNameQuery = createQueryHook({ queryFn: queryEnsName });

export function useEnsName(
  address: string | undefined,
  chainId?: number,
): {
  data: string | null;
  loading: boolean;
} {
  const query = useEnsNameQuery([address, chainId]);
  return { data: query.data ?? null, loading: query.loading };
}
