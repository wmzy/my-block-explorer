import { and, eq } from 'drizzle-orm';
import { db } from '../../database/init';
import { isUniqueViolation } from '../../database/duckdb-postgres-adapter';
import { contractCreationInfo, indexingRanges } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { getContractCreationBlock } from '../../util/events';
import { inputToStoredValue, resolveToBlock } from '../../util/blockTagUtils';
import { formatNumber } from '../../util/format';
import { createLogger } from '../../server/logger';
import type { BlockTagInput } from '@/types/events';
import {
  checkRangeOverlaps,
  findIndexingRange,
  getIndexingRanges,
  getNextRangeId,
  rangeKeyCondition,
} from './rangeStore';
import type { IndexingRange, RangeDirection, RangeOverlap } from '@/types/indexingRange';

const logger = createLogger('event-indexing-service');

type CreationBlockLookup =
  | { ok: true; creationBlock: bigint | null }
  | { ok: false; cause: unknown };

const CREATION_LOOKUP_FAILED = 'creation_lookup_failed';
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

    if (rows.length > 0 && rows[0].creationBlockNumber != null) {
      return { ok: true, creationBlock: rows[0].creationBlockNumber };
    }

    const client = await rpcManager.getClient(chainId);
    return { ok: true, creationBlock: await getContractCreationBlock(client, address) };
  } catch (cause) {
    logger.error({ err: cause, chainId, address }, 'Contract creation block lookup failed');
    return { ok: false, cause };
  }
};

// The failure answer when the creation-block lookup failed or `fromBlock` predates it.
const creationGate = async (
  chainId: number,
  address: `0x${string}`,
  fromBlock: bigint,
): Promise<{ success: false; error: string; errorCode?: string } | null> => {
  const lookup = await getContractCreationBlockCached(chainId, address);
  if (!lookup.ok) return creationLookupFailed();
  if (lookup.creationBlock !== null && fromBlock < lookup.creationBlock) {
    return {
      success: false,
      error: `fromBlock cannot be before contract creation block (${lookup.creationBlock})`,
    };
  }
  return null;
};

const furthestRange = (ranges: readonly IndexingRange[]): IndexingRange =>
  ranges.reduce((max, r) => (r.toBlock > max.toBlock ? r : max));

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
  errorCode?: string;
  fromBlock?: number;
  toBlock?: number;
  truncatedToBlock?: number;
}> => {
  const { fromBlock, toBlock, direction = 'forward', priority = 0 } = range;

  const client = await rpcManager.getClient(chainId);

  const resolvedFromBlock = await resolveToBlock(client, inputToStoredValue(fromBlock));
  const resolvedToBlock = await resolveToBlock(client, inputToStoredValue(toBlock));

  if (resolvedFromBlock >= resolvedToBlock) {
    return { success: false, error: 'fromBlock must be less than toBlock' };
  }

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

  const gate = await creationGate(chainId, address, resolvedFromBlock);
  if (gate) return gate;

  const overlaps = await checkRangeOverlaps(chainId, address, resolvedFromBlock, storedToBlock);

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
  errorCode?: string;
}> => {
  const range = await findIndexingRange(chainId, address, rangeId);

  if (!range) {
    return { success: false, error: 'Range not found' };
  }

  if (range.status === 'indexing') {
    return { success: false, error: 'Cannot update range while indexing' };
  }

  const client = await rpcManager.getClient(chainId);

  const resolveBound = (update: BlockTagInput | undefined, current: bigint): Promise<bigint> =>
    resolveToBlock(client, update !== undefined ? inputToStoredValue(update) : Number(current));

  const newFromBlock = await resolveBound(updates.fromBlock, range.fromBlock);
  const newToBlock = await resolveBound(updates.toBlock, range.toBlock);

  if (newFromBlock >= newToBlock) {
    return { success: false, error: 'fromBlock must be less than toBlock' };
  }

  const gate = await creationGate(chainId, address, newFromBlock);
  if (gate) return gate;

  const overlaps = await checkRangeOverlaps(chainId, address, newFromBlock, newToBlock, rangeId);

  await db
    .update(indexingRanges)
    .set({
      ...updates,
      fromBlock: newFromBlock,
      toBlock: newToBlock,
      updatedAt: new Date(),
    })
    .where(rangeKeyCondition(chainId, address, rangeId));

  return {
    success: true,
    overlaps: overlaps.length > 0 ? overlaps : undefined,
  };
};

type QuickCreateResult = {
  success: boolean;
  rangeId?: number;
  fromBlock?: number;
  toBlock?: number;
  error?: string;
  errorCode?: string;
  reason?: 'full-history-unconfirmed';
  spanBlocks?: number;
  head?: number;
  truncatedToBlock?: number;
};

const FULL_HISTORY_GATE_BLOCKS = 1_000_000;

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

  if (!creation.ok) return creationLookupFailed();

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

  const furthest = furthestRange(ranges);
  const continueFromBlock = Number(furthest.toBlock);
  const continueToBlock = continueFromBlock + blockCount;

  return addIndexingRange(chainId, address, {
    fromBlock: continueFromBlock,
    toBlock: continueToBlock,
    direction: options?.direction ?? furthest.direction,
    priority: options?.priority,
  });
};

export const createRangeCatchup = async (
  chainId: number,
  address: `0x${string}`,
  options?: { direction?: RangeDirection; priority?: number },
): Promise<QuickCreateResult> => {
  const ranges = await getIndexingRanges(chainId, address);

  if (ranges.length === 0) {
    return { success: false, error: 'No previous range found. Cannot catch up.' };
  }

  const maxToBlock = furthestRange(ranges).toBlock;

  const client = await rpcManager.getClient(chainId);
  const latestBlock = await client.getBlockNumber();

  return addIndexingRange(chainId, address, {
    fromBlock: Number(maxToBlock),
    toBlock: Number(latestBlock),
    direction: options?.direction ?? 'forward',
    priority: options?.priority,
  });
};
