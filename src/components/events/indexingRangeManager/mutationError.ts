import { ApiError } from '@/util/apiError';

// Mutating indexing actions answer a missing browser token with a raw 403
// body ('Invalid admin token.') that offers no path forward. This suffix
// points at where the token lives, mirroring the clear-cache notice in the
// Contract view.
export const ADMIN_TOKEN_GUIDANCE = 'Set it via ⚙️ RPC → Admin token (stored in this browser)';

// Toast copy for a failed mutating action: 403s carry the admin-token
// guidance, other API errors surface verbatim, non-API errors fall back to
// the action-specific message.
export const describeMutationError = (error: unknown, fallback: string): string => {
  if (error instanceof ApiError) {
    return error.status === 403 ? `${error.message} — ${ADMIN_TOKEN_GUIDANCE}` : error.message;
  }
  return fallback;
};
