# Architecture

The system as shipped. The cited files are the source of truth; this document
maps the moving parts and the reasons they are split that way ([adr/](./adr/)).

## System overview

Two data planes, split by lifecycle ([ADR-0001](./adr/0001-data-separation.md)):

- **Browser ↔ chain RPC (viem):** ephemeral and node-capability data — blocks,
  transactions, balances/nonces, contract reads/simulates, traces, mempool, gas
  history, charts, fiat prices, ENS resolution, dev-node controls. Never routed
  through the backend.
- **Browser ↔ backend (Hono + DuckDB):** persistent data — contract
  sources/ABIs, storage layouts, indexed events and ranges, labels, watch
  subscriptions, custom chains, RPC configs, address-history index source
  configs, deep-scan jobs/findings, signature cache, metadata packs, and the
  bounded browse cache.

**One origin by default.** The CLI serves the built SPA and the API from one
process on port 8201 (same-origin marker in the HTML). Dev keeps the same shape:
`scripts/dev.mjs` starts the real API on 8201 and Vite on 3000 proxies `/api` to
it (`vite.config.ts` → `server.proxy`). Static hosting (GitHub Pages, Docker
`web` target) is the secondary deployment and uses service discovery.

The **MCP server** is a separate process with its own viem clients and REST
access to the backend — it never holds a DuckDB handle ([MCP.md](./MCP.md),
[ADR-0009](./adr/0009-mcp-read-only-surface.md)).

## Routing and navigation

There is no React Router and no nested routing. `src/views/index.tsx` defines
one **flat `createRoutes` table** (`@native-router/react`), each route mapping
to a lazily imported view. Every data page is scoped by a `/chain/:chainId`
prefix; the full current path set (see the file — it is the source of truth):

Chain-scoped pages: `/chain/:chainId` · `/blocks` · `/transactions` · `/pending`
· `/broadcast` · `/dev` · `/contracts` · `/tokens` · `/token/:address` ·
`/charts` · `/block/:blockNumber` (numbers only, not hashes) · `/tx/:txHash` ·
`/address/:address` · `/contract/:address` · `/contract/:address/events`.

Chainless pages: `/` (dynamic redirect) · `/search` · `/sql` · `/ops` ·
`/signatures` · `/tools` · `/help` (+ `/help/:topic`) · `/about/coverage`. The
route table is the type contract (`AppPaths`, `TypedLink`), and
`tests/unit/app.test.tsx` pins the exact path set; every data page's coverage
declaration lives in `src/views/dataCoverage.ts` (structural test pinned).

- `src/views/index.tsx` exports `AppPaths` (a literal union of every route
  path). `TypedLink<AppPaths>` narrows its `to` prop against that union, so a
  path typo or incomplete `params` fails at compile time. Views read route
  params with `useMatched()` and query params with `useSearch(schema)` (e.g. the
  transactions list filters by `?block=`).
- The two contract routes attach `data: contractSourceLoader` with a skeleton
  `pendingComponent` — contract source is immutable, so it resolves during
  navigation and the view's hook serves the loader-primed cache entry.
- The router's base URL derives from `import.meta.env.BASE_URL`, so the GitHub
  Pages subpath deploy (`VITE_BASE=/my-block-explorer/`) navigates correctly.
- After a search resolves, `/search` writes the resolved chain back into the URL
  and renders a "Searched on {chain}" line, so deep links are shareable and
  unambiguous.
- Router-level failures (including loader rejections) render `RouterError`,
  which classifies backend-unreachable errors at that layer so every indexed
  route gets the same offline state. Unknown paths render `NotFound`.

## The chain model: the chain lives in the URL

There is no global chain state. Because the chain is a route param, a deep link
is unambiguous, shareable and reload-safe; switching chains is _just a
navigation_ — nothing is torn down or re-bootstrapped.

- `src/config/chains.ts` is the chain registry. A curated
  `STATIC_BUILT_IN_CHAINS` set (25 common chains) is available synchronously on
  first paint; `ensureBuiltInChainsLoaded()` then loads the full `viem/chains`
  registry (737 exports deduped to 709 unique chain IDs in the pinned viem
  version). The picker dedupes by id. User-registered custom chains
  (`custom_chains` table, `src/config/customChains.ts`) resolve through
  `getChainInfo` and take precedence for their id.
- `isChainSupported(id)` is the support check: a built-in registry id or a
  registered custom chain. A viem upgrade is what adds built-in chains.
- `POPULAR_CHAINS` pins 10 chains (mainnet, Polygon, BSC, Arbitrum, Base,
  Optimism, Avalanche, Fantom, Celo, Gnosis) at the top of the picker, marked
  ⭐. Testnets get a badge (`getChainType`). To pin a chain, add it to
  `POPULAR_CHAINS` — there is nothing else to add per chain.

**Landing and the remembered chain.** `/` is the redirect-only `Landing` view
(`src/views/Home/Landing.tsx`). At mount it replaces the URL with: (1) the
**last chain the user actually viewed**, if still a supported id — persisted in
localStorage under `be:lastChainId` (`LAST_CHAIN_STORAGE_KEY`), written by the
Home view via `rememberChainId()`; (2) else the **preferred chain** — mainnet
when supported, else the head of the sorted chain list
(`getPreferredChainId()`); (3) else `/chain/1` as the dead-last fallback.

**Switching chains.** Every view mounts `TopNavigation` and passes a
`handleChainChange` that calls `redirectReplace` (exported from
`src/views/Home/Landing.tsx`: `preload` + `commitReplace` —
navigate-with-replace semantics, so chain hops replace the current history entry
instead of piling new ones). Preservation of the entity param is decided per
view:

| From                        | Goes to                           | Rationale                                                                                                                                                                      |
| --------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home                        | `/chain/:newId`                   | the new chain's home                                                                                                                                                           |
| Blocks / Transactions lists | the same list on the new chain    | lists carry no params worth keeping                                                                                                                                            |
| Address page                | `/chain/:newId/address/:address`  | an address is chain-agnostic                                                                                                                                                   |
| Contract page               | `/chain/:newId/contract/:address` | the address is chain-agnostic; the `/events` subpath is not preserved — the view lands on its default tab                                                                      |
| Tx detail                   | `/chain/:newId/tx/:hash`          | the hash is chain-agnostic; re-resolves this exact tx on the target chain's RPC                                                                                                |
| **Block detail**            | **`/chain/:newId`** (chain home)  | **the exception**: a block _number_ is not a chain-agnostic identity — the same number on another chain is a different block, so keeping it would silently show unrelated data |
| Search page                 | no navigation                     | re-runs the current query on the new chain; with no query, the chain becomes the context for the next search                                                                   |

**Unsupported chain deep links.** A deep link like `/chain/999999` does **not**
silently redirect to another chain. Views render `UnsupportedChainState`
(`src/views/Home/UnsupportedChainState.tsx`): an explicit "no configuration for
chain ID X" error plus two **deterministic** recovery CTAs — _"Go to Mainnet"_
(or the preferred chain; deliberately **not** the viewer's remembered chain, so
a shared link behaves identically for every visitor) and _"Open chain list"_
(the `/` landing route).

**The chain selector UI.** `ChainSelector`
(`src/components/topNavigation/ChainSelector.tsx`, top-right) shows the current
chain name (+ Testnet badge) and offers:

- a type-over filter — `searchChains()` matches name, chain id or native symbol,
  with a "Found N chains · ↑↓ to highlight · Enter to select" hint;
- keyboard: `ArrowUp`/`ArrowDown` move the highlight, `Enter` selects it,
  `Escape` closes; the search term resets when the dropdown closes;
  click-outside closes;
- entries show `ID • native symbol`, ⭐ for `POPULAR_CHAINS`, testnet badges;
  the list comes from `getSortedChains()` (sorted by type and popularity,
  deduped by id), plus an "Add chain via RPC" form.

**The top-bar layout.** The bar is **two rows at every width**: the brand, the
search box and the right-hand controls (palette, theme, RPC, chain selector,
version chip) share the primary row; the page links (blocks … Ops) own a
wrapping second row — one row cannot hold all four groups inside the 1200px
content column (the ten links alone measure ≈680px, the chain selector 180px,
the controls ≈420px). The search box is the primary row's flexible member
(`flex: 1 1 auto`, 240px floor, 640px ceiling; ≈420–520px of input on a desktop,
full-width below 768px). `TopNavigation`
(`src/components/topNavigation/TopNavigation.tsx`) publishes the bar's live
height as `--app-nav-height` on `<html>` (ResizeObserver); anything sticky below
the bar offsets by that variable — never a hardcoded pixel value — because the
height changes with breakpoints and with the inline search notice.

## Search dispatch (the top-bar search box)

`SearchBox` (`src/components/topNavigation/SearchBox.tsx`) delegates to
`runSearchDispatch` in `src/services/searchDispatch.ts`, which sanitizes the
input and classifies it with the shared `util/validation` helpers:

- **Address** → records history and deep-links to
  `/chain/:chainId/address/:address` on the current chain.
- **Block number** → calls the chain-scoped search API
  (`GET /api/chains/:chainId/search` through the shared HTTP layer) and
  navigates to the block page; if the backend is unreachable, it falls back to
  probing the chain RPC directly (`getBlockNumber` ≥ requested number) and
  reports a miss/unreachable notice when that fails too.
- **Hash** → calls the chain-scoped search API to decide tx vs. block-hash; a
  block hash lands on the block page by number. On an unreachable backend it
  probes the chain RPC (`getTransaction`, then `getBlock` by hash).
- **ENS name** → resolved **client-side against a mainnet client**
  (`resolveEnsForSearch` in `searchDispatch.ts` — the ENS registry only exists
  on mainnet, so the lookup target never changes with the viewed chain). A
  resolved name shows open-on-chain actions (primary chain and an alternate when
  relevant) and the result is labelled "resolved on Ethereum". "Name not found"
  (definitive) and "resolution failed" (RPC did not answer) are distinct
  outcomes.
- **Anything else** → `/search?q=…&chain=…` so the global search endpoint
  searches the current chain and its suggestions link back to that chain.

Inline notices under the box distinguish a definitive miss, a degraded
(data-source errored) response, an unreachable backend, and ENS resolved /
not-found / failed outcomes. Focusing the box shows the **per-browser history
dropdown** — entries live in localStorage (`be:searchHistory`, max 10, never
sent to or read from the server) with a Clear button and per-item removal; a
history entry re-runs on the chain it was recorded on.

## RPC settings modal (`src/components/RpcConfig.tsx`)

Opened from the **⚙️ RPC** button in `TopNavigation`, and from the "configure
RPC" action of `RpcFunctionError` on contract pages.

- **Reads are open**: the modal loads the current override list via
  `GET /api/rpc-configs` without any token (the response carries endpoint URLs
  only, redacted for origins the CORS policy doesn't trust — no secrets).
- **Test before save, client-side**: "Test connection" fetches `eth_chainId` /
  block history directly against the entered URL in the browser (chain-id match,
  history support, recommended event range) and blocks the save on failure.
- **Writes are opt-in gated server-side**: save/delete (`POST` /
  `DELETE /api/rpc-configs`) require the `x-admin-token` header only when the
  server has `ADMIN_TOKEN` set; a 403 surfaces a notice in the modal.
- The **"Admin token (stored in this browser)"** field persists the token in
  localStorage (`src/util/adminAuth.ts`); the HTTP layer attaches it to every
  request automatically.

## Frontend ↔ backend auto-discovery

How the frontend finds the API server: `src/hooks/useAutoDiscovery.ts` (hook) +
`src/util/apiBase.ts` (base URL consumed by the HTTP layer) + the
service-discovery gate in `src/index.tsx` (renders the `ServiceSetup` screen
until a backend is found).

**Same-origin mode outranks discovery.** When the document was served by the
explorer API itself, it carries
`<meta name="explorer-api" content="same-origin">` (`util/sameOriginMarker.ts`)
and `getSameOriginApiBase()` returns the page's own origin — no port scan, no
setup screen. Both the CLI (`SERVE_STATIC_DIR` resolved from the packaged
`dist/client`) and the Vite dev server (which injects the marker through
`vite.config.ts` and proxies `/api` to the real API) serve such documents.

Otherwise discovery proceeds in this order:

1. A previously **saved manual URL** (`my-block-explorer-api-url` in
   localStorage) is probed first (`GET /api/health`, 5 s timeout). It is never
   auto-cleared: if temporarily unreachable, the session falls through to the
   localhost scan and shows a "switched from manual" banner.
2. `autoDiscover()` scans **`localhost` ports 8201–8205** (`DEFAULT_PROBE_PORTS`
   in `src/config/discovery.ts`), probing `GET /api/health` on each with a 1.5 s
   timeout; the first healthy backend wins and is pushed into `setApiBase()`.
   Status machine: `idle → discovering → found | not-found | error`.
3. If nothing answers, the setup screen offers a **manual URL fallback** (also
   used by hosted pages): the URL is probed via `/api/health`, then stored and
   applied. The screen keeps re-probing automatically every ~4 s.
4. `reconnect()` prefers the saved URL and falls back to a fresh port scan;
   `disconnect()` clears runtime state but keeps the saved URL.

What this means per run mode:

- **Default (`npx my-block-explorer`, `pnpm start`)**: ONE process, ONE origin —
  SPA + API on 8201. Nothing to configure.
- **Dev (`pnpm dev`)**: `scripts/dev.mjs` starts the REAL server on :8201 first
  (DuckDB, migrations, startup reconciliation and the watch timer all run),
  waits for `/api/health`, then starts Vite on :3000 with `/api` proxied to it.
  Vite injects the same-origin marker, so the frontend uses its own origin;
  there is no second HTTP stack, so SSE streaming, shutdown and job lifecycle
  behave exactly as in production. `pnpm dev:web` runs Vite alone against an API
  you started yourself (same proxy target).
- **Static hosting (Pages/CDN, the Docker `web` target)**: discovery scans
  `localhost:8201-8205` or the user enters a URL once; that backend must allow
  the page's origin (`CORS_ALLOWED_ORIGINS`) and rejects cross-site writes. A
  hosted page cannot discover a REMOTE backend — only `localhost` is scanned.

The topbar's backend version chip reads `ServiceInfo.version`
(`{ host, port, url, version?, latency? }`) from the discovery layer's cached
health probe — no extra request, never blocks rendering.

## Backend (Hono + DuckDB)

- **API surface:** `src/api-app.ts` mounts the route modules in `src/routes/`
  behind a root app that installs security headers, the host guard (a
  non-loopback `Host` must be listed in `ALLOWED_HOSTS`), CORS, and the
  cross-site write rejection. Literal paths mount before sibling `:param`
  patterns; sub-app middleware scopes its own prefix (never `'*'`, which Hono
  hoists onto the parent — [ADR-0008](./adr/0008-route-mounting-discipline.md)).
  The endpoint reference is [API.md](./API.md); the OpenAPI document lives in
  `src/routes/openapi.ts` and a coverage test keeps it in sync with mounted
  routes.
- **Auth tiers:** every request passes the host guard, the CORS allowlist and
  the cross-site write rejection; routes sit in two admin tiers keyed on
  `x-admin-token` — opt-in for core-workflow writes, fail-closed for the SQL
  console, the uninstall pair and the debug API. The authoritative model, route
  by route, is [SECURITY.md](./SECURITY.md).
- **Storage:** one DuckDB file behind the custom PostgreSQL-compatible Drizzle
  adapter ([ADR-0004](./adr/0004-duckdb-drizzle-adapter.md)). Tables cover
  contract sources/creation info, storage layouts, indexing ranges/events,
  labels, watch subscriptions, custom chains, user RPC configs, address index
  sources, signature cache, deep-scan jobs/findings/internal txs, provider
  ceilings, metadata packs/token logo index/phishing addresses, and the
  count-bounded browse cache (`services/browseCache.ts`). Migration SQL lives in
  `drizzle/` and is applied at boot.
- **In-process jobs:** no queue service. Event ranges run with at most **two
  concurrent range walks** (the rest FIFO-wait on a slot,
  `src/services/eventIndexing/rangeWalk.ts`); address deep scans also allow two
  concurrent walks (`src/services/addressScan/scanWalk.ts`); watch subscriptions
  tick every 4 s; reorg reconciliation verifies unfinalized rows at startup and
  after range jobs; provider-ceiling learning remembers observed RPC limits.
  Interrupted rows are reconciled on restart.
- **Honesty contracts:** coverage levels and `CoverageBadge` derivations
  ([ADR-0002](./adr/0002-honesty-coverage-model.md)); persistent cache TTLs and
  export caps live in [CONFIG.md](./CONFIG.md).
- **i18n:** frontend message catalogs and locale handling are documented in
  [I18N.md](./I18N.md); the backend emits error codes, not UI sentences.

## Backend behavior

Details a developer will run into:

- **Event indexing is manual and range-based.** You add a block range for a
  contract; `EventIndexingService` runs at most two concurrent range walks, the
  rest FIFO-waiting on a slot (one slot per range). `start`/`resume` return
  `202` immediately; the UI polls range status. On server start, ranges left in
  `indexing` by a previous process are reconciled to `error` with _"Interrupted
  by server restart — resume to continue"_. Range mutations are opt-in gated
  (see [SECURITY.md](./SECURITY.md)).
- **Reorg reconciliation.** Rows indexed below the finalized head stay
  `isFinalized = false`; at server start and after each range job, they are
  re-verified against their receipts — reorged-out rows are deleted, survivors
  promoted. The events table badges unfinalized rows and the CSV export carries
  an `is_finalized` column. A range's `totalEventsIndexed` is recomputed as a
  distinct `COUNT(*)` over its block span on completion, so overlap/catchup
  re-walks can't inflate it.
- **Range bounds are concrete numbers.** A bound may be submitted as a number or
  a block tag (`latest`, `finalized`, `safe`, `earliest`), but tags are resolved
  to concrete block numbers once, at range creation — stored rows always carry
  concrete numbers.
- **Creation-block honesty.** Contract-creation lookups return "unknown" rather
  than fabricating a boundary. Quick mode `all` starts at the creation block
  when known, from genesis when unknown; quick mode `first` fails with
  _"Contract creation block unknown — enter a start block manually"_ instead of
  guessing.
- **Quick-create modes** (`POST …/events/ranges/quick`): `all`, `recent`,
  `first`, `continue`, and `catchup` — the last creates a range from the
  furthest block any existing range reached up to the current head
  (`400 "No previous range found. Cannot catch up."` when no ranges exist).
- **Cache TTLs** for persisted fetches: verified contract source 30 days;
  verified-proxy 24 h; unverified/partial source 1 h (including unverified
  proxies — unverified beats the proxy tier); contract-creation lookup failure
  24 h; storage-layout `NOT_FOUND` 24 h; signature `NOT_FOUND` 24 h. The table
  is in [CONFIG.md](./CONFIG.md#cache-behavior-code-constants-not-configurable).
- **Address API returns persistent data only** — no balance or transaction count
  (the UI reads those live from RPC). Transaction history is heuristic
  (balance-change binary search) unless a per-chain external index source is
  configured (`/api/index-sources`; responses then carry
  `source: { kind: 'indexer', host }` with `coverage: 'partial'`, or
  `indexerFallback: { host }` when the configured source failed and the
  heuristic answered), and the response reports history `coverage`
  (`complete`/`partial`/`none` — a different vocabulary from the UI coverage
  levels, see [I18N.md → Terminology](./I18N.md#terminology)); unknown coverage
  renders a "source unknown" banner instead of pretending the history is
  complete.
- **Search** responses may carry `degraded: true` + `degradedReasons` when an
  upstream lookup failed — the UI offers a retry rather than "no results". The
  global `GET /api/search` resolves tx-hash/block-number queries **on the chain
  given by `?chainId=`**; only a search without any chain hint returns
  `needsChain` + the network picker. ENS names are **not** resolved server-side;
  the browser resolves them against a mainnet RPC (history entries are recorded
  only after a successful resolution). Search history is per-browser
  localStorage (`be:searchHistory`, max 10) — no server-side recording.
- **Event statistics** show an "Indexing coverage" metric — the union of walked
  blocks across ranges (overlaps merge; paused/errored ranges count the blocks
  their checkpoint reached, since those events stay queryable), explicitly
  scoped to "your configured block ranges", not the contract's lifetime. CSV
  export has a hard 100,000-row cap (`400` above it), the UI disables the export
  button preflight when the filtered total exceeds it, and the CSV carries an
  `is_finalized` column.
