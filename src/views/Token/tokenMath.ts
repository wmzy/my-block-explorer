import type { TokenTransfer } from '@/services/tokenTransfers';
import { parseDecimalBigInt } from '@/util/strictInteger';
import { computeDiscoveredHolders } from '@/views/Address/tokenOverview';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

type HolderShare = {
  address: string;
  net: bigint;
  shareBps: number | null;
};

type RankedHolders = {
  shares: HolderShare[];
  discoveredSupply: bigint;
  excludedTransfers: number;
};

const allParticipants = (transfers: readonly TokenTransfer[]): number =>
  Math.max(1, transfers.length * 2);

export function rankHolderShares(
  transfers: readonly TokenTransfer[],
  token: string,
  isErc20: boolean,
  topN = 10,
): RankedHolders {
  const full = computeDiscoveredHolders(transfers, token, isErc20, allParticipants(transfers));
  let discoveredSupply = 0n;
  for (const holder of full.holders) {
    if (holder.net > 0n) discoveredSupply += holder.net;
  }
  const shares = full.holders.slice(0, topN).map(holder => ({
    address: holder.address,
    net: holder.net,
    shareBps:
      holder.net > 0n && discoveredSupply > 0n
        ? Number((holder.net * 10_000n) / discoveredSupply)
        : null,
  }));
  return {
    shares,
    discoveredSupply,
    excludedTransfers: full.excludedTransfers,
  };
}

type MintBurnTotals = {
  mintCount: number;
  burnCount: number;
  minted: bigint | null;
  burned: bigint | null;
  excludedTransfers: number;
};

export function aggregateMintBurn(
  transfers: readonly TokenTransfer[],
  token: string,
  isErc20: boolean,
): MintBurnTotals {
  const tokenLower = token.toLowerCase();
  let mintCount = 0;
  let burnCount = 0;
  let minted = 0n;
  let burned = 0n;
  let excludedTransfers = 0;

  for (const transfer of transfers) {
    if (transfer.token.toLowerCase() !== tokenLower) continue;
    const isMint = transfer.from === ZERO_ADDRESS;
    const isBurn = transfer.to === ZERO_ADDRESS;
    if (!isMint && !isBurn) continue;
    if (isMint) mintCount += 1;
    if (isBurn) burnCount += 1;
    if (!isErc20 || transfer.standard !== 'erc20-or-erc721') {
      excludedTransfers += 1;
      continue;
    }
    const amount = parseDecimalBigInt(transfer.value);
    if (amount === null) {
      excludedTransfers += 1;
      continue;
    }
    if (isMint) minted += amount;
    if (isBurn) burned += amount;
  }

  return {
    mintCount,
    burnCount,
    minted: isErc20 ? minted : null,
    burned: isErc20 ? burned : null,
    excludedTransfers,
  };
}

export function formatSharePct(shareBps: number): string {
  const whole = Math.floor(shareBps / 100);
  const frac = shareBps % 100;
  return `${whole}.${String(frac).padStart(2, '0')}%`;
}
