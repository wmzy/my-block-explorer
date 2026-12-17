import { db } from '../../database/init';
import { addressScanInternalTxs, type NewAddressScanInternalTx } from '../../database/schema';
// Trace reuse: the same pure normalizer the frontend Call Trace card and
// internal-tx tab use (util/traceFormat) — never a reimplementation.
import {
  clientRequest,
  isTraceUnsupportedError,
  normalizeCallTrace,
} from '../../util/traceFormat';
// Shared-cursor bounded pool (import-free leaf) for the trace fan-out.
import { runBoundedPool } from '../../util/boundedPool';
import { createLogger } from '../../server/logger';
import type { PublicClient } from 'viem';
import { flattenTraceFramesForAddress } from './traceFrames';

const logger = createLogger('address-scan-service');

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
export const traceBlockInternalTransactions = async (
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
