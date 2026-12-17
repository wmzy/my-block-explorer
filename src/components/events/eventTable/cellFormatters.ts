import { formatAddress, formatFixedDecimals, formatHash } from '@/util/format';

// Helper functions — thin N/A-fallback wrappers over the canonical
// formatters (addresses 6/4 via formatAddress(addr, 4), hashes 10/8 via
// formatHash(hash, 8)); only the blank-cell fallback is local.
export const formatAddressCell = (address: string): string =>
  address ? formatAddress(address, 4) : 'N/A';

export const formatTransactionHash = (hash: string): string => (hash ? formatHash(hash, 8) : 'N/A');

// Local name deliberately distinct from util/format's formatValue: this
// cell contract is 6 fixed decimals with a '<0.000001 ETH' floor and an
// 'N/A' fallback — a same-name twin of the 4-decimal canonical silently
// invites the wrong import (the round-8 same-name-different-semantics
// trap).
export const formatEthCell = (value?: string): string => {
  if (!value) return 'N/A';
  try {
    const wei = BigInt(value);
    if (wei === 0n) return '0.000000 ETH';
    // Exact integer rendering at 6 displayed decimals: the old
    // `parseFloat(formatEther(...)).toFixed(6)` printed a NONZERO value
    // below 0.0000005 ETH as an exact "0.000000 ETH" (a 400,000,000-wei
    // withdrawal read as zero), collapsed distinct amounts past 2^53,
    // and switched to "1e+21" above that.
    const shown = formatFixedDecimals(wei, 18, 6);
    if (shown === null) return `${value} wei`;
    if (/^0*\.?0*$/.test(shown)) return '<0.000001 ETH';
    return `${shown} ETH`;
  } catch {
    return `${value} wei`;
  }
};
