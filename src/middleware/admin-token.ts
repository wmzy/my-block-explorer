import { createHash, timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { respondError } from '../util/api-error';

const DISABLED_MESSAGE =
  'Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them.';

// Opt-in token check for callers that phrase a rejection themselves (the Etherscan-compatible
// verification endpoint answers with its own envelope instead of a 403).
//
// True when ADMIN_TOKEN is unset — a zero-config local session passes through by design, so this
// is NOT fail-closed the way `requireAdminToken` is — or when `provided` equals ADMIN_TOKEN,
// compared as sha256 digests with timingSafeEqual.
export function adminTokenMatches(provided: string | undefined): boolean {
  const adminToken = process.env.ADMIN_TOKEN;

  if (!adminToken) {
    return true;
  }

  const expected = createHash('sha256').update(adminToken, 'utf8').digest();
  const supplied = createHash('sha256')
    .update(provided ?? '', 'utf8')
    .digest();

  return timingSafeEqual(supplied, expected);
}

export const requireAdminToken: MiddlewareHandler = async (c, next) => {
  if (!process.env.ADMIN_TOKEN) {
    return respondError(c, 403, 'Forbidden', DISABLED_MESSAGE);
  }

  if (!adminTokenMatches(c.req.header('x-admin-token'))) {
    return respondError(c, 403, 'Forbidden', 'Invalid admin token.');
  }

  await next();
};

export const requireAdminTokenIfConfigured: MiddlewareHandler = (c, next) => {
  if (!process.env.ADMIN_TOKEN) {
    return next();
  }
  return requireAdminToken(c, next);
};
