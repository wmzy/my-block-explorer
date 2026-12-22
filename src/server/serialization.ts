import { createLogger } from './logger';
import { getChainName } from '../config/chains';
import { bigintJsonReplacer } from '../util/jsonReplacer';

const logger = createLogger('serialization');

function serializeForJson(obj: unknown): unknown {
  if (obj === null || obj === undefined) {
    return obj;
  }

  const seen = new WeakSet();

  try {
    return JSON.parse(
      JSON.stringify(obj, (key, value) => {
        if (
          key === 'socket' ||
          key === 'parser' ||
          key === '_socket' ||
          key === 'req' ||
          key === 'res' ||
          key === 'client'
        ) {
          return '[Unserializable]';
        }

        if (typeof value === 'object' && value !== null) {
          if (seen.has(value)) {
            return '[Circular]';
          }
          seen.add(value);
        }

        if (value instanceof Date) {
          return value.toISOString();
        }

        if (value instanceof Error) {
          return {
            name: value.name,
            message: value.message,
            stack: value.stack,
          };
        }

        if (typeof value === 'function') {
          return '[Function]';
        }

        return bigintJsonReplacer(key, value);
      }),
    );
  } catch (error) {
    logger.error({ err: error }, 'Serialization error');
    return {
      error: 'Failed to serialize object',
      type: typeof obj,
      message: String(obj).substring(0, 100),
    };
  }
}

type JsonLike = object | string | number | boolean | null;

export function safeJsonResponse(data: unknown): JsonLike {
  try {
    const result = serializeForJson(data);
    if (result === undefined) {
      return null;
    }
    return result;
  } catch (error) {
    logger.error({ err: error }, 'JSON serialization error');
    return {
      error: 'Serialization failed',
      message: 'Unable to serialize response data',
    };
  }
}

export function formatBlockForApi(
  block: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!block) return null;

  return {
    ...block,
    number: block.number != null ? String(block.number) : undefined,
    gasLimit: block.gasLimit != null ? String(block.gasLimit) : undefined,
    gasUsed: block.gasUsed != null ? String(block.gasUsed) : undefined,
    baseFeePerGas: block.baseFeePerGas != null ? String(block.baseFeePerGas) : undefined,
    timestamp: block.timestamp instanceof Date ? block.timestamp.toISOString() : undefined,
  };
}

export function formatTransactionForApi(
  transaction: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!transaction) return null;

  return {
    ...transaction,
    blockNumber: transaction.blockNumber != null ? String(transaction.blockNumber) : undefined,
    gasLimit: transaction.gasLimit != null ? String(transaction.gasLimit) : undefined,
    gasPrice: transaction.gasPrice != null ? String(transaction.gasPrice) : undefined,
    maxFeePerGas: transaction.maxFeePerGas != null ? String(transaction.maxFeePerGas) : undefined,
    maxPriorityFeePerGas:
      transaction.maxPriorityFeePerGas != null
        ? String(transaction.maxPriorityFeePerGas)
        : undefined,
    gasUsed: transaction.gasUsed != null ? String(transaction.gasUsed) : undefined,
    effectiveGasPrice:
      transaction.effectiveGasPrice != null ? String(transaction.effectiveGasPrice) : undefined,
    nonce: transaction.nonce != null ? String(transaction.nonce) : undefined,
    cumulativeGasUsed:
      transaction.cumulativeGasUsed != null ? String(transaction.cumulativeGasUsed) : undefined,
    timestamp:
      transaction.timestamp instanceof Date ? transaction.timestamp.toISOString() : undefined,
  };
}

// The common route envelope: chain identity, the route's own fields, then the timestamp.
export function chainEnvelope(chainId: number, fields: Record<string, unknown>): JsonLike {
  return safeJsonResponse({
    chainId,
    chainName: getChainName(chainId),
    ...fields,
    timestamp: new Date().toISOString(),
  });
}
