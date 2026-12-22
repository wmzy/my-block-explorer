import { getAddress } from 'viem';
import { codeVerdict } from '@/util/address';

type AddressType = 'eoa' | 'contract' | 'delegated-eoa' | 'unknown';

export function isEip7702Designator(code: string | undefined): boolean {
  return codeVerdict(code) === 'delegated';
}

export function delegationTarget(code: string | undefined): string | undefined {
  if (code === undefined || !isEip7702Designator(code)) return undefined;
  const target = `0x${code.slice('0xef0100'.length)}`;
  try {
    return getAddress(target);
  } catch {
    return target.toLowerCase();
  }
}

type AddressTypeInput = {
  persistentType?: boolean;
  rpcCode?: string;
};

export function classifyAddressType({ persistentType, rpcCode }: AddressTypeInput): AddressType {
  if (isEip7702Designator(rpcCode)) return 'delegated-eoa';
  if (persistentType !== undefined) return persistentType ? 'contract' : 'eoa';
  if (rpcCode !== undefined) {
    return codeVerdict(rpcCode) !== 'eoa' ? 'contract' : 'eoa';
  }
  return 'unknown';
}
