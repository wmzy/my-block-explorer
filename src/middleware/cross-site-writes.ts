import type { MiddlewareHandler } from 'hono';
import { isAllowedCorsOrigin } from './cors-origins';
import { respondError } from '../util/api-error';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const rejectCrossSiteWrites: MiddlewareHandler = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next();

  const origin = c.req.header('origin');
  if (origin !== undefined) {
    if (isAllowedCorsOrigin(origin)) return next();
    return respondError(
      c,
      403,
      'cross_site_write_rejected',
      'Cross-site writes are not allowed. Add this origin to CORS_ALLOWED_ORIGINS on the server if the frontend is meant to use it.',
    );
  }

  if (c.req.header('sec-fetch-site') === 'cross-site') {
    return respondError(
      c,
      403,
      'cross_site_write_rejected',
      'Cross-site writes are not allowed.',
    );
  }

  return next();
};
