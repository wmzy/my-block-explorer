import { type Block, type TransactionReceipt, type Address, type Hex } from 'viem';
import { recoverAuthorizationAddress } from 'viem/utils';
import { createRpcClient } from './realTimeData';
import { isReceiptNotFound } from './errorHandler';
import { decodeTokenTransfersFromLogs, type DecodedTokenTransfer } from './tokenTransferDecode';
import { withOneRetry } from './rpcReadRetry';

export type RpcBlock = {
  number: string;
  hash: string;
  parentHash: string;
  timestamp: string;
  miner: string;
  gasUsed: string;
  gasLimit: string;
  baseFeePerGas?: string;
  transactionCount: number;
  sizeBytes?: number;
  difficulty?: string;
  totalDifficulty?: string;
  extraData?: string;
  logsBloom?: string;
  stateRoot?: string;
  transactionsRoot?: string;
  receiptsRoot?: string;
  withdrawals?: RpcWithdrawal[];
  blobGasUsed?: string;
  excessBlobGas?: string;
};

export type RpcWithdrawal = {
  index: string;
  validatorIndex: string;
  address: string;
  amount: string;
};

type BlockProducer = { kind: 'validator'; address: string } | { kind: 'unknown' };

const ZERO_ADDRESS = /^0x0{40}$/i;

export const describeBlockProducer = (miner: string): BlockProducer => {
  const value = miner.trim();
  if (!value || ZERO_ADDRESS.test(value)) return { kind: 'unknown' };
  return { kind: 'validator', address: value };
};

export type RpcLogEntry = {
  address: string;
  topics: string[];
  data: string;
  logIndex?: string;
};

export type RpcTxAuthorization = {
  chainId: string;
  address: string;
  nonce: string;
  authority?: string;
  r?: string;
  s?: string;
  yParity?: number;
};

export type RpcTransaction = {
  hash: string;
  blockNumber: string | null;
  transactionIndex: number | null;
  fromAddress: string;
  toAddress: string;
  value: string;
  gasLimit: string;
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  maxFeePerBlobGas?: string;
  blobVersionedHashes?: readonly string[];
  gasUsed?: string;
  effectiveGasPrice?: string;
  nonce: string;
  status: number;
  type: number;
  timestamp?: string;
  inputData?: string;
  contractAddress?: string;
  logs: RpcLogEntry[];
  tokenTransfers?: DecodedTokenTransfer[];
  authorizationList?: RpcTxAuthorization[];
};

const formatBlock = (block: Block, includeTimestamp = true): RpcBlock => ({
  number: (block.number ?? 0n).toString(),
  hash: block.hash ?? '',
  parentHash: block.parentHash,
  timestamp: includeTimestamp ? new Date(Number(block.timestamp) * 1000).toISOString() : '',
  miner: ((block as Record<string, unknown>).miner as string) ?? '',
  gasUsed: block.gasUsed.toString(),
  gasLimit: block.gasLimit.toString(),
  baseFeePerGas: block.baseFeePerGas?.toString(),
  transactionCount: block.transactions.length,
  sizeBytes: Number(block.size),
  difficulty: block.difficulty?.toString(),
  totalDifficulty: block.totalDifficulty?.toString(),
  extraData: block.extraData,
  logsBloom: block.logsBloom ?? undefined,
  stateRoot: block.stateRoot ?? undefined,
  transactionsRoot: block.transactionsRoot ?? undefined,
  receiptsRoot: block.receiptsRoot ?? undefined,
  withdrawals: block.withdrawals?.map(w => ({
    index: w.index.toString(),
    validatorIndex: w.validatorIndex.toString(),
    address: w.address,
    amount: w.amount.toString(),
  })),
  blobGasUsed: block.blobGasUsed?.toString(),
  excessBlobGas: block.excessBlobGas?.toString(),
});

import { normalizeTransactionType } from './transactionType';

const toDecimalString = (value: unknown): string | undefined => {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value) && value.length > 2) {
    try {
      return BigInt(value).toString();
    } catch {
      return undefined;
    }
  }
  return undefined;
};

const extractAuthorizationList = (
  tx: Record<string, unknown>,
  receipt: TransactionReceipt | null,
): RpcTxAuthorization[] | undefined => {
  const txList = Array.isArray(tx.authorizationList)
    ? (tx.authorizationList as Record<string, unknown>[])
    : [];
  const receiptRaw = receipt as Record<string, unknown> | null;
  const receiptList = Array.isArray(receiptRaw?.authorizationList)
    ? (receiptRaw.authorizationList as Record<string, unknown>[])
    : [];
  if (txList.length === 0 && receiptList.length === 0) return undefined;

  const entries: RpcTxAuthorization[] = [];
  const count = Math.max(txList.length, receiptList.length);
  for (let i = 0; i < count; i++) {
    const txEntry = txList[i];
    const receiptEntry = receiptList[i];
    const source = txEntry ?? receiptEntry;
    if (source === null || typeof source !== 'object') continue;
    const address = typeof source.address === 'string' ? source.address : undefined;
    const chainId = toDecimalString(source.chainId);
    const nonce = toDecimalString(source.nonce);
    if (address === undefined || chainId === undefined || nonce === undefined) continue;
    const authorityRaw = receiptEntry?.authority ?? txEntry?.authority;
    const yParityRaw = source.yParity;
    entries.push({
      chainId,
      address,
      nonce,
      authority: typeof authorityRaw === 'string' ? authorityRaw : undefined,
      r: typeof source.r === 'string' ? source.r : undefined,
      s: typeof source.s === 'string' ? source.s : undefined,
      yParity:
        typeof yParityRaw === 'number'
          ? yParityRaw
          : typeof yParityRaw === 'string' && /^0x[0-9a-fA-F]+$/.test(yParityRaw)
            ? Number(BigInt(yParityRaw))
            : undefined,
    });
  }
  return entries.length > 0 ? entries : undefined;
};

const withRecoveredAuthorities = async (tx: RpcTransaction): Promise<RpcTransaction> => {
  if (!tx.authorizationList) return tx;
  const entries = await Promise.all(
    tx.authorizationList.map(async authorization => {
      if (
        authorization.authority ||
        authorization.r === undefined ||
        authorization.s === undefined ||
        authorization.yParity === undefined
      ) {
        return authorization;
      }
      try {
        const authority = await recoverAuthorizationAddress({
          authorization: {
            chainId: Number(authorization.chainId),
            nonce: Number(authorization.nonce),
            address: authorization.address as Address,
            r: authorization.r as Hex,
            s: authorization.s as Hex,
            yParity: authorization.yParity,
          },
        });
        return { ...authorization, authority };
      } catch {
        return authorization;
      }
    }),
  );
  return { ...tx, authorizationList: entries };
};

const readReceipt = async (
  client: { getTransactionReceipt: (args: { hash: `0x${string}` }) => Promise<TransactionReceipt> },
  hash: `0x${string}`,
): Promise<TransactionReceipt | null> => {
  try {
    return await client.getTransactionReceipt({ hash });
  } catch (error) {
    if (isReceiptNotFound(error)) return null;
    try {
      return await client.getTransactionReceipt({ hash });
    } catch {
      return null;
    }
  }
};

const formatTransaction = (
  tx: Record<string, unknown>,
  receipt: TransactionReceipt | null,
  blockTimestamp?: bigint,
): RpcTransaction => {
  const tokenTransfers = decodeTokenTransfersFromLogs(receipt?.logs ?? []);
  return {
    hash: tx.hash as string,
    blockNumber: (tx.blockNumber as bigint | null)?.toString() ?? null,
    transactionIndex: tx.transactionIndex == null ? null : Number(tx.transactionIndex),
    fromAddress: (tx.from as string) ?? '',
    toAddress: (tx.to as string) ?? '',
    value: (tx.value as bigint)?.toString() ?? '0',
    gasLimit: (tx.gas as bigint)?.toString() ?? '0',
    gasPrice: (tx.gasPrice as bigint | undefined)?.toString(),
    maxFeePerGas: (tx.maxFeePerGas as bigint | undefined)?.toString(),
    maxPriorityFeePerGas: (tx.maxPriorityFeePerGas as bigint | undefined)?.toString(),
    maxFeePerBlobGas: (tx.maxFeePerBlobGas as bigint | undefined)?.toString(),
    blobVersionedHashes: (tx.blobVersionedHashes as readonly string[] | undefined) ?? undefined,
    gasUsed: receipt?.gasUsed?.toString(),
    effectiveGasPrice: receipt?.effectiveGasPrice?.toString(),
    nonce: (tx.nonce as number)?.toString() ?? '0',
    status: receipt?.status === 'success' ? 1 : receipt ? 0 : -1,
    type: normalizeTransactionType(tx.type),
    timestamp: blockTimestamp ? new Date(Number(blockTimestamp) * 1000).toISOString() : undefined,
    inputData: tx.input as string,
    contractAddress: receipt?.contractAddress ?? undefined,
    logs:
      receipt?.logs.map(log => ({
        address: log.address,
        topics: [...log.topics],
        data: log.data,
        logIndex: log.logIndex?.toString(),
      })) ?? [],
    tokenTransfers: tokenTransfers.length > 0 ? tokenTransfers : undefined,
    authorizationList: extractAuthorizationList(tx, receipt),
  };
};

export const getLatestBlocks = async (
  chainId: number,
  count: number,
  beforeBlock?: bigint,
): Promise<{ blocks: RpcBlock[]; latestBlockNumber: bigint }> => {
  const client = await createRpcClient(chainId);
  const latestBlockNumber =
    beforeBlock === undefined
      ? await client.getBlockNumber()
      : beforeBlock > 1n
        ? beforeBlock - 1n
        : 0n;

  const startBlock = latestBlockNumber;
  const endBlock = startBlock - BigInt(count - 1) > 0n ? startBlock - BigInt(count - 1) : 0n;

  const blockNumbers: bigint[] = [];
  for (let n = startBlock; n >= endBlock; n--) {
    blockNumbers.push(n);
  }

  const blocks = await Promise.all(
    blockNumbers.map(async n => {
      try {
        return formatBlock(await withOneRetry(() => client.getBlock({ blockNumber: n })));
      } catch (error) {
        throw new Error(`Failed to read block ${n} from RPC`, { cause: error });
      }
    }),
  );

  return {
    blocks,
    latestBlockNumber,
  };
};

export const getBlockByNumber = async (chainId: number, blockNumber: bigint): Promise<RpcBlock> => {
  const client = await createRpcClient(chainId);
  const block = await client.getBlock({ blockNumber });
  return formatBlock(block);
};

export const getBlockTransactions = async (
  chainId: number,
  blockNumber: bigint,
): Promise<RpcTransaction[]> => {
  const client = await createRpcClient(chainId);
  const block = await client.getBlock({
    blockNumber,
    includeTransactions: true,
  });

  if (!block.transactions.length) return [];

  const txObjects = block.transactions.filter(tx => typeof tx !== 'string') as {
    hash: `0x${string}`;
  }[];

  const receipts = await Promise.all(
    txObjects.map(tx => readReceipt(client, tx.hash)),
  );

  return Promise.all(
    txObjects.map(async (tx, i) =>
      withRecoveredAuthorities(
        formatTransaction(tx as unknown as Record<string, unknown>, receipts[i], block.timestamp),
      ),
    ),
  );
};

const TX_CURSOR_SCALE = 1_000_000n;

const MAX_SCAN_BLOCKS = 100;

export const txCursorFromBlock = (blockNumber: bigint | number): bigint =>
  (BigInt(blockNumber) + 1n) * TX_CURSOR_SCALE;

export const getLatestTransactions = async (
  chainId: number,
  count: number,
  cursor?: bigint,
): Promise<{
  transactions: RpcTransaction[];
  latestBlockNumber: bigint;
  hasMore: boolean;
  nextCursor: bigint | undefined;
}> => {
  const client = await createRpcClient(chainId);
  const latestBlockNumber = await client.getBlockNumber();

  let cursorBlock: bigint | undefined;
  let cursorIndex = 0;
  if (cursor !== undefined && cursor >= 0n) {
    cursorBlock = cursor / TX_CURSOR_SCALE;
    cursorIndex = Number(cursor % TX_CURSOR_SCALE);
    if (cursorBlock > latestBlockNumber) {
      cursorBlock = undefined;
      cursorIndex = 0;
    }
  }

  const transactions: RpcTransaction[] = [];
  const startBlock = cursorBlock ?? latestBlockNumber;
  let stopBlock = startBlock;
  let scannedBlocks = 0;
  let reachedGenesis = false;

  for (let n = startBlock; n >= 0n; n--) {
    stopBlock = n;
    const blockTxs = await withOneRetry(() => getBlockTransactions(chainId, n)).catch(error => {
      throw new Error(`Failed to read block ${n} from RPC`, { cause: error });
    });
    blockTxs.sort((a, b) => (b.transactionIndex ?? 0) - (a.transactionIndex ?? 0));
    for (const tx of blockTxs) {
      if (n === cursorBlock && (tx.transactionIndex ?? 0) >= cursorIndex) continue;
      transactions.push(tx);
      if (transactions.length >= count) break;
    }
    scannedBlocks += 1;

    if (n === 0n) {
      reachedGenesis = true;
      break;
    }
    if (transactions.length >= count) break;
    if (scannedBlocks >= MAX_SCAN_BLOCKS) break;
  }

  const hasMore = !reachedGenesis;

  let nextCursor: bigint | undefined;
  if (hasMore) {
    const oldest = transactions.length >= count ? transactions[count - 1] : undefined;
    const oldestPosition =
      oldest?.blockNumber != null && oldest.transactionIndex != null
        ? BigInt(oldest.blockNumber) * TX_CURSOR_SCALE + BigInt(oldest.transactionIndex)
        : undefined;
    nextCursor = oldestPosition ?? stopBlock * TX_CURSOR_SCALE;
  }

  return { transactions, latestBlockNumber, hasMore, nextCursor };
};

export const getTransactionByHash = async (
  chainId: number,
  txHash: string,
): Promise<RpcTransaction> => {
  const client = await createRpcClient(chainId);
  const [tx, receipt] = await Promise.all([
    client.getTransaction({ hash: txHash as `0x${string}` }),
    readReceipt(client, txHash as `0x${string}`),
  ]);

  let blockTimestamp: bigint | undefined;
  if (tx.blockNumber != null) {
    const block = await client.getBlock({ blockNumber: tx.blockNumber }).catch(() => null);
    blockTimestamp = block?.timestamp;
  }

  return withRecoveredAuthorities(formatTransaction(tx, receipt, blockTimestamp));
};
