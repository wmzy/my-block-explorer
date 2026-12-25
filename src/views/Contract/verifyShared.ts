import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { ApiError } from '@/util/apiError';
import { t } from '@/i18n';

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
    return t('contract.verify.apiUnreachable');
  }
  if (error instanceof ApiError && error.status === 403) {
    return t('errors.adminTokenRequired');
  }
  if (error instanceof ApiError && options.statusText !== undefined) {
    const specific = options.statusText(error);
    if (specific !== null) return specific;
  }
  return errorMessage(error, options.fallback);
}
