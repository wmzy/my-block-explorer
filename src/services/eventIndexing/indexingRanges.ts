import { and, eq } from 'drizzle-orm';
import { db } from '../../database/init';
// Shared unique-violation predicate: the adapter owns the pg-code mapping,
// so the 23505 classification lives with it (duckdb-postgres-adapter.ts).
import { isUniqueViolation } from '../../database/duckdb-postgres-adapter';
import { contractCreationInfo, indexingRanges } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { getContractCreationBlock } from '../../util/events';
import { inputToStoredValue, resolveToBlock } from '../../util/blockTagUtils';
import { formatNumber } from '../../util/format';
// Relative path on purpose: vite.config.ts bundles the api-app backend graph
// with esbuild, which does not resolve the '@/' alias for runtime imports.
import { createLogger } from '../../server/logger';
import type { BlockTagInput } from '@/types/events';
import { checkRangeOverlaps, getIndexingRanges, getNextRangeId } from './rangeStore';
import type { RangeDirection, RangeOverlap } from './types';

const logger = createLogger('event-indexing-service');

// Creation-block lookup: known (a bigint), concluded-unknown (null), or
// FAILED (the cache read or the chain probe threw). Unknown and failed are
// different answers: a failed lookup must never be reported as "unknown"
// (which tells the user to type a start block for a contract that may be
// perfectly resolvable) nor silently replaced by a genesis default
// (invariant 9 — a failed read is not data).
type CreationBlockLookup =
  | { ok: true; creationBlock: bigint | null }
  | { ok: false; cause: unknown };

// Code + message for a failed creation-block lookup: a retryable backend
// failure, not user error. Shared by every range writer that needs the
// bound (add, update, quick-create all/first).
export const CREATION_LOOKUP_FAILED = 'creation_lookup_failed';
const CREATION_LOOKUP_FAILED_MESSAGE =
  'Contract creation block lookup failed — retry shortly, or add a range with an explicit start block';

const creationLookupFailed = (): {
  success: false;
  error: string;
  errorCode: typeof CREATION_LOOKUP_FAILED;
} => ({
  success: false,
  error: CREATION_LOOKUP_FAILED_MESSAGE,
  errorCode: CREATION_LOOKUP_FAILED,
});

const getContractCreationBlockCached = async (
  chainId: number,
  address: `0x${string}`,
): Promise<CreationBlockLookup> => {
  try {
    const rows = await db
      .select()
      .from(contractCreationInfo)
      .where(
        and(eq(contractCreationInfo.chainId, chainId), eq(contractCreationInfo.address, address)),
      )
      .limit(1);

    // != null rather than truthiness: a genesis-created contract (0n) is known.
    if (rows.length > 0 && rows[0].creationBlockNumber != null) {
      return { ok: true, creationBlock: rows[0].creationBlockNumber };
    }

    const client = await rpcManager.getClient(chainId);
    // The probe answers null when it concluded there is no boundary to
    // report (no bytecode, unsupported window); that stays "unknown".
    return { ok: true, creationBlock: await getContractCreationBlock(client, address) };
  } catch (cause) {
    logger.error({ err: cause, chainId, address }, 'Contract creation block lookup failed');
    return { ok: false, cause };
  }
};

export const addIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  range: {
    fromBlock: BlockTagInput;
    toBlock: BlockTagInput;
    direction?: RangeDirection;
    priority?: number;
  },
): Promise<{
  success: boolean;
  rangeId?: number;
  overlaps?: RangeOverlap[];
  error?: string;
  /** Set by a retryable backend failure (e.g. a failed creation-block lookup); routes map it to 503. */
  errorCode?: string;
  // Resolved concrete bounds of the stored row (success only), so quick
  // creators can report what was actually created.
  fromBlock?: number;
  toBlock?: number;
  // Set when a numeric toBlock overshot the chain head and was clamped.
  truncatedToBlock?: number;
}> => {
  const { fromBlock, toBlock, direction = 'forward', priority = 0 } = range;

  const client = await rpcManager.getClient(chainId);

  // Resolve block tags to concrete numbers once, at the boundary: rows stored
  // from now on only ever contain concrete >= 0 block numbers, so overlap
  // checks and progress math never see sentinel values.
  const resolvedFromBlock = await resolveToBlock(client, inputToStoredValue(fromBlock));
  const resolvedToBlock = await resolveToBlock(client, inputToStoredValue(toBlock));

  if (resolvedFromBlock >= resolvedToBlock) {
    return { success: false, error: 'fromBlock must be less than toBlock' };
  }

  // A numeric toBlock may overshoot the chain head (typo, a stale head in
  // the caller's UI): clamp the stored bound to the head instead of
  // walking (and polling for) blocks that cannot exist, and say so in the
  // response. Tag inputs are exempt — resolveToBlock resolves them against
  // live chain state, which is at or below the head by construction.
  let storedToBlock = resolvedToBlock;
  let truncatedToBlock: number | undefined;
  if (typeof toBlock === 'number') {
    const head = await client.getBlockNumber();
    if (resolvedToBlock > head) {
      if (resolvedFromBlock >= head) {
        return {
          success: false,
          error: `fromBlock must be below the chain head (${head})`,
        };
      }
      storedToBlock = head;
      truncatedToBlock = Number(head);
    }
  }

  const creationLookup = await getContractCreationBlockCached(chainId, address);

  // A failed lookup is reported as itself (retryable), never as an unknown
  // bound: creating the row without the clamp would answer success for a
  // validation that never ran.
  if (!creationLookup.ok) return creationLookupFailed();

  // Unknown creation block: skip the clamp rather than invent a boundary.
  if (
    creationLookup.creationBlock !== null &&
    resolvedFromBlock < creationLookup.creationBlock
  ) {
    return {
      success: false,
      error: `fromBlock cannot be before contract creation block (${creationLookup.creationBlock})`,
    };
  }

  const overlaps = await checkRangeOverlaps(chainId, address, resolvedFromBlock, storedToBlock);

  // getNextRangeId is read-then-insert (max(range_id) + 1): two concurrent
  // adds for the same (chain, address) mint the same id and the loser dies
  // on the range PK ([23505]) — previously surfaced as a raw 500. On a
  // duplicate-class failure recompute once (the winner's row is visible by
  // then) and retry the insert once; a second duplicate-class failure is a
  // real constraint problem and propagates honestly.
  const insertRangeRow = (id: number) =>
    db.insert(indexingRanges).values({
      chainId,
      address,
      rangeId: id,
      fromBlock: resolvedFromBlock,
      toBlock: storedToBlock,
      direction,
      currentBlock: null,
      status: 'pending',
      totalEventsIndexed: 0,
      errorMessage: null,
      priority,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

  let rangeId: number;
  try {
    rangeId = await getNextRangeId(chainId, address);
    await insertRangeRow(rangeId);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    rangeId = await getNextRangeId(chainId, address);
    await insertRangeRow(rangeId);
  }

  return {
    success: true,
    rangeId,
    overlaps: overlaps.length > 0 ? overlaps : undefined,
    fromBlock: Number(resolvedFromBlock),
    toBlock: Number(storedToBlock),
    truncatedToBlock,
  };
};

export const updateIndexingRange = async (
  chainId: number,
  address: `0x${string}`,
  rangeId: number,
  updates: {
    fromBlock?: BlockTagInput;
    toBlock?: BlockTagInput;
    direction?: RangeDirection;
    priority?: number;
  },
): Promise<{
  success: boolean;
  overlaps?: RangeOverlap[];
  error?: string;
  /** Set by a retryable backend failure (e.g. a failed creation-block lookup); routes map it to 503. */
  errorCode?: string;
}> => {
  const existing = await db
    .select()
    .from(indexingRanges)
    .where(
      and(
        eq(indexingRanges.chainId, chainId),
        eq(indexingRanges.address, address),
        eq(indexingRanges.rangeId, rangeId),
      ),
    )
    .limit(1);

  if (existing.length === 0) {
    return { success: false, error: 'Range not found' };
  }

  const range = existing[0];

  if (range.status === 'indexing') {
    return { success: false, error: 'Cannot update range while indexing' };
  }

  const client = await rpcManager.getClient(chainId);

  // An updated bound may be a block tag; an untouched bound may be a legacy
  // sentinel left by an older row. Resolve both so the stored row always
  // comes out with concrete numbers.
  const resolveBound = (update: BlockTagInput | undefined, current: bigint): Promise<bigint> =>
    resolveToBlock(client, update !== undefined ? inputToStoredValue(update) : Number(current));

  const newFromBlock = await resolveBound(updates.fromBlock, range.fromBlock);
  const newToBlock = await resolveBound(updates.toBlock, range.toBlock);

  if (newFromBlock >= newToBlock) {
    return { success: false, error: 'fromBlock must be less than toBlock' };
  }

  const creationLookup = await getContractCreationBlockCached(chainId, address);

  // Failed lookup: report it as retryable instead of skipping the clamp.
  if (!creationLookup.ok) return creationLookupFailed();

  // Unknown creation block: skip the clamp rather than invent a boundary.
  if (
    creationLookup.creationBlock !== null &&
    newFromBlock < creationLookup.creationBlock
  ) {
    return {
      success: false,
      error: `fromBlock cannot be before contract creation block (${creationLookup.creationBlock})`,
    };
  }

  const overlaps = await checkRangeOverlaps(chainId, address, newFromBlock, newToBlock, rangeId);

  await db
    .update(indexingRanges)
    .set({
      ...updates,
      fromBlock: newFromBlock,
      toBlock: newToBlock,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(indexingRanges.chainId, chainId),
        eq(indexingRanges.address, address),
        eq(indexingRanges.rangeId, rangeId),
      ),
    );

  return {
    success: true,
    overlaps: overlaps.length > 0 ? overlaps : undefined,
  };
};

export type QuickCreateResult = {
  success: boolean;
  rangeId?: number;
  fromBlock?: number;
  toBlock?: number;
  error?: string;
  /** Set by a retryable backend failure (e.g. a failed creation-block lookup); routes map it to 503. */
  errorCode?: string;
  // Full-history gate (createRangeAll): the create was refused because the
  // span exceeds FULL_HISTORY_GATE_BLOCKS without an explicit confirmation.
  reason?: 'full-history-unconfirmed';
  spanBlocks?: number;
  head?: number;
  // Set by addIndexingRange when the stored toBlock was clamped to the head.
  truncatedToBlock?: number;
};

// Spans beyond this many blocks (creation → head) are treated as "full
// history": indexing them is a hours-to-days commitment that quick mode
// must not start silently.
export const FULL_HISTORY_GATE_BLOCKS = 1_000_000;

export const createRangeAll = async (
  chainId: number,
  address: `0x${string}`,
  options?: {
    direction?: RangeDirection;
    priority?: number;
    confirmFullHistory?: boolean;
  },
): Promise<QuickCreateResult> => {
  const creation = await getContractCreationBlockCached(chainId, address);

  // A failed lookup must not silently become "start at genesis": that
  // answer claims full history was verified when the probe never ran.
  if (!creation.ok) return creationLookupFailed();

  // Known creation: start exactly there. Unknown: index from genesis
  // rather than refusing or guessing a boundary.
  const fromBlock = creation.creationBlock !== null ? Number(creation.creationBlock) : 0;

  const client = await rpcManager.getClient(chainId);
  const head = await client.getBlockNumber();
  const spanBlocks = Number(head) - fromBlock;

  if (spanBlocks > FULL_HISTORY_GATE_BLOCKS && options?.confirmFullHistory !== true) {
    return {
      success: false,
      error: `Indexing the full history spans about ${formatNumber(spanBlocks)} blocks — confirm with confirmFullHistory: true`,
      reason: 'full-history-unconfirmed',
      spanBlocks,
      fromBlock,
      head: Number(head),
    };
  }

  return addIndexingRange(chainId, address, {
    fromBlock,
    toBlock: 'latest',
    direction: options?.direction,
    priority: options?.priority,
  });
};

export const createRangeRecent = async (
  chainId: number,
  address: `0x${string}`,
  blockCount: number,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const client = await rpcManager.getClient(chainId);
  const latestBlock = await client.getBlockNumber();

  const fromBlock = latestBlock >= BigInt(blockCount) ? latestBlock - BigInt(blockCount) : 0n;

  return addIndexingRange(chainId, address, {
    fromBlock: Number(fromBlock),
    toBlock: Number(latestBlock),
    direction: options?.direction ?? 'forward',
    priority: options?.priority,
  });
};

export const createRangeFirst = async (
  chainId: number,
  address: `0x${string}`,
  blockCount: number,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const creation = await getContractCreationBlockCached(chainId, address);

  // A failed lookup is reported as itself (retryable); only a probe that
  // CONCLUDED "unknown" may tell the user to type a start block.
  if (!creation.ok) return creationLookupFailed();
  if (creation.creationBlock === null) {
    return {
      success: false,
      error: 'Contract creation block unknown — enter a start block manually',
    };
  }

  return addIndexingRange(chainId, address, {
    fromBlock: Number(creation.creationBlock),
    toBlock: Number(creation.creationBlock) + blockCount,
    direction: options?.direction ?? 'forward',
    priority: options?.priority,
  });
};

export const createRangeContinue = async (
  chainId: number,
  address: `0x${string}`,
  blockCount: number,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const ranges = await getIndexingRanges(chainId, address);

  if (ranges.length === 0) {
    return { success: false, error: 'No previous range found. Cannot continue.' };
  }

  // Continue from the FURTHEST block any existing range reached, not from
  // the first listed range: the list is priority/createdAt-desc, so
  // ranges[0] is just the newest row and may end far below an older,
  // longer range — continuing there would silently skip the gap between
  // them. Inclusive start, same semantics catchup uses.
  const furthest = ranges.reduce((max, r) => (r.toBlock > max.toBlock ? r : max), ranges[0]);
  const continueFromBlock = Number(furthest.toBlock);
  const continueToBlock = continueFromBlock + blockCount;

  return addIndexingRange(chainId, address, {
    fromBlock: continueFromBlock,
    toBlock: continueToBlock,
    direction: options?.direction ?? furthest.direction,
    priority: options?.priority,
  });
};

// Catch up: from the furthest block any existing range reached (inclusive
// start, like Continue) up to the current chain tip, resolved to a number.
export const createRangeCatchup = async (
  chainId: number,
  address: `0x${string}`,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const ranges = await getIndexingRanges(chainId, address);

  if (ranges.length === 0) {
    return { success: false, error: 'No previous range found. Cannot catch up.' };
  }

  const maxToBlock = ranges.reduce(
    (max, r) => (r.toBlock > max ? r.toBlock : max),
    ranges[0].toBlock,
  );

  const client = await rpcManager.getClient(chainId);
  const latestBlock = await client.getBlockNumber();

  return addIndexingRange(chainId, address, {
    fromBlock: Number(maxToBlock),
    toBlock: Number(latestBlock),
    direction: options?.direction ?? 'forward',
    priority: options?.priority,
  });
};
