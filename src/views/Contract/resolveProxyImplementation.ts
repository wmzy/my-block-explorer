import type { Address, Hex } from 'viem';
import { t } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';
import { createRpcClient } from '@/util/realTimeData';
import { detectProxyOnChain, type DetectedProxy } from '@/util/proxyDetection';

const PROXY_TYPE_KEYS: Record<string, MessageKey> = {
  'transparent': 'contract.proxyType.transparent',
  'uups': 'contract.proxyType.uups',
  'beacon': 'contract.proxyType.beacon',
  'minimal': 'contract.proxyType.minimal',
  'zeppelinos': 'contract.proxyType.zeppelinos',
  'gnosis-safe': 'contract.proxyType.gnosisSafe',
  'diamond': 'contract.proxyType.diamond',
  'eip1167': 'contract.proxyType.eip1167',
  'eip7702': 'contract.proxyType.eip7702',
  'unknown': 'contract.proxyType.unknown',
};

// Resolved at call time: a module-scope label table would freeze the import-time locale.
export const proxyTypeDisplayLabel = (proxyType: string | undefined): string => {
  if (proxyType === 'eip7702') return t('contract.proxyType.eip7702');
  const key = PROXY_TYPE_KEYS[proxyType ?? 'unknown'];
  if (key !== undefined) return t(key);
  return t('contract.proxyType.custom', { type: (proxyType ?? 'unknown').toUpperCase() });
};

const PROXY_KIND_KEYS: Record<DetectedProxy['kind'], MessageKey> = {
  'eip1967': 'contract.proxy.kind.eip1967',
  'eip1822': 'contract.proxy.kind.eip1822',
  'beacon': 'contract.proxy.kind.beacon',
  'eip1167': 'contract.proxy.kind.eip1167',
  'zeppelinos': 'contract.proxy.kind.zeppelinos',
  'gnosis-safe': 'contract.proxy.kind.gnosisSafe',
  'implementation-getter': 'contract.proxy.kind.implementationGetter',
  'diamond': 'contract.proxy.kind.diamond',
  'eip7702': 'contract.proxy.kind.eip7702',
};

export const proxyKindLabel = (kind: DetectedProxy['kind']): string => t(PROXY_KIND_KEYS[kind]);

const PROXY_VIA_KEYS: Record<DetectedProxy['via'], MessageKey> = {
  'bytecode': 'contract.proxy.via.bytecode',
  'storage-slot': 'contract.proxy.via.storageSlot',
  'beacon-slot': 'contract.proxy.via.beaconSlot',
  'getter': 'contract.proxy.via.getter',
  'loupe': 'contract.proxy.via.loupe',
  'slot-zero': 'contract.proxy.via.slotZero',
};

export const proxyViaLabel = (via: DetectedProxy['via']): string => t(PROXY_VIA_KEYS[via]);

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
