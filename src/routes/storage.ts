import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { rpcManager } from '../services/RpcManager';
import { storageLayoutService } from '../services/StorageLayoutService';
import { setChainNameHeader } from './chain-name-header';
import { getValidatedChainId, getValidatedAddress } from '../server/validation';
import { chainEnvelope } from '../server/serialization';
import { respondError } from '../util/api-error';
import { parseDecimalBigInt } from '../util/strictInteger';
import { requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { createRateLimiter } from '../middleware/rate-limit';

const logger = createLogger('storage-routes');

const app = new Hono();

app.get('/chains/:chainId/contracts/:address/storage-layout', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  try {
    const result = await storageLayoutService.getStorageLayout(chainId, address);

    if (!result.found) {
      if (result.lookupFailed) {
        logger.error({ chainId, address }, 'Storage layout lookup failed: no source answered');
        return respondError(
          c,
          503,
          'storage_layout_lookup_failed',
          'Storage layout lookup failed — no source could be reached. Retry later.',
        );
      }
      return respondError(
        c,
        404,
        'storage_layout_not_found',
        result.error ?? 'Contract may not be verified or storage layout not available',
      );
    }

    c.header('X-Data-Source', result.source ?? 'unknown');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      address,
      found: true,
      layout: result.layout,
      source: result.source,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error, chainId, address }, 'Storage layout API error');
    return respondError(c, 500, 'internal_error', 'Failed to get storage layout');
  }
});

app.delete(
  '/chains/:chainId/contracts/:address/storage-layout/cache',
  requireAdminTokenIfConfigured,
  async c => {
    const chainId = getValidatedChainId(c.req.param('chainId'));
    const address = getValidatedAddress(c.req.param('address'));

    try {
      await storageLayoutService.clearCache(chainId, address);

      return c.json({ success: true, message: 'Storage layout cache cleared' });
    } catch (error) {
      logger.error({ err: error, chainId, address }, 'Clear storage layout cache API error');
      return respondError(c, 500, 'internal_error', 'Failed to clear storage layout cache');
    }
  },
);

const storageReadRateLimiter = createRateLimiter({
  name: 'storage-read',
  requestsPerMinute: 60,
  burst: 20,
});
app.get('/chains/:chainId/contracts/:address/storage/:slot', storageReadRateLimiter, async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));
  const slotParam = c.req.param('slot');

  let slot: `0x${string}`;
  if (slotParam.startsWith('0x')) {
    if (!/^0x[0-9a-fA-F]+$/.test(slotParam)) {
      return respondError(c, 400, 'invalid_slot', 'Invalid slot: must be valid hex string');
    }
    slot = slotParam as `0x${string}`;
  } else {
    const slotNumber = parseDecimalBigInt(slotParam);
    if (slotNumber === null) {
      return respondError(c, 400, 'invalid_slot', 'Invalid slot: must be a decimal integer');
    }
    slot = `0x${slotNumber.toString(16)}`;
  }

  try {
    const client = await rpcManager.getClient(chainId);
    const value = await client.getStorageAt({
      address,
      slot,
    });

    c.header('X-Data-Source', 'rpc');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      address,
      slot,
      value,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error, chainId, address, slot }, 'Storage slot read API error');
    return respondError(c, 500, 'internal_error', 'Failed to read storage slot');
  }
});

export default app;
