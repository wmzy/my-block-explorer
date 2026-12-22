import { getAddress, type Address, type Hex } from 'viem';
import { isAddressShape } from '@/util/address';
import { createRpcClient } from '@/util/realTimeData';
import {
  EIP1822_PROXIABLE_SLOT,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
  classifyProxyCode,
  decodeMinimalProxy,
  slotValueToAddress,
  type DetectedProxy,
} from '@/util/proxyDetection';

export const PROXY_TYPE_LABELS: Record<string, string> = {
  'transparent': 'EIP-1967 Transparent',
  'uups': 'UUPS',
  'beacon': 'Beacon',
  'minimal': 'Minimal',
  'zeppelinos': 'ZeppelinOS',
  'gnosis-safe': 'Gnosis Safe',
  'diamond': 'Diamond (EIP-2535)',
  'eip1167': 'EIP-1167 Clone',
  'unknown': 'Unknown',
};

export const DETECTED_PROXY_KIND_LABELS: Record<DetectedProxy['kind'], string> = {
  eip1967: 'EIP-1967',
  eip1822: 'EIP-1822',
  beacon: 'Beacon (EIP-1967)',
  eip1167: 'Minimal (EIP-1167)',
};

export const DETECTED_PROXY_VIA_LABELS: Record<DetectedProxy['via'], string> = {
  'bytecode': 'runtime bytecode pattern',
  'storage-slot': 'implementation storage slot',
  'beacon-slot': 'beacon storage slot + implementation() call on the beacon',
};

const BEACON_IMPLEMENTATION_ABI = [
  {
    inputs: [],
    name: 'implementation',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

const isNonZeroAddress = (value: unknown): value is Address =>
  typeof value === 'string' && isAddressShape(value) && !/^0x0{40}$/i.test(value);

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

    const codeKind = classifyProxyCode(code);
    if (codeKind?.kind === 'eip1167') {
      return { kind: 'eip1167', implementation: decodeMinimalProxy(code), via: 'bytecode' };
    }

    const readSlotAddress = async (slot: Hex): Promise<Address | null> => {
      try {
        const value =
          (await client.getStorageAt({ address: address as Address, slot })) ??
          `0x${'0'.repeat(64)}`;
        return slotValueToAddress(value);
      } catch {
        return null;
      }
    };

    const impl1967 = await readSlotAddress(EIP1967_IMPLEMENTATION_SLOT);
    if (impl1967) {
      return {
        kind: 'eip1967',
        implementation: impl1967,
        via: 'storage-slot',
        slot: EIP1967_IMPLEMENTATION_SLOT,
      };
    }

    const impl1822 = await readSlotAddress(EIP1822_PROXIABLE_SLOT);
    if (impl1822) {
      return {
        kind: 'eip1822',
        implementation: impl1822,
        via: 'storage-slot',
        slot: EIP1822_PROXIABLE_SLOT,
      };
    }

    const beacon = await readSlotAddress(EIP1967_BEACON_SLOT);
    if (beacon) {
      let implementation: Address | null = null;
      try {
        const result = await client.readContract({
          address: beacon,
          abi: BEACON_IMPLEMENTATION_ABI,
          functionName: 'implementation',
        });
        implementation = isNonZeroAddress(result) ? getAddress(result) : null;
      } catch {
        implementation = null;
      }
      return { kind: 'beacon', implementation, via: 'beacon-slot', slot: EIP1967_BEACON_SLOT };
    }

    if (codeKind?.kind === 'beacon') {
      return { kind: 'beacon', implementation: null, via: 'bytecode' };
    }

    return null;
  } catch {
    return null;
  }
};
