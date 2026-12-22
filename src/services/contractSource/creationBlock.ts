import { rpcManager } from '../RpcManager';
import { createRetryableRpcCall } from '../../util/errorHandler';
import { createLogger } from '../../server/logger';
import { addressEquals, checksumAddress, codeVerdict } from '../../util/address';
import { clientRequest } from '../../util/traceFormat';
import type { Address } from 'viem';
import { analyzeRpcError, shouldRetryRpcError } from '../../util/rpcErrorHandler';
import type { ContractCreationInfo } from './types';

const logger = createLogger('contract-source-service');

type CallTracerCall = {
  type: string;
  to?: string;
  calls?: CallTracerCall[];
};

export async function findContractCreationBlock(
  chainId: number,
  address: Address,
): Promise<number | null> {
  const client = await rpcManager.getClient(chainId);
  if (!client) {
    throw new Error(`No RPC client available for chain ${chainId}`);
  }

  try {
    const getLatestBlock = createRetryableRpcCall(async () => {
      return await client.getBlockNumber();
    }, chainId);

    const latestBlockNumber = await getLatestBlock();

    const searchRange = 20000000n;
    let left = latestBlockNumber > searchRange ? latestBlockNumber - searchRange : 0n;
    let right = latestBlockNumber;
    let creationBlock: number | null = null;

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
        const maxSafeRange = 50000000n;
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
          creationBlock = midNumber;
          right = mid - 1n;
          logger.info(
            { midNumber, left: left.toString(), right: right.toString() },
            'Contract exists at block, searching earlier',
          );
        } else {
          left = mid + 1n;
          logger.info(
            { midNumber, left: left.toString(), right: right.toString() },
            `Contract doesn't exist at block, searching later`,
          );
        }
      } catch (error) {
        logger.error({ err: error, midNumber }, 'Error checking block');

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

        if (shouldRetryRpcError(errorDetails)) {
          logger.info('Error is retryable, continuing search');
        } else {
          logger.info('Error is not retryable, may affect search accuracy');
        }

        logger.info(`Due to error, assuming contract doesn't exist and searching later`);
        left = mid + 1n;
      }

      if (right - left > 50000000n) {
        logger.warn('Binary search range too large (>50M blocks), stopping');
        break;
      }

      if (iterations > 30) {
        logger.warn('Binary search iterations exceeded limit, stopping');
        break;
      }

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

      logger.info({ creationBlock }, 'Verifying creation block');
      try {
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
        const getReceipt = createRetryableRpcCall(async () => {
          return await client.getTransactionReceipt({ hash: tx.hash });
        }, chainId);
        const found = (receipt: Awaited<ReturnType<typeof getReceipt>>) => ({
          txHash: tx.hash,
          blockNumber: Number(block.number),
          creator: tx.from,
          timestamp: Number(block.timestamp),
          gasUsed: receipt.gasUsed,
          gasPrice: tx.gasPrice ?? 0n,
        });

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
          logger.info('Checking if tx creates contract via factory or internal transaction');

          const receipt = await getReceipt();

          const hasContractEvent = receipt.logs.some(log =>
            addressEquals(log.address || '', contractAddress),
          );

          if (hasContractEvent) {
            logger.info({ txHash: tx.hash }, 'Found factory/internal creation');
            logger.info({ contractAddress }, 'Transaction created events for contract');
            return found(receipt);
          }

          logger.info('Checking for internal contract creation via trace');

          try {
            const trace = (await clientRequest(client, {
              method: 'debug_traceTransaction',
              params: [tx.hash, { tracer: 'callTracer' }],
            })) as CallTracerCall;

            const findContractCreation = (call: CallTracerCall): boolean => {
              if (call.type === 'CREATE' || call.type === 'CREATE2') {
                if (addressEquals(call.to ?? '', contractAddress)) {
                  logger.info(
                    { contractAddress },
                    'Found CREATE/CREATE2 operation creating contract',
                  );
                  return true;
                }
              }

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
          }
        }
      } catch (error) {
        logger.warn({ err: error, txHash: tx.hash }, 'Error processing transaction');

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
