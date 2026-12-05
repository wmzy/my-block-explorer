// The adaptive eth_getLogs scan ladder, single-sourced for the two
// window-limited on-demand scans (TokenTransferService and
// ApprovalScanService): identical constants, identical behavior — any
// tuning change applies to both scans.
//
// Window: an explicit ?window= override clamps into
// [MIN_WINDOW_BLOCKS, MAX_WINDOW_BLOCKS]; undefined uses the default.
//
// Adaptive chunk sizing: start optimistic (INITIAL_CHUNK_BLOCKS), halve
// on provider range/result cap errors down to the MIN_CHUNK_BLOCKS floor
// (some free providers, e.g. blastapi, cap topic-filtered eth_getLogs
// at a 10-block range; the adaptive halving must be able to reach that
// limit), double on success under the learned provider ceiling, capped
// at MAX_CHUNK_BLOCKS.
//
// Honesty budgets: stop after DEFAULT_MAX_SCAN_CALLS ACTUAL getLogs
// calls issued or DEFAULT_SCAN_TIMEOUT_MS elapsed and report coverage
// 'partial' instead of blocking forever. The grace pads the hard race
// guard (util/withTimeout): the cooperative elapsed check inside the
// scan loop fires first whenever time actually progresses; the race only
// catches a provider call that hangs outright.

export const DEFAULT_WINDOW_BLOCKS = 100_000;
export const MAX_WINDOW_BLOCKS = 50_000_000;
export const MIN_WINDOW_BLOCKS = 1;
export const INITIAL_CHUNK_BLOCKS = 5_000;
export const MIN_CHUNK_BLOCKS = 10;
export const MAX_CHUNK_BLOCKS = 10_000;
export const DEFAULT_MAX_SCAN_CALLS = 40;
export const DEFAULT_SCAN_TIMEOUT_MS = 25_000;
export const SCAN_TIMEOUT_GRACE_MS = 5_000;

/**
 * The window policy both scans share: an explicit `?window=` override
 * truncates to an integer and clamps into [MIN, MAX]; undefined uses the
 * default. Lives here (not in either service) so the clamp and the
 * constants it reads can never drift apart.
 */
export const clampWindowBlocks = (windowBlocks: number | undefined): number =>
  windowBlocks === undefined
    ? DEFAULT_WINDOW_BLOCKS
    : Math.min(Math.max(Math.trunc(windowBlocks), MIN_WINDOW_BLOCKS), MAX_WINDOW_BLOCKS);

// Ceiling memory for the ladder: the highest chunk size this provider is
// known to REJECT (range caps). Growth after a clean chunk stays below
// it, so a capped provider does not oscillate
// fail→halve→succeed→double→fail burning the call budget.
export function createProviderCeilingMemory(options: { initialCeiling?: number } = {}): {
  /** Record that `chunkSize` was rejected; the ceiling drops to just under it. */
  noteRejected: (chunkSize: number) => void;
  /** Halve toward the 10-block floor. */
  halve: (chunkSize: number) => number;
  /** Double after a clean chunk, never past the learned ceiling or the hard cap. */
  grow: (chunkSize: number) => number;
} {
  // A persisted learned ceiling (provider_limits_by_kind.max_span) is the
  // largest span the provider ACCEPTED — growth must never exceed it, or
  // every process start re-burns the call budget re-learning the same cap.
  let ceiling =
    options.initialCeiling !== undefined
      ? Math.max(MIN_CHUNK_BLOCKS, Math.min(options.initialCeiling, MAX_CHUNK_BLOCKS))
      : MAX_CHUNK_BLOCKS;
  return {
    // Rejections only ever lower the ceiling: chunks shrink after a
    // rejection and growth stays below the ceiling, so every newly
    // rejected size is smaller than the last.
    noteRejected: chunkSize => {
      ceiling = chunkSize - 1;
    },
    halve: chunkSize => Math.max(Math.floor(chunkSize / 2), MIN_CHUNK_BLOCKS),
    grow: chunkSize => Math.min(chunkSize * 2, ceiling, MAX_CHUNK_BLOCKS),
  };
}

/**
 * The newest-first chunk walk shared by the two request-scoped scans
 * (TokenTransferService, ApprovalScanService). It owns ONLY the chunk
 * progression the two loops duplicated:
 *   - budget gate between chunks (the caller's own call/time counter),
 *   - adaptive halving on a retryable provider rejection (with the
 *     anti-oscillation ceiling),
 *   - newest-first advance and coverage detection.
 * The caller owns the queries, decoding, dedupe and its call accounting
 * inside `step`; a `false` return stops the walk (e.g. a hard provider
 * error the caller chooses to report rather than throw).
 *
 * `initialCeiling` seeds the ladder from the persisted shared store
 * (services/providerCeilings, kind 'getLogs'); `onShrink` records each new
 * accepted chunk there, so one scan teaches the next process.
 */
export type NewestFirstChunkWalkOptions = {
  latest: bigint;
  oldest: bigint;
  /** True when the caller's budget (calls or elapsed time) is spent. */
  exceedsBudget: () => boolean;
  /** Do one chunk's work. Return false to stop the walk (not covered). */
  step: (fromBlock: bigint, toBlock: bigint) => Promise<boolean | void>;
  /** Whether a step error yields to a smaller chunk. Non-retryable errors propagate. */
  isRetryable: (error: unknown) => boolean;
  initialChunk?: number;
  initialCeiling?: number;
  /** Called with the NEW chunk size after a retryable rejection. */
  onShrink?: (chunkSize: number) => void;
  /** Called with the chunk size after a chunk's step completed cleanly. */
  onChunkSuccess?: (chunkSize: number) => void;
  /** Logging seam for the caller (message + new size). */
  onRetry?: (error: unknown, chunkSize: number) => void;
};

export type NewestFirstChunkWalkResult = { covered: boolean };

export async function walkNewestFirstChunks(
  options: NewestFirstChunkWalkOptions,
): Promise<NewestFirstChunkWalkResult> {
  const ladder = createProviderCeilingMemory({ initialCeiling: options.initialCeiling });
  let upper = options.latest;
  let chunkSize = options.initialChunk ?? INITIAL_CHUNK_BLOCKS;
  let covered = false;

  while (!covered) {
    if (options.exceedsBudget()) break;
    // Clamp the chunk to the remaining window (one-block overlap into the
    // oldest block is the window's own boundary, not a re-scan).
    const lower =
      upper - BigInt(chunkSize) + 1n > options.oldest
        ? upper - BigInt(chunkSize) + 1n
        : options.oldest;
    const fromBlock = lower;
    const toBlock = upper;
    try {
      const outcome = await options.step(fromBlock, toBlock);
      if (outcome === false) break;
      options.onChunkSuccess?.(chunkSize);
    } catch (error) {
      if (!options.isRetryable(error)) throw error;
      ladder.noteRejected(chunkSize);
      chunkSize = ladder.halve(chunkSize);
      options.onShrink?.(chunkSize);
      options.onRetry?.(error, chunkSize);
      continue;
    }
    if (lower <= options.oldest) {
      covered = true;
      break;
    }
    upper = lower - 1n;
    chunkSize = ladder.grow(chunkSize);
  }

  return { covered };
}
