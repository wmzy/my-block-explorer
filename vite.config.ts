import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wyw from '@wyw-in-js/vite';
import hazeCss from 'vite-plugin-haze-ui';
import path from 'path';
import type { Plugin } from 'vite';
// These relative imports must stay dependency-free: esbuild bundles this config without `@/`.
import { allowedCorsOriginList } from './src/middleware/cors-origins';
import { injectSameOriginMarker } from './src/util/sameOriginMarker';

const DEV_API_TARGET = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8201';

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
    cors: {
      origin: allowedCorsOriginList(),
      methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Admin-Token'],
      credentials: true,
    },
    proxy: {
      '/api': {
        target: DEV_API_TARGET,
        changeOrigin: false,
      },
    },
  },
  publicDir: path.resolve(__dirname, 'public'),
});
