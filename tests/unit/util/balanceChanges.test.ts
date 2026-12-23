import { describe, expect, it } from 'vitest';

import { buildBalanceChanges } from '@/util/balanceChanges';
import type { AccountStateChange, StateDiff } from '@/util/stateDiffFormat';
import type { DecodedTokenTransfer } from '@/util/tokenTransferDecode';

const A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const C = '0xcccccccccccccccccccccccccccccccccccccccc';
const D = '0xdddddddddddddddddddddddddddddddddddddddd';
const ZERO = '0x0000000000000000000000000000000000000000';
const T1 = '0x1111111111111111111111111111111111111111';
const T2 = '0x2222222222222222222222222222222222222222';
const T3 = '0x3333333333333333333333333333333333333333';

const account = (
  address: string,
  balance: { from: bigint; to: bigint } | null = null,
): AccountStateChange => ({
  address,
  created: false,
  deleted: false,
  balance,
  nonce: balance === null ? { from: 0, to: 1 } : null,
  code: null,
  storage: [],
});

const diffOf = (...accounts: AccountStateChange[]): StateDiff => ({ source: 'prestate', accounts });

const erc20 = (
  from: string,
  to: string,
  value: string,
  token: string = T1,
): DecodedTokenTransfer => ({ kind: 'erc20', token, from, to, value });

const erc721 = (
  from: string,
  to: string,
  tokenId: string,
  token: string = T2,
): DecodedTokenTransfer => ({ kind: 'erc721', token, from, to, tokenId });

const erc1155 = (
  from: string,
  to: string,
  id: string,
  amount: string,
  token: string = T3,
): DecodedTokenTransfer => ({ kind: 'erc1155_single', token, from, to, id, amount });

const erc1155Batch = (
  from: string,
  to: string,
  ids: string[],
  amounts: string[],
  token: string = T3,
): DecodedTokenTransfer => ({ kind: 'erc1155_batch', token, from, to, ids, amounts });

describe('buildBalanceChanges', () => {
  it('puts the native row first and orders tokens by first appearance, not by address', () => {
    const groups = buildBalanceChanges(diffOf(account(A, { from: 2n, to: 1n })), [
      erc721(A, C, '7'),
      erc20(A, B, '100'),
    ]);

    expect(groups.map(group => group.address)).toEqual([A, C, B]);
    expect(groups[0].rows).toEqual([
      { kind: 'native', address: A, from: 2n, to: 1n, delta: -1n },
      { kind: 'erc721', address: A, token: T2, tokenId: '7', delta: -1n },
      { kind: 'erc20', address: A, token: T1, delta: -100n },
    ]);
    expect(groups[1].rows).toEqual([
      { kind: 'erc721', address: C, token: T2, tokenId: '7', delta: 1n },
    ]);
    expect(groups[2].rows).toEqual([{ kind: 'erc20', address: B, token: T1, delta: 100n }]);
  });

  it('nets multiple transfers per (address, token)', () => {
    const groups = buildBalanceChanges(diffOf(), [
      erc20(A, B, '100'),
      erc20(B, A, '30'),
      erc20(A, B, '20'),
    ]);

    expect(groups).toEqual([
      { address: A, rows: [{ kind: 'erc20', address: A, token: T1, delta: -90n }] },
      { address: B, rows: [{ kind: 'erc20', address: B, token: T1, delta: 90n }] },
    ]);
  });

  it('keeps zero deltas for zero-amount transfers, self-transfers and equal balances', () => {
    const groups = buildBalanceChanges(diffOf(account(D, { from: 5n, to: 5n })), [
      erc20(A, B, '0'),
      erc20(C, C, '5'),
    ]);

    expect(groups).toEqual([
      { address: D, rows: [{ kind: 'native', address: D, from: 5n, to: 5n, delta: 0n }] },
      { address: A, rows: [{ kind: 'erc20', address: A, token: T1, delta: 0n }] },
      { address: B, rows: [{ kind: 'erc20', address: B, token: T1, delta: 0n }] },
      { address: C, rows: [{ kind: 'erc20', address: C, token: T1, delta: 0n }] },
    ]);
  });

  it('moves one token unit per ERC-721 transfer and sorts token ids numerically', () => {
    const groups = buildBalanceChanges(diffOf(), [
      erc721(A, B, '9'),
      erc721(A, B, '10'),
      erc721(A, B, '7'),
      erc721(B, A, '9'),
    ]);

    expect(groups).toEqual([
      {
        address: A,
        rows: [
          { kind: 'erc721', address: A, token: T2, tokenId: '7', delta: -1n },
          { kind: 'erc721', address: A, token: T2, tokenId: '9', delta: 0n },
          { kind: 'erc721', address: A, token: T2, tokenId: '10', delta: -1n },
        ],
      },
      {
        address: B,
        rows: [
          { kind: 'erc721', address: B, token: T2, tokenId: '7', delta: 1n },
          { kind: 'erc721', address: B, token: T2, tokenId: '9', delta: 0n },
          { kind: 'erc721', address: B, token: T2, tokenId: '10', delta: 1n },
        ],
      },
    ]);
  });

  it('nets ERC-1155 single and batch transfers per id', () => {
    const groups = buildBalanceChanges(diffOf(), [
      erc1155(A, B, '5', '3'),
      erc1155Batch(A, B, ['5', '6'], ['1', '2']),
    ]);

    expect(groups).toEqual([
      {
        address: A,
        rows: [
          { kind: 'erc1155', address: A, token: T3, tokenId: '5', delta: -4n },
          { kind: 'erc1155', address: A, token: T3, tokenId: '6', delta: -2n },
        ],
      },
      {
        address: B,
        rows: [
          { kind: 'erc1155', address: B, token: T3, tokenId: '5', delta: 4n },
          { kind: 'erc1155', address: B, token: T3, tokenId: '6', delta: 2n },
        ],
      },
    ]);
  });

  it('appends log-only addresses after diff accounts in first-appearance order', () => {
    // A is a diff account (nonce only) that only gains token rows; B is a diff account.
    const groups = buildBalanceChanges(diffOf(account(A), account(B, { from: 1n, to: 2n })), [
      erc20(C, D, '5'),
      erc20(D, A, '7'),
    ]);

    expect(groups.map(group => group.address)).toEqual([A, B, C, D]);
    expect(groups[0].rows).toEqual([{ kind: 'erc20', address: A, token: T1, delta: 7n }]);
    expect(groups[1].rows).toEqual([{ kind: 'native', address: B, from: 1n, to: 2n, delta: 1n }]);
    expect(groups[2].rows).toEqual([{ kind: 'erc20', address: C, token: T1, delta: -5n }]);
    expect(groups[3].rows).toEqual([{ kind: 'erc20', address: D, token: T1, delta: -2n }]);
  });

  it('lists the zero address last even when it is log-only or mid-diff', () => {
    const mint = buildBalanceChanges(diffOf(account(A, { from: 10n, to: 8n })), [
      erc20(ZERO, A, '3'),
      erc20(B, C, '1'),
    ]);
    expect(mint.map(group => group.address)).toEqual([A, B, C, ZERO]);
    expect(mint[3].rows).toEqual([{ kind: 'erc20', address: ZERO, token: T1, delta: -3n }]);

    const burn = buildBalanceChanges(
      diffOf(account(ZERO, { from: 100n, to: 90n }), account(A, { from: 5n, to: 4n })),
      [],
    );
    expect(burn.map(group => group.address)).toEqual([A, ZERO]);
    expect(burn[1].rows).toEqual([
      { kind: 'native', address: ZERO, from: 100n, to: 90n, delta: -10n },
    ]);
  });

  it('skips transfers whose numbers cannot be parsed', () => {
    const malformed: DecodedTokenTransfer[] = [
      erc20(C, D, 'not-a-number'),
      erc721(C, D, '1.5'),
      erc1155(C, D, '5', ''),
      erc1155Batch(C, D, ['1', 'x'], ['1', '1']),
    ];
    const groups = buildBalanceChanges(diffOf(), [...malformed, erc20(A, B, '5')]);

    expect(groups).toEqual([
      { address: A, rows: [{ kind: 'erc20', address: A, token: T1, delta: -5n }] },
      { address: B, rows: [{ kind: 'erc20', address: B, token: T1, delta: 5n }] },
    ]);
  });

  it('lowercases addresses and tokens and merges a case-insensitive self-transfer', () => {
    const groups = buildBalanceChanges(diffOf(account(A.toUpperCase(), { from: 1n, to: 0n })), [
      {
        kind: 'erc20',
        token: T1.toUpperCase(),
        from: A.toUpperCase(),
        to: A,
        value: '5',
      },
    ]);

    expect(groups).toEqual([
      {
        address: A,
        rows: [
          { kind: 'native', address: A, from: 1n, to: 0n, delta: -1n },
          { kind: 'erc20', address: A, token: T1, delta: 0n },
        ],
      },
    ]);
  });

  it('returns [] when nothing was touched', () => {
    expect(buildBalanceChanges(diffOf(), [])).toEqual([]);
    expect(buildBalanceChanges(diffOf(account(A)), [])).toEqual([]);
  });
});
