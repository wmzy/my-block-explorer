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

// The engine overview above describes the whole service; the implementation
// lives in ./addressScan — one unit per module. This file is the public
// entry (routes, api-app): it only re-exports the surface so every importer
// keeps the same path.
export type {
  ScanJobStatus,
  ScanBoundTag,
  ScanBoundInput,
  ScanBodyValidation,
  ScanJobDecision,
  ScanCatchupPlan,
  ScanJobDto,
} from './addressScan/scanModel';
export {
  isScanJobStatus,
  validateScanJobBody,
  resolveScanBounds,
  decideScanJobCreation,
  planCatchup,
  initialCursorBlock,
  computeBlocksWalked,
  computeBlocksTotal,
  deriveScanCoverage,
  toScanJobDto,
} from './addressScan/scanModel';
export type { FlattenedTraceFrame } from './addressScan/traceFrames';
export { flattenTraceFramesForAddress } from './addressScan/traceFrames';
export { isScanJobActive, ensureScanRunning } from './addressScan/scanWalk';
export { getScanJobRow, getScanFindings, reconcileInterruptedAddressScans } from './addressScan/scanStore';
export type {
  InternalTransactionDto,
  InternalTransactionsPage,
} from './addressScan/scanRead';
export {
  rememberHydratedTransactions,
  clearHydratedTransactionCache,
  hydrateFindings,
  listInternalTransactions,
} from './addressScan/scanRead';
export type {
  CreateScanJobResult,
  ResumeScanJobResult,
  CatchupScanJobResult,
} from './addressScan/scanJobs';
export {
  createOrReplaceScanJob,
  pauseScanJob,
  resumeScanJob,
  catchupScanJob,
  deleteScanJob,
} from './addressScan/scanJobs';
