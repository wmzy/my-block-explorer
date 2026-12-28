# my-block-explorer — repository guide

Multi-chain EVM explorer for developers. **Product line: a lightweight LOCAL
tool** — one user, their machine, their DuckDB files. Not a multi-tenant
service; no accounts, no API keys baked in, no hosted indexer. Two planes do
different jobs:

- **Browser ↔ chain RPC (viem):** blocks, transactions, balances/nonces,
  contract reads/simulates, traces/internal txns, mempool, gas history, fiat
  prices, ENS, storage values, charts. Never routed through the API.
- **Backend (Hono + DuckDB):** persistent data — contract sources/ABIs, storage
  layouts, indexed events + ranges, labels, watch subscriptions, custom chains,
  RPC configs, signature cache, deep-scan findings, ops.

Stack: React 19 + Vite 8 + Linaria + haze-ui + @native-router + react-toolroom +
fetch-fun; Hono 4 on Node 26; DuckDB via `@duckdb/node-api` behind a custom
postgres-compatible adapter for Drizzle. MCP server (`my-block-explorer-mcp`) is
a SEPARATE process: REST for persistent data, its own viem clients for chain
reads, never DuckDB.

## Run and verify

Package manager: **pnpm** (npm breaks on this repo's node_modules layout).

```bash
pnpm install
pnpm dev            # API on :8201 + Vite on :3000 proxying /api (real server, one stack)
pnpm dev:server     # standalone API on :8201 (API-only unless SERVE_STATIC_DIR)
pnpm build          # dist/client + dist/server
pnpm start          # node dist/server/cli.js — ONE origin: SPA + API on :8201
pnpm typecheck && pnpm lint && pnpm format:check   # format:check = Prettier over Markdown
./node_modules/.bin/vitest run --changed    # never the full suite by default
# exception: changes to tests/, dependencies or the lockfile also get ONE full
# run with --maxWorkers=4 before pushing — --changed only follows imports and
# cannot see what those break (an emptied describe, a renamed include glob)
pnpm test:browser                           # real-Chromium smoke (needs `pnpm build`)
```

`npx my-block-explorer` (the published package) ships `dist/client` and serves
it from the API process; the CLI opens `http://localhost:8201/`.
`SERVE_STATIC_DIR` / `FRONTEND_URL` override. A hosted/static frontend is the
secondary mode: it discovers a backend by scanning `localhost:8201-8205` or a
manually entered URL, and that backend must allow the page's origin
(`CORS_ALLOWED_ORIGINS`).

**Smoke recipe:** serve a throwaway DB, never the dev one:

```bash
DATABASE_URL=duckdb:///tmp/be-smoke/db.db ADMIN_TOKEN= \
  ./node_modules/.bin/tsx src/cli.ts --no-open --port 8297
```

Repo rules for tests: `tests/setup.ts` defaults `DATABASE_URL` to a per-worker
temp file — any test importing the DB graph without a mock is isolated. Never
run two DuckDB openers on one file; when restarting a server, wait for the
previous process to exit.

## Architecture facts that shape every change

- **Chain lives in the URL** (`/chain/:chainId/...`), no global chain state.
  Chainless pages (search, sql, ops, signatures, tools, help) use the remembered
  chain only for links.
- **One origin by default.** The server injects
  `<meta name="explorer-api" content="same-origin">` into the document
  (`util/sameOriginMarker.ts`); the frontend then talks to its own origin and
  never scans ports. Dev has the same shape: `scripts/dev.mjs` starts the real
  server on :8201, Vite proxies `/api` to it (`vite.config.ts` `server.proxy`)
  and injects the same marker — one HTTP stack, so SSE, shutdown and job
  lifecycle cannot diverge between dev and production. A static-hosted page (no
  marker) is the only discovery/manual-URL path.
- **Route table is the type contract** (`src/views/index.tsx`, flat
  `createRoutes`, `AppPaths`, `TypedLink`). Cross-cutting wiring (route table,
  api-app mounts, shared barrels, docs) is integration-owned.
- **Backend jobs** (in-process, no queue service): event ranges (max 2
  concurrent walks, FIFO slot wait), address deep scans (max 2), watch ticks
  (4s), reorg reconciliation, provider-ceiling learning. Persisted cursors + CAS
  updates + restart reconciliation (`util/interruptedRow`). Long CPU stretches
  yield to the event loop.
- **Storage:** ONE DuckDB file (`DATABASE_URL`, default
  `duckdb://data/blockchain.db`). Tables: user_rpc_configs, custom_chains,
  blocks + transactions (read-through browse cache, count-bounded per chain by
  `services/browseCache.ts` — never a block mirror), indexed_addresses,
  contract_sources, contract_creation_info, indexing_ranges, contract_events,
  storage_layouts, signature_cache, address_labels, watch_subscriptions,
  address_scan_jobs/findings/internal_txs, address_index_sources,
  metadata_packs, token_logo_index, phishing_addresses, provider_limits_by_kind
  (one ceiling per chain + walk kind). No per-chain DB files; `data/chains/` is
  legacy.
- **Verification sources:** DB → Sourcify → Blockscan; manual marks and local
  compile marks persist through the same service.
- **MCP is deliberately a separate process** (no DuckDB handle).

## Where to look

| Task                   | Location                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes/views           | `src/views/index.tsx` (table), `src/views/**`                                                                                                      |
| API mounts             | `src/api-app.ts`; route modules in `src/routes/`                                                                                                   |
| Frontend data hooks    | `src/services/{blocks,addresses,contracts,eventsRanges,…}.ts`; query layer `src/util/useQuery.ts`                                                  |
| Backend services       | `src/services/*Service.ts`, `RpcManager.ts`                                                                                                        |
| Schema / adapter       | `src/database/schema.ts`, `src/database/db-types.ts`, `duckdb-postgres-adapter.ts`                                                                 |
| Chain registry         | `src/config/chains.ts` (lazy viem barrel), `customChains.ts`, `rpcFallbacks.ts`                                                                    |
| Client/server boundary | `eslint.config.mjs` (`no-restricted-imports` zones), `src/util/sameOriginMarker.ts`                                                                |
| Admin/CORS/CSRF        | `src/middleware/{admin-token,cors-origins,cross-site-writes}.ts`; host guard `host-check.ts`. The model with exact route lists: `docs/SECURITY.md` |
| Docs pinned to code    | `tests/unit/docsTruth.test.ts` (routes, admin tiers, rate-limit buckets, MCP tools, env table, internal links)                                     |
| MCP                    | `src/mcp/` (`rest.ts`, `rpc.ts`, `tools.ts`)                                                                                                       |
| CLI / static hosting   | `src/cli.ts`, `src/staticAssets.ts`, `src/server.ts`, `src/middleware/og-meta.ts`                                                                  |

Per-directory agent notes: `src/util/AGENTS.md`, `src/services/AGENTS.md`,
`src/database/AGENTS.md`, `src/components/events/AGENTS.md`.

## Conventions

- TypeScript `type` (not `interface`); no `any` in `src`; no `@ts-ignore`; `@/`
  alias in app code. Modules imported by `vite.config.ts` itself
  (`middleware/cors-origins`, `util/sameOriginMarker`) must stay
  relative-importable and dependency-free: esbuild bundles that config without
  `@/` resolution. The API is never bundled into the config.
- React function components only; Linaria `css` + `cx`; theme through
  `--haze-*`; NEVER alias a named `haze-ui` import (`{ Button as B }` breaks the
  CSS plugin). Mount ALL four haze-ui scope classes (`lightTheme`, `spacing`,
  `typography`, `motion`) or transitions lose their duration tokens silently.
- Server state via `src/util/useQuery.ts` (react-toolroom): hooks return
  `{data, loading, error}`; caches retain errors — give surfaced sections a
  Retry. Polling via `services/polledQuery.ts`. No TanStack.
- HTTP via `src/util/http.ts`; frontend service paths MUST start with `/api/`
  (the base is origin-only).
- Honesty model (ADR-0002): vocabulary
  `live | cached-immutable | discovered | sampled | partial | unavailable`
  (coverage _levels_ — a different vocabulary from the address-history API's
  `coverage: complete | partial | none`, see `docs/I18N.md` → Terminology); one
  page-level `CoverageBadge`; partial data is never worded as complete; empty is
  not proof of absence where coverage is unknown; gaps stay gaps; ETAs only as
  "~" with a sampled slope. Every route's level is declared in
  `src/views/dataCoverage.ts` (structural test pairs it with the route table;
  non-live pages must render the badge). Caveat copy is pinned by tests —
  changing it is a deliberate act.
- `src/util` = the ONE shared browser-safe helper directory (the former
  `src/utils` was folded in; there is no second helpers directory): app-level
  frontend infrastructure (HTTP layer, query hooks, storage guards,
  PWA/backup/notes helpers) plus leaf helpers (formatting, parsing, retry, RPC
  plumbing). Nothing here may import server modules, by alias or relative path
  (lint-enforced). Backend-only serialization lives in
  `src/server/serialization.ts`; the React result renderer lives in
  `src/components/ui/addressTypeDetection.tsx`.
- Thin client has no StrictMode (native-router loader abort semantics).

## Invariants that have bitten us

1. **DuckDB date/time:** `datetime()` columns are JS `Date` (TIMESTAMP_MS);
   `timestamp()` columns are JS SECONDS numbers (TIMESTAMP_S). The adapter
   normalizes driver value objects to UTC Dates and pins each connection's TZ to
   UTC; naive datetime strings (no offset/Z) are UTC
   (`util/dbTime.toIsoTimestamp`). Never `new Date(naiveString)`. Contract test:
   `tests/integration/adapterTypeContract.test.ts`.
2. **Migrations:** recorded + hash-matching migration = skip unconditionally;
   never re-verify by "table still exists" (later DROPs make that a permanent
   false positive). Recording happens only after every statement succeeds.
   Two-boot regression: `tests/integration/migrationReapply.test.ts`.
3. **0 is a value.** Test presence with `!= null` / `=== undefined`, never
   truthiness: block number 0, nonce 0, gasUsed 0, checkpoint 0n.
4. **Write-path types:** a `buildXxxValues` must be annotated
   `typeof table.$inferInsert`, or seconds/Date misuse compiles.
5. **Hono mount order:** literal paths before sibling `:param` patterns
   (`/blocks/stream` before `/blocks/:blockNumber`). Sub-app middleware must
   scope its own prefix (`app.use('/sql/*', …)`), never `'*'` — Hono hoists it
   onto the parent and swallows siblings. Composition test:
   `tests/unit/mountGateIsolation.test.ts`.
6. **Runtime boundaries:** browser code must not import `@/database`,
   `@/server`, `@/routes`, `@/mcp`; backend code must not import the browser RPC
   graph (`util/realTimeData`, `callTraceRpc`, `stateDiffRpc`, `opcodeTraceRpc`,
   `contractInteraction`, `rpcConfigService`), `@/util/http`, `@/util/apiBase`,
   hooks/views/components or React. Enforced in `eslint.config.mjs`; do not
   weaken it with disables.
7. **Admin tiers:** strict/fail-closed `requireAdminToken` for raw power (SQL
   console, ops uninstall, debug SQL); opt-in `requireAdminTokenIfConfigured`
   for core-workflow writes (zero-config local must work). CORS is an allowlist.
   Cross-site simple-request writes are rejected by `rejectCrossSiteWrites` —
   keep it mounted before every route (GET stays open, non-browser clients omit
   Origin). A non-loopback `Host` is rejected by `hostGuard` unless listed in
   `ALLOWED_HOSTS`. The route-by-route model is `docs/SECURITY.md`, pinned by
   `tests/unit/docsTruth.test.ts`.
8. **RPC routing:** an explicit endpoint (user config or registered custom
   chain) is never mixed with failover; user config beats a custom-chain URL on
   BOTH the browser and the backend; otherwise the chain's default plus keyless
   fallbacks (`config/rpcFallbacks.ts`). Address discovery is single-flight (tx
   list + balance history share one walk).
9. **Query/read failures are not data.** No `.catch(() => [])` inside a
   paginated walk; no 200-with-zeros for a failed read; a failed loader gets a
   retry affordance, not a blank page.
10. **Verification discipline:** run `tsc --noEmit` (vitest is transform-only),
    `eslint` (peer-resolved plugins can silently stop firing after lockfile
    bumps), `vitest --changed`, and a real-browser smoke on the actual change. A
    change to `tests/`, `package.json` or `pnpm-lock.yaml` additionally gets one
    full `vitest run --maxWorkers=4`. Docs and scout reports go stale; verify
    claims in code before acting on them. Line numbers drift — grep by content.
11. **haze-ui controlled props are Control-or-INITIAL.** `Input value`,
    `Dialog open` and every other `useControl`-backed prop treat a plain value
    as an initial value only — a later state change never reaches the component.
    Pass the Control from `useControl` (`react-use-control`). `tests/setup.ts`
    mocks model exactly this; a mock that spreads the prop truthfully hid two
    production bugs (Dialog `open`, Input `value`).

## History

Durable decisions: `docs/adr/`. Maintained documentation index:
`docs/README.md`.
