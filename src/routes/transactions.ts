import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { transactionService } from '../services/TransactionService';
import { getChainName } from '../config/chains';

const logger = createLogger('transactions-routes');
import { getValidatedChainId } from '../server/validation';
import { formatTransactionForApi, safeJsonResponse } from '../utils/serialization';
import { respondError } from '../utils/api-error';

const app = new Hono();

app.get('/chains/:chainId/transactions/:hash', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const hash = c.req.param('hash');

  try {
    const transaction = await transactionService.getTransactionByHash(chainId, hash);

    if (!transaction) {
      return respondError(c, 404, 'transaction_not_found', 'Transaction not found');
    }

    c.header('X-Data-Source', 'blockchain');
    c.header('X-Chain-Name', getChainName(chainId));

    const responseData = safeJsonResponse({
      chainId,
      chainName: getChainName(chainId),
      transaction: formatTransactionForApi(transaction),
      timestamp: new Date().toISOString(),
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Transaction API error');
    return respondError(c, 500, 'internal_error', 'Failed to get transaction');
  }
});

export default app;
