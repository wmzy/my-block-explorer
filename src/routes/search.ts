import { Hono } from 'hono';
import {
  searchService,
  searchLocalContractHits,
  searchTokenEntityHits,
} from '../services/SearchService';
import {
  getSortedChains,
  getSupportedChainIds,
  isChainSupported,
  getChainSymbol,
  POPULAR_CHAINS,
} from '../config/chains';
import { setChainNameHeader } from './chain-name-header';
import { detectSearchType, sanitizeInput, parseStrictInteger } from '../util/validation';
import { chainEnvelope, safeJsonResponse } from '../server/serialization';
import { respondError } from '../util/api-error';
import { createRateLimiter } from '../middleware/rate-limit';
import { createLogger } from '../server/logger';

const app = new Hono();
const logger = createLogger('search-routes');

const searchRateLimiter = createRateLimiter({ name: 'search', requestsPerMinute: 30, burst: 10 });

app.get('/search', searchRateLimiter, async c => {
  const query = c.req.query('q');

  if (!query) {
    return respondError(c, 400, 'missing_query', 'Please provide a \'q\' parameter');
  }

  try {
    const sanitized = sanitizeInput(query.trim());
    const searchType = detectSearchType(sanitized);

    const chainIdParam = c.req.query('chainId');
    const parsedHint = chainIdParam ? parseStrictInteger(chainIdParam) : null;
    const hasChainHint = parsedHint !== null && isChainSupported(parsedHint);

    if ((searchType === 'hash' || searchType === 'block') && !hasChainHint) {
      return c.json({
        found: false,
        needsChain: true,
        type: searchType === 'hash' ? 'transaction' : 'block',
        query: sanitized,
        scope: 'popular',
        supportedChains: POPULAR_CHAINS.map(chain => ({
          chainId: chain.id,
          name: chain.name,
          symbol: chain.nativeCurrency.symbol,
        })),
        timestamp: new Date().toISOString(),
      });
    }

    const searchedChainId = hasChainHint
      ? parsedHint
      : isChainSupported(1)
        ? 1
        : (getSortedChains()[0]?.id ?? 1);

    const result = await searchService.search(searchedChainId, sanitized);

    const localContracts =
      searchType === 'unknown'
        ? await searchLocalContractHits(sanitized, hasChainHint ? parsedHint : undefined)
        : undefined;

    const tokenHits =
      searchType === 'unknown'
        ? await searchTokenEntityHits(sanitized, hasChainHint ? parsedHint : undefined)
        : undefined;

    return c.json(
      safeJsonResponse({
        ...result,
        ...(localContracts !== undefined && localContracts !== null ? { localContracts } : {}),
        ...(tokenHits !== undefined && tokenHits !== null ? { tokenHits } : {}),
        searchedChainId,
        timestamp: new Date().toISOString(),
      }),
    );
  } catch (error) {
    logger.error({ err: error, query }, 'Global search failed');
    return respondError(
      c,
      500,
      'internal_error',
      'Search failed',
    );
  }
});

app.get('/chains/:chainId/search', async c => {
  const chainIdParam = c.req.param('chainId');
  const query = c.req.query('q');

  const chainId = parseStrictInteger(chainIdParam);
  if (chainId === null || chainId <= 0 || !isChainSupported(chainId)) {
    return respondError(c, 400, 'unsupported_chain', `Chain ID ${chainId} is not supported`, {
      supportedChains: getSupportedChainIds(),
    });
  }

  if (!query) {
    return respondError(c, 400, 'missing_query', 'Please provide a \'q\' parameter');
  }

  try {
    const searchResult = await searchService.search(chainId, query);

    c.header('X-Data-Source', searchResult.found ? 'blockchain' : 'cache');
    setChainNameHeader(c, chainId);

    const responseData = chainEnvelope(chainId, {
      chainSymbol: getChainSymbol(chainId),
      query: searchResult.query,
      type: searchResult.type,
      found: searchResult.found,
      data: searchResult.data ?? null,
      suggestions: searchResult.suggestions ?? [],
      suggestionsChainId: searchResult.suggestionsChainId ?? null,
      error: searchResult.error ?? null,
      degraded: searchResult.degraded ?? null,
      degradedReasons: searchResult.degradedReasons ?? null,
      message: searchResult.message ?? null,
    });

    return c.json(responseData);
  } catch (error) {
    logger.error({ err: error, chainId, query }, 'Search API error');

    return respondError(
      c,
      500,
      'internal_error',
      'Internal server error',
    );
  }
});

export default app;
