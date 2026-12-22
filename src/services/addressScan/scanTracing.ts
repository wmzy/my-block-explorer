import { db } from '../../database/init';
import { addressScanInternalTxs, type NewAddressScanInternalTx } from '../../database/schema';
import {
  clientRequest,
  isTraceUnsupportedError,
  normalizeCallTrace,
} from '../../util/traceFormat';
import { runBoundedPool } from '../../util/boundedPool';
import { createLogger } from '../../server/logger';
import type { PublicClient } from 'viem';
import { flattenTraceFramesForAddress } from './traceFrames';

const logger = createLogger('address-scan-service');

const TRACE_CONCURRENCY = 4;

type TraceableBlock = {
  number: bigint;
  timestamp: bigint;
  transactions: readonly { hash: `0x${string}` }[];
};

type TraceBlockOutcome = 'traced' | 'unsupported';

export const traceBlockInternalTransactions = async (
  chainId: number,
  address: string,
  client: PublicClient,
  block: TraceableBlock,
): Promise<TraceBlockOutcome> => {
  const rows: NewAddressScanInternalTx[] = [];
  const blockTimestamp = new Date(Number(block.timestamp) * 1000);
  let unsupported = false;

  await runBoundedPool(
    block.transactions,
    TRACE_CONCURRENCY,
    async (tx, index) => {
      try {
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
