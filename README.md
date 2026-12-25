# My Block Explorer

A self-hosted, **single-user** block explorer for EVM developers. Browse any
viem-supported chain, index contract events into local DuckDB files, inspect
verified sources, storage layouts, and read/simulate contracts — all on your own
machine.

> **This is not a multi-tenant service.** DuckDB allows a single writer per
> database file, and by default (no `ADMIN_TOKEN` set) the core-workflow write
> endpoints are open (see [Security](#security--admin)). Run it for yourself
> locally; if you ever expose the API on a shared network, set `ADMIN_TOKEN` and
> the CORS allowlist, or put it behind a reverse proxy with authentication.

Live frontend-only demo (no local backend — the API-dependent features need your
own server): https://wmzy.github.io/my-block-explorer/

> **Mobile-adapted.** All pages stack responsively at ≤768px (tables scroll
> in-card, wide columns like the tx-list Method column collapse); deep views
> were browser-verified at 375px. Density is still tuned for desktop — report
> anything cramped.

## Features

- **In-app help section** — `/help` documents how the explorer works and what
  its data means: eight topics (getting started, navigation, addresses,
  contracts, tokens, storage, RPC settings, troubleshooting) each linkable on
  its own, plus keyboard shortcuts, a glossary and an FAQ. Reachable from the
  top bar, the command palette (Ctrl/Cmd+K) and the Tools hub; works with the
  backend offline
- **700+ chains, zero config** — every chain defined in `viem/chains` (709
  unique chain IDs in the pinned viem version) works out of the box; 10 popular
  chains are pinned at the top of the chain picker (`POPULAR_CHAINS` in
  `src/config/chains.ts`)
- **MCP server for AI assistants** — `npx my-block-explorer-mcp` exposes the
  explorer to Claude Desktop / Cursor / agent harnesses as read-only tools
  (blocks, transactions, balances, verified sources, indexed events, decoded
  call traces, state changes, failed frames, logs, token transfers, gas oracle,
  ENS) over the same honesty contracts as the UI ([docs/MCP.md](docs/MCP.md))
- **English / 简体中文 interface** — switch language in Settings; the choice
  persists and is included in backups; a first visit from a Chinese-language
  browser starts in `zh-CN` ([docs/I18N.md](docs/I18N.md))
- **On-demand event indexing** — index specific block ranges for a contract,
  query decoded events with argument filters, export CSV
- **Contract tools** — verified source & ABI (Sourcify → Blockscan fallback),
  storage layout + slot reads, `read`/`simulate`/`estimate-gas`, in-page
  Sourcify verification, local compile verification, `cast` command export from
  the Interact form, an Etherscan-compatible verification API for
  `forge verify-contract` / `hardhat-verify`, and auto-verification from local
  Foundry/Hardhat build artifacts (`ARTIFACT_DIRS`; scan results on the Ops
  page)
- **Proxy detection & EIP-7702** — on-chain proxy detection collects every
  signal from the RPC (EIP-1967 implementation / beacon slots, EIP-1822
  PROXIABLE, ZeppelinOS, Gnosis Safe singleton at storage slot 0 with a
  `masterCopy()` getter plus slot-0 fallback, EIP-1167 exact clones,
  clone-with-immutable-args templates marked **inferred**, EIP-2535 Diamond
  facets via `facetAddresses()`, getter-based proxies, and EIP-7702 `0xef0100`
  delegations) and, when signals disagree, warns and lists every candidate
  implementation side by side instead of trusting the first; backend detection
  persists conflicts and facets. EIP-7702 delegated accounts are readable
  through their delegate implementation from the contract page ("Read as Proxy")
  and linked from the address page ("Read via delegate →"); decoded call traces
  try every candidate proxy implementation
- **Metadata packs, token logos & phishing warning** — the Ops page installs
  user-triggered data packs from a catalog shipped with the package (no data is
  bundled or downloaded automatically): Trust Wallet **token logos** (indexed
  per chain, images fetched on demand from the token's logoURI host and cached
  under the metadata cache directory; shown beside tokens in the directory,
  token page and address holdings only once the pack is installed),
  `dawsbot/eth-labels` **public address labels** (stored with `source: 'pack'`;
  built-in and your own labels win; label rows show provenance and updated time;
  the same Ops card exports and imports labels as CSV), and the Forta **phishing
  address set** (a flagged address shows a risk warning on its address page — no
  match is never worded as "safe"). Each pack shows its source, license, dataset
  list, item count and install time; Remove deletes the pack's rows and logo
  cache. **ENS avatars** (`getEnsAvatar`, mainnet) are shown beside the address
  page title only when an ENS name resolves
- **Read all getters & guessed ABI** — the Interact view reads every
  zero-argument getter in one Multicall3 `aggregate3` request (per-getter
  failure reasons; individual calls with a visible note where Multicall3 is not
  deployed, e.g. a fresh Anvil). Unverified contracts (no verified or pasted
  ABI) run `evmole` in the browser on the bytecode to guess selectors, argument
  types and state mutability: functions carry a **guessed** chip, return values
  stay raw hex, names/types are refined via the signature lookup, guessed
  calldata is built from the real 4-byte selector, and write forms show a
  guessed-ABI warning plus `scanAbiRisks` name-based flags
- **Local dev-node console** — when the selected chain's RPC is Anvil or Hardhat
  (`web3_clientVersion`), a **Dev** entry appears in the navigation
  (`/chain/:chainId/dev`): `eth_accounts` / impersonation (tracked in this
  browser), set balance / nonce / code / storage, automine + interval mining,
  mine blocks, time travel, browser-local snapshots with revert, pending-pool
  drop / replace (pool listing where the node exposes `txpool_content`, drop by
  hash on Hardhat) and node reset with the explorer's cached-data clear.
  Everything runs directly against the chain RPC — nothing is stored on the
  backend — and the Interact write forms gain a "Send via node" path for
  unlocked/impersonated accounts
- **Token pages (lightweight)** — ERC-20 detection on contract addresses
  (name/symbol/decimals/totalSupply via Multicall3), token-centric transfer scan
  (filter by emitting contract), and discovered top holders with explicit "may
  be incomplete" caveats
- **Dedicated token view** — `/chain/:id/token/:address` assembles overview,
  transfers, top-10 holders distribution and mint/burn totals (all
  discovery-based, honestly caveated); self-guards EOAs and non-token contracts
- **Address depth** — balance-over-time chart (anchored to the live RPC
  balance), NFT holdings aggregation (ERC-721 id sets / ERC-1155 deltas from the
  transfers scan), read-only approvals viewer (discovered spenders + live
  allowance reads; revoke via revoke.cash), and an Internal Txns tab
  (browser-side callTracer over the discovered window, bounded to the first 25
  txs)
- **Address-history index sources** — per chain, the Transactions tab can query
  an external Etherscan-compatible index source (`module=account&action=txlist`)
  instead of the RPC heuristic. The built-in catalog ships keyless Blockscout /
  Routescan suggestions as a directory only (no bundled data, ADR-0010); each
  entry and custom URLs require explicit consent ("addresses on this chain will
  be sent to `<host>`") and are probed before being stored — a failing probe is
  refused with nothing saved. Only the per-chain configuration is persisted
  (`address_index_sources`); external history is never stored, indexed results
  are labelled with their host and stay `partial`, and a failing source falls
  back to the heuristic with a visible "external index source `<host>` failed"
  warning. `INDEXER_TX_APIS` stays supported as an env fallback for chains with
  no stored row
- **Decoded method names in tx lists** — batched openchain selector resolution
  (one request per 25 rows); plain transfers stay honest "—"
- **Charts** — `/chain/:id/charts`: blocks/day, block time, gas usage and gas
  prices over ~30 days, sampled client-side from RPC with per-chart source
  labels (never presented as full-chain indexer truth)
- **Live blocks + watchlist** — SSE push of new blocks with silent fallback to
  polling; server-side watch subscriptions get in-page + browser-notification
  matches against live blocks while the page is open
- **Signature decoding** — unknown function selectors and event topic0s resolve
  through the openchain signature database (DuckDB-cached, 24h negative TTL) on
  transaction details
- **Call traces** — `debug_traceTransaction` (callTracer) renders as an indented
  call tree on tx details when the RPC supports it, with honest "not supported
  by this RPC" degradation
- **State changes** — tx details list every balance / nonce / code / storage
  change a transaction made (`debug_traceTransaction` prestateTracer, falling
  back to `trace_replayTransaction`), typed by the cached storage layout where
  one exists, with the same honest "not supported by this RPC" degradation
- **Balance changes** — tx details roll the state changes and the receipt's
  ERC-20 / 721 / 1155 Transfer events into one address × asset × change table
  (net deltas, before → after for the native coin, USD where a price exists),
  sharing the state-diff request with the State changes card
- **Decoded call traces** — each call-trace frame shows its function name, named
  args, return values and revert reason when an ABI is known (verified source,
  proxy implementation or a pasted custom ABI), pairs `bytes` args with the
  child call they encode (`execTransaction.data`, multicall `callData`), and
  toggles Decoded / Raw; frames without an ABI stay selector-only
- **Opcodes & gas** — tx details summarize `debug_traceTransaction` default
  struct logs: failed frames with each frame's REVERT / INVALID pc and a
  last-12-steps window, a per-opcode gas table (own gas — gas forwarded by
  CALL-family opcodes is excluded so it is not double counted; intrinsic gas and
  refunds are not included), and the top 10 hottest (frame, pc) pairs. Frames
  align to the call tracer (code-less calls consume their child frame without
  steps); without it the card falls back to depth-inferred frames. Traces over
  200,000 steps are analyzed up to the cap and marked partial; Anvil needs
  `--steps-tracing` to record steps (empty state says so)
- **Frame inspector** — pick a frame of an opcode trace to load its bytecode
  (read at the block before the transaction; CREATE / CREATE2 frames use the
  call tracer's init code), view the disassembly with executed-pc counts
  (executed-only filter) or the frame's own executed steps, map instructions to
  their Solidity source line when the contract has a stored source map (Sourcify
  or local compile/artifact verification; runtime vs creation code chosen by
  frame), and on demand fetch a stack-enabled trace to see each step's stack
  (top first, full stack in the hover title). Loading is explicit — no extra
  RPCs or source-map lookups until you click; without a source map, historical
  state or backend the inspector says so; when code falls back to `latest` it
  says that too
- **Address annotations** — private per-chain labels (backend-persisted,
  admin-gated writes) and CSV export of the discovered transaction list
- **Cached-contract directory** — `/chain/:id/contracts` lists every locally
  cached contract source; the global search surfaces local contract-name matches
- **Gas tracker** — base-fee sparkline + priority-fee tiers from
  `eth_feeHistory` (browser RPC, 60s polling)
- **Raw RPC JSON** — lazy collapsible raw transaction/receipt/block payloads on
  detail pages
- **Light/dark/system theme** with persistence, backend version chip in the
  topbar
- **PWA (installable)** — manifest + service worker make the explorer
  installable as a standalone app; the worker caches ONLY the app shell (HTML +
  hashed assets) for offline boot — blockchain data is never cached or served
  stale, and the dev server is never controlled
- **Docker packaging** — multi-target `Dockerfile` (API + static web) and
  `compose.yaml` (see [Deployment](docs/DEPLOYMENT.md#4-docker))
- **Data separation** — ephemeral data (balances, latest blocks) is fetched in
  the browser directly from RPC; persistent data (sources, events, labels) is
  cached in DuckDB behind the local API
- **Auto-discovery** — only for a static-hosted page: it scans
  `localhost:8201-8205`, with a manual URL fallback. Documents the API serves
  itself are same-origin and skip discovery entirely

## Tech stack

Exact versions in `package.json`.

| Area         | Choice                                                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| UI           | React 19, `@native-router/react` (flat typed route table — not React Router), haze-ui component library + Linaria (`@wyw-in-js/vite`) styling |
| Build        | Vite 8 (`@vitejs/plugin-react`, `vite-plugin-haze-ui` for on-demand CSS)                                                                      |
| Server state | `react-toolroom` query layer (`src/util/useQuery.ts`)                                                                                         |
| HTTP         | `fetch-fun` (`src/util/http.ts`), API base resolved at runtime by service discovery                                                           |
| API          | Hono 4 on Node.js 26 (one process serves the SPA and the API; Vite dev proxies /api)                                                          |
| Storage      | DuckDB (`@duckdb/node-api`) via a custom PostgreSQL-compatible adapter for Drizzle ORM                                                        |
| Chain access | viem 2 (both frontend and backend create per-chain clients)                                                                                   |

## Getting started

Three run modes, one frontend: (1) **RPC-only** — open the frontend, no backend,
everything read live from public RPCs; (2) **local backend** —
`npx my-block-explorer --port 8201` adds event indexing, labels and contract
caching in local DuckDB files; (3) **shared deployment** — the same API on a
reachable host with `ADMIN_TOKEN` and a CORS allowlist. Details:
[docs/INSTALLATION.md](docs/INSTALLATION.md#three-ways-to-run-it).

Requires Node.js 26+ and [pnpm](https://pnpm.io/) (the repo's node_modules
layout breaks npm).

```bash
pnpm install
pnpm dev          # the real API on :8201, then Vite on :3000 proxying /api (one HTTP stack)
```

No environment setup is required to start — see [Configuration](#configuration)
for the optional variables that actually exist in code.

`pnpm dev` runs both halves (API first, then Vite with `/api` proxied to it) —
the same one-origin shape as production, so streaming and startup behavior
cannot diverge. Run them separately when you want to:

```bash
pnpm dev:server   # tsx watch src/cli.ts --port 8201 --no-open → http://localhost:8201
pnpm dev:web      # Vite alone on :3000, still proxying /api to :8201
```

Do not run a second DuckDB writer against the same file (the standalone server
and `pnpm dev`'s API would both hold it).

Done with it? `npx my-block-explorer uninstall` removes the local DuckDB data
(it shows sizes and asks before deleting anything).

### Production build

```bash
pnpm build        # client (dist/client) + server (dist/server)
pnpm start        # node dist/server/cli.js — ONE origin: SPA + API on 8201
pnpm build:pages  # frontend-only build with VITE_BASE=/my-block-explorer/ for the GitHub Pages demo
```

By default the server serves the built SPA itself: opening
`http://localhost:8201/` is the whole app, same-origin with the API — no
discovery, no CORS setup. The published npm package ships `dist/client` too.
Static hosting (Pages/CDN, the `web` Docker target) remains supported as a
secondary mode: there the page needs a backend URL and that backend must allow
the page's origin; see
[Ports and service discovery](#ports-and-service-discovery).

### Docker

Prefer containers? The repo ships a multi-target `Dockerfile` plus
`compose.yaml`:

```bash
docker compose up -d --build   # SPA + API in one container: http://localhost:8201
```

The `api` target packages the Node 26 server **and the built SPA** (DuckDB files
under `/app/data`, healthchecked): one origin, no CORS pairing. The `web` target
still builds a standalone nginx image for CDN/static hosting; in that topology
the API needs `CORS_ALLOWED_ORIGINS` set to the page's origin and each visitor
types the API URL into the setup screen once. Details, security notes
(`ADMIN_TOKEN`, never `ENABLE_DEBUG_API` on shared hosts):
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#4-docker).

### Database migrations

```bash
pnpm db:generate   # generate Drizzle migration files (schema → ./drizzle)
```

Migrations are **applied automatically at server boot** by the DuckDB adapter's
runner (`src/database/duckdb-postgres-adapter.ts`) — there is no `db:migrate`
step, and Drizzle Kit itself cannot connect to DuckDB. Inspect data with the
in-app SQL console (`/sql`) or the DuckDB CLI.

### Tests / quality

```bash
pnpm test               # Vitest (all)
pnpm test:unit          # tests/unit only
pnpm test:integration   # tests/integration only
pnpm test:browser       # Playwright smoke (needs pnpm build)
pnpm typecheck          # tsc --noEmit
pnpm lint               # ESLint
```

Vitest is transform-only; close every change with `pnpm typecheck`. For quick
iteration use `pnpm vitest run --changed`; changes to tests, dependencies or the
lockfile get one full `vitest run --maxWorkers=4` run.

## Ports and service discovery

- **Dev (default):** `pnpm dev` starts the real API on **8201** and then Vite on
  **3000**, which proxies `/api/*` to the API (`vite.config.ts` →
  `server.proxy`). The browser sees one origin; the API sees the browser's real
  socket and Origin.
- **Standalone:** `pnpm dev:server` / `pnpm start` listen on **8201** (`PORT`
  env override; the CLI also accepts `--port`).
- **Discovery (static-hosted pages only):** on load the page scans
  `localhost:8201-8205`, probing `GET /api/health` on each
  (`src/hooks/useAutoDiscovery.ts`). If none respond it shows a setup screen
  (which keeps re-probing automatically every ~4 s) where you can enter a
  backend URL manually; the choice persists in localStorage and is **never
  auto-cleared** — a temporarily unreachable saved URL only degrades to the
  localhost scan for that session.
- **A hosted frontend cannot auto-discover a remote backend.** The scan is
  localhost-only. When using the GitHub Pages build (or any static hosting) you
  must type your backend URL into the setup screen, and the backend must allow
  the frontend's origin — add it to `CORS_ALLOWED_ORIGINS` (or point
  `FRONTEND_URL` at it); see [CORS](#cors).

## Data layout

One DuckDB file: `data/blockchain.db` (`DATABASE_URL`, default
`duckdb://data/blockchain.db`) holds every persistent table, chain-scoped by
composite keys — contract sources/ABIs, storage layouts, indexed event ranges
and decoded logs, labels, watch subscriptions, custom chains, RPC configs,
address-history index source configs, deep-scan jobs/findings/internal
transactions, signature cache, provider limits, metadata pack tables and the
bounded read-through block/transaction cache. A legacy `data/chains/` directory
from older versions may exist; nothing writes there anymore.

## Configuration

Environment variables actually read by the code (no example env file ships with
the repo; RPC URLs come from viem chain defaults plus admin-gated overrides in
the DB — not from env):

| Variable                        | Where                                        | Effect                                                                                                                                                                                                                                                                     |
| ------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                          | server / vite                                | Standalone API port (default 8201); Vite dev server port (default 3000)                                                                                                                                                                                                    |
| `DATABASE_URL`                  | `src/database/drizzle.ts`                    | Main DuckDB file (default `duckdb://data/blockchain.db`)                                                                                                                                                                                                                   |
| `ADMIN_TOKEN`                   | `src/middleware/admin-token.ts`              | Shared secret for the two-tier admin gate (`x-admin-token`, timing-safe compare; see [Security](#security--admin)). Also accepted as the `apikey` field of the Etherscan-compatible verification endpoint                                                                  |
| `HOST`                          | `src/server.ts`                              | Bind address; unset/empty = `127.0.0.1` (loopback only). Non-loopback binds trigger startup security checks and a 10× lower rate-limit posture (local loopback binds get 10× budgets)                                                                                      |
| `ALLOW_INSECURE_START`          | `src/startupChecks.ts`                       | `1` accepts the fatal posture (non-loopback `HOST` + `ENABLE_DEBUG_API=1`) and starts anyway; the loud warning still fires                                                                                                                                                 |
| `ENABLE_DEBUG_API`              | `src/api-app.ts`                             | `1` mounts `POST /debug/db/query` (raw SQL; fail-closed on `ADMIN_TOKEN`). Refuses to start on a non-loopback bind unless `ALLOW_INSECURE_START=1`                                                                                                                         |
| `SERVE_STATIC_DIR`              | `src/server.ts`, `src/middleware/og-meta.ts` | SPA directory served by the API process (per-route og/twitter meta for JS-less requests). The CLI resolves the packaged `dist/client` automatically; an explicit value wins; `null` keeps API-only when embedding `createServer`                                           |
| `CORS_ALLOWED_ORIGINS`          | `src/middleware/cors-origins.ts`             | Extra allowed CORS origins (comma-separated), in addition to loopback and `FRONTEND_URL`                                                                                                                                                                                   |
| `FRONTEND_URL`                  | CLI + CORS                                   | URL opened by the CLI's `--open` flag (default: this server's UI when the packaged client is present); also added to the CORS origin allowlist                                                                                                                             |
| `LOG_LEVEL`                     | `src/server/logger.ts`                       | pino level (default `info`)                                                                                                                                                                                                                                                |
| `NODE_ENV`                      | logger / vite                                | `development` enables pino-pretty and dev source maps; production build otherwise                                                                                                                                                                                          |
| `HTTP_PROXY` / `HTTPS_PROXY`    | `src/server.ts`                              | Outbound RPC proxy via undici `EnvHttpProxyAgent`; lowercase variants honored; `NO_PROXY` defaults to `127.0.0.1,localhost,::1`                                                                                                                                            |
| `ARTIFACT_DIRS`                 | `src/services/ArtifactVerifyService.ts`      | Comma-separated Foundry `out/` / Hardhat `artifacts/build-info` dirs scanned at startup and on rescan: compile + runtime-bytecode match against chain 31337 and configured chains, persisted as `verificationSource: 'artifact'`; unmatched items reported on the Ops page |
| `INDEXER_TX_APIS`               | `src/config/indexedSources.ts`               | Opt-in per-chain external address-history sources as JSON `{ "<chainId>": "<txlist base URL>" }`; applies only while no DB row exists for the chain (see [Address-history index sources](docs/CONFIG.md#address-history-index-sources))                                    |
| `RATE_LIMIT_DISABLED`           | `src/middleware/rate-limit.ts`               | `1` disables the token-bucket rate limiters (e.g. for load tests)                                                                                                                                                                                                          |
| `SOURCIFY_SERVER_URL`           | `src/services/ContractVerifyService.ts`      | Sourcify server base URL (default `https://sourcify.dev/server`)                                                                                                                                                                                                           |
| `EXPLORER_API_URL`              | `src/mcp/cli.ts`                             | Backend REST origin for the MCP CLI (`my-block-explorer-mcp`), default `http://127.0.0.1:8201` — see [docs/MCP.md](docs/MCP.md)                                                                                                                                            |
| `VITE_BASE`                     | build time                                   | Base path for the Pages build (`pnpm build:pages` sets `/my-block-explorer/`)                                                                                                                                                                                              |
| `API_PORT` / `API_PROXY_TARGET` | dev tooling                                  | `scripts/dev.mjs` API port (default 8201) / Vite proxy target (default `http://127.0.0.1:<API_PORT>`)                                                                                                                                                                      |

## Security & admin

The trust model is **one local user**. Read endpoints are open; writes and admin
endpoints are gated in two tiers, both keyed on the `x-admin-token` header
(compared with `timingSafeEqual` in `src/middleware/admin-token.ts`):

- **Opt-in gated writes** (`requireAdminTokenIfConfigured`): enforced **only
  when `ADMIN_TOKEN` is set** on the server — with the variable unset the
  request passes straight through, so a zero-config local session works out of
  the box. This tier covers the core-workflow writes:
  - event-range mutations: `POST/PATCH/DELETE …/events/ranges*`,
    `POST …/events/ranges/quick`, and `start`/`pause`/`resume`
  - RPC-config writes (`POST` / `DELETE /api/rpc-configs`) and address-history
    index-source writes (`POST` / `DELETE /api/index-sources`)
  - labels (cross-chain list, CSV export/import) and watch-subscription writes,
    metadata pack install/remove
  - custom chains and per-chain cached-data reset, contract verification writes
    (Sourcify, local compile, manual marks), clear-cache and storage-layout
    cache deletes, open-in-ide, address deep-scan writes and artifact rescan
  - `GET /api/rpc-configs` and `GET /api/index-sources` are open but return
    endpoint URLs **redacted to scheme + host** for any origin the CORS policy
    doesn't already trust — custom endpoints often embed API keys;
    loopback/allowlisted origins get full URLs. `GET /api/ops/summary` is opt-in
    gated like a write (it exposes storage/job state)
- **Fail-closed admin/diagnostic surface** (`requireAdminToken`): rejected with
  403 whenever `ADMIN_TOKEN` is unset or the header doesn't match — there is no
  default token. This tier covers:
  - `/api/sql/*` (the SQL console) and the ops uninstall pair
    (`/api/ops/uninstall/preview`, `/api/ops/uninstall`)
  - `POST /debug/db/query` when `ENABLE_DEBUG_API=1`
- In the UI, open the ⚙️ RPC settings modal and fill the **"Admin token (stored
  in this browser)"** field; it is kept in localStorage and attached to requests
  automatically (`src/util/adminAuth.ts`).
- **`ENABLE_DEBUG_API=1`** mounts `POST /debug/db/query`, which executes
  arbitrary SQL against your databases. Never enable it on anything reachable by
  others; on a non-loopback host the server refuses to start unless
  `ALLOW_INSECURE_START=1`.
- With `ADMIN_TOKEN` unset, the opt-in-gated writes above are open to anyone who
  can reach the API. Combined with DuckDB's single-writer model, this is fine
  for a local single-user deployment but **must not** be exposed on a shared or
  public network — set `ADMIN_TOKEN` (and restrict CORS origins) or put the API
  behind an authenticated reverse proxy (e.g. nginx with basic auth / mTLS) if
  more than your own browser can reach it.

### CORS

Cross-origin access uses an allowlist (`src/middleware/cors-origins.ts`), not
`*`:

- Requests without an `Origin` header (same-origin fetches, curl) get no CORS
  headers at all.
- Loopback origins — `localhost`, `127.0.0.1`, `[::1]`, any port — are always
  allowed (the Vite dev server on `localhost:3000` reaching the API on
  `localhost:8201`).
- Additional origins come from `CORS_ALLOWED_ORIGINS` (comma-separated) and
  `FRONTEND_URL`.
- The Vite dev server applies the same shared allowlist to its own CORS config
  (imported relatively into `vite.config.ts`), so dev-server responses and the
  proxied `/api` agree with the API's policy.

## How the backend behaves

Details a developer will run into:

- **Event indexing is manual and range-based.** You add a block range for a
  contract; `EventIndexingService` runs at most two concurrent range walks, the
  rest FIFO-waiting on a slot (one slot per range). `start`/`resume` return
  `202` immediately; the UI polls range status. On server start, ranges left in
  `indexing` by a previous process are reconciled to `error` with _"Interrupted
  by server restart — resume to continue"_. Range mutations are opt-in gated
  (see [Security](#security--admin)).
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
  24 h; storage-layout `NOT_FOUND` 24 h; signature `NOT_FOUND` 24 h.
- **Address API returns persistent data only** — no balance or transaction count
  (the UI reads those live from RPC). Transaction history is heuristic
  (balance-change binary search) unless a per-chain external index source is
  configured (`/api/index-sources`; responses then carry
  `source: { kind: 'indexer', host }` with `coverage: 'partial'`, or
  `indexerFallback: { host }` when the configured source failed and the
  heuristic answered), and the response reports `coverage`
  (`complete`/`partial`/`none`); unknown coverage renders a "source unknown"
  banner instead of pretending the history is complete.
- **Cross-site writes are rejected.** Browsers send `Origin` on every non-GET
  request; a foreign origin (or `Sec-Fetch-Site: cross-site`) is refused with
  `403 cross_site_write_rejected` before any handler runs. CORS alone only
  blocks the _response_, not the write — this guard is what protects the
  tokenless local backend from a drive-by page. Non-browser clients (curl, the
  MCP REST client) send no `Origin` and are unaffected.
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

## Docs

**Shipped in this package:** this README. **Repository docs:**

- [Installation](docs/INSTALLATION.md) — install from source or npm, the three
  run modes, Foundry/Hardhat verification, artifact auto-verification, uninstall
- [Configuration](docs/CONFIG.md) — config file map, chain registry, DB-backed
  configuration, browser state, i18n, caches
- [Deployment](docs/DEPLOYMENT.md) — deployment shapes, Docker, security model,
  PWA behavior
- [API reference](docs/API.md) — HTTP endpoints (route files are the source of
  truth)
- [MCP server](docs/MCP.md) — the explorer as read-only tools for AI assistants
- [Architecture](docs/ARCHITECTURE.md) — routing, chain model, search dispatch,
  auto-discovery, backend jobs
- [i18n](docs/I18N.md) — locale model, catalogs, conventions, coverage
  vocabulary
- [Contributing](docs/CONTRIBUTING.md) — setup, commands, testing discipline,
  conventions
- [Architecture decision records](docs/adr/) — durable decisions behind the
  conventions
- [Docs index](docs/README.md)

## License

MIT
