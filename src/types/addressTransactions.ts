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

// Echoed narrowing filters: the backend compares wei as bigint, the wire carries decimal strings.
export type AddressTxFilters<Value = string> = {
  fromAddress?: string;
  toAddress?: string;
  minValue?: Value;
  maxValue?: Value;
  method?: string;
};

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
  indexerFallback: z.object({ host: z.string() }).optional(),
  deepScan: z.unknown().optional(),
});
