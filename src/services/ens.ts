import { createRpcClient } from '@/util/realTimeData';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';
import { getIpfsGateway } from '@/services/nftMetadata';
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

export async function fetchEnsAvatar(name: string | undefined): Promise<string | null | undefined> {
  if (!name) return undefined;
  try {
    const client = await createRpcClient(ENS_RESOLUTION_CHAIN_ID);
    // IPFS avatars resolve through the explorer's configured gateway (Settings → IPFS).
    const avatar = await client.getEnsAvatar({
      name,
      assetGatewayUrls: { ipfs: getIpfsGateway() },
    });
    return avatar === null || avatar === '' ? null : avatar;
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

const ensAvatarCache = createQueryCache<string | null | undefined, [string | undefined]>(
  'ens-avatar',
);

const queryEnsAvatar = bindQueryFn(fetchEnsAvatar, ensAvatarCache);

const useEnsAvatarQuery = createQueryHook({ queryFn: queryEnsAvatar });

export function useEnsAvatar(name: string | null | undefined): {
  data: string | null;
  loading: boolean;
} {
  const query = useEnsAvatarQuery([name ?? undefined]);
  return { data: query.data ?? null, loading: query.loading };
}
