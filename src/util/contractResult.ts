// Wire-safe shaping of a contract call's outcome, shared by the browser RPC path
// (util/contractInteraction) and the backend service.

import { t } from '@/i18n';

export function formatContractResult(result: unknown): unknown {
  if (typeof result === 'bigint') {
    return result.toString();
  }

  if (Array.isArray(result)) {
    return result.map(item => formatContractResult(item));
  }

  if (typeof result === 'object' && result !== null) {
    const formatted: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(result)) {
      formatted[key] = formatContractResult(value);
    }
    return formatted;
  }

  return result;
}

export function formatContractCallError(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    if ('message' in error && typeof error.message === 'string') {
      return error.message;
    }

    if ('shortMessage' in error && typeof error.shortMessage === 'string') {
      return error.shortMessage;
    }
  }

  if (typeof error === 'string') {
    return error;
  }

  return t('errors.unknownErrorOccurred');
}
