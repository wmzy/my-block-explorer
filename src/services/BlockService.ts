import { eq, and, sql } from 'drizzle-orm';
import { secondsToDate } from '../util/dbTime';

export type Block = {
  chainId: number;
  number: bigint;
  hash: string;
  parentHash?: string;
  timestamp?: Date;
  miner?: string;
  gasLimit?: bigint;
  gasUsed?: bigint;
  baseFeePerGas?: bigint;
  transactionCount?: number;
  sizeBytes?: number;
  difficulty?: string;
  totalDifficulty?: string;
  extraData?: string;
  logsBloom?: string;
  stateRoot?: string;
  transactionsRoot?: string;
  receiptsRoot?: string;
  indexedAt?: Date;
};

type BlockServiceDeps = {
  db: typeof import('../database/init').db;
  blocks: typeof import('../database/init').blocks;
  rpcManager: typeof import('./RpcManager').rpcManager;
  blockCache: TtlLruCache<Block>;
  createRetryableRpcCall: typeof import('../util/errorHandler').createRetryableRpcCall;
  createRetryableDbCall: typeof import('../util/errorHandler').createRetryableDbCall;
  logError: typeof import('../util/errorHandler').logError;
};

const createBlockService = (deps: BlockServiceDeps) => {
  const { db, blocks, rpcManager, blockCache } = deps;
  const {
    createRetryableRpcCall: retryableRpc,
    createRetryableDbCall: retryableDb,
    logError: logErr,
  } = deps;

  const toNumberOrUndefined = (value: unknown): number | undefined => {
    if (value === null || value === undefined || value === '') return undefined;
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const toBigintOrUndefined = (value: unknown): bigint | undefined => {
    if (value === null || value === undefined || value === '') return undefined;
    return typeof value === 'bigint' ? value : BigInt(String(value));
  };

  const formatBlock = (dbBlock: Record<string, unknown>): Block => {
    const get = (camel: string, snake: string) => dbBlock[camel] ?? dbBlock[snake];
    return {
      chainId: Number(get('chainId', 'chain_id')),
      number: toBigintOrUndefined(get('number', 'number')) ?? 0n,
      hash: get('hash', 'hash') as string,
      parentHash: (get('parentHash', 'parent_hash') as string) || undefined,
      timestamp: secondsToDate(get('timestamp', 'timestamp')),
      miner: (get('miner', 'miner') as string) || undefined,
      gasLimit: toBigintOrUndefined(get('gasLimit', 'gas_limit')),
      gasUsed: toBigintOrUndefined(get('gasUsed', 'gas_used')),
      baseFeePerGas: toBigintOrUndefined(get('baseFeePerGas', 'base_fee_per_gas')),
      transactionCount: toNumberOrUndefined(get('transactionCount', 'transaction_count')),
      sizeBytes: toNumberOrUndefined(get('sizeBytes', 'size_bytes')),
      difficulty: toBigintOrUndefined(get('difficulty', 'difficulty'))?.toString(),
      totalDifficulty: toBigintOrUndefined(get('totalDifficulty', 'total_difficulty'))?.toString(),
      extraData: (get('extraData', 'extra_data') as string) || undefined,
      logsBloom: (get('logsBloom', 'logs_bloom') as string) || undefined,
      stateRoot: (get('stateRoot', 'state_root') as string) || undefined,
      transactionsRoot: (get('transactionsRoot', 'transactions_root') as string) || undefined,
      receiptsRoot: (get('receiptsRoot', 'receipts_root') as string) || undefined,
      indexedAt: secondsToDate(get('indexedAt', 'indexed_at')),
    };
  };

  const buildBlockValues = (
    chainId: number,
    chainBlock: Record<string, unknown>,
  ): typeof blocks.$inferInsert => {
    const blockTimestampSeconds =
      chainBlock.timestamp === null || chainBlock.timestamp === undefined
        ? null
        : Number(chainBlock.timestamp);

    const bignumValue = (value: unknown): bigint | null => {
      if (value === null || value === undefined || value === '') return null;
      return typeof value === 'bigint' ? value : BigInt(String(value));
    };
    const hexValue = (value: unknown): `0x${string}` | null =>
      typeof value === 'string' && value !== '' ? (value as `0x${string}`) : null;

    return {
      chainId,
      number: bignumValue(chainBlock.number) ?? 0n,
      hash: chainBlock.hash as `0x${string}`,
      parentHash: hexValue(chainBlock.parentHash),
      timestamp: blockTimestampSeconds,
      miner: hexValue(chainBlock.miner),
      gasLimit: bignumValue(chainBlock.gasLimit),
      gasUsed: bignumValue(chainBlock.gasUsed),
      baseFeePerGas: bignumValue(chainBlock.baseFeePerGas),
      transactionCount: Array.isArray(chainBlock.transactions) ? chainBlock.transactions.length : 0,
      sizeBytes:
        chainBlock.size === null || chainBlock.size === undefined ? null : Number(chainBlock.size),
      difficulty: bignumValue(chainBlock.difficulty),
      totalDifficulty: bignumValue(chainBlock.totalDifficulty),
      extraData: hexValue(chainBlock.extraData),
      logsBloom: hexValue(chainBlock.logsBloom),
      stateRoot: hexValue(chainBlock.stateRoot),
      transactionsRoot: hexValue(chainBlock.transactionsRoot),
      receiptsRoot: hexValue(chainBlock.receiptsRoot),
    };
  };

  const indexBlock = async (
    chainId: number,
    chainBlock: Record<string, unknown>,
  ): Promise<Block> => {
    const values = buildBlockValues(chainId, chainBlock);

    await db
      .insert(blocks)
      .values(values)
      .onConflictDoUpdate({
        target: [blocks.chainId, blocks.number],
        set: values,
      });

    maybePruneBrowseCache(chainId);

    const inserted = await db
      .select()
      .from(blocks)
      .where(
        and(
          eq(blocks.chainId, chainId),
          eq(
            blocks.number,
            typeof chainBlock.number === 'bigint'
              ? chainBlock.number
              : BigInt(Number(chainBlock.number) || 0),
          ),
        ),
      )
      .limit(1);

    const row = inserted[0];
    if (!row) throw new Error('Failed to insert block');
    return formatBlock(row);
  };

  const cacheBlock = async (
    chainId: number,
    chainBlock: Record<string, unknown>,
  ): Promise<Block> => {
    try {
      return await indexBlock(chainId, chainBlock);
    } catch (error) {
      logErr(error, 'BlockService.cacheBlock', {
        chainId,
        blockNumber: String(chainBlock.number ?? ''),
      });
      return formatBlock(buildBlockValues(chainId, chainBlock));
    }
  };

  // Cached row → RPC fetch → cache. A not-found block answers null (absence, not an error).
  const loadBlock = async (
    chainId: number,
    lookup: () => Promise<Record<string, unknown>[]>,
    fetchBlock: (
      client: Awaited<ReturnType<typeof rpcManager.getClient>>,
    ) => Promise<Record<string, unknown>>,
    label: string,
    detail: { chainId: number; blockNumber?: string; blockHash?: string },
  ): Promise<Block | null> => {
    try {
      const cached = await lookup();
      if (cached.length > 0) return formatBlock(cached[0]);
      const client = await rpcManager.getClient(chainId);
      return await cacheBlock(chainId, await fetchBlock(client));
    } catch (error) {
      if (isBlockNotFound(error)) return null;
      logErr(error, label, detail);
      throw new Error(`Failed to fetch block ${detail.blockNumber ?? detail.blockHash ?? ''}`, {
        cause: error,
      });
    }
  };

  const service = {
    getLatestBlock: async (chainId: number): Promise<Block | null> => {
      const cacheKey = `latest-${chainId}`;

      try {
        const cached = blockCache.get(cacheKey);
        if (cached) {
          return cached;
        }

        const dbQuery = retryableDb(async () => {
          return await db
            .select()
            .from(blocks)
            .where(eq(blocks.chainId, chainId))
            .orderBy(sql`${blocks.number} DESC`)
            .limit(1);
        });

        const dbResult = await dbQuery();

        if (dbResult.length > 0) {
          const row = dbResult[0] as Record<string, unknown>;
          const indexedAt = row.indexedAt ?? row.indexed_at;
          const cacheAge = indexedAt
            ? Date.now() - new Date(indexedAt as string | number).getTime()
            : Infinity;
          if (cacheAge < 30000) {
            const block = formatBlock(dbResult[0]);
            blockCache.set(cacheKey, block);
            return block;
          }
        }

        const fetchLatestBlock = retryableRpc(async () => {
          const client = await rpcManager.getClient(chainId);
          return await client.getBlock({ blockTag: 'latest' });
        }, chainId);

        const latestBlock = await fetchLatestBlock();
        const block: Block = await cacheBlock(chainId, latestBlock);

        blockCache.set(cacheKey, block);
        return block;
      } catch (error) {
        logErr(error, 'BlockService.getLatestBlock', { chainId });
        throw new Error('Failed to fetch latest block', { cause: error });
      }
    },

    getBlockByNumber: async (chainId: number, blockNumber: bigint): Promise<Block | null> =>
      loadBlock(
        chainId,
        () =>
          db
            .select()
            .from(blocks)
            .where(and(eq(blocks.chainId, chainId), eq(blocks.number, blockNumber)))
            .limit(1),
        client => client.getBlock({ blockNumber, includeTransactions: false }),
        'BlockService.getBlockByNumber',
        { chainId, blockNumber: blockNumber.toString() },
      ),

    getBlockByHash: async (chainId: number, blockHash: string): Promise<Block | null> =>
      loadBlock(
        chainId,
        () =>
          db
            .select()
            .from(blocks)
            .where(and(eq(blocks.chainId, chainId), eq(blocks.hash, blockHash as `0x${string}`)))
            .limit(1),
        client =>
          client.getBlock({ blockHash: blockHash as `0x${string}`, includeTransactions: false }),
        'BlockService.getBlockByHash',
        { chainId, blockHash },
      ),

  };

  return service;
};

export type BlockService = ReturnType<typeof createBlockService>;
export { createBlockService };

import { db, blocks } from '../database/init';
import { maybePruneBrowseCache } from './browseCache';
import { rpcManager } from './RpcManager';
import { createTtlLruCache, type TtlLruCache } from '../util/ttlLruCache';
import { createRetryableRpcCall, createRetryableDbCall, logError } from '../util/errorHandler';

const isBlockNotFound = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const name = 'name' in error ? String(error.name) : '';
  if (name === 'BlockNotFoundError') return true;
  const message = 'message' in error ? String(error.message) : '';
  return /block at (number|hash) .* could not be found/i.test(message);
};

const blockCache: TtlLruCache<Block> = createTtlLruCache<Block>({
  ttlMs: 15_000,
  maxEntries: 500,
});

export const blockService = createBlockService({
  db,
  blocks,
  rpcManager,
  blockCache,
  createRetryableRpcCall,
  createRetryableDbCall,
  logError,
});
