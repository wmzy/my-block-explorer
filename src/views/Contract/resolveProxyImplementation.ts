import type { Address, Hex } from 'viem';
import { createRpcClient } from '@/util/realTimeData';
import { detectProxyOnChain, type DetectedProxy } from '@/util/proxyDetection';

export const PROXY_TYPE_LABELS: Record<string, string> = {
  'transparent': 'EIP-1967 Transparent',
  'uups': 'UUPS',
  'beacon': 'Beacon',
  'minimal': 'Minimal',
  'zeppelinos': 'ZeppelinOS',
  'gnosis-safe': 'Gnosis Safe',
  'diamond': 'Diamond (EIP-2535)',
  'eip1167': 'EIP-1167 Clone',
  'eip7702': 'EIP-7702 Delegation',
  'unknown': 'Unknown',
};

export const DETECTED_PROXY_KIND_LABELS: Record<DetectedProxy['kind'], string> = {
  'eip1967': 'EIP-1967 Proxy',
  'eip1822': 'EIP-1822 Proxy',
  'beacon': 'Beacon (EIP-1967) Proxy',
  'eip1167': 'Minimal (EIP-1167) Proxy',
  'zeppelinos': 'ZeppelinOS Proxy',
  'gnosis-safe': 'Gnosis Safe Proxy',
  'implementation-getter': 'Implementation Getter Proxy',
  'diamond': 'Diamond (EIP-2535) Proxy',
  'eip7702': 'EIP-7702 Delegated Account',
};

export const DETECTED_PROXY_VIA_LABELS: Record<DetectedProxy['via'], string> = {
  'bytecode': 'runtime bytecode pattern',
  'storage-slot': 'implementation storage slot',
  'beacon-slot': 'beacon storage slot + implementation() call on the beacon',
  'getter': 'implementation() / masterCopy() getter call',
  'loupe': 'facetAddresses() loupe call',
  'slot-zero': 'storage slot 0 fallback',
};

export const resolveProxyImplementation = async (
  chainId: number,
  address: string,
): Promise<DetectedProxy | null> => {
  try {
    const client = await createRpcClient(chainId);

    let code: Hex;
    try {
      code = (await client.getCode({ address: address as Address })) ?? '0x';
    } catch {
      return null;
    }
    if (code === '0x') return null;

    return await detectProxyOnChain(client, address as Address, { code });
  } catch {
    return null;
  }
};
