# Deployment

My Block Explorer is a **self-hosted, single-user** developer tool, not a
multi-tenant web service. This page covers the deployment topologies that exist
in the code.

## The model in one paragraph

The frontend is a static SPA (Vite build). The backend is a Hono API server
backed by a local DuckDB file. The frontend finds the API either implicitly
(same origin / dev proxy) or via **localhost service discovery**
(`src/hooks/useAutoDiscovery.ts` scans ports 8201-8205 probing `/api/health`) —
and when discovery can't work (hosted frontend), the user types the backend URL
into the setup screen once. Ephemeral data (balances, latest blocks) never goes
through your backend at all: the browser talks to RPC providers directly. The
three run modes (RPC-only / local backend / shared deployment) are defined in
[INSTALLATION.md](./INSTALLATION.md#three-ways-to-run-it), the data planes in
[ARCHITECTURE.md](./ARCHITECTURE.md), and the trust model — every request guard
and both admin tiers — in [SECURITY.md](./SECURITY.md); none of that is repeated
here.

## Topologies

### 1. Local production

Run mode 2 as shipped: `pnpm build` then `pnpm start`, or
`npx my-block-explorer` from the published package.

```bash
pnpm build          # dist/client (SPA) + dist/server (API)
pnpm start          # ONE origin: SPA + API on http://localhost:8201
```

`dist/server/cli.js` serves the built SPA itself (same origin as the API), so
there is nothing to configure: open `http://localhost:8201/`. This is the
recommended production shape. The development shape (`pnpm dev`, which runs the
same real API behind a Vite proxy) is described in
[CONTRIBUTING.md](./CONTRIBUTING.md#dev-topology-warnings).

### 2. Docker

Run modes 2 and 3 in containers. The repo ships a multi-target `Dockerfile`
(plus `.dockerignore` and `compose.yaml`). `compose.yaml` runs ONE container —
the api image — on **8201**. Base images are pinned by digest
(`image:tag@sha256:…`); bump tag and digest together
(`docker buildx imagetools inspect node:<tag>`).

- **`api`** — Node 26 (slim) with production dependencies, `dist/server` and
  `dist/client` (`SERVE_STATIC_DIR=/app/dist/client`), listening on **8201**,
  running as the unprivileged `node` user (uid 1000). DuckDB files under
  `/app/data` (declared as a `VOLUME`). One origin means no CORS pairing and no
  manual API URL. The entrypoint is `node dist/server/cli.js` with `--no-open`
  (there is no browser in a container); pass extra CLI flags (e.g.
  `--port 8202`) as the container command. A `HEALTHCHECK` polls
  `GET /api/health` with a Node `fetch` one-liner (slim images ship no curl).
  Boot-time auto-migration runs from `/app/drizzle/*.sql` baked into the image.
- **`web`** — `nginx:alpine` serving `dist/client` with an SPA fallback
  (`try_files … /index.html`) on port 80. The image is **chain- and API-agnostic
  static hosting**: the frontend discovers the API at runtime in the browser, so
  the web image contains no API URL and needs no rebuild when you change chains
  or backends.

Build and run each target directly:

```bash
docker build --target api -t my-block-explorer-api .
docker run -d --name explorer-api -p 127.0.0.1:8201:8201 -v "$PWD/data:/app/data" my-block-explorer-api
# optional hardening (see "Reachable by others" below):
#   -e ADMIN_TOKEN=... -e ALLOWED_HOSTS=explorer.lan,192.168.1.10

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

Or both halves at once with compose (same port, same bind mount):

```bash
docker compose up -d --build
```

**One origin.** `compose.yaml` publishes 8201 and the api container serves the
SPA and the API together, so the UI is `http://localhost:8201/` with zero
pairing. The `web` target remains available for CDN/static hosting (topology 3).

**Reaching it from another machine.** `compose.yaml` publishes the port on
`127.0.0.1` only, and a plain `-p 8201:8201` publishes it on every interface —
either way the host guard answers `403 forbidden_host` to any hostname that is
not loopback. To reach the stack from a LAN you must do all of: widen the
mapping (`"8201:8201"`), list the hostname or IP in `ALLOWED_HOSTS`
(`ALLOWED_HOSTS=192.168.1.10,explorer.lan`), and set `ADMIN_TOKEN` — from that
moment the writes are reachable by others. The order of operations is the
[hardening checklist](./SECURITY.md#hardening-a-reachable-deployment).

**Data persistence:** everything durable lives in `/app/data` (the single
`blockchain.db`, the solc cache, the metadata/logo cache, any legacy files).
Mount a host directory (`-v ./data:/app/data`, or the compose volume) or you get
an anonymous volume that Docker may prune. Back up that directory; it is the
whole database.

**Image contents.** `@duckdb/node-bindings-linux-x64` ships prebuilt binaries
and is the only native dependency, so no builder stage installs a compile
toolchain. The runtime image is the digest-pinned `node:26-slim` with the
installed `node_modules` copied in — no toolchain shipped.

### 3. Hosted frontend + your own backend

Run mode 3 with static hosting. This is what the live demo does:
`pnpm build:pages` builds the SPA with `VITE_BASE=/my-block-explorer/` for
GitHub Pages; the `web` Docker image is the same shape on your own host. Every
visitor who wants full functionality runs their own backend (topology 1 or 2)
and enters its URL into the setup screen — the hosted page cannot and does not
proxy API traffic, and it never learns anything about your backend beyond the
requests your own browser makes to it.

- A page served from a non-localhost origin cannot auto-discover the backend
  (discovery only scans `localhost`) — the visitor enters the backend URL
  manually in the setup screen; it persists in localStorage.
- That backend must allow the page's origin (`CORS_ALLOWED_ORIGINS`), or the
  browser blocks every cross-origin API read and the cross-site write guard
  rejects every mutation.

A hosted frontend **cannot auto-discover a remote backend**: discovery is a
localhost port scan. Manual URL entry is the supported path, by design.

## Reachable by others

Only run mode 3 needs this: the API itself exposed on a network. `ADMIN_TOKEN`
gates writes and a few reads; every other read stays open to whoever can reach
the port, so the required mitigation is authentication in front of
**everything** — nginx basic auth, mTLS, an OAuth proxy — not a option
([SECURITY.md](./SECURITY.md#hardening-a-reachable-deployment)). Work through
that checklist first; this sketch is its last item:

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

        # The live-blocks feed is an SSE stream (GET /api/chains/:chainId/blocks/stream):
        # nginx must neither buffer it nor cut an idle connection at the 60 s default.
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 3600s;
    }
}
```

- `proxy_set_header Host $host` makes the API see `explorer-api.example.com`.
  The host guard rejects that name until it is listed:
  `ALLOWED_HOSTS=explorer-api.example.com`.
- Set `ADMIN_TOKEN` on the backend, then have the frontend talk to
  `https://explorer-api.example.com` (manual URL entry).

## Hard rules

1. **DuckDB is single-writer per file.** `data/blockchain.db` accepts exactly
   one writing process. Never point two server instances at the same data
   directory — not two dev servers, not a container plus a host process.
2. **Keep `ENABLE_DEBUG_API=1` off on anything others can reach.** It mounts an
   arbitrary-SQL endpoint (`POST /debug/db/query`, `src/routes/debug.ts`). It is
   fail-closed on `ADMIN_TOKEN` and the server refuses to start with it on a
   non-loopback bind unless `ALLOW_INSECURE_START=1`; still, arbitrary SQL
   behind one shared token is more exposure than a reachable host needs.
3. **Exposing the API means setting `ALLOWED_HOSTS`.** Every hostname or IP
   visitors will type must be listed, or they get `403 forbidden_host`. `*`
   disables the guard — do not use it on a shared network.

The admin tiers, the CORS allowlist and the cross-site write guard are specified
once, in [SECURITY.md](./SECURITY.md).

## PWA behavior (service worker)

The built frontend ships as an installable PWA (`public/manifest.webmanifest`,
`public/sw.js`), registered only in production builds — the dev server is never
controlled.

- **What is cached:** the app shell only — the SPA document (network-first,
  cached under one key so any route boots offline) and content-hashed
  `/assets/*` (cache-first, immutable). Favicon/manifest/icons use
  stale-while-revalidate. Cache names are version-bumped in `sw.js`; old
  versions are deleted on activation.
- **What is never cached:** the backend API (`/api/*` incl. SSE streams),
  cross-origin traffic (RPC providers, DefiLlama, …) and every non-GET request.
  Offline, the cached shell boots and the app's own failure states
  (backend-offline banners, RPC error cards) tell the truth about the network. A
  first visit that never completed gets an inline "You are offline" page instead
  of the shell.
- **Updates:** when a new build's worker finishes installing behind the old one,
  a persistent toast offers Reload (`src/util/pwa.ts` → `SKIP_WAITING` → single
  reload on `controllerchange`).
- **Subpath deploys:** the manifest uses relative `start_url`/`scope` and the
  worker derives its prefix from `self.registration.scope`, so the same files
  serve both `/` and `/my-block-explorer/` (`VITE_BASE`) deployments.
- **HTTPS or localhost:** browsers only register service workers on secure
  origins; plain-HTTP LAN hosts install nothing (the app still works — the
  worker is an enhancement).
