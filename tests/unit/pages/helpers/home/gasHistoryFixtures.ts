import type {
  GasHistoryResult,
  GasTierInclusionEstimates,
  GasTiers,
} from '@/services/gasHistory';

// A settled ok window: 120 blocks from #21,236,800 with a 10→12.5 gwei ramp.
export const okSnapshot = (
  overrides: {
    tiers?: GasTiers | null;
    inclusion?: GasTierInclusionEstimates | null;
    oldestBlock?: number;
    chainId?: number;
  } = {},
): GasHistoryResult => ({
  status: 'ok',
  chainId: overrides.chainId ?? 1,
  snapshot: {
    chainId: overrides.chainId ?? 1,
    baseFeeGwei: Array.from({ length: 120 }, (_, i) => 10 + (i / 119) * 2.5),
    oldestBlock: overrides.oldestBlock ?? 21_236_800,
    newestBlock: (overrides.oldestBlock ?? 21_236_800) + 119,
    currentBaseFeeGwei: 12.5,
    averageBaseFeeGwei: 11.25,
    tiers:
      overrides.tiers === undefined ? { slow: 0.8, standard: 1.5, fast: 3.2 } : overrides.tiers,
    tierInclusionBlocks:
      overrides.inclusion !== undefined
        ? overrides.inclusion
        : overrides.tiers === null
          ? null
          : { sampleBlocks: 10, slow: 5, standard: 2, fast: 1 },
  },
});
