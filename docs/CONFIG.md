# Configuration

What is actually configurable in this repo, and where it lives. Every item below
was verified against the code — the previous version of this file described a
monorepo layout, `CHAINS_CONFIG`/`VITE_API_URL` env vars, and config files
(`vite.client.config.ts`, `tsconfig.client.json`, …) that do not exist; they
have been removed rather than paraphrased.

## Environment variables

The complete list of env vars read by the code (grep `process.env` in `src/` —
`ALLOW_INSECURE_START` arrives via the `env` argument in
`src/startupChecks.ts` — to re-verify):

| Variable                     | Read in                           | Default                       | Effect                                                                                             |
| ---------------------------- | --------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `PORT`                       | `src/server.ts`, `vite.config.ts` | `8201` / `3000`               | API server port / Vite dev server port                                                             |
| `DATABASE_URL`               | `src/database/drizzle.ts`         | `duckdb://data/blockchain.db` | Main DuckDB database file                                                                          |
| `ADMIN_TOKEN`                | `src/middleware/admin-token.ts`   | unset                         | Shared secret for admin-gated endpoints (`x-admin-token` header, timing-safe compare). Two-tier: the fail-closed surface (SQL console) 403s while unset; opt-in workflow writes (event ranges, RPC configs, cache clears) pass through while unset. The Etherscan-compatible `POST /api/chains/:chainId/etherscan?module=contract&action=verifysourcecode` accepts the same secret as its `apikey` field (or `x-admin-token` header) |
| `ENABLE_DEBUG_API`           | `src/api-app.ts`                  | unset                         | `1` mounts `POST /debug/db/query` (raw SQL execution)                                              |
| `LOG_LEVEL`                  | `src/server/logger.ts`            | `info`                        | pino log level                                                                                     |
| `HTTP_PROXY` / `HTTPS_PROXY` | `src/server.ts`                   | unset                         | Outbound RPC proxy (undici `ProxyAgent`); lowercase `http_proxy`/`https_proxy` also honored          |
| `FRONTEND_URL`               | `src/cli.ts`                      | Served SPA, else Pages demo   | URL opened by the CLI; when the packaged SPA is served, the default is `http://localhost:<port>/`    |
| `NODE_ENV`                   | server, logger, vite config       | —                             | `production` toggles pino-pretty off, etc.                                                         |
| `VITE_BASE`                  | `vite.config.ts` (build time)     | `/`                           | Base path for the GitHub Pages build (`pnpm build:pages` sets `/my-block-explorer/`)               |
| `HOST`                       | `src/server.ts`                   | `127.0.0.1`                   | Bind address. Unset binds loopback-only (local dev default); `HOST=0.0.0.0` binds all interfaces for shared/Docker use (the `api` Dockerfile sets it). Non-loopback binds trigger the startup posture in `src/startupChecks.ts` |
| `ALLOW_INSECURE_START`       | `src/startupChecks.ts`            | unset                         | `1` accepts the fatal startup posture (non-loopback bind + `ENABLE_DEBUG_API=1`) and starts anyway; the loud warning still fires |
| `SERVE_STATIC_DIR`           | `src/server.ts`, `src/middleware/og-meta.ts` | CLI auto-detects packaged `dist/client` | SPA directory served by the API process (one origin; per-route og/twitter meta injected for JS-less requests). The CLI resolves the packaged build automatically; an explicit value wins, and an embedding caller can pass `serveStaticDir: null` to stay API-only |
| `CORS_ALLOWED_ORIGINS`       | `src/middleware/cors-origins.ts`  | unset                         | Comma-separated extra allowed CORS origins, on top of loopback (always allowed) and `FRONTEND_URL`; re-read per request |
| `INDEXER_TX_APIS`            | `src/config/indexedSources.ts`    | unset (RPC heuristic only)    | Opt-in indexed address-history sources, per chain: a JSON object `{ "<chainId>": "<Etherscan-compatible base URL>" }` (e.g. `{"1":"https://eth.blockscout.com/api"}` — the base must point at the `txlist` endpoint root, not the site root). Must speak `module=account&action=txlist`; any failure falls back to the RPC heuristic, and the UI labels the source host. A source stored in the app (`POST /api/index-sources`, `address_index_sources` table) wins for its chain; the env entry applies only while no DB row exists. External indexed history is never persisted. Addresses are sent to that provider only when configured |
| `ARTIFACT_DIRS`              | `src/services/ArtifactVerifyService.ts` | unset                   | Comma-separated build-artifact directories (Foundry `out/`, Hardhat `artifacts/build-info`) scanned at startup and on `POST /api/ops/artifacts/rescan`. Each artifact is compiled with the official solc build and matched against deployments on chain 31337 plus user-configured chains; only a runtime-bytecode match is persisted (`verificationSource: 'artifact'`), unmatched/failed items stay in the ops summary. Foundry dirs need `foundry.toml` at or above them |
| `RATE_LIMIT_DISABLED`        | `src/middleware/rate-limit.ts`    | unset                         | `1` disables the token-bucket rate limiters on the recomputation-heavy endpoints (CSV export, transfer sweeps, contract interaction) |
| `EXPLORER_API_URL`           | `src/mcp/cli.ts`                  | `http://127.0.0.1:8201`       | Backend REST origin for the MCP CLI (`my-block-explorer-mcp`) — see [MCP.md](./MCP.md) |
| `SOURCIFY_SERVER_URL`        | `src/services/ContractVerifyService.ts` | `https://sourcify.dev/server` | Sourcify server base URL for contract verification (submit + poll) |

There is **no** `.env.example` and no
`CLIENT_PORT`/`SERVER_PORT`/`ETHEREUM_RPC_URL`/`VITE_API_URL` support. RPC URLs
are not configured via env — see below.

## Configuration files

| File                                        | Purpose                                                                                                                                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                              | Single package (no monorepo). Scripts: `dev`, `dev:server`, `build`, `build:client`, `build:server`, `build:pages`, `start`, `test*`, `typecheck`, `lint`, `format`, `db:generate` |
| `vite.config.ts`                            | React + `@wyw-in-js/vite` (Linaria) + `vite-plugin-haze-ui`; dev proxies `/api` to the real server on :8201; `@/` → `src/` alias; `dist/client` output                   |
| `tsup.config.ts`                            | Server build → `dist/server`                                                                                                                                                           |
| `vitest.config.ts`                          | Test setup (jsdom, aliases)                                                                                                                                                            |
| `tsconfig.json`                             | Strict TS, `@/*` path mapping                                                                                                                                                          |
| `drizzle.config.ts`                         | Drizzle Kit (dialect `postgresql` over the DuckDB adapter, `snake_case` casing)                                                                                                        |
| `eslint.config.mjs` / `prettier.config.mjs` | Lint/format rules                                                                                                                                                                      |

## Chain configuration — `src/config/chains.ts`

- `SUPPORTED_CHAINS = Object.values(chains)` from `viem/chains` — every viem
  chain (732 in the pinned version) is supported; nothing to configure.
- `POPULAR_CHAINS` — the 10 chains pinned at the top of the UI chain picker:
  Ethereum, Polygon, BSC, Arbitrum, Base, Optimism, Avalanche, Fantom, Celo,
  Gnosis.
- Helpers: `getChainInfo`, `getChainType` (mainnet/testnet), `getSortedChains`,
  `searchChains`, per-chain DB path derivation
  (`data/chains/{type}/{name}-{id}.db`).

## Local caches and optional metadata packs

No third-party data is bundled (ADR-0010): token logos, public labels and the
phishing address set are optional metadata packs whose catalog lives in
`src/config/metadataPackCatalog.ts`. Packs are installed/removed from the Ops
page (server-side downloads, user-triggered; admin-token gated only when
`ADMIN_TOKEN` is set) and stored in DuckDB (`metadata_packs`,
`token_logo_index`, `phishing_addresses`, plus `address_labels` rows with
`source = 'pack'`). No new environment variables.

Token-logo images are cached as files under `<db dir>/metadata/token-logo-cache`
(`<dirname of the DATABASE_URL path>/metadata/token-logo-cache`; `:memory:` →
`data/metadata/token-logo-cache`). The directory is disposable — deleting it
only costs a re-fetch; removing the token-logos pack deletes it too.

## RPC endpoint configuration

Per-chain RPC overrides live in the **database** (`user_rpc_configs` table),
managed through the API (writes are admin-gated; the list read is open):

```
GET    /api/rpc-configs                 (open — URLs redacted to scheme + host for origins the CORS policy doesn't trust)
POST   /api/rpc-configs                 (admin)  { chainId, name, url, supportsHistory, maxEventRange }
DELETE /api/rpc-configs/:chainId        (admin)
```

In the UI: ⚙️ RPC settings modal — including the **"Admin token (stored in this
browser)"** field that supplies the `x-admin-token` header
(`src/util/adminAuth.ts`, persisted in localStorage). The write gate is opt-in:
with `ADMIN_TOKEN` unset the writes pass through (zero-config local session);
with it set, the header must match (timing-safe compare). Effective RPC URL =
user override if present, else the viem chain default (`getEffectiveRpcUrl`).

## Address-history index sources

Per-chain external address-history sources are configured in the **database**
(`address_index_sources` table — configuration only; external indexed history
is never stored) from the address page's Transactions tab ("Add index source")
or through the API:

```
GET    /api/index-sources                 (open — sources + shipped catalog; baseUrl redacted for untrusted origins)
POST   /api/index-sources                 (admin)  { chainId, url, address? } — probes the endpoint before storing
DELETE /api/index-sources/:chainId        (admin)
```

The address page shows the built-in directory of keyless public endpoints
(Blockscout instances, Routescan free tier — `src/config/indexSourceCatalog.ts`,
directory only, no bundled data; ADR-0010). Enabling a suggestion or a custom
URL warns that addresses on that chain will be sent to that host; the server
probes `module=account&action=txlist` first and refuses to store an endpoint
that fails the probe (422 `probe_failed`). Indexed answers are labelled with
their host and stay `partial`; a failing source falls back to the RPC heuristic
and the page says so. `INDEXER_TX_APIS` remains supported as an env fallback
for chains with no stored row (a stored row wins).

## Frontend backend-selection state

The API base URL is chosen at runtime, not build time:
`src/hooks/useAutoDiscovery.ts` probes `localhost:8201-8205` for `/api/health`;
a manually entered URL (setup screen) persists in localStorage under
`my-block-explorer-api-url`. The admin token persists under
`my-block-explorer-admin-token`.

## Interface language (i18n)

English (`en`) is the default. The Settings modal (⚙️ RPC settings → Language)
switches between `en` and `zh-CN` immediately; the explicit choice persists in
localStorage under `be:locale` (`src/i18n/locale.ts`, declared in
`STORAGE_KEY_MANIFEST` with `includeInBackup: true`) and is carried by backup
files as `browser.locale` (additive field inside backup v4; backups without it
parse as `null`; restoring a backup with a locale applies it without reload).
On first visit, with no stored choice, a browser whose first preferred language
starts with `zh` auto-selects `zh-CN` — that auto-detected default is not
persisted. `<html lang>` follows the active locale. Design:
[i18n-design-zh.md](./i18n-design-zh.md); ADR-0011.

## Cache behavior (code constants, not configurable)

Persistent-fetch cache TTLs: verified contract source 30 days; proxy contracts
24 h; unverified source 3 days; contract-creation lookup failure 24 h;
storage-layout `NOT_FOUND` 24 h. Event export cap: 100,000 rows. See README →
_How the backend behaves_.
