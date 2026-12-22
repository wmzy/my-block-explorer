import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { ApiError } from '@/util/apiError';
import { ADMIN_TOKEN_REQUIRED_MESSAGE } from '@/util/adminGate';

export type PanelResult<TVerified extends object = { status: string }> =
  | ({ kind: 'verified' } & TVerified)
  | { kind: 'notice'; text: string }
  | { kind: 'error'; text: string };

export function describeSubmitError(
  error: unknown,
  options: {
    fallback: string;
    statusText?: (error: ApiError) => string | null;
  },
): string {
  if (isBackendUnreachable(error)) {
    return 'The explorer API is unreachable — start the backend (or fix its address in ⚙ RPC settings) and try again.';
  }
  if (error instanceof ApiError && error.status === 403) {
    return ADMIN_TOKEN_REQUIRED_MESSAGE;
  }
  if (error instanceof ApiError && options.statusText !== undefined) {
    const specific = options.statusText(error);
    if (specific !== null) return specific;
  }
  return errorMessage(error, options.fallback);
}
