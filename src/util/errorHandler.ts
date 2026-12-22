type RetryOptions = {
  maxRetries: number;
  delay: number;
  backoff: number;
  retryCondition?: (error: unknown) => boolean;
};

export function errorMessage(error: unknown, fallback?: string): string {
  const message =
    error instanceof Error ? error.message : String(fallback === undefined ? error : error ?? '');
  return message.trim() === '' && fallback !== undefined ? fallback : message;
}

export function flattenErrorMessage(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current instanceof Error && depth < 5; depth += 1) {
    parts.push(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  return parts.length > 0 ? parts.join(' ') : String(error);
}

// viem's TransactionReceiptNotFoundError, or a provider that words it as a missing receipt.
export const isReceiptNotFound = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const name = 'name' in error ? String(error.name) : '';
  if (name === 'TransactionReceiptNotFoundError') return true;
  const message = 'message' in error ? String(error.message) : '';
  return /could not be found/i.test(message);
};

export const METHOD_UNSUPPORTED_PATTERN =
  /(method[^\n]*not[^\n]*(found|exist|available|support))|not[^\n]*supported|does not exist|unimplemented/i;

export function isMethodUnsupportedText(text: string): boolean {
  return METHOD_UNSUPPORTED_PATTERN.test(text);
}

export function isMethodUnsupportedMessage(error: unknown): boolean {
  return isMethodUnsupportedText(flattenErrorMessage(error));
}

export function withRetry<T extends unknown[], R>(
  fn: (...args: T) => Promise<R>,
  options: RetryOptions = {
    maxRetries: 3,
    delay: 1000,
    backoff: 2,
  },
): (...args: T) => Promise<R> {
  return async (...args: T): Promise<R> => {
    let lastError: unknown;
    let currentDelay = options.delay;

    for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
      try {
        return await fn(...args);
      } catch (error) {
        lastError = error;

        if (options.retryCondition && !options.retryCondition(error)) {
          throw error;
        }

        if (attempt === options.maxRetries) {
          break;
        }

        await sleep(currentDelay);
        currentDelay *= options.backoff;

        console.warn(`Retry attempt ${attempt + 1}/${options.maxRetries} failed:`, error);
      }
    }

    throw lastError;
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class RpcError extends Error {
  constructor(
    message: string,
    public code?: number,
    public data?: unknown,
    public chainId?: number,
  ) {
    super(message);
    this.name = 'RpcError';
  }
}

const TRANSIENT_RPC_MESSAGE_RE = /\b(?:429|503)\b|rate limit|service unavailable|timeout/i;

export function isTransientRpcMessage(message: string): boolean {
  return TRANSIENT_RPC_MESSAGE_RE.test(message);
}

export function isRetryableError(error: unknown): boolean {
  const err = error as { code?: string; status?: number; message?: string };
  if (err.code === 'ECONNRESET' || err.code === 'ENOTFOUND' || err.code === 'ETIMEDOUT') {
    return true;
  }

  if (typeof err.status === 'number' && err.status >= 500 && err.status < 600) {
    return true;
  }

  if (error instanceof RpcError) {
    const retryableCodes = [-32603, -32005, -32000];
    if (retryableCodes.includes(error.code ?? 0)) {
      return true;
    }
  }

  if (typeof err.message === 'string' && isTransientRpcMessage(err.message)) {
    return true;
  }

  return false;
}

export function normalizeError(error: unknown): {
  message: string;
  code?: string | number;
  type: string;
  retryable: boolean;
} {
  if (error instanceof RpcError) {
    return {
      message: error.message,
      code: error.code,
      type: 'rpc',
      retryable: isRetryableError(error),
    };
  }

  const err = error as { code?: string; message?: string };
  if (err.code === 'ECONNRESET' || err.code === 'ENOTFOUND' || err.code === 'ETIMEDOUT') {
    return {
      message: `Network error: ${err.message ?? 'Unknown'}`,
      code: err.code,
      type: 'network',
      retryable: true,
    };
  }

  return {
    message: (error instanceof Error ? error.message : err.message) ?? 'Unknown error',
    type: 'unknown',
    retryable: isRetryableError(error),
  };
}

export function createRetryableRpcCall<T extends unknown[], R>(
  rpcFunction: (...args: T) => Promise<R>,
  chainId?: number,
): (...args: T) => Promise<R> {
  return withRetry(rpcFunction, {
    maxRetries: 3,
    delay: 1000,
    backoff: 1.5,
    retryCondition: error => {
      const normalized = normalizeError(error);
      if (!normalized.retryable) {
        console.error(`Non-retryable RPC error for chain ${chainId}:`, normalized);
        return false;
      }
      return true;
    },
  });
}

export function createRetryableDbCall<T extends unknown[], R>(
  dbFunction: (...args: T) => Promise<R>,
): (...args: T) => Promise<R> {
  return withRetry(dbFunction, {
    maxRetries: 2,
    delay: 500,
    backoff: 2,
    retryCondition: (error: unknown) => {
      const err = error instanceof Error ? error : { message: String(error) };
      if (err.message?.includes('database is locked') || err.message?.includes('SQLITE_BUSY')) {
        return true;
      }
      return false;
    },
  });
}

export function logError(
  error: unknown,
  context: string,
  additionalInfo?: Record<string, unknown>,
): void {
  const normalized = normalizeError(error);

  console.error(`[${context}] ${normalized.type.toUpperCase()} ERROR:`, {
    message: normalized.message,
    code: normalized.code,
    retryable: normalized.retryable,
    timestamp: new Date().toISOString(),
    ...additionalInfo,
  });

  if (!normalized.retryable) {
    console.error(`[${context}] CRITICAL ERROR - Manual intervention may be required`);
  }
}
