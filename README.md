# My Block Explorer

A self-hosted, **single-user** block explorer for EVM developers. Browse any
viem-supported chain, index contract events into local DuckDB files, inspect
verified sources, storage layouts, and read/simulate contracts — all on your own
machine.

> **This is not a multi-tenant service.** DuckDB allows a single writer per
> database file, and by default (no `ADMIN_TOKEN` set) the core-workflow write
> endpoints are open (see [Security](#security)). Run it for yourself locally;
> if you ever expose the API on a shared network, set `ADMIN_TOKEN` and
> `ALLOWED_HOSTS`, restrict the CORS allowlist, or put it behind a reverse proxy
> with authentication.

Live frontend-only demo (no local backend — the API-dependent features need your
own server): https://wmzy.github.io/my-block-explorer/

> **Mobile-adapted.** All pages stack responsively at ≤768px (tables scroll
> in-card, wide columns like the tx-list Method column collapse); deep views
> were browser-verified at 375px. Density is still tuned for desktop — report
> anything cramped.

## Features

One line each — the detailed description of every feature is in
[docs/FEATURES.md](docs/FEATURES.md).

- **In-app help section** — `/help` explains how the explorer works and what its
  data means: eight linkable topics, keyboard shortcuts, a glossary and an FAQ;
  works with the backend offline
  ([details](docs/FEATURES.md#in-app-help-section))
- **700+ chains, zero config** — every chain in `viem/chains` (709 unique chain
  IDs in the pinned version) works out of the box; 10 popular chains are pinned
  in the picker ([details](docs/FEATURES.md#700-chains-zero-config))
- **MCP server for AI assistants** — `npx my-block-explorer-mcp` exposes 20
  read-only tools to Claude Desktop, Cursor and agent harnesses over the same
  honesty contracts as the UI
  ([details](docs/FEATURES.md#mcp-server-for-ai-assistants))
- **English / 简体中文 interface** — switch in Settings; the choice persists and
  travels in backups ([details](docs/FEATURES.md#english--简体中文-interface))
- **On-demand event indexing** — index specific block ranges for a contract (at
  most two concurrent range walks), query decoded events with argument filters,
  export CSV ([details](docs/FEATURES.md#on-demand-event-indexing))
- **Contract tools** — verified source & ABI, storage layout and slot reads,
  read / simulate / estimate-gas, in-page and Etherscan-compatible verification,
  auto-verification from Foundry/Hardhat build artifacts
  ([details](docs/FEATURES.md#contract-tools))
- **Proxy detection & EIP-7702** — every on-chain proxy signal collected from
  the RPC; conflicting signals are listed side by side instead of trusting the
  first; 7702 delegates read through their implementation
  ([details](docs/FEATURES.md#proxy-detection--eip-7702))
- **Metadata packs, token logos & phishing warning** — optional user-triggered
  packs (Trust Wallet token logos, public address labels, the Forta phishing
  set); nothing is bundled or downloaded automatically
  ([details](docs/FEATURES.md#metadata-packs-token-logos--phishing-warning))
- **Read all getters & guessed ABI** — every zero-argument getter in one
  Multicall3 request; `evmole` guesses selectors and argument types for
  unverified contracts (marked **guessed**)
  ([details](docs/FEATURES.md#read-all-getters--guessed-abi))
- **Local dev-node console** — on Anvil / Hardhat chains a **Dev** page:
  impersonation, set balance / nonce / code / storage, automine, time travel,
  snapshots, pending-pool control, node reset — straight against the RPC,
  nothing stored on the backend
  ([details](docs/FEATURES.md#local-dev-node-console))
- **Token pages (lightweight)** — ERC-20 detection, a token-centric transfer
  scan and discovered top holders with explicit caveats
  ([details](docs/FEATURES.md#token-pages-lightweight))
- **Dedicated token view** — `/chain/:id/token/:address`: overview, transfers,
  top-10 holder distribution and mint/burn totals, all discovery-based
  ([details](docs/FEATURES.md#dedicated-token-view))
- **Address depth** — balance-over-time chart, NFT holdings, a read-only
  approvals viewer and an Internal Txns tab
  ([details](docs/FEATURES.md#address-depth))
- **Address-history index sources** — per chain, query an Etherscan-compatible
  index instead of the RPC heuristic; probed before storing, labelled with its
  host, never stored, honest fallback when it fails
  ([details](docs/FEATURES.md#address-history-index-sources))
- **Decoded method names in tx lists** — batched openchain selector resolution;
  plain transfers stay an honest "—"
  ([details](docs/FEATURES.md#decoded-method-names-in-tx-lists))
- **Charts** — blocks/day, block time, gas usage and gas prices over ~30 days,
  sampled client-side with per-chart source labels
  ([details](docs/FEATURES.md#charts))
- **Live blocks + watchlist** — SSE push of new blocks with silent fallback to
  polling; server-side watch subscriptions with in-page and browser-notification
  matches ([details](docs/FEATURES.md#live-blocks--watchlist))
- **Signature decoding** — unknown selectors and topic0s resolve through
  openchain (cached, 24 h negative TTL)
  ([details](docs/FEATURES.md#signature-decoding))
- **Call traces** — `debug_traceTransaction` callTracer as an indented call
  tree, with honest "not supported by this RPC" degradation
  ([details](docs/FEATURES.md#call-traces))
- **State changes** — every balance / nonce / code / storage change a
  transaction made, typed by the cached storage layout
  ([details](docs/FEATURES.md#state-changes))
- **Balance changes** — state changes and Transfer events rolled into one
  address × asset × change table ([details](docs/FEATURES.md#balance-changes))
- **Decoded call traces** — function names, args, return values and revert
  reasons per frame when an ABI is known; Raw toggle
  ([details](docs/FEATURES.md#decoded-call-traces))
- **Opcodes & gas** — failed frames with their REVERT/INVALID pc, a per-opcode
  own-gas table and the hottest (frame, pc) pairs; partial above 200,000 steps
  ([details](docs/FEATURES.md#opcodes--gas))
- **Frame inspector** — bytecode, disassembly with executed-pc counts,
  source-line mapping and per-step stacks for any frame, loaded on demand
  ([details](docs/FEATURES.md#frame-inspector))
- **Address annotations** — private per-chain labels (backend-persisted) and CSV
  export of the discovered transaction list
  ([details](docs/FEATURES.md#address-annotations))
- **Cached-contract directory** — `/chain/:id/contracts` lists the locally
  cached sources; the global search surfaces contract-name matches
  ([details](docs/FEATURES.md#cached-contract-directory))
- **Gas tracker** — base-fee sparkline and priority-fee tiers from
  `eth_feeHistory` ([details](docs/FEATURES.md#gas-tracker))
- **Raw RPC JSON** — lazy collapsible raw payloads on the detail pages
  ([details](docs/FEATURES.md#raw-rpc-json))
- **Light/dark/system theme** — with persistence, plus a backend version chip in
  the topbar ([details](docs/FEATURES.md#lightdarksystem-theme))
- **PWA (installable)** — the worker caches only the app shell; blockchain data
  is never cached or served stale ([details](docs/FEATURES.md#pwa-installable))
- **Docker packaging** — a multi-target `Dockerfile` (API + static web) and
  `compose.yaml` ([details](docs/FEATURES.md#docker-packaging))
- **Data separation** — ephemeral data is read in the browser from RPC;
  persistent data lives in DuckDB behind the local API
  ([details](docs/FEATURES.md#data-separation))
- **Auto-discovery** — static-hosted pages scan `localhost:8201-8205` with a
  manual URL fallback; documents the API serves itself are same-origin and skip
  discovery ([details](docs/FEATURES.md#auto-discovery))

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

Requires Node.js 26+ and [pnpm](https://pnpm.io/) (the repo's node_modules
layout breaks npm).

```bash
pnpm install
pnpm dev          # the real API on :8201, then Vite on :3000 proxying /api (one HTTP stack)
pnpm build        # client (dist/client) + server (dist/server)
pnpm start        # node dist/server/cli.js — ONE origin: SPA + API on http://localhost:8201
```

Without cloning, `npx my-block-explorer` serves the same one-origin app from the
published package. `pnpm dev` runs both halves (API first, then Vite with `/api`
proxied to it) — the same one-origin shape as production, so streaming and
startup behavior cannot diverge. Run them separately when you want to
(`pnpm dev:server` for the standalone API on :8201, `pnpm dev:web` for Vite
alone on :3000), but never two DuckDB writers against the same file: the
standalone server and `pnpm dev`'s API would both hold it.

The explorer has three run modes — **RPC-only** (open the frontend, no backend,
everything read live from public RPCs), **local backend**
(`npx my-block-explorer` / `pnpm start`: event indexing, labels and contract
caching in one local DuckDB file, served from one origin) and **shared
deployment** (the same API on a reachable host with `ADMIN_TOKEN`,
`ALLOWED_HOSTS` and a CORS allowlist). The long form of each is in
[docs/INSTALLATION.md](docs/INSTALLATION.md#three-ways-to-run-it); Docker,
static hosting and reverse-proxy topologies in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). How the browser finds the backend, and
how event indexing, reorg reconciliation and search behave on it, is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Done with it? `npx my-block-explorer uninstall` removes the local DuckDB data
(it shows sizes and asks before deleting anything).

### Database migrations

```bash
pnpm db:generate   # generate Drizzle migration files (schema → ./drizzle)
```

Migrations are **applied automatically at server boot** by the DuckDB adapter's
runner (`src/database/duckdb-postgres-adapter.ts`) — there is no `db:migrate`
step, and Drizzle Kit itself cannot connect to DuckDB. Inspect data with the
in-app SQL console (`/sql`) or the DuckDB CLI.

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

| Variable                                  | Where                                        | Effect                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                    | server / vite                                | Standalone API port (default 8201); Vite dev server port (default 3000)                                                                                                                                                                                                                                                     |
| `DATABASE_URL`                            | `src/database/drizzle.ts`                    | Main DuckDB file (default `duckdb://data/blockchain.db`)                                                                                                                                                                                                                                                                    |
| `ADMIN_TOKEN`                             | `src/middleware/admin-token.ts`              | Shared secret for the two-tier admin gate (`x-admin-token`, timing-safe compare; see [Security](#security) and [docs/SECURITY.md](docs/SECURITY.md)). Also accepted as the `apikey` field of the Etherscan-compatible verification endpoint                                                                                 |
| `HOST`                                    | `src/server.ts`                              | Bind address; unset/empty = `127.0.0.1` (loopback only). Non-loopback binds trigger startup security checks and a 10× lower rate-limit posture (local loopback binds get 10× budgets)                                                                                                                                       |
| `ALLOWED_HOSTS`                           | `src/middleware/host-check.ts`               | Comma-separated hostnames/IPs the Host guard accepts beyond loopback (`192.168.1.10,explorer.lan`, with or without a port); a non-loopback `HOST` value is always accepted, `*` allows any host. Anything else → `403 forbidden_host`. Required for LAN and reverse-proxy topologies ([docs/SECURITY.md](docs/SECURITY.md)) |
| `ALLOW_INSECURE_START`                    | `src/startupChecks.ts`                       | `1` accepts the fatal posture (non-loopback `HOST` + `ENABLE_DEBUG_API=1`) and starts anyway; the loud warning still fires                                                                                                                                                                                                  |
| `ENABLE_DEBUG_API`                        | `src/api-app.ts`                             | `1` mounts `POST /debug/db/query` (raw SQL; fail-closed on `ADMIN_TOKEN`). Refuses to start on a non-loopback bind unless `ALLOW_INSECURE_START=1`                                                                                                                                                                          |
| `SERVE_STATIC_DIR`                        | `src/server.ts`, `src/middleware/og-meta.ts` | SPA directory served by the API process (per-route og/twitter meta for JS-less requests). The CLI resolves the packaged `dist/client` automatically; an explicit value wins; `null` keeps API-only when embedding `createServer`                                                                                            |
| `CORS_ALLOWED_ORIGINS`                    | `src/middleware/cors-origins.ts`             | Extra allowed CORS origins (comma-separated), in addition to loopback and `FRONTEND_URL`                                                                                                                                                                                                                                    |
| `FRONTEND_URL`                            | CLI + CORS                                   | URL opened by the CLI's `--open` flag (default: this server's UI when the packaged client is present); also added to the CORS origin allowlist                                                                                                                                                                              |
| `LOG_LEVEL`                               | `src/server/logger.ts`                       | pino level (default `info`)                                                                                                                                                                                                                                                                                                 |
| `NODE_ENV`                                | logger / vite                                | `development` enables pino-pretty and dev source maps; production build otherwise                                                                                                                                                                                                                                           |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | `src/server.ts`                              | Outbound RPC proxy via undici `EnvHttpProxyAgent`; lowercase variants honored; `NO_PROXY` defaults to `127.0.0.1,localhost,::1`                                                                                                                                                                                             |
| `ARTIFACT_DIRS`                           | `src/services/ArtifactVerifyService.ts`      | Comma-separated Foundry `out/` / Hardhat `artifacts/build-info` dirs scanned at startup and on rescan: compile + runtime-bytecode match against chain 31337 and configured chains, persisted as `verificationSource: 'artifact'`; unmatched items reported on the Ops page                                                  |
| `INDEXER_TX_APIS`                         | `src/config/indexedSources.ts`               | Opt-in per-chain external address-history sources as JSON `{ "<chainId>": "<txlist base URL>" }`; applies only while no DB row exists for the chain (see [Address-history index sources](docs/CONFIG.md#address-history-index-sources))                                                                                     |
| `RATE_LIMIT_DISABLED`                     | `src/middleware/rate-limit.ts`               | `1` disables the token-bucket rate limiters (e.g. for load tests)                                                                                                                                                                                                                                                           |
| `SQL_CONSOLE_STATEMENT_TIMEOUT_MS`        | `src/routes/sql.ts`                          | Per-statement timeout for the SQL console (`POST /api/sql/query`): a positive integer in milliseconds, default `30000`                                                                                                                                                                                                      |
| `SOURCIFY_SERVER_URL`                     | `src/services/ContractVerifyService.ts`      | Sourcify server base URL (default `https://sourcify.dev/server`)                                                                                                                                                                                                                                                            |
| `EXPLORER_API_URL`                        | `src/mcp/cli.ts`                             | Backend REST origin for the MCP CLI (`my-block-explorer-mcp`), default `http://127.0.0.1:8201` — see [docs/MCP.md](docs/MCP.md)                                                                                                                                                                                             |
| `VITE_BASE`                               | build time                                   | Base path for the Pages build (`pnpm build:pages` sets `/my-block-explorer/`)                                                                                                                                                                                                                                               |
| `API_PORT` / `API_PROXY_TARGET`           | dev tooling                                  | `scripts/dev.mjs` API port (default 8201) / Vite proxy target (default `http://127.0.0.1:<API_PORT>`)                                                                                                                                                                                                                       |

## Security

The trust model is **one local user**. Reads are open; writes sit in two tiers
keyed on the `x-admin-token` header compared with `ADMIN_TOKEN` (timing-safe):
core-workflow writes enforce it only once it is set, so a zero-config local
session works out of the box, while the SQL console, the ops uninstall pair and
the opt-in debug API fail closed without it. Three more guards run on every
request — a host allowlist (`ALLOWED_HOSTS`), a CORS allowlist
(`CORS_ALLOWED_ORIGINS`, `FRONTEND_URL`; loopback origins are always allowed)
and cross-site write rejection (`403 cross_site_write_rejected`).

With `ADMIN_TOKEN` unset the writes are open to anyone who can reach the API.
That is fine on a loopback bind and **must not** be exposed on a shared or
public network: set `ADMIN_TOKEN`, list the hostnames in `ALLOWED_HOSTS`,
restrict the CORS origins, or put the API behind an authenticated reverse proxy
(nginx basic auth, mTLS, an OAuth proxy). The complete model — which route sits
in which tier, URL redaction, startup checks and a hardening checklist — is
[docs/SECURITY.md](docs/SECURITY.md).

## Docs

Tests, lint and typecheck commands, the testing discipline and the commit and
release conventions: [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md). Everything
else — installation and run modes, configuration, API reference, MCP server,
architecture, deployment, i18n, troubleshooting and the ADRs — is indexed in
[docs/README.md](docs/README.md).

## License

MIT — see [LICENSE](LICENSE).
