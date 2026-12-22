import { getAddress, isAddress } from 'viem';

export const HEX_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function isAddressShape(input: string): boolean {
  return HEX_ADDRESS_RE.test(input);
}

type AddressVerdict =
  | { tier: 'invalid-shape' }
  | { tier: 'invalid-checksum'; checksummed: `0x${string}` }
  | { tier: 'valid'; checksummed: `0x${string}` };

export function addressVerdict(input: string): AddressVerdict {
  if (!HEX_ADDRESS_RE.test(input)) {
    return { tier: 'invalid-shape' };
  }
  const checksummed = getAddress(input);
  const body = input.slice(2);
  const isMixedCase = /[a-f]/.test(body) && /[A-F]/.test(body);
  if (isMixedCase && input !== checksummed) {
    return { tier: 'invalid-checksum', checksummed };
  }
  return { tier: 'valid', checksummed };
}

type CodeVerdict = 'eoa' | 'delegated' | 'contract';

const EIP7702_PREFIX = '0xef0100';
const EIP7702_DESIGNATOR_LENGTH = EIP7702_PREFIX.length + 40;

export function codeVerdict(code: string | null | undefined): CodeVerdict {
  if (!code || code === '0x') return 'eoa';
  const normalized = code.toLowerCase();
  if (
    normalized.length === EIP7702_DESIGNATOR_LENGTH &&
    normalized.startsWith(EIP7702_PREFIX)
  ) {
    return 'delegated';
  }
  return 'contract';
}

export function checksumAddress(address: string): `0x${string}` {
  try {
    if (!address || !isAddress(address)) {
      return address as `0x${string}`;
    }
    return getAddress(address);
  } catch {
    return address as `0x${string}`;
  }
}

export function addressEquals(address1: string, address2: string): boolean {
  if (!address1 || !address2) return false;
  try {
    return getAddress(address1) === getAddress(address2);
  } catch {
    return address1.toLowerCase() === address2.toLowerCase();
  }
}

export function isValidAddress(address: string): boolean {
  return isAddress(address);
}
