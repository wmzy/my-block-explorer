import { and, eq } from 'drizzle-orm';
import { db } from '../../database/init';
import { addressScanJobs } from '../../database/schema';
import { rpcManager } from '../RpcManager';
import { registerJob } from '../jobRuntime';
import {
  getProviderSpanCeiling,
  recordProviderSpanCeiling,
  recordProviderSpanSuccess,
} from '../providerCeilings';
import { getBalanceAt, scanBlockForAddressTransactions } from '../AddressService';
import { errorMessage, sleep } from '../../util/errorHandler';
import { isShrinkableProviderError } from '../../util/providerErrors';
import { createLogger } from '../../server/logger';
import type { Address, PublicClient } from 'viem';
import {
  countFindings,
  countInternalTxs,
  failScanJob,
  getScanJobRow,
  persistFindings,
  updateScanJobRow,
  type ScanJobUpdate,
} from './scanStore';
import { rememberHydratedTransactions } from './scanRead';
import { traceBlockInternalTransactions } from './scanTracing';

const logger = createLogger('address-scan-service');

const MAX_CONCURRENT_SCAN_JOBS = 2;

type ScanJobHandle = { abort: boolean; done: Promise<void> };
type QueuedScan = { chainId: number; address: string };

export const runningScanJobs = new Map<string, ScanJobHandle>();
const scanQueue: QueuedScan[] = [];

export const scanJobKey = (chainId: number, address: string): string =>
  `${chainId}:${address.toLowerCase()}`;

export const isScanJobActive = (chainId: number, address: string): boolean =>
  runningScanJobs.has(scanJobKey(chainId, address));

export const removeFromScanQueue = (chainId: number, address: string): void => {
  const key = scanJobKey(chainId, address);
  for (let i = scanQueue.length - 1; i >= 0; i--) {
    if (scanJobKey(scanQueue[i].chainId, scanQueue[i].address) === key) scanQueue.splice(i, 1);
  }
};

const pumpScanQueue = (): void => {
  while (runningScanJobs.size < MAX_CONCURRENT_SCAN_JOBS && scanQueue.length > 0) {
    const next = scanQueue.shift();
    if (!next) break;
    if (isScanJobActive(next.chainId, next.address)) continue;
    const handle = startScanLoop(next.chainId, next.address);
    handle.done.catch(err =>
      logger.error(
        { err, chainId: next.chainId, address: next.address },
        'Address scan loop crashed',
      ),
    );
  }
};

export const ensureScanRunning = (chainId: number, address: string): void => {
  if (isScanJobActive(chainId, address) || runningScanJobs.size >= MAX_CONCURRENT_SCAN_JOBS) {
    const key = scanJobKey(chainId, address);
    if (!scanQueue.some(q => scanJobKey(q.chainId, q.address) === key)) {
      scanQueue.push({ chainId, address });
    }
    return;
  }
  const handle = startScanLoop(chainId, address);
  handle.done.catch(err => logger.error({ err, chainId, address }, 'Address scan loop crashed'));
};

const PERMANENT_PROVIDER_ERROR_RE =
  /historical state|missing trie|pruned|archive node|header not found/i;

const isPermanentProviderError = (err: unknown): boolean =>
  PERMANENT_PROVIDER_ERROR_RE.test(errorMessage(err));

const INITIAL_CHECKPOINT_BATCH_BLOCKS = 50_000n;
const MIN_CHECKPOINT_BATCH_BLOCKS = 1n;
const LINEAR_SCAN_THRESHOLD_BLOCKS = 64n;
const TRANSIENT_RETRY_DELAY_MS = 150;
const MAX_TRANSIENT_RETRIES_AT_MIN_BATCH = 2;

type FirstBalanceChange = { block: bigint; balance: bigint };

const findFirstBalanceChange = async (
  client: PublicClient,
  address: Address,
  lo: bigint,
  loBalance: bigint,
  hi: bigint,
): Promise<FirstBalanceChange> => {
  while (hi - lo > LINEAR_SCAN_THRESHOLD_BLOCKS) {
    const mid = (lo + hi) / 2n;
    const midBalance = await getBalanceAt(client, address, mid);
    if (midBalance === loBalance) lo = mid;
    else hi = mid;
  }
  for (let b = lo + 1n; b < hi; b++) {
    const balance = await getBalanceAt(client, address, b);
    if (balance !== loBalance) return { block: b, balance };
  }
  return { block: hi, balance: await getBalanceAt(client, address, hi) };
};

const startScanLoop = (chainId: number, address: string): ScanJobHandle => {
  const key = scanJobKey(chainId, address);
  const existing = runningScanJobs.get(key);
  if (existing) return existing;

  const handle: ScanJobHandle = { abort: false, done: Promise.resolve() };
  runningScanJobs.set(key, handle);
  let unregisterJob: () => void = () => {};
  handle.done = runScanWalk(chainId, address, handle)
    .catch(async err => {
      try {
        await failScanJob(chainId, address, err);
      } catch (closeErr) {
        logger.error(
          { err: closeErr, chainId, address, walkError: errorMessage(err) },
          'Address scan failure close-out failed',
        );
      }
    })
    .finally(() => {
      runningScanJobs.delete(key);
      unregisterJob();
      pumpScanQueue();
    });
  unregisterJob = registerJob({
    kind: 'address-scan',
    id: key,
    abort: () => {
      handle.abort = true;
    },
    done: handle.done,
  });
  return handle;
};

const runScanWalk = async (
  chainId: number,
  address: string,
  handle: ScanJobHandle,
): Promise<void> => {
  const addr = address.toLowerCase() as Address;

  const row = await getScanJobRow(chainId, address);
  if (!row || row.status === 'complete') return;
  if (row.status !== 'pending' && row.status !== 'paused' && row.status !== 'error') return;

  const snapshot = {
    fromBlock: row.fromBlock,
    toBlock: row.toBlock,
    cursorBlock: row.cursorBlock,
  };

  const tracesRequested = row.tracesRequested === true;
  let tracesSupported: boolean | null = row.tracesSupported ?? null;
  let traceActive = tracesRequested && tracesSupported !== false;

  const where = and(
    eq(addressScanJobs.chainId, chainId),
    eq(addressScanJobs.address, addr),
    eq(addressScanJobs.status, row.status),
  );
  await db
    .update(addressScanJobs)
    .set({ status: 'running', errorMessage: null, updatedAt: new Date() })
    .where(where);

  const afterFlip = await getScanJobRow(chainId, address);
  if (
    afterFlip?.status !== 'running' ||
    afterFlip.fromBlock !== snapshot.fromBlock ||
    afterFlip.toBlock !== snapshot.toBlock
  ) {
    return;
  }

  const stillOwnsJobRow = async (): Promise<boolean> => {
    if (handle.abort) return false;
    if (runningScanJobs.get(scanJobKey(chainId, address)) !== handle) return false;
    const row = await getScanJobRow(chainId, address);
    return (
      row !== null &&
      row.status === 'running' &&
      row.fromBlock === snapshot.fromBlock &&
      row.toBlock === snapshot.toBlock
    );
  };

  const client = await rpcManager.getClient(chainId);

  let cursor = snapshot.cursorBlock;
  const to = snapshot.toBlock;
  const learnedBalanceStride = await getProviderSpanCeiling(chainId, 'balanceScan');
  let batch =
    learnedBalanceStride !== undefined && learnedBalanceStride > MIN_CHECKPOINT_BATCH_BLOCKS
      ? learnedBalanceStride
      : INITIAL_CHECKPOINT_BATCH_BLOCKS;
  let transientRetries = 0;

  let baseline = cursor < 0n ? 0n : await getBalanceAt(client, addr, cursor);

  const failJob = (err: unknown): Promise<void> => failScanJob(chainId, address, err);

  while (cursor < to && !handle.abort) {
    const segmentEnd = cursor + batch > to ? to : cursor + batch;
    try {
      const endBalance = await getBalanceAt(client, addr, segmentEnd);

      if (endBalance === baseline) {
        cursor = segmentEnd;
        transientRetries = 0;
        await updateScanJobRow(chainId, address, { cursorBlock: cursor }, { onlyIfRunning: true });
        continue;
      }

      const first = await findFirstBalanceChange(client, addr, cursor, baseline, segmentEnd);
      const block = await client.getBlock({
        blockNumber: first.block,
        includeTransactions: true,
      });
      const txs = block ? scanBlockForAddressTransactions(block, addr) : [];
      if (txs.length > 0) {
        rememberHydratedTransactions(txs);
        if (!(await stillOwnsJobRow())) break;
        await persistFindings(chainId, address, txs);
      }

      let traceUpdate: ScanJobUpdate = {};
      if (traceActive && block) {
        try {
          const outcome = await traceBlockInternalTransactions(chainId, address, client, block);
          if (outcome === 'unsupported') {
            traceActive = false;
            tracesSupported = false;
            traceUpdate = { tracesSupported: false };
          } else if (tracesSupported !== true) {
            tracesSupported = true;
            traceUpdate = { tracesSupported: true };
          }
          traceUpdate.tracesRecorded = await countInternalTxs(chainId, address);
        } catch (err) {
          logger.warn(
            { err, chainId, address, blockNumber: first.block },
            'Internal-transaction tracing failed; continuing walk without traces',
          );
        }
      }

      cursor = first.block;
      baseline = first.balance;
      transientRetries = 0;
      await updateScanJobRow(
        chainId,
        address,
        {
          cursorBlock: cursor,
          ...(txs.length > 0 ? { txsFound: await countFindings(chainId, address) } : {}),
          ...traceUpdate,
        },
        { onlyIfRunning: true },
      );
      recordProviderSpanSuccess(chainId, 'balanceScan', batch);
    } catch (err) {
      if (isPermanentProviderError(err)) {
        await failJob(err);
        return;
      }
      if (batch > MIN_CHECKPOINT_BATCH_BLOCKS) {
        if (isShrinkableProviderError(err)) {
          batch = batch / 2n;
          recordProviderSpanCeiling(chainId, 'balanceScan', batch);
          continue;
        }
        await failJob(err);
        return;
      }
      if (isShrinkableProviderError(err) && transientRetries < MAX_TRANSIENT_RETRIES_AT_MIN_BATCH) {
        transientRetries += 1;
        await sleep(TRANSIENT_RETRY_DELAY_MS * transientRetries);
        continue;
      }
      await failJob(err);
      return;
    }
  }

  if (handle.abort) {
    await updateScanJobRow(chainId, address, { status: 'paused' }, { onlyIfRunning: true });
    return;
  }

  const txsFound = await countFindings(chainId, address);
  await updateScanJobRow(
    chainId,
    address,
    {
      status: 'complete',
      cursorBlock: to,
      txsFound,
      errorMessage: null,
      ...(tracesRequested ? { tracesRecorded: await countInternalTxs(chainId, address) } : {}),
    },
    { onlyIfRunning: true },
  );
  logger.info(
    { chainId, address, from: snapshot.fromBlock, to, txsFound },
    'Address scan complete',
  );
};
