# my-block-explorer — container images
#
# Two build targets:
#   docker build --target api .   → Node 26 server (Hono + DuckDB + the SPA),
#                                  port 8201 — ONE origin, the default
#   docker build --target web .   → nginx serving only the static SPA, port 80
#
# The api image serves the UI itself (SERVE_STATIC_DIR), so browsers hit a
# single origin: no CORS pairing, no manual API URL, no port discovery.
# The web image is the static-hosting topology (CDN/Pages); there the SPA
# talks to whatever API URL the visitor enters, and that API must allow the
# page's origin via CORS_ALLOWED_ORIGINS / FRONTEND_URL.

# ----------------------------------------------------------------- base --
# Base images are pinned by digest (`image:tag@sha256:…`): a floating tag must
# never silently change what ships. Bump tag and digest together — resolve
# with `docker buildx imagetools inspect <image:tag>`. Digests resolved
# 2026-12-17 (multi-arch index digests).
ARG NODE_IMAGE=node:26-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818
ARG NGINX_IMAGE=nginx:alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8

FROM ${NODE_IMAGE} AS node-base
# pnpm version that produced pnpm-lock.yaml (lockfileVersion 9.0). Node 26
# no longer bundles corepack, so pnpm is installed through npm instead.
RUN npm install -g pnpm@11.22.0

# ------------------------------------------------- api: build the server --
FROM node-base AS api-build
# Deliberately no python3/make/g++: the DuckDB bindings ship prebuilt
# binaries (duckdb.node + libduckdb.so) and never compile, and nothing else
# in the dependency tree runs a build-from-source postinstall.
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# The api image serves the SPA from the same origin (single container,
# single port) — build both halves here. `pnpm build` = vite build + tsup.
RUN pnpm build

# ------------------------------------------ api: production dependencies --
FROM node-base AS api-deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# --------------------------------------------------------- api: runtime --
# Same digest-pinned base as every other Node stage (see NODE_IMAGE above).
FROM ${NODE_IMAGE} AS api
# Containers must bind wide to be reachable through a published port. With
# this explicit HOST the startup posture evaluates the real bind (and warns
# loudly while ADMIN_TOKEN is unset) instead of silently treating the
# container as loopback-only.
ENV NODE_ENV=production \
    PORT=8201 \
    HOST=0.0.0.0 \
    SERVE_STATIC_DIR=/app/dist/client
WORKDIR /app
# Non-root: everything the process needs is owned by `node` (uid/gid 1000).
COPY --from=api-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=api-build --chown=node:node /app/dist/server ./dist/server
COPY --from=api-build --chown=node:node /app/dist/client ./dist/client
# Boot-time auto-migration reads drizzle/*.sql from the package root (the
# runner resolves the directory relative to dist/server/*.js → /app/drizzle here)
COPY --chown=node:node drizzle ./drizzle
# src/version.ts resolves the app version from ../../package.json relative to
# the bundled dist/server/*.js — without it the version chip says "unknown".
COPY --chown=node:node package.json ./package.json
# DuckDB files live here (the single main DB plus the solc and metadata
# caches); bind-mount it.
# Created node-owned so an empty named/anonymous volume inherits that
# ownership; a bind mount keeps the host's uid (make ./data writable by 1000).
RUN mkdir -p data && chown node:node /app /app/data
VOLUME /app/data
EXPOSE 8201
# Everything from here runs unprivileged; the server and healthcheck need no
# other write access (temp files go to /tmp).
USER node
# node:26-slim ships no curl/wget — use Node's global fetch
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT ?? 8201)+'/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
ENTRYPOINT ["node", "dist/server/cli.js"]
# --no-open: there is no browser to launch inside a container (overridable)
CMD ["--no-open"]

# ------------------------------------------------ web: build the client --
FROM node-base AS web-build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build:client

# --------------------------------------------------------- web: runtime --
FROM ${NGINX_IMAGE} AS web
COPY --from=web-build /app/dist/client /usr/share/nginx/html
COPY <<'NGINX' /etc/nginx/conf.d/default.conf
server {
    listen 80;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;

    # Vite emits content-hashed filenames under /assets/
    location /assets/ {
        try_files $uri =404;
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # SPA fallback: client-side routes resolve to index.html
    location / {
        try_files $uri $uri/ /index.html;
    }
}
NGINX
EXPOSE 80
