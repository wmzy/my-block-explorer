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

import { and, count, desc, eq } from 'drizzle-orm';
import { db, sqlCountTotal } from '../database/init';
import {
  addressScanJobs,
  addressScanFindings,
  addressScanInternalTxs,
  type AddressScanJobRecord,
  type AddressScanFindingRecord,
  type NewAddressScanInternalTx,
} from '../database/schema';
import { rpcManager } from './RpcManager';
import { registerJob } from './jobRuntime';
import {
  getProviderSpanCeiling,
  recordProviderSpanCeiling,
  recordProviderSpanSuccess,
} from './providerCeilings';
// Reuses the heuristic discovery's own primitives — never a reimplementation.
import {
  getBalanceAt,
  scanBlockForAddressTransactions,
  type DiscoveredTransaction,
} from './AddressService';
import { selectorOf } from '../util/txDecode';
// Backend graph rule: clientRequest comes from the dependency-free leaf
// (traceFormat), never from util/callTraceRpc — that module builds on the
// BROWSER per-chain client factory (realTimeData), which has no place in a
// server-side walk (and would drag the browser graph through the vite
// config bundle).
import { errorMessage, sleep } from '../util/errorHandler';
// DuckDB datetime rows reach the DTO layer as naive-UTC strings on raw
// read paths — dbTime is the one offset-aware parser.
import { toIsoTimestamp } from '../util/dbTime';
// Shared shrinkable-provider-error classification (formerly a conscious
// copy of EventIndexingService's regex — see util/providerErrors).
import { isShrinkableProviderError } from '../util/providerErrors';
// The same TTL+LRU core the other scan services use for their response
// caches; here with a never-expiring TTL (envelopes are immutable).
import { createTtlLruCache } from '../util/ttlLruCache';
import { createLogger } from '../server/logger';
// Trace reuse: the same pure normalizer the frontend Call Trace card and
// internal-tx tab use (util/traceFormat) — never a reimplementation.
import {
  clientRequest,
  isTraceUnsupportedError,
  normalizeCallTrace,
  type CallTraceNode,
} from '../util/traceFormat';
// Shared-cursor bounded pool (import-free leaf) for the trace fan-out.
import { runBoundedPool } from '../util/boundedPool';
// Shared startup-reconciliation resume-hint message (util/interruptedRow).
import { INTERRUPTED_BY_RESTART_MESSAGE } from '../util/interruptedRow';
import type { Address, PublicClient } from 'viem';

const logger = createLogger('address-scan-service');

// ============================================
// Pure helpers (bounds, conflict, coverage, checkpoint math, DTO)
// ============================================

export type ScanJobStatus = 'pending' | 'running' | 'paused' | 'error' | 'complete';
export type ScanBoundTag = 'earliest' | 'latest';
export type ScanBoundInput = number | ScanBoundTag;

const SCAN_JOB_STATUSES: readonly ScanJobStatus[] = [
  'pending',
  'running',
  'paused',
  'error',
  'complete',
];

export const isScanJobStatus = (value: string): value is ScanJobStatus =>
  SCAN_JOB_STATUSES.includes(value as ScanJobStatus);

/**
 * Pure validation of the POST /scan body: {fromBlock?: number|'earliest'
 * (default 'earliest'), toBlock?: number|'latest' (default 'latest'),
 * force?: boolean, includeTraces?: boolean (default false)}. Numbers must
 * be non-negative integers; the ONLY accepted tags are 'earliest' and
 * 'latest' (anything else — including the event-range tags
 * 'finalized'/'safe' — is an unknown tag here). Ordering is validated on
 * the tag-equivalent scale (earliest = 0, latest = +∞); the
 * post-resolution check against the concrete chain head happens in
 * resolveScanBounds.
 */
export type ScanBodyValidation =
  | {
    ok: true;
    fromBlock: ScanBoundInput;
    toBlock: ScanBoundInput;
    force: boolean;
    includeTraces: boolean;
  }
  | { ok: false; message: string };

const boundOrderKey = (bound: ScanBoundInput): number =>
  bound === 'earliest' ? 0 : bound === 'latest' ? Number.POSITIVE_INFINITY : bound;

export const validateScanJobBody = (body: unknown): ScanBodyValidation => {
  body ??= {};
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  const raw = body as {
    fromBlock?: unknown;
    toBlock?: unknown;
    force?: unknown;
    includeTraces?: unknown;
  };

  const parseBound = (
    value: unknown,
    label: string,
    allowedTags: readonly ScanBoundTag[],
  ): { ok: true; value: ScanBoundInput } | { ok: false; message: string } => {
    if (value === undefined) {
      return { ok: true, value: allowedTags.includes('earliest') ? 'earliest' : 'latest' };
    }
    if (typeof value === 'string') {
      if ((allowedTags as readonly string[]).includes(value))
        return { ok: true, value: value as ScanBoundTag };
      return {
        ok: false,
        message: `${label} must be a non-negative integer or one of: ${allowedTags.join(', ')}`,
      };
    }
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      return { ok: true, value };
    }
    return {
      ok: false,
      message: `${label} must be a non-negative integer or one of: ${allowedTags.join(', ')}`,
    };
  };

  const from = parseBound(raw.fromBlock, 'fromBlock', ['earliest']);
  if (!from.ok) return { ok: false, message: from.message };
  const to = parseBound(raw.toBlock, 'toBlock', ['latest']);
  if (!to.ok) return { ok: false, message: to.message };

  if (typeof raw.force !== 'undefined' && typeof raw.force !== 'boolean') {
    return { ok: false, message: 'force must be a boolean' };
  }

  if (typeof raw.includeTraces !== 'undefined' && typeof raw.includeTraces !== 'boolean') {
    return { ok: false, message: 'includeTraces must be a boolean' };
  }

  if (boundOrderKey(from.value) > boundOrderKey(to.value)) {
    return {
      ok: false,
      message: `fromBlock (${String(from.value)}) must not be after toBlock (${String(to.value)})`,
    };
  }

  return {
    ok: true,
    fromBlock: from.value,
    toBlock: to.value,
    force: raw.force === true,
    includeTraces: raw.includeTraces === true,
  };
};

/**
 * Resolve tag bounds ONCE at creation to concrete block numbers — stored
 * rows never carry tags (same rule as event ranges). 'latest' resolves to
 * the current chain head; the concrete from > to case (a numeric from
 * beyond the resolved head) is rejected here.
 */
export const resolveScanBounds = async (
  client: PublicClient,
  input: { fromBlock: ScanBoundInput; toBlock: ScanBoundInput },
): Promise<{ ok: true; fromBlock: number; toBlock: number } | { ok: false; message: string }> => {
  const from = input.fromBlock === 'earliest' ? 0n : BigInt(input.fromBlock);
  const to = input.toBlock === 'latest' ? await client.getBlockNumber() : BigInt(input.toBlock);
  if (from > to) {
    return {
      ok: false,
      message: `fromBlock (${from}) must not be after toBlock (${to})`,
    };
  }
  return { ok: true, fromBlock: Number(from), toBlock: Number(to) };
};

/**
 * Pure conflict/force semantics for POST /scan against the existing row:
 * - no row → create
 * - same resolved bounds, no force → idempotent (200)
 * - different bounds, no force → conflict (400 scan_conflict)
 * - force (same or different bounds) → replace: bounds are overwritten
 *   and progress resets
 */
export type ScanJobDecision =
  | { action: 'create' }
  | { action: 'idempotent' }
  | { action: 'replace' }
  | { action: 'conflict'; message: string };

export const decideScanJobCreation = (
  existing: { fromBlock: number; toBlock: number } | null,
  requested: { fromBlock: number; toBlock: number },
  force: boolean,
): ScanJobDecision => {
  if (!existing) return { action: 'create' };
  const sameBounds =
    existing.fromBlock === requested.fromBlock && existing.toBlock === requested.toBlock;
  if (sameBounds && !force) return { action: 'idempotent' };
  if (!force) {
    return {
      action: 'conflict',
      message:
        `A scan job already exists with bounds [${existing.fromBlock}..${existing.toBlock}] ` +
        `(requested [${requested.fromBlock}..${requested.toBlock}]); ` +
        'pass force: true to replace the bounds and reset progress',
    };
  }
  return { action: 'replace' };
};

/**
 * Pure catch-up decision for a settled walk against the CURRENT chain
 * head: a job's toBlock was frozen at creation-time head, so a finished
 * (or paused/errored) walk can be extended once the chain moved on.
 * - 'running' → invalid-state FIRST: extending the bounds under a live
 *   loop is unsafe (the loop snapshots bounds at start and walks to its
 *   own to; a mid-flight extension would strand the loop's final
 *   'complete' write against a toBlock it never reached).
 * - head <= toBlock → already caught up (a chain reorg aside, the stored
 *   toBlock already covers everything that exists).
 * - otherwise → extend to the head, preserving cursor + findings.
 */
export type ScanCatchupPlan =
  | { action: 'extend'; toBlock: number }
  | { action: 'already-caught-up' }
  | { action: 'invalid-state'; message: string };

export const planCatchup = (
  job: { status: ScanJobStatus; toBlock: number },
  head: number,
): ScanCatchupPlan => {
  if (job.status === 'running') {
    return {
      action: 'invalid-state',
      message: 'Scan is running — wait for it to finish or pause it first',
    };
  }
  if (head <= job.toBlock) return { action: 'already-caught-up' };
  return { action: 'extend', toBlock: head };
};

// Checkpoint math for the FORWARD walk: cursorBlock is the highest
// CONTIGUOUS verified block starting at fromBlock. Before any progress it
// sits at fromBlock - 1 (block -1 for a genesis-anchored walk — no
// on-chain state exists there, balance definitionally 0).
export const initialCursorBlock = (fromBlock: number): number => fromBlock - 1;

export const computeBlocksWalked = (fromBlock: number, cursorBlock: number): number =>
  Math.max(0, cursorBlock - fromBlock + 1);

export const computeBlocksTotal = (fromBlock: number, toBlock: number): number =>
  toBlock - fromBlock + 1;

/**
 * Coverage derivation — the ONLY path to 'complete': the walk finished
 * AND was anchored at genesis (fromBlock === 0), the one bound where "no
 * activity outside the walk" is provable. Everything else stays null.
 */
export const deriveScanCoverage = (status: ScanJobStatus, fromBlock: number): 'complete' | null =>
  status === 'complete' && fromBlock === 0 ? 'complete' : null;

/**
 * The API job shape (pinned contract). Numeric block fields are plain
 * numbers; updatedAt is ISO-8601 UTC. The three traces* fields are
 * additive: tracesSupported null means "not yet probed".
 */
export type ScanJobDto = {
  status: ScanJobStatus;
  fromBlock: number;
  toBlock: number;
  cursorBlock: number;
  blocksWalked: number;
  blocksTotal: number;
  txsFound: number;
  tracesRequested: boolean;
  tracesSupported: boolean | null;
  tracesRecorded: number;
  errorMessage: string | null;
  coverage: 'complete' | null;
  updatedAt: string;
};

export const toScanJobDto = (row: AddressScanJobRecord): ScanJobDto => {
  const fromBlock = Number(row.fromBlock);
  const toBlock = Number(row.toBlock);
  const cursorBlock = Number(row.cursorBlock);
  const status: ScanJobStatus = isScanJobStatus(row.status) ? row.status : 'error';
  return {
    status,
    fromBlock,
    toBlock,
    cursorBlock,
    blocksWalked: computeBlocksWalked(fromBlock, cursorBlock),
    blocksTotal: computeBlocksTotal(fromBlock, toBlock),
    txsFound: row.txsFound ?? 0,
    // Storage nulls (pre-migration rows / DuckDB's constraint-free ADD
    // COLUMN) normalize here, never at read sites.
    tracesRequested: row.tracesRequested ?? false,
    tracesSupported: row.tracesSupported ?? null,
    tracesRecorded: row.tracesRecorded ?? 0,
    errorMessage: row.errorMessage ?? null,
    coverage: deriveScanCoverage(status, fromBlock),
    // toIsoTimestamp reads DuckDB's naive-UTC strings as UTC (a bare
    // new Date(String(...)) would skew by the host timezone). The column
    // is notNull; epoch is the total-function fallback, never real data.
    updatedAt: toIsoTimestamp(row.updatedAt) ?? new Date(0).toISOString(),
  };
};

// ============================================
// Trace flattening (pure) — internal-tx frames for one address
// ============================================

// Only the four call-frame types become internal-tx rows: CREATE/CREATE2
// describe code deployment (their `to` is the created contract) and
// SELFDESTRUCT a refund — none is a call between two existing addresses.
// Compared lowercased against the normalized node's verbatim type.
const RECORDED_CALL_TYPES: readonly string[] = ['call', 'callcode', 'delegatecall', 'staticcall'];

/** One flattened callTracer frame that involves the scanned address. */
export type FlattenedTraceFrame = {
  /** Depth-joined child-index path from the traced root ('0' = the root's first sub-call, '0.1' that child's second). */
  tracePath: string;
  /** Frame sender, verbatim from the normalized tree. */
  from: string;
  /** Frame callee, verbatim from the normalized tree. */
  to: string;
  /** Exact wei moved by the frame; 0n when the node reported no value (honest absence — see the walk comment). */
  value: bigint;
  /** call/callcode/delegatecall/staticcall, lowercase. */
  callType: string;
  /** True when the frame reported an error or revert reason. */
  reverted: boolean;
  /** The parent transaction's position in block.transactions. */
  transactionIndex: number;
};

const frameSideMatches = (side: string | null, address: string): boolean =>
  side !== null && side.toLowerCase() === address.toLowerCase();

/**
 * Flatten one normalized callTracer tree into the internal-tx frames the
 * walk records for the scanned address: frames BELOW the root
 * (depth >= 1 — the root IS the external transaction the tx list already
 * shows) whose from OR to equals the address (case-insensitive) and
 * whose type is one of the four recorded call types. DFS pre-order =
 * execution order, so output is deterministic. tracePath indexes count
 * EVERY child of the tree — dropped frames (other types, other
 * addresses) still occupy their positional slot, keeping paths stable
 * against the raw trace. Frames missing from/to (degenerate provider
 * data — the four call types always report both) cannot be stored
 * honestly and are skipped.
 */
export const flattenTraceFramesForAddress = (
  root: CallTraceNode,
  address: string,
  transactionIndex: number,
): FlattenedTraceFrame[] => {
  const frames: FlattenedTraceFrame[] = [];
  const walk = (node: CallTraceNode, path: readonly number[]): void => {
    const callType = node.type.toLowerCase();
    if (
      node.depth >= 1 &&
      RECORDED_CALL_TYPES.includes(callType) &&
      node.from !== null &&
      node.to !== null &&
      (frameSideMatches(node.from, address) || frameSideMatches(node.to, address))
    ) {
      frames.push({
        tracePath: path.join('.'),
        from: node.from,
        to: node.to,
        // Kept frames always involve the address, but value-carrying is
        // not guaranteed (STATICCALL commonly omits it): null stores as
        // 0n — honest absence of a reported value, never a fabricated
        // transfer.
        value: node.value ?? 0n,
        callType,
        reverted: node.error !== null || node.revertReason !== null,
        transactionIndex,
      });
    }
    node.calls.forEach((child, childIndex) => walk(child, [...path, childIndex]));
  };
  walk(root, []);
  return frames;
};

// ============================================
// Registry: serial job per (chain, address), capped globally
// ============================================

// At most 2 addresses walk concurrently: each running loop holds one
// long-lived RPC client session and can burst balance reads.
const MAX_CONCURRENT_SCAN_JOBS = 2;

type ScanJobHandle = { abort: boolean; done: Promise<void> };
type QueuedScan = { chainId: number; address: string };

const runningScanJobs = new Map<string, ScanJobHandle>();
const scanQueue: QueuedScan[] = [];

const scanJobKey = (chainId: number, address: string): string =>
  `${chainId}:${address.toLowerCase()}`;

export const isScanJobActive = (chainId: number, address: string): boolean =>
  runningScanJobs.has(scanJobKey(chainId, address));

const removeFromScanQueue = (chainId: number, address: string): void => {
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
// DB row helpers
// ============================================

export const getScanJobRow = async (
  chainId: number,
  address: string,
): Promise<AddressScanJobRecord | null> => {
  const rows = await db
    .select()
    .from(addressScanJobs)
    .where(
      and(eq(addressScanJobs.chainId, chainId), eq(addressScanJobs.address, address.toLowerCase())),
    )
    .limit(1);
  return rows[0] ?? null;
};

export const getScanFindings = async (
  chainId: number,
  address: string,
  { limit = 500 }: { limit?: number } = {},
): Promise<AddressScanFindingRecord[]> =>
  db
    .select()
    .from(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    )
    // Total order, newest block first (txHash desc breaks ties inside a
    // block): a bounded read is only deterministic with one. Callers
    // hydrate these rows into full envelopes over RPC, so the default
    // bound keeps a long walk's findings from costing one hydrate per row
    // on every read.
    .orderBy(desc(addressScanFindings.blockNumber), desc(addressScanFindings.txHash))
    .limit(limit);

type ScanJobUpdate = Partial<{
  cursorBlock: bigint;
  txsFound: number;
  status: ScanJobStatus;
  errorMessage: string | null;
  tracesSupported: boolean | null;
  tracesRecorded: number;
}>;

// Loop writes are compare-and-set on status = 'running' whenever the loop
// must not clobber a row a concurrent pause/force-replace/delete already
// moved out of 'running' (a stale draining loop then no-ops instead of
// writing its cursor into a replacement job row).
const updateScanJobRow = async (
  chainId: number,
  address: string,
  updates: ScanJobUpdate,
  options?: { onlyIfRunning?: boolean },
): Promise<void> => {
  const conditions = [
    eq(addressScanJobs.chainId, chainId),
    eq(addressScanJobs.address, address.toLowerCase()),
  ];
  if (options?.onlyIfRunning) conditions.push(eq(addressScanJobs.status, 'running'));
  await db
    .update(addressScanJobs)
    .set({ ...updates, updatedAt: new Date() })
    .where(and(...conditions));
};

// The ONE close-out for a failed walk, shared by the walk's own failure
// branches and the loop's outer rejection handler: the row flips to
// 'error' with the message, guarded by onlyIfRunning so a pause /
// force-replace / delete that already moved the row keeps its own
// lifecycle. Without the outer handler a throw anywhere after the running
// flip (RPC client, learned stride, baseline read, completion writes)
// left the row 'running' forever — the UI polled a job that never ended.
const failScanJob = async (chainId: number, address: string, err: unknown): Promise<void> => {
  const message = errorMessage(err);
  logger.error({ err, chainId, address, message }, 'Address scan job errored');
  await updateScanJobRow(
    chainId,
    address,
    { status: 'error', errorMessage: message },
    { onlyIfRunning: true },
  );
};

const countFindings = async (chainId: number, address: string): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    );
  return sqlCountTotal(rows);
};

// Live count of recorded internal-tx rows — same idiom as countFindings;
// tracesRecorded on the job row is always a fresh count, never an
// increment (force-replace resets ride on the row rewrite).
const countInternalTxs = async (chainId: number, address: string): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(addressScanInternalTxs)
    .where(
      and(
        eq(addressScanInternalTxs.chainId, chainId),
        eq(addressScanInternalTxs.address, address.toLowerCase()),
      ),
    );
  return sqlCountTotal(rows);
};

// DB handle a multi-statement write group runs on. DuckDB transactions are
// per-connection: a statement issued on the module-level `db` inside a
// db.transaction callback runs OUTSIDE the transaction, so every helper a
// transaction body uses takes the handle to run on (default: the module
// handle).
type ScanWriteHandle = Pick<typeof db, 'delete' | 'insert'>;

const deleteFindings = async (
  chainId: number,
  address: string,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .delete(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    );
};

// Internal-tx rows share the findings' (chain, address) key prefix, so
// force-replace and job deletion remove them alongside findings.
const deleteInternalTxs = async (
  chainId: number,
  address: string,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .delete(addressScanInternalTxs)
    .where(
      and(
        eq(addressScanInternalTxs.chainId, chainId),
        eq(addressScanInternalTxs.address, address.toLowerCase()),
      ),
    );
};

const persistFindings = async (
  chainId: number,
  address: string,
  txs: readonly DiscoveredTransaction[],
): Promise<void> => {
  if (txs.length === 0) return;
  const rows = txs.map(tx => ({
    chainId,
    address: address.toLowerCase(),
    txHash: tx.hash.toLowerCase() as `0x${string}`,
    blockNumber: tx.blockNumber,
  }));
  await db
    .insert(addressScanFindings)
    .values(rows)
    .onConflictDoNothing({
      target: [
        addressScanFindings.chainId,
        addressScanFindings.address,
        addressScanFindings.txHash,
      ],
    });
};

// ============================================
// Findings hydration (read path)
// ============================================

// Transaction envelopes are immutable, so a hydrated finding serves
// forever — the infinite TTL never expires (`now() > Infinity` is false)
// and the LRU only bounds memory. The walk pre-populates this cache as it
// scans change blocks; read-time misses fill via RPC once.
const hydratedTransactions = createTtlLruCache<DiscoveredTransaction>({
  ttlMs: Number.POSITIVE_INFINITY,
  maxEntries: 1000,
});

export const rememberHydratedTransactions = (txs: readonly DiscoveredTransaction[]): void => {
  for (const tx of txs) {
    hydratedTransactions.set(tx.hash.toLowerCase(), tx);
  }
};

export const clearHydratedTransactionCache = (): void => {
  hydratedTransactions.clear();
};

/**
 * Hydrate persisted finding rows (hash + block number only, per the
 * pinned storage contract) into full DiscoveredTransaction envelopes via
 * immutable RPC data, serving from the LRU where possible. Throws on
 * provider failure — callers degrade gracefully rather than serve
 * fabricated fields.
 */
export const hydrateFindings = async (
  chainId: number,
  address: string,
  findings: readonly AddressScanFindingRecord[],
): Promise<DiscoveredTransaction[]> => {
  if (findings.length === 0) return [];
  const client = await rpcManager.getClient(chainId);
  const out: DiscoveredTransaction[] = [];
  let cacheMisses = 0;
  for (const finding of findings) {
    const key = finding.txHash.toLowerCase();
    const cached = hydratedTransactions.get(key);
    if (cached) {
      out.push(cached);
      continue;
    }
    cacheMisses++;
    const tx = await client.getTransaction({ hash: key as `0x${string}` });
    const block = await client.getBlock({ blockNumber: tx.blockNumber });
    const hydrated: DiscoveredTransaction = {
      hash: tx.hash,
      blockNumber: tx.blockNumber ?? BigInt(finding.blockNumber),
      fromAddress: tx.from,
      toAddress: tx.to ?? '',
      value: tx.value.toString(),
      timestamp: new Date(Number(block.timestamp) * 1000).toISOString(),
      // Same selector derivation as scanBlockForAddressTransactions: a
      // creation's input is init code, never a selector (viem types tx.to
      // as 0x-string | null — null is the creation case).
      selector: tx.to == null ? null : selectorOf(tx.input),
    };
    rememberHydratedTransactions([hydrated]);
    out.push(hydrated);
  }
  logger.debug(
    { chainId, address, findings: findings.length, cacheMisses },
    'Hydrated deep-scan findings',
  );
  return out;
};

// ============================================
// Internal transactions (read path)
// ============================================

/** One recorded internal call — the pinned GET internal-transactions row. */
export type InternalTransactionDto = {
  transactionHash: `0x${string}`;
  blockNumber: number;
  from: string;
  to: string;
  /** Exact wei, decimal string (bigint-exact across JSON). */
  value: string;
  /** call/callcode/delegatecall/staticcall, lowercase. */
  callType: string;
  reverted: boolean;
  /** Depth-joined child-index path from the traced root ('0', '0.1', ...). */
  tracePath: string;
  /** ISO-8601 UTC. */
  timestamp: string;
};

export type InternalTransactionsPage = {
  transactions: InternalTransactionDto[];
  total: number;
  offset: number;
  limit: number;
};

/**
 * Recorded internal transactions for the address, newest-first
 * (blockNumber desc, then transactionIndex desc — both stored on the
 * row for exactly this ordering). An unknown address, or one whose walk
 * never opted into tracing, is NOT an error: empty list, total 0.
 */
export const listInternalTransactions = async (
  chainId: number,
  address: string,
  pagination: { offset: number; limit: number },
): Promise<InternalTransactionsPage> => {
  const where = and(
    eq(addressScanInternalTxs.chainId, chainId),
    eq(addressScanInternalTxs.address, address.toLowerCase()),
  );
  const rows = await db
    .select()
    .from(addressScanInternalTxs)
    .where(where)
    .orderBy(
      desc(addressScanInternalTxs.blockNumber),
      desc(addressScanInternalTxs.transactionIndex),
    )
    .limit(pagination.limit)
    .offset(pagination.offset);
  const countRows = await db
    .select({ value: count() })
    .from(addressScanInternalTxs)
    .where(where);
  return {
    transactions: rows.map(row => ({
      transactionHash: row.txHash,
      blockNumber: Number(row.blockNumber),
      from: row.fromAddress,
      to: row.toAddress,
      value: row.value.toString(),
      callType: row.callType,
      reverted: row.reverted,
      tracePath: row.tracePath,
      // Naive-UTC string → ISO via dbTime (never machine-local); epoch
      // only keeps the mapping total — the column is notNull.
      timestamp: toIsoTimestamp(row.blockTimestamp) ?? new Date(0).toISOString(),
    })),
    total: sqlCountTotal(countRows),
    offset: pagination.offset,
    limit: pagination.limit,
  };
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

// ============================================
// Internal-transaction tracing (change blocks)
// ============================================

// ~4 parallel debug_traceTransaction calls keeps the pool polite against
// public RPCs while a block's txs trace in batches (same bound as the
// browser-side internal-tx tab).
const TRACE_CONCURRENCY = 4;

// The block slice the tracer needs: the walk already fetched the block
// with includeTransactions — the hash is the trace key and the array
// position is the transactionIndex the API orders by.
type TraceableBlock = {
  number: bigint;
  timestamp: bigint;
  transactions: readonly { hash: `0x${string}` }[];
};

type TraceBlockOutcome = 'traced' | 'unsupported';

/**
 * Trace EVERY transaction of a change block — internal calls can live in
 * txs that never touch the scanned address top-level, so the address's
 * own txs are not enough — and persist the frames that involve the
 * address. Never throws to the walk:
 * - a provider without debug_traceTransaction reports 'unsupported'
 *   (isTraceUnsupportedError); the caller marks tracesSupported=false on
 *   the job row once and skips all further tracing this loop;
 * - any other per-tx failure logs a warning and skips just that tx.
 * Rows land with onConflictDoNothing on the composite PK: a walk resumed
 * after a crash between the row write and the cursor checkpoint
 * re-traces the same block without duplicating rows.
 */
const traceBlockInternalTransactions = async (
  chainId: number,
  address: string,
  client: PublicClient,
  block: TraceableBlock,
): Promise<TraceBlockOutcome> => {
  const rows: NewAddressScanInternalTx[] = [];
  const blockTimestamp = new Date(Number(block.timestamp) * 1000);
  let unsupported = false;

  // Bounded-concurrency pool with lazy dispatch: an unsupported verdict
  // stops NEW work; requests already in flight still settle (their
  // successes, if any, persist below — real rows are never dropped).
  await runBoundedPool(
    block.transactions,
    TRACE_CONCURRENCY,
    async (tx, index) => {
      try {
        // viem's typed client.request has no debug namespace; the narrow
        // cast lives in util/callTraceRpc (clientRequest) — same route
        // as the Call Trace card, over this walk's already-held client.
        const raw = await clientRequest(client, {
          method: 'debug_traceTransaction',
          params: [tx.hash, { tracer: 'callTracer' }],
        });
        const root = normalizeCallTrace(raw);
        if (root !== null) {
          for (const frame of flattenTraceFramesForAddress(root, address, index)) {
            rows.push({
              chainId,
              address: address.toLowerCase(),
              txHash: tx.hash.toLowerCase() as `0x${string}`,
              tracePath: frame.tracePath,
              blockNumber: block.number,
              transactionIndex: frame.transactionIndex,
              fromAddress: frame.from as `0x${string}`,
              toAddress: frame.to as `0x${string}`,
              value: frame.value,
              callType: frame.callType,
              reverted: frame.reverted,
              blockTimestamp,
            });
          }
        }
      } catch (err) {
        if (isTraceUnsupportedError(err)) {
          unsupported = true;
          return;
        }
        logger.warn(
          { err, chainId, address, hash: tx.hash },
          'debug_traceTransaction failed; skipping trace for this transaction',
        );
      }
    },
    { shouldStop: () => unsupported },
  );

  if (rows.length > 0) {
    await db
      .insert(addressScanInternalTxs)
      .values(rows)
      .onConflictDoNothing({
        target: [
          addressScanInternalTxs.chainId,
          addressScanInternalTxs.address,
          addressScanInternalTxs.txHash,
          addressScanInternalTxs.tracePath,
        ],
      });
  }
  return unsupported ? 'unsupported' : 'traced';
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

// ============================================
// Job lifecycle operations (route surface)
// ============================================

export type CreateScanJobResult =
  | { outcome: 'created'; job: AddressScanJobRecord; started: Promise<void> | null }
  | { outcome: 'idempotent'; job: AddressScanJobRecord; started: Promise<void> | null }
  | { outcome: 'conflict'; message: string };

/**
 * POST /scan semantics: resolve tag bounds ONCE against the chain, then
 * create / return-idempotent / conflict / force-replace. includeTraces
 * persists as tracesRequested on create AND on force-replace (a reset
 * walk re-asks the provider; tracesSupported drops back to unprobed and
 * recorded rows are wiped with the findings); the idempotent path leaves
 * the stored row alone. `started` is the background walk's completion
 * promise when this call started (or restarted) a loop, null when the
 * job queued or no loop was needed — routes ignore it, tests await it
 * for deterministic runs.
 */
const persistScanJobRow = async (
  values: typeof addressScanJobs.$inferInsert,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .insert(addressScanJobs)
    .values(values)
    .onConflictDoUpdate({
      target: [addressScanJobs.chainId, addressScanJobs.address],
      set: {
        fromBlock: values.fromBlock,
        toBlock: values.toBlock,
        cursorBlock: values.cursorBlock,
        status: values.status,
        txsFound: values.txsFound,
        tracesRequested: values.tracesRequested,
        tracesSupported: values.tracesSupported,
        tracesRecorded: values.tracesRecorded,
        errorMessage: values.errorMessage,
        updatedAt: values.updatedAt,
      },
    });
};

export const createOrReplaceScanJob = async (
  chainId: number,
  address: string,
  input: {
    fromBlock: ScanBoundInput;
    toBlock: ScanBoundInput;
    force: boolean;
    includeTraces: boolean;
  },
): Promise<
  | { ok: true; result: CreateScanJobResult }
  | { ok: false; error: 'invalid_bounds'; message: string }
> => {
  const client = await rpcManager.getClient(chainId);
  const resolved = await resolveScanBounds(client, input);
  if (!resolved.ok) return { ok: false, error: 'invalid_bounds', message: resolved.message };
  const { fromBlock, toBlock } = resolved;

  const existing = await getScanJobRow(chainId, address);
  const decision = decideScanJobCreation(
    existing ? { fromBlock: Number(existing.fromBlock), toBlock: Number(existing.toBlock) } : null,
    { fromBlock, toBlock },
    input.force,
  );

  if (decision.action === 'conflict') {
    return { ok: true, result: { outcome: 'conflict', message: decision.message } };
  }

  if (decision.action === 'idempotent' && existing) {
    // POST = "ensure this scan is running with these bounds": an errored
    // or never-started job restarts from its checkpoint (the recovery
    // path after provider errors and after restart reconciliation). A
    // paused job is left alone — that is what /resume is for.
    if (
      (existing.status === 'pending' || existing.status === 'error') &&
      !isScanJobActive(chainId, address)
    ) {
      ensureScanRunning(chainId, address);
      const handle = runningScanJobs.get(scanJobKey(chainId, address));
      return {
        ok: true,
        result: { outcome: 'idempotent', job: existing, started: handle?.done ?? null },
      };
    }
    return { ok: true, result: { outcome: 'idempotent', job: existing, started: null } };
  }

  // create or force-replace: bounds are (re)written and progress resets.
  if (decision.action === 'replace') {
    // Stop any live loop walking the old bounds; its remaining writes are
    // compare-and-set on 'running' and the replacement row is 'pending',
    // so the draining loop cannot clobber it.
    const handle = runningScanJobs.get(scanJobKey(chainId, address));
    if (handle) handle.abort = true;
    removeFromScanQueue(chainId, address);
  }

  const values = {
    chainId,
    address: address.toLowerCase(),
    fromBlock: BigInt(fromBlock),
    toBlock: BigInt(toBlock),
    cursorBlock: BigInt(initialCursorBlock(fromBlock)),
    status: 'pending',
    txsFound: 0,
    tracesRequested: input.includeTraces,
    // Fresh walk, fresh probe: an unsupported verdict from the previous
    // walk must not silently suppress tracing on a new provider.
    tracesSupported: null,
    tracesRecorded: 0,
    errorMessage: null,
    updatedAt: new Date(),
  };
  // The reset group — findings, internal-tx rows and the job row — is ONE
  // transaction: a failure part-way through would leave a job row whose
  // findings/traces are already gone (a 'complete'-looking job over an
  // empty findings table). DB statements only inside — never an RPC call
  // (DuckDB single-writer; the transaction holds the connection).
  if (decision.action === 'replace') {
    await db.transaction(async tx => {
      await deleteFindings(chainId, address, tx);
      await deleteInternalTxs(chainId, address, tx);
      await persistScanJobRow(values, tx);
    });
  } else {
    await persistScanJobRow(values);
  }

  const job = await getScanJobRow(chainId, address);
  if (!job) return { ok: false, error: 'invalid_bounds', message: 'Failed to persist scan job' };

  // 202-async start: the route returns this row immediately; the loop
  // walks in the background (queued behind the cap if needed).
  ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, result: { outcome: 'created', job, started: handle?.done ?? null } };
};

/**
 * Pause: flags the live loop; the loop itself writes 'paused' (with the
 * last checkpointed cursor) as soon as the current segment settles.
 * Returns false when no live loop exists for the address.
 */
export const pauseScanJob = (chainId: number, address: string): boolean => {
  const key = scanJobKey(chainId, address);
  // A queued follow-up start must not resurrect the job after the pause.
  removeFromScanQueue(chainId, address);
  const handle = runningScanJobs.get(key);
  if (!handle) return false;
  handle.abort = true;
  return true;
};

export type ResumeScanJobResult =
  | { ok: true; job: AddressScanJobRecord; started: Promise<void> | null }
  | { ok: false; message: string };

/**
 * Resume a paused job from its checkpointed cursor. Only 'paused' rows
 * resume — errored jobs recover by re-POSTing the same bounds (keeps the
 * pinned 400-on-not-paused contract), complete/pending/running rows are
 * state errors.
 */
export const resumeScanJob = async (
  chainId: number,
  address: string,
): Promise<ResumeScanJobResult> => {
  const row = await getScanJobRow(chainId, address);
  if (!row) return { ok: false, message: 'No scan job exists for this address' };
  if (row.status !== 'paused') {
    return { ok: false, message: `Scan job is not paused (status: ${row.status})` };
  }
  if (isScanJobActive(chainId, address)) {
    return { ok: false, message: 'A scan loop is already active for this address' };
  }
  await updateScanJobRow(chainId, address, { status: 'pending', errorMessage: null });
  const updated = await getScanJobRow(chainId, address);
  if (!updated) return { ok: false, message: 'Scan job disappeared during resume' };
  ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, job: updated, started: handle?.done ?? null };
};

export type CatchupScanJobResult =
  | { ok: true; job: AddressScanJobRecord; started: Promise<void> | null }
  | { ok: false; error: 'no_scan_job' }
  | { ok: false; error: 'invalid_state' | 'already_caught_up'; message: string };

/**
 * POST /scan/catchup semantics: extend a settled walk's toBlock to the
 * CURRENT chain head without losing cursor progress or findings. The
 * head is resolved ONCE through the same tag-bounds resolver creation
 * uses for toBlock:'latest'. The extension is compare-and-set on the
 * observed (status, toBlock) — a concurrent force-replace/delete keeps
 * its own lifecycle instead of being clobbered (the same discipline as
 * the walk loop's running flip). Status transitions: 'complete' →
 * 'pending' (requeued through the same start path a same-bounds restart
 * uses), everything else keeps its status until an explicit
 * pause/resume/re-POST moves it.
 */
export const catchupScanJob = async (
  chainId: number,
  address: string,
): Promise<CatchupScanJobResult> => {
  const row = await getScanJobRow(chainId, address);
  if (!row) return { ok: false, error: 'no_scan_job' };

  const client = await rpcManager.getClient(chainId);
  // fromBlock 0 can never exceed the head, so this resolver call cannot
  // fail — only its resolved toBlock (the current head) is consumed.
  const resolved = await resolveScanBounds(client, { fromBlock: 0, toBlock: 'latest' });
  if (!resolved.ok) {
    throw new Error(`Failed to resolve chain head: ${resolved.message}`);
  }

  const status: ScanJobStatus = isScanJobStatus(row.status) ? row.status : 'error';
  const plan = planCatchup({ status, toBlock: Number(row.toBlock) }, resolved.toBlock);
  if (plan.action === 'invalid-state') {
    return { ok: false, error: 'invalid_state', message: plan.message };
  }
  if (plan.action === 'already-caught-up') {
    return { ok: false, error: 'already_caught_up', message: 'Scan is already at the chain head' };
  }

  const nextStatus: ScanJobStatus = status === 'complete' ? 'pending' : status;
  // Drop any queued start for this key BEFORE mutating the row: a pump
  // firing between the CAS and the requeue below could otherwise start a
  // loop against the pre-extension snapshot (which then self-aborts on
  // the bounds re-check, stranding a 'running' row). Same discipline as
  // force-replace.
  removeFromScanQueue(chainId, address);
  await db
    .update(addressScanJobs)
    .set({ toBlock: BigInt(plan.toBlock), status: nextStatus, updatedAt: new Date() })
    .where(
      and(
        eq(addressScanJobs.chainId, chainId),
        eq(addressScanJobs.address, address.toLowerCase()),
        eq(addressScanJobs.status, status),
        eq(addressScanJobs.toBlock, row.toBlock),
      ),
    );

  const updated = await getScanJobRow(chainId, address);
  if (!updated) return { ok: false, error: 'no_scan_job' };
  if (Number(updated.toBlock) !== plan.toBlock) {
    // The row moved underneath (force-replace/delete raced the CAS) and
    // this attempt changed nothing — an honest retryable refusal, never
    // a silent clobber.
    return {
      ok: false,
      error: 'invalid_state',
      message: 'Scan job changed concurrently — retry the catch-up',
    };
  }

  // complete→pending requeue: same start path as a same-bounds restart
  // (immediate loop start, or queued behind the concurrency cap). A
  // 'pending' row that was already queued is untouched by the guard; a
  // stranded one gets its missing start. paused/error stay settled.
  if (nextStatus === 'pending') ensureScanRunning(chainId, address);
  const handle = runningScanJobs.get(scanJobKey(chainId, address));
  return { ok: true, job: updated, started: handle?.done ?? null };
};

/**
 * DELETE: idempotent. Stops any live loop, removes queued starts, then
 * deletes the job row AND its findings AND its internal-tx rows.
 */
export const deleteScanJob = async (chainId: number, address: string): Promise<void> => {
  const key = scanJobKey(chainId, address);
  removeFromScanQueue(chainId, address);
  const handle = runningScanJobs.get(key);
  if (handle) handle.abort = true;
  // Findings, internal txs and the job row are ONE unit: a failure (or a
  // crash) part-way through would orphan findings/traces under a deleted
  // job or leave a job whose findings are gone. DB statements only inside —
  // never an RPC call.
  await db.transaction(async tx => {
    await deleteFindings(chainId, address, tx);
    await deleteInternalTxs(chainId, address, tx);
    await tx
      .delete(addressScanJobs)
      .where(
        and(eq(addressScanJobs.chainId, chainId), eq(addressScanJobs.address, address.toLowerCase())),
      );
  });
};

/**
 * Rows stranded in 'running' by a dead process can never recover on
 * their own (the in-memory loop died with the process; resume only
 * accepts 'paused'). Flip them to 'error' with a resume hint, mirroring
 * EventIndexingService.reconcileInterruptedRanges. Idempotent by
 * construction. Startup wiring lives in api-app.ts.
 *
 * EVERY 'running' row flips (the same rule as
 * reconcileInterruptedRanges — see util/interruptedRow): the booting
 * process holds DuckDB's single-writer lock, so no peer can be walking a
 * row it finds at boot. The old freshness window existed for the removed
 * Vite-bridge topology and only stranded rows across fast restarts.
 */
export const reconcileInterruptedAddressScans = async (): Promise<void> => {
  await db
    .update(addressScanJobs)
    .set({
      status: 'error',
      errorMessage: INTERRUPTED_BY_RESTART_MESSAGE,
      updatedAt: new Date(),
    })
    // Unconditional: a row still 'running' at boot cannot belong to this
    // process (the single-writer lock is held for the whole boot).
    .where(eq(addressScanJobs.status, 'running'));
};
