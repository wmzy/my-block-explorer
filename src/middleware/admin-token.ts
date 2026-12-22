import { createHash, timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { respondError } from '../util/api-error';

const DISABLED_MESSAGE =
  'Admin operations are disabled. Set ADMIN_TOKEN on the server to enable them.';

export const requireAdminToken: MiddlewareHandler = async (c, next) => {
  const adminToken = process.env.ADMIN_TOKEN;

  if (!adminToken) {
    return respondError(c, 403, 'Forbidden', DISABLED_MESSAGE);
  }

  const expected = createHash('sha256').update(adminToken, 'utf8').digest();
  const provided = createHash('sha256')
    .update(c.req.header('x-admin-token') ?? '', 'utf8')
    .digest();

  const authorized = timingSafeEqual(provided, expected);

  if (!authorized) {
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
