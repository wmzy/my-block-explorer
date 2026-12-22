import { isRetryableChunkError } from '../util/providerErrors';
import type { NewestFirstChunkWalkOptions } from '../util/scanLadder';
import {
  recordProviderSpanCeiling,
  recordProviderSpanSuccess,
} from './providerCeilings';

// The shared wiring of the window scans' newest-first walk: the learned provider ceiling,
// the call/time budget, and ceiling learning from every chunk outcome.
export const buildScanWalkOptions = (options: {
  chainId: number;
  learnedCeiling: bigint | undefined;
  exceedsBudget: () => boolean;
  onRetry: (error: unknown, chunkSize: number) => void;
}): Pick<
  NewestFirstChunkWalkOptions,
  'exceedsBudget' | 'initialCeiling' | 'isRetryable' | 'onShrink' | 'onChunkSuccess' | 'onRetry'
> => ({
  exceedsBudget: options.exceedsBudget,
  initialCeiling: options.learnedCeiling !== undefined ? Number(options.learnedCeiling) : undefined,
  isRetryable: isRetryableChunkError,
  onShrink: chunkSize => {
    recordProviderSpanCeiling(options.chainId, 'getLogs', BigInt(chunkSize));
  },
  onChunkSuccess: chunkSize => {
    recordProviderSpanSuccess(options.chainId, 'getLogs', BigInt(chunkSize));
  },
  onRetry: options.onRetry,
});
