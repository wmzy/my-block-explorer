import type { StateDiff } from './stateDiffFormat';
import type { DecodedTokenTransfer } from './tokenTransferDecode';

export type BalanceChangeRow =
  | { kind: 'native'; address: string; from: bigint; to: bigint; delta: bigint }
  | { kind: 'erc20'; address: string; token: string; delta: bigint }
  | { kind: 'erc721'; address: string; token: string; tokenId: string; delta: bigint }
  | { kind: 'erc1155'; address: string; token: string; tokenId: string; delta: bigint };

export type BalanceChangeGroup = { address: string; rows: BalanceChangeRow[] };

// Base-fee burns land on the zero address; it is listed after every other address.
const BURN_ADDRESS = '0x0000000000000000000000000000000000000000';

type TokenKind = 'erc20' | 'erc721' | 'erc1155';

type NativeRow = Extract<BalanceChangeRow, { kind: 'native' }>;
type TokenRow = { kind: TokenKind; tokenId: string; order: bigint; delta: bigint };

// Both maps keep insertion order: tokens by first appearance, ids in the order met.
type AccountRows = { native: NativeRow | null; tokens: Map<string, Map<string, TokenRow>> };

// One netted position of a transfer: the sender gets −delta, the recipient +delta.
type Leg = { token: string; kind: TokenKind; tokenId: string; order: bigint; delta: bigint };

// undefined = not a decimal number; the transfer is skipped rather than failing the table.
// BigInt('') is 0n, so a blank field must be rejected before parsing.
const DECIMAL_UINT_RE = /^\d+$/;
const parseAmount = (raw: string): bigint | undefined => {
  if (!DECIMAL_UINT_RE.test(raw)) return undefined;
  return BigInt(raw);
};

const legsOf = (transfer: DecodedTokenTransfer): Leg[] | undefined => {
  const token = transfer.token.toLowerCase();
  switch (transfer.kind) {
    case 'erc20': {
      const value = parseAmount(transfer.value);
      // order −1 keeps an ERC-20 row ahead of any token ids of the same address.
      return value === undefined
        ? undefined
        : [{ token, kind: 'erc20', tokenId: '', order: -1n, delta: value }];
    }
    case 'erc721': {
      const id = parseAmount(transfer.tokenId);
      return id === undefined
        ? undefined
        : [{ token, kind: 'erc721', tokenId: id.toString(), order: id, delta: 1n }];
    }
    case 'erc1155_single': {
      const id = parseAmount(transfer.id);
      const amount = parseAmount(transfer.amount);
      return id === undefined || amount === undefined
        ? undefined
        : [{ token, kind: 'erc1155', tokenId: id.toString(), order: id, delta: amount }];
    }
    case 'erc1155_batch': {
      const legs: Leg[] = [];
      for (const [index, rawId] of transfer.ids.entries()) {
        const id = parseAmount(rawId);
        const amount = parseAmount(transfer.amounts[index]);
        if (id === undefined || amount === undefined) return undefined;
        legs.push({ token, kind: 'erc1155', tokenId: id.toString(), order: id, delta: amount });
      }
      return legs;
    }
  }
};

const touch = (accounts: Map<string, AccountRows>, address: string, leg: Leg, sign: 1n | -1n) => {
  let account = accounts.get(address);
  if (account === undefined) {
    account = { native: null, tokens: new Map() };
    accounts.set(address, account);
  }
  let byToken = account.tokens.get(leg.token);
  if (byToken === undefined) {
    byToken = new Map();
    account.tokens.set(leg.token, byToken);
  }
  const existing = byToken.get(leg.tokenId);
  if (existing === undefined) {
    byToken.set(leg.tokenId, {
      kind: leg.kind,
      tokenId: leg.tokenId,
      order: leg.order,
      delta: sign * leg.delta,
    });
  } else {
    existing.delta += sign * leg.delta;
  }
};

const rowsOf = (address: string, account: AccountRows): BalanceChangeRow[] => {
  const rows: BalanceChangeRow[] = [];
  if (account.native !== null) rows.push(account.native);
  for (const [token, byId] of account.tokens) {
    const sorted = [...byId.values()].sort((a, b) =>
      a.order < b.order ? -1 : a.order > b.order ? 1 : 0,
    );
    for (const row of sorted) {
      if (row.kind === 'erc20') rows.push({ kind: 'erc20', address, token, delta: row.delta });
      else if (row.kind === 'erc721') {
        rows.push({ kind: 'erc721', address, token, tokenId: row.tokenId, delta: row.delta });
      } else {
        rows.push({ kind: 'erc1155', address, token, tokenId: row.tokenId, delta: row.delta });
      }
    }
  }
  return rows;
};

export function buildBalanceChanges(
  diff: StateDiff,
  transfers: readonly DecodedTokenTransfer[],
): BalanceChangeGroup[] {
  const accounts = new Map<string, AccountRows>();
  for (const account of diff.accounts) {
    if (account.balance === null) continue;
    const address = account.address.toLowerCase();
    accounts.set(address, {
      native: {
        kind: 'native',
        address,
        from: account.balance.from,
        to: account.balance.to,
        delta: account.balance.to - account.balance.from,
      },
      tokens: new Map(),
    });
  }
  for (const transfer of transfers) {
    const legs = legsOf(transfer);
    if (legs === undefined) continue;
    const from = transfer.from.toLowerCase();
    const to = transfer.to.toLowerCase();
    for (const leg of legs) {
      touch(accounts, from, leg, -1n);
      touch(accounts, to, leg, 1n);
    }
  }

  // Diff accounts keep their order; addresses that only appear in logs follow by first
  // appearance. An account with no row at all (nonce/code/storage only) gets no group.
  const groups: BalanceChangeGroup[] = [];
  const listed = new Set<string>();
  const list = (address: string): void => {
    const account = accounts.get(address);
    if (account === undefined || listed.has(address)) return;
    listed.add(address);
    const rows = rowsOf(address, account);
    if (rows.length > 0) groups.push({ address, rows });
  };
  for (const account of diff.accounts) list(account.address.toLowerCase());
  for (const address of accounts.keys()) list(address);

  const burnIndex = groups.findIndex(group => group.address === BURN_ADDRESS);
  if (burnIndex !== -1 && burnIndex !== groups.length - 1) {
    groups.push(...groups.splice(burnIndex, 1));
  }
  return groups;
}
