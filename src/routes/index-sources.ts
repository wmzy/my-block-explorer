import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { INDEX_SOURCE_CATALOG } from '../config/indexSourceCatalog';
import { addressIndexSourceService } from '../services/AddressIndexSourceService';
import { addressService } from '../services/AddressService';
import { getValidatedAddress } from '../server/validation';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { redactUrl, requestSeesFullUrl } from '../middleware/rpc-url-visibility';
import { readJsonBody, respondError } from '../util/api-error';
import { parseHttpUrl } from '../util/validation';
import { createRateLimiter } from '../middleware/rate-limit';

// Per-chain address-history index source configuration REST surface.
// GET /index-sources, POST /index-sources, DELETE /index-sources/:chainId.
// Only the source CONFIG is stored; external indexed history is never persisted.

const logger = createLogger('index-sources-routes');

const app = new Hono();

const CHAIN_ID_RE = /^\d+$/;

app.get('/index-sources', async c => {
  try {
    const sources = await addressIndexSourceService.listEffective();
    const seesFullUrl = requestSeesFullUrl(c);

    return c.json({
      sources: sources.map(source => ({
        chainId: source.chainId,
        host: source.host,
        baseUrl: seesFullUrl ? source.baseUrl : redactUrl(source.baseUrl),
        urlRedacted: !seesFullUrl,
        origin: source.origin,
        ...(source.updatedAt ? { updatedAt: source.updatedAt } : {}),
      })),
      catalog: INDEX_SOURCE_CATALOG,
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to list index sources');
    return respondError(c, 500, 'internal_error', 'Failed to list index sources');
  }
});

const indexSourceWriteRateLimiter = createRateLimiter({
  name: 'index-source-write',
  requestsPerMinute: 5,
  burst: 2,
});

app.post(
  '/index-sources',
  requireAdminTokenIfConfigured,
  indexSourceWriteRateLimiter,
  async c => {
    const body = await readJsonBody<Record<string, unknown>>(c);
    const { chainId, url, address } = body;

    if (chainId === undefined || url === undefined) {
      return respondError(c, 400, 'missing_fields', 'chainId and url are required');
    }

    if (typeof chainId !== 'number' || !Number.isSafeInteger(chainId) || chainId <= 0) {
      return respondError(c, 400, 'invalid_chain_id', 'chainId must be a positive integer');
    }

    if (typeof url !== 'string') {
      return respondError(c, 400, 'invalid_url', 'url must be a string');
    }

    const parsedUrl = parseHttpUrl(url);
    if (!parsedUrl.ok) {
      return respondError(
        c,
        400,
        'invalid_url',
        parsedUrl.reason === 'protocol'
          ? 'url must use the http or https protocol'
          : 'url must be a valid absolute URL',
      );
    }

    if (parsedUrl.url.username !== '' || parsedUrl.url.password !== '') {
      return respondError(c, 400, 'invalid_url', 'url must not embed credentials');
    }

    let probeAddress: string | undefined;
    if (address !== undefined) {
      if (typeof address !== 'string') {
        return respondError(
          c,
          400,
          'invalid_address',
          'address must be a valid 0x-prefixed address',
        );
      }
      try {
        probeAddress = getValidatedAddress(address);
      } catch {
        return respondError(
          c,
          400,
          'invalid_address',
          'address must be a valid 0x-prefixed address',
        );
      }
    }

    try {
      const result = await addressIndexSourceService.upsert(chainId, parsedUrl.url.toString(), {
        probeAddress,
      });

      if (!result.ok) {
        return respondError(c, 422, 'probe_failed', `Endpoint probe failed: ${result.reason}`);
      }

      addressService.clearTransactionsCache();

      return c.json({ success: true, action: result.action });
    } catch (error) {
      logger.error({ err: error, chainId }, 'Failed to save index source');
      return respondError(c, 500, 'internal_error', 'Failed to save index source');
    }
  },
);

app.delete(
  '/index-sources/:chainId',
  requireAdminTokenIfConfigured,
  indexSourceWriteRateLimiter,
  async c => {
    const rawChainId = c.req.param('chainId');
    const chainId = Number(rawChainId);
    if (!CHAIN_ID_RE.test(rawChainId) || !Number.isSafeInteger(chainId) || chainId <= 0) {
      return respondError(c, 400, 'invalid_chain_id', 'chainId must be a positive integer');
    }

    try {
      const result = await addressIndexSourceService.remove(chainId);

      if (result.removed) {
        addressService.clearTransactionsCache();
        return c.json({ success: true });
      }

      if (result.envManaged) {
        return respondError(
          c,
          409,
          'managed_by_env',
          'This chain\'s index source is set by the INDEXER_TX_APIS environment variable; remove it there.',
        );
      }

      return respondError(c, 404, 'not_found', 'No index source configured for this chain.');
    } catch (error) {
      logger.error({ err: error, chainId }, 'Failed to delete index source');
      return respondError(c, 500, 'internal_error', 'Failed to delete index source');
    }
  },
);

export default app;
