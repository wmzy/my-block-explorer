import { ApiError } from '@/util/apiError';

export function adminGateFromError(error: unknown): 'unconfigured' | 'unauthorized' | null {
  if (!(error instanceof ApiError) || error.status !== 403) return null;
  return /Set ADMIN_TOKEN on the server/i.test(error.message) ? 'unconfigured' : 'unauthorized';
}

export function rateLimitWaitSeconds(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.status !== 429) return null;
  const match = /retry after (\d+)s/i.exec(error.message);
  return match ? Number(match[1]) : null;
}

// 403 copy pinned by tests (the gear carries VS16).
export const ADMIN_TOKEN_REQUIRED_MESSAGE =
  'Requires admin token — set it via ⚙️ RPC → Admin token. The server must have ADMIN_TOKEN configured.';

const ADMIN_TOKEN_SHORT_GUIDANCE = 'Set it via ⚙️ RPC → Admin token (stored in this browser)';

// Mutation feedback: a 403 ApiError gets the admin-token guidance suffix, any other
// ApiError keeps its own message, and non-API failures use the caller's fallback.
export function describeApiError(
  error: unknown,
  fallback: string,
  guidance = ADMIN_TOKEN_SHORT_GUIDANCE,
): string {
  if (error instanceof ApiError) {
    return error.status === 403 ? `${error.message} — ${guidance}` : error.message;
  }
  return fallback;
}
