import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { getValidatedChainId, getValidatedAddress } from '../server/validation';
import { tokenTransferService } from '../services/TokenTransferService';
import { createRateLimiter } from '../middleware/rate-limit';
import { safeJsonResponse } from '../server/serialization';
import { invalidLimitResponse, respondError } from '../util/api-error';
import { readStrictInt, refreshSchema, windowParam } from '../util/scanParams';

const logger = createLogger('transfers-routes');

const app = new Hono();

const SCAN_MODES = ['token', 'participant'] as const;

const transfersRateLimiter = createRateLimiter({
  name: 'token-transfers',
  requestsPerMinute: 10,
  burst: 3,
});
app.get('/chains/:chainId/addresses/:address/transfers', transfersRateLimiter, async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  const rawCursor = readStrictInt(c.req.query('cursor'));
  if (rawCursor.kind === 'invalid') {
    return respondError(c, 400, 'invalid_cursor', 'cursor must be a non-negative integer');
  }
  const cursor = rawCursor.kind === 'value' ? rawCursor.value : 0;

  const rawLimit = readStrictInt(c.req.query('limit'));
  if (rawLimit.kind === 'invalid' || (rawLimit.kind === 'value' && rawLimit.value < 1)) {
    return invalidLimitResponse(c);
  }
  const limit = rawLimit.kind === 'value' ? Math.min(rawLimit.value, 100) : 25;

  const windowBlocks = windowParam(c.req.query('window'));
  const refresh = refreshSchema.parse(c.req.query('refresh')) === '1';
  const rawMode = c.req.query('mode');
  if (rawMode !== undefined && !(SCAN_MODES as readonly string[]).includes(rawMode)) {
    return respondError(
      c,
      400,
      'invalid_mode',
      `Invalid mode "${rawMode}" — expected "token" or "participant"`,
    );
  }
  const mode = rawMode === 'token' ? 'token' : 'participant';

  try {
    const result = await tokenTransferService.getTokenTransfers(
      chainId,
      address,
      cursor,
      limit,
      windowBlocks,
      refresh,
      mode,
    );

    const responseData = safeJsonResponse({
      transfers: result.transfers,
      nextCursor: result.nextCursor,
      coverage: result.coverage,
      windowBlocks: result.windowBlocks,
      scannedAt: result.scannedAt,
      mode: result.mode,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Token transfers API error');
    return respondError(c, 500, 'internal_error', 'Failed to get token transfers');
  }
});

export default app;
