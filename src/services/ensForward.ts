import { createRpcClient } from '@/util/realTimeData';

export const ENS_RESOLUTION_CHAIN_ID = 1;

type EnsAddressResolution =
  | { status: 'resolved'; address: `0x${string}` }
  | { status: 'not-found' }
  | { status: 'failed' }
  | { status: 'no-rpc' };

export async function resolveEnsAddress(name: string): Promise<EnsAddressResolution> {
  let client: Awaited<ReturnType<typeof createRpcClient>>;
  try {
    client = await createRpcClient(ENS_RESOLUTION_CHAIN_ID);
  } catch {
    return { status: 'no-rpc' };
  }

  try {
    const address = await client.getEnsAddress({ name: name.toLowerCase() });
    return address ? { status: 'resolved', address } : { status: 'not-found' };
  } catch {
    return { status: 'failed' };
  }
}

export type EnsDestinations = {
  primaryChainId: number;
  alternateChainId: number | null;
};

export function ensDestinations(viewingChainId: number | undefined): EnsDestinations {
  return {
    primaryChainId: ENS_RESOLUTION_CHAIN_ID,
    alternateChainId:
      viewingChainId !== undefined && viewingChainId !== ENS_RESOLUTION_CHAIN_ID
        ? viewingChainId
        : null,
  };
}
