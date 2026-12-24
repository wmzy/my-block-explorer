import { Hono } from 'hono';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';
import { parseChainAndAddressRequest } from '../server/validation';
import { createLogger } from '../server/logger';
import {
  MetadataPackDownloadError,
  MetadataPackNotInstalledError,
  MetadataPackNotFoundError,
  MetadataPackParseError,
  metadataPackService,
} from '../services/MetadataPackService';
import { respondError } from '../util/api-error';

const logger = createLogger('metadata-packs-routes');

const app = new Hono();

const listLimiter = createRateLimiter({
  name: 'metadata-packs-list',
  requestsPerMinute: 30,
  burst: 10,
});

const installLimiter = createRateLimiter({
  name: 'metadata-pack-install',
  requestsPerMinute: 2,
  burst: 1,
});

const removeLimiter = createRateLimiter({
  name: 'metadata-pack-remove',
  requestsPerMinute: 4,
  burst: 2,
});

const tokenLogoLimiter = createRateLimiter({
  name: 'token-logo',
  requestsPerMinute: 120,
  burst: 30,
});

app.get('/metadata-packs', listLimiter, async c => {
  try {
    const packs = await metadataPackService.listPacks();
    c.header('Cache-Control', 'no-store');
    return c.json({ packs });
  } catch (error) {
    logger.error({ err: error }, 'Metadata pack list failed');
    return respondError(c, 500, 'internal_error', 'Failed to list metadata packs');
  }
});

// Installing downloads the pack's datasets from their upstream sources — explicit user
// action only (decision 5, docs/adr/0010-catalog-only-distribution.md).
app.post(
  '/metadata-packs/:packId/install',
  requireAdminTokenIfConfigured,
  installLimiter,
  async c => {
    const packId = c.req.param('packId');
    try {
      const result = await metadataPackService.installPack(packId);
      c.header('Cache-Control', 'no-store');
      return c.json(result);
    } catch (error) {
      if (error instanceof MetadataPackNotFoundError) {
        return respondError(c, 404, 'pack_not_found', `Unknown metadata pack: ${packId}`);
      }
      if (error instanceof MetadataPackDownloadError) {
        return respondError(c, 502, 'pack_download_failed', error.message);
      }
      if (error instanceof MetadataPackParseError) {
        return respondError(c, 502, 'pack_parse_failed', error.message);
      }
      logger.error({ err: error, packId }, 'Metadata pack install failed');
      return respondError(c, 500, 'internal_error', 'Metadata pack install failed');
    }
  },
);

app.delete('/metadata-packs/:packId', requireAdminTokenIfConfigured, removeLimiter, async c => {
  const packId = c.req.param('packId');
  try {
    await metadataPackService.removePack(packId);
    return c.body(null, 204);
  } catch (error) {
    if (error instanceof MetadataPackNotFoundError) {
      return respondError(c, 404, 'pack_not_found', `Unknown metadata pack: ${packId}`);
    }
    if (error instanceof MetadataPackNotInstalledError) {
      return respondError(
        c,
        404,
        'pack_not_installed',
        `Metadata pack is not installed: ${packId}`,
      );
    }
    logger.error({ err: error, packId }, 'Metadata pack remove failed');
    return respondError(c, 500, 'internal_error', 'Metadata pack remove failed');
  }
});

app.get('/chains/:chainId/tokens/:address/logo', tokenLogoLimiter, async c => {
  const parsed = parseChainAndAddressRequest(c.req.param('chainId'), c.req.param('address'));
  if ('error' in parsed) return c.json(parsed, 400);

  try {
    const logo = await metadataPackService.resolveTokenLogo(parsed.chainId, parsed.address);
    if (logo === null) {
      return respondError(
        c,
        404,
        'logo_not_found',
        'No cached or indexed logo for this token on this chain',
      );
    }
    return c.body(logo.bytes, 200, {
      'Content-Type': logo.contentType,
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; frame-ancestors 'none'`,
    });
  } catch (error) {
    logger.error({ err: error }, 'Token logo lookup failed');
    return respondError(c, 500, 'internal_error', 'Token logo lookup failed');
  }
});

export default app;
