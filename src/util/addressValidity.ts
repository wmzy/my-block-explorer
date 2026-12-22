import { getAddress } from 'viem';

import { addressVerdict } from '@/util/address';

type AddressValidityTier = 'format' | 'checksum';

type AddressValidity = { valid: true } | { valid: false; tier: AddressValidityTier };

export function checkAddressValidity(address: string): AddressValidity {
  const verdict = addressVerdict(address);
  if (verdict.tier === 'invalid-shape') {
    return { valid: false, tier: 'format' };
  }
  if (verdict.tier === 'invalid-checksum') {
    return { valid: false, tier: 'checksum' };
  }
  return { valid: true };
}

export function checksummedAddressOrNull(raw: string): string | null {
  const trimmed = raw.trim();
  if (!checkAddressValidity(trimmed).valid) return null;
  return getAddress(trimmed);
}
