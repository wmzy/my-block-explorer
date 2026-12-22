import { getProviderSpanCeiling } from './providerCeilings';
import { decodeEventLog, parseAbi, type AbiEvent, type Address, type Hex } from 'viem';
import { rpcManager } from './RpcManager';
import { createLogger } from '../server/logger';
import { transferStandardFromTopics, type TokenStandardId } from '../util/tokenTransferDecode';
import { errorMessage } from '../util/errorHandler';
import {
  DEFAULT_MAX_SCAN_CALLS,
  DEFAULT_SCAN_TIMEOUT_MS,
  SCAN_TIMEOUT_GRACE_MS,
  clampWindowBlocks,
  walkNewestFirstChunks,
} from '../util/scanLadder';
import { createTtlLruCache } from '../util/ttlLruCache';
import { withTimeoutFallback } from '../util/withTimeout';
import { buildScanWalkOptions } from './scanWalk';

const logger = createLogger('token-transfer-service');

type TokenTransferStandard = 'erc20-or-erc721' | 'erc1155-single' | 'erc1155-batch';

type TokenTransfer = {
  txHash: string;
  blockNumber: number;
  logIndex: number;
  token: string;
  standard: TokenTransferStandard;
  logStandard?: TokenStandardId;
  from: string;
  to: string;
  value: string;
  tokenIds?: string[];
  amounts?: string[];
  direction: 'in' | 'out' | 'none';
};

type TransferScanMode = 'participant' | 'token';

type TokenTransfersResult = {
  transfers: TokenTransfer[];
  nextCursor: string | null;
  coverage: 'complete' | 'partial';
  windowBlocks: number;
  scannedAt: string;
  mode: TransferScanMode;
};

export type GetLogsArgs = {
  fromBlock: bigint;
  toBlock: bigint;
  event: AbiEvent;
  args?: { from?: Address; to?: Address };
  address?: Address;
};

export type ScanLog = {
  address: Address;
  topics: [Hex, ...Hex[]];
  data: Hex;
  blockNumber: bigint | null;
  transactionHash: Hex | null;
  logIndex: number | null;
};

export type TransferScanClient = {
  getLogs: (args: GetLogsArgs) => Promise<ScanLog[]>;
  getBlockNumber: () => Promise<bigint>;
};

const TRANSFERS_CACHE_TTL_MS = 60_000;
const TRANSFERS_CACHE_MAX_ENTRIES = 20;

const TRANSFER_EVENT = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])[0] as AbiEvent;
const TRANSFER_SINGLE_EVENT = parseAbi([
  'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)',
])[0] as AbiEvent;
const TRANSFER_BATCH_EVENT = parseAbi([
  'event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)',
])[0] as AbiEvent;

type ScanQueryKey = 'erc20' | 'single' | 'batch';
type ScanQuery = {
  key: ScanQueryKey;
  direction: 'in' | 'out';
  event: AbiEvent;
  args?: GetLogsArgs['args'];
  address?: Address;
};

const scanQueriesFor = (address: Address, mode: TransferScanMode): ScanQuery[] => {
  const lower = address.toLowerCase() as Address;
  if (mode === 'token') {
    return [
      { key: 'erc20', direction: 'out', event: TRANSFER_EVENT, address: lower },
      { key: 'single', direction: 'out', event: TRANSFER_SINGLE_EVENT, address: lower },
      { key: 'batch', direction: 'out', event: TRANSFER_BATCH_EVENT, address: lower },
    ];
  }
  return [
    { key: 'erc20', direction: 'out', event: TRANSFER_EVENT, args: { from: lower } },
    { key: 'erc20', direction: 'in', event: TRANSFER_EVENT, args: { to: lower } },
    { key: 'single', direction: 'out', event: TRANSFER_SINGLE_EVENT, args: { from: lower } },
    { key: 'single', direction: 'in', event: TRANSFER_SINGLE_EVENT, args: { to: lower } },
    { key: 'batch', direction: 'out', event: TRANSFER_BATCH_EVENT, args: { from: lower } },
    { key: 'batch', direction: 'in', event: TRANSFER_BATCH_EVENT, args: { to: lower } },
  ];
};

type DecodedTransferArgs = {
  from?: Address;
  to?: Address;
  value?: bigint;
  id?: bigint;
  ids?: readonly bigint[];
  values?: readonly bigint[];
};

const decodeTransferLog = (
  key: ScanQueryKey,
  log: ScanLog,
  direction: 'in' | 'out' | 'none',
): TokenTransfer | null => {
  if (log.blockNumber === null || log.transactionHash === null || log.logIndex === null) {
    return null;
  }
  const base = {
    txHash: log.transactionHash,
    blockNumber: Number(log.blockNumber),
    logIndex: log.logIndex,
    token: log.address.toLowerCase(),
    direction,
  };
  const logStandard = transferStandardFromTopics(log.topics);
  try {
    if (key === 'erc20') {
      const decoded = decodeEventLog({
        abi: [TRANSFER_EVENT],
        data: log.data,
        topics: log.topics,
        strict: false,
      });
      const { from, to, value } = (decoded.args ?? {}) as DecodedTransferArgs;
      if (!from || !to) return null;
      if (logStandard === 'erc721') {
        const tokenId = BigInt(log.topics[3]).toString();
        return {
          ...base,
          standard: 'erc20-or-erc721',
          logStandard,
          from: from.toLowerCase(),
          to: to.toLowerCase(),
          value: tokenId,
        };
      }
      if (value === undefined) return null;
      return {
        ...base,
        standard: 'erc20-or-erc721',
        logStandard,
        from: from.toLowerCase(),
        to: to.toLowerCase(),
        value: value.toString(),
      };
    }
    if (key === 'single') {
      const decoded = decodeEventLog({
        abi: [TRANSFER_SINGLE_EVENT],
        data: log.data,
        topics: log.topics,
        strict: false,
      });
      const { from, to, id, value } = (decoded.args ?? {}) as DecodedTransferArgs;
      if (!from || !to || id === undefined || value === undefined) return null;
      return {
        ...base,
        standard: 'erc1155-single',
        logStandard,
        from: from.toLowerCase(),
        to: to.toLowerCase(),
        value: value.toString(),
        tokenIds: [id.toString()],
        amounts: [value.toString()],
      };
    }
    const decoded = decodeEventLog({
      abi: [TRANSFER_BATCH_EVENT],
      data: log.data,
      topics: log.topics,
      strict: false,
    });
    const { from, to, ids, values } = (decoded.args ?? {}) as DecodedTransferArgs;
    if (!from || !to || !ids || !values) return null;
    const tokenIds = ids.map(id => id.toString());
    const amounts = values.map(amount => amount.toString());
    return {
      ...base,
      standard: 'erc1155-batch',
      logStandard,
      from: from.toLowerCase(),
      to: to.toLowerCase(),
      value: String(tokenIds.length),
      tokenIds,
      amounts,
    };
  } catch {
    return null;
  }
};

type ScanOutcome = {
  transfers: TokenTransfer[];
  coverage: 'complete' | 'partial';
};

type TransfersCacheEntry = {
  transfers: TokenTransfer[];
  coverage: 'complete' | 'partial';
  scannedAt: string;
};

type TokenTransferServiceDeps = {
  rpcManager: { getClient: (chainId: number) => Promise<TransferScanClient> };
  now?: () => number;
  maxScanCalls?: number;
  scanTimeoutMs?: number;
};

const createTokenTransferService = (deps: TokenTransferServiceDeps) => {
  const { rpcManager } = deps;
  const now = deps.now ?? Date.now;
  const maxScanCalls = deps.maxScanCalls ?? DEFAULT_MAX_SCAN_CALLS;
  const scanTimeoutMs = deps.scanTimeoutMs ?? DEFAULT_SCAN_TIMEOUT_MS;

  const transfersCache = createTtlLruCache<TransfersCacheEntry>({
    ttlMs: TRANSFERS_CACHE_TTL_MS,
    maxEntries: TRANSFERS_CACHE_MAX_ENTRIES,
    now,
  });

  const readTransfersCache = (key: string): TransfersCacheEntry | null =>
    transfersCache.get(key) ?? null;

  const writeTransfersCache = (
    key: string,
    transfers: TokenTransfer[],
    coverage: 'complete' | 'partial',
  ): string => {
    const scannedAt = new Date(now()).toISOString();
    transfersCache.set(key, { transfers, coverage, scannedAt });
    return scannedAt;
  };

  const scanTransfers = async (
    client: TransferScanClient,
    chainId: number,
    address: Address,
    effectiveWindow: number,
    mode: TransferScanMode,
  ): Promise<ScanOutcome> => {
    const latest = await client.getBlockNumber();
    const window = BigInt(effectiveWindow);
    const oldest = latest >= window ? latest - window + 1n : 0n;
    const addressLower = address.toLowerCase() as Address;
    const queries = scanQueriesFor(address, mode);
    const discovered = new Map<string, TokenTransfer>();
    const startedAt = now();
    const learnedCeiling = await getProviderSpanCeiling(chainId, 'getLogs');
    let calls = 0;

    const walk = await walkNewestFirstChunks({
      latest,
      oldest,
      ...buildScanWalkOptions({
        chainId,
        learnedCeiling,
        exceedsBudget: () => calls >= maxScanCalls || now() - startedAt >= scanTimeoutMs,
        onRetry: (error, chunkSize) => {
          logger.warn(
            `Transfer scan chunk for ${address} on chain ${chainId} rejected ` +
            `(${errorMessage(error)}); halving to ${chunkSize} blocks`,
          );
        },
      }),
      step: async (fromBlock, toBlock) => {
        calls += queries.length;
        const results = await Promise.all(
          queries.map(({ event, args, address: emitter }) =>
            emitter !== undefined
              ? client.getLogs({ fromBlock, toBlock, event, address: emitter })
              : client.getLogs({ fromBlock, toBlock, event, args }),
          ),
        );
        queries.forEach(({ key, direction }, i) => {
          for (const log of results[i]) {
            let transfer = decodeTransferLog(key, log, direction);
            if (!transfer) continue;
            if (mode === 'token') {
              const resolved: TokenTransfer['direction'] =
                transfer.from === addressLower
                  ? 'out'
                  : transfer.to === addressLower
                    ? 'in'
                    : 'none';
              transfer = { ...transfer, direction: resolved };
            }
            const dedupeKey = `${transfer.txHash}:${transfer.logIndex}`;
            if (direction === 'in' && discovered.has(dedupeKey)) continue;
            discovered.set(dedupeKey, transfer);
          }
        });
        return true;
      },
    });
    const covered = walk.covered;

    const transfers = [...discovered.values()].sort(
      (a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex,
    );
    logger.info(
      `Token transfer scan for ${address} on chain ${chainId} (${mode} mode): ` +
      `window=${effectiveWindow}, getLogs calls=${calls}, ` +
      `found=${transfers.length}, coverage=${covered ? 'complete' : 'partial'}`,
    );
    return { transfers, coverage: covered ? 'complete' : 'partial' };
  };

  const sliceResult = (
    transfers: TokenTransfer[],
    coverage: 'complete' | 'partial',
    windowBlocks: number,
    cursor: number,
    limit: number,
    scannedAt: string,
    mode: TransferScanMode,
  ): TokenTransfersResult => ({
    transfers: transfers.slice(cursor, cursor + limit),
    nextCursor: cursor + limit < transfers.length ? String(cursor + limit) : null,
    coverage,
    windowBlocks,
    scannedAt,
    mode,
  });

  const service = {
    getTokenTransfers: async (
      chainId: number,
      address: Address,
      cursor = 0,
      limit = 25,
      windowBlocks?: number,
      refresh = false,
      mode: TransferScanMode = 'participant',
    ): Promise<TokenTransfersResult> => {
      const effectiveWindow = clampWindowBlocks(windowBlocks);
      const cacheKey = `${chainId}:${address.toLowerCase()}:${effectiveWindow}:${mode}`;

      const cached = refresh ? null : readTransfersCache(cacheKey);
      if (cached) {
        logger.info(
          `Serving cached transfer scan for ${address} on chain ${chainId} (${mode} mode)`,
        );
        return sliceResult(
          cached.transfers,
          cached.coverage,
          effectiveWindow,
          cursor,
          limit,
          cached.scannedAt,
          mode,
        );
      }

      const client = await rpcManager.getClient(chainId);
      const outcome = await withTimeoutFallback(
        scanTransfers(client, chainId, address, effectiveWindow, mode),
        scanTimeoutMs + SCAN_TIMEOUT_GRACE_MS,
        'Token transfer scan',
        () => {
          logger.warn(
            `Token transfer scan for ${address} on chain ${chainId} (${mode} mode) hung; ` +
            `returning empty partial result`,
          );
          return { transfers: [], coverage: 'partial' as const };
        },
      );

      const scannedAt = writeTransfersCache(cacheKey, outcome.transfers, outcome.coverage);
      return sliceResult(
        outcome.transfers,
        outcome.coverage,
        effectiveWindow,
        cursor,
        limit,
        scannedAt,
        mode,
      );
    },

    clearTransfersCache: (): void => {
      transfersCache.clear();
    },
  };

  return service;
};

export { createTokenTransferService };

export const tokenTransferService = createTokenTransferService({
  rpcManager: rpcManager as unknown as TokenTransferServiceDeps['rpcManager'],
});
