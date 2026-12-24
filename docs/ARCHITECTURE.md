# Architecture

System as shipped (maintained; English). Verified against the code — the cited
files are the source of truth. Historical records (the original design-era
document, wave logs) live in [archive/](./archive/).

## System as shipped

### Routing and navigation

There is no React Router and no nested routing. `src/views/index.tsx` defines
one **flat `createRoutes` table** (`@native-router/react`), each route mapping
to a lazily imported view. Every data page is scoped by a `/chain/:chainId`
prefix; the full current path set (see the file — it is the source of truth):

Chain-scoped pages: `/chain/:chainId` · `/blocks` · `/transactions` ·
`/pending` · `/broadcast` · `/dev` · `/contracts` · `/tokens` · `/token/:address` ·
`/charts` · `/block/:blockNumber` (numbers only, not hashes) · `/tx/:txHash` ·
`/address/:address` · `/contract/:address` · `/contract/:address/events`.

Chainless pages: `/` (dynamic redirect) · `/search` · `/sql` · `/ops` ·
`/signatures` · `/tools` · `/help` (+ `/help/:topic`) · `/about/coverage`.
The route table is the type contract (`AppPaths`, `TypedLink`), and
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

### The chain model: the chain lives in the URL

There is no global chain state. Because the chain is a route param, a deep link
is unambiguous, shareable and reload-safe; switching chains is _just a
navigation_ — nothing is torn down or re-bootstrapped.

- `src/config/chains.ts` — `SUPPORTED_CHAINS = Object.values(chains)` from
  `viem/chains`: **every chain viem defines works, with no per-chain
  registration**. In the pinned viem version that is 732 exports deduped to 704
  unique chain ids (several exports are aliases or testnet twins of one id; the
  picker dedupes by id). "Supported" means exactly `isChainSupported(id)` — an
  id lookup in that set; a viem upgrade is what adds chains.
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

**The chain selector UI.** `ChainSelector` (inside
`src/components/TopNavigation.tsx`, top-right) shows the current chain name (+
Testnet badge) and offers:

- a type-over filter — `searchChains()` matches name, chain id or native symbol,
  with a "Found N chains · Press Enter to select first" hint;
- keyboard: `Enter` picks the first filtered match, `Escape` closes; the search
  term resets when the dropdown closes; click-outside closes;
- entries show `ID • native symbol`, ⭐ for `POPULAR_CHAINS`, testnet badges;
  the list comes from `getSortedChains()` (sorted by type and popularity,
  deduped by id).

**The top-bar layout.** The bar is **two rows at every width**: brand + search box
+ right-hand controls (palette, theme, RPC, chain selector, version chip) share
the primary row; the page links (blocks … Ops) own a wrapping second row — one
row cannot hold all four groups inside the 1200px content column (the ten links
alone measure ≈680px, the chain selector 180px, the controls ≈420px). The search
box is the primary row's flexible member (`flex: 1 1 auto`, 240px floor, 640px
ceiling; ≈420–520px of input on a desktop, full-width below 768px).
`TopNavigation` publishes the bar's live height as `--app-nav-height` on `<html>`
(ResizeObserver); anything sticky below the bar offsets by that variable — never
a hardcoded pixel value — because the height changes with breakpoints and with
the inline search notice.

### Search dispatch (the top-bar search box)

One dispatcher (`navigateForQuery` in `src/components/TopNavigation.tsx`)
sanitizes the input and classifies it with the shared `util/validation` helpers
(the same pair every other search surface uses):

- **Address** → deep-links straight to `/chain/:chainId/address/:address` on the
  current chain.
- **Block number** → deep-links straight to the block page (numbers only).
- **Hash** → goes through the chain-scoped search API
  (`GET /api/chains/:chainId/search` through the shared HTTP layer, whose base
  resolves same-origin first and a discovered/manual backend otherwise) to
  decide tx vs. block-hash; a block hash lands on the block page by number.
- **ENS name** → resolved **client-side against a mainnet client**
  (`createRpcClient(1)` — the ENS registry only exists on mainnet, so the lookup
  target never changes with the viewed chain); the resolved address is then
  viewed on the _current_ chain, and every ENS surface labels the result
  "resolved on Ethereum". "Name not found" (definitive) and "resolution failed"
  (RPC did not answer — offers Retry) are distinct outcomes.
- **Anything else** → `/search?q=…&chain=…` so the global search endpoint
  searches the current chain and its suggestions link back to that chain.

Inline notices under the box distinguish a definitive miss, a degraded
(data-source errored) response, and ENS resolved/failed outcomes. Focusing the
box shows the **per-browser history dropdown** — entries live in localStorage
(`be:searchHistory`, max 10, never sent to or read from the server) with a Clear
button and per-item removal; a history entry re-runs on the chain it was
recorded on.

### RPC settings modal (`src/components/RpcConfig.tsx`)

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

### Frontend↔backend auto-discovery

How the frontend finds the API server: `src/hooks/useAutoDiscovery.ts` (hook) +
`src/util/apiBase.ts` (base URL consumed by the HTTP layer) +
the service-discovery gate in `src/index.tsx` (renders the `ServiceSetup` screen
until a backend is found). The scan below only runs for a document WITHOUT the
same-origin marker — the default `npx my-block-explorer` shape and the dev
proxy both carry it and use their own origin with no scan and no setup screen.

1. On mount, `autoDiscover()` scans **`localhost` ports 8201–8205**, probing
   `GET /api/health` on each with an `AbortController` timeout (`probeHealth`).
   Status machine: `idle → discovering → found | not-found | error`.
2. The first healthy backend wins; its URL is persisted to localStorage
   (`my-block-explorer-api-url`) and pushed into `setApiBase()` so every request
   from `src/util/http.ts` (fetch-fun chain) is prefixed with it.
3. If no port answers, the app shows the setup screen with a **manual URL
   fallback**: the user types a backend URL, it is validated by probing
   `/api/health`, then persisted like an auto-discovered one. The screen keeps
   re-probing automatically (~4 s).
4. `reconnect()` prefers the saved URL and falls back to a fresh port scan;
   `disconnect()` clears runtime state but keeps the saved URL — a temporarily
   unreachable saved URL only degrades to the localhost scan for that session
   (the choice is **never auto-cleared**).

**Same-origin mode outranks discovery.** When the document was served by the
explorer API itself, it carries
`<meta name="explorer-api" content="same-origin">` (`util/sameOriginMarker.ts`)
and the client uses its own origin — no port scan, no setup screen. Both the
CLI (`SERVE_STATIC_DIR` resolved from the packaged `dist/client`) and the Vite
dev server (which injects the marker and proxies `/api` to the real API) serve
such documents.

What this means per run mode:

- **Default (`npx my-block-explorer`, `pnpm start`)**: ONE process, ONE origin —
  SPA + API on 8201. Nothing to configure.
- **Dev (`pnpm dev`)**: `scripts/dev.mjs` starts the REAL server on :8201
  first (DuckDB, migrations, startup reconciliation and the watch timer all
  run), waits for `/api/health`, then starts Vite on :3000 with `/api` proxied
  to it. Vite injects the same-origin marker, so the frontend uses its own
  origin; there is no second HTTP stack, so SSE streaming, shutdown and job
  lifecycle behave exactly as in production. `pnpm dev:web` runs Vite alone
  against an API you started yourself (same proxy target).
- **Static hosting (Pages/CDN, the Docker `web` target)**: discovery scans
  `localhost:8201-8205` or the user enters a URL once; that backend must allow
  the page's origin (`CORS_ALLOWED_ORIGINS`) and rejects cross-site writes. A
  hosted page cannot discover a REMOTE backend — only `localhost` is scanned.

The topbar's backend version chip reads `ServiceInfo.version`
(`{ host, port, url, version?, latency? }`) from the discovery layer's cached
health probe — no extra request, never blocks rendering.

---

Historical design-era document (中文): [archive/architecture-design-zh.md](./archive/architecture-design-zh.md).
