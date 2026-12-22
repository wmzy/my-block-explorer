import type { TokenTransfer } from '@/services/tokenTransfers';
import { formatRawUnits } from '@/util/format';
import { parseDecimalBigInt } from '@/util/strictInteger';

export function formatTokenSupply(totalSupply: bigint, decimals: number | null): string {
  return formatRawUnits(totalSupply, decimals);
}

type DiscoveredHolder = { address: string; net: bigint };

type DiscoveredHolders = {
  holders: DiscoveredHolder[];
  excludedTransfers: number;
};

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function computeDiscoveredHolders(
  transfers: readonly TokenTransfer[],
  token: string,
  isErc20: boolean,
  limit = 5,
): DiscoveredHolders {
  const tokenLower = token.toLowerCase();
  const nets = new Map<string, bigint>();
  let excludedTransfers = 0;

  const apply = (participant: string, delta: bigint): void => {
    if (participant === ZERO_ADDRESS) return;
    nets.set(participant, (nets.get(participant) ?? 0n) + delta);
  };

  for (const transfer of transfers) {
    if (transfer.token.toLowerCase() !== tokenLower) continue;
    if (!isErc20 || transfer.standard !== 'erc20-or-erc721') {
      excludedTransfers += 1;
      continue;
    }
    const amount = parseDecimalBigInt(transfer.value);
    if (amount === null) {
      excludedTransfers += 1;
      continue;
    }
    apply(transfer.from, -amount);
    apply(transfer.to, amount);
  }

  const holders = [...nets.entries()]
    .filter(([, net]) => net !== 0n)
    .map(([address, net]) => ({ address, net }))
    .sort((a, b) => (b.net !== a.net ? (b.net > a.net ? 1 : -1) : a.address < b.address ? -1 : 1))
    .slice(0, limit);
  return { holders, excludedTransfers };
}
