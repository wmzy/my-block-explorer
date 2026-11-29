// Cross-site write rejection (CSRF defense for the zero-config local API).
//
// CORS is not a write barrier: it only stops the *response* from being
// read. A cross-site "simple request" (POST with a text/plain or
// form-encoded body, no custom headers) is sent without a preflight, so a
// page the operator merely visits could otherwise rewrite an RPC config,
// register a chain, start indexing/deep-scan jobs or burn a verify
// compile against the tokenless local backend.
//
// Browsers attach Origin to every non-GET request (and Sec-Fetch-Site is
// unforgeable from a page), so:
//   - non-GET with an Origin outside the shared allowlist → 403;
//   - non-GET with no Origin but Sec-Fetch-Site: cross-site → 403.
// Non-browser clients (curl, the MCP REST client, scripts) send neither
// header and are unaffected; a legitimately configured cross-origin
// frontend (CORS_ALLOWED_ORIGINS / FRONTEND_URL) still passes.
//
// GET/HEAD stay open: they are covered by CORS read-blocking, and the
// API's own secret-redaction policy (middleware/rpc-url-visibility.ts)
// decides what an untrusted reader may see.
import type { MiddlewareHandler } from 'hono';
import { isAllowedCorsOrigin } from './cors-origins';
import { respondError } from '../utils/api-error';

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

  // Origin absent: only a browser-originated cross-site request can prove
  // itself here (Sec-Fetch-Site is set by the browser, not by scripts).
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
