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
import chainsRoutes from './routes/chains';
import storageRoutes from './routes/storage';
import signaturesRoutes from './routes/signatures';
import labelsRoutes from './routes/labels';
import verifyRoutes from './routes/verify';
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

// Shared request-body ceiling (see the bodyLimit middleware below).
const MAX_BODY_BYTES = 8 * 1024 * 1024;

// Single source of truth for the API's advertised surface: the GET /api
// index, the notFound 404's availableEndpoints hint, and the standalone
// server's boot banner (src/server.ts) all render from this one array.
// Three hand-maintained copies drifted before — the /api index advertised
// /api/blocks, /api/transactions and /api/addresses, which have never
// existed (the chain-scoped surface lives under /api/chains/{chainId}).
// Every entry MUST be a real mounted route; tests/integration/api-routes
// pins each template against app.routes.
export const API_ENDPOINT_DIRECTORY: readonly string[] = [
  '/api',
  '/api/health',
  '/api/search?q={query}',
  '/api/chains/{chainId}/addresses/{address}',
  '/api/chains/{chainId}/contracts/{address}/events',
];

// DNS-rebinding guard first: a page that resolves its hostname at 127.0.0.1
// sends Origin-less same-origin reads that CORS never inspects. See
// middleware/host-check.ts for the allowlist and the ALLOWED_HOSTS escape.
app.use('*', hostGuard);
app.use('*', corsMiddleware);
// Before anything else mutates state: a cross-site simple request never
// reaches a handler (see the middleware header — CORS alone does not stop
// the write from being sent, only the response from being read).
app.use('*', rejectCrossSiteWrites);
app.use('*', loggerMiddleware);
app.use('*', timing());

// Request body ceiling for EVERY route (mounted before all route modules
// so nothing can dodge it): 8 MB. The largest legitimate body is a
// verify/compile source bundle (verifyRoutes accepts full standard-json
// inputs) at ≤2 MB in practice; 8 MB leaves 4x headroom without leaving
// the door open to unbounded JSON/byte bodies eating memory. The default
// bodyLimit answer is a plain-text 413 page — this onError keeps the
// canonical createApiError envelope so util/http.ts's toApiError can
// read the code, exactly like every other error path.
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
    // An exception constructed with a prebuilt Response keeps its exact
    // body (none exist today; the guard preserves that contract).
    if (e.res) return e.getResponse();

    // Thrown HTTPExceptions — the validator 400s from server/validation.ts
    // that blocks/transactions/addresses/... let escape — must render as
    // the API's canonical JSON envelope (createApiError, the same shape
    // notFound/500/admin-token paths use), not Hono's plain-text exception
    // page: util/http.ts's toApiError only reads JSON bodies, so a
    // plain-text 400 degraded to a bare "HTTP 400" with the reason lost.
    // The validator's short message doubles as the machine-readable `error`
    // code, matching openapi.ts's documented {error, message} shape (e.g.
    // 'Unknown ids → 400 { "error": "Unsupported chain" }').
    const message = e.message || `HTTP ${e.status}`;
    return c.json(
      createApiError(e.status, message, message),
      e.status as 400 | 401 | 403 | 404 | 500,
    );
  }

  logger.error(e, 'Unhandled API error');

  // The 500 body must not leak internals (SQL text, driver messages); the
  // real cause lives only in the pino log line above.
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

// Ungated by design: discovery probes this from the browser, and a public
// deployment can verify its security posture from outside. `version` stays
// for frontend ServiceInfo (useAutoDiscovery reads it opportunistically).
app.get('/api/health', c => {
  return c.json({
    status: 'ok',
    adminTokenConfigured: Boolean(process.env.ADMIN_TOKEN),
    debugApiEnabled: process.env.ENABLE_DEBUG_API === '1',
    version: appVersion(),
    timestamp: new Date().toISOString(),
  });
});

// Custom-chain registration (/api/chains/custom…): mounted before the
// chain-scoped sub-apps below so the literal "custom" segment can never
// be captured by one of their :chainId param patterns.
app.route('/api', chainsRoutes);
// SSE block stream FIRST: its literal `/chains/:chainId/blocks/stream`
// path must be registered before blocksRoutes' `/blocks/:blockNumber`
// param pattern or hono hands the connect to the block-detail route and
// every EventSource connect dies as 400 "Invalid block number" (found
// live during the 2026-11-09 smoke; the app silently degraded to polling
// forever — the "Live" badge never lit). The sub-app self-manages its
// response lifecycle (streamSSE + heartbeat + abort handling inside).
app.route('/api', streamRoutes);
// NOTE: block/tx single-entity REST reads were removed with the browse-cache
// surface — the browser reads them directly from RPC (ADR-0001) and no
// caller remained. Search still reads the services internally.
app.route('/api', addressesRoutes);
app.route('/api', transfersRoutes);
app.route('/api', searchRoutes);
app.route('/api', contractsRoutes);
app.route('/api', eventsRoutes);
app.route('/api', rpcConfigRoutes);
app.route('/api', storageRoutes);
app.route('/api', signaturesRoutes);
app.route('/api', labelsRoutes);
app.route('/api', verifyRoutes);
app.route('/api', approvalsRoutes);
// OpenAPI description of the API surface: GET /api/openapi.json serving a
// hand-maintained 3.1 spec (docs/API.md + the route files stay the source
// of truth — the spec says so itself). Open by design: it documents paths,
// it leaks no secrets, and it carries no admin gate.
app.route('/api', openapiRoutes);
// SQL console: admin-only read-only queries against this explorer's own
// DuckDB (POST /api/sql/query + GET /api/sql/tables). Gated by the STRICT
// admin tier inside the sub-app — unlike the opt-in gates, it fails closed
// when ADMIN_TOKEN is unset, because this surface executes raw SQL.
app.route('/api', sqlRoutes);
// Ops summary: the /ops operator dashboard's read-only snapshot (storage
// sizes, indexing/watch/deep-scan counts, rate-limiter totals). Gated by
// the OPT-IN admin tier inside the sub-app — unlike the SQL console's
// strict gate it executes no raw SQL, so a zero-config local session stays
// open; each section degrades independently to {error:'unavailable'}
// instead of failing the whole endpoint. The sub-app's /ops/uninstall
// pair is the exception: it strict-gates (requireAdminToken, fail-closed)
// because it erases all server data.
app.route('/api', opsRoutes);
// Watch subscriptions: server-side address watching (WatchService tick +
// getLogs per subscription, ring buffer + SSE `watch` frames). Mounting
// the module also starts the watcher (it self-starts at module scope and
// is a no-op until a subscription exists).
app.route('/api', watchRoutes);
// Debug routes expose raw SQL execution: mounted only when explicitly
// opted in via ENABLE_DEBUG_API=1, and gated by the STRICT admin tier
// inside the sub-app (requireAdminToken — fails closed while ADMIN_TOKEN
// is unset; x-admin-token once it is), the same tier as the SQL console:
// it accepts arbitrary statements, and ADR-0003 puts raw-power surfaces on
// the fail-closed tier. A non-loopback HOST with this flag refuses to boot
// unless ALLOW_INSECURE_START=1 — see src/startupChecks.ts.
if (process.env.ENABLE_DEBUG_API === '1') {
  app.route('/debug', debugRoutes);
}

// Startup reconciliation, in two halves. BEFORE listen, awaited by the
// standalone server (src/server.ts): the "zombie walk" that flips indexing
// ranges and address deep-scan jobs stranded in 'running' by a previous
// process to 'error' so Resume becomes available. It is awaited rather
// than fired at module load because the blanket UPDATE ... WHERE
// status='running' must land before this process can accept a request that
// starts a new job, or it may flip that fresh job to 'error'. Failures are
// logged here, never thrown: a failed reconciliation must not block the
// server from booting.
export async function reconcileStartupState(): Promise<void> {
  await Promise.all([
    // Full viem chain registry before listen: the custom-chain 409 gate
    // (isBuiltInChainProtected) and chain-id validation must not miss a
    // REAL viem chain just because the barrel had not loaded yet. Never
    // rejects — a failed import warns inside config/chains and the
    // curated subset keeps serving (honest degrade, boot proceeds).
    ensureBuiltInChainsLoaded(),
    reconcileInterruptedRanges().catch(err =>
      logger.error({ err }, 'Failed to reconcile interrupted indexing ranges'),
    ),
    reconcileInterruptedAddressScans().catch(err =>
      logger.error({ err }, 'Failed to reconcile interrupted address scans'),
    ),
  ]);
}

// The OTHER half, started by src/server.ts once the listener is up: the
// receipt-verification sweep (reconcileAllReorgedEvents — up to
// REORG_RECONCILE_ROW_CAP pending rows per contract, each group costing a
// serial eth_getTransactionReceipt round trip against an RPC the user did
// not ask us to hammer at boot). Real network work on other people's
// budget and latency must not hold the listener hostage, so it runs after
// serve(). Fire-and-forget by contract: it never rejects, a failure is
// logged, and it writes only contract_events (deletes vanished rows,
// promotes survived ones — see services/EventIndexingService.test), so it
// cannot flip an indexing or scan job started after listen. The periodic
// reconciler (services/reorgReconciler.ts) keeps sweeping afterwards.
export async function startStartupReorgSweep(): Promise<void> {
  try {
    await reconcileAllReorgedEvents();
  } catch (err) {
    logger.error({ err }, 'Startup reorg sweep failed');
  }
}

// Lifecycle: mounting the watch routes used to start the tick interval at
// import (routes/watch.ts), so any module importer — test file or dev
// bridge — silently ran ticks. The standalone server now owns the start
// (src/server.ts, after reconciliation and before listen) and the stop
// (shutdown), so importing the API app has no background side effects.

app.notFound(c => {
  return c.json(
    createApiError(404, 'Not Found', `API endpoint not found: ${c.req.path}`, {
      availableEndpoints: API_ENDPOINT_DIRECTORY,
    }),
    404,
  );
});

export default app;
