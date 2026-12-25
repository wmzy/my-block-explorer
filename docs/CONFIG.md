# Configuration

Configuration surfaces in this repo. The complete environment-variable table
lives in [README → Configuration](../README.md#configuration) (kept against the
code). This page covers the configuration files, the chain registry, the
database-backed settings and the browser-side state.

## Configuration files

| File                                        | Purpose                                                                                                                                                                                                              |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                              | Single package (no monorepo). Scripts: `dev`, `dev:server`, `dev:web`, `mcp`, `build`, `build:client`, `build:server`, `build:pages`, `start`, `test*`, `typecheck`, `lint`, `format`, `db:generate`, `test:browser` |
| `vite.config.ts`                            | React + `@wyw-in-js/vite` (Linaria) + `vite-plugin-haze-ui`; dev same-origin marker and `/api` proxy to the real server on :8201; `@/` → `src/` alias; `dist/client` output                                          |
| `tsup.config.ts`                            | Server build → `dist/server` (`server.js`, `cli.js`, `mcp.js`)                                                                                                                                                       |
| `vitest.config.ts`                          | Test setup (jsdom, aliases, `tests/setup.ts`)                                                                                                                                                                        |
| `tsconfig.json`                             | Strict TS, `@/*` path mapping                                                                                                                                                                                        |
| `drizzle.config.ts`                         | Drizzle Kit: dialect `postgresql` over the DuckDB adapter, `snake_case` casing, schema → `drizzle/`                                                                                                                  |
| `eslint.config.mjs` / `prettier.config.mjs` | Lint and format rules (including the client/server import boundary zones)                                                                                                                                            |

There is **no** `.env.example` and no `CLIENT_PORT`/`SERVER_PORT`/`VITE_API_URL`
support. RPC URLs are not configured via env.

## Chain registry — `src/config/chains.ts`

- **Built-in chains:** a curated `STATIC_BUILT_IN_CHAINS` set (25 common chains,
  including the 10 popular ones) is loaded synchronously so first paint has
  chain metadata. `ensureBuiltInChainsLoaded()` then loads the full
  `viem/chains` registry — **737 exports deduped to 709 unique chain IDs** in
  the pinned viem version — and rebuilds the search/sort indexes in place. The
  picker dedupes by id.
- **Custom chains:** user-registered chains live in the `custom_chains` DuckDB
  table (registered via the chain picker or `POST /api/chains/custom`, which
  probes `eth_chainId` before storing). They resolve through `getChainInfo` and
  take precedence for their id.
- **`POPULAR_CHAINS`** pins 10 chains at the top of the UI chain picker:
  Ethereum, Polygon, BSC, Arbitrum, Base, Optimism, Avalanche, Fantom, Celo,
  Gnosis.
- **Helpers:** `getChainInfo`, `isChainSupported`, `getChainType`
  (mainnet/testnet), `getSortedChains`, `searchChains`, `getEffectiveRpcUrl`.

## Database-backed configuration

### RPC endpoint configuration

Per-chain RPC overrides live in the database (`user_rpc_configs` table), managed
through the API and the ⚙️ RPC settings modal:

```
GET    /api/rpc-configs                 (open — URLs redacted to scheme + host for untrusted origins)
POST   /api/rpc-configs                 (admin opt-in)  { chainId, name, url, supportsHistory, maxEventRange }
DELETE /api/rpc-configs/:chainId        (admin opt-in)
```

Writes are enforced only when `ADMIN_TOKEN` is set (zero-config local sessions
pass through). The modal holds the browser-side admin token
(`my-block-explorer-admin-token`) attached as `x-admin-token`.

Effective RPC URL precedence: a user override for the chain wins; otherwise a
registered custom chain's RPC URL; otherwise the viem chain default (plus the
keyless fallback list in `src/config/rpcFallbacks.ts`). An explicit endpoint is
never mixed with failover.

### Address-history index sources

Per-chain external address-history sources are configured in the database
(`address_index_sources` table — configuration only; external indexed history is
never stored) from the address page's Transactions tab or through:

```
GET    /api/index-sources                 (open — sources + shipped catalog; baseUrl redacted for untrusted origins)
POST   /api/index-sources                 (admin opt-in)  { chainId, url, address? } — probes the endpoint before storing
DELETE /api/index-sources/:chainId        (admin opt-in)
```

The address page shows the built-in directory of keyless public endpoints
(Blockscout instances and Routescan free tier in
`src/config/indexSourceCatalog.ts` — a directory only, no bundled data;
[ADR-0010](./adr/0010-catalog-only-distribution.md)). Enabling a suggestion or a
custom URL warns that addresses on that chain will be sent to that host; the
server probes `module=account&action=txlist` first and refuses to store an
endpoint that fails the probe (`422 probe_failed`). Indexed answers are labelled
with their host and stay `partial`; a failing source falls back to the RPC
heuristic and the page says so.

`INDEXER_TX_APIS` remains supported as an env fallback for chains with no stored
row: a JSON object `{ "<chainId>": "<Etherscan-compatible txlist base URL>" }`
(e.g. `{"1":"https://eth.blockscout.com/api"}` — the base must point at the
`txlist` endpoint root, not the site root). A DB row wins for its chain.

### Metadata packs and local caches

No third-party data is bundled
([ADR-0010](./adr/0010-catalog-only-distribution.md)): token logos, public
labels and the phishing address set are optional metadata packs whose catalog
lives in `src/config/metadataPackCatalog.ts`. Packs are installed/removed from
the Ops page (server-side downloads, user-triggered, admin opt-in gated only
when `ADMIN_TOKEN` is set) and stored in DuckDB (`metadata_packs`,
`token_logo_index`, `phishing_addresses`, plus `address_labels` rows with
`source = 'pack'`). No extra environment variables.

Token-logo images are cached as files under
`<dirname of the DATABASE_URL path>/metadata/token-logo-cache` (`:memory:` →
`data/metadata/token-logo-cache`). The directory is disposable — deleting it
only costs a re-fetch; removing the token-logos pack deletes it too. Compiled
solc builds are cached under `<db dir>/solc-cache`.

## Browser-side state

The API base URL is resolved at runtime, not build time
(`src/hooks/useAutoDiscovery.ts`, `src/util/apiBase.ts`):

- Same-origin documents carry `<meta name="explorer-api" content="same-origin">`
  and use their own origin.
- Otherwise a saved manual URL (`my-block-explorer-api-url`) is probed, then
  `localhost:8201-8205`; a manual URL is persisted when entered on the setup
  screen and is never auto-cleared.
- The admin token persists under `my-block-explorer-admin-token`.

All browser-local keys are declared in `STORAGE_KEY_MANIFEST`
(`src/util/storageKeys.ts`) with an owner module and `includeInBackup` flag; the
manifest test enforces it. Notable keys: `be:theme`, `be:locale`,
`be:searchHistory` (max 10 entries), `be:valueUnit`, `be:ipfsGateway`,
`be:lastChainId`, `be:sqlConsole`, `be:onboardingDismissed`. Keys flagged for
backup are exported/imported by the Settings → Backup & restore panel.

## Interface language (i18n)

English (`en`) is the default; the Settings modal (⚙ RPC settings → Language)
switches between `en` and `zh-CN` immediately. The explicit choice persists in
localStorage under `be:locale` (in `STORAGE_KEY_MANIFEST` with
`includeInBackup: true`) and is carried by backup files as `browser.locale`
(additive field inside backup v4; backups without it parse as `null`; restoring
a backup with a locale applies it without reload). On first visit, with no
stored choice, a browser whose first preferred language starts with `zh`
auto-selects `zh-CN`; that auto-detected default is not persisted. `<html lang>`
follows the active locale. Architecture, conventions and terminology:
[I18N.md](./I18N.md); decision: [ADR-0011](./adr/0011-i18n-messages-zh-cn.md).

## Cache behavior (code constants, not configurable)

| Item                             | Value        |
| -------------------------------- | ------------ |
| Verified contract source         | 30 days      |
| Verified proxy                   | 24 h         |
| Unverified / partial source      | 1 h          |
| Contract-creation lookup failure | 24 h         |
| Storage-layout `NOT_FOUND`       | 24 h         |
| Signature `NOT_FOUND`            | 24 h         |
| Event CSV export cap             | 100,000 rows |
| Address-history CSV export cap   | 50,000 rows  |

Verified source and storage layout are immutable — no refresh once verified. See
[README → How the backend behaves](../README.md#how-the-backend-behaves) for the
event-indexing and reorg details.
