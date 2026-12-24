import { describe, it, expect } from 'vitest';

import {
  addressTransactionPageSchema,
  txCoverageSchema,
  txUnavailabilityReasonSchema,
} from '@/types/addressTransactions';

const page = {
  transactions: [{ hash: '0xabc', blockNumber: 1 }],
  total: 1,
  method: 'binary-search',
  coverage: 'partial',
  reason: 'no-outgoing-transactions',
  searchWindowBlocks: 2_500_000,
};

describe('addressTransactions contract', () => {
  it('accepts the served page shape and keeps unknown fields (loose)', () => {
    const parsed = addressTransactionPageSchema.safeParse({ ...page, futureField: 'kept' });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect((parsed.data as Record<string, unknown>).futureField).toBe('kept');
  });

  it('rejects a coverage value outside the closed vocabulary', () => {
    expect(addressTransactionPageSchema.safeParse({ ...page, coverage: 'mostly' }).success).toBe(
      false,
    );
    expect(txCoverageSchema.options).toEqual(['complete', 'partial', 'none']);
  });

  it('rejects a reason outside the closed vocabulary', () => {
    expect(addressTransactionPageSchema.safeParse({ ...page, reason: 'rpc-timeout' }).success).toBe(
      false,
    );
    expect(txUnavailabilityReasonSchema.options).toContain('search-failed');
  });

  it('accepts the external index source and its fallback marker', () => {
    const indexed = addressTransactionPageSchema.safeParse({
      ...page,
      source: { kind: 'indexer', host: 'eth.blockscout.com' },
    });
    expect(indexed.success).toBe(true);

    const fallback = addressTransactionPageSchema.safeParse({
      ...page,
      indexerFallback: { host: 'eth.blockscout.com' },
    });
    expect(fallback.success).toBe(true);

    expect(
      addressTransactionPageSchema.safeParse({ ...page, source: { kind: 'rpc', host: 'x' } })
        .success,
    ).toBe(false);
  });

  it('requires the counter and a transaction list', () => {
    expect(addressTransactionPageSchema.safeParse({ transactions: [] }).success).toBe(false);
    expect(
      addressTransactionPageSchema.safeParse({ transactions: null, total: 0 }).success,
    ).toBe(false);
    expect(addressTransactionPageSchema.safeParse({ transactions: [], total: -1 }).success).toBe(
      false,
    );
  });
});
