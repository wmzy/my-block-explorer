import { getEventSelector, parseAbi, type AbiEvent, type Address, type Hex } from 'viem';
import { rpcManager } from './RpcManager';
import { getProviderSpanCeiling } from './providerCeilings';
import type { ScanLog } from './TokenTransferService';
import { isRetryableChunkError } from '../util/providerErrors';
import { buildScanWalkOptions } from './scanWalk';
import { createLogger } from '../server/logger';
import {
  DEFAULT_MAX_SCAN_CALLS,
  DEFAULT_SCAN_TIMEOUT_MS,
  SCAN_TIMEOUT_GRACE_MS,
  clampWindowBlocks,
  walkNewestFirstChunks,
} from '../util/scanLadder';
import { createTtlLruCache } from '../util/ttlLruCache';
import { chunk } from '../util/chunk';
import { isAddressShape } from '../util/address';
import { errorMessage } from '../util/errorHandler';
import { MULTICALL3_ADDRESS, readMulticallResult } from '../util/multicall';
import { withTimeoutFallback } from '../util/withTimeout';

export type { ScanLog } from './TokenTransferService';

const logger = createLogger('approval-scan-service');

type ApprovalKind = 'erc20' | 'erc721' | 'erc1155';

export type DiscoveredApproval = {
  kind: ApprovalKind;
  token: string;
  spender: string;
  tokenId?: string;
  allowance: string;
  isMax: boolean;
};

export type ApprovalHistoryEvent = {
  kind: ApprovalKind;
  approvalEvent: 'Approval' | 'ApprovalForAll';
  token: string;
  owner: string;
  spender: string;
  blockNumber: number;
  txHash: string;
  value: string | null;
};

export type ApprovalScanCoverage = 'complete' | 'partial' | 'scan-failed';

export type ApprovalsResult = {
  approvals: DiscoveredApproval[];
  history: ApprovalHistoryEvent[];
  historyTruncated: boolean;
  scannedAt: string;
  windowBlocks: number;
  coverage: ApprovalScanCoverage;
  pairCount: number;
  truncated: boolean;
  reason?: 'allowance-read-failed';
};

export type ApprovalLogsArgs = {
  fromBlock: bigint;
  toBlock: bigint;
  event: AbiEvent;
  args?: { owner?: Address };
};

export type MulticallContractCall = {
  address: Address;
  abi: unknown;
  functionName: string;
  args: readonly unknown[];
};

export type ApprovalScanClient = {
  getLogs: (args: ApprovalLogsArgs) => Promise<ScanLog[]>;
  getBlockNumber: () => Promise<bigint>;
  multicall: (args: {
    contracts: readonly MulticallContractCall[];
    allowFailure: boolean;
    multicallAddress: Address;
  }) => Promise<unknown[]>;
};

const APPROVALS_CACHE_TTL_MS = 60_000;
const APPROVALS_CACHE_MAX_ENTRIES = 20;
export const MAX_APPROVAL_PAIRS = 100;
export const MAX_APPROVAL_HISTORY_EVENTS = 200;
const MULTICALL_BATCH_SIZE = 50;

const MAX_ALLOWANCE_THRESHOLD = 2n ** 128n;

const APPROVAL_EVENT = parseAbi([
  'event Approval(address indexed owner, address indexed spender, uint256 value)',
])[0] as AbiEvent;
const APPROVAL_FOR_ALL_EVENT = parseAbi([
  'event ApprovalForAll(address indexed owner, address indexed operator, bool approved)',
])[0] as AbiEvent;

const APPROVAL_TOPIC0: Hex = getEventSelector('Approval(address,address,uint256)');
const APPROVAL_FOR_ALL_TOPIC0: Hex = getEventSelector('ApprovalForAll(address,address,bool)');

const TOPIC_PATTERN = /^0x[0-9a-fA-F]{64}$/;

const addressFromTopic = (topic: Hex): Address | null => {
  const address = `0x${topic.slice(-40)}`.toLowerCase();
  return /^0x[0-9a-f]{40}$/.test(address) ? (address as Address) : null;
};

type ClassifiedApprovalLog = {
  kind: ApprovalKind;
  owner: Address;
  spender: Address;
  tokenId?: string;
};

export const classifyApprovalTopics = (topics: readonly Hex[]): ClassifiedApprovalLog | null => {
  const [topic0, ownerTopic, spenderTopic, tokenIdTopic] = topics;
  if (topic0 === undefined || !TOPIC_PATTERN.test(topic0)) return null;
  if (ownerTopic === undefined || spenderTopic === undefined) return null;
  if (!TOPIC_PATTERN.test(ownerTopic) || !TOPIC_PATTERN.test(spenderTopic)) return null;
  const owner = addressFromTopic(ownerTopic);
  const spender = addressFromTopic(spenderTopic);
  if (owner === null || spender === null) return null;

  if (topic0 === APPROVAL_TOPIC0) {
    if (tokenIdTopic === undefined) {
      return { kind: 'erc20', owner, spender };
    }
    if (topics.length !== 4 || !TOPIC_PATTERN.test(tokenIdTopic)) return null;
    try {
      return { kind: 'erc721', owner, spender, tokenId: BigInt(tokenIdTopic).toString() };
    } catch {
      return null;
    }
  }
  if (topic0 === APPROVAL_FOR_ALL_TOPIC0) {
    if (topics.length !== 3) return null;
    return { kind: 'erc1155', owner, spender };
  }
  return null;
};

const ALLOWANCE_ABI = parseAbi([
  'function allowance(address owner, address spender) view returns (uint256)',
]);
const ERC721_GET_APPROVED_ABI = parseAbi([
  'function getApproved(uint256 tokenId) view returns (address)',
]);
const ERC1155_IS_APPROVED_FOR_ALL_ABI = parseAbi([
  'function isApprovedForAll(address owner, address operator) view returns (bool)',
]);

type DiscoveredPair = {
  kind: ApprovalKind;
  token: string;
  spender: string;
  tokenId?: string;
  lastBlock: number;
};

const pairMapKey = (pair: DiscoveredPair): string =>
  `${pair.kind}:${pair.token}:${pair.spender}:${pair.tokenId ?? ''}`;

const pairSortKey = (pair: DiscoveredPair): string =>
  `${pair.token}:${pair.spender}:${pair.tokenId ?? ''}`;

const pairFromLog = (log: ScanLog, classified: ClassifiedApprovalLog): DiscoveredPair => ({
  kind: classified.kind,
  token: log.address.toLowerCase(),
  spender: classified.spender,
  ...(classified.tokenId !== undefined ? { tokenId: classified.tokenId } : {}),
  lastBlock: Number(log.blockNumber ?? 0),
});

const DATA_WORD_PATTERN = /^0x[0-9a-fA-F]{64}$/;

const historyEventFromLog = (
  log: ScanLog,
  classified: ClassifiedApprovalLog,
): ApprovalHistoryEvent | null => {
  if (log.blockNumber === null || log.transactionHash === null) return null;
  if (classified.kind === 'erc1155') {
    if (!DATA_WORD_PATTERN.test(log.data)) return null;
    if (BigInt(log.data) === 0n) return null;
  }
  let value: string | null = null;
  if (classified.kind === 'erc20') {
    if (!DATA_WORD_PATTERN.test(log.data)) return null;
    value = BigInt(log.data).toString();
  }
  return {
    kind: classified.kind,
    approvalEvent: classified.kind === 'erc1155' ? 'ApprovalForAll' : 'Approval',
    token: log.address.toLowerCase(),
    owner: classified.owner,
    spender: classified.spender,
    blockNumber: Number(log.blockNumber),
    txHash: log.transactionHash.toLowerCase(),
    value,
  };
};

type ScanOutcome = {
  pairs: DiscoveredPair[];
  history: ApprovalHistoryEvent[];
  historyTruncated: boolean;
  covered: boolean;
  failed: boolean;
};

type ApprovalsCacheEntry = {
  scannedAt: string;
  approvals: DiscoveredApproval[];
  history: ApprovalHistoryEvent[];
  historyTruncated: boolean;
  coverage: ApprovalScanCoverage;
  pairCount: number;
  truncated: boolean;
  reason?: 'allowance-read-failed';
};

type ApprovalScanServiceDeps = {
  rpcManager: { getClient: (chainId: number) => Promise<ApprovalScanClient> };
  now?: () => number;
  maxScanCalls?: number;
  scanTimeoutMs?: number;
};

const createApprovalScanService = (deps: ApprovalScanServiceDeps) => {
  const { rpcManager } = deps;
  const now = deps.now ?? Date.now;
  const maxScanCalls = deps.maxScanCalls ?? DEFAULT_MAX_SCAN_CALLS;
  const scanTimeoutMs = deps.scanTimeoutMs ?? DEFAULT_SCAN_TIMEOUT_MS;

  const approvalsCache = createTtlLruCache<ApprovalsCacheEntry>({
    ttlMs: APPROVALS_CACHE_TTL_MS,
    maxEntries: APPROVALS_CACHE_MAX_ENTRIES,
    now,
  });

  const readApprovalsCache = (key: string): ApprovalsCacheEntry | null =>
    approvalsCache.get(key) ?? null;

  const writeApprovalsCache = (
    key: string,
    entry: Omit<ApprovalsCacheEntry, 'scannedAt'>,
  ): string => {
    const scannedAt = new Date(now()).toISOString();
    approvalsCache.set(key, { ...entry, scannedAt });
    return scannedAt;
  };

  const scanApprovalPairs = async (
    client: ApprovalScanClient,
    chainId: number,
    address: Address,
    effectiveWindow: number,
  ): Promise<ScanOutcome> => {
    const latest = await client.getBlockNumber();
    const window = BigInt(effectiveWindow);
    const oldest = latest >= window ? latest - window + 1n : 0n;
    const owner = address.toLowerCase() as Address;
    const discovered = new Map<string, DiscoveredPair>();
    const history: ApprovalHistoryEvent[] = [];
    let historyTruncated = false;
    const seenEventKeys = new Set<string>();
    type StepEvent = { event: ApprovalHistoryEvent; order: number; key: string };
    const flushStepEvents = (events: StepEvent[]): void => {
      if (events.length === 0) return;
      events.sort((a, b) => b.event.blockNumber - a.event.blockNumber || b.order - a.order);
      for (const { event, key } of events) {
        if (seenEventKeys.has(key)) continue;
        seenEventKeys.add(key);
        if (history.length >= MAX_APPROVAL_HISTORY_EVENTS) {
          historyTruncated = true;
          continue;
        }
        history.push(event);
      }
    };
    const startedAt = now();
    const learnedCeiling = await getProviderSpanCeiling(chainId, 'getLogs');
    let calls = 0;
    let failed = false;

    const walk = await walkNewestFirstChunks({
      latest,
      oldest,
      ...buildScanWalkOptions({
        chainId,
        learnedCeiling,
        exceedsBudget: () => calls >= maxScanCalls || now() - startedAt >= scanTimeoutMs,
        onRetry: (error, chunkSize) => {
          logger.warn(
            `Approval scan chunk for ${address} on chain ${chainId} rejected ` +
            `(${errorMessage(error)}); halving to ${chunkSize} blocks`,
          );
        },
      }),
      step: async (fromBlock, toBlock) => {
        const stepEvents: StepEvent[] = [];
        const record = (logs: readonly ScanLog[]): void => {
          for (const log of logs) {
            if (log.blockNumber === null) continue;
            const classified = classifyApprovalTopics(log.topics);
            if (classified === null) continue;
            const pair = pairFromLog(log, classified);
            const key = pairMapKey(pair);
            const existing = discovered.get(key);
            if (existing === undefined) discovered.set(key, pair);
            const event = historyEventFromLog(log, classified);
            if (event !== null) {
              stepEvents.push({
                event,
                order: log.logIndex ?? Number.MAX_SAFE_INTEGER,
                key: `${event.blockNumber}:${log.logIndex ?? ''}:${event.txHash}`,
              });
            }
          }
        };
        try {
          calls += 1;
          record(
            await client.getLogs({ fromBlock, toBlock, event: APPROVAL_EVENT, args: { owner } }),
          );
          calls += 1;
          record(
            await client.getLogs({
              fromBlock,
              toBlock,
              event: APPROVAL_FOR_ALL_EVENT,
              args: { owner },
            }),
          );
        } catch (error) {
          if (!isRetryableChunkError(error)) {
            failed = true;
            const detail = errorMessage(error);
            logger.warn(
              `Approval scan for ${address} on chain ${chainId} aborted ` +
              `(${detail}); keeping ${discovered.size} pairs found so far`,
            );
            flushStepEvents(stepEvents);
            return false;
          }
          throw error;
        }
        flushStepEvents(stepEvents);
        return true;
      },
    });
    const covered = walk.covered;

    const pairs = [...discovered.values()].sort(
      (a, b) =>
        b.lastBlock - a.lastBlock ||
        (pairSortKey(a) < pairSortKey(b) ? -1 : pairSortKey(a) > pairSortKey(b) ? 1 : 0),
    );
    logger.info(
      `Approval scan for ${address} on chain ${chainId}: window=${effectiveWindow}, ` +
      `getLogs calls=${calls}, approvals=${pairs.length}, ` +
      `history events=${history.length}${historyTruncated ? ' (truncated)' : ''}, ` +
      `coverage=${failed ? 'scan-failed' : covered ? 'complete' : 'partial'}`,
    );
    return { pairs, history, historyTruncated, covered, failed };
  };

  const pairReadSpec = (
    pair: DiscoveredPair,
    owner: Address,
  ): { pair: DiscoveredPair; call: MulticallContractCall } | null => {
    if (pair.kind === 'erc721') {
      if (pair.tokenId === undefined) return null;
      return {
        pair,
        call: {
          address: pair.token as Address,
          abi: ERC721_GET_APPROVED_ABI,
          functionName: 'getApproved',
          args: [BigInt(pair.tokenId)],
        },
      };
    }
    if (pair.kind === 'erc1155') {
      return {
        pair,
        call: {
          address: pair.token as Address,
          abi: ERC1155_IS_APPROVED_FOR_ALL_ABI,
          functionName: 'isApprovedForAll',
          args: [owner, pair.spender],
        },
      };
    }
    return {
      pair,
      call: {
        address: pair.token as Address,
        abi: ALLOWANCE_ABI,
        functionName: 'allowance',
        args: [owner, pair.spender],
      },
    };
  };

  const rowForOutcome = (pair: DiscoveredPair, outcome: unknown): DiscoveredApproval | null => {
    const result = readMulticallResult(outcome);
    if (pair.kind === 'erc721') {
      if (typeof result !== 'string' || !isAddressShape(result)) return null;
      if (result.toLowerCase() !== pair.spender) return null;
      return {
        kind: 'erc721',
        token: pair.token,
        spender: pair.spender,
        tokenId: pair.tokenId ?? '0',
        allowance: '1',
        isMax: false,
      };
    }
    if (pair.kind === 'erc1155') {
      if (result !== true) return null;
      return {
        kind: 'erc1155',
        token: pair.token,
        spender: pair.spender,
        allowance: '1',
        isMax: true,
      };
    }
    if (typeof result !== 'bigint' || result <= 0n) return null;
    return {
      kind: 'erc20',
      token: pair.token,
      spender: pair.spender,
      allowance: result.toString(),
      isMax: result >= MAX_ALLOWANCE_THRESHOLD,
    };
  };

  const readCurrentValues = async (
    client: ApprovalScanClient,
    owner: Address,
    pairs: readonly DiscoveredPair[],
  ): Promise<DiscoveredApproval[]> => {
    const specs = [];
    for (const pair of pairs) {
      const spec = pairReadSpec(pair, owner);
      if (spec !== null) specs.push(spec);
    }
    const rows: DiscoveredApproval[] = [];
    for (const batch of chunk(specs, MULTICALL_BATCH_SIZE)) {
      const outcomes = await client.multicall({
        contracts: batch.map(spec => spec.call),
        allowFailure: true,
        multicallAddress: MULTICALL3_ADDRESS,
      });
      outcomes.forEach((outcome, j) => {
        const spec = batch[j];
        if (spec === undefined) return;
        const row = rowForOutcome(spec.pair, outcome);
        if (row !== null) rows.push(row);
      });
    }
    return rows;
  };

  const service = {
    getApprovals: async (
      chainId: number,
      address: Address,
      windowBlocks?: number,
      refresh = false,
    ): Promise<ApprovalsResult> => {
      const effectiveWindow = clampWindowBlocks(windowBlocks);
      const owner = address.toLowerCase() as Address;
      const cacheKey = `${chainId}:${owner}:${effectiveWindow}`;

      const cached = refresh ? null : readApprovalsCache(cacheKey);
      if (cached) {
        logger.info(`Serving cached approval scan for ${address} on chain ${chainId}`);
        return {
          approvals: cached.approvals,
          history: cached.history,
          historyTruncated: cached.historyTruncated,
          scannedAt: cached.scannedAt,
          windowBlocks: effectiveWindow,
          coverage: cached.coverage,
          pairCount: cached.pairCount,
          truncated: cached.truncated,
          ...(cached.reason !== undefined ? { reason: cached.reason } : {}),
        };
      }

      const client = await rpcManager.getClient(chainId);
      const outcome = await withTimeoutFallback(
        scanApprovalPairs(client, chainId, owner, effectiveWindow),
        scanTimeoutMs + SCAN_TIMEOUT_GRACE_MS,
        'Approval scan',
        (): ScanOutcome => {
          logger.warn(
            `Approval scan for ${address} on chain ${chainId} hung; ` +
            `returning empty scan-failed result`,
          );
          return { pairs: [], history: [], historyTruncated: false, covered: false, failed: true };
        },
      );

      const readPairs = outcome.pairs.slice(0, MAX_APPROVAL_PAIRS);
      const truncated = outcome.pairs.length > readPairs.length;
      let approvals: DiscoveredApproval[] = [];
      let reason: 'allowance-read-failed' | undefined;
      if (readPairs.length > 0) {
        try {
          approvals = await readCurrentValues(client, owner, readPairs);
        } catch (error) {
          const detail = errorMessage(error);
          logger.warn(
            `Current-state reads for ${address} on chain ${chainId} failed (${detail}); ` +
            `reporting discovery without current values`,
          );
          reason = 'allowance-read-failed';
        }
      }

      const coverage: ApprovalScanCoverage = outcome.failed
        ? 'scan-failed'
        : outcome.covered
          ? 'complete'
          : 'partial';
      const scannedAt = writeApprovalsCache(cacheKey, {
        approvals,
        history: outcome.history,
        historyTruncated: outcome.historyTruncated,
        coverage,
        pairCount: outcome.pairs.length,
        truncated,
        ...(reason !== undefined ? { reason } : {}),
      });
      return {
        approvals,
        history: outcome.history,
        historyTruncated: outcome.historyTruncated,
        scannedAt,
        windowBlocks: effectiveWindow,
        coverage,
        pairCount: outcome.pairs.length,
        truncated,
        ...(reason !== undefined ? { reason } : {}),
      };
    },

    clearApprovalsCache: (): void => {
      approvalsCache.clear();
    },
  };

  return service;
};

export { createApprovalScanService };

export const approvalScanService = createApprovalScanService({
  rpcManager: rpcManager as unknown as ApprovalScanServiceDeps['rpcManager'],
});
