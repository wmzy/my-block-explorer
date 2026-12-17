# Services Layer

One directory, two layers. The split is by naming convention and enforced by
the two `no-restricted-imports` zones in `eslint.config.mjs`:

- **PascalCase `*Service.ts`** (+ `RpcManager.ts`, `providerCeilings.ts`,
  `selfDestruct.ts`, `jobRuntime.ts`, `reorgReconciler.ts`, `contractSource/**`
  — ContractSourceService's helper modules) — backend/Node
  modules. They may import the DB graph and must not import React or the
  browser RPC graph.
- **camelCase `*.ts`** — browser data hooks consumed by views
  (`createQueryHook` / `polledQuery`, `@/util/http`, `@/util/realTimeData`).
  They must not import `@/database`, `@/server`, `@/routes`, `@/mcp` (lint).
- **Backend subdirectories** `contractSource/`, `eventIndexing/`,
  `addressScan/` — implementation modules of the matching `*Service.ts`
  public entry (which only re-exports them). The lint zones list these
  directories with the backend modules, never with the browser hooks.
  `eventIndexing/` = event-range engine (`types`, pure filter SQL builders,
  event queries/statistics/status, ingest, reorg reconciliation, range row
  store + writers, the slot-capped walk); `addressScan/` = deep-scan engine
  (`scanModel` pure bounds/DTO math, trace flattening, row store, read
  path, tracing, the walk loop + registry, job lifecycle).

## Backend services (selected)

| File | Role |
| --- | --- |
| `RpcManager.ts` | Backend RPC client cache; the ONE backend entry point (`getClient(chainId)`) over `config/chains.getEffectiveRpcUrl` + `config/rpcFallbacks` |
| `EventIndexingService.ts` (→ `eventIndexing/`) | Persisted range walks (up to 2 concurrent, FIFO slots); decoded events; reorg receipt re-verification; DB-backed provider ceilings. Public entry only re-exports the directory |
| `AddressScanService.ts` (→ `addressScan/`) | Persisted deep-scan walks (max 2), own chunk ladder + CAS (`onlyIfRunning`); any walk failure closes the row out as `'error'` with the message (never leaves `'running'`), and the job write/replace/delete groups (in `addressScan/scanJobs.ts`) are one transaction. Public entry only re-exports the directory |
| `AddressService.ts` | Heuristic address tx discovery (balance-change search) |
| `BlockService.ts` / `TransactionService.ts` | Read-through browse cache over the API; cache writes are best-effort (the RPC answer is the answer). `null` means the provider CONFIRMED the block is absent (`BlockNotFoundError`); a failed read rejects so the caller reports degraded, never "not found" |
| `ContractSourceService.ts` | Single verification resolution entry: DB → Sourcify → Blockscan → Routescan, immutable caching with bounded failure TTLs |
| `ContractVerifyService.ts` / `CompileVerifyService.ts` | Submission verification / local solc compile-and-match |
| `StorageLayoutService.ts` | Storage layout + slot reads |
| `WatchService.ts` | Server-side address watching (tick interval owned by `server.ts`); sweeps `getLogs` in sub-spans learned from the shared `'getLogs'` ceiling (halves on a range-cap rejection, never skips blocks) |
| `TokenTransferService.ts` / `ApprovalScanService.ts` | Request-scoped window scans (not background jobs); share `util/scanLadder` |
| `SearchService.ts` | Unified search (block/tx/address/local contract names) |
| `OpsService.ts` | `/ops` snapshot |
| `SignatureService.ts` | openchain signature cache with negative TTL |
| `jobRuntime.ts` | FIFO job slots, `yieldToEventLoop`, and the live-job registry (`registerJob` / `abortAllJobs`) |

## Browser hooks (selected)

`blocks.ts` (finality heads), `liveChain.ts` (SSE head with polling fallback),
`addresses.ts`, `addressRealTime.ts`, `contracts.ts`, `contractDirectory.ts`,
`eventsRanges.ts`, `tokenTransfers.ts`, `txpool.ts`, `gasHistory.ts`,
`prices.ts`, `labels.ts`, `watch.ts`, `polledQuery.ts`.

## Lifecycle

- Nothing in this directory starts a timer or opens DuckDB at import.
  `server.ts` starts the watch tick after startup reconciliation; the same
  file stops tickers, aborts registered jobs (`abortAllJobs`) and only then
  closes DuckDB. The self-destruct path does the same before deleting files.
- A persisted job's abort path must persist its own close-out checkpoint
  (paused / error / completed) and resolve `done` — that is the contract
  `abortAllJobs` awaits.
- Provider ceilings are ONE persisted store (`providerCeilings.ts`,
  `provider_limits_by_kind`): 'getLogs' is shared by event indexing, the
  watch sweeps and both window scans (they seed the shared
  `walkNewestFirstChunks` ladder; the watch halves its own sub-spans but
  records into the same ceiling); 'balanceScan' is the address deep scan's
  stride. Do not add a third ceiling store or an in-memory-only copy.
- All-or-nothing multi-statement DB write groups (a job row plus its
  findings/internal-tx rows, the chain-cache indexed deletes) run in ONE
  `db.transaction`, and the callback contains DB statements only — never an
  RPC call (DuckDB is single-writer; a network round-trip inside the
  transaction pins the write connection). Drizzle has no nested
  transactions here: helpers take the transaction handle as an executor
  parameter instead of calling `db` directly.

## Notes

- Services are chain-agnostic: every call takes `chainId`.
- Two RPC client layers exist by design (ADR-0001): browser
  `util/realTimeData.createRpcClient` and backend `RpcManager` — the
  endpoint-selection POLICY is shared, the orchestration is not. The MCP has
  its own gateway for the same reason (separate process).
