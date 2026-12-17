/**
 * Address deep-scan job engine — persistent, resumable per-address
 * transaction discovery that upgrades address tx coverage from
 * heuristic-partial to (genesis-anchored) provably complete.
 *
 * WALK MODEL (forward, checkpointed):
 * The walk starts at fromBlock with a baseline balance read at the cursor
 * (block fromBlock - 1; before genesis the balance is definitionally 0).
 * Each step reads the balance at a checkpoint `cursor + batch` blocks
 * ahead. Equal boundary balances verify the whole segment as empty and
 * the cursor jumps to the checkpoint. A differing segment is binary-
 * searched for the FIRST balance-change block (the same balance-read
 * primitive the heuristic discovery uses — see getBalanceAt in
 * AddressService), that block is scanned for address transactions
 * (findings are persisted), and the cursor advances onto it. Progress is
 * checkpointed to DuckDB after every segment, so resume continues
 * exactly at the cursor.
 *
 * HONESTY MODEL — assumptions behind coverage 'complete':
 * coverage is DERIVED, never stored: 'complete' only when status is
 * 'complete' AND fromBlock === 0 (the genesis anchor — the only bound
 * where "no activity outside the walk" is provable). Within the walk,
 * "equal balance across a segment ⇒ no address transactions in the
 * segment" holds only under these assumptions, which MUST be stated
 * because the product never claims more than it can prove:
 *
 * 1. Every outgoing EVM transaction strictly debits the sender balance by
 *    its gas fee (gasPrice > 0), and every incoming transfer strictly
 *    credits the recipient. A SINGLE transaction therefore can never net
 *    the balance to exactly zero. A segment whose activity nets to
 *    EXACTLY zero (incoming value == outgoing value + gas across TWO OR
 *    MORE transactions in the same checkpoint segment) still evades
 *    detection — the known blind spot of balance-checkpoint discovery.
 *    The same class of miss exists in the heuristic binary search; the
 *    deep scan narrows it to per-segment net-zero activity but cannot
 *    eliminate it without an archive indexer channel.
 * 2. Balance reads are assumed faithful. Providers that silently fail,
 *    round, or cap eth_getBalance responses (some public RPCs serve
 *    rounded balances for old blocks) break the equality check without
 *    any error surfacing — a read that errors loudly flips the job to
 *    'error' (never silently 'complete'), but a read that LIES cannot be
 *    detected from the protocol alone.
 * 3. Public non-archive RPCs reject old balance reads ("historical state
 *    not available"); such provider errors surface verbatim as job
 *    status 'error'.
 *
 * ARCHITECTURE: mirrors EventIndexingService's range jobs — 202-async
 * start (the route returns the freshly-created row immediately; the loop
 * runs in the background), a serial in-process registry per
 * (chain, address) capped at MAX_CONCURRENT_SCAN_JOBS running addresses
 * (excess jobs queue as 'pending' and are pumped when a slot frees), and
 * startup reconciliation that flips rows stranded in 'running' by a dead
 * process to 'error' with a resume hint.
 */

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
// Reuses the heuristic discovery's own primitives — never a reimplementation.
import { getBalanceAt, scanBlockForAddressTransactions } from '../AddressService';
import { errorMessage, sleep } from '../../util/errorHandler';
// Shared shrinkable-provider-error classification (formerly a conscious
// copy of EventIndexingService's regex — see util/providerErrors).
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

// ============================================
// Registry: serial job per (chain, address), capped globally
// ============================================

// At most 2 addresses walk concurrently: each running loop holds one
// long-lived RPC client session and can burst balance reads.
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

// Drains the queue as slots free. Entries whose key is already running
// (a live loop for that address exists) are dropped — a later
// ensureScanRunning re-queues if that address still needs a start.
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

/**
 * Fire-and-forget "make sure this address's scan is walking": starts the
 * loop immediately when a slot is free, otherwise (at capacity, or a
 * previous loop for the same address is still draining after
 * force-replace/delete+recreate) queues a start that pumps when a slot
 * frees.
 */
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

// ============================================
// Provider error classification (chunk-ladder lesson)
// ============================================

// Archive-depth errors are permanent for the requested block: shrinking
// the checkpoint batch cannot help, so the job fails immediately with the
// verbatim provider message (never silently 'complete').
const PERMANENT_PROVIDER_ERROR_RE =
  /historical state|missing trie|pruned|archive node|header not found/i;

const isPermanentProviderError = (err: unknown): boolean =>
  PERMANENT_PROVIDER_ERROR_RE.test(errorMessage(err));

// Range/throttle-style errors plausibly yield to a smaller checkpoint
// stride (the transfers chunk-ladder/providerCeiling lesson): halve the
// batch and retry the same segment — classification shared with
// EventIndexingService via util/providerErrors (see the import above).

// ============================================
// The walk loop
// ============================================

const INITIAL_CHECKPOINT_BATCH_BLOCKS = 50_000n;
const MIN_CHECKPOINT_BATCH_BLOCKS = 1n;
// Below the linear-scan threshold the first-change search reads balance
// per block (same granularity as the heuristic's SCAN_THRESHOLD).
const LINEAR_SCAN_THRESHOLD_BLOCKS = 64n;
const TRANSIENT_RETRY_DELAY_MS = 150;
// At the minimum batch stride a shrink can no longer help; bounded
// retries absorb a transient hiccup before the job honestly errors.
const MAX_TRANSIENT_RETRIES_AT_MIN_BATCH = 2;

type FirstBalanceChange = { block: bigint; balance: bigint };

/**
 * First block in (lo, hi] whose balance differs from balance(lo), given
 * the caller verified balance(lo) === loBalance !== balance(hi). Built on
 * the same balance-read primitive as the heuristic discovery
 * (getBalanceAt) — this is the walk-specific first-change variant of
 * AddressService's binarySearchBalanceChanges (which instead enumerates
 * all changes in a range). Narrow ranges fall back to a linear scan.
 */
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
  // Register synchronously: two racing starts must not both run the walk.
  runningScanJobs.set(key, handle);
  // Cooperative shutdown: registered once the walk promise exists so the
  // server can await this loop's own 'paused' close-out before closing
  // DuckDB. Assigned through a mutable binding because the promise's
  // finally callback may run before this const initializes its unregister.
  let unregisterJob: () => void = () => {};
  handle.done = runScanWalk(chainId, address, handle)
    .catch(async err => {
      // Every post-flip rejection lands on one 'error' row (the walk's own
      // failJob delegate and this handler share failScanJob); pre-flip
      // throws make the onlyIfRunning update a harmless no-op. A DB
      // failure in the close-out itself is logged, never silent — the
      // loop's promise stays resolved, as the shutdown path awaits it.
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
  // Deleted before the loop started, or already complete.
  if (!row || row.status === 'complete') return;
  // Only deliberate start paths enqueue loops (create/restart/resume);
  // anything else means the row moved on — do not touch it.
  if (row.status !== 'pending' && row.status !== 'paused' && row.status !== 'error') return;

  const snapshot = {
    fromBlock: row.fromBlock,
    toBlock: row.toBlock,
    cursorBlock: row.cursorBlock,
  };

  // Trace opt-in snapshots from the row: a resumed walk keeps tracing —
  // or keeps its known-unsupported verdict — exactly as the creating
  // POST asked. tracesSupported flips are written only on change.
  const tracesRequested = row.tracesRequested === true;
  let tracesSupported: boolean | null = row.tracesSupported ?? null;
  let traceActive = tracesRequested && tracesSupported !== false;

  // Compare-and-set the running flip on the status this loop observed; a
  // row replaced underneath (force-recreate between read and write) keeps
  // its own lifecycle and is verified by the bounds re-read below.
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
    // A force-replace/delete raced the flip: leave the replacement row's
    // lifecycle to its own queued start.
    return;
  }

  // Mid-segment ownership re-check for the findings INSERT: the walk's
  // RPC reads can straddle a concurrent pause / force-replace / delete —
  // all three flag this handle, and replace/delete also wipe the
  // findings table. A bare INSERT has no onlyIfRunning WHERE to lean on
  // (the guard every other walk write uses), so ownership is re-verified
  // immediately before the batch: this handle still live AND the row
  // still 'running' with this walk's bounds. Anything else means the
  // segment's rows would land in whatever job owns the table now.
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
  // The address scan shares the ONE ceiling store (kind 'balanceScan'):
  // a stride this provider rejected last run starts smaller instead of
  // re-burning the same failed segment.
  const learnedBalanceStride = await getProviderSpanCeiling(chainId, 'balanceScan');
  let batch =
    learnedBalanceStride !== undefined && learnedBalanceStride > MIN_CHECKPOINT_BATCH_BLOCKS
      ? learnedBalanceStride
      : INITIAL_CHECKPOINT_BATCH_BLOCKS;
  let transientRetries = 0;

  // Baseline balance at the cursor. Block -1 (the initial cursor of a
  // genesis-anchored walk) has no on-chain state: balance 0 by definition.
  let baseline = cursor < 0n ? 0n : await getBalanceAt(client, addr, cursor);

  const failJob = (err: unknown): Promise<void> => failScanJob(chainId, address, err);

  while (cursor < to && !handle.abort) {
    const segmentEnd = cursor + batch > to ? to : cursor + batch;
    try {
      const endBalance = await getBalanceAt(client, addr, segmentEnd);

      if (endBalance === baseline) {
        // Equal boundary balances: the segment is verified empty, the
        // cursor jumps to the checkpoint (assumptions 1-2 in the module
        // doc — net-zero segment activity evades this check).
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
        // Aborted/replaced mid-segment: drop this batch (the cache write
        // is harmless) and exit to the loop's honest abort bookkeeping —
        // never land old-walk rows into the job that owns the table now.
        if (!(await stillOwnsJobRow())) break;
        await persistFindings(chainId, address, txs);
      }

      // Internal-transaction recording (opt-in): every tx of the change
      // block, inline with the segment walk (no extra checkpoints — rows
      // are idempotent under the composite PK). Never fatal; a failure
      // warns and the walk continues without traces.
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
      // Segment completed at this stride — a full-ceiling stride feeds the
      // shared recovery streak (providerCeilings).
      recordProviderSpanSuccess(chainId, 'balanceScan', batch);
    } catch (err) {
      if (isPermanentProviderError(err)) {
        await failJob(err);
        return;
      }
      if (batch > MIN_CHECKPOINT_BATCH_BLOCKS) {
        // Provider range/throttle errors shrink the checkpoint stride and
        // retry the same segment (chunk-ladder lesson).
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
    // Only this loop writes 'paused', and only from 'running' — a
    // concurrently replaced/deleted row keeps its own status.
    await updateScanJobRow(chainId, address, { status: 'paused' }, { onlyIfRunning: true });
    return;
  }

  // cursor === to: the whole [fromBlock..toBlock] range is verified.
  const txsFound = await countFindings(chainId, address);
  await updateScanJobRow(
    chainId,
    address,
    {
      status: 'complete',
      cursorBlock: to,
      txsFound,
      errorMessage: null,
      // Live count at completion — tracesRecorded never lags the final
      // state of the traced walk (unsupported walks count 0 naturally).
      ...(tracesRequested ? { tracesRecorded: await countInternalTxs(chainId, address) } : {}),
    },
    { onlyIfRunning: true },
  );
  logger.info(
    { chainId, address, from: snapshot.fromBlock, to, txsFound },
    'Address scan complete',
  );
};
