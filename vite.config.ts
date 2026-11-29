import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wyw from '@wyw-in-js/vite';
import hazeCss from 'vite-plugin-haze-ui';
import path from 'path';
import type { Plugin } from 'vite';
// Relative import of a dependency-free module — safe for esbuild's config
// bundling (no @/ alias resolution needed; see cors-origins.ts header).
import { allowedCorsOriginList, isLoopbackRemoteAddress } from './src/middleware/cors-origins';
import { injectSameOriginMarker } from './src/utils/sameOriginMarker';

// Custom plugin to integrate Hono API app
function honoApiPlugin(): Plugin {
  return {
    name: 'hono-api',
    // Dev only: the bridged API exists only in the Vite server. A built
    // (Pages) bundle must NOT claim it is API-served, or it would skip
    // discovery and call a nonexistent same-origin /api.
    apply: 'serve',
    // The bridged API is same-origin at the Vite server's own address —
    // mark the document so the frontend uses it directly instead of
    // scanning localhost:8201-8205 and falling back to RPC-only mode.
    transformIndexHtml(html) {
      return injectSameOriginMarker(html);
    },
    configureServer(server) {
      server.middlewares.use('/api', async (req, res, next) => {
        // CORS (including OPTIONS preflights) is NOT handled here: every
        // request, preflight included, goes through the Hono app, whose
        // corsMiddleware answers with the shared allowlist policy
        // (cors-origins.ts) — the same one governing server.cors below.
        try {
          // Dynamically import the API app to support HMR
          const { default: apiApp } = await import('./src/api-app');

          // Convert Node.js request to Hono request
          // Restore the full path including /api prefix
          const fullPath = '/api' + (req.url || '');
          const url = new URL(fullPath, `http://${req.headers.host}`);

          // Handle request body for POST/PUT/PATCH requests
          let body: string | undefined = undefined;
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            body = await new Promise<string>((resolve, reject) => {
              let data = '';
              req.on('data', chunk => {
                data += chunk;
              });
              req.on('end', () => {
                resolve(data);
              });
              req.on('error', reject);
            });
          }

          // Same-origin GET fetches omit the Origin header by spec, but the
          // API's URL-redaction policy treats Origin-less requests as
          // untrusted (fail-closed without socket info — this in-process
          // bridge has none). The dev server's own page IS the same-origin
          // reader, so synthesize the request's own host as Origin — but
          // only when the connection comes from this machine: Host is
          // client-controlled (a LAN peer can send `Host: localhost` at the
          // `host: true` listener), and a forged loopback Origin would grant
          // that peer full unredacted RPC URLs with embedded provider API
          // keys. Remote Origin-less requests keep the fail-closed no-Origin
          // behavior. Dev bridge only: the standalone server never runs
          // this code.
          const headers: Record<string, string> = {
            ...(req.headers as Record<string, string>),
          };
          if (!headers.origin && headers.host && isLoopbackRemoteAddress(req.socket.remoteAddress)) {
            headers.origin = `http://${headers.host}`;
          }

          const request = new Request(url.toString(), {
            method: req.method,
            headers: headers,
            body: body,
          });

          // Get response from Hono app
          const response = await apiApp.fetch(request);

          // Convert Hono response to Node.js response. Headers come from the
          // Hono app only — its corsMiddleware decides Access-Control-*.
          res.statusCode = response.status;

          // Set headers
          response.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });

          // Send body
          const responseBody = await response.text();
          res.end(responseBody);
        } catch (error) {
          console.error('API Error:', error);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Internal Server Error' }));
        }
      });
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [
    // On-demand CSS collection: scans haze-ui named imports and injects the
    // matching CSS side-effect imports (mechanism: vite-plugin-haze-ui README).
    hazeCss(),
    react({
      exclude: ['node_modules/**'],
    }),
    wyw({
      sourceMap: process.env.NODE_ENV !== 'production',
      displayName: process.env.NODE_ENV !== 'production',
      exclude: ['node_modules/**'],
    }),
    honoApiPlugin(),
  ],
  root: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: './dist/client',
    emptyOutDir: true,
    sourcemap: true,
    target: 'esnext',
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/'))
            return 'vendor';
          if (id.includes('node_modules/echarts')) return 'charts';
        },
      },
    },
  },
  server: {
    port: parseInt(process.env.PORT || '3000'),
    host: true,
    // Dev-server CORS uses the SAME allowlist as the Hono API middleware
    // (single source of truth: src/middleware/cors-origins.ts — imported
    // relatively, dependency-free, so esbuild can inline it into this
    // config without @/ alias resolution). The previous `origin: true`
    // echoed ANY origin with credentials, which both exposed dev assets
    // cross-origin and approved preflights for cross-origin /api writes
    // ahead of the API's own gate.
    cors: {
      origin: allowedCorsOriginList(),
      methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Admin-Token'],
      credentials: true,
    },
  },
  publicDir: path.resolve(__dirname, 'public'),
  ssr: {
    noExternal: ['hono'],
  },
});
