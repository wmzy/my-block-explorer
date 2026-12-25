# Changelog

Versions are published by
[semantic-release](https://semantic-release.gitbook.io/) from conventional
commit messages — the git tags and npm dist-tags are authoritative. This file is
maintained by hand: entries for 0.0.0–1.2.0 were reconstructed after the fact
from `git log` and the npm publish timestamps, so individual lines summarize
commit subjects rather than a curated release notes process.

## Unreleased

- **2026-12-24 i18n foundation (W0): typed message catalogs, language switch,
  haze-ui LocaleProvider, nav + language section localized** — first wave of
  the zh-CN plan ([docs/i18n-design-zh.md](docs/i18n-design-zh.md), ADR-0011).
  `src/i18n/` ships a zero-dependency typed catalog: `catalog/en` is the source
  of truth (keys + `{name}` placeholder params derived at the type level),
  `catalog/zh-CN` is `Record<MessageKey, string>`; runtime `t(key, params)` /
  `formatMessage` / `pluralKey`+`tPlural` (`Intl.PluralRules`) and locale
  store (`getLocale`/`setLocale`/`subscribeLocale`/`syncLocaleFromStorage`/
  `initLocale`/`useLocale` via `useSyncExternalStore`) — `t()` works without a
  React provider, the app root subscribes with `useLocale()` so a switch
  re-renders the tree without remounting state, and wraps haze-ui
  `LocaleProvider locale={locale}` so haze-ui's own strings (Dialog
  Confirm/Cancel, Toast Close, Select/Pagination placeholders) follow the
  locale (its bundled `zhCN` pack). New `be:locale` preference (manifest entry,
  `includeInBackup: true`, additive `browser.locale` in backup v4, restored
  locale applied immediately; first-visit auto-detect `zh*` → `zh-CN`, else
  `en`, without persisting); `initLocale()` sets `<html lang>` before first
  render. Settings modal gains a Language section (English / 简体中文) and the
  top navigation links + admin aria-labels are catalog-backed (`nav.*`), so
  switching is visible end to end today. `DocumentTitle` re-runs on locale
  change (catalog-backed titles land in W6). English copy is byte-identical to
  the pre-extraction text, so all existing English assertions stay pinned;
  new tests: `i18nCatalog` (9), `i18nLocale` (15), `i18nSettings` (3),
  `i18nNav` (1), plus backup/storage-keys fixtures and test-setup locale reset.
  Browser smoke: en ↔ zh-CN switch, refresh persistence, haze-ui Dialog
  buttons in Chinese, 390px no overflow. Remaining waves W1–W6 extract the
  rest of the copy (coverage/state layer, shell+Blocks+Transactions, Address,
  Contract, remaining views, time/errors/meta/Help).
- **2026-12-24 i18n W1: coverage honesty vocabulary, route coverage details,
  state pages, setup overlay and generic toasts localized** — second wave of
  the zh-CN plan. `CoverageBadge` now renders the localized vocabulary
  (`coverageWord`/`coverage.label`: 实时 / 已缓存（不可变） / 发现 / 抽样 / 部分 /
  不可用) and `dataCoverage` carries typed `coverage.route.*` detail keys (19
  routes, bilingual; `dataCoverageProps` resolves through `t`). `NotFound`,
  `RouterError` (not-a-contract + generic), `LoadingState`, `ErrorState` /
  `EmptyState` / `BackendOfflineState`, `SetupRequiredScreen` (HTTPS notice via
  the new `richMessage` renderer for inline `<code>`), `ErrorBoundary` and
  `ChainResetBanner` (pluralized count units via `tPlural`, success toast,
  localized 403 guidance) all render from the catalog and subscribe with
  `useLocale()`; generic copy feedback (`CopyButton` / `useCopyLabel`) and the
  clipboard / PWA update toasts follow. English strings stay byte-identical to
  the pre-extraction output, so English assertions remain pinned; new tests
  `i18nW1` (7) + `i18nW1RouterError` (2), bilingual `dataCoverageManifest`,
  plus zh cases in `clipboard.test` and `pwa.test`.
- **2026-12-24 i18n W2: shell, Home, Blocks, Transactions (incl. detail cards),
  Search and shared UI primitives localized** — third wave of the zh-CN plan.
  New typed domains `shell`, `home`, `blocks`, `transactions`, `txCards`,
  `rpcConfig`, `palette`, `search`, `ui` (+ `common.chainPageInfo`); English
  strings stay byte-identical so existing tests are untouched. Covers
  TopNavigation/ChainSelector/ThemeToggle/CommandPalette/SearchBox/ServiceSetup
  shell/RpcConfig, the Home page (hero/stats/Gas panel with localized
  `gasWindowLabel`/Watchlist/GettingStarted), Blocks list/detail/internal-txns,
  Transactions list/pending/detail/CallTrace + all detail cards (state diff,
  balance changes, opcode trace, token transfers, Safe, AA, ...), the `/search`
  page, and shared primitives (DataTable pagination, RefreshButton,
  TxStatusBadge, NewBlocksNotice, AddressQr, RawJson, UnitToggle,
  SegmentedProgressBar, TokenOverviewFacts, NftThumb, TracedProgress).
  `TRUNCATED_LIST_NOTE` became a self-subscribing `TruncatedListNote`
  component; a browser smoke caught the zh "搜索" button wrapping vertically in
  the flex header (fixed with `white-space: nowrap` in the search row). Catalog
  now 860 keys: gzip en 17.4 KB + zh 19.4 KB (36.9 KB combined, under the
  50/80 KB static-import thresholds). New tests `i18nW2*` (8 files, 48 cases),
  full `vitest --maxWorkers=4` green; still English until W6: relative times,
  opcode disassembly descriptions, `metaDescribe` titles, UsdValue age title.
- **2026-12-25 i18n W3: Address surface localized** — fourth wave of the zh-CN
  plan. New typed domains `address` (200 keys), `addressActivity` (178) and
  `addressScan` (57); catalog now 1,295 keys (gzip en 25.5 KB + zh 28.3 KB =
  53.8 KB combined, still under the 50/80 KB static-import thresholds). Covers
  the whole address page: header/ENS/phishing warning, Overview card + info
  grid, coverage detail sentences (`deriveAddressCoverage` signatures
  unchanged), section anchors, summary stats, label/note editor, cross-chain
  strip, known tokens, tx filter bar, TokenTransfers, InternalTxns, NftHoldings,
  BalanceHistory, Approvals, DeepScan and IndexSourceControl (19 view files);
  `tPlural` only for the cross-chain network count. English stays
  byte-identical, so existing assertions stay pinned; integration removed a
  duplicated raw-units note (reusing `ui.token.rawUnitsNote` with the original
  leading space in JSX) and folded the internal-txns scope note into two
  whole-sentence keys. New tests `i18nW3Address` (6), `i18nW3Activity` (7),
  `i18nW3Scan` (16); full `vitest --maxWorkers=4` 454 files / 6,163 passed,
  `pnpm typecheck` / `pnpm lint` (0 errors) / `pnpm build` green; browser smoke
  on Anvil (deployed ERC-20 + ERC-721 + Multicall3) verified live en→zh switch,
  scan results, approvals row + history, label editor, filter validation,
  internal-txns empty state, index-source panel, deep-scan complete state and
  390px layout. Two pre-existing deep-scan payload mismatches surfaced during
  the smoke (frontend schema rejects `reason: 'deep-scan'`; pending scan job
  `cursorBlock: -1` rejected by `parseScanJob`) are recorded in the plan, not
  fixed here.
- **2026-12-25 i18n W4: Contract surface localized** — fifth wave of the zh-CN
  plan. New typed domains `contract` (176 keys), `contractInteract` (144),
  `contractVerify` (85), `contractEvents` (181) and `contractStorage` (68);
  catalog now 1,949 keys (gzip en 37.1 KB + zh 40.6 KB = 77.7 KB combined,
  still under the 50/80 KB static-import thresholds but close to the cap —
  re-measure before W5/W6 lands). Covers the whole contract page
  (Info/Source/ABI/Events/Storage/Interact/Proxy/CompileVerify/Artifact/
  Inferred ABI/Read-all/Diamond), shared storage + events components
  (StorageExplorer/Column/Leaf/Member/columnModel/validateMappingKey,
  EventFilterPanel/EventStatistics/EventTable/EventRow/IndexingRangeManager/
  quick-create toasts), `RpcFunctionError`, `wrongRouteCopy` (now call-time
  `noOnChainCodeCaveat()` with a one-line Token switch), `ContractSkeleton`
  and the verify panels. Category/proxy label tables and event sort options
  resolve at call time; the memoized EventRow subscribes itself; the contract
  block-error flag and revoke summaries follow live locale switches. English
  stays byte-identical, so existing assertions stay pinned; new tests
  `i18nW4CoreVerify` (4), `i18nW4EventsStorage` (8), `i18nW4Interact` (7),
  full `vitest --maxWorkers=4` 457 files / 6,182 passed, `pnpm typecheck` /
  `pnpm lint` (0 errors) / `pnpm build` green; browser smoke on Anvil (verified
  Vault, inferred-ABI UnverifiedBox, proxy and EOA) verified all tabs, raw-log
  disclosure, storage live reads, read-all/block validation/write form,
  inferred-ABI risk banner, custom-ABI + verification panels, live en↔zh
  switch and 390px layout. A pre-existing malformed SVG path in
  `IndexingRangeManager` logs a console error on the Events tab and is
  recorded in the plan, not fixed here.
- **2026-12-25 i18n W5: remaining views + lazy zh-CN catalog** — sixth wave
  of the zh-CN plan. New typed domains `tokens` (80), `contractsList` (16),
  `charts` (46), `broadcast` (57), `dev` (172), `tools` (40), `sql` (26),
  `signatures` (23), `ops` (191), `adminConsole` (2) and `help` (20), plus
  legend keys in `coverage` (+21), `common.unknownError` and
  `settings.language.loadFailed`; catalog now 2,645 keys. Covers Tokens/Token
  + NFT grid, the cached-contracts directory, Charts (including chartStats
  labels), Broadcast, the Dev node console (all cards + form validation),
  Tools, SQL console, Signatures, Ops dashboard + metadata packs card +
  labels CSV + uninstall dialog, Coverage legend, and the Help index/topic
  shells. **Catalogs crossed the 50/80 KB gzip threshold** (en 51.4 KB +
  zh 56.3 KB = 107.7 KB combined), so `zh-CN` is now a lazy `import()` chunk
  (~195 KB / 58.1 KB gzip): startup preloads the initial locale before
  rendering, Settings switches await `requestLocale` and toast + stay in
  English on chunk failure, and lookups fall back to English until loaded;
  `setLocale` keeps its sync signature. Existing English assertions stay
  pinned; new tests `i18nW5Static` (5), `i18nW5MetadataPacks` (1),
  `i18nLocaleLazy` (2), full Vitest 460 files / 6,191 passed, typecheck/lint/
  build green; browser smoke verified the lazy en→zh switch, 13 zh pages
  (Dev, Broadcast, Tokens, Contracts, Charts, non-token page, Signatures,
  locked SQL console, Ops, Tools, Help, coverage legend), en↔zh switching and
  390px layouts. Help topic bodies/shortcuts/glossary/FAQ stay English until
  W6's `helpContent.ts` extraction.
- **2026-12-25 i18n W6: dynamic copy, titles and long-form Help (final wave)**
  — completes the zh-CN plan. New typed domains `time` (16), `meta` (34),
  `abiRisk` (12) and `backup` (33), plus `errors` (+18), `contractInteract`
  (+36) and a few scattered keys; catalog now 2,799 keys (W6 +154). Dynamic
  time formatters (`formatDuration`/`formatRelativeTime`/`formatDateTime`,
  `formatDayTick`, `formatEtaDuration` and the `UsdValue` price-age title)
  follow the locale with English output unchanged (`just now`/`30 min ago`/
  `9s`/`Dec 24, 2026` stay byte-identical; zh renders `刚刚`/`30 分钟前`/
  `9 秒`/`2026年12月24日`); browser watch notifications reuse
  `home.watch.match`. Error/validation copy is localized across
  `formatContractCallError`, `describeCallError`/`describeRevertedCall`,
  argument parsing/encoding reasons (`paramParsing`, cast/viem/guessed),
  state-override details, read-all reasons, `describeApiError` 403 guidance,
  ABI risk flags, wallet errors, panic descriptions, local-backup restore
  errors and trace provenance labels. `metaDescribe` now resolves route
  titles/descriptions from `meta.*` with an explicit locale (chain names,
  hash prefixes and `My Block Explorer` preserved); `DocumentTitle` keeps
  `document.title`/`og:title`/`og:description` in sync live on a language
  switch, while the server `og-meta` static shell stays English per the
  design decision. Long-form Help content moves to a structured
  `src/i18n/help/` bundle (all 8 topics, shortcuts, glossary, FAQ) loaded
  lazily with the zh-CN chunk; English constants/exports in
  `views/Help/helpContent.ts` stay unchanged, and Help index/topic pages plus
  Help meta derive from `getHelpContent(locale)`. Opcode descriptions for the
  frame inspector get a lazy `src/i18n/opcodes/` zh table. New tests
  `i18nW6Dynamic` (6), `i18nW6Help` (4) and an extended `i18nCatalog`;
  full Vitest 462 files / 6,202 passed (2 skipped), typecheck/lint/build
  green; browser smoke verified the lazy en→zh switch, zh Help index/topic
  pages, `document.title`/`og:*` in Chinese, persisted deep links, zh
  relative times and tx title/date, 390px Help layout, and zero console
  errors.
- **2026-12-25 opcode trace source maps (7.4c)** — the transaction detail
  frame inspector now maps disassembled instructions and executed steps to
  Solidity source lines when the verified contract has a stored compiler
  source map. `contract_sources` gains a `source_map` JSON column (migration
  0026) with `ContractSourceMap { runtime?, creation?, sourceIds }`:
  Sourcify fetches now request `runtimeBytecode,creationBytecode,sourceIds`
  and normalize them; `CompileVerifyService` requests
  `evm.bytecode.sourceMap`/`evm.deployedBytecode.sourceMap` and carries the
  solc source-id list in its saved payload, so local `verify/compile`, the
  Etherscan-compatible endpoint and artifact auto-verification all persist
  maps. `src/util/sourceMap.ts` parses the semicolon-separated `s:l:f:j:m`
  format (empty-field inheritance, negative/generated and malformed entries
  skipped), resolves UTF-8 byte offsets to one-based line/column/snippet and
  maps by instruction ordinal (not byte pc). `src/services/contractSourceMap.ts`
  reads the existing `/source` endpoint lazily when the user clicks Load
  disassembly, with an explicit 20s budget, 5-minute LRU (null results
  cached, failures not) and single-file `sourceCode` fallback; frames choose
  runtime vs creation maps (created address from the callTracer `to`).
  Disassembly and executed rows show `File.sol:line` cells whose title carries
  the full path, line, column and source line; honest states cover no source
  map, creation frame without a target address, timeout, unreachable backend,
  generic failure with Retry, loaded-but-unmapped, and a latest-code caveat
  when the bytecode fell back to `latest`. New tests `sourceMap.test.ts`,
  `frameSourceMapService.test.ts`, extended `contractSourceService` /
  `compileVerifyService` / `compileVerifyInput` and 5 new frame-inspector
  cases; real Anvil + verified Vault smoke mapped failing `pc 381 REVERT` to
  `Vault.sol:15:9` (`require(balances[msg.sender] >= amount, "insufficient
  balance");`), showed source lines on 186 of the first 200 disassembly rows
  and 69 of 107 executed steps, with no 390px overflow and no console errors.
  Existing cached source rows from before this change stay without a map
  until refreshed.
- **2026-12-24 metadata packs (token logos, public labels, phishing set), label
  CSV import/export, ENS avatars** — catalog-only distribution (decision 5):
  `src/config/metadataPackCatalog.ts` ships three manifests — Trust Wallet
  per-chain token logos (10 chains), `dawsbot/eth-labels` `accounts.csv`
  (multi-chain public labels) and Forta `labels/1/phishing_scams.csv` — and
  nothing is downloaded until the user clicks Install on the new Ops page
  **Metadata packs** card (admin-opt-in gated; `POST /api/metadata-packs/:id/install`
  downloads datasets in a bounded parallel pool with a 300 s budget and 3 attempts
  on network-level failures, parses and validates every row, then replaces the
  pack's rows in one DuckDB transaction; reinstall keeps `installed_at`). New
  tables `metadata_packs`, `token_logo_index`,
  `phishing_addresses` (migration 0025). Public labels are stored with
  `source: 'pack'` (`onConflictDoNothing` so built-in and user labels win;
  reinstall replaces only pack rows); label GET/list responses now include
  `updatedAt` and the `pack` source, the address label row shows `public pack`
  and the updated time. `GET /api/labels/export` / `POST /api/labels/import`
  (CSV `chainId,address,label,note,source,updatedAt`; import validates rows and
  upserts as user labels, 2 MB / 50,000-row caps) are wired into the same Ops
  card; backup JSON keeps only built-in/user labels and notes skipped pack rows.
  Label rows now carry explicit `createdAt`/`updatedAt` timestamps (the DuckDB
  adapter rewrites INSERT `default` tokens to NULL, so defaults never fired).
  Token logos: `GET /api/chains/:chainId/tokens/:address/logo` serves a
  file-cached image fetched on demand from the tokenlist's https logoURI (10 s
  budget, 1 MB cap, PNG/JPEG/GIF/WebP magic-byte sniffing, 10-minute negative
  cache, single-flight writes; one network-level retry; cache dir
  `<db dir>/metadata/token-logo-cache`), served with
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` — the
  root `secureHeaders` middleware now uses `overwrite: false` so a route-set
  CSP survives,
  and the browser shows `TokenLogo` beside tokens on the tokens directory, token
  page and address holdings only when the pack is installed (identical UI
  otherwise). Phishing: `GET /api/chains/:chainId/addresses/:address` carries an
  optional `phishing: {tag, labels, sourceChainId}`; the address page shows a
  red warning only on a match and never a "safe" label. ENS avatar:
  `useEnsAvatar` (`getEnsAvatar` on mainnet) renders a round avatar next to the
  address title only when an ENS name resolves. Tests: new `csvParse` (19),
  `metadataPackParsers` (27), `metadataPackService` (45, real DuckDB),
  `metadataPackRoutes`, `metadataPacksCard`, `tokenLogo`, `ensAvatar`,
  `labelsService`, `metadataPacksService`; extended `labelsRoutes` (54),
  `addressServiceSimple`, `addressPage`, `addressLabelEditor`, `opsView`,
  `tokenPage`, `tokensListPage`, `backupRestore`; OpenAPI documents all new
  routes (coverage test green). Browser smoke on Anvil 1.7.1 with real pack
  installs (Ops card → token logos, labels, phishing warning, CSV round-trip).
- **2026-12-24 proxy detection parity, conflict warnings and EIP-7702
  delegation** — proxy detection now collects every on-chain signal in one
  shared collector (`src/util/proxyDetection.ts` `detectProxyOnChain`, used by
  both the browser resolver and the backend) instead of returning on the first
  hit: EIP-1967 implementation and beacon slots (plus the beacon's
  `implementation()`), EIP-1822 PROXIABLE, ZeppelinOS, EIP-1167 exact clones,
  clone-with-immutable-args bytecode templates (OpenZeppelin stub + trailing
  args, Solady, wighawag — marked **inferred**), Gnosis Safe via `masterCopy()`
  or the storage slot 0 fallback (Safe-shaped bytecode whose getter fails),
  getter-based proxies (`implementation()` when its selector is in the
  bytecode), EIP-2535 Diamond facets via `facetAddresses()`, and EIP-7702
  `0xef0100` delegation designators. When distinct signals point at different
  implementations the Proxy Detection card (and the server-provided
  ContractInfoCard) shows a warning and lists every candidate side by side
  instead of taking the first; agreeing signals keep the previous result. The
  backend maps the new kinds (EIP-1822 → `uups`, `eip7702`, `gnosis-safe`)
  and persists `implementationAddresses` / `conflictingImplementations`
  (`contract_sources.conflicting_implementations`, migration 0024); `traceAbi`
  tries every candidate implementation (cap 10) and MCP `get_contract` passes
  the conflict list. EIP-7702 delegated accounts resolve their delegate source
  in `getContractSource` (`isProxy: true, proxyType: 'eip7702'`), so the
  contract page reads via the delegate implementation ("Read as Proxy",
  inferred delegate ABI when unverified) and the address page offers
  "Read via delegate →". Tests: new `tests/unit/pages/proxyResolver.test.ts`
  (24), extended proxy-detection util (55) and `contractSourceService`,
  contract / address / trace-ABI page tests; Anvil 1.7.1 browser smoke across
  EIP-1967 / Beacon / Diamond / Safe (v1.0.0, v1.3.0, v1.5.0) / EIP-1167 /
  CWIA / forged dual-signal conflicts / EIP-7702 read-via-delegate
- **2026-12-24 contract read-all getters and guessed ABI for unverified
  contracts** — the Interact view gains **Read all getters**: every
  zero-argument read function is fetched in one Multicall3 `aggregate3`
  `eth_call` (`src/util/readAllGetters.ts`), with per-getter outcomes decoded
  from the aggregate3 return data. A reverting getter shows its reason
  (`Error(string)` / `Panic` / custom error entries in the ABI, or raw revert
  data) without blocking the others, and decoded values land in each function
  card under the same result key as a manual Query. Chains without Multicall3 (a
  fresh Anvil) fall back to individual calls (concurrency 4) and the panel says
  so. For unverified contracts (no verified or pasted ABI), the Interact tab now
  fetches the target's runtime bytecode and runs `evmole` in the browser (lazily
  imported WASM chunk — never loaded for verified contracts) to guess selectors,
  argument types and state mutability (`src/util/inferredAbi.ts`); names and
  input types are refined through the existing openchain signature lookup, and
  every function carries a **guessed** chip plus a banner with resolved counts
  and a `scanAbiRisks` name-based risk scan (write forms add a guessed-ABI
  warning). Guessed calls encode calldata from the real 4-byte selector with
  `encodeAbiParameters` (placeholder names are never hashed), return raw hex
  because output types are unknown, and `cast` / viem-script / wallet-send
  exports use the selector-built calldata; unresolved selectors are labelled
  `0x<selector>` and stay callable. The ABI and Events tabs keep the custom-ABI
  paste hints. Tests cover 20 getters in one RPC (request count), revert
  isolation, Multicall3 fallback, guessed raw read/simulate, evmole fixture
  inference + signature merge, and the inferred-ABI UI

- **2026-12-24 address-history index sources (in-app configuration)** — per
  chain, address-history reads can use an external Etherscan-compatible index
  source instead of the RPC heuristic. New DuckDB table `address_index_sources`
  (migration 0023; configuration only — external indexed history is never
  persisted) plus `GET/POST/DELETE /api/index-sources` (writes opt-in admin,
  5/min · burst 2, `baseUrl` redacted for untrusted readers like RPC overrides).
  `POST` probes the endpoint's `module=account&action=txlist` contract first —
  rows or an honest "No transactions found" pass, anything else is
  `422 probe_failed` and nothing is stored. The address page's Transactions tab
  gains an **Add index source** control: current source status (DB,
  `INDEXER_TX_APIS` env, or heuristic), the shipped keyless catalog (Blockscout
  public instances and the Routescan free tier — directory only, ADR-0010),
  explicit consent copy before enabling, a custom URL form, and removal (DB rows
  only; env sources answer `409 managed_by_env`). `AddressService` resolves DB
  row → env, labels indexed answers with `source: { kind: 'indexer', host }` and
  `coverage: 'partial'` (and now forwards both `source` and the new
  `indexerFallback: { host }` through `/transactions` — previously `source` was
  dropped by the route), and marks heuristic fallback when a configured source
  fails. The UI shows the host, keeps partial coverage honest, and warns
  "External index source `<host>` failed — showing heuristic RPC results
  instead." `fetchIndexedTransactions` now treats a provider's "No transactions
  found" answer as an honest empty page instead of falling back. OpenAPI,
  `docs/API.md`, `docs/CONFIG.md` and ADR-0010 document the surface

- **2026-12-24 MCP tool surface (traces, state changes, logs, transfers, gas,
  ENS)** — the MCP server grows from 12 to 20 read-only tools (ADR-0009 makes
  read-only a permanent rule). New: `trace_transaction` (callTracer tree
  flattened in preorder with args/returns/revert decoded where the backend has a
  verified ABI or proxy implementation ABI, raw hex only on request),
  `get_transaction_logs` (receipt logs, events decoded from cached verified
  ABIs, pending tx → `coverage: "unavailable"`), `get_state_changes`
  (`prestateTracer` diffMode with `trace_replayTransaction` fallback),
  `find_failures` (callTracer alignment + failed-frame REVERT pc, or the last
  executed step for out-of-gas; degrades to callTracer-only `partial` when
  opcode tracing is unavailable), `get_internal_transactions` (child frames,
  value-bearing by default, `includeZeroValue` for all), `get_token_transfers`
  (bounded ≤5,000-block `eth_getLogs` window over ERC-20/721/1155 Transfer logs
  with adaptive chunk shrinking, `live` / `sampled` / `partial` coverage),
  `get_gas_oracle` (`eth_feeHistory` → safe / proposed / fast) and
  `resolve_ens_name` (mainnet only). `RpcGateway` gains raw
  `debug_traceTransaction` / `trace_replayTransaction` / `eth_feeHistory` /
  `eth_getLogs` / ENS calls; `src/mcp/traceAbiRest.ts` resolves trace ABIs from
  the backend with a 60 s cache and no error caching; `src/mcp/common.ts`
  extracts the shared tool helpers. Every new result carries `coverage`,
  `source` and caveat notes; `docs/MCP.md` documents the honesty contracts

- **2026-12-24 opcode trace frame inspector (disassembly + stack)** — the
  **Opcodes & Gas** card gains a lazy **Inspect frame** section. Pick a frame
  and load its bytecode: CALL-family frames via `eth_getCode` at the block
  before the transaction (same block when deployed earlier in it, `latest` with
  a caveat when historical state is unavailable), CREATE / CREATE2 frames from
  the call tracer's `input` (init code, no RPC). `src/util/evmDisassemble.ts` is
  a pure linear disassembler (PUSH immediates, truncated tail, undefined bytes →
  `INVALID`); the view shows executed pc counts and an executed-only filter in
  200-row chunks. `extractFrameStackTrace` (shared analyzer) returns one frame's
  own steps with stack snapshots from a stack-enabled `debug_traceTransaction`
  (20,000-step segment cap, 20 s budget, per-frame cache, failures not cached),
  and `fetchFrameCode` caches per-block code reads without masking protocol
  errors. The stack is shown top first (node stacks are bottom → top), up to
  three entries per step with `+N` and the full stack in the title. Switching
  frames resets view, code and stack state

- **2026-12-24 opcode trace (aggregates + failed-frame pcs)** — tx details gain
  a lazy **Opcodes & Gas** card backed by `debug_traceTransaction`'s default
  struct logger (`disableStack` / `disableMemory` / `disableStorage`, 15 s
  budget, 5-minute cached promise per tx, bare-params fallback when a node
  rejects the options object). `src/util/evmOpcodes.ts` carries a 149-entry
  Cancun opcode table (code, category, description, immediate bytes) plus
  inferrers; `src/util/opcodeTrace.ts` is the pure analyzer: normalization,
  per-opcode own-gas aggregation (a CALL-family opcode's node `gasCost` includes
  forwarded gas — the child's first-step `gas`, or the call-tracer child's `gas`
  for code-less calls, is subtracted), top-10 hottest (frame, pc) pairs, frame
  alignment against the call-tracer tree (children consumed in order at each
  CALL-family opcode; EOA / precompile calls consume their child without
  producing steps; depth-only frames when no call tracer is available), and
  failed frames with their last REVERT / INVALID pc (falls back to the last
  executed step for out-of-gas failures). Traces over 200,000 steps are analyzed
  up to the cap, returned as aggregates only and marked partial; empty
  `structLogs` (plain transfer, or Anvil without `--steps-tracing`) renders an
  honest hint. `OpcodeTraceCard` shows failed frames with a 12-step window
  ending at the failing step, the gas-by-opcode table (top 20 + count note), hot
  PCs, and a gas-accounting caveat; unsupported RPCs and timeouts degrade
  without affecting other cards

- **2026-12-24 local dev-node console** — new chain-scoped page
  `/chain/:chainId/dev` (Dev nav entry shown only when `web3_clientVersion` says
  `anvil`/`hardhat`, or `anvil_nodeInfo` answers; direct navigation on any other
  RPC renders an honest "not a local dev node" card with the reported client
  version). Everything goes straight to the chain RPC through
  `src/services/devNode.ts` (8 s request budget, viem client, method maps per
  node kind with unsupported-fallbacks; Hardhat's `-32004` and Anvil's `-32601`
  both classify as unsupported): account list (`eth_accounts` merged with a
  browser-local impersonation list, because Hardhat omits impersonated addresses
  from `eth_accounts`), impersonate / stop, `setBalance`, `setNonce`, `setCode`,
  `setStorageAt`, automine toggle, interval mining (ms in the UI — converted to
  Anvil's whole seconds, Hardhat's native ms), mine N blocks, `evm_increaseTime`
  / `evm_setNextBlockTimestamp`, `evm_snapshot` / `evm_revert` with a
  browser-only snapshot list (revert prunes the reverted and newer snapshots and
  refreshes head/accounts), pending pool via `txpool_content` (honest
  unsupported notice + drop-by-hash on Hardhat), `dropTransaction`, replacement
  via same-nonce `eth_sendTransaction` with bumped fees, and node reset
  (optional fork URL) that confirms, clears the browser lists, acknowledges the
  head and runs the existing cached-data clear with the result shown.
  Resets/reverts/drops require a haze-ui `Dialog` confirmation. The Interact
  write forms (and revoke form) gain a "Send via node" select + button for
  unlocked or impersonated accounts (`sendFromNodeAccount`). New browser-local
  storage keys `be:devSnapshots:*` and `be:devImpersonated:*` (registered in the
  storage manifest, not backed up). `dataCoverage` declares the page `live`;
  `docs/ARCHITECTURE.md` route list updated. **Verification**: typecheck, eslint
  (0 errors), `vitest run --changed`, full `vitest run --maxWorkers=4`; real
  browser smoke against Anvil 1.7.1 and Hardhat 2.22.17 on chain 31337 —
  setBalance reflected on the address page (7.25 ETH), impersonated account sent
  `increment()` through the Write panel (Anvil mined it: `number()=1`), snapshot
  → mine → revert restored the block, automine-off pending tx listed in the pool
  and dropped, interval mining advanced blocks (stopped cleanly), increase-time
  reported, reset confirmed and cleared 1 cached contract source; Hardhat
  detected, same flows with `txpool_content` unsupported + drop-by-hash
  confirmed, and a mock "Geth" RPC on chain 1 rendered the not-dev card with no
  Dev nav entry; 390px no horizontal overflow, no console errors.
- **2026-12-24 automatic verification from build artifacts** — new
  `ARTIFACT_DIRS` (comma-separated Foundry `out/` and Hardhat
  `artifacts/build-info` dirs) scanned non-blocking at startup and on demand via
  `POST /api/ops/artifacts/rescan`; results appear as an Artifacts card on the
  Ops page. Foundry artifacts resolve their metadata sources through
  `foundry.toml` (`src`, `libs`, remappings, `remappings.txt`, lib
  auto-remappings; every path contained in the project root), Hardhat build-info
  carries source inline; both are compiled once via the shared
  `compileForVerification` batch API (deduped per input, unchanged files reuse
  their fingerprint outcome). Candidate deployments come from Foundry
  `broadcast/` files and a contract-creation scan of the last 500 blocks on
  chains up to block 10,000, on chain 31337 plus `user_rpc_configs` /
  `custom_chains`; the compiled runtime bytecode must match (exact or
  metadata-stripped) before anything is written. Matches persist as the new
  `verificationSource: 'artifact'` (chip "Build artifact — bytecode matched");
  existing `sourcify` / `local-compile` / `artifact` rows are preserved
  (`already-verified`), unmatched/skipped/failed items are reported with reasons
  and never stored. The in-page compile panel now accepts a Foundry
  `out/<Contract>.json` plus the project directory, assembling the Standard JSON
  input in the browser instead of manual pasting. **Verification**: typecheck,
  eslint (0 errors), `vitest run --changed`, full `vitest run --maxWorkers=4`;
  real smoke on Anvil 1.7.1 with a throwaway DB — Foundry `out/` (Counter with a
  `lib/` remapped import) and Hardhat `build-info` (HHCounter) both verified
  `exact` at startup; undeployed artifacts reported unmatched and not written;
  rescan 17 ms with `verifiedAt` unchanged; a `../` source key rejected as an
  error item; a later rescan preserved a local-compile verification
  (`already-verified`); Ops card and contract page checked at 1280px and 390px;
  browser upload of the Foundry artifact + source directory in the compile panel
  resolved 2/2 sources and verified on-chain.

- **2026-12-24 Etherscan-compatible verification API** — new route
  `GET/POST /api/chains/:chainId/etherscan` (`src/routes/etherscan.ts`) speaking
  the Etherscan `module=contract` protocol so `forge verify-contract`,
  `forge script --broadcast --verify` and `hardhat-verify` verify against this
  explorer with no pasted build-info: `verifysourcecode` (urlencoded or
  multipart, `solidity-standard-json-input` or `solidity-single-file`,
  `v`-prefixed compiler versions, `constructorArguements` ignored) reuses the
  local `CompileVerifyService` path and shares its 3/min limiter;
  `checkverifystatus` polls a remembered guid; `getsourcecode`, `getabi` and
  `getcontractcreation` read the existing cache. Always HTTP 200 with the
  Etherscan envelope — unknown compiler versions, bytecode mismatches, Vyper
  (`vyper-json` unsupported) and a wrong `apikey` answer `status: "0"`,
  never 500. `apikey` (or `x-admin-token`) maps to `ADMIN_TOKEN` when configured
  (`adminTokenMatches` factored out of the existing middleware; behaviour
  unchanged); reads and status polling are open and not rate-limited. OpenAPI,
  `docs/API.md`, `docs/CONFIG.md`, `docs/INSTALLATION.md` (foundry.toml and
  hardhat.config recipes) updated. **Verification**: typecheck, eslint (0
  errors), `vitest run --changed`, full `vitest run --maxWorkers=4`; real-tool
  smoke on Anvil 1.7.1 — forge 1.7.1 (`verify-contract --verifier blockscout`,
  `forge script --verify` via `[etherscan]`, `--verifier etherscan` with the
  token key), hardhat 2.22.17 + hardhat-verify 2.0.13 (zero-config and with
  ADMIN_TOKEN, wrong key rejected); contract page shows the verified source at
  1280px and 390px with no console errors.

- **2026-12-24 decoded call traces** — the Call Trace card now decodes every
  frame against the contract ABI (verified source, a proxy's implementation ABI
  via browser proxy resolution, or a pasted custom ABI): function name, named
  args, return values, and decoded revert reason (`Error(string)`, `Panic`,
  custom errors; generic ones also without an ABI). `bytes` args equal to a
  direct child's calldata are paired and rendered as `→ call #N` (Safe-style
  `execTransaction.data`, `aggregate3` `callData[]`, Universal Router
  `inputs[]`); colliding selectors show every candidate side by side with ABI
  source chips, identical decodes are deduped. ABI lookups are deduped per
  trace, cached 5 minutes, shared while in flight, capped at 4 concurrent and
  10s total (late answers still fill in; timed-out addresses keep selectors and
  say so). Decoded / Raw toggle, default Decoded. **Verification**: typecheck,
  eslint (0 errors), `vitest run --changed` (19 files, 227 tests), full
  `vitest run --maxWorkers=4`, real-browser smoke on Anvil 1.7.1 (aggregate3
  multicall with two inner transfers, Safe-style proxy `execTransaction` →
  implementation → token, and a reverting `execTransaction` decoding
  `ExecFailed` and `InsufficientBalance(...)`; 1280px and 390px; no console
  errors).
- **2026-12-23 balance changes on tx details** — a lazy **Balance Changes** card
  rolls the state diff and the receipt's ERC-20 / 721 / 1155 Transfer events
  into one address × asset × change table: net deltas per asset, before → after
  for the native coin, USD only where a price exists. Token rows are deltas only
  (before/after is not read and says so); the zero address sorts last; net-zero
  rows stay as `0`. The card shares the state diff with the State Changes card
  through one cached request per tx (in-flight + resolved, 5 min / 32 entries,
  failures never cached). Amounts below 0.0001 now keep three significant digits
  (`formatAmountPrecise` / `formatValuePrecise`, e.g. `0.0000345 ETH`) in both
  cards instead of `<0.0001`. **Verification**: typecheck, eslint (0 errors),
  `vitest --changed` (159 files, 2100 tests), real-browser smoke on Anvil 1.7.1
  (ETH transfer, ERC-20 in and back, zero-amount transfer, ERC-721 mint; 1280px
  and 390px; one `debug_traceTransaction` with both cards expanded).
- **2026-12-23 state changes on tx details** — a lazy **State Changes** card
  lists every balance / nonce / code / storage change a transaction made, read
  in the browser from `debug_traceTransaction` (prestateTracer, diff mode) with
  a `trace_replayTransaction` fallback. Storage words are typed by the cached
  layout (fixed slots only; mapping and dynamic slots stay raw and are labelled
  computed), the base-fee burn address sorts last, and zero is rendered as a
  value. A 10s request budget settles hung providers into a retryable error;
  when both methods are missing the card says so instead of failing. The
  packed-member word decoder moved from `StorageLeafValue` into
  `util/storageSlots` and is shared by both surfaces. **Verification**:
  typecheck, eslint (0 errors), `vitest --changed` (23 files, 388 tests),
  real-browser smoke on Anvil 1.7.1 (deploy, transfer, slot write, computed-slot
  write; 1280px and 390px).
- **2026-12-05 reliability/portability wave** — **single-writer safety**: a lock
  conflict is no longer classified as WAL corruption (`recoverWal` refuses to
  unlink a live peer's WAL and names the single-writer rule), startup
  reconciliation flips every stranded `indexing`/`running` row unconditionally,
  and the read-through block/transaction REST reads with no remaining caller
  were removed. **Trust boundary**: a Host allowlist rejects DNS-rebinding
  hostnames (`403 forbidden_host`; `ALLOWED_HOSTS` widens it), the Docker
  compose stack publishes on 127.0.0.1, and key-bearing RPC URLs are redacted
  from API error bodies, pino logs and MCP tool results (webhook URLs likewise
  for untrusted readers). **Rate limits** scale 10× when only loopback hosts can
  reach the API. **Dev-chain reset** now clears the chain's index too (events,
  ranges, deep-scan rows) with honest per-family counts. **Backup v4** carries
  RPC endpoint overrides (redacted URLs skipped with a note) and restores them
  through the same write API. **Reorg reconciliation** runs on a server-owned
  5-minute single-flight timer, and **learned provider span ceilings recover**
  after a clean success streak instead of ratcheting down forever.
  **Verification**: typecheck, eslint (0 errors), `vitest --changed` (385 files,
  4,876 passed), production build, a throwaway-DuckDB server smoke (Host 403,
  removed routes 404, clean SIGTERM) and a Chromium pass over
  Charts/Tokens/Contracts/Home.

- **2026-11-25 architecture/product review wave (single stream)** — the review's
  P0/P1 items landed, verified with a real browser and a throwaway DuckDB:
  **first run fixed** — the CLI now serves the packaged `dist/client` and opens
  `http://localhost:<port>/` (one process, one origin; `package.json` ships
  `dist/client`; the api Docker image sets `SERVE_STATIC_DIR`), and a
  server-injected `<meta name="explorer-api" content="same-origin">` marker
  (also injected by the Vite dev bridge, dev only) makes the client use its own
  origin instead of scanning ports. Verified end-to-end in Chromium: hosted-page
  → localhost is blocked/gated by the browser, same-origin is not. **Trust** —
  `rejectCrossSiteWrites` rejects cross-site simple-request writes (`Origin`
  outside the allowlist, or `Sec-Fetch-Site: cross-site`) with
  `403 cross_site_write_rejected`; previously any web page could
  `POST /api/rpc-configs` with `text/plain` and rewrite a chain's RPC.
  **Resilience** — keyless failover endpoints for the 10 popular chains
  (`config/rpcFallbacks.ts`, live-probed) behind viem defaults; an explicit
  user/custom-chain endpoint is never mixed with fallbacks, and the browser now
  applies the same precedence as the backend (user config wins). Contract
  source/storage-layout fetches got the 35s budget, RouterError has a "Try
  again", and address discovery is single-flight (tx list + balance history
  share one walk; page-1 discovery floor 50). **Architecture** — removed the
  misleading block/transaction LIST endpoints and `/api/stats/overview`
  (sparse-cache samples presented as chain history) with their dead service
  methods; dropped the never-written `indexing_progress` table (migration 0019);
  event-range jobs now have a global concurrency cap (2, FIFO) and decode loops
  yield to the event loop; import boundaries are enforced by eslint
  `no-restricted-imports` (browser code cannot import
  database/server/routes/MCP; backend code cannot import the browser RPC graph,
  the frontend HTTP layer or React); the dead block-transaction indexer helper
  was deleted. **Verification** — added
  `tests/integration/adapterTypeContract.test.ts` (adapter column round-trip),
  `tests/unit/crossSiteWrites.test.ts`, `tests/unit/sameOriginMode.test.tsx`,
  `tests/unit/rpcFallbacks.test.ts`, a Playwright real-browser smoke tier
  (`tests/browser/`, `pnpm test:browser`, CI job) covering the default
  single-origin start and shell routes, plus the dev-bridge same-origin marker.
  **Docs** — AGENTS.md is now a ~200-line normative guide (the 2,650-line wave
  log moved verbatim to `docs/archive/wave-log.md`), the design-era ARCHITECTURE
  Part 2 moved to `docs/archive/architecture-design-zh.md`, CLAUDE.md is a
  pointer, and the stale per-chain-DB / `/api/performance` / `search_history` /
  Etherscan claims were corrected across README, INSTALLATION, CONFIG, API,
  DEPLOYMENT and ADR-0004 (which also records the adapter's real cost and
  re-evaluation conditions). Deferred (needs its own verifiable pass): watchlist
  unification (browser vs server-side watching) — **landed later in the same
  wave** (single add path with auto-mirrored server subscriptions) — a shared
  Token Overview card with header capability links, a zod address-transactions
  contract, an opt-in indexed address-history source (`INDEXER_TX_APIS`,
  Etherscan-compatible `txlist`, provenance host in the response, fallback to
  the heuristic), and an address-page caveat pass. Still deferred: the
  single-page address/contract/token IA merge (the link-based IA shipped
  instead).

- **2026-11-20 duplication review fix wave round 20 (4 read-only scouts +
  Main-sequenced fixes)** — 11 findings adjudicated (9 fixed, 1 scout-
  withdrawn, 1 documented-deliberate); Main's own cross-cutting sweeps
  (default-export audit, direct clipboard uses, falsy-zero, parseInt drift,
  toLocaleString residue, cross-file same-name function detector) came back
  entirely clean — the convergence curve of rounds 11–19 continues. **New
  canonicals** — `MAX_WINDOW_BLOCKS` (utils/scanLadder) is now the ONE 50M
  scan-window ceiling: scanParams' `?window=` reader, AddressService's tx-window
  clamp, the Address view's search-deeper cap, the ttWindow zod max
  (views/Address/search.ts) and TokenTransfers all import it (5 private copies
  deleted; ContractSourceService's `50000000n` bigint creation-search guard
  deliberately stays — a different algorithm family);
  `NOT_FOUND_CACHE_TTL_HOURS` lifted into utils/negativeCache next to
  `negativeEntryFresh` (SignatureService's export + StorageLayoutService's
  private copy unified);
  `verifyActionsRow`/`verifySubmitLayout`/`verifyFeedbackOk`/
  `verifyFeedbackDanger` in views/Contract/styles.ts fold the three verify
  panels' triplicated action-row/submit/feedback CSS (the plumbing had already
  converged on verifyShared; ManualVerifyPanel's remove button becomes
  `cx(verifySubmitLayout, removeDangerStyles)`);
  `useLiveHeadGap(chainId, anchorHead)` in services/homeFeed absorbs the
  Blocks/Transactions lists' byte-equal live-head + strictly-greater
  staleness-gap derivation (both views render through NewBlocksNotice already);
  useAutoDiscovery's `trySavedThenScan` ladder absorbs the ~20-line
  saved-URL-probe-then-port-scan twin shared by mount-time autoDiscover and
  explicit reconnect (callers keep their isScanning/ error flips; the
  silent-switch banner tail exists once). **Behavior changes** — rate limiters
  on the previously-unlimited admin writes: labels PUT/DELETE share a new
  `labels-writes` bucket 5/min·burst 5 (mirrors watch-writes), rpc-config DELETE
  and custom-chain DELETE join their POST buckets (5/min·burst 2 — both reload
  the RPC manager, the same cost class); all three live-verified via
  /api/ops/summary bucket stats (5×200→429, 2×200→429, 2×404→429). Windows CLI
  `--open` now uses the canonical `start "" "<url>"` empty-title form (the
  quoted-first-arg spelling opened Explorer on the current directory instead of
  the browser). **Consistency** — `formatHash` delegates to `formatAddress`
  (byte-equal bodies, default-8 only difference); the Contract view's
  hand-rolled two-tier chain fallback → `resolveMainnetDefaultChainId`;
  validation.ts's parseStrictInteger doc now says "safe integral"
  (Number.isSafeInteger); mcp RpcGateway's clients map carries its
  deliberate-unbounded rationale at the declaration. **Rules pinned**: (1)
  migrating a view onto a NEW export of a service module re-triggers the
  round-18 mock rule for every factory mocking that module — all six
  homeFeed-mocking suites needed `useLiveHeadGap` modeled, and deriving it from
  the same feed fixture keeps per-test fixtures flowing into both consumers; (2)
  when a multi-arg route handler's callback closes itself with `},` the call
  closes with `);` — the habitual `});` tail is a parse error (esbuild's
  "Unexpected }" is terse; a TS parseDiagnostics one-liner names the exact
  spot). Deliberate keeps: Block/TransactionService row-coercer twins
  (divergence is load-bearing and documented), the same-name
  fetchContractSource/toApiError/compareHoldings/readContract families
  (different types/processes/semantics). All verified: tsc 0 errors, eslint 0
  errors, `vitest --changed --maxWorkers=4` 220 files / 2951 tests green, 4 MCP
  suites by name, `pnpm build` green, throwaway-DB curl smoke.

- **2026-11-19 duplication review fix wave round 19 (4 read-only scouts +
  Main-sequenced fixes)** — 5 findings adjudicated (4 fixed, 1 skipped
  no-payoff); the leanest round yet: all four scopes reported clean or
  near-clean with zero P0s, and the two real fixes were consistency gaps, not
  duplication. **Rate-limit coverage gaps closed** — the seven event range-write
  routes (create/quick/PATCH/DELETE/start/pause/resume) share a new
  `event-range-write` bucket 6/min·burst 3 (same exposure class as the
  address-scan writes: admin-opt-in gated AND kicking off long-lived RPC walks;
  burst 3 — not the scan panel's 2 — so the realistic rapid create → start →
  pause/delete sequence never 429s, a constraint the e2e full-flow tests
  enforced live), and `/debug/db/query` gained the `debug-db-query` bucket
  6/min·burst 3 (same shape as the SQL console's sql-query limiter — the other
  ad-hoc raw-SQL surface, which unlike the console accepts arbitrary
  statements). Both verified live via /api/ops/summary bucket stats (5 hits / 2
  rejected each against burst-exceeding curl sequences). Five test suites gained
  the `resetRateLimiterState()` per-test reset (eventsRangeIdParam,
  eventsRoutesCatchupGating, eventsRoutesErrorBodies, manual-indexing e2e,
  debugRouteHandler — the addressScanRoutes pattern). **Doc-truth** —
  cliArgs.ts's header no longer claims "node:util is the entire import budget"
  (errorMessage + parseStrictInteger are import-free pure leaves; the hard
  no-server-graph constraint was always honored). **Type-drift hygiene** —
  Signatures.tsx's local `sourceNote` css const renamed `dataSourceNote`
  (shadowed listToolbar's exported directory-page `sourceNote` with different
  semantics — the round-8 formatAddress trap class, module-local so cosmetic,
  but renamed to close the copy-paste confusion risk). **Skipped** —
  Coverage/Legend.tsx's one-line `sectionCardStyle` is byte-equal to helpStyles'
  canonical but the canonical is explicitly scoped to the two help views
  (cross-view import for a 1-line class = no payoff, round-8/12 precedent).
  **Scout discipline held**: the leaves scope verified clean with importer
  audits and explicitly declined to manufacture findings; the round-11 question
  is settled — the wave surface has converged to point-maintenance. All
  verified: tsc 0 errors, eslint 0 errors on touched files,
  `vitest --changed --maxWorkers=4` 22 files / 282 tests green, `pnpm build`
  green, live curl smoke on a throwaway-DB server (buckets trip at burst, ops
  summary readout names them, health/debug flag OK).

- **2026-11-19 duplication review fix wave round 18 (4 read-only scouts +
  Main-sequenced fixes)** — 10 findings adjudicated (8 fixed, 2 rejected on
  re-verification); the surface stays converged (all four scopes reported
  near-clean; no P0 real bugs). **Canonicals** — `getNativeDecimals` in
  config/chains.ts (the `?.nativeCurrency.decimals ?? 18` lookup idiom had 9
  hand-rolled sites across views + realTimeData); `readOptionalJsonBody` in
  utils/api-error.ts (the lenient empty-body-is-valid `c.req.json()` try/catch,
  3 sites: events range-start ABI hint, address-scan default bounds, watch
  no-label upsert — distinct from `readJsonBody`'s 400 path). **fetchJson now
  delegates to fetchWithTimeout** (the byte-equal AbortController+setTimeout
  copy is gone; utils/AGENTS.md's "fetchWithTimeout + !ok-throw + .json()"
  description is finally true — budget covers through response headers per
  fetchWithTimeout's contract). **Type-drift traps closed** —
  `StorageLayoutResponse` (services/contracts) is now
  `Omit<StorageLayoutResponse, 'error'>` off the shared types/storage envelope
  (the 200 body never carries `error`; found:false is a 404), and
  `buildBlockValues` carries the `typeof blocks.$inferInsert` return annotation
  (round-17 rule; the comment claimed the typing but there was none). **Dead
  exports de-exported** — `specJson` (routes/openapi),
  `MAX_RESULT_ROWS`/`normalizeSqlCell` (routes/sql), `jsonText` (mcp/tools); all
  importer-audited to zero external consumers. **Rejected on re-verification** —
  "normalizeError is dead" was wrong (used internally ×2 by
  createRetryableRpcCall/logError); the ECONNRESET/ENOTFOUND/ETIMEDOUT triple ×2
  in errorHandler.ts stays (same-file pair, the round-14/15 no-payoff class).
  **Test-mock fallout pinned**: the getNativeDecimals migration re-exposed the
  round-8 rule — factory mocks of `@/config/chains` must model every export the
  view imports; 13 suites updated (6 failing + 7 latent). En-route incident: a
  fuzzy `edit` old_string with an assumed (nonexistent) context tail silently
  rewrote `vi.mock('@/services/addressRealTime'` into a duplicate prices mock in
  tokenPageNftItems.test.tsx — always build edit anchors from the just-read
  verbatim lines, and audit multi-file test edits with `git diff HEAD` (one
  intended line per file). All verified: tsc 0, eslint 0 errors,
  `vitest --changed --maxWorkers=4` 252 files / 3295 tests green, `pnpm build`
  green.

- **2026-11-18 duplication review fix wave round 17 (4 read-only scouts +
  Main-sequenced fixes)** — 16 findings adjudicated (9 fixed, 7
  skipped/documented); the residual surface keeps shrinking (services and routes
  scopes reported near-clean; the real finds came from Main's own cross-cutting
  sweeps). **Real bug: TransactionService timestamp column writes** —
  `buildTransactionValues` handed the `timestamp` column an ISO STRING while the
  column's customType contract is seconds NUMBERS (`toDriver` multiplies by 1000
  — `'<iso>' * 1000` is NaN, so every insert with a resolvable block timestamp
  threw inside drizzle and was swallowed upstream: block tx caching never
  landed, tx-by-hash fell back to the in-memory path on every read). Compounding
  falsy-zero: `receipt?.blockNumber ? …` skipped the lookup entirely for genesis
  receipts (0n). Fixed to seconds + `!= null` presence, the builder is now typed
  `Promise<typeof transactions.$inferInsert>` (BlockService round-16 contract)
  and both `any`s + eslint-disables are gone; regression-pinned in
  `tests/unit/falsyZeroWritePath.test.ts` (red on pre-fix code, both failure
  modes). **MCP receipt honesty** — `getTransactionWithReceipt`'s
  `.catch(() => null)` laundered transport failures into "no receipt" for
  transactions already known to be mined; only viem's
  `TransactionReceiptNotFoundError` maps to null now, everything else rethrows.
  **Dead** — `hasRpcPresets` (config/rpcPresets, zero importers). **Canonicals**
  — `formatDecimalString` in utils/format.ts (the gas-string formatter
  generalized; `formatGasString` stays as its gas-domain name, Address's
  hand-rolled `formatBlockNumber` twin deleted); `chartSkeletonShape` in
  components/ui/skeleton (Charts/Token chart-placeholder css pair folded,
  heights stay site-local); `explorerLinks` private helper in
  config/externalTools (the three explorer+Routescan builders). **Routes** —
  debug.ts uses `readJsonBody` hoisted above its try (malformed SQL bodies
  answer the repo-wide 400 `invalid_json`, was an opaque 500 `query_failed`) +
  `respondError`; two live-RPC endpoints gained the rate buckets their siblings
  always had (`storage-read` 60/min·20 on `GET .../storage/:slot`,
  `rpc-config-write` 5/min·2 on `POST /api/rpc-configs`) — both verified live
  (ops stats: 80 rejected at exactly burst capacity; 429 by the 3rd write).
  **Documented, not unified** — SearchService↔contractDirectory
  `CachedContractSummary`/ `LocalContractHit` are a wire-mirror pair (backend
  produces, frontend consumes; cross-referenced comments now mark both, the
  TokenTransferStandard convention); watchlist's inline two-tier check stays
  (its rejection needs `validity.tier`, which the checksum-or-reject canonical
  collapses — comment added); storage-route slot parsing stays deliberately
  stricter than `parseSlotNumber`.

- **2026-11-18 duplication review fix wave round 16 (4 read-only scouts +
  Main-sequenced fixes)** — 7 findings adjudicated (6 fixed, 1 deferred); the
  tiers are converging: Views/Shared/backend-routing scopes reported "surface
  clean". **Type-honesty closure in BlockService** — `buildBlockValues` now
  returns the schema's insert shape (bigint for bignum columns — their
  `toDriver` stringifies — `0x${string}` for hex, presence tests instead of
  truthiness), deleting the file's two `values as any` + eslint-disables (the
  last `as any` in src/services); `formatBlock` gained `toBigintOrUndefined` so
  the synthesized RPC path and the fromDriver DB path share one mapper, closing
  the latent bigint-0n truthiness drop on gasLimit/gasUsed/baseFeePerGas and
  making difficulty/totalDifficulty actually match their declared `string` type.
  **Falsy-zero class** — `getTransactionByHash` (utils/blockRpcData) skipped
  block-timestamp enrichment for genesis transactions (`blockNumber 0n` is
  falsy); now a `!= null` presence test. **Dead weight** — `duckdbIndex`
  re-export (zero importers), OpsService's `parseMainDbPath` move-shim (its one
  consumer, the ops test, now imports the `dbPath` leaf directly), and the whole
  `src/database/README.md` (428 lines documenting a design that no longer
  exists: phantom `duckdbBigint`/`duckdbTimestamp` constructors, "bignum =
  VARCHAR(32)", "reads come back as strings"; db-types.ts + database/AGENTS.md
  are the living truth — the AGENTS KEY TYPES bignum line was corrected to
  BIGNUM/bigint in the same change). **Doc-truth** — the adapter constructor's
  mkdir rationale no longer cites the per-chain event stores removed in the
  2026-11-09 wave. Deferred: BalanceHistory's chart-path construction partially
  re-rolls the geometry builder (~10 lines, gap-splitting genuinely diverged —
  the Address-view micro-extraction family). All verified: tsc 0 errors, eslint
  0 errors on touched files, `vitest --changed --maxWorkers=4` 141 files / 1588
  tests green, `pnpm build` green.

- **2026-11-17 duplication review fix wave round 14 (4 read-only scouts +
  Main-sequenced fixes)** — 9 findings adjudicated (6 fixed, 1 rejected on
  round-8 precedent, 2 keep-deliberate). **Dedup** — the byte-equal
  `METHOD_UNSUPPORTED_PATTERN` regex + failure-classify twins in
  chartStats/gasHistory collapsed into canonical
  `isMethodUnsupportedText`/`isMethodUnsupportedMessage` predicates in
  `utils/errorHandler.ts` (errorMessage/flattenErrorMessage's existing home;
  both callers already imported from it). **Dead code** — blockRpcData's
  `normalizeTransactionType` re-export (stale "for the barrel" comment; the
  utils barrel was deleted rounds ago), viemScript's zero-importer
  `CastableFunction` type re-export, and three dead `export default` lines
  (SegmentedProgressBar, TxStatusBadge, UnitToggle — default exports escape
  named-symbol scans). **Naming** — the legacy thin `AddressInfo` in
  `types/blockchain.ts` renamed `SearchAddressResult`:
  `services/AddressService.ts` owns a different, richer `AddressInfo`, and the
  shared name was a drift trap for anyone "unifying" them (only the Search view
  consumed the thin shape). **Routes** — the opt-in debug SQL endpoint's
  envelope moved to the project convention (snake_case
  `invalid_query`/`query_failed` codes via `createApiError`, 500 message through
  `errorMessage` — replacing a one-element `causeChain` vestige); test pins
  updated in the same change. **Docs** — AGENTS.md truth fixes: the debug API is
  behind the opt-in admin tier scoped `/debug/db/*` (was documented "carries no
  gate at all"), overview now says Node 26 (engines require `>=26`), and the
  `build:client` `_redirects` claim (no such generation exists) is gone.
  Rejected: unifying the `truncatedAddress` `…` glyph with `cellText`'s `...`
  (round-8 glyph-breaking-merge precedent — visible change, needs an explicit
  mandate). All verified: tsc 0 errors, eslint 0 errors (111 warnings,
  baseline), `vitest --changed --maxWorkers=4` green, `pnpm build` green.

- **2026-11-16/17 duplication review fix wave round 13 (4 read-only scouts +
  Main-sequenced fixes)** — 18 findings adjudicated (12 fixed, 2 deferred to the
  standing list, 4 rejected on re-verification); one scout claim was overturned
  at adjudication (the "button chrome twins fit ui/Button" finding —
  `variantMap` maps `secondary` to haze's OUTLINE, so RpcConfig's filled-gray
  secondary has no canonical equivalent; migration is visual churn, same class
  as the deferred card-recipe family). All verified: tsc 0 errors, eslint 0
  errors (111 warnings, baseline), `vitest --changed --maxWorkers=4` 187 files /
  2486 tests green, `pnpm build` green, curl smoke on the built server.
  **Backend** — `fetchFromBlockscan` was the only source fetch with NO timeout
  (now `fetchWithTimeout(url, {}, 8000)` like its Sourcify/Routescan siblings);
  the Sourcify↔Blockscan `sources`→`sourceCode`/`sourceFiles` building blocks
  were duplicated with a behavioral divergence (single file: Sourcify served
  bare content, Blockscan wrapped it in a `// File:` header) — one
  `buildSourceBundle` helper pins the single-file-bare convention for BOTH
  upstreams; `_detectProxyImpl` re-implemented `utils/proxyDetection` wholesale
  (EIP-1967 impl/beacon slot literals, `slice(-40)` decoding, an 1167
  prefix/suffix match, plus a dead "Check UUPS" comment with no code) — it now
  takes `EIP1967_*_SLOT` + `slotValueToAddress` + `decodeMinimalProxy` from the
  canonical (malformed/zero slots the raw slice never checked are now rejected;
  the 1167 branch uses the canonical EXACT runtime match, so clone-with-args
  variants are an honest miss on both sides; detected addresses are EIP-55
  checksummed like the beacon branch always was); routes/watch.ts's hand-rolled
  webhook URL validator → `parseHttpUrl` (512-char cap stays route-local);
  routes/storage.ts slot params accept strict shapes only (hex regex `+` not `*`
  — bare `0x` used to reach the RPC layer; decimal via `parseDecimalBigInt` —
  raw `BigInt()` accepted `+7`/whitespace/`0X10`/`0b101`). **Frontend** — new
  canonical `ownResult(data, args)` in util/useQuery.ts for the cross-args
  settle guard (`data?.chainId === chainId ? data : undefined` hand-rolled in 8
  view sites; the contracts directory's normalized 3-key comparison stays
  bespoke, documented); views/Address/index.tsx's hand-rolled multicall bigint
  narrower → `readMulticallBigint` (the fifth copy that escaped the 2026-11-10
  wave); EventTable's local `formatValue` renamed `formatEthCell`
  (same-name-different-semantics trap vs utils/format's 4-decimal canonical);
  IndexingRangeManager adopts the shared `LoadingState` primitive (StoragePanel
  round-8 precedent) and drops its identity `formatBlock` wrapper;
  ConnectionStatus's health probe routes through `fetchWithTimeout` (was the
  only `AbortSignal.timeout` user); bannerStyles drops dead light-only hex
  fallbacks (the round-8 dark-mode hazard class — the tokens exist and every
  other consumer omits fallbacks). **Deferred**: searchHistory↔sqlConsole
  tolerant-read history modules (2 members, different row shapes);
  checkpointed-range interval derivation shared between
  EventStatistics/IndexingRangeManager (~10-line payoff). **Rejected besides the
  button claim**: host-for-log twin pair (cross-referenced 6-line leaves),
  truncatedAddress `…`-vs-`...` glyph unification (round-8 adjudicated
  deliberate), CompileVerifyPanel hex-truncation (byte context differs),
  BlockService `formatBlock`'s `|| 0` (number is the PK conflict target — always
  present; theoretical).

- **2026-11-16 duplication review fix wave round 12 (4 read-only scouts +
  Main-sequenced fixes)** — 11 findings adjudicated (8 fixed, 3 no-payoff
  skipped); the surface is near-exhausted: every round-6–11 canonical is fully
  adopted (scouts verified importer counts in both directions). All verified:
  tsc 0 errors, eslint 0 errors, `vitest --changed --maxWorkers=4` green,
  `pnpm build` green. **Docs-truth (P2)** — `db:migrate`/`db:push`/`db:studio`
  were documented in 5 places but NEVER worked: drizzle.config.ts's
  `connectionString` line had been swallowed by a comment (and the file carried
  Chinese comments, violating the project standard); Drizzle Kit cannot connect
  to DuckDB and the official migrator would write journal rows the boot-time
  runner can't match. The three scripts are deleted from package.json (only
  `db:generate` — snapshot diffing, no connection — survives) and
  README/INSTALLATION/CONTRIBUTING/CLAUDE/AGENTS now state the truth: migrations
  apply at server boot; inspect via the /sql console or DuckDB CLI.
  INSTALLATION's stale per-chain-DB "Data management" section is rewritten for
  the single-main-DB reality. **Consistency** — events.ts's three range-write
  handlers (POST ranges, POST quick, PATCH :rangeId) parsed bodies inline inside
  their 500-catch: malformed JSON answered `500 internal_error` (+ a false alarm
  log) while every other JSON write route answered `400 invalid_json`; all three
  now hoist `readJsonBody` above the try (contracts.ts pattern),
  regression-pinned in eventsRoutesErrorBodies. The pass-through wire shapes the
  old `any` implied are written down (`RangeWriteBody`/`QuickRangeBody`); the
  blockCount guard-proven narrowing uses one documented `!`. **New canonicals**
  — `views/chainNav.ts useChainlessNav()` (the chain-less nav shell ×6:
  Ops/Sql/Tools/Signatures/Help/HelpPage — Search keeps its bespoke handler, it
  re-runs the query on chain switch); `clampWindowBlocks` in utils/scanLadder
  (byte-equal window clamp ×2, TokenTransfer/ApprovalScan);
  `views/Help/helpStyles.ts` (sectionCard/proseParagraph/proseLink twins ×2).
  **Dead weight** — eslint.config.mjs's duplicate `no-non-null-assertion` key
  ('error' then 'off' — last-wins made 'off' effective; kept 'off' with a
  rationale comment); uninstall.ts's zero-importer `DEFAULT_PROBE_PORTS`
  re-export; Ops.tsx's `opsAdminGateFromError` alias (test migrated to import
  `util/adminGate` directly — ScoutShared's "zero importers" claim was WRONG,
  the test file imported it: re-verification before dispatch caught it);
  `formatSelectorForDisplay` (a `?? ''` wrapper with one call site + own test
  describe — inlined); mcp/abi.ts's local copy of `ARRAY_SUFFIX_PATTERN` →
  imports paramParsing's canonical. **Scout claims re-verified before dispatch
  (round-7 rule)**: 1 of 4 scouts' zero-importer claims was wrong; 1 P2's
  "byte-equal css" needed manual care (a fuzzy edit initially merged two
  distinct HelpPage styles — whereStyle restored). Deferred (standing list
  unchanged).

- **2026-11-16 duplication review fix wave round 11 (4 read-only scouts + 2 fix
  agents + integration)** — the leanest round yet: 10 findings adjudicated (7
  fixed, 1 rejected on re-verification, 2 deliberate). All verified: tsc 0
  errors, eslint 0 errors (2 new warnings, the pre-existing react-refresh class
  on the new shared module), focused + `vitest --changed --maxWorkers=4` green,
  `pnpm build` green, browser smoke on the three migrated lazy cards. **New
  canonical**: `components/ui/LazyCollapsibleHeader.tsx` — the lazily-fetched
  cards' clickable header (role=button/keyboard/chevron) was byte-copied across
  CallTrace, block InternalTxnsSection, and RawJson (each with a "why not
  Collapsible" comment); one shared component + exported
  `lazyHeaderTitleRowStyle`/`lazyHeaderMetaStyle` now serves all three, DOM
  byte-identical (data-testid/aria/svg preserved). **Dedup** —
  ConnectionStatus's hand-rolled mousedown-outside effect → the canonical
  `util/useClickOutside`; AddressService.getAddressTransactions's two
  byte-equivalent served-page tails (cached/fresh) → one local `shapeServedPage`
  closure (merge findings → coverage honesty floor → filter → slice), all three
  semantics comments preserved. **Dead code deleted**: `runningScanJobCount`
  (AddressScanService, zero importers), `components/events/index.ts` barrel
  (zero importers; EventsPanel deep-imports), ConnectionStatus's never-applied
  `className` prop. **Docs truth**: stale `parseStrictInteger` route enumeration
  in utils/validation.ts replaced with a non-brittle description;
  utils/AGENTS.md format.ts "import-free" claim corrected to "free of PROJECT
  imports" (it uses viem formatters); specs/001-abi/quickstart.md gained a
  historical-document banner (its dynamic-filter examples referenced the
  subsystem deleted 2026-11-08). **Rejected on Main re-verification**: scout
  claim that `contract_sources .constructorArguments` is write-only-empty was
  wrong — ContractSourceService writes REAL constructor args from external
  payloads (Sourcify/Blockscan path) and the frontend type consumes them; column
  stays. **Deliberate**: per-test-file `BlockHookResult` partial shapes stay
  (scenario-specific known-answer fixtures; full ReturnType typing would force
  mocks all-field).

- **2026-11-15 duplication review fix wave round 10 (4 read-only scouts + 8
  concurrent fix agents + integration)** — round 10; 20 findings from a
  four-scout review, all fixed. All verified: tsc 0 errors, eslint 0 errors (110
  warnings, pre-existing classes), `vitest --changed --maxWorkers=4` 287 files /
  3765 tests green, `pnpm build` green, three-boot live smoke on a throwaway
  DuckDB + curl boundary probes + browser pass (Home / /ops / /sql with the
  fail-closed admin faces). **Critical en-route fix — migration re-apply loop
  (pre-existing since migration 0017)**: the adapter re-verified RECORDED
  migrations by checking their tables still existed; 0017 legitimately drops
  four old tables, so every boot after it applied re-ran the old chain
  (recreating dropped tables, duplicating journal ids, hard-failing on
  `ALTER ... ADD COLUMN already exists` and aborting mid-boot). This — not
  concurrent writers alone — was the recurring "trashed journal" incident of the
  2026-11-13/14 waves. A recorded+hash-matching migration now skips
  unconditionally, and the resume tolerance covers verified duplicate CREATE
  TABLE and ADD COLUMN; regression-pinned (red on the old adapter) and live
  three-boot proven. **Dead code deleted**: RpcErrorAlert.tsx (zero importers),
  three dead RpcManager methods, CardFooter, TokenOverviewCardLink,
  types/rpc.ts, five dead schema columns (migration 0018: contract_sources
  library/licenseType/swarmSource, indexed_addresses
  lastActivity/transactionCount). **New canonicals**: util/adminGate.ts (Ops↔Sql
  403/429 twins), utils/fetchJson.ts (one leaf for JSON GETs),
  utils/interruptedRow.ts (shared restart-reconciliation const+message),
  strictInteger.parseQuantity (traceFormat↔txpool verbatim copy),
  scanParams.windowParam (ONE strict `?window=` reader — closes the transfers
  z.coerce hole that accepted `1e5`/`+7`), util/units GWEI constants (had 4
  homes), ENS_RESOLUTION_CHAIN_ID shared by both ENS modules,
  methodColumn.truncatedAddress, api-app API_ENDPOINT_DIRECTORY (the `/api`
  index advertised three endpoints that never existed; banner/notFound//api now
  quote one const). **Behavior deltas (intentional)**: watch label cap 100→64
  (canonical labelContract; live 65→400 / 64→200 verified), `?window=` junk
  degrades to the tiered default on addresses/transfers, gasShare rejects
  0x/+sign/whitespace forms, CallTrace gas share renders '—' instead of
  'Infinity%' on non-finite ratios, StoragePanel uses the LoadingState
  primitive, `/api` endpoints is an array of real path templates (integration
  test maps each onto a mounted route). **Inelegance fixed**:
  sorting-optimization.ts collapsed 455→136 lines (heap machinery + a
  self-defeating O(n)-per-sort cache key deleted; perf panel now renders
  rowCount/sortKeys/durationMs), parseDecimalInteger alias-shim family dissolved
  into parseDecimalBigInt, startupChecks stale endpoint enumeration replaced
  with the generic tier description, stale cors-origins mirror comment
  corrected.

- **2026-11-14 duplication review fix wave round 9 (4 read-only scouts + 4
  concurrent fix agents + integration)** — round 9; 21 findings adjudicated (16
  fixed, 5 deferred), net −22 lines / 45 files (the line count is dominated by
  helper extraction replacing inline copies). All verified: tsc 0 errors, eslint
  0 errors (112 warnings, pre-existing classes),
  `vitest --changed --maxWorkers=4` 3551 tests green, `pnpm build` green.
  **Test-isolation fix (incident-driven)** — a third consecutive wave found
  `data/blockchain.db` journal-trashed (non-contiguous migration ids, cause-less
  Failed query on every read) after `vitest --changed --maxWorkers=4`: suites
  that transitively import the database graph without mocking '@/database/_'
  (the composed route-table/gate-isolation tests) instantiate the real adapter
  on the DEV database at import time, and parallel workers are concurrent DuckDB
  writers. tests/setup.ts now defaults DATABASE_URL (only when unset) to a
  per-worker temp file `be-vitest-<pid>.db` — explicit stubs and CI values win,
  mocked suites unaffected, dev DB never touched by tests again (recovery per
  the documented recipe: db set aside, fresh migrate, labels reseed). Live smoke
  on the built server after recovery: /functions on WETH via the consolidated
  resolveTargetAbi, shared-validator 400, events ranges list, and
  range_not_found 404 through the merged start/resume core. **Dead code
  deleted** — the `DatabaseManager` re-export in database/init.ts (AGENTS.md had
  claimed the 2026-11-09 wave removed it — doc and code disagreed);
  `types/rpc.ts` `RpcConfig`/`RpcStatus` (shape-diverged from the live
  rpcConfigService RpcConfig; only RpcErrorInfo had an importer);
  `getChainExplorerUrl` (config/chains); `UserRpcConfig.rpcBackups`/`.rateLimit`
  (write-only-undefined / never read); `views/Contract/styles.ts` `linkStyle`
  (every consumer imports DataTable's mono variant). **Route consolidations** —
  contracts.ts read/simulate/estimate-gas carried three ~30-line near-identical
  blocks plus a fourth proxy-resolution partial → `resolveTargetAbi` +
  `validateInteractionBody` (wire byte-identical); events.ts start/resume were
  ~80-line structural clones → `START_RESUME_KINDS` table +
  `startOrResumeIndexing(c, kind)` core + `resolveRangeParams` prologue shared
  by all five :rangeId routes; stats 503 and rate-limit 429 moved onto the
  canonical createApiError envelope (additive statusCode/timestamp;
  retryAfterSeconds kept); sql.ts 500 code `'Schema Listing Failed'` →
  `schema_listing_failed`; debug.ts's `app.use('*')` gate scoped to `/db/*` per
  the mount-hoisting invariant (unknown /debug/_ now 404, not 403, under
  ADMIN_TOKEN). **Canonical modules born** — paramParsing exports
  `parseFormArgsForBuild` + the int/array type patterns (castCommand +
  viemScript deleted their verbatim ~30-line shared preambles and regex twins);
  `strictInteger.parseDecimalBigInt` (chainParam, validation's
  parseChainAndAddressParams, holdings, Blocks/Detail, and via re-export
  nftHoldings all delegate — five hand-rolled decimal walks gone, and
  holdings.ts exports the family's `compareTokenIds` so nftHoldings's twin died
  too); adapter exports `isUniqueViolation` (the 23505 core
  EventIndexingService's local `isDuplicateRowError` duplicated);
  `isValidAddress` has one definition (utils/address; validation re-exports);
  `getEffectiveRpcUrl` actually used by its two natural callers (RpcManager,
  WatchService); `src/config/discovery.ts` + `src/config/uninstallConfirm.ts`
  (import-free leaves killing the discovery-port and confirm-phrase twins;
  opsSummary is browser-imported, so the phrase could not live in selfDestruct);
  `components/ui/listToolbar.ts` (Contracts/Tokens toolbar quartet,
  byte-identical), `components/ui/RefreshButton.tsx` (5 list views),
  `components/ui/wrongRouteCopy.ts` (`NO_ON_CHAIN_CODE_CAVEAT`, the verbatim
  Contract/Token string); `internalTxnsShared` gains `RetryRow` +
  `TRUNCATED_LIST_NOTE`; Contract/styles noticeBox trio composes
  `cx(badgeX, noticeShape)`. **Logging** — AddressService's emoji `console.log`
  traces and TransactionService's console.warn/error migrated to their existing
  pino `createLogger` loggers; AddressService dropped off eslint's no-console
  allowlist. **db barrel unified** — server.ts, AddressScanService,
  EventIndexingService, EventExportService, selfDestruct, providerCeilings all
  import `db` from database/init (drizzle.ts stays the adapter+schema owner;
  vitest mocks key by resolved module id, so the init re-export flows the
  drizzle mocks). **Conventions pinned**: (1) a shared route-helper must take
  the raw strings, not `c: Context` — the generic annotation widens
  `c.req.param()` to `string | undefined` and breaks compilation at every call
  site the route-typed inference used to cover (map the impossible case to the
  same 400 instead); (2) scout structural-claim verification pays for itself —
  the "three wrong-route verdict cards share one skeleton" finding was one-third
  wrong on inspection (Address's card is the checksum-guidance shape), so only
  the verbatim string consolidated; (3) opsSummary.ts is browser-imported
  (views/Ops) — constants shared with server-only modules must live in an
  import-free leaf, not in either importer. **Deferred (unchanged list)**:
  in-flight-dedup Maps, scan ladders, Address-view micro-extractions,
  card-recipe css family, mono-right-row family, SearchService
  result-scaffolding, errorHandler console (browser-graph safety).

- **2026-11-14 duplication review fix wave round 8 (4 read-only scouts + 6
  concurrent fix agents + integration)** — the round-8 review's 27 findings
  adjudicated (16 fixed, 6 newly deferred, 5 verified deliberate); net −336
  lines / 57 files. All verified: tsc 0 errors, eslint 0 errors,
  `vitest --changed --maxWorkers=4` 298 files / 3861 tests green after
  integration seam fixes, `pnpm build` green, dark-theme browser smoke on the
  built bundle (DeepScan panel and SourceCodeViewer now follow the theme; zero
  hardcoded light hexes on the contract page). **Canonical migrations** — the
  count(*) idiom is gone (14 total-count sites → drizzle `count()` +
  `sqlCountTotal`; real-DuckDB integration test pins numeric totals);
  `parseHttpUrl` (one URL validator for the chains/rpc-config routes);
  `parseHttpErrorBody` exported from util/http (addressScan's copy deleted);
  verify.ts's three hand-rolled JSON parses → readJsonBody (malformed JSON now
  `invalid_json`); `runBoundedPool` gained `onSettled` and runTracePool is a
  one-line delegate; `flattenErrorMessage` (errorHandler) + `errorChainText`
  (traceFormat) collapse five duplicated error-walk implementations;
  `traceOneTxOutcome` shared skeleton (Address/Blocks internal-tx twins);
  `shortTokenId`, `formatGweiLabel`, `formatValueAmount` (format.ts) with
  corpus-proven byte-equality; formatNumber's bigint branch no longer loses
  precision past 2^53; three isRecord re-declarations deleted; RpcError type
  renamed `RpcErrorInfo`; approval ScanLog fixture builders converged. **Real
  bugs fixed** — DeepScan used nonexistent haze tokens
  (`--haze-border`/`--haze-surface`) so dark theme rendered it as the only
  hardcoded-light panel; SourceCodeViewer's bootstrap hex palette tokenized (was
  unreadable in dark mode); SetupRequiredScreen's copy button had been invisible
  since landing (hover-reveal selector on a linaria-hashed class name → opacity
  0 forever) — now an always-visible CopyButton. **Dead code deleted** —
  `src/server/create-server.ts`, the whole utils barrel (`src/utils/index.ts` +
  its test; product importers were zero — deep imports are now the only
  convention), the orphaned tests/mocks/rpcManager.mock.ts helper.
- **2026-11-13 duplication review fix wave round 7 (4 read-only scouts + 5
  concurrent fix agents + integration)** — the round-7 review's findings all
  fixed; net +~600 lines across ~70 files (the hex-island restyle adds shared
  css families while deleting per-panel twins). All verified: tsc 0 errors,
  eslint 0 errors (112 warnings = the round-6 baseline),
  `vitest run --changed --maxWorkers=4` 246 files green after 2 integration
  fixes, `pnpm build` green, full browser smoke on the built bundle served by
  the standalone server (dark theme, USDC contract verified + decimals() →
  `Result: 6` through the restyled Interact form, Storage/ABI tabs, RPC modal,
  topnav search dispatch to a block page, zero console errors). **New canonical
  leaves (Main-authored before the wave so agents had zero cross-dependencies)**
  — `utils/isRecord.ts` (arrays-rejected record guard; NINE hand-rolled locals
  deleted across services/routes/views, two of which rejected arrays and seven
  didn't — per-site equivalence audited), `utils/boundedPool.ts`
  (`runBoundedPool` shared-cursor pool with `shouldStop`; the four backend
  scheduling loops migrated: crossChainProbe, EventIndexingService timestamps,
  WatchService tick, AddressScanService trace fan-out — error
  policy/checkpoint/CAS lines byte-identical; `runTracePool` stays as the
  browser specialization), `utils/viemChainExports.ts` (the ONE
  chain-id→viem-export table — viemScript and storageSlotCode carried DIVERGENT
  private copies (fantom vs zksync); parity pinned against POPULAR_CHAINS + real
  viem/chains exports; zksync 324 snippets now take the defineChain fallback,
  pinned), `utils/time.ts` (`MS_PER_DAY` — was three spellings). **Contract hex
  island dissolved** — the bootstrap-era hardcoded palette
  (#007bff/#f8d7da/#d4edda/#fff8e6/#f0a500 families, ~60 literals across 17
  files) migrated to `--haze-color-*` tokens via 13 shared css families in
  `views/Contract/styles.ts`; all inline `style={{…}}` objects converted
  (RpcConfig's hidden file input now uses the native `hidden` attribute —
  jsdom-visible, browser-identical); OpenInIdeButton's JS hover hacks → CSS
  `:hover`; three pre-existing silently-broken token names (`--haze-info*`,
  `--haze-primary`, `--haze-text-muted` in Contract/index) + EventsPanel's
  `--haze-text-secondary` fixed. Dark mode no longer breaks on these surfaces.
  **UI motion/skeleton consolidation** — the five re-declared pulse keyframes
  (Charts, Token, CrossChainStrip, BalanceHistory, approvals) compose
  `skeleton.ts`'s canonical bases (gaining the prefers-reduced-motion opt-out
  they all lacked; new `shimmerSweep` export for the gradient variant);
  `components/ui/motion.ts` (exported base-CLASS twin of skeleton.ts,
  CSS-var-pinned site deltas) shared by the three ServiceSetup enter-rises + the
  scanning progress sweep; `useCopyLabel` exported from useCopyFeedback
  (GettingStarted, NftGrid). **Dead schema dropped (migration 0017)** —
  `user_preferences`, `index_status`, `access_history`, `event_table_registry`:
  zero references anywhere; four DROP TABLE statements with meta snapshot,
  drizzle-kit check green, applied live. **Dead exports deleted** —
  `WATCH_ROUTE_LIMITS` (routes/watch), `types/index.ts` whole barrel (zero
  importers; the one type-only `@/types/index` import retargeted to
  `@/types/blockchain`), `EIP1967_ADMIN_SLOT` (proxyDetection), un-exported
  internal-only: blockTagUtils' four sentinel helpers (barrel surface shrank,
  barrel.test re-pinned), beacon prefix pair, `paramLabel`,
  `buildFunctionSignature`, `effectiveGasCap`/`effectiveTip`,
  `blockGasSharePercent`, `TX_CURSOR_SCALE` — every removal grepped for
  importers first; affected tests migrated through public surfaces.
  sorting-optimization's three `export interface` → `type` (convention); its
  class/cache stay (test-pinned, NOT dead — the review's dead-code claim was
  wrong). **Real comment-lie fixed** — gasShare's header claimed it routed
  through `formatPercentage` while hand-rolling `toFixed(1)` + its own '—'
  guard; now actually routes through it (output byte-identical) and
  formatPercentage is live in src for the first time. **fetchWithTimeout
  adoption** — 7 of 9 inline `AbortSignal.timeout` sites migrated
  (ContractSource ×2, CompileVerify ×2 + the injectable fetchJson dep retype
  signal→budget, SignatureService, webhooks); the two exemptions documented in
  place (nftMetadata's jsdom feature-detect, ContractVerifyService's single
  shared 30s deadline threaded through submit+polls — a genuine semantic, not
  drift). **Seam fixes** — mcp get_address_overview classifies via `codeVerdict`
  (no more inline 7702 ternary); og-meta's two middlewares share one
  `serveIndexHtml` tail; routes/search drops the NaN sentinel dance and the
  unreachable `!chainIdParam` branch; respondError's status cast widened
  (409/502) and chains.ts's hand-rolled envelopes migrated; addresses.ts's
  window-parse twin unified; chainParam's parsers delegate to
  parseStrictInteger; Search view's two dispatch chains share one helper;
  TopNavigation's `goTo` twins hoisted; MS_PER_DAY adopted by
  chartStats/contracts/CompileVerify. **Environment incidents (disclosed)** —
  (1) the dev DuckDB was found in the journal-mismatch dirty state AGAIN (ids
  1-2 missing, replay loop with cause-less "Failed query"); rebuilt fresh twice
  — the SECOND trashing was self-inflicted: killing the server and starting the
  next writer inside the 5s graceful-shutdown window creates a dual-writer that
  corrupts the journal. Rule pinned: poll the pid for actual exit before
  starting the next DB opener. (2) The **vite dev bridge broke against DuckDB**
  on this tree: every query through the bridge fails (cause:{} + 0001 replay
  every 4s) while the standalone server on the same code+file works; a 4h48m
  bridge run left the journal trashed. Root cause NOT yet diagnosed; the wave's
  smoke ran on the standalone server with `SERVE_STATIC_DIR=dist/client` (single
  process, SPA + API same-origin) — bridge investigation is a follow-up. Known
  residuals: CustomAbiPanel's label-swap copy button still bespoke (same family
  as the deferred pair), SegmentedProgressBar's opacity-pulse stays local
  (genuinely different shape from shimmerPulse, incl. its missing reduced-motion
  opt-out — pre-existing), deferred families unchanged (in-flight Maps now 8,
  scan ladders, Address-view micro-extractions).

- **2026-11-11/12 duplication review fix wave round 6 (4 read-only scouts + 4
  concurrent fix agents + integration)** — 20 findings from the round-6 review,
  all fixed or explicitly dispositioned; net −450 lines across 78 files. All
  verified: tsc 0 errors, eslint 0 errors (112 warnings — 106 pre-existing + 6
  react-refresh from the renamed internalTxnsShared.tsx, the established views
  pattern), `vitest run --changed --maxWorkers=4` full green, `pnpm build`
  green, live curl smoke on the built server (rpc-configs redaction gate) +
  browser smoke of the switched-chain flow. **P0 — security-policy triplication
  closed**: `middleware/rpc-url-visibility.ts` (the round-4 canonical for
  RPC-URL secret redaction) had ZERO importers — both intended consumers still
  ran byte-identical local `redactUrl`/`isLoopbackRemote` twins with an inlined
  trust ternary. `routes/rpc-config.ts` + `routes/chains.ts` now import
  `redactUrl`/`requestSeesFullUrl`; the canonical module is live. (Round-3
  lesson repeated: a canonical module without its callers migrated is dead
  weight wearing a "shared" doc-comment.) **errorMessage fallback overload** —
  `errorMessage(error, fallback?)` lands in utils/errorHandler (empty/whitespace
  message or falsy non-Error → fallback; truthy non-Error keeps its own string
  form — real info beats the fallback); ~45 hand-rolled
  `err instanceof Error ? err.message : '<fallback>'` ternaries across routes
  (events ×11, search, stats, sql, chains), services (CompileVerifyService
  main-thread ×7 — the worker-eval `reasonOf` stays, it cannot import;
  SearchService ×4, RpcManager, WatchService, webhooks, prices ×2,
  backupRestore's `messageOf` deleted), views (×13) and components/hooks (×5)
  all migrate. Two deliberately-kept sites: `normalizeError` in errorHandler
  (reads `.message` off non-Errors — different semantics) and the adapter's
  `isDuplicateClassError` (feeds a regex, not a display). **New canonical
  helpers** — `utils/chunk.ts` (chunk<T>; throws on size < 1 — all three call
  sites pass module constants; adopted by signatures/prices/
  EventIndexingService, deleting the tests-only `chunkSelectors` export);
  `sqlCountTotal` in `database/init.ts` (pins the drizzle/DuckDB count shape;
  BlockService ×2, SearchService, TransactionService);
  `readJsonBody(c, code?, message?)` in `utils/api-error.ts` (throws an
  HTTPException whose prebuilt Response replays byte-identically through
  app.onError — folds all 9 invalid_json arms incl. labels/sql/ops variants);
  `views/chainNav.ts` `chainRedirect(router, chainId, path?, {replace})` — the
  chain-switch navigation 19 views hand-rolled (redirectReplace semantics
  preserved per site; Search's custom variant untouched);
  `FailedTracesCollapsible` in components/internalTxnsShared.tsx (renamed
  .ts→.tsx for the JSX; both internal-txns surfaces' byte-identical
  failed-traces card collapsed). **Dead code deleted** — `types/api.ts` whole
  file (8 exports, zero importers)
  - the api re-export block in types/index.ts (barrel stays alive for
    Transaction); `TokenTransfer`/`NetworkStats`/`DailyStats` from
    types/blockchain.ts (live shapes live in services/tokenTransfers +
    routes/stats); `formatEth` (format.ts; zero callers — and formatValue is NOT
    a formatNativeDisplay wrapper: negative-wei and non-integer-decimals
    divergences documented in a cross-reference comment, outputs unchanged);
    `validateTimeRange`/`validateBlockRange`/`isValidChainId` (validation.ts);
    `serializeForJson` un-exported; `chunkSelectors`; FUTURE_BLOCK_POLL_*
    exports (value-echo test deleted); the DuckDB adapter's unreachable
    constructor-name timestamp branch (verified against installed
    @duckdb/node-api: `micros` is an own field, so the `'micros' in obj` check
    consumes every instance first). **Local extractions** —
    ContractSourceService creation-tx scan: one hoisted getReceipt + a
    `found(receipt)` closure replacing twin wrappers and three byte-identical
    result literals (every logger.info preserved); EventIndexing `decodeLogs`:
    the 13-field row literal exists once (happy/throw/missing paths
    byte-identical). **toLocaleString → formatNumber** — the last ~28
    default-locale display sites (components/events family,
    IndexingRangeManager, SegmentedProgressBar, ChainResetBanner,
    TracedProgress, StorageColumn, views/Blocks/Detail + Home +
    Address/summaryStats, routes/addresses, utils/internalTxScan,
    EventIndexingService full-history message) all route through the canonical
    en-US formatter — host-locale grouping nondeterminism eliminated repo-wide
    (format.ts's own en-US `formatDateTime` remains the pinned datetime home).
    One flagged cosmetic delta: quick-create toasts now group block numbers
    (string-wire bounds previously rendered ungrouped via
    String.prototype.toLocaleString identity). **cellText adoption** —
    Address/InternalTxns ×4 + Blocks/List formatMiner + EnsInline shortAddress
    now use `cellText` (EnsInline's blank→N/A guard reproduced by cellText's
    fallback param). Agent seams closed at integration: contractDirectoryRoutes'
    `@/database/init` mock gained `sqlCountTotal`; one readJsonBody type
    assertion dropped for eslint's unnecessary-assertion rule. Test-contract
    updates (source-owned, semantics sanctioned by the pinned errorMessage
    contract): eventsRoutesErrorBodies + verifyShared non-Error cases now pin
    truthy-non-Error-keeps-its-string; signaturesFrontend's implementation-only
    chunk describe replaced by public-path coverage +
    tests/unit/utils/chunk.test.ts. **Deferred (unchanged)**: in-flight-dedup
    Map family, the three scan ladders, Address-view micro-extractions.
