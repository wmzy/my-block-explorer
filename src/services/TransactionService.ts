import { db, transactions, blocks, sqlCountTotal } from '../database/init';
import { maybePruneBrowseCache } from './browseCache';
import { eq, and, sql, count } from 'drizzle-orm';
import { rpcManager } from './RpcManager';
import { withOneRetry } from '../util/rpcReadRetry';
import { normalizeTransactionType } from '../util/transactionType';
import { secondsToDate } from '../util/dbTime';
import { createLogger } from '../server/logger';
import { isReceiptNotFound } from '../util/errorHandler';
import type { Address, Transaction as ViemTransaction, TransactionReceipt } from 'viem';

export type Transaction = {
  chainId: number;
  hash: string;
  blockNumber?: bigint;
  transactionIndex?: number;
  fromAddress?: Address;
  toAddress?: Address;
  value?: string;
  gasLimit?: bigint;
  gasPrice?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  gasUsed?: bigint;
  effectiveGasPrice?: bigint;
  status?: number;
  type?: number;
  nonce?: bigint;
  inputData?: string;
  logsCount?: number;
  contractAddress?: string;
  cumulativeGasUsed?: bigint;
  timestamp?: Date;
  indexedAt?: Date;
};

type TransactionServiceDeps = {
  db: typeof import('../database/init').db;
  transactions: typeof import('../database/init').transactions;
  blocks: typeof import('../database/init').blocks;
  rpcManager: typeof import('./RpcManager').rpcManager;
};

type ReceiptOutcome =
  | { kind: 'receipt'; receipt: TransactionReceipt }
  | { kind: 'pending' }
  | { kind: 'failed'; error: unknown };

const logger = createLogger('transaction-service');

const createTransactionService = (deps: TransactionServiceDeps) => {
  const { db, transactions, blocks, rpcManager } = deps;

  const readReceiptOutcome = async (
    client: { getTransactionReceipt: (args: { hash: `0x${string}` }) => Promise<TransactionReceipt> },
    hash: `0x${string}`,
  ): Promise<ReceiptOutcome> => {
    const attempt = async (): Promise<ReceiptOutcome> => {
      try {
        return { kind: 'receipt', receipt: await client.getTransactionReceipt({ hash }) };
      } catch (error) {
        if (isReceiptNotFound(error)) return { kind: 'pending' };
        throw error;
      }
    };
    try {
      return await withOneRetry(attempt);
    } catch (error) {
      return { kind: 'failed', error };
    }
  };

  const pick = (tx: Record<string, unknown>, camel: string, snake: string): unknown =>
    tx[camel] ?? tx[snake];

  const num = (tx: Record<string, unknown>, camel: string, snake: string): number | undefined => {
    const value = pick(tx, camel, snake);
    return typeof value === 'number' ? value : undefined;
  };
  const str = (tx: Record<string, unknown>, camel: string, snake: string): string | undefined => {
    const value = pick(tx, camel, snake);
    return typeof value === 'string' ? value : undefined;
  };
  const addr = (tx: Record<string, unknown>, camel: string, snake: string): Address | undefined =>
    str(tx, camel, snake) as Address | undefined;
  const big = (
    tx: Record<string, unknown>,
    camel: string,
    snake: string,
  ): bigint | undefined => {
    const value = pick(tx, camel, snake);
    if (value === null || value === undefined || value === '') return undefined;
    try {
      return BigInt(value as string | number | bigint);
    } catch {
      return undefined;
    }
  };
  const bigToDecimal = (value: unknown): string =>
    typeof value === 'bigint' || typeof value === 'number' ? String(value) : '0';

  const formatTransaction = (dbTx: Record<string, unknown>): Transaction => {
    const row = dbTx;
    return {
      chainId: num(row, 'chainId', 'chain_id') ?? 0,
      hash: str(row, 'hash', 'hash') ?? '',
      blockNumber: big(row, 'blockNumber', 'block_number'),
      transactionIndex: num(row, 'transactionIndex', 'transaction_index'),
      fromAddress: addr(row, 'fromAddress', 'from_address'),
      toAddress: addr(row, 'toAddress', 'to_address'),
      value: str(row, 'value', 'value') ?? bigToDecimal(row.value),
      gasLimit: big(row, 'gasLimit', 'gas_limit'),
      gasPrice: big(row, 'gasPrice', 'gas_price'),
      maxFeePerGas: big(row, 'maxFeePerGas', 'max_fee_per_gas'),
      maxPriorityFeePerGas: big(row, 'maxPriorityFeePerGas', 'max_priority_fee_per_gas'),
      gasUsed: big(row, 'gasUsed', 'gas_used'),
      effectiveGasPrice: big(row, 'effectiveGasPrice', 'effective_gas_price'),
      status: num(row, 'status', 'status'),
      type: num(row, 'type', 'type') ?? 0,
      nonce: big(row, 'nonce', 'nonce'),
      inputData: str(row, 'inputData', 'input_data'),
      logsCount: num(row, 'logsCount', 'logs_count'),
      contractAddress: str(row, 'contractAddress', 'contract_address'),
      cumulativeGasUsed: big(row, 'cumulativeGasUsed', 'cumulative_gas_used'),
      timestamp: secondsToDate(row.timestamp),
      indexedAt: secondsToDate(pick(row, 'indexedAt', 'indexed_at')),
    };
  };

  const getBlockTimestamp = async (
    chainId: number,
    blockNumber: bigint,
  ): Promise<number | null> => {
    try {
      const blockResult = await db
        .select({ timestamp: blocks.timestamp })
        .from(blocks)
        .where(and(eq(blocks.chainId, chainId), eq(blocks.number, blockNumber)))
        .limit(1);

      const ts = blockResult[0]?.timestamp;
      return ts != null ? Number(ts) : null;
    } catch (error) {
      logger.warn({ err: error, blockNumber }, 'Failed to get block timestamp');
      return null;
    }
  };

  const toDbTxStatus = (receipt: TransactionReceipt | null | undefined): 0 | 1 | null =>
    receipt ? (receipt.status === 'success' ? 1 : 0) : null;

  const toStoredRow = (chainId: number, tx: ViemTransaction, receipt: TransactionReceipt | null) => ({
    chainId,
    hash: tx.hash,
    blockNumber: tx.blockNumber != null ? BigInt(tx.blockNumber) : null,
    transactionIndex: tx.transactionIndex ?? null,
    fromAddress: tx.from ?? null,
    toAddress: tx.to ?? null,
    value: tx.value ?? 0n,
    gasLimit: tx.gas != null ? BigInt(tx.gas) : null,
    gasPrice: tx.gasPrice != null ? BigInt(tx.gasPrice) : null,
    maxFeePerGas: tx.maxFeePerGas != null ? BigInt(tx.maxFeePerGas) : null,
    maxPriorityFeePerGas:
      tx.maxPriorityFeePerGas != null ? BigInt(tx.maxPriorityFeePerGas) : null,
    gasUsed: receipt?.gasUsed != null ? BigInt(receipt.gasUsed) : null,
    effectiveGasPrice:
      receipt?.effectiveGasPrice != null ? BigInt(receipt.effectiveGasPrice) : null,
    status: toDbTxStatus(receipt),
    type: normalizeTransactionType(tx.type),
    nonce: tx.nonce != null ? BigInt(tx.nonce) : null,
    inputData: tx.input ?? null,
    logsCount: receipt ? receipt.logs.length : null,
    contractAddress: receipt?.contractAddress ?? null,
    cumulativeGasUsed:
      receipt?.cumulativeGasUsed != null ? BigInt(receipt.cumulativeGasUsed) : null,
  });

  const buildTransactionValues = async (
    chainId: number,
    tx: ViemTransaction,
    receipt: TransactionReceipt | null | undefined,
    indexedAt: Date | null,
  ): Promise<typeof transactions.$inferInsert> => {
    const timestamp =
      receipt?.blockNumber != null
        ? await getBlockTimestamp(chainId, BigInt(receipt.blockNumber))
        : null;

    return {
      ...toStoredRow(chainId, tx, receipt ?? null),
      timestamp,
      indexedAt,
    };
  };

  const indexTransaction = async (
    chainId: number,
    tx: ViemTransaction,
    receipt?: TransactionReceipt | null,
  ): Promise<Transaction> => {
    const transactionData = await buildTransactionValues(chainId, tx, receipt, new Date());

    await db
      .insert(transactions)
      .values(transactionData)
      .onConflictDoUpdate({
        target: [transactions.chainId, transactions.hash],
        set: transactionData,
      });

    maybePruneBrowseCache(chainId);

    const inserted = await db
      .select()
      .from(transactions)
      .where(and(eq(transactions.chainId, chainId), eq(transactions.hash, tx.hash)))
      .limit(1);

    return formatTransaction(inserted[0]);
  };

  const cacheTransaction = async (
    chainId: number,
    tx: ViemTransaction,
    receipt?: TransactionReceipt | null,
  ): Promise<Transaction> => {
    try {
      return await indexTransaction(chainId, tx, receipt);
    } catch (error) {
      logger.warn(
        { err: error, chainId, hash: tx.hash },
        'Failed to cache transaction; serving the fetched transaction',
      );
      return formatTransaction(await buildTransactionValues(chainId, tx, receipt, null));
    }
  };

  const service = {
    getTransactionByHash: async (chainId: number, txHash: string): Promise<Transaction | null> => {
      try {
        const cached = await db
          .select()
          .from(transactions)
          .where(
            and(eq(transactions.chainId, chainId), eq(transactions.hash, txHash as `0x${string}`)),
          )
          .limit(1);

        if (cached.length > 0) {
          return formatTransaction(cached[0]);
        }

        const client = await rpcManager.getClient(chainId);
        const tx = await client.getTransaction({ hash: txHash as `0x${string}` });
        const outcome = await readReceiptOutcome(client, txHash as `0x${string}`);

        if (outcome.kind === 'failed') {
          throw outcome.error instanceof Error
            ? outcome.error
            : new Error('Failed to read transaction receipt', { cause: outcome.error });
        }

        if (outcome.kind === 'pending') {
          return formatTransaction({
            ...toStoredRow(chainId, tx, null),
            timestamp: null,
            indexedAt: null,
          });
        }

        return await cacheTransaction(chainId, tx, outcome.receipt);
      } catch (error) {
        logger.error({ err: error, chainId, txHash }, 'Failed to get transaction');
        if (isReceiptNotFound(error)) {
          return null;
        }
        throw error;
      }
    },

    getLatestTransactions: async (
      chainId: number,
      limit: number = 20,
      offset: number = 0,
    ): Promise<{ transactions: Transaction[]; total: number }> => {
      try {
        const txResults = await db
          .select()
          .from(transactions)
          .where(eq(transactions.chainId, chainId))
          .orderBy(
            sql`${transactions.timestamp} DESC, ${transactions.blockNumber} DESC, ${transactions.transactionIndex} DESC`,
          )
          .limit(limit)
          .offset(offset);

        const countResult = await db
          .select({ value: count() })
          .from(transactions)
          .where(eq(transactions.chainId, chainId));

        return {
          transactions: txResults.map(tx => formatTransaction(tx)),
          total: sqlCountTotal(countResult),
        };
      } catch (error) {
        logger.error({ err: error }, 'Failed to get latest transactions');
        throw error;
      }
    },

  };

  return service;
};

export { createTransactionService };

export const transactionService = createTransactionService({
  db,
  transactions,
  blocks,
  rpcManager,
});
