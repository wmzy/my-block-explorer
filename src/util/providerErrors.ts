import { errorMessage } from './errorHandler';

const SHRINKABLE_PROVIDER_ERROR_RE =
  /rate.?limit|too many requests|429|exceed|limit|timeout|timed out|econnreset|econnrefused|socket hang up|network|fetch failed/i;

export const isShrinkableProviderError = (err: unknown): boolean =>
  SHRINKABLE_PROVIDER_ERROR_RE.test(errorMessage(err));

const RETRYABLE_CHUNK_ERROR = /range|too large|limit|results|exceed|timeout|-32005|-32062/i;

// A chunked walk may halve its span on these: provider range/result caps and timeouts.
export const isRetryableChunkError = (error: unknown): boolean => {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'number' || typeof code === 'string') {
      if (RETRYABLE_CHUNK_ERROR.test(String(code))) return true;
    }
  }
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return RETRYABLE_CHUNK_ERROR.test(message);
};
