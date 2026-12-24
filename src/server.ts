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
import { artifactVerifyService } from './services/ArtifactVerifyService';
import { registerSelfDestructCloser } from './services/selfDestruct';
import { runStartupSecurityChecks } from './startupChecks';
import { setRateLimitPosture } from './middleware/rate-limit';
import { hostGuard, isLoopbackBind } from './middleware/host-check';
import { createStaticFrontendHandler } from './middleware/og-meta';
import { parseStrictInteger } from './util/strictInteger';

export type ServerOptions = {
  port?: number;
  serveStaticDir?: string | null;
};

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

export const SECURE_HEADERS: NonNullable<Parameters<typeof secureHeaders>[0]> = {
  // Keep security headers a route sets itself (the token-logo endpoint serves bytes with
  // `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`).
  overwrite: false,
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

export function createRootApp(surface: Hono['fetch']): Hono {
  const root = new Hono();
  root.use('*', secureHeaders(SECURE_HEADERS));
  root.use('*', hostGuard);
  root.all('*', c => surface(c.req.raw, c.env));
  return root;
}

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
  const port = options.port ?? parseStrictInteger(process.env.PORT) ?? 8201;
  const configuredHost = process.env.HOST?.trim();
  const hostname =
    configuredHost === undefined || configuredHost === '' ? '127.0.0.1' : configuredHost;

  runStartupSecurityChecks();

  setRateLimitPosture(isLoopbackBind() ? 'local' : 'exposed');

  const proxyOptions = proxyDispatcherOptions();

  if (proxyOptions) {
    setGlobalDispatcher(new EnvHttpProxyAgent(proxyOptions));
  }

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

  const fetchHandler = createRootApp(surface).fetch;

  await reconcileStartupState();
  let startupSweep: Promise<void> = Promise.resolve();

  watchService.start();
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
      for (const endpoint of API_ENDPOINT_DIRECTORY) {
        console.log(`  GET ${endpoint}`);
      }

      if (SERVE_STATIC_DIR) {
        console.log('  GET /                   - Frontend application');
        console.log(
          `  (static dir: ${SERVE_STATIC_DIR}; HTML navigations get og/twitter meta injected)`,
        );
      }

      startupSweep = startStartupReorgSweep();
      void artifactVerifyService.startupScan();
    },
  );

  let shutdownStarted = false;

  const releaseResources = async (): Promise<void> => {
    try {
      watchService.stop();
      await stopReorgReconciler();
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
    if (shutdownStarted) {
      console.log('Second shutdown signal received, exiting immediately.');
      process.exit(1);
    }
    shutdownStarted = true;

    console.log('Shutting down gracefully...');
    await releaseResources();
    if ('closeAllConnections' in server) server.closeAllConnections();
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

  registerSelfDestructCloser(async () => {
    if ('closeAllConnections' in server) server.closeAllConnections();
    await new Promise<void>(resolve => {
      server.close(() => resolve());
    });
  });

  return { server, port };
}
