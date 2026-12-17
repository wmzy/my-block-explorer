import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setGlobalDispatcher, EnvHttpProxyAgent } from 'undici';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import apiApp, {
  API_ENDPOINT_DIRECTORY,
  reconcileStartupState,
  startStartupReorgSweep,
} from './api-app';
import { db } from './database/init';
import { abortAllJobs } from './services/jobRuntime';
import { watchService } from './services/WatchService';
import { startReorgReconciler, stopReorgReconciler } from './services/reorgReconciler';
import { registerSelfDestructCloser } from './services/selfDestruct';
import { runStartupSecurityChecks } from './startupChecks';
import { setRateLimitPosture } from './middleware/rate-limit';
import { hostGuard, isLoopbackBind } from './middleware/host-check';
import { createStaticFrontendHandler } from './middleware/og-meta';
import { parseStrictInteger } from './util/strictInteger';

export type ServerOptions = {
  port?: number;
  /**
   * Directory holding the built SPA (index.html + assets). The CLI passes
   * the packaged `dist/client` when it exists, making one process serve UI
   * and API from the same origin. `null` = API-only (the historical
   * default; SERVE_STATIC_DIR in the environment still opts in).
   */
  serveStaticDir?: string | null;
};

// Pure mapping from the proxy env to EnvHttpProxyAgent options —
// exported for tests. null = no proxy env at all (no global dispatcher).
//
// EnvHttpProxyAgent, not a bare ProxyAgent: undici's ProxyAgent has no
// noProxy option at all (verified against the installed 8.x typings —
// only EnvHttpProxyAgent accepts one), and without a bypass the global
// dispatcher would drag LOOPBACK traffic through the proxy too — local
// anvil/hardhat nodes (127.0.0.1:8545) and this server's own probes die
// behind a corporate proxy that cannot reach the dev box. httpProxy and
// httpsProxy both take PROXY_URL so the single-URL precedence chain
// (HTTPS_PROXY > https_proxy > HTTP_PROXY > http_proxy) keeps routing
// both protocols exactly like the old bare ProxyAgent did; loopback
// stays direct unless the operator's own NO_PROXY says otherwise — an
// explicit NO_PROXY replaces the default list wholesale.
export function proxyDispatcherOptions(
  env: NodeJS.ProcessEnv = process.env,
): { httpProxy: string; httpsProxy: string; noProxy: string } | null {
  const proxyUrl = env.HTTPS_PROXY ?? env.https_proxy ?? env.HTTP_PROXY ?? env.http_proxy;
  if (!proxyUrl) return null;
  return {
    httpProxy: proxyUrl,
    httpsProxy: proxyUrl,
    noProxy: env.NO_PROXY ?? env.no_proxy ?? '127.0.0.1,localhost,::1',
  };
}

// Root-app response hardening. Deliberately NARROW: only the headers that
// hold for every response this server emits (API JSON, static assets, SPA
// fallback, sw.js, 403/404 errors — secureHeaders runs before the handler
// and writes onto whatever response comes back, SSE streams included).
//
// The CSP carries ONLY frame-ancestors 'none' (the anti-framing directive;
// X-Frame-Options: DENY is the legacy twin for pre-CSP browsers; both are
// set). No script-src/style-src/connect-src policy: the SPA's runtime
// needs are open-ended — user-configured RPC endpoints (plain-http local
// nodes, arbitrary explorer hosts), cross-origin ENS/IPFS/Sourcify image
// and metadata fetches — and a policy guessed without a browser pass over
// every view would fail silently in production. frame-ancestors 'none' is
// provably safe: nothing in the app is meant to be embedded in a frame.
//
// Everything else hono's secureHeaders defaults would add is switched OFF
// on purpose, because each one changes behavior beyond this app's
// contract: COOP/COEP/originAgentCluster partition or sever browsing
// contexts (breaks cross-origin popups/embeds), CORP same-origin would
// forbid a separately-hosted frontend from loading API responses, HSTS
// would commit the hostname to https for months including subdomains on
// an http deployment, the rest are legacy browser hints.
//
// Permissions-Policy denies the powerful capabilities this UI never uses
// (verified: no getUserMedia/geolocation/USB/PaymentRequest in src/).
// Clipboard is left alone — the copy buttons depend on it.
export const SECURE_HEADERS: NonNullable<Parameters<typeof secureHeaders>[0]> = {
  contentSecurityPolicy: { frameAncestors: ['\'none\''] },
  xFrameOptions: 'DENY',
  xContentTypeOptions: 'nosniff',
  referrerPolicy: 'strict-origin-when-cross-origin',
  permissionsPolicy: {
    camera: [],
    geolocation: [],
    microphone: [],
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  crossOriginOpenerPolicy: false,
  originAgentCluster: false,
  strictTransportSecurity: false,
  xDnsPrefetchControl: false,
  xDownloadOptions: false,
  xPermittedCrossDomainPolicies: false,
  xXssProtection: false,
};

/**
 * The app every socket request enters — API, static assets, SPA fallback,
 * sw.js, and every rejection alike. `surface` is whichever fetch handler
 * this server serves (apiApp alone, or the static-frontend wrapper around
 * it), so the response-hardening and Host-allowlist middlewares run once,
 * above ALL of it: the Host guard used to live only inside api-app, which
 * left `/`, `/index.html`, `/assets/…` and `/sw.js` reachable with any
 * Host header (the DNS-rebinding gap this ordering closes). api-app keeps
 * its own hostGuard too, for the dev bridge and other direct importers.
 *
 * node-server's fetch callback receives no ExecutionContext (only the env
 * carrying the socket, which getConnInfo needs), so none is forwarded.
 */
export function createRootApp(surface: Hono['fetch']): Hono {
  const root = new Hono();
  root.use('*', secureHeaders(SECURE_HEADERS));
  root.use('*', hostGuard);
  root.all('*', c => surface(c.req.raw, c.env));
  return root;
}

/**
 * One-line operator message for a listen failure. Port-in-use is the
 * common case (a second instance, or another service on 8201) and gets
 * the exact port, the likely cause, and a command that names the holder;
 * the other errno cases get their own cause. No stack trace: the error's
 * code is the whole story and the raw stack is noise in a boot log.
 */
export function listenErrorMessage(
  error: NodeJS.ErrnoException,
  target: { host: string; port: number },
): string {
  const where = `${target.host}:${target.port}`;
  if (error.code === 'EADDRINUSE') {
    return (
      `Cannot listen on ${where} — port ${target.port} is already in use ` +
      `(another my-block-explorer instance or a different service). ` +
      `Find the holder with: lsof -i :${target.port} — stop it, or start on another port (--port <n>).`
    );
  }
  if (error.code === 'EACCES') {
    return (
      `Cannot listen on ${where} — permission denied (ports below 1024 need privileges, ` +
      'or the address is protected). Choose an unprivileged port (--port <n>).'
    );
  }
  if (error.code === 'EADDRNOTAVAIL') {
    return `Cannot listen on ${where} — the address is not assigned to this machine. Check HOST / --host.`;
  }
  return `Cannot listen on ${where} — ${error.code ?? 'listen failed'}: ${error.message}`;
}

export async function createServer(options: ServerOptions = {}) {
  // Strict decimal parse: parseInt() accepted a valid prefix and ignored
  // the rest, so PORT=8201abc bound 8201 and PORT=1e3 bound 1 — a
  // silently different port than the operator wrote. Junk falls back to
  // the documented default rather than handing NaN to serve(). The CLI
  // --port flag already routes through the same parser.
  const port = options.port ?? parseStrictInteger(process.env.PORT) ?? 8201;
  // Default to the loopback bind: an unset HOST must mean "local dev", never
  // "all interfaces". Passing undefined to serve() would make Node bind ::
  // (dual-stack, LAN-reachable) while startupChecks treats unset HOST as
  // loopback — the exact posture inversion this default closes. The default
  // is the IPv4 literal 127.0.0.1, NOT 'localhost': Node resolves 'localhost'
  // to a single stack (on Linux often ::1 only), which silently breaks every
  // IPv4-literal loopback consumer (the MCP default EXPLORER_API_URL,
  // curl-by-IP, docker healthchecks); browsers probing 'localhost' still
  // reach an IPv4 bind via happy-eyeballs. Explicit HOST (e.g.
  // HOST=0.0.0.0 in the Docker api image) still overrides, and the startup
  // posture then evaluates the real bind. An EMPTY or whitespace-only HOST
  // (e.g. `HOST=` in a compose file) falls back the same way: Node's
  // listen() turns '' into the wildcard bind, so keeping it would recreate
  // the posture inversion above; trimming also keeps the real bind spelling
  // in sync with what isLoopbackBind() classified.
  const configuredHost = process.env.HOST?.trim();
  const hostname =
    configuredHost === undefined || configuredHost === '' ? '127.0.0.1' : configuredHost;

  // Public-binding posture, evaluated before listen: refuse to start with
  // ENABLE_DEBUG_API on a non-loopback HOST (unless ALLOW_INSECURE_START=1)
  // and warn when mutating endpoints run without ADMIN_TOKEN.
  runStartupSecurityChecks();

  // Rate limits bound a REMOTE client's cost. Only a loopback bind makes the
  // single local user the only possible client, so the public-API buckets
  // (10/min · burst 3) would self-DoS normal browsing: relax 10x for that
  // posture, keep documented limits for every other bind. The BIND ADDRESS
  // alone decides it (middleware/host-check.ts isLoopbackBind): a wildcard
  // (HOST=0.0.0.0 / ::, the Docker default) or any non-loopback address is
  // reachable by network peers and is 'exposed', whatever ALLOWED_HOSTS
  // says; no request header (Host, X-Forwarded-*) can move the posture —
  // the old allowlist reader classed a wildcard bind as 'local'.
  // See middleware/host-check.ts + rate-limit.ts.
  setRateLimitPosture(isLoopbackBind() ? 'local' : 'exposed');

  const proxyOptions = proxyDispatcherOptions();

  if (proxyOptions) {
    setGlobalDispatcher(new EnvHttpProxyAgent(proxyOptions));
  }

  // Static frontend hosting (same-origin default).
  //
  // The CLI resolves the packaged `dist/client` and passes it as
  // serveStaticDir, so the shipped product is ONE process on ONE origin:
  // no service discovery over localhost ports, no CORS pairing, no
  // hosted-page → localhost request (which browsers block or gate behind a
  // local-network permission). Per-route og/twitter meta is injected into
  // HTML navigations for JS-less clients (crawlers, unfurlers) via
  // src/middleware/og-meta.ts.
  //
  // Explicit SERVE_STATIC_DIR still wins (and `null` keeps API-only for
  // callers that embed createServer).
  const SERVE_STATIC_DIR = options.serveStaticDir ?? process.env.SERVE_STATIC_DIR;
  let surface: Hono['fetch'] = apiApp.fetch;

  if (SERVE_STATIC_DIR) {
    if (!existsSync(join(SERVE_STATIC_DIR, 'index.html'))) {
      console.error(
        `SERVE_STATIC_DIR is set to '${SERVE_STATIC_DIR}' but no index.html exists there. ` +
        'Point it at a built frontend (pnpm build:client output, e.g. ./dist/client) or unset it to run API-only.',
      );
      process.exit(1);
    }
    surface = createStaticFrontendHandler({
      staticDir: SERVE_STATIC_DIR,
      apiFetch: apiApp.fetch,
    });
  }

  // Hardened, Host-guarded root app above whichever surface this boot chose.
  const fetchHandler = createRootApp(surface).fetch;

  // Zombie-walk reconciliation (stranded 'running' rows → 'error') must
  // land BEFORE the listener exists: awaited here so the blanket UPDATE
  // can never race a job this same process just started — the old
  // fire-and-forget call in api-app's module scope could flip a fresh job
  // between listen and the UPDATE committing. Never throws (failures are
  // logged inside reconcileStartupState); boot proceeds regardless.
  //
  // The receipt VERIFICATION sweep is the other half and is deliberately
  // NOT awaited here: it makes up to REORG_RECONCILE_ROW_CAP serial
  // eth_getTransactionReceipt calls per contract against the user's RPC
  // endpoints, so it must never decide when the listener comes up. It
  // starts in the listening callback below (startStartupReorgSweep), and
  // `startupSweep` is awaited only by shutdown/teardown so the process
  // does not exit out from under it.
  await reconcileStartupState();
  let startupSweep: Promise<void> = Promise.resolve();

  // Background lifecycle starts only here (never at api-app import): the
  // watch tick interval belongs to a running server, and the shutdown
  // below stops it before DuckDB closes. Importing the API app — a test,
  // a type-level script — must have no background side effects.
  watchService.start();
  // Finality trails the head, so the boot sweep alone leaves reorged rows
  // behind for however long the process runs. Single-flight, unref'd, and
  // no RPC when nothing is unfinalized.
  startReorgReconciler();

  const server = serve(
    {
      fetch: fetchHandler,
      port,
      hostname,
    },
    info => {
      console.log(`Server is running on http://localhost:${info.port}`);
      console.log(`API Info: http://localhost:${info.port}/api`);
      console.log(`Health Check: http://localhost:${info.port}/api/health`);

      console.log('');
      console.log('Available endpoints:');
      // Rendered from api-app's single directory (the same array the
      // /api index and the 404 availableEndpoints hint quote) so the
      // banner can never advertise a path that was never mounted.
      for (const endpoint of API_ENDPOINT_DIRECTORY) {
        console.log(`  GET ${endpoint}`);
      }

      if (SERVE_STATIC_DIR) {
        console.log('  GET /                   - Frontend application');
        console.log(
          `  (static dir: ${SERVE_STATIC_DIR}; HTML navigations get og/twitter meta injected)`,
        );
      }

      // Post-listen, fire-and-forget: the receipt sweep never rejects
      // (failures are logged inside api-app's startStartupReorgSweep) and
      // writes only contract_events, so a job started right now cannot be
      // flipped by it. The listener is up either way.
      startupSweep = startStartupReorgSweep();
    },
  );

  let shutdownStarted = false;

  // Ticker/persisted-job drain + DuckDB checkpoint, shared by the graceful
  // shutdown and the failed-listen path: a boot that could not listen still
  // opened the database (single-writer lock) and registered tickers, so it
  // must release them before exiting non-zero — otherwise the operator's
  // retry on another port fails to acquire the DuckDB file lock.
  const releaseResources = async (): Promise<void> => {
    try {
      // Tickers first, then persisted jobs: each walk persists its own
      // close-out checkpoint (paused/error) while DuckDB is still open.
      // The 5s force-exit timer below bounds the whole sequence — a walk
      // stuck in a provider timeout cannot hold shutdown open.
      watchService.stop();
      await stopReorgReconciler();
      // Started in the listening callback; never rejects. Awaiting it here
      // keeps a half-finished sweep from writing after the DB close.
      await startupSweep;
      await abortAllJobs();
    } catch (error) {
      console.warn('Shutdown job drain failed:', error);
    }
    try {
      await db.$client.end?.();
    } catch (error) {
      console.warn('Shutdown checkpoint failed:', error);
    }
  };

  // A listen failure (port in use, privileged port, unassignable address)
  // arrives as this event; unhandled, Node prints the raw errno stack and
  // keeps going. One plain line with the port and the way out, the same
  // resource release as a shutdown, then a non-zero exit — a server that
  // never listened must never look healthy to a supervisor.
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(listenErrorMessage(error, { host: hostname, port }));
    const forceExitTimer = setTimeout(() => {
      console.warn('Cleanup after a failed listen did not finish within 3s, forcing exit.');
      process.exit(1);
    }, 3000);
    forceExitTimer.unref?.();
    void releaseResources().then(() => {
      clearTimeout(forceExitTimer);
      process.exit(1);
    });
  });

  const shutdown = async () => {
    // A second signal means "stop waiting" — abandon in-flight cleanup.
    if (shutdownStarted) {
      console.log('Second shutdown signal received, exiting immediately.');
      process.exit(1);
    }
    shutdownStarted = true;

    console.log('Shutting down gracefully...');
    await releaseResources();
    // Idle keep-alive sockets hold close() open forever — destroy them so
    // the callback can actually fire. serve()'s declared return type covers
    // http2 variants that lack this method; our options always build a
    // plain http.Server, hence the narrowing guard.
    if ('closeAllConnections' in server) server.closeAllConnections();
    // Bound the wait regardless: anything still blocking close() (in-flight
    // request, stray handle) must not turn SIGTERM into a hang.
    const forceExitTimer = setTimeout(() => {
      console.warn('Graceful shutdown did not finish within 5s, forcing exit.');
      process.exit(1);
    }, 5000);
    forceExitTimer.unref?.();
    server.close(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  // Self-destruct closer for POST /api/ops/uninstall (services/
  // selfDestruct.ts): same teardown shape as the signal handler, minus
  // process.exit — the caller continues into data deletion and exits with
  // a code that reports whether every target was removed. Registered here
  // (not in api-app) because only this file owns the server handle.
  registerSelfDestructCloser(async () => {
    if ('closeAllConnections' in server) server.closeAllConnections();
    await new Promise<void>(resolve => {
      server.close(() => resolve());
    });
  });

  return { server, port };
}
