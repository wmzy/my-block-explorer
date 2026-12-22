import { z } from 'zod';
import { clampInternalTxDepth, DEFAULT_INTERNAL_TX_DEPTH } from '@/util/internalTxScan';
import { MAX_WINDOW_BLOCKS } from '@/util/scanLadder';
import { checkAddressValidity } from '@/util/addressValidity';

export const activityTabSchema = z.enum(['transactions', 'transfers', 'internal']);

export type ActivityTabId = z.infer<typeof activityTabSchema>;

export const transferStandardSchema = z.enum(['erc20', 'erc721', 'erc1155']);

export type TransferStandardId = z.infer<typeof transferStandardSchema>;

export const addressSearchSchema = z.object({
  page: z.coerce.number().catch(1),
  window: z.coerce.number().int().min(1).optional().catch(undefined),
  ttPage: z.coerce.number().catch(1),
  ttWindow: z.coerce.number().int().min(1).max(MAX_WINDOW_BLOCKS).optional().catch(undefined),
  ttStandard: transferStandardSchema.optional().catch(undefined),
  itDepth: z.coerce.number().int().positive().optional().catch(undefined),
  tab: activityTabSchema.optional().catch(undefined),
  tfFrom: z.string().optional().catch(undefined),
  tfTo: z.string().optional().catch(undefined),
  tfMin: z.string().optional().catch(undefined),
  tfMax: z.string().optional().catch(undefined),
  tfMethod: z.string().optional().catch(undefined),
});

export const effectiveInternalTxDepth = (itDepth: number | undefined): number =>
  clampInternalTxDepth(itDepth ?? DEFAULT_INTERNAL_TX_DEPTH);

export const effectiveActivityTab = (
  tab: ActivityTabId | undefined,
  ttPage: number,
): ActivityTabId => tab ?? (ttPage > 1 ? 'transfers' : 'transactions');

export const clampPage = (page: number): number => Math.max(1, Math.floor(page));

type EffectiveTxFilters = {
  fromAddress?: string;
  toAddress?: string;
  minValue?: string;
  maxValue?: string;
  method?: string;
};

const TF_WEI_RE = /^\d+$/;
const TF_SELECTOR_RE = /^0x[0-9a-fA-F]{8}$/;

const validFilterAddress = (raw: string | undefined): string | undefined => {
  if (raw === undefined || raw === '') return undefined;
  return checkAddressValidity(raw).valid ? raw : undefined;
};

const validFilterWei = (raw: string | undefined): string | undefined => {
  if (raw === undefined || raw === '') return undefined;
  return TF_WEI_RE.test(raw) ? raw : undefined;
};

const validFilterSelector = (raw: string | undefined): string | undefined => {
  if (raw === undefined || raw === '') return undefined;
  return TF_SELECTOR_RE.test(raw) ? raw : undefined;
};

export const effectiveTxFilters = (search: {
  tfFrom?: string;
  tfTo?: string;
  tfMin?: string;
  tfMax?: string;
  tfMethod?: string;
}): EffectiveTxFilters => ({
  ...(validFilterAddress(search.tfFrom) !== undefined ? { fromAddress: search.tfFrom } : {}),
  ...(validFilterAddress(search.tfTo) !== undefined ? { toAddress: search.tfTo } : {}),
  ...(validFilterWei(search.tfMin) !== undefined ? { minValue: search.tfMin } : {}),
  ...(validFilterWei(search.tfMax) !== undefined ? { maxValue: search.tfMax } : {}),
  ...(validFilterSelector(search.tfMethod) !== undefined ? { method: search.tfMethod } : {}),
});

export const hasActiveTxFilters = (filters: EffectiveTxFilters): boolean =>
  filters.fromAddress !== undefined ||
  filters.toAddress !== undefined ||
  filters.minValue !== undefined ||
  filters.maxValue !== undefined ||
  filters.method !== undefined;

export const shouldPinTransfersPage = (
  state: { hasData: boolean; loading: boolean; hasError: boolean },
  rows: number,
  page: number,
): boolean => state.hasData && !state.loading && !state.hasError && rows === 0 && page > 1;
