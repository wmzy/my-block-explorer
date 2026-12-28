# Features

What the explorer does, feature by feature, with the limits and honesty
contracts that shape each one. The README carries the one-line summary of every
entry; this page is the long form. "Discovered", "sampled" and "partial" are
coverage levels from [ADR-0002](./adr/0002-honesty-coverage-model.md); the
vocabulary is defined in [I18N.md](./I18N.md#terminology).

## Chains, language and help

### In-app help section

`/help` documents how the explorer works and what its data means: eight topics
(getting started, navigation, addresses, contracts, tokens, storage, RPC
settings, troubleshooting) each linkable on its own, plus keyboard shortcuts, a
glossary and an FAQ. Reachable from the top bar, the command palette
(Ctrl/Cmd+K) and the Tools hub; works with the backend offline

### 700+ chains, zero config

every chain defined in `viem/chains` (709 unique chain IDs in the pinned viem
version) works out of the box; 10 popular chains are pinned at the top of the
chain picker (`POPULAR_CHAINS` in `src/config/chains.ts`)

### English / 简体中文 interface

switch language in Settings; the choice persists and is included in backups; a
first visit from a Chinese-language browser starts in `zh-CN`
([docs/I18N.md](./I18N.md))

## Chain data in the browser (RPC)

### Live blocks + watchlist

SSE push of new blocks with silent fallback to polling; server-side watch
subscriptions get in-page + browser-notification matches against live blocks
while the page is open

### Charts

`/chain/:id/charts`: blocks/day, block time, gas usage and gas prices over ~30
days, sampled client-side from RPC with per-chart source labels (never presented
as full-chain indexer truth)

### Gas tracker

base-fee sparkline + priority-fee tiers from `eth_feeHistory` (browser RPC, 60s
polling)

### Decoded method names in tx lists

batched openchain selector resolution (one request per 25 rows); plain transfers
stay honest "—"

### Signature decoding

unknown function selectors and event topic0s resolve through the openchain
signature database (DuckDB-cached, 24h negative TTL) on transaction details

### Raw RPC JSON

lazy collapsible raw transaction/receipt/block payloads on detail pages

### Call traces

`debug_traceTransaction` (callTracer) renders as an indented call tree on tx
details when the RPC supports it, with honest "not supported by this RPC"
degradation

### State changes

tx details list every balance / nonce / code / storage change a transaction made
(`debug_traceTransaction` prestateTracer, falling back to
`trace_replayTransaction`), typed by the cached storage layout where one exists,
with the same honest "not supported by this RPC" degradation

### Balance changes

tx details roll the state changes and the receipt's ERC-20 / 721 / 1155 Transfer
events into one address × asset × change table (net deltas, before → after for
the native coin, USD where a price exists), sharing the state-diff request with
the State changes card

### Decoded call traces

each call-trace frame shows its function name, named args, return values and
revert reason when an ABI is known (verified source, proxy implementation or a
pasted custom ABI), pairs `bytes` args with the child call they encode
(`execTransaction.data`, multicall `callData`), and toggles Decoded / Raw;
frames without an ABI stay selector-only

### Opcodes & gas

tx details summarize `debug_traceTransaction` default struct logs: failed frames
with each frame's REVERT / INVALID pc and a last-12-steps window, a per-opcode
gas table (own gas — gas forwarded by CALL-family opcodes is excluded so it is
not double counted; intrinsic gas and refunds are not included), and the top 10
hottest (frame, pc) pairs. Frames align to the call tracer (code-less calls
consume their child frame without steps); without it the card falls back to
depth-inferred frames. Traces over 200,000 steps are analyzed up to the cap and
marked partial; Anvil needs `--steps-tracing` to record steps (empty state says
so)

### Frame inspector

pick a frame of an opcode trace to load its bytecode (read at the block before
the transaction; CREATE / CREATE2 frames use the call tracer's init code), view
the disassembly with executed-pc counts (executed-only filter) or the frame's
own executed steps, map instructions to their Solidity source line when the
contract has a stored source map (Sourcify or local compile/artifact
verification; runtime vs creation code chosen by frame), and on demand fetch a
stack-enabled trace to see each step's stack (top first, full stack in the hover
title). Loading is explicit — no extra RPCs or source-map lookups until you
click; without a source map, historical state or backend the inspector says so;
when code falls back to `latest` it says that too

## Addresses and tokens

### Address depth

balance-over-time chart (anchored to the live RPC balance), NFT holdings
aggregation (ERC-721 id sets / ERC-1155 deltas from the transfers scan),
read-only approvals viewer (discovered spenders + live allowance reads; revoke
via revoke.cash), and an Internal Txns tab (browser-side callTracer over the
discovered window, bounded to the first 25 txs)

### Address-history index sources

per chain, the Transactions tab can query an external Etherscan-compatible index
source (`module=account&action=txlist`) instead of the RPC heuristic. The
built-in catalog ships keyless Blockscout / Routescan suggestions as a directory
only (no bundled data, ADR-0010); each entry and custom URLs require explicit
consent ("addresses on this chain will be sent to `<host>`") and are probed
before being stored — a failing probe is refused with nothing saved. Only the
per-chain configuration is persisted (`address_index_sources`); external history
is never stored, indexed results are labelled with their host and stay
`partial`, and a failing source falls back to the heuristic with a visible
"external index source `<host>` failed" warning. `INDEXER_TX_APIS` stays
supported as an env fallback for chains with no stored row

### Token pages (lightweight)

ERC-20 detection on contract addresses (name/symbol/decimals/totalSupply via
Multicall3), token-centric transfer scan (filter by emitting contract), and
discovered top holders with explicit "may be incomplete" caveats

### Dedicated token view

`/chain/:id/token/:address` assembles overview, transfers, top-10 holders
distribution and mint/burn totals (all discovery-based, honestly caveated);
self-guards EOAs and non-token contracts

### Address annotations

private per-chain labels (backend-persisted, admin-gated writes) and CSV export
of the discovered transaction list

### Metadata packs, token logos & phishing warning

the Ops page installs user-triggered data packs from a catalog shipped with the
package (no data is bundled or downloaded automatically): Trust Wallet **token
logos** (indexed per chain, images fetched on demand from the token's logoURI
host and cached under the metadata cache directory; shown beside tokens in the
directory, token page and address holdings only once the pack is installed),
`dawsbot/eth-labels` **public address labels** (stored with `source: 'pack'`;
built-in and your own labels win; label rows show provenance and updated time;
the same Ops card exports and imports labels as CSV), and the Forta **phishing
address set** (a flagged address shows a risk warning on its address page — no
match is never worded as "safe"). Each pack shows its source, license, dataset
list, item count and install time; Remove deletes the pack's rows and logo
cache. **ENS avatars** (`getEnsAvatar`, mainnet) are shown beside the address
page title only when an ENS name resolves

## Contracts

### Contract tools

verified source & ABI (Sourcify → Blockscan fallback), storage layout + slot
reads, `read`/`simulate`/`estimate-gas`, in-page Sourcify verification, local
compile verification, `cast` command export from the Interact form, an
Etherscan-compatible verification API for `forge verify-contract` /
`hardhat-verify`, and auto-verification from local Foundry/Hardhat build
artifacts (`ARTIFACT_DIRS`; scan results on the Ops page)

### Proxy detection & EIP-7702

on-chain proxy detection collects every signal from the RPC (EIP-1967
implementation / beacon slots, EIP-1822 PROXIABLE, ZeppelinOS, Gnosis Safe
singleton at storage slot 0 with a `masterCopy()` getter plus slot-0 fallback,
EIP-1167 exact clones, clone-with-immutable-args templates marked **inferred**,
EIP-2535 Diamond facets via `facetAddresses()`, getter-based proxies, and
EIP-7702 `0xef0100` delegations) and, when signals disagree, warns and lists
every candidate implementation side by side instead of trusting the first;
backend detection persists conflicts and facets. EIP-7702 delegated accounts are
readable through their delegate implementation from the contract page ("Read as
Proxy") and linked from the address page ("Read via delegate →"); decoded call
traces try every candidate proxy implementation

### Read all getters & guessed ABI

the Interact view reads every zero-argument getter in one Multicall3
`aggregate3` request (per-getter failure reasons; individual calls with a
visible note where Multicall3 is not deployed, e.g. a fresh Anvil). Unverified
contracts (no verified or pasted ABI) run `evmole` in the browser on the
bytecode to guess selectors, argument types and state mutability: functions
carry a **guessed** chip, return values stay raw hex, names/types are refined
via the signature lookup, guessed calldata is built from the real 4-byte
selector, and write forms show a guessed-ABI warning plus `scanAbiRisks`
name-based flags

### Cached-contract directory

`/chain/:id/contracts` lists every locally cached contract source; the global
search surfaces local contract-name matches

## Indexing and data

### On-demand event indexing

index specific block ranges for a contract, query decoded events with argument
filters, export CSV

### Data separation

ephemeral data (balances, latest blocks) is fetched in the browser directly from
RPC; persistent data (sources, events, labels) is cached in DuckDB behind the
local API

### Auto-discovery

only for a static-hosted page: it scans `localhost:8201-8205`, with a manual URL
fallback. Documents the API serves itself are same-origin and skip discovery
entirely

## Integration

### MCP server for AI assistants

`npx my-block-explorer-mcp` exposes the explorer to Claude Desktop / Cursor /
agent harnesses as read-only tools (blocks, transactions, balances, verified
sources, indexed events, decoded call traces, state changes, failed frames,
logs, token transfers, gas oracle, ENS) over the same honesty contracts as the
UI ([docs/MCP.md](./MCP.md))

### Local dev-node console

when the selected chain's RPC is Anvil or Hardhat (`web3_clientVersion`), a
**Dev** entry appears in the navigation (`/chain/:chainId/dev`): `eth_accounts`
/ impersonation (tracked in this browser), set balance / nonce / code / storage,
automine + interval mining, mine blocks, time travel, browser-local snapshots
with revert, pending-pool drop / replace (pool listing where the node exposes
`txpool_content`, drop by hash on Hardhat) and node reset with the explorer's
cached-data clear. Everything runs directly against the chain RPC — nothing is
stored on the backend — and the Interact write forms gain a "Send via node" path
for unlocked/impersonated accounts

## App and packaging

### PWA (installable)

manifest + service worker make the explorer installable as a standalone app; the
worker caches ONLY the app shell (HTML + hashed assets) for offline boot —
blockchain data is never cached or served stale, and the dev server is never
controlled

### Light/dark/system theme

with persistence, backend version chip in the topbar

### Docker packaging

multi-target `Dockerfile` (API + static web) and `compose.yaml` (see
[Deployment](./DEPLOYMENT.md#2-docker))
