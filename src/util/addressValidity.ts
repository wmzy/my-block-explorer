import { getAddress } from 'viem';

// Page-level address validity: the frontend twin of the server's
// getValidatedAddress (src/server/validation.ts) — both are thin skins
// over the shared two-tier verdict (util/address.ts), so a bad address
// renders a single tier-specific guidance card instead of per-query
// error soup, and the frontend can never disagree with the server.
import { addressVerdict } from '@/util/address';

export type AddressValidityTier = 'format' | 'checksum';

export type AddressValidity = { valid: true } | { valid: false; tier: AddressValidityTier };

export function checkAddressValidity(address: string): AddressValidity {
  const verdict = addressVerdict(address);
  // An invalid shape has no checksum to retry in lowercase, so checksum
  // guidance would be misleading for it — the tiers keep their distinct
  // guidance meaning.
  if (verdict.tier === 'invalid-shape') {
    return { valid: false, tier: 'format' };
  }
  if (verdict.tier === 'invalid-checksum') {
    return { valid: false, tier: 'checksum' };
  }
  return { valid: true };
}

/**
 * Checksum a raw address through the same two tiers every address surface
 * uses (shape, then EIP-55 — all-lower/all-upper pass through). Null for
 * anything the explorer would refuse to render as an address. Shared with
 * the Address QR modal and the legacy-note key parser.
 */
export function checksummedAddressOrNull(raw: string): string | null {
  const trimmed = raw.trim();
  if (!checkAddressValidity(trimmed).valid) return null;
  return getAddress(trimmed);
}
