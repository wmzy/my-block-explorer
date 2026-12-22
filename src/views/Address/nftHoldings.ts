import { compareTokenIds, type SharedTokenClass } from '@/views/Address/holdings';
import { parseDecimalBigInt } from '@/util/strictInteger';
import type { TokenTransfer } from '@/services/tokenTransfers';

export type Nft1155Balance = { tokenId: string; amount: bigint };

export type NftContractHolding =
  | {
    standard: 'erc721';
    contract: string;
    heldIds: string[];
    heldCount: number;
    sampleIds: string[];
    lastActivityBlock: number;
  }
  | {
    standard: 'erc1155';
    contract: string;
    balances: Nft1155Balance[];
    heldCount: number;
    totalUnits: bigint;
    sampleIds: string[];
    lastActivityBlock: number;
    dataInconsistent: boolean;
  };

type NftHoldings = {
  holdings: NftContractHolding[];
  unclassifiedTransfers: number;
};

type Nft721Group = {
  standard: 'erc721';
  contract: string;
  counts: Map<string, number>;
  lastActivityBlock: number;
};

type Nft1155Group = {
  standard: 'erc1155';
  contract: string;
  nets: Map<string, bigint>;
  lastActivityBlock: number;
};

type NftGroup = Nft721Group | Nft1155Group;

function compareHoldings(a: NftContractHolding, b: NftContractHolding): number {
  if (a.heldCount !== b.heldCount) return b.heldCount - a.heldCount;
  const contractA = a.contract.toLowerCase();
  const contractB = b.contract.toLowerCase();
  if (contractA !== contractB) return contractA < contractB ? -1 : 1;
  return a.standard === b.standard ? 0 : a.standard < b.standard ? -1 : 1;
}

export function aggregateNftHoldings(
  transfers: readonly TokenTransfer[],
  address: string,
  classifyShared: (token: string) => SharedTokenClass,
): NftHoldings {
  const target = address.toLowerCase();
  const groups = new Map<string, NftGroup>();
  let unclassifiedTransfers = 0;

  for (const transfer of transfers) {
    const isRecipient = transfer.to.toLowerCase() === target;
    const isSender = transfer.from.toLowerCase() === target;
    if (!isRecipient && !isSender) continue;

    if (transfer.standard === 'erc1155-single' || transfer.standard === 'erc1155-batch') {
      const slots: readonly { tokenId: string; amount: string }[] =
        transfer.standard === 'erc1155-single'
          ? [
              {
                tokenId: transfer.tokenIds?.[0] ?? '?',
                amount: transfer.amounts?.[0] ?? transfer.value,
              },
            ]
          : (transfer.tokenIds ?? []).map((tokenId, i) => ({
              tokenId,
              amount: transfer.amounts?.[i] ?? '',
            }));
      const contributions: { tokenId: string; delta: bigint }[] = [];
      for (const { tokenId, amount } of slots) {
        const parsed = parseDecimalBigInt(amount);
        if (parsed === null) continue;
        contributions.push({
          tokenId,
          delta: (isRecipient ? parsed : 0n) - (isSender ? parsed : 0n),
        });
      }
      if (contributions.length === 0) continue;
      const group = groupOf(groups, transfer, 'erc1155') as Nft1155Group;
      for (const { tokenId, delta } of contributions) {
        group.nets.set(tokenId, (group.nets.get(tokenId) ?? 0n) + delta);
      }
      continue;
    }

    const classification = classifyShared(transfer.token);
    if (classification === 'erc20') continue;
    if (classification === 'unknown') {
      unclassifiedTransfers += 1;
      continue;
    }
    const group = groupOf(groups, transfer, 'erc721') as Nft721Group;
    const id = transfer.value;
    group.counts.set(id, (group.counts.get(id) ?? 0) + (isRecipient ? 1 : 0) - (isSender ? 1 : 0));
  }

  const holdings: NftContractHolding[] = [];
  for (const group of groups.values()) {
    if (group.standard === 'erc721') {
      const heldIds = [...group.counts]
        .filter(([, count]) => count > 0)
        .map(([id]) => id)
        .sort(compareTokenIds);
      holdings.push({
        standard: 'erc721',
        contract: group.contract,
        heldIds,
        heldCount: heldIds.length,
        sampleIds: heldIds.slice(0, 3),
        lastActivityBlock: group.lastActivityBlock,
      });
      continue;
    }
    const balances: Nft1155Balance[] = [];
    let dataInconsistent = false;
    for (const [tokenId, net] of group.nets) {
      if (net > 0n) balances.push({ tokenId, amount: net });
      else if (net < 0n) dataInconsistent = true;
    }
    balances.sort((a, b) => compareTokenIds(a.tokenId, b.tokenId));
    let totalUnits = 0n;
    for (const { amount } of balances) totalUnits += amount;
    holdings.push({
      standard: 'erc1155',
      contract: group.contract,
      balances,
      heldCount: balances.length,
      totalUnits,
      sampleIds: balances.map(balance => balance.tokenId).slice(0, 3),
      lastActivityBlock: group.lastActivityBlock,
      dataInconsistent,
    });
  }
  return { holdings: holdings.sort(compareHoldings), unclassifiedTransfers };
}

function groupOf(
  groups: Map<string, NftGroup>,
  transfer: TokenTransfer,
  bucket: 'erc721' | 'erc1155',
): NftGroup {
  const key = `${bucket}:${transfer.token.toLowerCase()}`;
  let group = groups.get(key);
  if (group === undefined) {
    group =
      bucket === 'erc721'
        ? {
            standard: 'erc721',
            contract: transfer.token,
            counts: new Map(),
            lastActivityBlock: transfer.blockNumber,
          }
        : {
            standard: 'erc1155',
            contract: transfer.token,
            nets: new Map(),
            lastActivityBlock: transfer.blockNumber,
          };
    groups.set(key, group);
  } else {
    group.lastActivityBlock = Math.max(group.lastActivityBlock, transfer.blockNumber);
  }
  return group;
}
