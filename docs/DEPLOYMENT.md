# Deployment

My Block Explorer is a **self-hosted, single-user** developer tool, not a
multi-tenant web service. This document describes the deployment shapes that
actually exist in the code.

## The model in one paragraph

The frontend is a static SPA (Vite build). The backend is a Hono API server
backed by local DuckDB files. The frontend finds the API either implicitly (dev
bridge, same origin) or via **localhost service discovery**
(`src/hooks/useAutoDiscovery.ts` scans ports 8201-8205 probing `/api/health`) —
and when discovery can't work (hosted frontend), the user types the backend URL
into the setup screen once. Ephemeral data (balances, latest blocks) never goes
through your backend at all: the browser talks to RPC providers directly.

## Deployment shapes

### 1. Local development (default)

```bash
pnpm dev            # API on :8201, then Vite on http://localhost:3000 proxying /api
```

`scripts/dev.mjs` starts the REAL API first (DuckDB, migrations, job lifecycle)
and waits for `/api/health` before Vite starts; Vite only proxies `/api`, so
dev and production share one HTTP stack and SSE streams correctly.

Alternative: `pnpm dev:server` runs the API standalone on 8201
(`tsx watch src/cli.ts --port 8201 --no-open`); the frontend at `localhost:3000`
will auto-discover it. Do **not** run the bridged instance and a standalone
instance against the same database files at the same time — see the
single-writer warning below.

### 2. Local production (recommended for real use)

```bash
pnpm build          # dist/client (SPA) + dist/server (API)
pnpm start          # ONE origin: SPA + API on http://localhost:8201
```

`dist/server/cli.js` serves the built SPA itself (same origin as the API), so
there is nothing to configure: open `http://localhost:8201/`. This is the
recommended production shape. To use static hosting instead, deploy
`dist/client` to a CDN and point the page at the API URL:

- If the SPA is opened from a non-localhost origin, auto-discovery cannot find
  the backend (it only scans `localhost`) — the user enters the backend URL
  manually in the setup screen; it persists in localStorage.
- That backend must allow the page's origin (`CORS_ALLOWED_ORIGINS`), and it
  rejects cross-site writes (`403 cross_site_write_rejected`) — only the
  allowlisted origin passes.

### 3. Hosted frontend + your own backend

This is what the live demo does: `pnpm build:pages` builds the SPA with
`VITE_BASE=/my-block-explorer/` for GitHub Pages. Every visitor who wants full
functionality runs their own backend (shape 2) and enters its URL into the setup
screen — the hosted page cannot and does not proxy API traffic, and it never
learns anything about your backend beyond the requests your own browser makes to
it.

A hosted frontend **cannot auto-discover a remote backend**: discovery is a
localhost port scan. Manual URL entry is the supported path, by design.

### 4. Docker (api image serves the SPA; optional static web image)

The repo ships a multi-target `Dockerfile` (plus `.dockerignore` and
`compose.yaml`). `compose.yaml` runs ONE container — the api image — on **8201**.
Base images are pinned by digest (`image:tag@sha256:…`); bump tag and digest
together (`docker buildx imagetools inspect node:<tag>`).

- **`api`** — Node 26 (slim) with production dependencies, `dist/server` and
  `dist/client` (`SERVE_STATIC_DIR=/app/dist/client`), listening on **8201**,
  running as the unprivileged `node` user (uid 1000). DuckDB files under
  `/app/data` (declared as a `VOLUME`). One origin means no
  CORS pairing and no manual API URL. The entrypoint is
  `node dist/server/cli.js` with `--no-open` (there
  is no browser in a container); pass extra CLI flags (e.g. `--port 8202`) as
  the container command. A `HEALTHCHECK` polls `GET /api/health` with a Node
  `fetch` one-liner (slim images ship no curl). Boot-time auto-migration runs
  from `/app/drizzle/*.sql` baked into the image.
- **`web`** — `nginx:alpine` serving `dist/client` with an SPA fallback
  (`try_files … /index.html`) on port 80. The image is **chain- and API-agnostic
  static hosting**: the frontend discovers the API at runtime in the browser, so
  the web image contains no API URL and needs no rebuild when you change chains
  or backends.

Build and run each target directly:

```bash
docker build --target api -t my-block-explorer-api .
docker run -d --name explorer-api -p 8201:8201 -v "$PWD/data:/app/data" my-block-explorer-api
# optional hardening: -e ADMIN_TOKEN=... -e CORS_ALLOWED_ORIGINS=http://your-host:3000

docker build --target web -t my-block-explorer-web .
docker run -d --name explorer-web -p 3000:80 my-block-explorer-web
```

Bind-mount note: on SELinux distros (Fedora/RHEL) the API cannot open its DuckDB
files in a plain bind mount — the kernel denies access and every boot-time query
fails — so use `-v "$PWD/data:/app/data:Z"` (the compose file already does).
Because the container runs as uid 1000, the host directory must already exist
and be writable by that user: `mkdir -p data` before the first run, and for a
directory created by an older root-running image `sudo chown -R 1000:1000 data`.
Without any bind mount you get an anonymous volume that works but may be pruned
by Docker.

Or both at once with compose (same ports, same bind mount):

```bash
docker compose up -d --build
```

**One origin.** `compose.yaml` publishes 8201 and the api container serves the
SPA and the API together, so the UI is `http://localhost:8201/` (or
`http://<your-host>:8201/`) with zero pairing. The `web` target remains
available for CDN/static hosting: in that topology the page is served from a
different origin, the visitor enters the API URL once, and the API must allow
that origin via `CORS_ALLOWED_ORIGINS` (e.g. `http://192.168.1.10:3000`).
Without the allowlist the browser blocks every cross-origin API read, and the
cross-site write guard rejects every mutation.

**Data persistence:** everything durable lives in `/app/data` (the single
`blockchain.db`; `data/chains/` may hold legacy files). Mount a host directory
(`-v ./data:/app/data`, or the compose volume) or you get an anonymous volume
that Docker may prune. Back up that directory; it is the whole database.

**Security notes (same two-tier model as everywhere else):**

- With no env set, read endpoints are open and opt-in-gated writes pass through
  — fine when only your own browser can reach port 8201. The moment the API is
  reachable from anything else (published port on a shared host, LAN exposure),
  set `ADMIN_TOKEN` (gates core-workflow writes and the fail-closed SQL
  console) and restrict `CORS_ALLOWED_ORIGINS`,
  or keep the API unpublished and front it with the authenticated reverse proxy
  above.
- **Keep `ENABLE_DEBUG_API=1` off in a container others can reach** — it mounts
  an arbitrary-SQL endpoint (`POST /debug/db/query`). It is fail-closed on
  `ADMIN_TOKEN` (403 without the token), but arbitrary SQL behind one shared
  token is still more exposure than a reachable host needs.
- Still one writer per DuckDB file: don't point two `api` containers (or a
  container and a host process) at the same `data/` directory.

Native-module note: `@duckdb/node-bindings-linux-x64` ships prebuilt binaries
and is the only native dependency, so no builder stage installs a compile
toolchain. The runtime image is plain `node:26-slim` with the installed
`node_modules` copied in — no toolchain shipped.

## Warnings you must not skip

1. **DuckDB is single-writer per file.** `data/blockchain.db` accepts exactly
   one writing process. Never point two server instances at the same data
   directory, and don't run the Vite-bridged API and a standalone server
   simultaneously against the same file.
2. **Write endpoints are gated in two tiers** (middleware in
   `src/middleware/admin-token.ts`; both check the `x-admin-token` header
   against `ADMIN_TOKEN` with `timingSafeEqual`):
   - **Opt-in workflow writes** (`requireAdminTokenIfConfigured`): enforced
     **only when `ADMIN_TOKEN` is set** — with the variable unset the request
     passes straight through, so a zero-config local session works out of the
     box. This tier covers, verbatim from `src/routes/*.ts`:
     - the seven event-range mutations:
       `POST /api/chains/:chainId/contracts/:address/events/ranges`,
       `POST …/events/ranges/quick`, `PATCH …/events/ranges/:rangeId`,
       `DELETE …/events/ranges/:rangeId`, and
       `POST …/events/ranges/:rangeId/start`, `/pause`, `/resume`
       (`src/routes/events.ts`)
     - `POST /api/rpc-configs` and `DELETE /api/rpc-configs/:chainId`
       (`src/routes/rpc-config.ts`)
     - `POST /api/chains/:chainId/contracts/:address/clear-cache`
       (`src/routes/contracts.ts`)
     - `DELETE /api/chains/:chainId/contracts/:address/storage-layout/cache`
       (`src/routes/storage.ts`)
   - **Fail-closed admin surface** (`requireAdminToken`): rejected with 403
     whenever `ADMIN_TOKEN` is unset **or** the header doesn't match — there is
     no default token. Covers the SQL console subtree
     (`app.use('/sql/*', …)` in `src/routes/sql.ts`).
   - **Dev-only debug surface**: `ENABLE_DEBUG_API=1` mounts
     `POST /debug/db/query` — arbitrary SQL against your databases
     (`src/routes/debug.ts`). It is not mounted at all by default and, once
     mounted, is fail-closed on `ADMIN_TOKEN` (403 without the token); the only
     safe setting for a reachable host is still _unset_.
     Never enable it there.

   With `ADMIN_TOKEN` unset, the opt-in writes above are open to anyone who can
   reach the API. On the single-user local trust model this is fine; if anything
   other than your own browser can reach the API, set `ADMIN_TOKEN` (and
   restrict CORS origins) or **put it behind a reverse proxy with
   authentication** (nginx basic auth, mTLS, an OAuth proxy, …). This is the
   required mitigation, not an option.

### Reverse proxy sketch (only if you must expose the API)

```nginx
server {
    listen 443 ssl;
    server_name explorer-api.example.com;

    # Auth in front of EVERYTHING, including the opt-in-gated writes that
    # stay open while ADMIN_TOKEN is unset:
    auth_basic "explorer";
    auth_basic_user_file /etc/nginx/.htpasswd;

    location / {
        proxy_pass http://127.0.0.1:8201;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

Then have the frontend talk to `https://explorer-api.example.com` (manual URL
entry) and set `ADMIN_TOKEN` on the backend.

## PWA behavior (service worker)

The built frontend ships as an installable PWA (`public/manifest.webmanifest`
+ `public/sw.js`, registered only in production builds — the dev server is
never controlled).

- **What is cached:** the app shell only — the SPA document (network-first,
  cached under one key so any route boots offline) and content-hashed
  `/assets/*` (cache-first, immutable). Favicon/manifest/icons use
  stale-while-revalidate. Cache names are version-bumped in `sw.js`; old
  versions are deleted on activation.
- **What is never cached:** the backend API (`/api/*` incl. SSE streams),
  cross-origin traffic (RPC providers, DefiLlama, …) and every non-GET
  request. Offline, the cached shell boots and the app's own failure states
  (backend-offline banners, RPC error cards) tell the truth about the
  network. A first visit that never completed gets an inline "You are
  offline" page instead of the shell.
- **Updates:** when a new build's worker finishes installing behind the old
  one, a persistent toast offers Reload (`src/util/pwa.ts` →
  `SKIP_WAITING` → single reload on `controllerchange`).
- **Subpath deploys:** the manifest uses relative `start_url`/`scope` and the
  worker derives its prefix from `self.registration.scope`, so the same
  files serve both `/` and `/my-block-explorer/` (`VITE_BASE`) deployments.
- **HTTPS or localhost:** browsers only register service workers on secure
  origins; plain-HTTP LAN hosts install nothing (the app still works — the
  worker is an enhancement).

## What does NOT exist (removed stale guidance)

Earlier versions of this document described Cloudflare Workers proxies,
`VITE_API_URL` environment wiring, a `/api` proxy through Pages Functions, and
PM2 multi-instance deployments. None of that exists in the code: there is no
`VITE_API_URL` mechanism, no API proxying from the static host, and no cluster
story (see single-writer warning above). Don't re-add them to docs without
implementing them. Docker images _do_ exist now (shape 4) — as packaging for the
single-instance shapes above, not as a scaling story.
