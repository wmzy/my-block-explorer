# Utilities

RPC data layer, formatting, caching, and error handling utilities.

## STRUCTURE

```
util/
├── realTimeData.ts        # Frontend RPC client factory (per-chain cache)
├── blockRpcData.ts        # Block/transaction RPC reads
├── format.ts              # Formatting: formatValue/formatGasPrice/formatNumber,
│                          #   truncateMiddle, formatNativeDisplay, formatBigInt,
│                          #   formatAddress/formatHash (middle truncation),
│                          #   formatFileSize — free of PROJECT imports by
│                          #   design (its only dependency is viem formatters)
├── address.ts             # HEX_ADDRESS_RE, isAddressShape, addressVerdict
│                          #   (two-tier shape→EIP-55), checksumAddress
├── addressValidity.ts     # checkAddressValidity — page-level two-tier guard
│                          #   (frontend twin of server getValidatedAddress;
│                          #   moved from views/Address 2026-11-11 so util/
│                          #   never imports from views/)
├── paramParsing.ts        # Interact-form composite-arg parsing + overload
│                          #   omission rules + failure classification (moved
│                          #   from views/Contract 2026-11-11; consumed by
│                          #   castCommand/viemScript — utils never imports
│                          #   from views/)
├── multicall.ts           # MULTICALL3_ADDRESS + readMulticallValue/Bigint/
│                          #   Result outcome narrowers (pure)
├── readAllGetters.ts      # readAllZeroArgGetters: one Multicall3 aggregate3
│                          #   eth_call for all zero-arg getters + per-item
│                          #   revert decoding + individual fallback (concurrency 4)
├── inferredAbi.ts         # inferAbiFromBytecode (lazy evmole WASM) +
│                          #   buildInferredAbi: guessed EnhancedContractFunction
│                          #   entries merged with signature outcomes
├── guessedCalls.ts        # encodeGuessedCalldata + readRawContract +
│                          #   simulateRawContract for selector-carrying guessed ABI
├── scanParams.ts          # refreshSchema (?refresh=1) + readStrictInt
│                          #   (transfers/approvals shared query params)
├── dbTime.ts              # secondsToDate + toIsoTimestamp (naive-UTC-safe
│                          #   DuckDB datetime parsing — the ONE home)
├── csvParse.ts            # parseCsv: dependency-free RFC 4180 CSV parser
│                          #   (quotes, doubled quotes, embedded newlines,
│                          #   CRLF/LF/CR, BOM, blank lines; CsvParseError with
│                          #   line) — metadata pack parsers + labels CSV import
├── proxyDetection.ts      # Proxy slots/selectors + bytecode decoders
│                          #   (EIP-1167, CWIA, EIP-7702, Safe, getters) +
│                          #   detectProxyOnChain signal collector shared by the
│                          #   browser resolver and backend, resolveProxySignals
│                          #   conflict decision, detectedProxyImplementations
├── callTraceRpc.ts        # Trace family's browser RPC read: rpcRequest
│                          #   (narrow untyped cast) + fetchCallTraceTree
├── stateDiffRpc.ts        # State diff's browser RPC read: fetchStateDiff
│                          #   (prestateTracer diffMode → trace_replayTransaction,
│                          #   one 10s budget; StateDiffUnsupportedError)
├── stateDiffFormat.ts     # normalizePrestateDiff / normalizeReplayStateDiff →
│                          #   StateDiff (pure; shared by the tx card and MCP)
├── balanceChanges.ts      # buildBalanceChanges → BalanceChangeGroup[] (pure: net
│                          #   native + token deltas per touched address; tx card)
├── traceDecode.ts         # decodeTrace (pure sync): frame-level ABI decode (args,
│                          #   outputs, revert, direct-child bytes pairing) +
│                          #   collectTraceAbiTargets/abiHasFunctionSelector
│                          #   (shared by the tx card and MCP)
├── evmOpcodes.ts          # EVM opcode table (149 entries, Cancun) + inferrers:
│                          #   opcodeInfo/opcodeCategory/isCallFamilyOpcode/
│                          #   isRevertOpcode/immediateBytesOf (pure)
├── evmDisassemble.ts      # disassembleBytecode (pure): EVM bytecode hex →
│                          #   instructions (pc, op, PUSH immediate, truncated)
├── sourceMap.ts           # Solidity source-map parse (s:l:f:j:m, inheritance),
│                          #   source-id normalization, UTF-8 byte offset →
│                          #   line/column/snippet, instruction-ordinal → pc map
├── opcodeTrace.ts         # analyzeOpcodeTrace + extractFrameStackTrace (pure
│                          #   sync): struct-logger steps → own-gas aggregates,
│                          #   hot pcs, call-trace frame alignment, failed-frame
│                          #   REVERT/INVALID pcs, per-frame stack segments
│                          #   (20k cap); 200k-step partial cap (tx card, MCP)
├── opcodeTraceRpc.ts      # Opcode trace's browser RPC reads: fetchOpcodeTrace
│                          #   (stripped default tracer + callTracer, 15s),
│                          #   fetchOpcodeStackTrace (stack enabled, 20s, 8-entry
│                          #   cache), fetchFrameCode (prior block → same block →
│                          #   latest); OpcodeTraceUnsupportedError
├── withTimeout.ts         # TimeoutError + withTimeout / withTimeoutOrNull
├── ttlLruCache.ts         # createTtlLruCache (TTL + LRU, injectable clock)
├── scanLadder.ts          # getLogs chunk-ladder constants + provider-ceiling
│                          #   anti-oscillation memory (transfers+approvals)
├── negativeCache.ts       # negativeEntryFresh (null fetchedAt = expired)
├── jsonReplacer.ts        # import-free bigint JSON replacer (mcp + server/serialization)
├── errorHandler.ts        # withRetry + unified retryability predicate
├── rpcErrorHandler.ts     # analyzeRpcError (shares the retryability predicate)
├── rpcReadRetry.ts        # withOneRetry (browser idempotent reads)
├── providerErrors.ts      # isShrinkableProviderError etc.
├── rpcConfigService.ts    # RPC config management (parseHexQuantity consumer)
├── strictInteger.ts       # parseStrictInteger + parseHexQuantity + parseDecimalBigInt + parseQuantity (import-free leaf)
├── fetchWithTimeout.ts    # AbortController-bounded fetch probe
├── fetchJson.ts           # fetchWithTimeout + !ok-throw + .json() (one leaf for JSON GETs)
├── interruptedRow.ts      # shared startup-reconciliation const + restart message
├── contractInteraction.ts # Contract call utilities (browser-side viem)
├── sorting-optimization.ts# Lean stable multi-key sort (SortConfig + multiKeySort + honest per-sort metrics)
├── validation.ts          # parsePaginationParams, parseChainAndAddressParams
└── api-error.ts           # API error factory
```

## WHERE TO LOOK

| Task                        | File               | Key Export                                |
| --------------------------- | ------------------ | ----------------------------------------- |
| Create RPC client           | realTimeData.ts    | `createRpcClient()`                       |
| Get address balance/nonce   | realTimeData.ts    | `getRealTimeAddressData()`                |
| Fetch blocks                | blockRpcData.ts    | `getLatestBlocks()`, `getBlockByNumber()` |
| Validate address (2-tier)   | address.ts         | `addressVerdict()`, `isAddressShape()`    |
| Multicall3 batch reads      | multicall.ts       | `readMulticallBigint()`, `MULTICALL3_ADDRESS` |
| Read all zero-arg getters   | readAllGetters.ts  | `readAllZeroArgGetters()`                 |
| Unverified ABI inference    | inferredAbi.ts     | `inferAbiFromBytecode()` / `buildInferredAbi()` |
| Raw calls for guessed ABI   | guessedCalls.ts    | `encodeGuessedCalldata()` / `readRawContract()` / `simulateRawContract()` |
| Truncate address/hash       | format.ts          | `truncateMiddle()`, `formatAddress()`     |
| Native amount display       | format.ts          | `formatNativeDisplay()`                   |
| Timeout a promise           | withTimeout.ts     | `withTimeout()` / `withTimeoutOrNull()`   |
| TTL cache                   | ttlLruCache.ts     | `createTtlLruCache()`                     |
| Retry logic                 | errorHandler.ts    | `withRetry()`                             |
| Analyze RPC errors          | rpcErrorHandler.ts | `analyzeRpcError()`                       |
| Opcode trace (browser RPC)  | opcodeTraceRpc.ts    | `fetchOpcodeTrace()` / `fetchOpcodeStackTrace()` / `fetchFrameCode()` |
| Opcode trace analysis       | opcodeTrace.ts       | `analyzeOpcodeTrace()` / `extractFrameStackTrace()` |
| Opcode table / inferrers    | evmOpcodes.ts        | `opcodeInfo()` / `isCallFamilyOpcode()`   |
| Bytecode disassembly        | evmDisassemble.ts    | `disassembleBytecode()`                   |
| Solidity source map mapping | sourceMap.ts         | `mapInstructionsToSources()` / `parseSourceMap()` |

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
export const withRetry = async <T>(fn: () => Promise<T>, maxRetries = 3): Promise<T>
```

## IMPORTS (no barrel)

The former `index.ts` barrel was deleted 2026-11-14 (zero product
importers; only its own contract test consumed it). Deep imports
(`@/util/<module>`) are the ONLY way to consume this directory — do not
recreate a barrel or any other aggregation re-export here. Historical
lesson: a star-export once dragged the browser-RPC graph (`realTimeData`
→ `@/util/http`) into backend consumers and broke `pnpm build` at config
load.

The old barrel's exclusion boundary survives as a convention: modules
whose import graph reaches the browser RPC layer — `realTimeData`,
`rpcConfigService`, `contractInteraction`, `callTraceRpc`, `stateDiffRpc`,
`opcodeTraceRpc`, `readAllGetters`, `guessedCalls` — must never be re-exported
through any future aggregation point.

Layering rules (lint-enforced since the boundary sweep):

- Nothing here imports `database`/`server`/`routes`/`mcp` (alias or
  relative). Backend-only serialization lives in
  `src/server/serialization.ts`; the React result renderer lives in
  `src/components/ui/addressTypeDetection.tsx`.
- The four browser↔backend boundary adapters (`realTimeData`,
  `rpcConfigService`, `contractInteraction`, `paramParsing`) may import
  the infrastructure layer in this same directory (`http`, `apiError`).
  Every other leaf stays free of infrastructure imports.

```typescript
import { formatBigInt } from '@/util/format'; // the only import shape
```

## NOTES

- `formatAddress` resolves to exactly ONE semantics repo-wide (format.ts
  truncation); the checksum twin is `checksumAddress` in address.ts.
- Dead-file discipline: `event-search-optimization.ts`, `form-validation.ts`
  and the Dynamic form components were deleted 2026-11-08 (zero importers).
