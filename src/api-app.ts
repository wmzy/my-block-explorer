import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { bodyLimit } from 'hono/body-limit';
import { timing } from 'hono/timing';
import { loggerMiddleware } from './middleware/logger';
import { corsMiddleware } from './middleware/cors';
import { hostGuard } from './middleware/host-check';
import { rejectCrossSiteWrites } from './middleware/cross-site-writes';
import { createLogger } from './server/logger';
import { appVersion } from './version';
import { createApiError } from './util/api-error';
import addressesRoutes from './routes/addresses';
import transfersRoutes from './routes/transfers';
import searchRoutes from './routes/search';
import contractsRoutes from './routes/contracts';
import eventsRoutes from './routes/events';
import rpcConfigRoutes from './routes/rpc-config';
import indexSourcesRoutes from './routes/index-sources';
import chainsRoutes from './routes/chains';
import storageRoutes from './routes/storage';
import signaturesRoutes from './routes/signatures';
import labelsRoutes from './routes/labels';
import metadataPacksRoutes from './routes/metadata-packs';
import verifyRoutes from './routes/verify';
import etherscanRoutes from './routes/etherscan';
import approvalsRoutes from './routes/approvals';
import openapiRoutes from './routes/openapi';
import sqlRoutes from './routes/sql';
import opsRoutes from './routes/ops';
import watchRoutes from './routes/watch';
import streamRoutes from './routes/stream';
import debugRoutes from './routes/debug';
import { reconcileInterruptedRanges, reconcileAllReorgedEvents } from './services/EventIndexingService';
import { reconcileInterruptedAddressScans } from './services/AddressScanService';
import { ensureBuiltInChainsLoaded } from './config/chains';

const logger = createLogger('api-app');

const app = new Hono();

const MAX_BODY_BYTES = 8 * 1024 * 1024;

export const API_ENDPOINT_DIRECTORY: readonly string[] = [
  '/api',
  '/api/health',
  '/api/search?q={query}',
  '/api/chains/{chainId}/addresses/{address}',
  '/api/chains/{chainId}/contracts/{address}/events',
  '/api/metadata-packs',
];

app.use('*', hostGuard);
app.use('*', corsMiddleware);
// Cross-site simple-request writes are rejected before any route can mutate state (GET stays open).
app.use('*', rejectCrossSiteWrites);
app.use('*', loggerMiddleware);
app.use('*', timing());

app.use(
  '*',
  bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: c =>
      c.json(
        createApiError(
          413,
          'payload_too_large',
          `Request body exceeds the ${MAX_BODY_BYTES / (1024 * 1024)} MB limit.`,
        ),
        413,
      ),
  }),
);

app.onError((e, c) => {
  if (e instanceof HTTPException) {
    if (e.res) return e.getResponse();

    const message = e.message || `HTTP ${e.status}`;
    return c.json(
      createApiError(e.status, message, message),
      e.status as 400 | 401 | 403 | 404 | 500,
    );
  }

  logger.error(e, 'Unhandled API error');

  return c.json(createApiError(500, 'internal_error', 'Internal Server Error'), 500);
});

app.get('/api', c => {
  return c.json({
    name: 'My Block Explorer API',
    version: appVersion(),
    description: 'A modern blockchain explorer API',
    endpoints: API_ENDPOINT_DIRECTORY,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/health', c => {
  return c.json({
    status: 'ok',
    adminTokenConfigured: Boolean(process.env.ADMIN_TOKEN),
    debugApiEnabled: process.env.ENABLE_DEBUG_API === '1',
    version: appVersion(),
    timestamp: new Date().toISOString(),
  });
});

app.route('/api', chainsRoutes);
// literal sub-paths (/blocks/stream) must mount before sibling :param patterns (/blocks/:blockNumber)
app.route('/api', streamRoutes);
app.route('/api', addressesRoutes);
app.route('/api', transfersRoutes);
app.route('/api', searchRoutes);
app.route('/api', contractsRoutes);
app.route('/api', eventsRoutes);
app.route('/api', rpcConfigRoutes);
app.route('/api', indexSourcesRoutes);
app.route('/api', storageRoutes);
app.route('/api', signaturesRoutes);
app.route('/api', labelsRoutes);
app.route('/api', metadataPacksRoutes);
app.route('/api', verifyRoutes);
app.route('/api', etherscanRoutes);
app.route('/api', approvalsRoutes);
app.route('/api', openapiRoutes);
app.route('/api', sqlRoutes);
app.route('/api', opsRoutes);
app.route('/api', watchRoutes);
if (process.env.ENABLE_DEBUG_API === '1') {
  app.route('/debug', debugRoutes);
}

export async function reconcileStartupState(): Promise<void> {
  await Promise.all([
    ensureBuiltInChainsLoaded(),
    reconcileInterruptedRanges().catch(err =>
      logger.error({ err }, 'Failed to reconcile interrupted indexing ranges'),
    ),
    reconcileInterruptedAddressScans().catch(err =>
      logger.error({ err }, 'Failed to reconcile interrupted address scans'),
    ),
  ]);
}

export async function startStartupReorgSweep(): Promise<void> {
  try {
    await reconcileAllReorgedEvents();
  } catch (err) {
    logger.error({ err }, 'Startup reorg sweep failed');
  }
}

app.notFound(c => {
  return c.json(
    createApiError(404, 'Not Found', `API endpoint not found: ${c.req.path}`, {
      availableEndpoints: API_ENDPOINT_DIRECTORY,
    }),
    404,
  );
});

export default app;
