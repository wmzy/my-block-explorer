# Utilities

`src/util` is the ONE shared browser-safe helper directory (the former src/utils
was folded in; there is no second helpers directory): app-level frontend
infrastructure (HTTP layer, query hooks, storage guards, PWA/backup/notes
helpers) plus leaf helpers (formatting, parsing, retry, RPC plumbing). Nothing
here may import server modules, by alias or relative path (lint-enforced).

## STRUCTURE

Every `.ts` file in the directory, grouped by role. Deep imports only — see
IMPORTS. `__tests__/` holds the co-located contract tests (`castCommand`,
`viemScript`, `addressTypeDetection`, plus `scriptFixtures.ts`) and is the one
part of `src/util` the leaf lint zone ignores.

### App infrastructure

| File                  | Role                                                                                                                                                                                                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `http.ts`             | fetch-fun API client: `api` (JSON, 10s timeout), `longRunningApi` (35s), `packDownloadApi` (600s); `get`/`post`/`put`/`del`/`getText`/`postText` bind `getApiBase()` and `x-admin-token` per request; `parseHttpErrorBody` + HTTPError → `ApiError`; `withSignal`, `isBackendUnreachable`        |
| `apiBase.ts`          | API base resolution: `getSameOriginApiBase` reads the `<meta name="explorer-api" content="same-origin">` marker, else a manually stored base (`getStoredManualBase`/`storeManualBase`); `getApiBase`/`setApiBase` + `onApiBaseChange` listeners                                                  |
| `apiError.ts`         | `ApiError` class (message, status, code, details) thrown by `http.ts`                                                                                                                                                                                                                            |
| `api-error.ts`        | API error factory for Hono route handlers: `createApiError`, `respondError`, `readJsonBody`/`readOptionalJsonBody`, `invalidLimitResponse`/`invalidOffsetResponse`                                                                                                                               |
| `adminAuth.ts`        | Admin token in guarded storage: `getAdminToken`/`setAdminToken`/`clearAdminToken`/`hasAdminToken` (sent as `x-admin-token` by `http.ts`)                                                                                                                                                         |
| `adminGate.ts`        | Classifies API failures for admin-gated mutations: `adminGateFromError` (403 → `unconfigured` or `unauthorized`), `rateLimitWaitSeconds` (429), `ADMIN_TOKEN_REQUIRED_MESSAGE`, `describeApiError`                                                                                               |
| `useQuery.ts`         | Query layer over react-toolroom: `createQueryCache`/`getCache`/`bindQueryFn`, `createQueryHook` (hooks return `{ data, loading, error }`; focus/reconnect revalidation, `keepPrevious`, `initData`), `clearAllCaches`/`resetAllCaches` over the `allCaches` registry, `ownResult`                |
| `dataLoader.ts`       | `createDataLoader({ fetch, cache, keyOf, staleTime })` → `[loader, useData, queryFn]` for @native-router route loaders (built on `useQuery` + `loaderCache`)                                                                                                                                     |
| `loaderCache.ts`      | Route-loader cache adapter: `withCache` (per-router stale/refresh bookkeeping), `resetRefreshSeen`, `LoaderCtx`, `DEFAULT_STALE_TIME`                                                                                                                                                            |
| `storageAccess.ts`    | The ONLY guarded localStorage/sessionStorage access: `readStorageItem`/`readSessionItem` → `null` on throw, `writeStorageItem`/`removeStorageItem`/`removeSessionItem` best-effort. Raw `localStorage` is lint-banned everywhere else (`services/backupRestore.ts` is the one other exempt file) |
| `storageKeys.ts`      | Every `be:*` key/prefix constant (theme, locale, searchHistory, valueUnit, ipfsGateway, lastChainId, sqlConsole, onboardingDismissed, `lastHead:`, `chainResetDismissed:`, `viewedTokens:`, `devSnapshots:`, `devImpersonated:`, `privateNote:`); a new key belongs here                         |
| `privateNotes.ts`     | Per-address private notes in localStorage (`be:privateNote:` keys, 280-char cap): key build/parse, `readPrivateNote`, `clearPrivateNote`                                                                                                                                                         |
| `localBackup.ts`      | Browser backup file format (`BACKUP_VERSION` 4): `BackupParts` (labels, custom chains, RPC configs, custom ABIs, private notes), `serializeBackup`/`parseBackup` + row parsers; consumed by the RpcConfig UI and `services/backupRestore.ts`                                                     |
| `pwa.ts`              | `registerPwa`: production-only service-worker registration with a reload-on-update toast                                                                                                                                                                                                         |
| `sameOriginMarker.ts` | `injectSameOriginMarker(html)` injects the `<meta name="explorer-api" content="same-origin">` tag; imported by `vite.config.ts` and `middleware/og-meta.ts`, so it must stay dependency-free and relative-importable                                                                             |

### Browser RPC plumbing (the graph that reaches `realTimeData`)

| File                     | Role                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `realTimeData.ts`        | Frontend RPC client factory (per-chain cache)                                                                                                                                                                                              |
| `blockRpcData.ts`        | Block/transaction RPC reads                                                                                                                                                                                                                |
| `rpcConfigService.ts`    | RPC config management (parseHexQuantity consumer): `getRpcConfigs`/`saveRpcConfig`/`deleteRpcConfig`/`testRpcConnection`                                                                                                                   |
| `contractInteraction.ts` | Contract call utilities (browser-side viem)                                                                                                                                                                                                |
| `callTraceRpc.ts`        | Trace family's browser RPC read: rpcRequest (narrow untyped cast) + fetchCallTraceTree                                                                                                                                                     |
| `stateDiffRpc.ts`        | State diff's browser RPC read: fetchStateDiff (prestateTracer diffMode → trace_replayTransaction, one 10s budget; StateDiffUnsupportedError)                                                                                               |
| `opcodeTraceRpc.ts`      | Opcode trace's browser RPC reads: fetchOpcodeTrace (stripped default tracer + callTracer, 15s), fetchOpcodeStackTrace (stack enabled, 20s, 8-entry cache), fetchFrameCode (prior block → same block → latest); OpcodeTraceUnsupportedError |
| `readAllGetters.ts`      | readAllZeroArgGetters: one Multicall3 aggregate3 eth_call for all zero-arg getters + per-item revert decoding + individual fallback (concurrency 4)                                                                                        |
| `guessedCalls.ts`        | encodeGuessedCalldata + readRawContract + simulateRawContract for selector-carrying guessed ABI                                                                                                                                            |

### Trace, opcode and transaction decoding

| File                     | Role                                                                                                                                                                                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `traceFormat.ts`         | `clientRequest` (untyped JSON-RPC on a viem client), `CallTraceNode` + `normalizeCallTrace`/`countNodes`/`maxDepth`/`countFailedCalls`, `errorChainText`, `isTraceUnsupportedError` (pure; shared by the three RPC readers, `traceDecode`, `internalTxScan`, `opcodeTrace` and MCP) |
| `traceDecode.ts`         | decodeTrace (pure sync): frame-level ABI decode (args, outputs, revert, direct-child bytes pairing) + collectTraceAbiTargets/abiHasFunctionSelector (shared by the tx card and MCP)                                                                                                 |
| `stateDiffFormat.ts`     | normalizePrestateDiff / normalizeReplayStateDiff → StateDiff (pure; shared by the tx card and MCP)                                                                                                                                                                                  |
| `balanceChanges.ts`      | buildBalanceChanges → BalanceChangeGroup[] (pure: net native + token deltas per touched address; tx card)                                                                                                                                                                           |
| `tokenTransferDecode.ts` | `decodeTokenTransfersFromLogs` → `DecodedTokenTransfer[]` (ERC-20/721/1155 by topic0), `transferStandardFromTopics`, `TOKEN_TRANSFER_TOPIC0S` (pure)                                                                                                                                |
| `internalTxScan.ts`      | Internal-tx list math over a callTracer tree: depth clamp (`clampInternalTxDepth`, 10–200, default 25), `selectTraceScope`, `isInternalTxRow`, `flattenTraceTree`/`flattenInternalTxTree`, `InternalTxAggregate` + failed-tx outcome types                                          |
| `txDecode.ts`            | `decodeFunctionCall`, revert decoding (`describeRevertData`: Error(string) + Panic codes, `formatRevertDescription`, `extractRevertData`), `selectorOf`, `formatArgValue`/`formatCallArgs` (pure)                                                                                   |
| `evmOpcodes.ts`          | EVM opcode table (149 entries, Cancun) + inferrers: opcodeInfo/opcodeCategory/isCallFamilyOpcode/isRevertOpcode/immediateBytesOf (pure)                                                                                                                                             |
| `evmDisassemble.ts`      | disassembleBytecode (pure): EVM bytecode hex → instructions (pc, op, PUSH immediate, truncated)                                                                                                                                                                                     |
| `sourceMap.ts`           | Solidity source-map parse (s:l:f:j:m, inheritance), source-id normalization, UTF-8 byte offset → line/column/snippet, instruction-ordinal → pc map                                                                                                                                  |
| `opcodeTrace.ts`         | analyzeOpcodeTrace + extractFrameStackTrace (pure sync): struct-logger steps → own-gas aggregates, hot pcs, call-trace frame alignment, failed-frame REVERT/INVALID pcs, per-frame stack segments (20k cap); 200k-step partial cap (tx card, MCP)                                   |
| `userOpDecode.ts`        | ERC-4337 decoding: `decodeHandleOps`, `decodeUserOperationEvents` (EntryPoint v0.6/v0.7/v0.8 topic0s), `matchUserOpResults`                                                                                                                                                         |
| `safeDecode.ts`          | `decodeSafeExecTransaction`: Safe `execTransaction` calldata → operation/target/value/data                                                                                                                                                                                          |
| `rawTxDecode.ts`         | `decodeRawTransaction`: raw signed tx → `DecodedRawTransaction` or a typed failure result                                                                                                                                                                                           |
| `mempoolAnalysis.ts`     | `analyzeMempool` → fee quartiles, tip percentiles, same-sender nonce conflict groups, render units (pure; Pending txs page)                                                                                                                                                         |
| `transactionType.ts`     | `normalizeTransactionType`: legacy/`eip1559`/… strings → numeric tx type                                                                                                                                                                                                            |

### Contract interaction support

| File                  | Role                                                                                                                                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inferredAbi.ts`      | inferAbiFromBytecode (lazy evmole WASM) + buildInferredAbi: guessed EnhancedContractFunction entries merged with signature outcomes                                                                                                       |
| `proxyDetection.ts`   | Proxy slots/selectors + bytecode decoders (EIP-1167, CWIA, EIP-7702, Safe, getters) + detectProxyOnChain signal collector shared by the browser resolver and backend, resolveProxySignals conflict decision, detectedProxyImplementations |
| `multicall.ts`        | MULTICALL3_ADDRESS + readMulticallValue/Bigint/Result outcome narrowers (pure)                                                                                                                                                            |
| `contractAbi.ts`      | `EnhancedContractFunction` (+ `FunctionSource` `'proxy'`/`'impl'`), `parseAbiFunctions`, `parseContractFunctionsUnified`, `functionSignature`, `isReadFunction`                                                                           |
| `functionSelector.ts` | `getFunctionSelector`/`normalizeFunctionSelector` → lowercased 4-byte selector or null                                                                                                                                                    |
| `paramParsing.ts`     | Interact-form composite-arg parsing + overload omission rules + failure classification (moved from views/Contract 2026-11-11; consumed by castCommand/viemScript — utils never imports from views/)                                       |
| `castCommand.ts`      | `cast` command builder for one function call: `CastableFunction`, `buildCastCommand`, `toAbiFunction`, `resolveGuessedSelector`, `encodeSelectorCalldata` (consumed by `viemScript` and `guessedCalls`)                                   |
| `viemScript.ts`       | `buildViemScript` + `ViemChainInfo`: generated viem snippet for a function call (FunctionCallForm)                                                                                                                                        |
| `viemChainExports.ts` | `VIEM_CHAIN_EXPORTS`: chainId → viem `chains` export name, for the script builders                                                                                                                                                        |
| `contractResult.ts`   | Wire-safe shaping of a contract call's outcome (`formatContractResult`, `formatContractCallError`) shared by the browser RPC path (`contractInteraction`) and the backend service                                                         |
| `wallet.ts`           | Injected EIP-1193 provider helpers: `useInjectedProvider`, `walletChainId`, `requestAccounts`, `ensureWalletChain`, `sendWalletTransaction`, `isUserRejected`, `providerErrorMessage`                                                     |
| `stateOverride.ts`    | `parseStateOverride` → validated `StateOverride` entries for state-override calls                                                                                                                                                         |
| `storageSlots.ts`     | Storage slot math: `parseSlotNumber`/`normalizeSlot`/`slotAdd`, mapping key encoding → `mappingValueSlot`, `dynamicArrayDataSlot`/`arrayElementPlacement`, packed `decodeBytesWord`, key-type family validation                           |
| `storageSlotCode.ts`  | Slot expression builders (`exprAdd`/`exprPad`/`exprKeccakConcat`) + `buildViemReadSnippet`/`buildCastStorageCommand`                                                                                                                      |
| `abiRiskScan.ts`      | `scanAbiRisks(abi)` → token risk flags (`mint`, `pausable`, `blacklist`, `upgradeable`, `ownership`, `fee-controls`) with localized labels, or null                                                                                       |

### Scan machinery, retry and caches

| File                  | Role                                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scanLadder.ts`       | getLogs chunk-ladder constants + provider-ceiling anti-oscillation memory (transfers+approvals)                                                                                                                                |
| `scanParams.ts`       | refreshSchema (?refresh=1) + readStrictInt + windowParam (transfers/approvals shared query params)                                                                                                                             |
| `negativeCache.ts`    | negativeEntryFresh (null fetchedAt = expired), ageHours, NOT_FOUND_CACHE_TTL_HOURS                                                                                                                                             |
| `ttlLruCache.ts`      | createTtlLruCache (TTL + LRU, injectable clock)                                                                                                                                                                                |
| `withTimeout.ts`      | TimeoutError + withTimeout / withTimeoutOrNull / withTimeoutFallback                                                                                                                                                           |
| `fetchWithTimeout.ts` | AbortController-bounded fetch probe                                                                                                                                                                                            |
| `fetchJson.ts`        | fetchWithTimeout + !ok-throw + .json() (one leaf for JSON GETs)                                                                                                                                                                |
| `errorHandler.ts`     | withRetry + unified retryability predicate; errorMessage/flattenErrorMessage, `isMethodUnsupported*`, `isReceiptNotFound`, `RpcError`, `createRetryableRpcCall`/`createRetryableDbCall`, `normalizeError`, `logError`, `sleep` |
| `rpcErrorHandler.ts`  | analyzeRpcError (shares the retryability predicate) + shouldRetryRpcError                                                                                                                                                      |
| `rpcReadRetry.ts`     | withOneRetry (browser idempotent reads)                                                                                                                                                                                        |
| `providerErrors.ts`   | isShrinkableProviderError etc. (`isRetryableChunkError`)                                                                                                                                                                       |
| `interruptedRow.ts`   | shared startup-reconciliation const + restart message                                                                                                                                                                          |
| `boundedPool.ts`      | `runBoundedPool(items, concurrency, worker, { shouldStop, onSettled })`: order-preserving bounded concurrency (shared by backend walks)                                                                                        |
| `chunk.ts`            | `chunk(items, size)` (throws on a non-positive size)                                                                                                                                                                           |

### Pure format, parse and validate

| File                      | Role                                                                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format.ts`               | Formatting: formatValue/formatGasPrice/formatNumber, truncateMiddle, formatNativeDisplay, formatBigInt, formatAddress/formatHash (middle truncation), formatFileSize — its only dependencies are viem formatters and `@/i18n/locale` |
| `units.ts`                | Value-unit preference `'native'`/`'gwei'`/`'wei'` persisted under `VALUE_UNIT_STORAGE_KEY`: `getValueUnit`/`setValueUnit`/`subscribeValueUnit`, `formatValueByUnit`, `GWEI`                                                          |
| `address.ts`              | HEX_ADDRESS_RE, isAddressShape, addressVerdict (two-tier shape→EIP-55), checksumAddress                                                                                                                                              |
| `addressValidity.ts`      | checkAddressValidity — page-level two-tier guard (frontend twin of server getValidatedAddress; moved from views/Address 2026-11-11 so util/ never imports from views/)                                                               |
| `strictInteger.ts`        | parseStrictInteger + parseHexQuantity + parseDecimalBigInt + parseQuantity (import-free leaf)                                                                                                                                        |
| `validation.ts`           | parsePaginationParams, parseChainAndAddressParams + isValidTransactionHash, isValidBlockNumber, listPaginationSchema, detectSearchType, sanitizeInput, parseHttpUrl (re-exports parseStrictInteger)                                  |
| `chainParam.ts`           | Route-param parsing: `parseChainIdParam`, `parseBlockNumberParam`, `resolveMainnetDefaultChainId` (chainless pages)                                                                                                                  |
| `blockTagUtils.ts`        | Block tags ↔ stored sentinel values (`inputToStoredValue`) and `resolveToBlock` (tag → block number through a client); used by `eventIndexing`                                                                                       |
| `dbTime.ts`               | secondsToDate + toIsoTimestamp (naive-UTC-safe DuckDB datetime parsing — the ONE home)                                                                                                                                               |
| `time.ts`                 | `MS_PER_DAY` constant                                                                                                                                                                                                                |
| `csvParse.ts`             | parseCsv: dependency-free RFC 4180 CSV parser (quotes, doubled quotes, embedded newlines, CRLF/LF/CR, BOM, blank lines; CsvParseError with line) — metadata pack parsers + labels CSV import                                         |
| `csv.ts`                  | CSV response helpers for routes: `escapeCsvField`, `csvTimestamp`, `csvAttachmentHeaders`                                                                                                                                            |
| `jsonReplacer.ts`         | import-free bigint JSON replacer (mcp + server/serialization)                                                                                                                                                                        |
| `isRecord.ts`             | `isRecord` type guard                                                                                                                                                                                                                |
| `sorting-optimization.ts` | Lean stable multi-key sort (SortConfig + multiKeySort + honest per-sort metrics)                                                                                                                                                     |
| `setMembership.ts`        | `toggledInSet`: immutable Set toggle for expandable rows                                                                                                                                                                             |
| `labelContract.ts`        | `LABEL_MAX_LENGTH` (64) / `NOTE_MAX_LENGTH` (500) shared by routes and pack parsers                                                                                                                                                  |
| `redactUrlText.ts`        | `redactUrlsInText`: URLs in free text → `scheme//host/…` (MCP/REST redaction)                                                                                                                                                        |
| `gasShare.ts`             | `gasUsageShare` / `gasUsedPercentLabel`: gasUsed ÷ gasLimit share for block lists                                                                                                                                                    |
| `slotEpoch.ts`            | `deriveSlotEpoch`/`deriveSlotEpochFromIso`: block timestamp → slot/epoch for chains with a schedule (mainnet)                                                                                                                        |
| `metaDescribe.ts`         | `deriveDocumentTitle`/`deriveMetaDescription`/`isDerivableMetaPath` per route path (og-meta middleware + router)                                                                                                                     |
| `events.ts`               | `getContractCreationBlock(client, address)`: doubling-window `getLogs` probe for a contract's earliest log (creation-block estimate); routes/MCP consumers                                                                           |

### Browser helpers and hooks

| File                        | Role                                                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `clipboard.ts`              | `copyText` (Clipboard API with a legacy fallback) + `toastCopy` (haze-ui toast feedback)                                                                                             |
| `useCopyFeedback.ts`        | `useCopyFeedback` → `{ state, copy, reset, stateFor }` with `'idle'`/`'ok'`/`'fail'` states (2s reset) + `useCopyLabel`                                                              |
| `useClickOutside.ts`        | `useClickOutside` with an `enabled` option (closes popovers/selectors on an outside click)                                                                                           |
| `useDebouncedQueryParam.ts` | `useDebouncedQueryParam` + `useDebouncedValue` (react-use-control)                                                                                                                   |
| `useGenerationGuard.ts`     | `useGenerationGuard` → `{ claim, isCurrent, invalidate }` for poll/request races                                                                                                     |
| `useLazyExpand.ts`          | `useLazyExpand` → expandable-row state (`expanded`, `toggle`, keyboard handler, claim tokens)                                                                                        |
| `useReconnectRefetch.ts`    | `useReconnectRefetch(onReconnected)` → `{ handleRetryConnection, retryingConnection }` over ServiceDiscovery `reconnect()`                                                           |
| `webhooks.ts`               | Watch-webhook payloads: `buildWebhookPayload`, Discord message builders, `sendWebhookWithRetry` + `fetchWebhookSender` (5s timeout); shared by `WatchService` and the Watchlist page |

## WHERE TO LOOK

| Task                        | File                   | Key Export                                                                |
| --------------------------- | ---------------------- | ------------------------------------------------------------------------- |
| Create RPC client           | realTimeData.ts        | `createRpcClient()`                                                       |
| Get address balance/nonce   | realTimeData.ts        | `getRealTimeAddressData()`                                                |
| Fetch blocks                | blockRpcData.ts        | `getLatestBlocks()`, `getBlockByNumber()`                                 |
| Validate address (2-tier)   | address.ts             | `addressVerdict()`, `isAddressShape()`                                    |
| Multicall3 batch reads      | multicall.ts           | `readMulticallBigint()`, `MULTICALL3_ADDRESS`                             |
| Read all zero-arg getters   | readAllGetters.ts      | `readAllZeroArgGetters()`                                                 |
| Unverified ABI inference    | inferredAbi.ts         | `inferAbiFromBytecode()` / `buildInferredAbi()`                           |
| Raw calls for guessed ABI   | guessedCalls.ts        | `encodeGuessedCalldata()` / `readRawContract()` / `simulateRawContract()` |
| Truncate address/hash       | format.ts              | `truncateMiddle()`, `formatAddress()`                                     |
| Native amount display       | format.ts              | `formatNativeDisplay()`                                                   |
| Timeout a promise           | withTimeout.ts         | `withTimeout()` / `withTimeoutOrNull()`                                   |
| TTL cache                   | ttlLruCache.ts         | `createTtlLruCache()`                                                     |
| Retry logic                 | errorHandler.ts        | `withRetry()`                                                             |
| Analyze RPC errors          | rpcErrorHandler.ts     | `analyzeRpcError()`                                                       |
| Opcode trace (browser RPC)  | opcodeTraceRpc.ts      | `fetchOpcodeTrace()` / `fetchOpcodeStackTrace()` / `fetchFrameCode()`     |
| Opcode trace analysis       | opcodeTrace.ts         | `analyzeOpcodeTrace()` / `extractFrameStackTrace()`                       |
| Opcode table / inferrers    | evmOpcodes.ts          | `opcodeInfo()` / `isCallFamilyOpcode()`                                   |
| Bytecode disassembly        | evmDisassemble.ts      | `disassembleBytecode()`                                                   |
| Solidity source map mapping | sourceMap.ts           | `mapInstructionsToSources()` / `parseSourceMap()`                         |
| Call the backend            | http.ts                | `get()` / `post()` / `api`                                                |
| Resolve the API base        | apiBase.ts             | `getApiBase()` / `setApiBase()`                                           |
| Build a data hook           | useQuery.ts            | `createQueryHook()` / `createQueryCache()`                                |
| Route-loader data           | dataLoader.ts          | `createDataLoader()`                                                      |
| Guarded storage access      | storageAccess.ts       | `readStorageItem()` / `writeStorageItem()`                                |
| Decode token transfers      | tokenTransferDecode.ts | `decodeTokenTransfersFromLogs()`                                          |
| Decode calldata / reverts   | txDecode.ts            | `decodeFunctionCall()` / `describeRevertData()`                           |

## KEY PATTERNS

### Shared scan machinery

TokenTransferService / ApprovalScanService / AddressService consume the SAME
`scanLadder` constants, `withTimeout`, and `ttlLruCache` — never re-grow local
copies (the 2026-11-08 review found the budget semantics had drifted between
copies; `DEFAULT_MAX_SCAN_CALLS` counts ACTUAL getLogs dispatched).

### Canonical address semantics

- `util/format.ts formatAddress` = middle truncation (display).
- `util/address.ts checksumAddress` = EIP-55 checksumming (was `formatAddress`;
  renamed because one name with two meanings leaked through the barrel).
- `addressVerdict` = the two-tier verdict (shape → mixed-case checksum) used by
  server validation (throw), SearchService (null), the Address page ({tier}),
  and every MCP tool input.

### Retry Decorator

```typescript
export function withRetry<T extends unknown[], R>(
  fn: (...args: T) => Promise<R>,
  options: RetryOptions = { maxRetries: 3, delay: 1000, backoff: 2 },
): Promise<R>;
```

## IMPORTS (no barrel)

The former `index.ts` barrel was deleted 2026-11-14 (zero product importers;
only its own contract test consumed it). Deep imports (`@/util/<module>`) are
the ONLY way to consume this directory — do not recreate a barrel or any other
aggregation re-export here. Historical lesson: a star-export once dragged the
browser-RPC graph (`realTimeData` → `@/util/http`) into backend consumers and
broke `pnpm build` at config load.

The old barrel's exclusion boundary survives as a convention: modules whose
import graph reaches the browser RPC layer — `realTimeData`, `rpcConfigService`,
`contractInteraction`, `callTraceRpc`, `stateDiffRpc`, `opcodeTraceRpc`,
`readAllGetters`, `guessedCalls` — must never be re-exported through any future
aggregation point, and the backend lint zone bans importing them directly. That
list is the verified transitive closure of in-directory imports: `http` and
`apiBase` are imported only by `rpcConfigService` and `contractInteraction`
(`http` itself binds `adminAuth`, `apiBase`, `apiError`); the `ApiError` class
is imported by `http`, `paramParsing`, `castCommand`, `adminGate` and those two
HTTP adapters; no other module imports infrastructure. `api-error.ts` (Hono) has
no importer inside this directory.

Layering rules (lint-enforced since the boundary sweep):

- Nothing here imports `database`/`server`/`routes`/`mcp` (alias or relative).
  Backend-only serialization lives in `src/server/serialization.ts`; the React
  result renderer lives in `src/components/ui/addressTypeDetection.tsx`.

```typescript
import { formatBigInt } from '@/util/format'; // the only import shape
```

## NOTES

- `formatAddress` resolves to exactly ONE semantics repo-wide (format.ts
  truncation); the checksum twin is `checksumAddress` in address.ts.
- Dead-file discipline: `event-search-optimization.ts`, `form-validation.ts` and
  the Dynamic form components were deleted 2026-11-08 (zero importers).
- Raw `localStorage` is lint-banned outside `storageAccess.ts` (and
  `services/backupRestore.ts`): read through the guard (try/catch → `null`,
  silent best-effort write) and add new key constants to `storageKeys.ts`.
