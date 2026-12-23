import { describe, expect, it } from 'vitest';

import {
  countStorageChanges,
  normalizePrestateDiff,
  normalizeReplayStateDiff,
} from '@/util/stateDiffFormat';

const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';
const BYSTANDER = '0x3333333333333333333333333333333333333333';

const word = (value: number | bigint): string => `0x${value.toString(16).padStart(64, '0')}`;
const SLOT0 = word(0);
const SLOT2 = word(2);
const ZERO = word(0);

describe('normalizePrestateDiff', () => {
  it('keeps only changed fields, drops unchanged accounts and sorts slots', () => {
    const diff = normalizePrestateDiff({
      pre: {
        [SENDER]: { balance: '0x1bc16d674ec80000', nonce: 5 },
        [TARGET]: {
          balance: '0x0',
          nonce: 0,
          code: '0x6080',
          storage: { [SLOT2]: word(7), [SLOT0]: word(1) },
        },
        [BYSTANDER]: { balance: '0x1' },
      },
      post: {
        [SENDER]: { balance: '0xde0b6b3a7640000', nonce: 6 },
        [TARGET]: { balance: '0x0', storage: { [SLOT0]: ZERO, [SLOT2]: word(7) } },
        [BYSTANDER]: { balance: '0x1' },
      },
    });

    expect(diff).not.toBeNull();
    expect(diff?.source).toBe('prestate');
    expect(diff?.accounts).toHaveLength(2);

    expect(diff?.accounts[0]).toEqual({
      address: SENDER,
      created: false,
      deleted: false,
      balance: { from: 2_000_000_000_000_000_000n, to: 1_000_000_000_000_000_000n },
      nonce: { from: 5, to: 6 },
      code: null,
      storage: [],
    });

    // A slot written back to zero is a change; an untouched slot is not.
    expect(diff?.accounts[1]).toMatchObject({
      address: TARGET,
      balance: null,
      nonce: null,
      code: null,
      storage: [{ slot: SLOT0, slotNumber: '0', from: word(1), to: ZERO }],
    });
  });

  it('treats an empty pre side as a created account with zeroed defaults', () => {
    const diff = normalizePrestateDiff({
      pre: { [TARGET]: {} },
      post: {
        [TARGET]: { balance: '0x0', nonce: '0x0', code: '0x6080', storage: { [SLOT0]: word(42) } },
      },
    });

    expect(diff?.accounts).toEqual([
      {
        address: TARGET,
        created: true,
        deleted: false,
        balance: null,
        nonce: null,
        code: { from: null, to: '0x6080' },
        storage: [{ slot: SLOT0, slotNumber: '0', from: ZERO, to: word(42) }],
      },
    ]);
  });

  it('treats a missing post entry as a deleted account', () => {
    const diff = normalizePrestateDiff({
      pre: {
        [TARGET]: { balance: '0x5', nonce: 3, code: '0x6080', storage: { [SLOT0]: word(1) } },
      },
      post: {},
    });

    expect(diff?.accounts).toEqual([
      {
        address: TARGET,
        created: false,
        deleted: true,
        balance: { from: 5n, to: 0n },
        nonce: { from: 3, to: 0 },
        code: { from: '0x6080', to: null },
        storage: [{ slot: SLOT0, slotNumber: '0', from: word(1), to: ZERO }],
      },
    ]);
  });

  it('treats the explicit cleared shape as a deleted account', () => {
    const diff = normalizePrestateDiff({
      pre: { [TARGET]: { balance: '0x5', nonce: 3, code: '0x6080' } },
      post: { [TARGET]: { balance: '0x0', nonce: 0, code: '0x' } },
    });

    expect(diff?.accounts[0]).toMatchObject({
      deleted: true,
      balance: { from: 5n, to: 0n },
      nonce: { from: 3, to: 0 },
      code: { from: '0x6080', to: null },
    });
  });

  it('does not claim deletion from a bare zero balance', () => {
    const diff = normalizePrestateDiff({
      pre: { [TARGET]: { balance: '0x5', nonce: 3, code: '0x6080' } },
      post: { [TARGET]: { balance: '0x0' } },
    });

    expect(diff?.accounts[0]).toMatchObject({
      deleted: false,
      balance: { from: 5n, to: 0n },
      nonce: null,
      code: null,
    });
  });

  it('reads an empty code word as code removal', () => {
    const diff = normalizePrestateDiff({
      pre: { [TARGET]: { code: '0x6080' } },
      post: { [TARGET]: { code: '0x' } },
    });

    expect(diff?.accounts[0]?.code).toEqual({ from: '0x6080', to: null });
  });

  it('skips malformed entries instead of failing the whole diff', () => {
    const diff = normalizePrestateDiff({
      pre: {
        'not-an-address': { balance: '0x1' },
        [TARGET]: null,
        [SENDER]: { balance: '0x1', storage: { [SLOT0]: 'not-hex', garbage: word(3) } },
      },
      post: { [SENDER]: { balance: '0x2' } },
    });

    expect(diff?.accounts).toEqual([
      {
        address: SENDER,
        created: false,
        deleted: false,
        balance: { from: 1n, to: 2n },
        nonce: null,
        code: null,
        storage: [],
      },
    ]);
  });

  it('accepts prestate/poststate as the map keys', () => {
    const diff = normalizePrestateDiff({
      prestate: { [SENDER]: { nonce: 1 } },
      poststate: { [SENDER]: { nonce: 2 } },
    });

    expect(diff?.accounts[0]?.nonce).toEqual({ from: 1, to: 2 });
  });

  it('reads a slot reported on one side only against zero (anvil shape)', () => {
    const diff = normalizePrestateDiff({
      pre: { [TARGET]: { balance: '0x0', nonce: 1, code: '0x6080' } },
      post: { [TARGET]: { storage: { [SLOT0]: word(7) } } },
    });

    expect(diff?.accounts[0]).toMatchObject({
      address: TARGET,
      created: false,
      deleted: false,
      balance: null,
      nonce: null,
      code: null,
      storage: [{ slot: SLOT0, slotNumber: '0', from: ZERO, to: word(7) }],
    });
  });

  it('returns null for results without both maps', () => {
    expect(normalizePrestateDiff(null)).toBeNull();
    expect(normalizePrestateDiff({})).toBeNull();
    expect(normalizePrestateDiff({ pre: { [SENDER]: { nonce: 1 } } })).toBeNull();
    expect(normalizePrestateDiff({ pre: [], post: {} })).toBeNull();
  });
});

it('lists the base-fee burn address after the other accounts', () => {
  const BURN = '0x0000000000000000000000000000000000000000';
  const diff = normalizePrestateDiff({
    pre: { [BURN]: { balance: '0x1' }, [TARGET]: { balance: '0x5' }, [SENDER]: { nonce: 1 } },
    post: { [BURN]: { balance: '0x2' }, [TARGET]: { balance: '0x6' }, [SENDER]: { nonce: 2 } },
  });

  expect(diff?.accounts.map(account => account.address)).toEqual([TARGET, SENDER, BURN]);
});

describe('normalizeReplayStateDiff', () => {
  it('reads "*", "+" and "-" operations', () => {
    const diff = normalizeReplayStateDiff({
      trace: [],
      vmTrace: null,
      stateDiff: {
        [SENDER]: {
          balance: { '*': { from: '0x1bc16d674ec80000', to: '0xde0b6b3a7640000' } },
          nonce: { '*': { from: 5, to: 6 } },
        },
        [TARGET]: {
          balance: { '+': '0x0' },
          code: { '+': '0x6080' },
          storage: { [SLOT0]: { '+': word(42) }, [SLOT2]: { '-': word(9) } },
        },
      },
    });

    expect(diff?.source).toBe('replay');
    expect(diff?.accounts).toHaveLength(2);
    expect(diff?.accounts[0]).toMatchObject({
      address: SENDER,
      created: false,
      deleted: false,
      balance: { from: 2_000_000_000_000_000_000n, to: 1_000_000_000_000_000_000n },
      nonce: { from: 5, to: 6 },
    });
    expect(diff?.accounts[1]).toMatchObject({
      address: TARGET,
      created: true,
      deleted: false,
      balance: null,
      code: { from: null, to: '0x6080' },
      storage: [
        { slot: SLOT0, slotNumber: '0', from: ZERO, to: word(42) },
        { slot: SLOT2, slotNumber: '2', from: word(9), to: ZERO },
      ],
    });
  });

  it('marks a self-destructed account as deleted', () => {
    const diff = normalizeReplayStateDiff({
      stateDiff: {
        [TARGET]: {
          balance: { '-': '0x5' },
          code: { '-': '0x6080' },
          storage: { [SLOT0]: { '-': word(1) } },
        },
      },
    });

    expect(diff?.accounts).toEqual([
      {
        address: TARGET,
        created: false,
        deleted: true,
        balance: { from: 5n, to: 0n },
        nonce: null,
        code: { from: '0x6080', to: null },
        storage: [{ slot: SLOT0, slotNumber: '0', from: word(1), to: ZERO }],
      },
    ]);
  });

  it('drops no-op operations and malformed entries', () => {
    const diff = normalizeReplayStateDiff({
      stateDiff: {
        [SENDER]: { balance: { '*': { from: '0x1', to: '0x1' } }, nonce: { '=': 4 } },
        [TARGET]: {
          balance: { '*': { from: 'abc', to: '0x2' } },
          storage: { bad: { '+': '0x1' } },
        },
      },
    });

    expect(diff).toEqual({ source: 'replay', accounts: [] });
  });

  it('returns null without a stateDiff object', () => {
    expect(normalizeReplayStateDiff(null)).toBeNull();
    expect(normalizeReplayStateDiff({ trace: [], vmTrace: null })).toBeNull();
    expect(normalizeReplayStateDiff({ stateDiff: 'none' })).toBeNull();
  });
});

describe('countStorageChanges', () => {
  it('sums storage rows across accounts', () => {
    const diff = normalizeReplayStateDiff({
      stateDiff: {
        [TARGET]: { storage: { [SLOT0]: { '+': word(1) }, [SLOT2]: { '+': word(2) } } },
        [SENDER]: { balance: { '+': '0x1' }, storage: { [SLOT0]: { '+': word(3) } } },
      },
    });

    expect(countStorageChanges(diff ?? { source: 'replay', accounts: [] })).toBe(3);
  });
});
