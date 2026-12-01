import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { blockService } from '../services/BlockService';
import { getChainName } from '../config/chains';

const logger = createLogger('blocks-routes');
import { getValidatedChainId, getValidatedBlockNumber } from '../server/validation';
import { formatBlockForApi, safeJsonResponse } from '../server/serialization';
import { respondError } from '../util/api-error';

const app = new Hono();

app.get('/chains/:chainId/blocks/latest', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));

  try {
    const block = await blockService.getLatestBlock(chainId);
    c.header('X-Data-Source', 'blockchain');
    c.header('X-Chain-Name', getChainName(chainId));

    const responseData = safeJsonResponse({
      chainId,
      chainName: getChainName(chainId),
      block: formatBlockForApi(block),
      timestamp: new Date().toISOString(),
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Latest block API error');
    return respondError(c, 500, 'internal_error', 'Failed to get latest block');
  }
});

app.get('/chains/:chainId/blocks/:blockNumber', async c => {
  const chainId = getValidatedChainId(c.req.param('chainId'));
  const blockNumber = getValidatedBlockNumber(c.req.param('blockNumber'));

  try {
    const block = await blockService.getBlockByNumber(chainId, BigInt(blockNumber));

    if (!block) {
      return respondError(c, 404, 'block_not_found', 'Block not found');
    }

    c.header('X-Data-Source', 'blockchain');
    c.header('X-Chain-Name', getChainName(chainId));

    const responseData = safeJsonResponse({
      chainId,
      chainName: getChainName(chainId),
      block: formatBlockForApi(block),
      timestamp: new Date().toISOString(),
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error }, 'Block API error');
    return respondError(c, 500, 'internal_error', 'Failed to get block');
  }
});

export default app;
