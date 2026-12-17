import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wyw from '@wyw-in-js/vite';
import hazeCss from 'vite-plugin-haze-ui';
import path from 'path';
import type { Plugin } from 'vite';
// Relative imports of dependency-free modules — safe for esbuild's config
// bundling (no @/ alias resolution; see cors-origins.ts header).
import { allowedCorsOriginList } from './src/middleware/cors-origins';
import { injectSameOriginMarker } from './src/util/sameOriginMarker';

// Default dev API: the standalone server `scripts/dev.mjs` starts with
// `pnpm dev` (same process shape as production). Override with
// API_PROXY_TARGET when running the API yourself on another port.
const DEV_API_TARGET = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8201';

// Dev-only marker: Vite proxies /api to the standalone explorer server
// (server.proxy below), so this document and its API share one origin.
// The frontend then skips the localhost:8201–8205 scan and talks to its own
// origin — the exact contract the production server establishes by serving
// the built SPA itself. A built (Pages) bundle never carries the marker.
//
// There is deliberately NO in-process Hono bridge here anymore: it was a
// second HTTP stack that buffered every response (`await response.text()`),
// so SSE streams never delivered in dev (live blocks silently fell back to
// polling), startup reconciliation never ran, and watch ticks started from
// the route module's import. Dev now runs the real server, so streaming,
// migrations, reconciliation and job lifecycle are the ones production runs.
function devSameOriginMarker(): Plugin {
  return {
    name: 'dev-same-origin-marker',
    apply: 'serve',
    transformIndexHtml(html) {
      return injectSameOriginMarker(html);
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
    devSameOriginMarker(),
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
    // No client sourcemaps: nothing consumes them (no error reporter ships;
    // public/sw.js caches built assets by pathname, never a .map manifest)
    // and they were 8.6 MB of the 12 MB dist/client. Server sourcemaps are
    // separate (tsup.config.ts).
    sourcemap: false,
    target: 'esnext',
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/'))
            return 'vendor';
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
    // One edge for the dev session: /api requests reach the real server
    // (http-proxy streams response bodies, so SSE works). The browser sees
    // a same-origin request; the API sees the browser's real socket
    // (127.0.0.1) and Origin, so the URL-redaction and cross-site-write
    // policies evaluate exactly as in production.
    proxy: {
      '/api': {
        target: DEV_API_TARGET,
        changeOrigin: false,
      },
    },
  },
  publicDir: path.resolve(__dirname, 'public'),
});
