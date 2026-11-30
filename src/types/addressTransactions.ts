// Wire contract for GET /api/chains/:chainId/addresses/:address/transactions.
//
// The honesty fields are the closed vocabularies the UI branches on; they
// live here as zod enums so the backend's values and the frontend's unions
// cannot drift apart (the mobile-era "coverage: 'mostly'" class of bug).
// The transaction ENTRIES are validated as a list only: the payload is a
// legacy-compatible superset (several explorers' shapes) and inventing a
// strict schema would reject fields the views legitimately forward. The
// envelope — what the honesty model depends on — is strict.
import { z } from 'zod';
import type { Transaction } from './blockchain';

export const txCoverageSchema = z.enum(['complete', 'partial', 'none']);
export type TxCoverage = z.infer<typeof txCoverageSchema>;

export const txUnavailabilityReasonSchema = z.enum([
  'no-transactions',
  'no-outgoing-transactions',
  'zero-balance',
  'search-failed',
]);
export type TxUnavailabilityReason = z.infer<typeof txUnavailabilityReasonSchema>;

const filtersAppliedSchema = z
  .object({
    fromAddress: z.string().optional(),
    toAddress: z.string().optional(),
    minValue: z.string().optional(),
    maxValue: z.string().optional(),
    method: z.string().optional(),
  })
  .optional();

export const addressTransactionPageSchema = z.looseObject({
  transactions: z.custom<Transaction[]>(value => Array.isArray(value), {
    message: 'transactions must be an array',
  }),
  total: z.number().int().nonnegative(),
  method: z.string().optional(),
  coverage: txCoverageSchema.optional(),
  reason: txUnavailabilityReasonSchema.optional(),
  searchWindowBlocks: z.number().int().nonnegative().optional(),
  window: z.number().int().positive().optional(),
  filtersApplied: filtersAppliedSchema,
  source: z
    .object({ kind: z.literal('indexer'), host: z.string() })
    .optional(),
  // Job DTO is parsed defensively by the Deep Scan panel; the envelope only
  // requires it to be absent-or-object-shaped.
  deepScan: z.unknown().optional(),
});

export type AddressTransactionPageEnvelope = z.infer<typeof addressTransactionPageSchema>;
