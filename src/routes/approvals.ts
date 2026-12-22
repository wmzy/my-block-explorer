import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { getValidatedChainId, getValidatedAddress } from '../server/validation';
import { approvalScanService } from '../services/ApprovalScanService';
import { createRateLimiter } from '../middleware/rate-limit';
import { safeJsonResponse } from '../server/serialization';
import { respondError } from '../util/api-error';
import { refreshSchema, windowParam } from '../util/scanParams';

const logger = createLogger('approvals-routes');

const app = new Hono();

const approvalsRateLimiter = createRateLimiter({
  name: 'address-approvals',
  requestsPerMinute: 10,
  burst: 3,
});
app.get('/chains/:chainId/addresses/:address/approvals', approvalsRateLimiter, async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const address = getValidatedAddress(c.req.param('address'));

  const windowBlocks = windowParam(c.req.query('window'));
  const refresh = refreshSchema.parse(c.req.query('refresh')) === '1';

  try {
    const result = await approvalScanService.getApprovals(chainId, address, windowBlocks, refresh);

    const responseData = safeJsonResponse({
      chainId,
      address,
      approvals: result.approvals,
      scannedAt: result.scannedAt,
      windowBlocks: result.windowBlocks,
      coverage: result.coverage,
      pairCount: result.pairCount,
      truncated: result.truncated,
      ...(result.history.length > 0
        ? { history: result.history, historyTruncated: result.historyTruncated }
        : {}),
      ...(result.reason !== undefined ? { reason: result.reason } : {}),
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Approvals API error');
    return respondError(c, 500, 'internal_error', 'Failed to get approvals');
  }
});

export default app;
