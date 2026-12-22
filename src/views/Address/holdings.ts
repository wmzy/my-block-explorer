import type { TokenTransfer } from '@/services/tokenTransfers';

export type SharedTokenClass = 'erc20' | 'erc721' | 'unknown';

export type TokenHolding =
  | { kind: 'erc20'; token: string; net: bigint; transferCount: number }
  | { kind: 'erc721'; token: string; heldIds: string[]; transferCount: number }
  | { kind: 'erc1155'; token: string; tokenId: string; net: bigint; transferCount: number }
  | { kind: 'unclassified'; token: string; net: bigint; transferCount: number };

import { parseDecimalBigInt } from '@/util/strictInteger';

export function compareTokenIds(a: string, b: string): number {
  const aValue = parseDecimalBigInt(a);
  const bValue = parseDecimalBigInt(b);
  if (aValue !== null && bValue !== null) {
    if (aValue !== bValue) return aValue < bValue ? -1 : 1;
    return 0;
  }
  const aNumeric = aValue !== null;
  const bNumeric = bValue !== null;
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

type TokenGroup = {
  token: string;
  transferCount: number;
  classification: SharedTokenClass | null;
  erc20Net: bigint;
  unclassifiedNet: bigint;
  erc721Counts: Map<string, number> | null;
  erc1155Nets: Map<string, bigint> | null;
};

function createGroup(token: string): TokenGroup {
  return {
    token,
    transferCount: 0,
    classification: null,
    erc20Net: 0n,
    unclassifiedNet: 0n,
    erc721Counts: null,
    erc1155Nets: null,
  };
}

function erc721CountsOf(group: TokenGroup): Map<string, number> {
  group.erc721Counts ??= new Map();
  return group.erc721Counts;
}

function erc1155NetsOf(group: TokenGroup): Map<string, bigint> {
  group.erc1155Nets ??= new Map();
  return group.erc1155Nets;
}

function compareHoldings(a: TokenHolding, b: TokenHolding): number {
  if (a.transferCount !== b.transferCount) return b.transferCount - a.transferCount;
  const tokenA = a.token.toLowerCase();
  const tokenB = b.token.toLowerCase();
  if (tokenA !== tokenB) return tokenA < tokenB ? -1 : 1;
  if (a.kind === 'erc1155' && b.kind === 'erc1155') {
    const absA = a.net < 0n ? -a.net : a.net;
    const absB = b.net < 0n ? -b.net : b.net;
    if (absA !== absB) return absA > absB ? -1 : 1;
    return compareTokenIds(a.tokenId, b.tokenId);
  }
  return 0;
}

function nettingSign(transfer: TokenTransfer, target: string | undefined): bigint | null {
  if (target === undefined) return transfer.direction === 'in' ? 1n : -1n;
  const received = transfer.to.toLowerCase() === target;
  const sent = transfer.from.toLowerCase() === target;
  if (received && sent) return 0n;
  if (received) return 1n;
  if (sent) return -1n;
  return 0n;
}

export function aggregateTokenHoldings(
  transfers: readonly TokenTransfer[],
  classifyShared: (token: string) => SharedTokenClass,
  holder?: string,
): TokenHolding[] {
  const groups = new Map<string, TokenGroup>();
  const target = holder?.toLowerCase();

  for (const transfer of transfers) {
    const key = transfer.token.toLowerCase();
    let group = groups.get(key);
    if (group === undefined) {
      group = createGroup(transfer.token);
      groups.set(key, group);
    }
    const sign = nettingSign(transfer, target);
    if (sign === null) continue;

    switch (transfer.standard) {
      case 'erc1155-single': {
        const tokenId = transfer.tokenIds?.[0] ?? '?';
        const amount = parseDecimalBigInt(transfer.amounts?.[0] ?? transfer.value);
        if (amount === null) break;
        const nets = erc1155NetsOf(group);
        nets.set(tokenId, (nets.get(tokenId) ?? 0n) + sign * amount);
        group.transferCount += 1;
        break;
      }
      case 'erc1155-batch': {
        const ids = transfer.tokenIds;
        const amounts = transfer.amounts;
        if (ids === undefined || amounts === undefined) break;
        const length = Math.min(ids.length, amounts.length);
        let contributed = false;
        const nets = erc1155NetsOf(group);
        for (let i = 0; i < length; i += 1) {
          const amount = parseDecimalBigInt(amounts[i]);
          if (amount === null) continue;
          nets.set(ids[i], (nets.get(ids[i]) ?? 0n) + sign * amount);
          contributed = true;
        }
        if (contributed) group.transferCount += 1;
        break;
      }
      case 'erc20-or-erc721': {
        group.classification ??= classifyShared(group.token);
        const classification = group.classification;
        if (classification === 'erc721') {
          const counts = erc721CountsOf(group);
          const id = transfer.value;
          counts.set(id, (counts.get(id) ?? 0) + (sign === 1n ? 1 : sign === -1n ? -1 : 0));
          group.transferCount += 1;
        } else {
          const amount = parseDecimalBigInt(transfer.value);
          if (amount === null) break;
          if (classification === 'erc20') {
            group.erc20Net += sign * amount;
          } else {
            group.unclassifiedNet += sign * amount;
          }
          group.transferCount += 1;
        }
        break;
      }
    }
  }

  const holdings: TokenHolding[] = [];
  for (const group of groups.values()) {
    if (group.erc20Net !== 0n) {
      holdings.push({
        kind: 'erc20',
        token: group.token,
        net: group.erc20Net,
        transferCount: group.transferCount,
      });
    }
    if (group.unclassifiedNet !== 0n) {
      holdings.push({
        kind: 'unclassified',
        token: group.token,
        net: group.unclassifiedNet,
        transferCount: group.transferCount,
      });
    }
    if (group.erc721Counts !== null) {
      const heldIds = [...group.erc721Counts]
        .filter(([, count]) => count > 0)
        .map(([id]) => id)
        .sort(compareTokenIds);
      if (heldIds.length > 0) {
        holdings.push({
          kind: 'erc721',
          token: group.token,
          heldIds,
          transferCount: group.transferCount,
        });
      }
    }
    if (group.erc1155Nets !== null) {
      for (const [tokenId, net] of group.erc1155Nets) {
        if (net !== 0n) {
          holdings.push({
            kind: 'erc1155',
            token: group.token,
            tokenId,
            net,
            transferCount: group.transferCount,
          });
        }
      }
    }
  }
  return holdings.sort(compareHoldings);
}

type UsdPriceLike = { usd: number; fetchedAt: number };

type HoldingsUsdEstimate = {
  totalUsd: number;
  pricedTokens: number;
  erc20Tokens: number;
  fetchedAt: number;
};

export function estimateHoldingsUsd(
  rows: ReadonlyArray<{
    amount: bigint;
    decimals: number | undefined;
    price: UsdPriceLike | null | undefined;
  }>,
): HoldingsUsdEstimate | null {
  const estimate: HoldingsUsdEstimate = {
    totalUsd: 0,
    pricedTokens: 0,
    erc20Tokens: rows.length,
    fetchedAt: 0,
  };

  for (const row of rows) {
    if (row.decimals === undefined) continue;
    if (row.price === null || row.price === undefined) continue;
    estimate.totalUsd += (Number(row.amount) / 10 ** row.decimals) * row.price.usd;
    estimate.pricedTokens += 1;
    if (row.price.fetchedAt > estimate.fetchedAt) {
      estimate.fetchedAt = row.price.fetchedAt;
    }
  }

  return estimate.pricedTokens === 0 ? null : estimate;
}
