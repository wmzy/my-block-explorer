import { formatAddress, formatFixedDecimals, formatHash } from '@/util/format';

export const formatAddressCell = (address: string): string =>
  address ? formatAddress(address, 4) : 'N/A';

export const formatTransactionHash = (hash: string): string => (hash ? formatHash(hash, 8) : 'N/A');

export const formatEthCell = (value?: string): string => {
  if (!value) return 'N/A';
  try {
    const wei = BigInt(value);
    if (wei === 0n) return '0.000000 ETH';
    const shown = formatFixedDecimals(wei, 18, 6);
    if (shown === null) return `${value} wei`;
    if (/^0*\.?0*$/.test(shown)) return '<0.000001 ETH';
    return `${shown} ETH`;
  } catch {
    return `${value} wei`;
  }
};
