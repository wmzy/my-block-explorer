import type { TokenTransfer } from '@/services/tokenTransfers';
import { parseDecimalBigInt } from '@/util/strictInteger';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export const NFT_ITEMS_LIMIT = 24;

export type NftItem = {
  standard: 'erc721' | 'erc1155';
  tokenId: string;
  amount: bigint;
  burned: boolean;
};

export function deriveNftItems(
  transfers: readonly TokenTransfer[],
  token: string,
  limit = NFT_ITEMS_LIMIT,
): NftItem[] {
  const tokenLower = token.toLowerCase();
  const items: NftItem[] = [];
  const indexOf = new Map<string, number>();

  const itemFor = (standard: 'erc721' | 'erc1155', tokenId: string): NftItem | null => {
    const existing = indexOf.get(tokenId);
    if (existing !== undefined) {
      return items[existing].standard === standard ? items[existing] : null;
    }
    if (items.length >= limit) return null;
    const item: NftItem = {
      standard,
      tokenId,
      amount: standard === 'erc721' ? 1n : 0n,
      burned: false,
    };
    items.push(item);
    indexOf.set(tokenId, items.length - 1);
    return item;
  };

  for (const transfer of transfers) {
    if (transfer.token.toLowerCase() !== tokenLower) continue;

    if (transfer.standard === 'erc1155-single' || transfer.standard === 'erc1155-batch') {
      const ids = transfer.tokenIds ?? [];
      const amounts = transfer.amounts ?? [];
      const sign = transfer.from === ZERO_ADDRESS ? 1n : transfer.to === ZERO_ADDRESS ? -1n : 0n;
      for (let i = 0; i < ids.length; i += 1) {
        const raw =
          transfer.standard === 'erc1155-single' ? (amounts[i] ?? transfer.value) : amounts[i];
        const amount = parseDecimalBigInt(raw ?? '');
        if (amount === null) continue;
        const item = itemFor('erc1155', ids[i]);
        if (item !== null) item.amount += sign * amount;
      }
      continue;
    }

    if (transfer.logStandard === 'erc721') {
      const tokenId = parseDecimalBigInt(transfer.value);
      if (tokenId !== null) itemFor('erc721', tokenId.toString());
    }
  }

  for (const item of items) {
    if (item.standard === 'erc1155' && item.amount < 0n) {
      item.amount = 0n;
      item.burned = true;
    }
  }

  return items;
}
