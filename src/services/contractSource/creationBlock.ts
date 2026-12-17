import { rpcManager } from '../RpcManager';
import { createRetryableRpcCall } from '../../util/errorHandler';
import { createLogger } from '../../server/logger';
import { addressEquals, checksumAddress, codeVerdict } from '../../util/address';
// Backend graph rule: clientRequest comes from the dependency-free leaf
// (traceFormat), never from util/callTraceRpc (browser client factory —
// see the AddressScanService import note for the full rationale).
import { clientRequest } from '../../util/traceFormat';
import type { Address } from 'viem';
import { analyzeRpcError, shouldRetryRpcError } from '../../util/rpcErrorHandler';
import type { ContractCreationInfo } from './types';

const logger = createLogger('contract-source-service');

export type CallTracerCall = {
  type: string;
  to?: string;
  calls?: CallTracerCall[];
};

// Binary-search for the contract's creation block number
export async function findContractCreationBlock(
  chainId: number,
  address: Address,
): Promise<number | null> {
  const client = await rpcManager.getClient(chainId);
  if (!client) {
    throw new Error(`No RPC client available for chain ${chainId}`);
  }

  try {
    // Get the current latest block number
    const getLatestBlock = createRetryableRpcCall(async () => {
      return await client.getBlockNumber();
    }, chainId);

    const latestBlockNumber = await getLatestBlock();

    // Adjust the search range dynamically
    // Based on testing, widen the initial range to cover more history
    const searchRange = 20000000n; // search the most recent 20 million blocks first
    let left = latestBlockNumber > searchRange ? latestBlockNumber - searchRange : 0n;
    let right = latestBlockNumber;
    let creationBlock: number | null = null;

    // If the range is still large, first check the contract at the earliest block
    if (left > 1000000n) {
      logger.info({ earlyBlock: Number(left) }, 'Checking if contract exists at early block');
      const earlyCode = createRetryableRpcCall(async () => {
        return await client.getCode({
          address,
          blockNumber: left,
        });
      }, chainId);

      const earlyCodeResult = await earlyCode();
      const hasEarlyCode =
        earlyCodeResult && earlyCodeResult !== '0x' && earlyCodeResult.length > 2;

      if (hasEarlyCode) {
        logger.info(
          { block: Number(left) },
          'Contract already exists at block, expanding search range',
        );
        // Present already at the search start: widen the range further
        // RPC testing shows blocks below 10M fail, so cap the range
        const maxSafeRange = 50000000n; // search at most 50 million blocks
        const expandedRange = Math.min(Number(maxSafeRange), Number(latestBlockNumber));
        left = latestBlockNumber - BigInt(expandedRange);
        logger.info(
          { expandedRange, left: Number(left), right: Number(right) },
          'Expanded search range',
        );
      }
    }

    logger.info(
      { address, left: left.toString(), right: right.toString() },
      'Starting binary search for contract creation',
    );

    // Binary search
    let iterations = 0;
    while (left <= right) {
      iterations++;
      const mid = (left + right) / 2n;
      const midNumber = Number(mid);

      logger.info(
        { iterations, midNumber, left: left.toString(), right: right.toString() },
        'Binary search iteration',
      );

      try {
        // Check whether the contract exists at block mid
        const getCode = createRetryableRpcCall(async () => {
          return await client.getCode({
            address,
            blockNumber: mid,
          });
        }, chainId);

        const code = await getCode();
        const hasCode = codeVerdict(code) !== 'eoa';

        logger.info({ midNumber, hasCode }, 'Block check result');

        if (hasCode) {
          // Contract exists: creation block is at or before mid
          creationBlock = midNumber;
          right = mid - 1n;
          logger.info(
            { midNumber, left: left.toString(), right: right.toString() },
            'Contract exists at block, searching earlier',
          );
        } else {
          // Contract absent: creation block is after mid
          left = mid + 1n;
          logger.info(
            { midNumber, left: left.toString(), right: right.toString() },
            `Contract doesn't exist at block, searching later`,
          );
        }
      } catch (error) {
        logger.error({ err: error, midNumber }, 'Error checking block');

        // Analyze the RPC error for detailed feedback
        const rpcClient = await rpcManager.getClient(chainId);
        const rpcUrl = rpcClient.transport?.url ?? 'unknown';

        const errorDetails = analyzeRpcError(error, {
          blockNumber: midNumber,
          contractAddress: address,
          rpcUrl,
          chainId,
        });

        logger.info(
          {
            error: errorDetails.error,
            suggestion: errorDetails.suggestion,
            retryable: errorDetails.retryable,
            castCommand: errorDetails.castCommand,
          },
          'RPC error analysis',
        );

        // Retryable errors are logged, but the search continues
        if (shouldRetryRpcError(errorDetails)) {
          logger.info('Error is retryable, continuing search');
        } else {
          logger.info('Error is not retryable, may affect search accuracy');
        }

        // Either way, assume absence at this block and search right
        logger.info(`Due to error, assuming contract doesn't exist and searching later`);
        left = mid + 1n;
      }

      // Guard against infinite loops while allowing wide ranges
      if (right - left > 50000000n) {
        logger.warn('Binary search range too large (>50M blocks), stopping');
        break;
      }

      // Stop after more than 30 iterations
      if (iterations > 30) {
        logger.warn('Binary search iterations exceeded limit, stopping');
        break;
      }

      // Check whether search space remains
      if (left > right) {
        logger.info(
          { left: left.toString(), right: right.toString() },
          'Search space exhausted, stopping search',
        );
        break;
      }
    }

    logger.info({ iterations, creationBlock }, 'Binary search completed');
    logger.info({ creationBlock }, 'Final result');

    if (creationBlock !== null && creationBlock > 0) {
      logger.info({ creationBlock }, 'Found contract creation block');

      // Verify the found creation block is correct. Block 0 has no
      // predecessor — the genesis state IS its creation — so the
      // previous-block probe is skipped there: `0 - 1` would send the
      // invalid block tag -1 to the provider (a rejected, retried call).
      logger.info({ creationBlock }, 'Verifying creation block');
      try {
        // Check the contract is absent in the previous block
        const prevCode = createRetryableRpcCall(async () => {
          return await client.getCode({
            address,
            blockNumber: BigInt(creationBlock - 1),
          });
        }, chainId);

        const prevCodeResult = await prevCode();
        const hasPrevCode =
          prevCodeResult && prevCodeResult !== '0x' && prevCodeResult.length > 2;

        logger.info({ block: creationBlock - 1, hasPrevCode }, 'Previous block check result');

        if (hasPrevCode) {
          logger.warn(
            'Contract already exists in previous block, may not be the true creation block',
          );
        }
      } catch (error) {
        logger.info({ err: error }, 'Could not verify previous block');
      }
    }

    return creationBlock;
  } catch (error) {
    logger.error({ err: error }, 'Error in binary search');
    return null;
  }
}

// Find the contract creation transaction in a given block
export async function findContractCreationTransaction(
  chainId: number,
  contractAddress: Address,
  blockNumber: number,
): Promise<ContractCreationInfo | null> {
  const client = await rpcManager.getClient(chainId);
  if (!client) {
    throw new Error(`No RPC client available for chain ${chainId}`);
  }

  try {
    // Fetch the block
    const getBlock = createRetryableRpcCall(async () => {
      return await client.getBlock({
        blockNumber: BigInt(blockNumber),
        includeTransactions: true,
      });
    }, chainId);

    const block = await getBlock();

    if (!block?.transactions) {
      return null;
    }

    logger.info(
      { txCount: block.transactions.length, blockNumber, contractAddress },
      'Searching transactions in block for contract creation',
    );

    // Walk every transaction in the block
    for (let i = 0; i < block.transactions.length; i++) {
      const tx = block.transactions[i];
      if (typeof tx === 'string') continue;

      logger.info(
        {
          index: i + 1,
          total: block.transactions.length,
          txHash: tx.hash,
          from: tx.from,
          to: tx.to,
        },
        'Checking transaction',
      );

      try {
        // Receipt fetch shared by both branches below: a creation tx
        // checks the receipt's contractAddress, any other tx scans its
        // logs (and, on a hit, its trace). Defined after the
        // typeof-tx string guard at the loop top, so tx.hash is real.
        const getReceipt = createRetryableRpcCall(async () => {
          return await client.getTransactionReceipt({ hash: tx.hash });
        }, chainId);
        // Every confirmation path below reports the same summary row
        // for this tx — one literal instead of three copies.
        const found = (receipt: Awaited<ReturnType<typeof getReceipt>>) => ({
          txHash: tx.hash,
          blockNumber: Number(block.number),
          creator: tx.from,
          timestamp: Number(block.timestamp),
          gasUsed: receipt.gasUsed,
          gasPrice: tx.gasPrice ?? 0n,
        });

        // Contract creation tx: to is null or undefined
        if (tx.to === null || tx.to === undefined) {
          logger.info({ txHash: tx.hash }, 'Found contract creation tx');

          const receipt = await getReceipt();
          logger.info(
            { contractAddress: receipt.contractAddress?.toLowerCase() },
            'Receipt contract address',
          );

          if (
            receipt?.contractAddress &&
            addressEquals(receipt.contractAddress, contractAddress)
          ) {
            logger.info('Found matching contract creation transaction');
            logger.info(
              { txHash: tx.hash, contractAddress },
              'Contract creation transaction found',
            );

            return found(receipt);
          } else {
            logger.info(
              {
                expected: contractAddress,
                got: receipt.contractAddress ? checksumAddress(receipt.contractAddress) : 'null',
              },
              `Contract address doesn't match`,
            );
          }
        } else {
          // Check whether a factory contract or similar created it
          logger.info('Checking if tx creates contract via factory or internal transaction');

          const receipt = await getReceipt();

          // Method 1: look for events related to our target contract in the tx logs
          const hasContractEvent = receipt.logs.some(log =>
            addressEquals(log.address || '', contractAddress),
          );

          if (hasContractEvent) {
            logger.info({ txHash: tx.hash }, 'Found factory/internal creation');
            logger.info({ contractAddress }, 'Transaction created events for contract');
            return found(receipt);
          }

          // Method 2: check whether a CREATE2 or CREATE opcode created this contract
          logger.info('Checking for internal contract creation via trace');

          try {
            // debug_traceTransaction is a Geth-specific debug method;
            // the narrow cast over this already-held client lives in
            // util/callTraceRpc (clientRequest).
            const trace = (await clientRequest(client, {
              method: 'debug_traceTransaction',
              params: [tx.hash, { tracer: 'callTracer' }],
            })) as CallTracerCall;

            // Recursively inspect all calls in the trace for contract creation
            const findContractCreation = (call: CallTracerCall): boolean => {
              // Check whether this call created the target contract
              if (call.type === 'CREATE' || call.type === 'CREATE2') {
                if (addressEquals(call.to ?? '', contractAddress)) {
                  logger.info(
                    { contractAddress },
                    'Found CREATE/CREATE2 operation creating contract',
                  );
                  return true;
                }
              }

              // Recurse into sub-calls
              if (call.calls && Array.isArray(call.calls)) {
                return call.calls.some(findContractCreation);
              }

              return false;
            };

            if (findContractCreation(trace)) {
              logger.info({ txHash: tx.hash }, 'Found internal contract creation');
              return found(receipt);
            }
          } catch (traceError) {
            logger.info({ err: traceError }, 'debug_traceTransaction not supported or failed');
            // If traces are unsupported, fall through to other methods
          }
        }
      } catch (error) {
        logger.warn({ err: error, txHash: tx.hash }, 'Error processing transaction');

        // Analyze the RPC error
        const rpcClient = await rpcManager.getClient(chainId);
        const rpcUrl = rpcClient.transport?.url ?? 'unknown';

        const errorDetails = analyzeRpcError(error, {
          contractAddress,
          rpcUrl,
          chainId,
        });

        logger.info(
          { error: errorDetails.error, castCommand: errorDetails.castCommand },
          'Transaction check error analysis',
        );

        continue;
      }
    }

    logger.info({ blockNumber }, 'No contract creation transaction found in block');
    return null;
  } catch (error) {
    logger.error({ err: error }, 'Error finding contract creation transaction');
    return null;
  }
}
